# mattsvolleyball.com

Coed sand volleyball leagues in the Lake Norman area, NC. Built with Astro, Tailwind CSS, and deployed to Cloudflare Pages.

## Tech Stack

- **Node.js 24** (run `nvm use` and `npm ci` from the repo root)
- **Astro 7** (static output)
- **Tailwind CSS 4** via the Vite plugin, with theme tokens in `src/styles/global.css`
- **Cloudflare Pages** for hosting, plus Pages Functions for a small live registration API
- **Cloudflare R2** for image storage
- **Formspree** for contact form
- **TeamLinkt** for schedule, teams, standings, scores, and registration
- **GroupMe** for league chat, fed by scheduled bots running on GitHub Actions

## Getting Started

```bash
nvm use
npm ci
npm run dev      # Start dev server
npm run build    # Build to dist/
npm run preview  # Preview production build
npm run check:teamlinkt  # Validate season/division IDs against TeamLinkt
```

TeamLinkt maintenance notes and endpoint references live in [teamlinkt.md](teamlinkt.md). It is the runbook for setting up each new season.

### Local secrets

Neither file is committed.

- `.env` holds the R2 credentials (see [Deployment](#deployment-cloudflare-pages)). The build and the champions scripts read it.
- `.groupme.local.json` holds a GroupMe user access token as `{ "access_token": "..." }`. The GroupMe scripts read the token from the `GROUPME_TOKEN` environment variable, so pass it in when running one locally:

```bash
GROUPME_TOKEN=$(node -p "require('./.groupme.local.json').access_token") \
  npm run post:schedule -- --test --dry-run
```

## Project Structure

```text
.github/workflows/           # Scheduled GroupMe bots + daily site rebuild
emails/                      # HTML registration email templates
functions/api/               # Cloudflare Pages Functions (live registration status)
public/scripts/              # Browser script that refreshes register buttons
scripts/                     # GroupMe bots, TeamLinkt preflight, R2 champion tools
│   └── lib/mv.mjs           # Shared GroupMe, date, and config helpers for the bots
src/
├── components/
│   ├── Header.astro         # Sticky nav with mobile menu & dropdown
│   ├── Footer.astro         # 3-column footer with social links
│   ├── ChampionCard.astro   # Champion team card with R2 image support
│   ├── LeagueCard.astro     # League info card with registration state CTA
│   ├── SpotsCounter.astro   # "X of Y teams · Z spots left" placeholders
│   ├── UpcomingGames.astro  # Upcoming games widget
│   ├── FindYourNight.astro  # Home page league-night cards (reuses LeagueCard)
│   ├── ExternalRedirect.astro  # Instant redirect page to an external URL (currently unused)
│   ├── FAQAccordion.astro   # Accessible accordion
│   └── GalleryGrid.astro    # Responsive image grid
├── data/
│   └── champions.fallback.json  # Committed champions snapshot for R2 outages
├── lib/
│   ├── seasonConfig.ts      # Season/division ids, dates, caps, playoff nights
│   ├── registration.ts      # TeamLinkt scrape + regStatus logic
│   ├── spotsCounter.ts      # Browser-side spots-left counters
│   ├── teamCounts.ts        # Live team counts per division
│   ├── community.ts         # GroupMe links used across the site
│   ├── nameContest.ts       # Name the League deadline, prize, entry validation
│   └── champions.ts         # R2 object listing + champion filename parsing
├── layouts/
│   └── Layout.astro         # Base layout with SEO meta tags
├── pages/
│   ├── index.astro          # Home
│   ├── 404.astro
│   ├── champions.astro      # Hall of Champions
│   ├── contact.astro        # Contact form + social links
│   ├── name-the-league.astro  # League name contest: entry form (see Name the League contest)
│   ├── image-gallery.astro  # Photo gallery
│   ├── playlists.astro      # Curated playlists
│   ├── rainout-info.astro   # Weather/rainout policy
│   ├── terms.astro
│   ├── leagues/
│   │   ├── index.astro      # Leagues + FAQ
│   │   └── *.astro          # schedule/standings/scores/teams/team/playoffs/shuffle
│   └── rules/
│       ├── index.astro      # Rules home
│       └── skill-levels.astro
└── styles/
    └── global.css           # Tailwind config + custom classes
```

## Dynamic Registration & Season Status

The site automatically determines what to show based on live data from TeamLinkt. The logic lives in `src/lib/registration.ts` (`getRegistrationData()`), which scrapes TeamLinkt's registration page at build time.

Because the site is static, anything that depends on today's date is decided at build time. The [daily rebuild](#scheduled-jobs-github-actions) publishes those changes on their own.

### How `regStatus` works

The system resolves to one of four states:

| Status | Condition | Hero (home) |
| --- | --- | --- |
| `open` | Any registration window is currently open | "Sign Up for {SEASON}!" + Register Now |
| `coming-soon` | All registration windows are in the future | "{SEASON} Is Coming!" + opens date |
| `in-progress` | Current date is between season start and end dates | "{SEASON} Is Underway!" |
| `closed` | All registration windows have passed and season has ended | "Matt's Volleyball" (generic) |

The header's Register button (desktop and mobile menu) and the footer's Register Now link do not follow `regStatus`. They always link to the TeamLinkt registration page. Players are told to go to mattsvolleyball.com to register, and the build-time status goes stale when a deadline is extended, so the way in is on every page in every state. `mattsvolleyball.com/register` (`src/pages/register.astro`) is a short link to the same page for flyers and texts.

Season start/end dates are scraped from the TeamLinkt registration detail page ("Season Dates" field).

### Season transitions

- When you open registration for the **next** season on TeamLinkt (e.g., Summer while Spring is still playing), the site automatically switches to promoting the new season because it always picks the newest season.
- Registration windows and close dates come from TeamLinkt, so no manual content changes are needed for those.
- Before TeamLinkt publishes the forms there is nothing to scrape. For that window, `src/lib/seasonConfig.ts` carries the announcement: `UPCOMING_REG_OPEN_DATETIME`, `UPCOMING_SEASON_START_LABEL`, and `UPCOMING_REGULAR_SEASON_WEEKS`. Live data takes over on its own once the forms go public.
- `UPCOMING_SEASON_START_DATETIME` is the new season's first game day. On that date the home and leagues pages switch from "registration" to "the season is underway", the home page moves the schedule above the league nights, and the live data pages roll over to the new season. Because the rollover waits for the new season's first game, the old season stays up through its own playoffs and there is no playoff end date to guess.
- Playoff nights are listed by date on each season (`playoffDates`), because playoff games are sometimes entered in TeamLinkt as regular-season games and nothing in the API marks them. Games on those dates are labelled PLAYOFFS whichever way they were entered, and `PLAYOFFS_ACTIVE` follows the list, so there is no flag to remember.
- Registration forms are read through a `cid` link. TeamLinkt's bare find page lists only forms that are open right now, so before registration opens both the site and its visitors see nothing. See [teamlinkt.md](teamlinkt.md).
- Season ids, division ids, playoff dates, registration container ids, and the roster caps do need a manual update each season. [teamlinkt.md](teamlinkt.md) is the runbook, and `npm run check:teamlinkt` validates the result.

### Roster caps and the "spots left" counters

The home and leagues pages show a live "X of Y teams · Z spots left" line under each night. `src/lib/spotsCounter.ts` fills these in from TeamLinkt in the browser, so a slow or failed call never blocks the page. `src/components/SpotsCounter.astro` renders the placeholders.

Three cap shapes are supported, all in `src/lib/seasonConfig.ts`:

| Cap | Meaning | Counter |
| --- | --- | --- |
| `UPCOMING_MAX_TEAMS_BY_NIGHT` | A whole night shares one team cap, and the split between that night's divisions follows signups | One line per night, adding up both divisions |
| `UPCOMING_MAX_TEAMS_BY_DIVISION` | One division has its own team cap | One line per division |
| `UPCOMING_PLAYER_CAPS_BY_DIVISION` | Shuffle-style leagues where individuals fill one roster | One line per division, counted in players |

Fall 2026 caps Tuesday and Thursday by night (12 teams each) and Wednesday by players (30). The GroupMe registration digest (`npm run check:registration`) reads the same maps, so its report matches the site.

### Live register buttons between builds

Registration can open or close between daily builds. To keep the buttons current, `public/scripts/update-registration-cta.js` calls `/api/registration-status` after the page loads and updates any element marked with `data-cta-type`. That endpoint is a Cloudflare Pages Function (`functions/api/registration-status.ts`), cached for 5 minutes. `functions/api/registration.ts` returns the full scraped registration data as JSON.

`update-registration-cta.js` cannot import the config, so it holds the registration URL as text. [teamlinkt.md](teamlinkt.md) lists it among the files to check when registration links change.

### Where `regStatus` is used

- `src/pages/index.astro` - Hero heading, subtitle, and CTA buttons
- `src/pages/leagues/index.astro` - Hero badge, subtitle, and register button
- `src/pages/leagues/shuffle.astro` - Bottom CTA section
- `functions/api/registration-status.ts` + `public/scripts/update-registration-cta.js` - Live button updates after page load

## GroupMe Automation

The league's GroupMe chats are fed by Node scripts in `scripts/`. Shared helpers, including each night's GroupMe conversation ids, live in `scripts/lib/mv.mjs`.

| Script | npm script | What it does |
| --- | --- | --- |
| `post-daily-schedule.mjs` | `post:schedule` | Posts a screenshot of today's schedule to that night's topic (text fallback). On Wednesday Shuffle days it creates an RSVP calendar event instead. |
| `post-missing-scores.mjs` | `post:missing` | The morning after a game night, nudges each division's captains topic about unsubmitted scores. Silent when everything is scored. |
| `post-results.mjs` | `post:results` | Weekly recap: last week's set-by-set results and current standings, one message per division. |
| `post-registration-status.mjs` | `check:registration` | While registration is open, posts a spots-left digest to the main group when counts change. `--shuffle` posts to each player-cap night's own group instead. |
| `check-shuffle-rsvp.mjs` | `check:rsvp` | On shuffle Wednesdays, reads the RSVP count and posts either a "need a few more" nudge or a "we're on" confirmation. |
| `check-weather.mjs` | `check:weather` | On league nights, checks the NWS hourly forecast for the game window and warns when rain or storms look likely. The rainout call itself stays manual. |
| `bulk-add-members.mjs` | none | Adds registered players to the GroupMe groups from a TeamLinkt registration CSV export. Dry run unless `--send` is passed. |

Common flags (not every script takes every one; each script's header comment lists its own):

- `--dry-run` prints the message instead of posting
- `--test` routes posts to the Bot Test Group instead of the real chats
- `--date=YYYY-MM-DD` overrides "today" (Eastern time)
- `--force` skips the registration-window or game-day gate

All of them need `GROUPME_TOKEN`. See [Local secrets](#local-secrets) for running one locally.

When division ids change each season, also update `CAPTAINS_TOPICS` in `scripts/post-missing-scores.mjs` (see [teamlinkt.md](teamlinkt.md)).

### Scheduled jobs (GitHub Actions)

Each workflow in `.github/workflows/` runs on a schedule and can also be started by hand from the Actions tab, with inputs for dry run, test group, and date overrides. Times are Eastern daylight time; the crons are in UTC, so they run an hour earlier in winter, and GitHub can start scheduled jobs up to about 45 minutes late.

| Workflow | When | Runs |
| --- | --- | --- |
| `daily-rebuild.yml` | Daily, 1:10 AM | Triggers a Cloudflare Pages deploy so date-driven changes publish |
| `daily-schedule.yml` | Mon-Fri, 9:15 AM | `post-missing-scores.mjs`, then `post-daily-schedule.mjs` |
| `registration-alerts.yml` | Daily, 10:15 AM | `post-registration-status.mjs` |
| `shuffle-spots.yml` | Mon + Thu, 10:15 AM | `post-registration-status.mjs --shuffle` |
| `weekly-recap.yml` | Mon, 11:15 AM | `post-results.mjs` |
| `weather-check.yml` | Mon-Thu, 2:15 PM | `check-weather.mjs` |
| `shuffle-rsvp.yml` | Wed, 2:15 PM | `check-shuffle-rsvp.mjs` |

Repository secrets:

- `GROUPME_TOKEN` - GroupMe user access token (all bots)
- `GROUPME_BOT_ID`, `GROUPME_BOT_ID_TEST` - bot ids used as a fallback for posting to a group's main chat
- `CLOUDFLARE_DEPLOY_HOOK_URL` - Cloudflare Pages deploy hook for the daily rebuild

### Two-way bot and the site banner

`functions/api/groupme/[secret].ts` is the callback for the bots in the main chat and the Bot Test Group. GroupMe POSTs every message in those groups to it (bots can't see topics). The secret path segment keeps anyone else from calling it, since GroupMe doesn't sign callbacks. The logic lives in `src/lib/bot/`.

The bot only answers admins (`GROUPME_ADMIN_USER_IDS`); messages from anyone else are ignored.

| Message | Where | What happens |
| --- | --- | --- |
| `!schedule [day]` | Main chat or control group | The next game night's matchups (tonight if it's a league night). |
| `!standings [day]` | Main chat or control group | Current standings, one block per division. |
| `!spots` | Main chat or control group | Spots left against the registration caps (the same numbers as the site's counters). |
| `!help` | Main chat or control group | Lists the commands. In the control group, `help` also lists the banner commands. |
| `RAINOUT: <message>` | Control group | Puts a red banner on every page of the site. |
| `GAMES ON: <message>` | Control group | Same, as a green "games on" banner. |
| `STATUS` | Control group | Shows what the banner says right now. |
| `CLEAR` | Control group | Removes the banner. |
| `IDEAS` | Control group | Lists every league name idea sent in from `/name-the-league/`. |
| `VOTES` | Control group | Counts the league name vote: totals, then each ranked choice round, with 2026 players and everyone else counted separately. |

The control group is the private Bot Test Group. Banner commands are ignored in the main chat, and the bot never posts the call to players: whoever makes the call on game night announces it in that night's topic as usual. Banners expire on their own at 4 AM Eastern. They're stored in the `MV_STATE` KV namespace and served by `functions/api/site-status.ts` to `SiteStatusBanner.astro`. To give someone else access, add their GroupMe user id to `GROUPME_ADMIN_USER_IDS`, and add them to the Bot Test Group if they should set the banner.

Cloudflare Pages settings (Production):

- KV binding `MV_STATE`
- `GROUPME_CALLBACK_SECRET`: a long random string, also used in the callback URL
- `GROUPME_ADMIN_USER_IDS`: comma-separated GroupMe user ids the bot answers (Matt is `69767707`)
- `GROUPME_BOT_ID` (Matt's Bot, main chat) and `GROUPME_BOT_ID_TEST` (Test Bot, control group): the same values as the repository secrets

Then set the callback URL of Test Bot and Matt's Bot at [dev.groupme.com/bots](https://dev.groupme.com/bots) to `https://mattsvolleyball.com/api/groupme/<GROUPME_CALLBACK_SECRET>`. To try it locally without posting anything, run `wrangler pages dev dist --kv MV_STATE --binding GROUPME_DRY_RUN=1 ...` (plus the other bindings), and POST GroupMe-shaped JSON to the callback.

### Name the League contest

`/name-the-league/` (`src/pages/name-the-league.astro`) takes league name ideas: name, email, the league name and optional slogans (one per line, up to 20). The form posts to `functions/api/name-ideas.ts`, which stores each entry as its own key (`name-idea:<time>:<id>`) in the `MV_STATE` KV namespace and pings the control group through `GROUPME_BOT_ID_TEST`, so new ideas show up in the Bot Test Group as they arrive. `IDEAS` in that group lists them all. Emails are never posted to GroupMe; look the winner's up in the KV namespace in the Cloudflare dashboard. Entries are capped at 20 an hour per IP address, a hidden honeypot field drops bots, and late entries are refused once the deadline passes.

The deadline and limits live in `src/lib/nameContest.ts` (`NAME_CONTEST`). The home page's off-season hero is the contest while it's open; after the deadline the page says voting is next. The post for GroupMe, Facebook and Instagram is:

> Help us name the league! Send your idea, plus as many slogans as you can think of, at mattsvolleyball.com/name-the-league by Tuesday, Dec 29, and you'll get a vote too. Voting on the finalists starts Thursday, Dec 31, and we pick the name Sunday, Jan 3. If we go with your name, you get a free season plus swag with the new name on it.

To try it locally: `npx wrangler pages dev dist --kv MV_STATE --binding GROUPME_DRY_RUN=1 --binding GROUPME_BOT_ID_TEST=x` after `npm run build`, then submit the form at `http://localhost:8788/name-the-league/`.

### League name vote

`/vote/` (`src/pages/vote.astro`) lets people rank up to three finalists. Votes are counted by ranked choice and only guide the decision. Dates, finalists and the counting live in `src/lib/nameVote.ts`.

One vote each comes from a personal link, `/vote/?t=<token>`. Last year's players and everyone who sent in a name get theirs in the `name-vote` email from the private ops repo. Anyone else can enter their email on the page, and `functions/api/vote-link.ts` sends it through Brevo, up to 100 a day. The token is a keyed hash of the email address plus a signature, so nobody can make up a voter, the same inbox always gets the same link, and this site never holds the player list. `name+tag@` addresses and Gmail dots count as one inbox. Ballots are stored in `MV_STATE` as `name-vote:<voter id>`, so voting again replaces the first ballot. IP addresses and cookies aren't checked: players share Wi-Fi and phone carriers, and cookies are easy to clear.

To open voting:

1. Set `VOTE_SECRET` and `BREVO_API_KEY` in the Cloudflare Pages settings (Production) to the values in the ops repo's `.env`, then load the player ids with `email/vote-list.mjs` there.
2. Reserve the domains, then fill in `FINALISTS` with names and slogans and deploy. This repo is public, so the names are out once they're pushed. Leave out who sent them. In the same deploy, fill in `OTHER_IDEAS` with the rest of the ideas and a one-line reason each (the draft is in the ops repo, docs/other-ideas.md).
3. Send the `name-vote` email from the ops repo, to the players and then to the people who sent in a name.

Type `VOTES` in the Bot Test Group for the count. The 2026 players are counted apart from everyone else, using the hashed ids in the `vote-player-ids` KV key. The API refuses votes after `NAME_VOTE.closesAt`.

## Champions (R2 filename-driven)

Champions are not read from markdown files. The champions page reads image object keys from R2 and parses metadata from each filename.

Expected R2 key format:

```text
mattsvolleyball/images/champions/{year}/{season}_{day}_{division}_{team-name}.jpg
```

Examples:

```text
mattsvolleyball/images/champions/2026/spring_tuesday_competitive_spike-squad.jpg
mattsvolleyball/images/champions/2026/summer-i_thursday_recreational_beach-bums.jpg
```

Where this is implemented:

- `src/lib/champions.ts` (`getChampions()`)
- `src/pages/champions.astro`

### Adding champion photos

Use the champion wizard instead of naming and uploading files by hand:

```bash
npm run champions
```

It opens a local page (`http://127.0.0.1:4390`) where you:

1. Pick the season. It offers `CURRENT_SEASON` and `NEXT_SEASON` from `src/lib/seasonConfig.ts`, with the current season first.
2. Drop in the photos.
3. Pick each champion team from that season's TeamLinkt teams, grouped by night and division. This fills in the year, season, night and division. "Edit details" lets you override them, for example for an older season.
4. Drag the square crop, then upload.

The wizard builds the file name, crops the photo to 1200×1200 JPEG, uploads it to R2, and refreshes `src/data/champions.fallback.json`. Commit that file afterwards. A checklist shows which divisions already have a photo, and you get a warning before replacing an existing file. New photos go live at the nightly rebuild. To publish right away, set `CLOUDFLARE_DEPLOY_HOOK_URL` in `.env`, which adds a "Rebuild site now" button.

After each upload, the wizard also renames the original photo to `{year}/{R2 name}`, keeping its file type. It looks for the photo by name and size in `G:/My Drive/MattsVolleyball/pictures/Champions` and its year folders. To use a different folder, set `CHAMPION_PHOTOS_DIR` in `.env`. It never overwrites an existing file, and a checkbox on the page turns renaming off.

Export iPhone HEIC photos as JPEG first. The shared R2 and image code is in `scripts/lib/champions-r2.mjs`.

### Fallback snapshot

If the R2 credentials are missing, the listing fails, or R2 returns no results at build time, the champions page reads `src/data/champions.fallback.json` instead. The wizard refreshes it after each upload. If you change R2 any other way, refresh it by hand and commit it:

```bash
npm run sync:champions
```

## Installable app

The site installs to a phone's home screen: Android offers "Install app", and on iPhone it's Share > Add to Home Screen. The pieces:

- `public/manifest.webmanifest` holds the app name, colors, icons and shortcuts. The icons in `public/icons/` were made from the ball logo on the charcoal background.
- `public/sw.js` is the service worker. Pages load network-first, so a deploy shows up on the next load, and a copy of each visited page is kept for when there's no signal. Pages never visited fall back to `/offline/`. Hashed `/_assets/` files are cache-first. The `/api/` functions, calendar feeds, TeamLinkt and images always go to the network. Bump `VERSION` in it to clear every visitor's cache on their next visit.
- `MobileTabBar.astro` is the bottom tab bar below the `lg` breakpoint. It's the main way around in the installed app, which has no browser back button.

## Deployment (Cloudflare Pages)

- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Environment variables:**
  - `PUBLIC_R2_BASE_URL` = `https://r2.afterhoursds.com/mattsvolleyball`
  - `R2_ACCOUNT_ID` = Cloudflare account ID for the champions bucket
  - `R2_ACCESS_KEY_ID` = R2 access key ID (read/list permissions)
  - `R2_SECRET_ACCESS_KEY` = R2 secret access key
  - `R2_BUCKET_NAME` = bucket name

If the private R2 credentials are missing, the champions page falls back to the committed snapshot (see [Fallback snapshot](#fallback-snapshot)).

The `functions/` directory is deployed with the site as Cloudflare Pages Functions.

## Images

Images are served from Cloudflare R2 and referenced via `PUBLIC_R2_BASE_URL`. That includes the logo (`logos/vbenginelite.png`, used by the header, footer, and social preview image), champion photos, and the gallery.

## Registration Emails

`emails/` holds standalone HTML email templates for registration announcements: one league-wide, one for Wednesday Shuffle, and one for Monday 3v3 Coed. They are not part of the site build. Update the season details in them before each send.

## Contact Form

The contact form uses Formspree via `src/pages/contact.astro`.
Update the form `action` URL there if you switch Formspree projects.

## External Links

- [Registration](https://app.teamlinkt.com/register/find/mattsvolleyball)
- [Schedule/Teams/Standings/Scores](https://app.teamlinkt.com)
- [Facebook](https://www.facebook.com/groups/mattsvolleyball/)
- [Instagram](https://instagram.com/mattsvolleyball/)
- [GroupMe](https://groupme.com/join_group/115950918/jG3kZJ04)

## License

The code in this repository is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). You're welcome to read it, learn from it, and use it for noncommercial purposes. Commercial use requires permission.

The Matt's Volleyball name, logo, photos, and league content are not covered by the license and may not be reused.
