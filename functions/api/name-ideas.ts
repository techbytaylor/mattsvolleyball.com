/**
 * Name the League entries: POST /api/name-ideas
 *
 * The form on /name-the-league/ sends an idea here (JSON from the page script,
 * or a plain form post when JavaScript is off). Each entry is stored as its own
 * key in the MV_STATE KV namespace (see src/lib/nameContest.ts) and announced
 * in the private control group, so Matt sees ideas as they come in. The IDEAS
 * command in that group lists everything stored.
 *
 * Env (Pages project settings): MV_STATE (KV), GROUPME_BOT_ID_TEST,
 * GROUPME_DRY_RUN ('1' logs instead of posting).
 */

import { CONTEST_PAGE_PATH, NAME_CONTEST, formatIdea, isContestOpen, nameIdeaKey, parseNameIdea } from '../../src/lib/nameContest';
import { packMessages, postAsBot } from '../../src/lib/bot/groupme';

interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

interface Env {
  MV_STATE?: KV;
  GROUPME_BOT_ID_TEST?: string;
  GROUPME_DRY_RUN?: string;
}

const CLOSED_MESSAGE = 'Submissions are closed. Thanks to everyone who sent a name in!';

/** Count this address's entries in the last hour; true when it's over the limit. */
async function overLimit(kv: KV, ip: string): Promise<boolean> {
  const key = `ratelimit:name-ideas:${ip}`;
  try {
    const count = Number((await kv.get(key)) ?? 0) + 1;
    await kv.put(key, String(count), { expirationTtl: 3600 });
    return count > NAME_CONTEST.maxPerHour;
  } catch (error) {
    // KV allows one write a second per key. A miscount never costs a real entry.
    console.error('name-ideas: rate limit check failed', error);
    return false;
  }
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const type = request.headers.get('Content-Type') ?? '';
  const wantsJson = type.includes('application/json');

  // The no-JS form lands back on the page with the outcome in the query string.
  const answer = (status: number, body: { ok: boolean; error?: string }) => {
    if (wantsJson) return Response.json(body, { status });
    const url = new URL(CONTEST_PAGE_PATH, request.url);
    if (body.ok) url.searchParams.set('thanks', '');
    else url.searchParams.set('error', body.error ?? 'Something went wrong.');
    return Response.redirect(url.toString(), 303);
  };

  let fields: Record<string, unknown>;
  try {
    fields = wantsJson
      ? await request.json()
      : Object.fromEntries((await request.formData()).entries());
  } catch {
    return answer(400, { ok: false, error: 'Something went wrong. Please try again.' });
  }

  if (!isContestOpen()) return answer(410, { ok: false, error: CLOSED_MESSAGE });

  const parsed = parseNameIdea(fields);
  if (!parsed.ok) return answer(400, { ok: false, error: parsed.error });

  if (!env.MV_STATE) {
    console.error('name-ideas: MV_STATE is not bound, entry dropped');
    return answer(503, { ok: false, error: "We couldn't save that right now. Please try again in a few minutes." });
  }

  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (await overLimit(env.MV_STATE, ip)) {
    return answer(429, { ok: false, error: "That's plenty for one hour. Come back later with more." });
  }

  try {
    await env.MV_STATE.put(nameIdeaKey(parsed.idea), JSON.stringify(parsed.idea));
  } catch (error) {
    console.error('name-ideas: KV put failed', error);
    return answer(503, { ok: false, error: "We couldn't save that right now. Please try again in a few minutes." });
  }

  // Tell the control group after answering the player. A failed post never
  // costs the entry, which is already stored.
  const botId = env.GROUPME_BOT_ID_TEST;
  if (botId) {
    const announce = async () => {
      const [first, ...rest] = formatIdea(parsed.idea);
      for (const message of packMessages([`💡 New league name idea\n${first}`, ...rest])) {
        await postAsBot(botId, message, { dryRun: env.GROUPME_DRY_RUN === '1' });
      }
    };
    waitUntil(announce().catch((error) => console.error('name-ideas: GroupMe post failed', error)));
  }

  return answer(200, { ok: true });
};
