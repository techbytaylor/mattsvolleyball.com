// The home page's promo hero, as words and as data.
//
// When the league has something to push that isn't a season (the "Name the
// League" contest, then the vote on the names), it takes the hero on the home
// page. The same words are published at /hero.json, which the league's app
// reads to show the same thing on its own Home. One source: change the words
// here and both follow. See src/pages/hero.json.ts.

import { BUILD_NOW, IS_OFFSEASON } from './seasonConfig';
import { CONTEST_CLOSES_LABEL, CONTEST_PAGE_PATH, NAME_CONTEST, isContestOpen } from './nameContest';
import { NAME_VOTE, VOTE_CLOSES_LABEL, VOTE_PAGE_PATH, voteState } from './nameVote';

/** What a promo hero says. PromoHero.astro and /hero.json both read these. */
export interface PromoCopy {
  /** The short line above the headline. */
  lead: string;
  headline: string;
  /** Followed by the deadline: "Send your ideas by Tuesday, December 29." */
  linePrefix: string;
  deadline: string;
  action: string;
  /** Names the button in analytics. */
  cta: string;
}

export const NAME_CONTEST_COPY: PromoCopy = {
  lead: 'Help us name the league',
  headline: 'Win a free season plus swag',
  linePrefix: 'Send your ideas by',
  deadline: CONTEST_CLOSES_LABEL,
  action: 'Send your idea',
  cta: 'name-the-league',
};

export const NAME_VOTE_COPY: PromoCopy = {
  lead: 'The names are in',
  headline: 'Vote for our new name',
  linePrefix: 'Rank your top three by',
  deadline: VOTE_CLOSES_LABEL,
  action: 'Vote now',
  cta: 'name-vote',
};

/** A promo hero as the app receives it. Paths are relative to the site. */
export interface HomePromo {
  kind: 'name-contest' | 'name-vote';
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

const promo = (kind: HomePromo['kind'], copy: PromoCopy, path: string, image: HomePromo['image'], closes: string): HomePromo => ({
  kind,
  lead: copy.lead,
  headline: copy.headline,
  line: `${copy.linePrefix} ${copy.deadline}.`,
  action: { label: copy.action, path },
  image,
  closes,
});

/**
 * The promo that has the hero right now, or null when the hero belongs to
 * the season. Between seasons only: registration always outranks it. The vote
 * takes over on the deploy that fills in the ballot (FINALISTS); until then
 * the contest has the hero while ideas are still being taken.
 */
export function homePromo(now: Date = BUILD_NOW): HomePromo | null {
  if (!IS_OFFSEASON) return null;
  if (voteState(now) === 'open') {
    return promo('name-vote', NAME_VOTE_COPY, VOTE_PAGE_PATH,
      { path: '/images/vote-shirts.png', width: 1120, height: 840, alt: 'Three league shirts numbered 1, 2 and 3' }, NAME_VOTE.closesAt);
  }
  if (isContestOpen(now)) {
    return promo('name-contest', NAME_CONTEST_COPY, CONTEST_PAGE_PATH,
      { path: '/images/contest-shirt.png', width: 560, height: 488, alt: 'A blank league shirt that says Name goes here, with a ticket for a free season' }, NAME_CONTEST.closesAt);
  }
  return null;
}
