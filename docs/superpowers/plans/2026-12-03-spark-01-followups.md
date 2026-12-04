# Plan 1 follow-ups

Open items carried out of Plan 1 (Foundations). Later plans should pick these up.

## Required before a production launch

Production auto-deploys from `main` (decided 2026-12-03), so these are now urgent:
the site is publicly reachable from the first merge.

- Measure recording length on the server and reject over-limit audio before any paid model call (Plan 2).
- Per-user daily limits on upload tokens and stored bytes, plus the global spend cap (Plan 2).
- Stop exposing the acoustic service publicly: use the service binding or signed requests (Plan 2).
- Done (2026-12-03): delete the temporary ping workflow and its route.
- Done (2026-12-03): production builds apply database migrations (see `docs/platform-notes.md`).
- Separate preview and production database and audio storage.
- Confirm the daily clean-up cron registers on a production deploy and returns 200 with `CRON_SECRET`.

## After merging to main

- Run `vercel git connect`, then check the production deployment with `vercel ls spark`.

## Reliability and data

- Sweep uploads that never became takes (closed tab, talk deletion) older than a day. Use Blob list operations sparingly: 2,000 advanced operations a month on the free plan.
- Conflicting concurrent saves of one take can delete the good one's audio; "discard" can race a save whose reply was lost.
- Concurrent double account deletion hits the tombstone primary key (add `onConflictDoNothing`).
- Signed-out talk creation loses the typed form; signing in as another account in a second tab confuses a pending save.
- Take names are positional, so deleting a take renames later ones. Plan 3 comparisons need stable numbers.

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
