// The "Name the League" contest: players send in name ideas, the finalists go
// to a player vote, and the winner gets a free season plus swag.
//
// Shared by the page (src/pages/name-the-league.astro), the home page callout,
// the Pages Function that stores entries (functions/api/name-ideas.ts) and the
// IDEAS bot command. Entries live in the MV_STATE KV namespace under
// `name-idea:<ISO time>:<id>`, one key per entry, so nothing is overwritten.

import { hasEtDatetimePassed } from './seasonConfig';

export const NAME_CONTEST = {
  /** Last moment to send an idea, Eastern 'YYYY-MM-DD HH:MM:SS'. */
  closesAt: '2026-12-29 23:59:59',
  /**
   * Ideas one IP address can send in an hour. Set well above what one person
   * needs: phones on the same carrier or Wi-Fi can share an address.
   */
  maxPerHour: 20,
};

/** The deadline as players read it, e.g. "Tuesday, December 29". */
export const CONTEST_CLOSES_LABEL = new Date(`${NAME_CONTEST.closesAt.slice(0, 10)}T12:00:00Z`)
  .toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

export const NAME_IDEA_PREFIX = 'name-idea:';
export const CONTEST_PAGE_PATH = '/name-the-league/';

export function isContestOpen(now: Date = new Date()): boolean {
  return !hasEtDatetimePassed(NAME_CONTEST.closesAt, now);
}

export interface NameIdea {
  /** The league name. */
  idea: string;
  name: string;
  email: string;
  /** Optional taglines, as many as they like. */
  slogans: string[];
  /** ISO time the entry arrived. */
  at: string;
}

export const LIMITS = { idea: 40, name: 60, email: 120, slogan: 120, slogans: 20 } as const;

type Fields = Record<string, unknown>;

const text = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Check a submission. Returns the clean entry, or the first problem in words a
 * player can act on. `website` is the honeypot: real people never see it, so
 * anything in it means a bot filled every field.
 */
export function parseNameIdea(fields: Fields, now: Date = new Date()): { ok: true; idea: NameIdea } | { ok: false; error: string } {
  if (text(fields.website, 10)) return { ok: false, error: 'Something went wrong. Please try again.' };
  const idea = text(fields.idea, LIMITS.idea + 1);
  const name = text(fields.name, LIMITS.name + 1);
  const email = text(fields.email, LIMITS.email + 1).toLowerCase();
  // One per line.
  const slogans = [...new Set(
    String(fields.slogans ?? '').split(/[\r\n]+/).map((line) => text(line, LIMITS.slogan + 1)).filter(Boolean),
  )];

  if (idea.length < 2) return { ok: false, error: 'Type the name you have in mind.' };
  if (idea.length > LIMITS.idea) return { ok: false, error: `Keep the name under ${LIMITS.idea} characters.` };
  if (name.length < 2) return { ok: false, error: 'Add your name so we know who to credit.' };
  if (name.length > LIMITS.name) return { ok: false, error: 'That name is too long.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > LIMITS.email) {
    return { ok: false, error: 'Enter a valid email so we can reach you if you win.' };
  }
  if (slogans.length > LIMITS.slogans) return { ok: false, error: `That's a lot of slogans! Send up to ${LIMITS.slogans} at a time.` };
  if (slogans.some((s) => s.length > LIMITS.slogan)) return { ok: false, error: `Keep each slogan under ${LIMITS.slogan} characters, one per line.` };

  return { ok: true, idea: { idea, name, email, slogans, at: now.toISOString() } };
}

/** KV key for an entry: sorts by arrival, and two entries in the same millisecond stay apart. */
export function nameIdeaKey(idea: NameIdea, id: string = crypto.randomUUID().slice(0, 8)): string {
  return `${NAME_IDEA_PREFIX}${idea.at}:${id}`;
}

/**
 * One entry for the control group: the name and who sent it, then the slogans.
 * Split every five slogans so packMessages can keep each post under GroupMe's limit.
 */
export function formatIdea(idea: NameIdea): string[] {
  const lines = (idea.slogans ?? []).map((s) => `• ${s}`);
  const sections = [[`“${idea.idea}” — ${idea.name}`, ...lines.slice(0, 5)].join('\n')];
  for (let i = 5; i < lines.length; i += 5) sections.push(lines.slice(i, i + 5).join('\n'));
  return sections;
}

/** Sections for the IDEAS command: a heading, then every entry. Emails stay in KV, out of the group chat. */
export function formatIdeasReport(ideas: NameIdea[], now: Date = new Date()): string[] {
  if (ideas.length === 0) return ['💡 No league name ideas yet.'];
  const status = isContestOpen(now) ? `open until ${CONTEST_CLOSES_LABEL}` : 'closed';
  const header = `💡 ${ideas.length} league name idea${ideas.length === 1 ? '' : 's'} (${status})`;
  const lines = ideas.flatMap((idea, i) => {
    const [first, ...rest] = formatIdea(idea);
    return [`${i + 1}. ${first}`, ...rest];
  });
  return [header, ...lines];
}
