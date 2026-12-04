# Spark

**Live:** https://spark-orcin-one.vercel.app

An AI speaking coach: prepare for a real talk, record takes, and get better before the day.

> **Status:** the app around the coach is built (accounts, talks, recording, desktop and phone layouts). **AI feedback is the next piece and is not in the app yet.**

## What works today

- **Talk prep:** set up a talk with its audience, script, goals, time limit and date, with a countdown.
- **Recording:** record in the browser or upload audio (up to 20 minutes), listen back before saving, and keep every take private.
- **Desktop workspace:** a dashboard, then your script beside the recorder. Edit the script in place, compare two takes, drop in an audio file, or press `R` to record (can be switched off).
- **Phone layout:** a separate, focused design for small screens.
- **Nothing lost by accident:** resizing, Back, closing the tab or an expired sign-in never silently discards a recording or typed text.
- **Privacy and limits:** audio lives in private storage, you can delete takes, talks or your account, and uploads are capped per account and site-wide. Ages 18 and up.

## Next

1. **Analysis:** transcript, pace, fillers and pauses, pitch, script coverage, rubric-based judging and coaching, with an evaluation harness that checks the feedback is consistent.
2. **Feedback screens:** the top fixes with audio clips, take comparison, ask-the-coach chat, a countdown plan.
3. **Daily practice:** onboarding, a speaker profile, drills and streaks.
4. **Polish:** try without an account, accessibility and device testing.

See the [roadmap](docs/superpowers/plans/2026-12-02-spark-roadmap.md).

## How it is built

| Part | Choice |
|---|---|
| Web app | Next.js (App Router), TypeScript, Tailwind v4 with a custom design system |
| Data | Postgres (Neon) with Drizzle; private Vercel Blob for audio |
| Accounts | Better Auth |
| Audio analysis | Python (FastAPI + Parselmouth) as a second service in the same Vercel project |
| Tests | Vitest, Testing Library, Playwright (Chrome, WebKit, iPhone profile), pytest |
| Hosting | Vercel; pushes to `main` deploy, and production builds apply database migrations |

```
web/        the Next.js app
acoustic/   the Python analysis service
docs/       product spec, research, design and build plans
```

## Run it locally

Needs Node 24 and [pnpm](https://pnpm.io).

**Quickest, with no accounts or keys.** A throwaway database and stand-in file storage; data disappears when you stop it.

```sh
cd web
pnpm install
node e2e/harness/start.mjs      # http://localhost:3100
```

**Against real services:**

```sh
cd web
cp .env.example .env.local      # fill in database, auth and storage values
export DATABASE_URL=...         # drizzle-kit reads it from the shell
pnpm exec drizzle-kit migrate
pnpm dev                        # http://localhost:3000
```

**Checks:**

```sh
cd web      && pnpm test && pnpm lint && pnpm typecheck && pnpm build && pnpm e2e
cd acoustic && uv run pytest
```

End-to-end tests need browsers once: `pnpm exec playwright install`.

## Documents

- [Product and system spec](docs/superpowers/specs/2026-12-02-spark-design.md)
- [Desktop design](docs/superpowers/specs/2026-12-03-spark-desktop-design.md)
- [Industry research](docs/research/2026-12-02-industry-research.md) and [AI provider research](docs/research/2026-12-03-analysis-providers.md)
- [Visual direction](docs/design/visual-direction.md)
- [Platform notes](docs/platform-notes.md) and [open follow-ups](docs/superpowers/plans/2026-12-03-spark-01-followups.md)
