/**
 * Emails someone their own league name voting link: POST /api/vote-link { email }
 *
 * The link is the same one every time for an address, so asking again can't add
 * a second vote, and it has to be opened from that inbox. See src/lib/nameVote.ts.
 *
 * Env (Pages project settings): MV_STATE (KV), VOTE_SECRET, BREVO_API_KEY,
 * VOTE_EMAIL_DRY_RUN ('1' logs the link instead of emailing it, local only).
 */

import { NAME_VOTE, VOTE_CLOSES_LABEL, voteState, voteToken, voterId } from '../../src/lib/nameVote';
import { overLimit } from '../../src/lib/rateLimit';

interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

interface Env {
  MV_STATE?: KV;
  VOTE_SECRET?: string;
  BREVO_API_KEY?: string;
  VOTE_EMAIL_DRY_RUN?: string;
}

const DAY = 86400;
const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status });
const TRY_AGAIN = "We couldn't send your link right now. Please try again later.";

function linkEmail(link: string): { subject: string; htmlContent: string; textContent: string } {
  const intro = `Rank your top three names for the league by ${VOTE_CLOSES_LABEL}.`;
  const note = "This link is just for you, so please don't forward it. You can use it again to change your vote. If you didn't ask for it, you can ignore this email.";
  return {
    subject: 'Your voting link',
    textContent: `${intro}\n\n${link}\n\n${note}\n\nMatt's Volleyball\n`,
    htmlContent: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Your voting link</title></head>
<body style="margin:0;padding:24px 16px;background-color:#FFFFFF;color:#363133;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:17px;line-height:1.55;">
<p style="margin:0 0 20px;">${intro}</p>
<p style="margin:0 0 24px;"><a href="${link}" style="display:inline-block;background-color:#BB4430;border-radius:4px;padding:14px 32px;font-weight:700;color:#FFFFFF;text-decoration:none;">Vote now</a></p>
<p style="margin:0 0 20px;">${note}</p>
<p style="margin:0;">Matt's Volleyball</p>
</body></html>`,
  };
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const dryRun = env.VOTE_EMAIL_DRY_RUN === '1';
  if (!env.MV_STATE || !env.VOTE_SECRET || (!env.BREVO_API_KEY && !dryRun)) {
    console.error('vote-link: MV_STATE, VOTE_SECRET or BREVO_API_KEY is not set');
    return fail(503, TRY_AGAIN);
  }

  const state = voteState();
  if (state === 'closed') return fail(410, `Voting closed ${VOTE_CLOSES_LABEL}. Thanks for playing along!`);
  if (state === 'soon') return fail(409, `Voting starts ${NAME_VOTE.opensLabel}.`);

  const body = (await request.json().catch(() => null)) as { email?: unknown; website?: unknown } | null;
  // Honeypot: real people never see this field.
  if (body?.website) return fail(400, TRY_AGAIN);
  const email = String(body?.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) {
    return fail(400, 'Enter a valid email address.');
  }

  const voter = await voterId(email, env.VOTE_SECRET);
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const { linksPerIpHourly, linksPerVoterDaily, linksDaily } = NAME_VOTE;
  if (await overLimit(env.MV_STATE, `vote-link:ip:${ip}`, linksPerIpHourly, 3600)) {
    return fail(429, 'Too many links were requested from your connection. Try again in an hour.');
  }
  if (await overLimit(env.MV_STATE, `vote-link:voter:${voter}`, linksPerVoterDaily, DAY)) {
    return fail(429, 'We already sent your link. Check your spam folder.');
  }
  // Brevo's free plan sends 300 emails a day, shared with the league's own email.
  const today = new Date().toISOString().slice(0, 10);
  if (await overLimit(env.MV_STATE, `vote-link:day:${today}`, linksDaily, DAY)) {
    console.error(`vote-link: daily limit of ${linksDaily} reached`);
    return fail(429, "We've sent all the links we can today. Please try again tomorrow.");
  }

  const link = `${new URL(request.url).origin}/vote/?t=${await voteToken(voter, env.VOTE_SECRET)}`;
  if (dryRun) {
    console.log(`[dry-run] voting link for ${email}: ${link}`);
    return Response.json({ ok: true });
  }

  const sender = { name: "Matt's Volleyball", email: 'matt@mattsvolleyball.com' };
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY!, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender, replyTo: sender, to: [{ email }], ...linkEmail(link), tags: ['vote-link'] }),
  }).catch(() => null);
  if (!res?.ok) {
    console.error(`vote-link: Brevo answered ${res?.status ?? 'nothing'}`);
    return fail(503, TRY_AGAIN);
  }
  return Response.json({ ok: true });
};
