<div align="center">

<img src="docs/media/logo.svg" width="88" alt="">

# Spark

**An AI speaking coach that listens to your rehearsal and tells you what to fix first.**

[**Try it live**](https://spark-orcin-one.vercel.app) · [Features](#features) · [How it works](#how-it-works) · [Run it locally](#run-it-locally)

![Next.js 16](https://img.shields.io/badge/Next.js-16-14296b)
![TypeScript](https://img.shields.io/badge/TypeScript-6-14296b)
![Python 3.13](https://img.shields.io/badge/Python-3.13-14296b)
![Deployed on Vercel](https://img.shields.io/badge/deployed_on-Vercel-f5845f)

<img src="docs/media/demo.gif" width="880" alt="Spark's dashboard, then a talk's workspace: feedback on a take with what worked, the next fixes, delivery figures and an annotated transcript.">

<sub>Recorded from the local demo, which uses sample feedback.</sub>

</div>

## Why Spark

You can rehearse a talk ten times and still not know what your audience will hear. Spark turns each rehearsal into a short, specific note: one thing that worked, one or two things to fix, and the exact moment each one happened, so you can listen back and try again.

## Features

| | |
|---|---|
| **Prepare for a real talk** | Set the audience, goals, script, time limit and date for a presentation, pitch, competition speech, interview, toast or your own format. |
| **Record or upload** | Record in the browser or upload audio up to 20 minutes, and listen back before saving. |
| **Feedback that points somewhere** | What worked and what to fix next, each tied to a moment you can play. |
| **Three clear levels** | Content, organization and delivery, each from 1 to 5. No single score. |
| **Measured delivery** | Pace over time, filler words, pauses, time against your limit, pitch and loudness, and how much of your script came through. |
| **An annotated transcript** | The coach's notes frame the lines they are about; fillers and mid-sentence stops are marked. |
| **Desktop and phone** | A dashboard and side-by-side workspace on a computer, a focused layout on a phone, in light or dark. |

### Dashboard

<img src="docs/media/dashboard.png" width="880" alt="The dashboard: the next talk with a countdown, the last seven days of practice, all talks and recent takes.">

### Transcript

<img src="docs/media/transcript.png" width="560" alt="A transcript with notes framing the lines they refer to, squiggles under filler words and a tag where the speaker stopped mid-sentence.">

### On a phone

<p>
  <img src="docs/media/phone-home.png" width="260" alt="The list of talks on a phone.">
  <img src="docs/media/phone-talk.png" width="260" alt="One talk on a phone, with its takes.">
  <img src="docs/media/phone-feedback.png" width="260" alt="Feedback on a take on a phone.">
</p>

### Dark mode

<img src="docs/media/dark.png" width="880" alt="The feedback workspace in dark mode.">

## How it works

```mermaid
flowchart LR
    B[Browser] --> W[Next.js app]
    W --> DB[(Postgres)]
    W --> S[(Private audio storage)]
    W --> F[Durable workflow<br/>one run per take]
    F --> A[Python service<br/>pitch and loudness]
    F --> T[AssemblyAI<br/>transcript]
    F --> M[TypeScript<br/>measurements]
    F --> G[Gemini<br/>judging and coaching]
```

1. The audio is checked and measured by a private Python service.
2. It is transcribed, keeping the "um"s.
3. Pace, pauses, fillers and script coverage are computed from the word timings.
4. A model judges content and organization against a rubric for that kind of talk. **Delivery is scored by code from measurements**, not guessed by the model.
5. The model writes the coaching, and every claim is anchored to a time in the recording.

## Engineering notes

- **Spending is capped before it happens.** Each run reserves its worst-case cost in a ledger before the first paid call, with a monthly site cap (US$5 by default) and a daily limit per account. A one-minute take costs well under a cent at list prices.
- **Runs survive failure.** Each take is a durable workflow with idempotent steps: a retry doesn't pay for a finished transcription again, and deleting a take stops its run.
- **Model output isn't trusted.** Replies are schema-validated, get one repair attempt, and moments outside the recording are dropped. Speaker-supplied text is passed to the model as delimited data.
- **Privacy by design.** Audio is in private storage and reaches providers through short-lived links. The transcript is deleted at AssemblyAI once results are saved, and Gemini is asked not to store requests.
- **Providers are swappable.** Transcription and language models sit behind small interfaces with fakes, so the whole product runs and is tested without any keys.
- **Nothing is lost by accident.** Resizing, Back, closing the tab or an expired sign-in never silently discards a recording or typed text.

## Tech stack

| Layer | Choice |
|---|---|
| Web | Next.js (App Router), React, TypeScript, Tailwind CSS with a custom design system |
| Data and storage | Neon Postgres with Drizzle, private Vercel Blob |
| Accounts | Better Auth |
| AI | AssemblyAI for transcription, Gemini for judging and coaching |
| Audio analysis | Python, FastAPI, Parselmouth (Praat), PyAV |
| Orchestration and hosting | Vercel Workflow and Vercel Services |
| Testing | Vitest, Testing Library, Playwright (Chromium, WebKit, iPhone profile), pytest |

## Run it locally

You need Node 24 and [pnpm](https://pnpm.io). This needs no accounts or keys: it uses a throwaway database, stand-in storage and sample feedback.

```sh
cd web
pnpm install
HARNESS_ANALYSIS=true node e2e/harness/start.mjs   # http://localhost:3100
```

<details>
<summary>Run against real services</summary>

```sh
cd web
cp .env.example .env.local      # database, auth, storage and provider values
export DATABASE_URL=...         # drizzle-kit reads it from the shell
pnpm exec drizzle-kit migrate
pnpm dev                        # http://localhost:3000
```

AI feedback stays off until you [turn it on](docs/turning-on-analysis.md).

</details>

<details>
<summary>Run the tests</summary>

```sh
cd web      && pnpm test && pnpm lint && pnpm typecheck && pnpm build
cd web      && pnpm exec playwright install && pnpm e2e
cd acoustic && uv run pytest
```

</details>

## Project layout

```
web/        the Next.js app, its tests and the evaluation harness
acoustic/   the Python audio analysis service
docs/       product spec, research, design and build plans
```

## Status and roadmap

Spark is a working portfolio project for people aged 18 and over. Accounts, recording and AI feedback are live. The scoring has **not yet been validated on a set of real recordings**; an [evaluation harness](web/eval/README.md) is built to check that feedback is consistent and ranks better takes higher.

| Next | |
|---|---|
| Evaluation | Run the harness on real recordings and tune the thresholds |
| Deeper feedback | Compare takes over time, likely audience questions, a countdown plan |
| Daily practice | Onboarding, drills such as nailing your opening, streaks |
| Polish | Try without an account, accessibility and device testing |

## Documents

- [Product and system spec](docs/superpowers/specs/2026-12-02-spark-design.md) and [roadmap](docs/superpowers/plans/2026-12-02-spark-roadmap.md)
- [Industry research](docs/research/2026-12-02-industry-research.md) and [AI provider research](docs/research/2026-12-03-analysis-providers.md)
- [Visual direction](docs/design/visual-direction.md) and [desktop design](docs/superpowers/specs/2026-12-03-spark-desktop-design.md)
- [Platform notes](docs/platform-notes.md) and [open follow-ups](docs/superpowers/plans/2026-12-03-spark-01-followups.md)

## License

[MIT](LICENSE), except the Python service in [`acoustic/`](acoustic/LICENSE), which is licensed under GPL-3.0-or-later because of the libraries it builds on.
