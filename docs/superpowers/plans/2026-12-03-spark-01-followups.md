# Plan 1 follow-ups

Open items carried out of Plan 1 (Foundations). Later plans should pick these up.

## Required before a production launch

Production auto-deploys from `main` (decided 2026-12-03), so these are now urgent:
the site is publicly reachable from the first merge.

- Done (Plan 2): recording length is measured on the server before any paid call.
- Done (2026-12-03): limits on stored audio and daily uploads, per account and for the whole site (`web/src/takes/quota.ts`).
- Done (Plan 2): the monthly spend cap and the daily limit per account.
- Done (Plan 2): the acoustic service has no public route and needs a shared secret.
- Done (2026-12-03): delete the temporary ping workflow and its route.
- Done (2026-12-03): production builds apply database migrations (see `docs/platform-notes.md`).
- Separate preview and production database and audio storage.
- Confirm the daily clean-up cron registers on a production deploy and returns 200 with `CRON_SECRET`.

## After merging to main

- Run `vercel git connect`, then check the production deployment with `vercel ls spark`.

## Reliability and data

- Done (2026-12-03): the daily clean-up deletes uploads that never became takes, without listing the store.
- Upload limits, accepted or left: an upload that finishes more than 70 minutes after it was allowed and is never saved leaves an untracked file; a token can be reused within its 10 minutes; a few accounts can fill the site's share; one reclaim pass takes at most five expired uploads of a user; takes from before the ledger on previews are uncounted; locking is untested under contention on real Postgres.
- Conflicting concurrent saves of one take can delete the good one's audio; "discard" can race a save whose reply was lost.
- Concurrent double account deletion hits the tombstone primary key (add `onConflictDoNothing`).
- Done (2026-12-03): a signed-out talk creation keeps the typed form.
- Signing in as another account in a second tab confuses a pending save.
- Take names are positional, so deleting a take renames later ones. Plan 3 comparisons need stable numbers.

## Desktop and migrations (from plan 1b)

- Decide: nothing deletes an existing account refused for being under 18 unless its owner does it from `/age-restricted`; its recordings stay until then. Automatic deletion would go in the daily clean-up, through `deleteAccount`.
- Narrowing the window while a list player has focus drops the focus.
- Done (2026-12-23): `R` works while its own switch has focus.
- The chip and switch choices on new talk alone don't make leaving ask.
- Production migrations: add a lock between builds before the first data migration; redact the server's message for SQLSTATE classes 22 and 23, which can quote data; closing can hang after a connection that never began; consider a second, explicit production guard.
- End to end: the development server logs `unhandledRejection: SyntaxError: Unexpected end of JSON input` as the first tests start (seen before the desktop tests were written; cause unknown). Playback after the resize test once stayed at 0:00 in WebKit for 15 s; not reproduced since the tests were muted.

## Polish (Plan 5)

- Real iPhone Safari check: recording, screen lock, swipe-back.
- Email verification and password reset; require a recent sign-in to delete the account.
- Done (2026-12-03): security headers, with `frame-ancestors` as the only CSP directive. A wider CSP is still open.
- Privacy copy should allow for the database backup window; account deletion does not revoke the Google grant.
- Done (2026-12-23): loading buttons keep focus; the spinner is dotted under reduced motion.
- View the sage palette in a browser; confirm the danger colours.
- Page title on Settings (done 2026-12-23); pin Node 24 in `engines`; `eslint` 10 is outside one plugin's peer range.

## Licensing

- Done (Plan 2): `acoustic/` is GPL-3.0-or-later. The rest of the repo still has no `LICENSE`.

## From the desktop round's final review

- Refuse a production migration without `DATABASE_URL_UNPOOLED`; time out `close()` after a failed migration.
- Under-18 accounts see a "signed out" message on save.
- New talk opened directly: "Leave and discard" on Back can leave an emptied form.
- Week chart tooltip opens on mouse focus; after Escape it stays hidden until the pointer returns.
- Before the first data migration or parallel builds: advisory lock; omit row data from migration errors.
- Smaller: sidebar remounts between sections; focus is lost on some resizes; table rows highlight but only the first cell clicks; an upload finishing over 70 minutes late is untracked.
- Flaky: in WebKit, `desktop.spec.ts` "narrowing and widening" sometimes finds the saved take's playback stuck at 0:00 (2 to 5 of 15 runs, with and without the unsaved-take player); a save also failed once under load.

## From Plan 2 (analysis)

Before and at switching on: [turning on AI feedback](../../turning-on-analysis.md).

- Run `pnpm eval` on real recordings (`web/eval/README.md`) and tune the delivery
  norms, filler rules and alignment thresholds, which are first guesses. The
  recording set does not exist yet.
- Not proven: the spend lock under real concurrency; AssemblyAI deleting an
  unfinished or already deleted job (a failure is retried daily and makes the
  cron answer 500).
- Accepted: a transcript whose submission answer was lost can't be deleted by
  us; the daily limit resets if an account is deleted and made again; one account
  can use a large share of the monthly cap; a transcript of a deleted or failed
  take can live a day or two at the provider; the charge ledger keeps random user
  and take ids for up to 62 days.
- Filler detection and rubrics assume English.
- Feedback screens: no change against the previous take or talk readiness
  (spec 4.3, 4.6, Plan 3); no real screen-reader or iPhone check; not seen with
  real provider output.
- The privacy wording about AssemblyAI and Google is worth the author's read.
- The 20-minute take against the 300 s function limit is unmeasured on Vercel.

## From Plan 3, first slice

- Try on a deployment: one coach reply against real Gemini (the stream format is
  built from the docs), and that Stop cancels the request.
- A practice answer is judged against the whole talk's script and time limit,
  and uses one of the daily analyses.
- The audience can only be set when a talk is created, so talks without one get
  no predicted questions.
- Long script sections are clamped to three lines in the comparison; comparison
  is desktop only.
- Done (2026-12-23): the end-to-end tests pass in WebKit and mobile Safari.

## From Plan 3b (talk day)

- Done (2026-12-23), in the iOS 26.1 simulator: the reel switches from the first
  take to the latest. Not checked: a real tap with sound, or a reel that starts
  part way through (needs a script).
- Only a full run-through ticks a planned day.
- The audience question predictor's "audience can only be set at creation" item
  above is done.
