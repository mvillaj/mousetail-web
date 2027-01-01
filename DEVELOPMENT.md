# Development notes

Additional setup, maintenance, and implementation details for Mousetail. See [README.md](README.md) for the project overview and quick start.

## Local development

Requires **Node 22.9 or newer** (the API uses the built-in `node:sqlite` and
`--env-file-if-exists`, so there is no native module to compile and no dotenv).

Sign-in is handled by [Clerk](https://clerk.com), so Clerk credentials are required. copy `.env.example` to `.env` and fill in the keys from your
Clerk dashboard (API keys). The API refuses to start without them and the client
refuses to boot.

```bash
cp .env.example .env   # then paste your Clerk keys into it
corepack enable pnpm   # once per machine; picks up the pinned pnpm version
pnpm install
pnpm seed         # demo coffees, profiles and a dial-in in progress
pnpm dev          # API on :4000, app on http://localhost:5173
```

Create an account through the app. The first request you make after signing in
creates your local user row, and a short Getting Started flow asks what machine and
grinders you own. Your bench starts empty rather than assuming an ES1.

The seeded `michael@example.com`, `dana@example.com` and `sam@example.com` are
demo brewers, not accounts: they exist so the Explore page has public profiles to
show you on day one, and there is no password to sign in as them.

```bash
pnpm build        # build the app into client/dist
pnpm start        # serve that build and the API on http://localhost:4000; run pnpm build first
pnpm test         # shared + server (node:test) and client (Vitest)
pnpm test:e2e     # Playwright browser tests (see below)
pnpm test:updates # App updates, on three production builds
pnpm typecheck    # tsc across all three packages
pnpm lint         # ESLint
pnpm format       # Prettier (CI runs format:check)
pnpm reset        # wipe the database and re-seed
```

End-to-end tests run the real app in Chromium against a throwaway database
(`server/data/e2e.db`, recreated each run) on ports 4310/5310, so they never touch
a `pnpm dev` you have open. They sign in through your Clerk keys from `.env`, which
must be a **development** instance (`sk_test_`): the first run creates a test user,
`e2e+clerk_test@example.com`. AI features stay disabled during the run. Run
`pnpm exec playwright install chromium` once before the first run. In CI the
same suite runs as the `e2e` job.

## Fellow integration

The HTTP client for Fellow's cloud API is its own MIT-licensed workspace package,
`fellow-es1` (`packages/fellow-es1`). It speaks Fellow's wire format and knows
nothing of Mousetail. The app talks to it through one interface, `FellowClient`
(`server/src/fellow/types.ts`), implemented in `server/src/fellow/live.ts`,
which maps Mousetail's profiles to the wire format and words what the user reads.

**Releasing `fellow-es1`.** Bump `version` in `packages/fellow-es1/package.json`,
add the release to its `CHANGELOG.md`, merge, then push a tag named
`fellow-es1-v<version>` from `main`. The `Publish fellow-es1` workflow builds it
and stages it on npm with provenance through npm trusted publishing, so no npm
token is stored. Nothing goes live until an owner approves it, on npmjs.com
under the package's **Staged Packages** tab or with `npm stage approve`; both
ask for 2FA. The trusted publisher (user `mvillaj`, repository
`mousetail-web`, workflow `publish-fellow-es1.yml`) allows `npm stage publish`
only. Inside this repo the package is still used as TypeScript source; only the
published copy points at `dist/`. 0.1.0 was published by hand, before the
trusted publisher existed.

**It is opt-in per user.** Every user starts with it off. The Fellow page shows
a warning — experimental, unofficial, private API, writes reach the real machine,
no warranty, at your own risk — and the integration only turns on once they tick
the box and confirm. The server enforces this: every `/api/fellow/*` route except
`status`, `opt-in`, `opt-out` and `disconnect` returns 403 until
`users.fellow_opt_in_at` is set. Turning it off clears that, deletes the
stored tokens and signs the session out at Fellow, as do disconnecting and
deleting the account. The token is encrypted at rest with `BREWLAB_ENCRYPTION_KEY`, and
when Fellow expires the session the app asks for the password again.

**How the API was found.** It isn't documented. The device endpoints, base URL and
auth flow started from the reverse-engineered Aiden clients
([9b/fellow-aiden](https://github.com/9b/fellow-aiden),
[simmerkaer/fellow-aiden-ts](https://github.com/simmerkaer/fellow-aiden-ts)); the
espresso routes and the ES1 profile format were captured from the iOS app and a
real account (see `NOTES.md`). The API sends no CORS
headers and is picky about its `User-Agent`, which is why these calls go through
the server rather than the browser. `pnpm probe`, `pnpm discover` and `pnpm har`
are the scripts used for that capture work.

## Database migrations

The schema lives in `server/migrations/*.sql`, applied in filename order at boot
and recorded in a `schema_migrations` table. To change it, add the next numbered
file, like `009_add_whatever.sql`. Never edit one that has already run; the runner
keys off the filename and will not re-apply it.

`pnpm reset` still wipes and re-seeds, so use it only with disposable local data.

## Releasing

Merging to `main` does not deploy. Publishing a GitHub release does, so changes
collect on `main` and ship together. A release gets a version, `0.MINOR.PATCH`,
kept in the root `package.json` (the workspace packages stay at `0.1.0`).

1. In a PR, bump the root `version`: the minor for anything new, the patch for
   fixes only. `pnpm release:branch minor` (or `patch`, or an exact version) creates
   `chore/release-X.Y.Z` from `origin/main` and makes the bump, uncommitted. If it carries a new What's new announcement
   (`client/src/lib/announcements.ts`), set its `publishedOn`, and the date in its
   id, to that day, never a later one: people who join from then on aren't shown it.
   Its `toast` says what they can now do; the toast is shown once, on the dashboard.
2. Once it is merged, publish the release, which also creates the tag:
   `gh release create v0.6.0 --target main --generate-notes`.
   CI tests that commit again, then waits for approval of the `production`
   environment on the run's page before it deploys. The deploy fails if the tag and
   the root `version` differ. Drafts don't deploy until published.
   Pre-releases never deploy, even if later marked as full releases.
3. When it is live, write the changelog entry. A new entry's version is filled
   in from the running app.

Releases deploy in the order they were published. One waiting for approval holds
up the next, so approve or reject it first.

To ship a fix without the rest of `main`, branch from the tag of the version that
is live, which the Changelog page shows. If that version has no tag, release from
`main` instead: an older tag would put old code on the newer database. Fix it and
bump the patch version, push the branch, and publish the release with
`--target <branch>`. Then bring the fix back to `main` in a PR.

The approvers are the required reviewers of the `production` environment, under
Settings -> Environments on GitHub. Without any, a release deploys unapproved.

The build bakes in the version and the short commit; the Changelog page shows
both at the bottom. Fly builds without `.git`, so CI passes the commit as the
`GIT_SHA` build arg.

## Environment

Read from a gitignored `.env` at the repo root, or from the environment. See
`.env.example` for the full, commented list; the server reloads it on restart.

| Variable                                   | Default                  | Meaning                                                                                   |
| ------------------------------------------ | ------------------------ | ----------------------------------------------------------------------------------------- |
| `CLERK_PUBLISHABLE_KEY`                    | _(unset)_                | **Required.** The API verifies session tokens with it                                     |
| `VITE_CLERK_PUBLISHABLE_KEY`               | _(unset)_                | **Required.** Same value; Vite only exposes `VITE_`-prefixed vars to the bundle           |
| `CLERK_SECRET_KEY`                         | _(unset)_                | **Required.** Server only — never let this reach the client                               |
| `PORT`                                     | `4000`                   | API port                                                                                  |
| `BREWLAB_DB`                               | `server/data/brewlab.db` | SQLite file                                                                               |
| `BREWLAB_ENCRYPTION_KEY`                   | _(unset)_                | Encrypts the Fellow token at rest. Without it the app runs but connecting Fellow fails    |
| `BREWLAB_ADMIN_EMAILS`                     | _(unset)_                | Comma-separated emails allowed to post changelog entries                                  |
| `CORS_ORIGINS`                             | _(unset)_                | Comma-separated allowlist. Unset: same-origin only in production, `localhost:5173` in dev |
| `ANTHROPIC_API_KEY`                        | _(unset)_                | Enables the two model-backed features; without it they show disabled                      |
| `AI_USER_DAILY_USD`, `AI_GLOBAL_DAILY_USD` | `1`, `5`                 | Daily model-spend ceilings per user and per instance, reset at midnight UTC               |
| `FELLOW_API_HOST`                          | Fellow's AWS endpoint    | Override to go through a proxy                                                            |

## Machine limits and grinder calibration

Machine limits are Fellow's published figures where they exist: temperature
**50–94 °C**, and a 15-bar pump **calibrated for up to 9 bar of extraction**.
Flow-rate bounds, stage-duration maximum and dose range are _not_ published —
those are inferred from the seven factory profiles and marked as such in
`RANGE_NOTES` (`packages/shared/src/es1.ts`), which the UI surfaces as field
hints. Grinder calibrations are community estimates, tagged `measured`,
`community` or `estimated`, and a conversion is only ever as confident as its
weaker end.

## Bookoo scales

`client/src/lib/bookoo.ts` reads the weight messages that the Themis Mini and Ultra share, from [Bookoo's published protocol](https://github.com/BooKooCode/OpenSource). Only the Ultra has been tested. The one command Mousetail sends is the tare. Bookoo doesn't say which kind of Bluetooth write it expects, so the app uses the kind the scale advertises.

`client/src/lib/shotDetector.ts` finds a shot from weight alone, because the Mini sends nothing that marks one. It doesn't use the scale's timer: in automatic mode that starts at the first drips and runs on until the dripping stops. The shot time is still typed, since the scale can't see when the shot was started. The tests replay two shots recorded from an Ultra.

The detector also returns the pour as a weight every 0.25 s. `POST /shots` takes it as `curve` and keeps it in `shot_curves`, with a copy of the profile's stages, since the profile may change later. Only reads of a single shot return it, so lists stay small. Flow isn't stored: `client/src/lib/scaleCurve.ts` works it out from the weights over 2 s. The scale sends a flow of its own, but 0.2 to 0.3 s late.

`ScalePanel.tsx` shows the live weight and draws the pour on the log page, timed from its own start. Planned pressure waits for the shot page. `client/src/lib/scale.ts` owns what the scale reads now, and the form owns the shot it captured, so a tare, a lost connection or a reconnect can't change what is saved. A pour the scale was lost in is shown but never fills in a yield.

The scale can't see the machine's button, so the shot page works the start of the pour back from the typed time: the shot and the pour stop together. That is an estimate, labelled as one and never saved. Times that match within a second leave nothing to estimate, so both start at zero. A shorter time than that can't be this pour's, and then the planned pressure is drawn on a clock of its own.

Web Bluetooth needs HTTPS or `localhost`, so testing from a tablet on your network needs a deployed build.

## Profile editor

The ES1 runs a shot as ordered, timed phases; each phase
targets a pressure and the machine modulates flow to hold it. The editor mirrors
what the machine actually lets you build: an optional pre-infusion with its own
duration, hold pressure and fill flow; one or more flat infusion steps of
duration and pressure; and an optional ramp down to an end pressure. A falling
curve is successive steps rather than a slope, which is how the factory Lever
profile is built. Fellow's seven factory profiles ship as starting points, with a
live pressure curve alongside.

## Coffee data extraction

Paste a link to the roaster's page — or the copy off the bag —
and the coffee form fills in: name, roaster, origin, varietal, process, roast
level, altitude and tasting notes. It fills the form; you still check it and
press save.

Or scan a photo of the bag, which can also give the roast date. The browser sends
a copy up to 2000 px on its long side, large enough for small print, and the server
passes it to the model without storing it. A scan fills only blank fields, so a second photo
of the back adds to the front. The first scan becomes the bag photo if there isn't
one. A roast date that is ambiguous, in the future or really a best-by date is left
blank.

Given a link the server fetches the page itself. A
shop page is mostly _other coffees_, so `server/src/lib/page-text.ts` drops
navigation, headers, footers and the you-may-also-like rack, and puts the page's
own structured product data first, which turns hundreds of KB of markup into a
couple of KB of text about one coffee. Fetches are restricted to public http(s)
addresses, with every redirect hop re-checked.

Where the text names a place but not its country, the model may complete it, and
any field filled that way is listed back to you as something to check, so you can
tell what came off the page or bag from what came from the model.

## Profile suggestions

Any coffee can get a starting shot designed for its
roast, process and altitude. The numbers come from written-down rules
(`packages/shared/src/baseline.ts`), anchored on Fellow's own Light, Medium and Dark
Roast profiles, so the same bag always gets the same baseline. The model only gets
two small nudges for what the rules can't read, such as tasting notes, and the job
of explaining the result. The suggestion opens _unsaved_ in the editor, and is
validated by the same `es1ProfileSchema` as anything you type, so one that breaks
a machine limit is rejected before it can be saved or sent. Only
offered when your machine actually profiles.

Both model-backed features need Claude credentials (see Environment). Without
them they render disabled with the reason, and the app is otherwise untouched.
Spend is capped per user and per instance each day.

## PWA and icons

Mousetail is a PWA: _Add to Home Screen_ in Safari
on iOS, or _Install app_ in Chrome and Edge, and it opens full-screen beside
the machine.

_Install Mousetail_, at the end of the sidebar's menu and of the phone menu, opens
the browser's own dialog once the browser offers one. Safari and Android browsers
get written steps when there is no offer; desktop Chrome and Edge don't show the
action until there is (`client/src/lib/install.ts`). It hides in the installed app
and once the browser reports an install, which Safari never does. `pnpm dev`
serves no manifest, so test the browser's dialog on a build.

The app shell is cached, so it opens without a network and says so; your data is
never cached on the device, so logging a shot still needs a connection.

Updates (`client/vite.config.ts`, `client/src/lib/appUpdate.ts`):

- A page load asks the server first, so it gets the newest build. Offline, on a
  server error or after three seconds it opens the build on the device, which is
  always a complete one.
- A page left open keeps its own build's files until a new worker takes over. That
  happens once every Mousetail tab is closed, or all are hidden with nothing
  unsaved; any page still on an older build then reloads,
  but never while someone is looking at it.
- Coming back to an open app looks for a release, at most once an hour. When one is
  ready, the menus offer _Update Mousetail_, which reloads that tab only and
  asks first if something would be lost.
- Anything a reload would lose MUST hold it off with `holdUnsaved()`
  (`client/src/lib/unsaved.ts`): forms, saves in flight, timers, a connected scale.
- A new worker drops the last build's files. A page left behind, or one whose build was
  replaced before it was saved, opens any page it hasn't loaded yet in the new build.
- A client can be several releases behind the server: a tab left in view, or a device
  back from months offline. API changes MUST keep working with older clients.

`pnpm test:updates` checks this with three builds in a browser. The service worker is only built by `pnpm build`, never in `pnpm dev`.
Regenerate the icons with `pnpm --filter @brewlab/client icons`: the home-screen
PNGs come from `client/public/icon.svg`, and `favicon.ico` from the simpler,
tab-sized `client/public/favicon-ico.svg`. Keep both full-bleed squares: phones
round the corners themselves. `client/public/favicon.svg`, the browser-tab
icon, has no tile and follows the light or dark theme; edit it by hand.
