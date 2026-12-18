/**
 * The league name vote: /api/name-vote
 *
 *   GET   returns the ballot already stored for this link, if there is one
 *   POST  { picks: [finalist ids, favorite first] } saves or replaces it
 *
 * Both need `Authorization: Bearer <token>`, the token from the player's own
 * emailed link. See src/lib/nameVote.ts for how the links and storage work.
 *
 * Env (Pages project settings): MV_STATE (KV), VOTE_SECRET (the same value as
 * in the localvolleyballco-ops .env).
 */

import { NAME_VOTE_PREFIX, VOTE_CLOSES_LABEL, parsePicks, voteState, voterFromToken } from '../../src/lib/nameVote';

interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { metadata?: unknown }): Promise<void>;
}

interface Env {
  MV_STATE?: KV;
  VOTE_SECRET?: string;
}

const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status });
const TRY_AGAIN = "Voting isn't working right now. Please try again in a few minutes.";

/** The voter and storage for this request, or the response that turns it away. */
async function check(request: Request, env: Env): Promise<{ key: string; kv: KV } | Response> {
  if (!env.MV_STATE || !env.VOTE_SECRET) {
    console.error('name-vote: MV_STATE or VOTE_SECRET is not set');
    return fail(503, TRY_AGAIN);
  }
  const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const voter = await voterFromToken(token, env.VOTE_SECRET);
  if (!voter) return fail(401, "That voting link isn't complete. Open it again from your email, or enter your email for a new one.");
  const state = voteState();
  if (state === 'closed') return fail(410, `Voting closed ${VOTE_CLOSES_LABEL}. Thanks for playing along!`);
  if (state === 'soon') return fail(409, "Voting hasn't started yet.");
  return { key: `${NAME_VOTE_PREFIX}${voter}`, kv: env.MV_STATE };
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const voter = await check(request, env);
  if (voter instanceof Response) return voter;
  try {
    const raw = await voter.kv.get(voter.key);
    return Response.json({ ok: true, picks: raw ? JSON.parse(raw).picks : [] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('name-vote: KV get failed', error);
    return fail(503, TRY_AGAIN);
  }
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const voter = await check(request, env);
  if (voter instanceof Response) return voter;

  const body = (await request.json().catch(() => null)) as { picks?: unknown } | null;
  const parsed = parsePicks(body?.picks);
  if (!parsed.ok) return fail(400, parsed.error);

  try {
    const { picks } = parsed;
    // The metadata copy lets the VOTES command count every ballot from one listing.
    await voter.kv.put(voter.key, JSON.stringify({ picks, at: new Date().toISOString() }), { metadata: { picks } });
  } catch (error) {
    console.error('name-vote: KV put failed', error);
    return fail(503, "We couldn't save your vote. Please try again in a minute.");
  }
  return Response.json({ ok: true });
};
