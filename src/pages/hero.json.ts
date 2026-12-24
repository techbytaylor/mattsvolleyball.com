// /hero.json: what the home page's hero is pushing right now, as data.
//
// The league's app reads this to show the same promo on its Home, so the
// website and the app can't say different things. `promo` is null when the
// hero belongs to the season (the app words that itself from the league's
// database). Built with the site, like the page it mirrors. Addresses are
// absolute so the app never has to guess the host. public/_headers lets the
// app's web build read it from another origin.

import type { APIRoute } from 'astro';
import { homePromo } from '../lib/homePromo';

export const GET: APIRoute = ({ site }) => {
  const promo = homePromo();
  const at = (path: string) => new URL(path, site).toString();
  const body = {
    version: 1,
    promo: promo && {
      ...promo,
      action: { label: promo.action.label, url: at(promo.action.path) },
      image: { url: at(promo.image.path), width: promo.image.width, height: promo.image.height, alt: promo.image.alt },
    },
  };
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
