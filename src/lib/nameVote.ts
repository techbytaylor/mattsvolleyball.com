// The league name vote: each player from last year ranks up to three finalists.
// The result guides the decision, it doesn't make it.
//
// Shared by the page (src/pages/vote.astro), the Pages Function that stores
// ballots (functions/api/name-vote.ts) and the VOTES bot command.
//
// One vote per player comes from the link, not from IP addresses or cookies.
// Every player is emailed a link holding a voter id and a signature made with
// VOTE_SECRET (localvolleyballco-ops, email/vote-link.mjs). Ballots live in the
// MV_STATE KV namespace under `name-vote:<voter id>`, so voting again replaces
// the first ballot instead of adding one. The id is a keyed hash of the email
// address, so this site never holds the player list.

import { hasEtDatetimePassed } from './seasonConfig';

export interface Finalist {
  name: string;
  /** A few favorites to show under the name. */
  slogans: string[];
}

export const NAME_VOTE = {
  /** How players read the first day of voting. */
  opensLabel: 'Thursday, December 31',
  /** Last moment to vote, Eastern 'YYYY-MM-DD HH:MM:SS'. */
  closesAt: '2027-01-02 23:59:59',
  maxPicks: 3,
};

/**
 * The names on the ballot. Voting opens on the deploy that fills this in. This
 * repo is public, so leave it empty until the domains are reserved. Never add
 * who sent a name in.
 */
export const FINALISTS: Finalist[] = [];

export const VOTE_CLOSES_LABEL = new Date(`${NAME_VOTE.closesAt.slice(0, 10)}T12:00:00Z`)
  .toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

export const NAME_VOTE_PREFIX = 'name-vote:';

export type VoteState = 'soon' | 'open' | 'closed';

export function voteState(now: Date = new Date()): VoteState {
  if (hasEtDatetimePassed(NAME_VOTE.closesAt, now)) return 'closed';
  return FINALISTS.length > 0 ? 'open' : 'soon';
}

/** A finalist's id on a ballot: its name in lowercase with dashes. */
export function finalistId(finalist: Finalist): string {
  return finalist.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** The voter id from a link's token, or null when the signature doesn't match. */
export async function voterFromToken(token: string, secret: string): Promise<string | null> {
  const match = /^([\w-]{22})\.([\w-]{43})$/.exec(token);
  if (!match) return null;
  const [, voter, signature] = match;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const bytes = Uint8Array.from(atob(signature.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  return (await crypto.subtle.verify('HMAC', key, bytes, encoder.encode(`vote:${voter}`))) ? voter : null;
}

/** Check a ballot: one to three different finalists, favorite first. */
export function parsePicks(value: unknown, finalists: Finalist[] = FINALISTS): { ok: true; picks: string[] } | { ok: false; error: string } {
  const ids = new Set(finalists.map(finalistId));
  if (!Array.isArray(value) || value.length === 0) return { ok: false, error: 'Pick at least one name.' };
  if (value.length > NAME_VOTE.maxPicks) return { ok: false, error: `Pick up to ${NAME_VOTE.maxPicks} names.` };
  if (new Set(value).size !== value.length || !value.every((id) => ids.has(id))) {
    return { ok: false, error: 'The list of names has changed. Reload the page and vote again.' };
  }
  return { ok: true, picks: value };
}

export interface Round {
  /** Votes for each name still in, most first. */
  counts: [id: string, votes: number][];
  /** The name dropped after this round. */
  out?: string;
  /** Nothing separated the bottom names, so ballot order decided who dropped. */
  coinToss?: boolean;
}

export interface Tally {
  rounds: Round[];
  /** More than one when the last round ends in a tie. Empty with no votes. */
  winners: string[];
}

/**
 * Ranked choice (instant runoff). Each ballot counts for its highest pick still
 * in. Until someone has more than half, the name with the fewest votes drops
 * and its ballots move to their next pick. A tie at the bottom goes to the name
 * that did worse in earlier rounds, then to the one on fewer ballots.
 */
export function tally(ballots: string[][], ids: string[]): Tally {
  let left = [...ids];
  const rounds: Round[] = [];
  const mentions = (id: string) => ballots.filter((b) => b.includes(id)).length;

  while (left.length > 0) {
    const votes = new Map(left.map((id) => [id, 0]));
    for (const ballot of ballots) {
      const pick = ballot.find((id) => votes.has(id));
      if (pick) votes.set(pick, votes.get(pick)! + 1);
    }
    const counts = [...votes].sort((a, b) => b[1] - a[1]);
    const total = counts.reduce((sum, [, n]) => sum + n, 0);
    const round: Round = { counts };
    rounds.push(round);

    if (total === 0) return { rounds, winners: [] };
    if (counts[0][1] * 2 > total || left.length === 1) return { rounds, winners: [counts[0][0]] };
    if (counts.every(([, n]) => n === counts[0][1]) && left.length === 2) return { rounds, winners: left };

    const fewest = counts.at(-1)![1];
    let last = counts.filter(([, n]) => n === fewest).map(([id]) => id);
    const keepLowest = (score: (id: string) => number) => {
      const low = Math.min(...last.map(score));
      last = last.filter((id) => score(id) === low);
    };
    for (const earlier of rounds.slice(0, -1).reverse()) {
      if (last.length > 1) keepLowest((id) => earlier.counts.find(([c]) => c === id)![1]);
    }
    if (last.length > 1) keepLowest(mentions);
    round.coinToss = last.length > 1 && mentions(last[0]) > 0;
    round.out = last.at(-1)!;
    left = left.filter((id) => id !== round.out);
  }
  return { rounds, winners: [] };
}

/** Sections for the VOTES command. Totals only: ballots are stored without names. */
export function formatVoteReport(ballots: string[][], finalists: Finalist[] = FINALISTS, now: Date = new Date()): string[] {
  if (ballots.length === 0) return ['🗳️ No votes yet.'];
  const names = new Map(finalists.map((f) => [finalistId(f), f.name]));
  const name = (id: string) => names.get(id) ?? id;
  const { rounds, winners } = tally(ballots, [...names.keys()]);

  const state = voteState(now) === 'closed' ? 'final' : `open until ${VOTE_CLOSES_LABEL}`;
  const picks = rounds[0].counts.map(([id]) => {
    const at = [0, 1, 2].map((place) => ballots.filter((b) => b[place] === id).length);
    return `${name(id)}: ${at.join(' / ')}`;
  });
  const steps = rounds.map(({ counts, out, coinToss }, i) => {
    const line = `Round ${i + 1}: ${counts.map(([id, n]) => `${name(id)} ${n}`).join(', ')}`;
    return out ? `${line}\n${name(out)} is out${coinToss ? ' (dead even with another name, so this was arbitrary)' : ''}.` : line;
  });
  const lead = winners.length > 1
    ? `🤝 Tied: ${winners.map(name).join(' and ')}`
    : `🏆 ${voteState(now) === 'closed' ? 'Winner' : 'Leading'}: ${name(winners[0])}`;

  return [
    `🗳️ ${ballots.length} vote${ballots.length === 1 ? '' : 's'} (${state})\n${lead}`,
    `First / second / third picks\n${picks.join('\n')}`,
    ...steps,
  ];
}
