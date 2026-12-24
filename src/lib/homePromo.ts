// The home page's promo hero, as words and as data.
//
// When the league has something to push that isn't a season (today: the
// "Name the League" contest), it takes the hero on the home page. The same
// words are published at /hero.json, which the league's app reads to show
// the same thing on its own Home. One source: change the words here and
// both follow. See src/pages/hero.json.ts.

import { BUILD_NOW, IS_OFFSEASON } from './seasonConfig';
import { CONTEST_CLOSES_LABEL, CONTEST_PAGE_PATH, NAME_CONTEST, isContestOpen } from './nameContest';

/** What the contest hero says. NameContestHero.astro and /hero.json both read these. */
export const NAME_CONTEST_COPY = {
  lead: 'Help us name the league',
  headline: 'Win a free season plus swag',
  /** Followed by the deadline: "Send your ideas by Tuesday, December 29." */
  linePrefix: 'Send your ideas by',
  action: 'Send your idea',
} as const;

/** A promo hero as the app receives it. Paths are relative to the site. */
export interface HomePromo {
  kind: 'name-contest';
  /** The short line above the headline. */
  lead: string;
  headline: string;
  /** One sentence under it. */
  line: string;
  action: { label: string; path: string };
  /** A picture for it, as a path on this site. */
  image: { path: string; width: number; height: number; alt: string };
  /** When it stops being true, Eastern 'YYYY-MM-DD HH:MM:SS'. The app hides it after this even if this site hasn't rebuilt. */
  closes: string;
}

/**
 * The promo that has the hero right now, or null when the hero belongs to
 * the season. The contest has it while the league is between seasons and
 * ideas are still being taken; registration always outranks it.
 */
export function homePromo(now: Date = BUILD_NOW): HomePromo | null {
  if (!IS_OFFSEASON || !isContestOpen(now)) return null;
  return {
    kind: 'name-contest',
    lead: NAME_CONTEST_COPY.lead,
    headline: NAME_CONTEST_COPY.headline,
    line: `${NAME_CONTEST_COPY.linePrefix} ${CONTEST_CLOSES_LABEL}.`,
    action: { label: NAME_CONTEST_COPY.action, path: CONTEST_PAGE_PATH },
    image: { path: '/images/contest-shirt.png', width: 560, height: 488, alt: 'A blank league shirt that says Name goes here, with a ticket for a free season' },
    closes: NAME_CONTEST.closesAt,
  };
}
