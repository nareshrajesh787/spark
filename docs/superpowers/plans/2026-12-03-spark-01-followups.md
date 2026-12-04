# Plan 1 follow-ups

Open items carried out of Plan 1 (Foundations). Later plans should pick these up.

## Required before a production launch

Production auto-deploys from `main` (decided 2026-12-03), so these are now urgent:
the site is publicly reachable from the first merge.

- Measure recording length on the server and reject over-limit audio before any paid model call (Plan 2).
- Done (2026-12-03): limits on stored audio and daily uploads, per account and for the whole site (`web/src/takes/quota.ts`).
- The global spend cap (Plan 2).
- Stop exposing the acoustic service publicly: use the service binding or signed requests (Plan 2).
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
- `R` does nothing while its own switch has focus.
- The chip and switch choices on new talk alone don't make leaving ask.
- Production migrations: add a lock between builds before the first data migration; redact the server's message for SQLSTATE classes 22 and 23, which can quote data; closing can hang after a connection that never began; consider a second, explicit production guard.
- End to end: the development server logs `unhandledRejection: SyntaxError: Unexpected end of JSON input` as the first tests start (seen before the desktop tests were written; cause unknown). Playback after the resize test once stayed at 0:00 in WebKit for 15 s; not reproduced since the tests were muted.

## Polish (Plan 5)

- Real iPhone Safari check: recording, screen lock, swipe-back.
- Email verification and password reset; require a recent sign-in to delete the account.
- Done (2026-12-03): security headers, with `frame-ancestors` as the only CSP directive. A wider CSP is still open.
- Privacy copy should allow for the database backup window; account deletion does not revoke the Google grant.
- Accessibility: loading buttons use native `disabled`; focus during pending submits; static spinner under reduced motion.
- View the sage palette in a browser; confirm the danger colours.
- Page title on Settings; pin Node 24 in `engines`; `eslint` 10 is outside one plugin's peer range.

## Licensing

- Parselmouth is GPLv3 and the public repo has no `LICENSE` for new code. Decide before Plan 2 builds on it.

## From the desktop round's final review

- Refuse a production migration without `DATABASE_URL_UNPOOLED`; time out `close()` after a failed migration.
- Under-18 accounts see a "signed out" message on save.
- New talk opened directly: "Leave and discard" on Back can leave an emptied form.
- Week chart tooltip opens on mouse focus; after Escape it stays hidden until the pointer returns.
- Before the first data migration or parallel builds: advisory lock; omit row data from migration errors.
- Smaller: sidebar remounts between sections; focus is lost on some resizes; table rows highlight but only the first cell clicks; an upload finishing over 70 minutes late is untracked.
- Flaky: in WebKit, `desktop.spec.ts` "narrowing and widening" sometimes finds the saved take's playback stuck at 0:00 (2 to 5 of 15 runs, with and without the unsaved-take player); a save also failed once under load.
