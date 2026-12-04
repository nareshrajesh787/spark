# Platform notes (Vercel Hobby)

Checked 2026-12-02. Plans 2–5 rely on these values. Each line says how it is
known: **real** (exercised against the provisioned services), **local** (our code
on a laptop), **docs** (vendor documentation or `vercel pricing`), or
**not verified**.

## Status: preview verified; GitHub not connected yet

The deployment gate passed on a preview (2026-12-02). Nothing is live in
production.

Vercel makes a new project's first deployment a **production** deployment, even
with `vercel deploy --target=preview`
([docs](https://vercel.com/docs/deployments/environments#first-deployment)). To
get past that, the author ran one that fails on purpose (an empty folder with
`{"buildCommand":"exit 1"}`, deployment `dpl_rkGLx48LFkds2z1vmaxn5VdJWqMR`,
status Error). The production domain returns 404. Don't delete that deployment
while it is the only production one, or the next deployment counts as first
again.

The preview checked here is `dpl_HE4kz4NfKKUR6xEb1SbWcnbdAZMB`, built from a clean
export of commit `99ad9b8` with `vercel deploy --target=preview`.

### Connecting GitHub

Connected on 2026-12-03 after pull request #2 merged. The next push to `main`
is the first automatic production deployment; check its log for
"Production migration: the database is up to date."

The repository is public. Keep Vercel's Git Fork Protection on: previews hold
the real database and blob credentials.

## What exists

| Thing | Value | Known |
| --- | --- | --- |
| Project | `spark`, team `naresh-rajeshs-projects` (Hobby), Node 24.x, Fluid compute, region `iad1` | real |
| Production domain (nothing live) | `spark-orcin-one.vercel.app`, returns 404 | real |
| Deployment Protection | Standard, with Vercel Authentication: previews are protected, the production domain is public. An anonymous request to a preview is redirected to Vercel login | real |
| Database | Neon `spark-db`, plan `free_v3`, `iad1`, Postgres 18; migrations 0000–0003 applied when checked (later ones: see [Migrations](#migrations)) | real |
| Blob store | `spark-takes`, **private**, `iad1` | real |
| Git | Not connected to Vercel; there are no automatic deployments | real |
| Protection bypass | `vercel curl` created one automation bypass secret on the project. Revoke it under Settings, Deployment Protection, if unwanted; `vercel curl` makes a new one when next used | real |

Preview and production share the one database and the one blob store.

### Environment variables

| Name | Preview | Production | Source |
| --- | --- | --- | --- |
| `DATABASE_URL` (and other `PG*` / `POSTGRES*`) | yes | yes | Neon integration |
| `BLOB_READ_WRITE_TOKEN` | yes | yes | Blob store connection. No `BLOB_STORE_ID` is set, so there is no second store to disagree with |
| `BETTER_AUTH_SECRET`, `CRON_SECRET` | yes | yes | random, different per environment, stored as secrets (not readable back) |
| `BETTER_AUTH_URL` | unset: derived from `VERCEL_URL` | `https://spark-orcin-one.vercel.app` | manual |
| `ANALYSIS_ENABLED`, `ASSEMBLYAI_API_KEY`, `GEMINI_API_KEY`, `ACOUSTIC_SECRET`, `ANALYSIS_MONTHLY_CAP_USD` | leave unset | not set yet | analysis is off until they are: [turning on AI feedback](turning-on-analysis.md) |

To call a `CRON_SECRET` route on a preview, set a new preview value with
`vercel env add CRON_SECRET preview --force --sensitive`, keeping a copy, then
deploy. Use `vercel curl <path> --deployment <url>` to get past Deployment
Protection.

## Migrations

The `build` script runs `web/scripts/migrate-production.mjs` before
`next build`. Only when `VERCEL_ENV` is `production` does it apply the
migrations in `web/drizzle`, through `DATABASE_URL_UNPOOLED` or else
`DATABASE_URL`. Preview and local builds don't connect to a database. If neither
variable is set, or a migration fails, the build fails and nothing new is
deployed. The log names the database server's error, or only the kind of error,
and no connection string. Running it again applies only what is new, and the
pending migrations are applied in one transaction. The migrating connection sets
`lock_timeout` to 5 s, so waiting longer for a lock fails the build; through the
pooler (the `DATABASE_URL` fallback) that setting may not hold. Tested with
PGlite and a stubbed driver; **not verified** against Neon from a production
build.

- The old deployment keeps serving while the new one builds, and stays if the
  build fails after migrating. A migration must therefore work with the code
  already live: add first, and remove in a later deploy.
- Rolling a deployment back does not roll the database back.
- There is no lock against two production builds migrating at once. Hobby builds
  one deployment at a time; add one if that changes.
- Preview and production share one database, and previews don't migrate: a
  preview that needs a new migration lacks it until a production build runs.
- The check relies on Vercel's system environment variables being exposed to
  builds. The build log says `Production migration:` either way.

## Response headers

Every response from the web app carries
`Content-Security-Policy: frame-ancestors 'none'`,
`X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin` and
`Permissions-Policy: microphone=(self), camera=(), geolocation=()`
(`web/security-headers.mjs`). The acoustic service doesn't get them; it has no
public route. Checked with
`next start`, and recording in Chromium against the local stand-ins (**local**).

## Acoustic service

Since Plan 2 the service has no public rewrite in `vercel.json`: only `web`
reaches it, through the `ACOUSTIC_URL` binding
([docs](https://vercel.com/docs/services/bindings)), and each analysis also needs
`ACOUSTIC_SECRET`. `/acoustic/health/parselmouth` is gone. The acoustic checks
under [Checks](#checks) describe the earlier public service. **Not verified** on a
deployment: the binding without a rewrite, and the function's size (about 238 MB
of Linux dependencies, local estimate). See [`acoustic/README.md`](../acoustic/README.md).

## Analysis

Added by Plan 2 and off unless `ANALYSIS_ENABLED=true`. A Workflow per take
(`web/src/workflows/analyze-take.ts`), at most 10 analyses an account in 24 hours
and US$5 of estimated provider spend a month. The daily cron also deletes
leftover provider transcripts. Run locally through the real Workflow runtime with
stand-in providers (**local**). **Not verified**: Workflow with these steps on
Vercel, signed read addresses from the real store (and whether making one counts
as a Blob operation), both providers' APIs, and the spend lock on real Postgres.

## Limits

| Resource | Hobby allowance | Known |
| --- | --- | --- |
| Function duration | 300 s default **and maximum** (Fluid compute) | docs; project default 300 s is real |
| Function memory | 2 GB / 1 vCPU | docs |
| Function size, uncompressed | 250 MB; Python 500 MB | docs |
| Request / response body | 4.5 MB (streamed responses are exempt) | docs |
| Workflow events | 50,000 / month; 25,000 per run, 10,000 steps per run | docs, `vercel pricing` |
| Workflow data written | 1 GB / month | docs, `vercel pricing` |
| Workflow run data kept | 1 day after the run finishes | docs |
| Workflow step duration | the function limit above (300 s) | docs |
| Queues operations (used by Workflow) | 1M / month | `vercel pricing` |
| Blob storage | 1 GB | docs, `vercel pricing` |
| Blob data transfer | 10 GB / month | docs, `vercel pricing` |
| Blob simple operations (`head`, uncached reads) | 10,000 / month; 20 / s | docs |
| Blob advanced operations (upload, `list`, copy) | 2,000 / month; 15 / s | docs |
| Cron jobs | 100 per project, at most daily, runs within the hour | docs |
| Fluid provisioned memory | 360 GB-hours / month | `vercel pricing` |
| Neon storage | 1 GB per project | docs |
| Neon compute | 100 CU-hours / month; suspends after 5 idle minutes | docs |
| Neon egress / restore window | 5 GB / month; 6 hours | docs |

`vercel pricing` lists no row for Services or function duration. Services is in
beta on all plans. AI Gateway features are listed as included on Hobby (model
usage is billed separately).

### What these mean for later plans

- **Blob is the tightest limit.** Going over blocks all Blob access for 30 days;
  Hobby is never charged. 1 GB is about ten 100 MB takes. 2,000 advanced
  operations is the monthly budget for uploads and listings together: deleting an
  account lists its folder at least twice, and so does the cron's tombstone sweep
  (once or more per tombstone). Plan 2's per-user limits need to count both.
  Dashboard browsing of the store counts too.
- **Private playback costs transfer twice** (store to function, function to
  browser), and `head` runs on every audio request.
- **Analysis of a 20-minute take must fit 300 s** in one step, or be split into
  several. Plan 2 measures it.
- **Parselmouth is GPLv3.** Running it in a hosted service is not distribution,
  but the licence matters if the acoustic service is ever shipped to others.
- Hobby is for non-commercial use.

## Checks

### On the preview deployment

| Check | Result |
| --- | --- |
| Both services build and deploy on Hobby | Ready; build 57 s; Python 3.13; `vercel inspect` reports the acoustic function at 37.16 MB and web functions at about 1.35 MB |
| `GET /acoustic/health` and `/acoustic/health/parselmouth` | 200; Praat 6.1.38 |
| Workflow on Hobby | run `wrun_41M8WXS25V0GXD0G9NBFK061AN` completed in under 2 s, both steps completed, region `iad1`. Payloads are encrypted and were not decrypted; the second step fails on any bad answer, so completing means the acoustic service answered |
| Service binding `ACOUSTIC_URL` | **kept**: the step reached the acoustic service through it. A plain fetch of the preview's own URL gets a 302 to Vercel login |
| `BETTER_AUTH_URL` derived from `VERCEL_URL` | sign-up of `spark-e2e@example.com` 200 with a `Secure` session cookie; `/settings` 200; a foreign `Origin` 403 |
| Upload token from the app, then direct upload of 300 kB | stored; the blob URL without credentials is 403 |
| Playback route, full, middle and suffix ranges | 200 / 206, correct `Content-Range`, bytes identical, `private, no-store`; signed out 401 |
| Account deletion through the settings form | 303 to `/sign-in?deleted=account`; blob gone, no user or take rows, a tombstone left |
| `/api/cron/purge-signups` | 401 without the secret; 200 with it (`purged 0, swept 0, failed 0`) |
| `/api/ping-workflow` (since removed) | 401 without the secret |
| Crons alongside services | the deployment record lists `/api/cron/purge-signups` at `17 3 * * *`; the project registers none until a production deployment |

No page saved a take on that deployment, so the take row for playback was
inserted directly into the database. The test account, its file and its tombstone were
removed; the user, take and tombstone tables are empty.

### End-to-end slice on a preview (2026-12-03)

Playwright against `https://spark-l20vfdwk0-naresh-rajeshs-projects.vercel.app`,
built from a clean export of commit `7333b5e`. No real iPhone was used: the
upload path ran in Playwright WebKit with its iPhone 13 profile, which is not
Safari on iOS.

| Check | Result |
| --- | --- |
| iPhone 13 profile: sign up, create talk, upload the MP3 fixture, save, load the player, delete the take, delete the account | passed |
| Chromium, fake microphone: record 3 s, save, play, delete the account | passed |
| Under-13 sign-up refused; signed-out `/talks` redirects to sign-in | passed |
| `/api/cron/purge-signups` without the secret | 401 (anonymous: 302 to Vercel login) |
| The same with the secret | **not run on this deployment**; 200 on the one above |
| `POST /.well-known/workflow/v1/flow` | anonymous 302; past Deployment Protection 404 |
| `POST /.well-known/workflow/v1/webhook/x` | anonymous 302; past Deployment Protection 404 |
| `/acoustic/health` past Deployment Protection | 200 |

So neither workflow address answered a plain `POST` from outside, even past
Deployment Protection. A webhook with a real token was not tried, and production,
which has no Deployment Protection on its domain, was not tried.

The runs, including two stopped by the preview comment toolbar covering a button
(the tests now block `vercel.live`), used about a dozen Blob advanced
operations. Every account made was deleted through Settings. Their rows in
`deleted_users` remain until a cron sweep.

To run the slice against a preview again, from a linked folder with no `.env*`
files (a development OIDC token gets past Deployment Protection):

```sh
E2E_BASE_URL=<preview url> npx vercel@latest env run -e development -- \
  pnpm --dir <repo>/web exec playwright test e2e/foundations.spec.ts \
  --project=chromium
```

Never point it at production: it creates and deletes accounts.

### Local end-to-end tests

`pnpm --dir web e2e` needs no cloud service or `.env.local`:
`web/e2e/harness/start.mjs` runs a copy of the app (`web/.e2e-app/`) with PGlite
and an in-memory blob store. A second copy (`web/.e2e-app-analysis/`, on the next
port) has analysis on with stand-in providers, for `feedback.spec.ts`. The stand-ins live under `web/e2e/harness/`, outside
`src`, so no build contains them. Chromium records from its fake device and
WebKit from its mock one. The test browsers are muted (`--mute-audio`, and the
`silence` script in `web/e2e/support.ts` for WebKit).

Playwright is pinned to 1.63.0. With 1.65.2, its WebKit (build 2388) delivered
mouse clicks at wrong coordinates on macOS 26.2, so every click timed out.

### Elsewhere

**real** means the provisioned services driven by local code.

| Check | Result | Known |
| --- | --- | --- |
| Migrations on Neon with the neon-serverless driver | 4 applied, all tables present | real |
| Upload of 8 MiB (single part), then save a talk take through `createTake` (includes the `head` check) | saved; `head` reports private, right size and type | real |
| Playback of it: five forms of range, past the end | byte-identical; 416 past the end | real |
| Store's own answer to `Range` | honours it and sends `Content-Range`, so the route's slicing fallback is not used | real |
| Delete an account with one saved take and one orphan upload | folder listing empty | real |
| Cron sweep of an aged tombstone | `swept 1` | real |
| Linux x86_64 Python dependencies, unpacked | about 98 MB, under both limits | local estimate |

## Still to verify

- On the first production build: the log says
  `Production migration: the database is up to date.`
- Only after a real production deployment: the cron registers
  (`vercel crons ls`) and its scheduled run returns 200.
- Recording in Safari on a real iPhone, and saving and playing that take. On a
  preview, WebKit only uploaded a file; it recorded only against the local
  stand-ins.
- Sign-in on a preview opened through any address other than its `VERCEL_URL`:
  only that one is trusted.
- Connecting GitHub, and that a push to `main` then deploys to production.
- A take near 100 MB or 20 minutes (upload time, long playback within 300 s),
  multipart upload, a blob listing of more than one page, and the `FOR UPDATE`
  locking under concurrent requests on real Postgres.
