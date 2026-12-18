/**
 * GroupMe bot callback: POST /api/groupme/<GROUPME_CALLBACK_SECRET>
 *
 * GroupMe posts every message in a bot's group here (the main chat only: bots
 * can't see topics). GroupMe doesn't sign callbacks, so the secret in the path
 * is what keeps others from calling it; only the bot's owner can see the URL.
 *
 * The bot only answers admins (GROUPME_ADMIN_USER_IDS); everyone else is ignored.
 * - Main chat and control group: !schedule, !standings, !spots, !help.
 * - Control group (the private Bot Test Group) only: RAINOUT /
 *   GAMES ON / CLEAR set the site banner, STATUS shows it, IDEAS lists the
 *   league name ideas players have sent in, VOTES counts the name vote, and
 *   HELP lists these alongside the public commands. Nothing is posted to
 *   players: the person who makes the call announces it in the night's topic
 *   as usual.
 *
 * Env (Pages project settings, as secrets):
 *   MV_STATE                 KV namespace binding
 *   GROUPME_CALLBACK_SECRET  the path segment above
 *   GROUPME_ADMIN_USER_IDS   comma-separated GroupMe user ids allowed to set the banner
 *   GROUPME_BOT_ID           bot in the main group
 *   GROUPME_BOT_ID_TEST      bot in the control group
 *   GROUPME_DRY_RUN          '1' to log replies instead of sending (local testing)
 */

import { parseCommand, replyFor, statusWording, etToday } from '../../../src/lib/bot/commands';
import { postAsBot, packMessages, MAIN_GROUP_ID, CONTROL_GROUP_ID } from '../../../src/lib/bot/groupme';
import { NAME_IDEA_PREFIX, formatIdeasReport, type NameIdea } from '../../../src/lib/nameContest';
import { NAME_VOTE_PREFIX, PLAYER_IDS_KEY, formatVoteReport } from '../../../src/lib/nameVote';
import { STATUS_KEY, secondsUntilEtFourAm, type SiteStatus } from '../../../src/lib/bot/siteStatus';

interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(opts: { prefix: string; cursor?: string }): Promise<{ keys: { name: string; metadata?: unknown }[]; list_complete: boolean; cursor?: string }>;
}

interface Env {
  MV_STATE?: KV;
  GROUPME_CALLBACK_SECRET?: string;
  GROUPME_ADMIN_USER_IDS?: string;
  GROUPME_BOT_ID?: string;
  GROUPME_BOT_ID_TEST?: string;
  GROUPME_DRY_RUN?: string;
}

