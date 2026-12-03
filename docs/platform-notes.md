# Platform notes (Vercel Hobby)

Checked 2026-12-02. Plans 2–5 rely on these values. Each line says how it is
known: **real** (exercised against the provisioned services), **local** (our code
on a laptop), **docs** (vendor documentation or `vercel pricing`), or
**not verified**.

## Status: the deployment gate is still open

Nothing has been deployed. Vercel makes a new project's first deployment a
**production** deployment, even with `vercel deploy --target=preview`
([docs](https://vercel.com/docs/deployments/environments#first-deployment)), and
this work was limited to previews. A failed or cancelled first deployment also
counts, and deployments after it follow the usual rules.

The author chose a first deployment that fails on purpose: an empty folder whose
`vercel.json` is `{"buildCommand":"exit 1"}`, deployed with
`npx vercel@latest deploy --project spark`. It is recorded as a production
deployment, but no domain serves anything. The agent's attempt was **refused by
the Claude Code permission classifier**, so it has not run; the author has to run
it or allow it. (The other choices, a public blank page or a real first
production deployment, were not taken.)

After it, check that `vercel ls spark` shows that one deployment as an error and
that the production domain serves nothing. Then deploy a preview, work through
[Still to verify](#still-to-verify), and only then connect the GitHub repository.

`vercel.json` already sets `git.deploymentEnabled` to `{"main": false}`
([docs](https://vercel.com/docs/project-configuration/git-configuration)), so
that pushes to `main` don't deploy. It is not verified, and it only covers
commits that contain it. `main` has no `vercel.json` today, so merge this one into
`main` before connecting.

## What exists

| Thing | Value | Known |
| --- | --- | --- |
| Project | `spark`, team `naresh-rajeshs-projects` (Hobby), Node 24.x, Fluid compute, region `iad1` | real |
| Production domain (nothing deployed) | `spark-orcin-one.vercel.app` | real |
| Deployment Protection | Standard, with Vercel Authentication: previews are protected, the production domain is public | real setting, docs |
| Database | Neon `spark-db`, plan `free_v3`, `iad1`, Postgres 18; migrations 0000–0003 applied | real |
| Blob store | `spark-takes`, **private**, `iad1` | real |
| Git | Not connected to Vercel; there are no automatic deployments | real |

Preview and production share the one database and the one blob store.

### Environment variables

| Name | Preview | Production | Source |
| --- | --- | --- | --- |
| `DATABASE_URL` (and other `PG*` / `POSTGRES*`) | yes | yes | Neon integration |
| `BLOB_READ_WRITE_TOKEN` | yes | yes | Blob store connection. No `BLOB_STORE_ID` is set, so there is no second store to disagree with |
| `BETTER_AUTH_SECRET`, `CRON_SECRET` | yes | yes | random, different per environment, stored as secrets (not readable back) |
| `BETTER_AUTH_URL` | unset: derived from `VERCEL_URL` | `https://spark-orcin-one.vercel.app` | manual |
| `GEMINI_API_KEY` | no | no | deliberately not uploaded yet |

To call a protected route on a preview you need `CRON_SECRET`; set a new preview
value with `vercel env add CRON_SECRET preview --force` and redeploy.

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

| Check | Result | Known |
| --- | --- | --- |
| Parselmouth loads; `GET /acoustic/health/parselmouth` | 200, Praat 6.1.38 (`praat-parselmouth` 0.4.7, `numpy` 2.5.5, Python 3.13) | local (macOS) |
| Python bundle size | Linux x86_64 dependencies unpack to about 98 MB, under both limits | local estimate |
| Workflow, two steps, second calls the acoustic service | run completed with the expected output | local world, not Vercel |
| `vercel.json` with the service binding | passes the published schema | local |
| Migrations on Neon with the neon-serverless driver | 4 applied, all tables present | real |
| Sign-up of `spark-e2e@example.com` | 200 | real database, local code |
| Upload token, then direct client upload of 8 MiB (single part) | stored; `head` reports private, right size and type | real store |
| Blob URL fetched without credentials | 403 | real |
| Save a talk take (includes the `head` check) | saved | real |
| Playback route: full, first bytes, middle, open-ended, suffix ranges | 200 / 206 with correct `Content-Range`, bytes identical; past the end 416; signed out 401 | real store, local route |
| Store's own answer to `Range` | honours it and sends `Content-Range`, so the route's slicing fallback is not used | real |
| Delete the account, which had one saved take and one orphan upload | folder listing empty, `head` finds nothing, no user or take rows | real |
| `/api/cron/purge-signups` | 401 without or with a wrong secret; 200 with it, sweeping the aged tombstone (`purged 0, swept 1, failed 0`) | real database and store, local route |
| `BETTER_AUTH_URL` derived on previews only | unit tests | local |

The test account and its files were removed afterwards.

## Still to verify

On the first preview deployment:

- Both services build and deploy; the Python function's reported size.
- `GET /acoustic/health/parselmouth` returns 200 (`vercel curl`).
- A workflow run completes on Hobby:
  `vercel curl /api/ping-workflow --deployment <url> -- -X POST -H "authorization: Bearer $CRON_SECRET"`,
  then `npx workflow inspect run <id> --backend vercel --project spark --team naresh-rajeshs-projects --env preview`.
  Its output should hold `praatVersion`.
- The `ACOUSTIC_URL` service binding is set and gets past Deployment Protection.
  A step fetching the deployment's own public URL would be refused.
- Sign-up and sign-in work at the deployment URL with the derived
  `BETTER_AUTH_URL`. Only that URL is trusted, not other aliases of the preview.
- Upload, playback with `Range` and deletion through the deployed app.
- The cron endpoint answers 401 / 200.

Only after a real production deployment:

- The root `vercel.json` cron registers alongside services (`vercel crons ls`)
  and its scheduled run returns 200. Vercel runs crons on production only.

Not covered by any of the above: a take near 100 MB or 20 minutes (upload time,
long playback within 300 s), multipart upload, a blob listing of more than one
page, and the `FOR UPDATE` locking under concurrent requests on real Postgres.

## Smoke test

`POST /api/ping-workflow` (bearer `CRON_SECRET`) starts `pingWorkflow`
(`web/src/workflows/ping.ts`) and returns its run id. Remove both once real
workflows exist.