interface GroupMeMessage {
  group_id?: string;
  user_id?: string;
  sender_type?: string; // 'user' | 'bot' | 'system'
  text?: string | null;
}

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Every key under a prefix, across as many pages as it takes. */
async function listKeys(kv: KV, prefix: string): Promise<{ name: string; metadata?: unknown }[]> {
  const keys: { name: string; metadata?: unknown }[] = [];
  let cursor: string | undefined;
  do {
    const page = await kv.list({ prefix, cursor });
    keys.push(...page.keys);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return keys;
}

/** Every stored league name idea, oldest first (the keys sort by arrival time). */
async function readIdeas(kv: KV): Promise<NameIdea[]> {
  const names = (await listKeys(kv, NAME_IDEA_PREFIX)).map((k) => k.name);
  const raw = await Promise.all(names.sort().map((name) => kv.get(name)));
  return raw.filter((r): r is string => Boolean(r)).map((r) => JSON.parse(r) as NameIdea);
}

async function handle(msg: GroupMeMessage, env: Env): Promise<void> {
  const inControlGroup = msg.group_id === CONTROL_GROUP_ID;
  const botId = inControlGroup ? env.GROUPME_BOT_ID_TEST : env.GROUPME_BOT_ID;
  if (!botId) return;
  const reply = (text: string) => postAsBot(botId, text, { dryRun: env.GROUPME_DRY_RUN === '1' });

  // Only admins get answers. Banner commands also have to come from the
  // private control group, so nothing said in the main chat can change the site.
  const admins = (env.GROUPME_ADMIN_USER_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!msg.user_id || !admins.includes(msg.user_id)) return;
  const cmd = parseCommand(msg.text ?? '', inControlGroup);
  if (!cmd) return;

  try {
    if (cmd.type === 'show-status' || cmd.type === 'status' || cmd.type === 'clear') {
      if (!env.MV_STATE) {
        await reply('⚠️ Banner storage (MV_STATE) isn\'t set up, so nothing changed.');
        return;
      }
      if (cmd.type === 'show-status') {
        const raw = await env.MV_STATE.get(STATUS_KEY);
        const current: SiteStatus | null = raw ? JSON.parse(raw) : null;
        await reply(current
          ? `The site shows: ${current.kind === 'rainout' ? '🌧️ RAINOUT' : '✅ GAMES ON'}: "${current.message}" (until 4 AM, CLEAR removes it)`
          : 'No banner on the site right now.');
        return;
      }
      if (cmd.type === 'clear') {
        await env.MV_STATE.delete(STATUS_KEY);
        await reply('🧹 Site banner cleared.');
        return;
      }
      const day = cmd.day ?? etToday();
      const { banner } = statusWording(cmd.kind, cmd.message, day);
      const status: SiteStatus = { kind: cmd.kind, message: banner, day, setAt: new Date().toISOString() };
      await env.MV_STATE.put(STATUS_KEY, JSON.stringify(status), { expirationTtl: secondsUntilEtFourAm() });
      await reply(`✅ Banner is up on mattsvolleyball.com until 4 AM: "${banner}" (CLEAR removes it)`);
      return;
    }

    if (cmd.type === 'ideas') {
      if (!env.MV_STATE) {
        await reply('⚠️ Storage (MV_STATE) isn\'t set up, so there is nothing to list.');
        return;
      }
      for (const text of packMessages(formatIdeasReport(await readIdeas(env.MV_STATE)))) await reply(text);
      return;
    }

    if (cmd.type === 'votes') {
      if (!env.MV_STATE) {
        await reply('⚠️ Storage (MV_STATE) isn\'t set up, so there is nothing to count.');
        return;
      }
      const ballots = (await listKeys(env.MV_STATE, NAME_VOTE_PREFIX)).map((k) => ({
        voter: k.name.slice(NAME_VOTE_PREFIX.length),
        picks: (k.metadata as { picks?: string[] })?.picks ?? [],
      }));
      const players = await env.MV_STATE.get(PLAYER_IDS_KEY);
      for (const text of packMessages(formatVoteReport(ballots, players ? new Set(JSON.parse(players)) : null))) await reply(text);
      return;
    }

    for (const text of await replyFor(cmd)) await reply(text);
  } catch (error) {
    console.error('GroupMe command failed:', error);
    await reply("Couldn't reach TeamLinkt right now. Try again in a minute.").catch(() => {});
  }
}

export const onRequestPost: PagesFunction<Env> = async ({ params, request, env, waitUntil }) => {
  const expected = env.GROUPME_CALLBACK_SECRET;
  if (!expected || !sameSecret(String(params.secret ?? ''), expected)) {
    return new Response('Not found', { status: 404 });
  }

  let msg: GroupMeMessage;
  try {
    msg = await request.json();
  } catch {
    return new Response('Bad request', { status: 400 });
  }

  // Never answer bots (including ourselves) or system notices, and only act
  // in the groups this bot serves.
  if (msg.sender_type === 'user' && (msg.group_id === MAIN_GROUP_ID || msg.group_id === CONTROL_GROUP_ID)) {
    // Answer GroupMe right away; the work (TeamLinkt fetches, replies) continues in the background.
    waitUntil(handle(msg, env));
  }
  return new Response('ok');
};
