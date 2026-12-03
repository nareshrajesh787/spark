# Spark Plan 1: Foundations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deployed Spark web app where a 13+ user can sign up, create a talk, record or upload takes into private storage, play them back, and delete their data — on a verified free-tier platform, in the author's chosen visual direction.

**Architecture:** One Vercel project using Services: a Next.js (App Router, TypeScript) app in `web/` and a Python service in `acoustic/` (skeleton only in this plan; real measurement is Plan 2). Postgres (Neon) via Drizzle ORM; Better Auth for email + Google sign-in; private Vercel Blob for audio, uploaded directly from the browser with server-issued tokens and played back through an authorized route.

**Tech Stack:** Node 24, pnpm, Next.js (latest stable), React, TypeScript (strict), Tailwind CSS v4, Drizzle ORM + drizzle-kit, Neon Postgres, PGlite (tests), Better Auth, `@vercel/blob`, Zod, Vitest + Testing Library, Playwright; Python 3.13 + uv + FastAPI + pytest for `acoustic/`.

**Spec:** [docs/superpowers/specs/2026-12-02-spark-design.md](../specs/2026-12-02-spark-design.md) · **Roadmap:** [2026-12-02-spark-roadmap.md](2026-12-02-spark-roadmap.md)

## Global Constraints

- Users must be **13 or older**, checked from date of birth at sign-up (spec 4.1).
- Recordings and transcripts are **private to the user**; never public URLs, never used for training (spec 4.8).
- Users can delete any take, any talk, or their whole account; deletion removes audio from storage (spec 4.8).
- Talk takes up to **20 minutes**; practice takes up to **3 minutes** (spec 7.3).
- Recording must work in current Chrome, Safari (incl. iOS), Firefox, Edge; record **or** upload common audio formats (spec 7.3).
- Free tiers only (Vercel Hobby, free Postgres/storage); no paid subscriptions unless a limit forces it (spec 7.3).
- API keys and secrets are server-only; every record is authorized per user (spec 7.3).
- English only. Light and dark themes; mobile-first layouts (spec 8).
- Visual direction is chosen by the author from 2–3 mockups before UI build-out (spec 8). Until Task 5 lands, pages use plain unstyled markup.
- Every user-facing string about privacy is short and plain (spec 4.8).

## Review Focus

1. **iOS Safari recording** — Safari doesn't support `audio/webm`; recording must fall back to `audio/mp4` and upload/playback must accept it. (Task 6 test `picks audio/mp4 when webm unsupported`.)
2. **Microphone permission denied** — user sees what happened and how to re-enable it, and upload stays available. (Task 6 test `shows recovery and upload when permission denied`.)
3. **Another user's IDs** — requesting another user's talk, take or audio returns 404, not 403 or the data. (Task 7 test `returns 404 for another user's take audio`; Task 3 test `getTalk returns null for other user`.)
4. **Hitting the duration cap** — recording auto-stops at the cap and the audio recorded so far is kept, not discarded. (Task 6 test `auto-stops at max duration and keeps audio`.)
5. **Upload succeeded but saving the take failed / retried** — retrying `createTake` with the same blob pathname must not create duplicates, and a pathname outside the user's prefix is rejected. (Task 7 tests `createTake is idempotent on pathname`, `rejects pathname outside user prefix`.)

---

## File Structure

```
vercel.json                         # Services: web (Next.js) + acoustic (Python), rewrites
docs/platform-notes.md              # Task 2 findings: verified Hobby limits
web/
  package.json, tsconfig.json, next.config.ts, vitest.config.ts, playwright.config.ts
  drizzle.config.ts
  src/
    db/schema.ts                    # Drizzle tables (auth + talks + takes)
    db/client.ts                    # getDb(): Neon in prod, PGlite in tests
    db/test-db.ts                   # createTestDb(): fresh migrated PGlite per test
    auth/age.ts                     # isOldEnough()
    auth/auth.ts                    # Better Auth server config
    auth/auth-client.ts             # Better Auth client
    auth/session.ts                 # requireUser()
    talks/schema.ts                 # Zod talkInputSchema, TalkType
    talks/repo.ts                   # createTalk, listTalks, getTalk, deleteTalk
    takes/repo.ts                   # createTake, listTakes, getTake, deleteTake
    takes/storage.ts                # blob helpers: userPrefix, deleteBlobs, streamBlob
    recording/mime.ts               # pickRecordingMimeType()
    recording/use-recorder.ts       # useRecorder() hook
    recording/RecordPanel.tsx       # record UI + upload fallback
    account/delete-account.ts       # deleteAccount()
    styles/tokens.css               # design tokens (Task 5)
    components/ui/*                 # Button, Card, Field, … (Task 5)
    app/
      layout.tsx, page.tsx
      (auth)/sign-in/page.tsx, (auth)/sign-up/page.tsx
      api/auth/[...all]/route.ts
      api/takes/upload/route.ts     # Blob client-upload token route
      api/takes/[id]/audio/route.ts # authorized playback stream
      talks/page.tsx, talks/new/page.tsx, talks/[id]/page.tsx
      settings/page.tsx
  e2e/foundations.spec.ts
  e2e/fixtures/sample-take.mp3
acoustic/
  pyproject.toml, .python-version (3.13)
  main.py                           # FastAPI app: GET /health
  tests/test_health.py
```

---

### Task 1: Scaffold the repo

**Files:**
- Create: everything under `web/` from `create-next-app`, `web/vitest.config.ts`, `web/playwright.config.ts`, `acoustic/pyproject.toml`, `acoustic/.python-version`, `acoustic/main.py`, `acoustic/tests/test_health.py`, `vercel.json`, root `.gitignore`

**Interfaces:**
- Produces: `pnpm --dir web test` (Vitest), `pnpm --dir web e2e` (Playwright), `pnpm --dir web lint`, `pnpm --dir web typecheck`; `uv run --directory acoustic pytest`; acoustic `GET /health → {"status":"ok"}`.

- [ ] **Step 1:** `pnpm create next-app@latest web --ts --app --tailwind --eslint --src-dir --import-alias "@/*" --use-pnpm`. Enable `"strict": true` (default). Add scripts `typecheck: tsc --noEmit`, `test: vitest run`, `e2e: playwright test`. Add `prettier` as a dev dependency (the `.claude/hooks/format-lint.sh` hook runs `web/node_modules/.bin/prettier` and `eslint`). Pin `typescript` to the newest version that `typescript-eslint` supports — as of 2026-12-02 that is **6.x**; TS 7 crashes typescript-eslint.
- [ ] **Step 2:** Add Vitest (jsdom env, `@testing-library/react`, `@testing-library/jest-dom`) and a smoke test `web/src/app/page.test.tsx` → `renders the Spark name` asserting `screen.getByText(/spark/i)`. Run `pnpm --dir web test` → FAIL (page has default content), then replace `app/page.tsx` with a minimal page containing "Spark" → PASS.
- [ ] **Step 3:** Python service: `uv init --app acoustic`, Python 3.13, deps `fastapi`, dev deps `pytest`, `httpx`, `ruff` (the format/lint hook runs `acoustic/.venv/bin/ruff`). Test `acoustic/tests/test_health.py::test_health_ok` asserts `GET /health` returns 200 and `{"status": "ok"}`. Run `uv run --directory acoustic pytest` → FAIL, implement `main.py` (`app = FastAPI()`), → PASS.
- [ ] **Step 4:** Root `vercel.json`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "services": {
    "web": { "root": "web/" },
    "acoustic": { "root": "acoustic/", "entrypoint": "main:app" }
  },
  "rewrites": [
    { "source": "/acoustic/(.*)", "destination": { "service": "acoustic" } },
    { "source": "/(.*)", "destination": { "service": "web" } }
  ]
}
```

  Note for implementer: confirm the Services config shape against current Vercel docs (`vercel.com/docs/services`); if the key differs (e.g. `experimentalServices`), use the documented form and record it in `docs/platform-notes.md` in Task 2.
- [ ] **Step 5:** Playwright installed (Chromium + WebKit projects); `playwright.config.ts` uses `webServer: pnpm dev`. Placeholder `e2e/foundations.spec.ts::home shows Spark` → PASS.
- [ ] **Step 6:** Run lint, typecheck, test, pytest — all pass. Commit `chore: scaffold web and acoustic services`.

### Task 2: Verify the platform on the free tier (gate)

**Files:**
- Create: `docs/platform-notes.md`, `web/src/workflows/ping.ts`, `web/src/app/api/ping-workflow/route.ts`
- Modify: `acoustic/pyproject.toml` (add `praat-parselmouth`, `numpy`), `acoustic/main.py` (add `GET /health/parselmouth`)

**Interfaces:**
- Produces: `docs/platform-notes.md` with verified values that Plans 2–5 rely on.

This task answers, on a real Hobby deployment, the risks in spec §11. **If any check fails, stop and report to the author before continuing**, with the failing limit and the fallback options from spec §11 (cap take length, or move that piece to another free host).

- [ ] **Step 1:** Upgrade the CLI (`npm i -g vercel@latest`), `vercel link` the repo to a new Hobby project named `spark`, and run `vercel pricing` for: workflow, services, function duration, blob, AI gateway. Record results.
- [ ] **Step 2:** Add `GET /health/parselmouth` returning `{"praat_version": parselmouth.PRAAT_VERSION}`; test `test_parselmouth_loads` asserts the key exists. PASS locally.
- [ ] **Step 3:** Add a minimal Workflow (`'use workflow'` function with two `'use step'` steps, the second calling `${origin}/acoustic/health/parselmouth`) and a route that starts it and returns the run id. Follow the `vercel:workflow` skill for setup.
- [ ] **Step 4:** Deploy a preview (`vercel deploy`). Verify and record in `docs/platform-notes.md`:
  - acoustic service deploys with Parselmouth (bundle size within limit) and `/acoustic/health/parselmouth` returns 200
  - the workflow run completes on Hobby (check via `vercel` workflow inspection or logs)
  - max function duration available on Hobby (needed: acoustic analysis of a 20-min take; Plan 2 will measure actual time)
  - Blob private store available on Hobby; free storage and transfer quotas
  - Neon free tier attached via Marketplace (`vercel integration add neon`), `DATABASE_URL` present in env
- [ ] **Step 5:** Commit `chore: verify platform limits on Hobby` with the notes. Report the findings to the author in one short message.

### Task 3: Database schema and talk repository

**Files:**
- Create: `web/drizzle.config.ts`, `web/src/db/schema.ts`, `web/src/db/client.ts`, `web/src/db/test-db.ts`, `web/src/talks/schema.ts`, `web/src/talks/repo.ts`, `web/src/talks/repo.test.ts`, `web/src/talks/schema.test.ts`, `web/drizzle/` (generated migrations)

**Interfaces:**
- Consumes: `DATABASE_URL` (Task 2).
- Produces:
  - `type Db` and `getDb(): Db`; `createTestDb(): Promise<Db>` (fresh PGlite with migrations applied).
  - Tables `talks`, `takes` (plus Better Auth tables added in Task 4).
  - `TALK_TYPES = ['presentation','pitch','competition','interview','toast','custom'] as const`; `type TalkType`.
  - `talkInputSchema` (Zod) → `TalkInput`.
  - `createTalk(db, userId: string, input: TalkInput): Promise<Talk>`; `listTalks(db, userId): Promise<Talk[]>` (newest first); `getTalk(db, userId, talkId): Promise<Talk | null>`; `deleteTalkRow(db, userId, talkId): Promise<void>`.

`talks` columns: `id` (uuid), `userId`, `title` (required, 1–120 chars), `description`, `type` (TalkType, default `presentation`), `audience`, `script`, `goals` (text[]), `timeLimitMinSec`, `timeLimitMaxSec` (nullable ints), `talkDate` (date, nullable), `hasQa` (boolean), `createdAt`, `updatedAt`.

`takes` columns: `id` (uuid), `userId`, `talkId` (nullable FK → talks, `on delete cascade`), `kind` (`'talk' | 'practice' | 'onboarding'`), `blobPathname` (unique), `mimeType`, `durationMs` (int), `status` (`'uploaded'`; Plan 2 extends), `createdAt`.

`hasQa` default by type: presentation, pitch, interview → `true`; competition, toast → `false`; custom → `false` (user choice).

- [ ] **Step 1: Write failing tests** in `talks/schema.test.ts`:
  - `requires a title` — `talkInputSchema.safeParse({title:''}).success === false`
  - `rejects max time limit below min` — `{title:'x', timeLimitMinSec: 300, timeLimitMaxSec: 240}` fails
  - `defaults hasQa from type` — parsing `{title:'x', type:'pitch'}` gives `hasQa: true`; `{title:'x', type:'toast'}` gives `false`; explicit `hasQa:false` with `pitch` stays `false`
  - `accepts a past talk date` — allowed (users may log a talk already given)
- [ ] **Step 2:** Failing tests in `talks/repo.test.ts` (using `createTestDb()`):
  - `createTalk then listTalks returns it`
  - `listTalks only returns the user's talks`
  - `getTalk returns null for other user`
  - `deleteTalkRow cascades takes`
- [ ] **Step 3:** Run `pnpm --dir web test src/talks` → FAIL.
- [ ] **Step 4:** Implement schema, client (`@neondatabase/serverless` driver in prod; `@electric-sql/pglite` + `drizzle-orm/pglite` in tests), `drizzle-kit generate` migrations, Zod schema, repo.
- [ ] **Step 5:** Run tests → PASS. Run `pnpm --dir web drizzle-kit migrate` against the Neon dev branch. Commit `feat: talks schema and repository`.

### Task 4: Accounts with the 13+ rule

**Files:**
- Create: `web/src/auth/age.ts`, `web/src/auth/age.test.ts`, `web/src/auth/auth.ts`, `web/src/auth/auth-client.ts`, `web/src/auth/session.ts`, `web/src/auth/auth.test.ts`, `web/src/app/api/auth/[...all]/route.ts`, `web/src/app/(auth)/sign-in/page.tsx`, `web/src/app/(auth)/sign-up/page.tsx`, `web/src/middleware.ts` (or `proxy.ts` per current Next.js convention)
- Modify: `web/src/db/schema.ts` (Better Auth tables + `user.birthDate`)

**Interfaces:**
- Produces: `isOldEnough(birthDate: Date, today: Date, minAge = 13): boolean`; `auth` (Better Auth instance); `requireUser(): Promise<{ id: string; email: string; name: string }>` — redirects to `/sign-in` when signed out; protected routes `/talks/**`, `/settings`.

Better Auth: email + password and Google provider; Drizzle adapter; extra required user field `birthDate` (date). Sign-up must call `isOldEnough` server-side (Better Auth `before` hook on sign-up) and reject with message: **"Spark is for people 13 and older."** Google sign-up: after first Google sign-in, if `birthDate` is missing, route to a one-field "Your date of birth" step before any other page; under-13 → account deleted and the same message shown.

- [ ] **Step 1: Failing tests** `age.test.ts`:
  - `13th birthday today is old enough` — `isOldEnough(new Date('2013-12-02'), new Date('2026-12-02')) === true`
  - `one day short is not` — `isOldEnough(new Date('2013-12-03'), new Date('2026-12-02')) === false`
  - `leap-day birthday` — born `2012-02-29`, today `2025-02-28` → `false`; today `2025-03-01` → `true`
- [ ] **Step 2:** Failing test `auth.test.ts::rejects sign-up under 13` — calls the sign-up API with a birthDate 12 years ago against a test DB, expects an error with the exact message, and no user row.
- [ ] **Step 3:** Run → FAIL. Implement. Run → PASS.
- [ ] **Step 4:** Unstyled sign-in/sign-up pages (email, password, name, date of birth; "Continue with Google"). Google credentials via env `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`; if absent, hide the Google button rather than erroring.
- [ ] **Step 5:** Commit `feat: accounts with 13+ age requirement`.

### Task 5: Visual direction and base design system (author checkpoint)

**Files:**
- Create: `docs/design/directions/` (2–3 mockup HTML files), `docs/design/visual-direction.md`, `web/src/styles/tokens.css`, `web/src/components/ui/{Button,Card,Field,Badge}.tsx` + tests, `web/src/app/layout.tsx` (theme + fonts)

**Interfaces:**
- Produces: CSS variables in `tokens.css` (colour roles for light + dark, type scale, spacing, radius, motion durations), wired into Tailwind v4 `@theme`; components `Button` (variants `primary|secondary|ghost|danger`, sizes `sm|md|lg`, `loading` state), `Card`, `Field` (label, hint, error, wraps any input), `Badge`.

- [ ] **Step 1:** Using the `frontend-design:frontend-design` skill, create 2–3 distinct directions. Each is one HTML page showing the **same three screens**: the recording screen (signature moment — spec 8), a talk page with a takes list, and a sign-up screen; in both light and dark. Directions must differ meaningfully (type, colour, mood), and none may look like a stock dashboard template.
- [ ] **Step 2: Checkpoint — stop and ask the author to choose** (show them via the Artifact tool or open locally). Record the choice and any tweaks in `docs/design/visual-direction.md`. Do not continue until chosen.
- [ ] **Step 3:** Encode the chosen direction as tokens + fonts. Component tests: `Button renders loading state and is disabled while loading`, `Field shows error text and sets aria-invalid`, `Field associates label with input`. Run → FAIL → implement → PASS.
- [ ] **Step 4:** Restyle sign-in/sign-up with the components. Commit `feat: visual direction and base design system`.

### Task 6: Recorder

**Files:**
- Create: `web/src/recording/mime.ts`, `web/src/recording/limits.ts`, `web/src/recording/mime.test.ts`, `web/src/recording/use-recorder.ts`, `web/src/recording/use-recorder.test.ts`, `web/src/recording/RecordPanel.tsx`, `web/src/recording/RecordPanel.test.tsx`

**Interfaces:**
- Produces:
  - `pickRecordingMimeType(isSupported: (t: string) => boolean): string | null` — preference order `audio/webm;codecs=opus`, `audio/webm`, `audio/mp4`, `audio/ogg;codecs=opus`; `null` if none.
  - `useRecorder({ maxDurationMs }): { state: 'idle'|'requesting'|'recording'|'stopped'|'denied'|'unsupported'; elapsedMs; level /* 0..1 */; blob: Blob | null; mimeType: string | null; start(); stop(); reset() }`
  - `<RecordPanel maxDurationMs onComplete={(file: { blob: Blob; mimeType: string; durationMs: number }) => void} />` — record or choose a file (`accept="audio/*"`); upload path reads duration via an `<audio>` element's `loadedmetadata`.
  - Constants `TALK_MAX_MS = 20 * 60_000`, `PRACTICE_MAX_MS = 3 * 60_000` exported from `web/src/recording/limits.ts`.

- [ ] **Step 1: Failing tests:**
  - `mime.test.ts::prefers webm opus` and `picks audio/mp4 when webm unsupported` and `returns null when nothing supported`
  - `use-recorder.test.ts` (mock `MediaRecorder` + `getUserMedia`): `moves idle → recording → stopped and returns a blob`; `auto-stops at max duration and keeps audio` (fake timers; at `maxDurationMs` state is `stopped` and `blob` non-null); `sets denied when permission rejected` (getUserMedia rejects `NotAllowedError`); `stops mic tracks on stop and unmount`
  - `RecordPanel.test.tsx`: `shows recovery and upload when permission denied` — text explains how to allow mic access in browser settings and the file input is still present; `shows time remaining in the last minute`
- [ ] **Step 2:** Run → FAIL. Implement (level meter via `AnalyserNode` RMS; timer via `requestAnimationFrame` or 100 ms interval). Run → PASS.
- [ ] **Step 3:** Style RecordPanel as the signature recording screen per `docs/design/visual-direction.md`: calm, live level/waveform, clear timer and limit cues.
- [ ] **Step 4:** Commit `feat: in-browser recorder with upload fallback`.

### Task 7: Take storage, upload and playback

**Files:**
- Create: `web/src/takes/storage.ts`, `web/src/takes/repo.ts`, `web/src/takes/repo.test.ts`, `web/src/takes/actions.ts`, `web/src/app/api/takes/upload/route.ts`, `web/src/app/api/takes/upload/route.test.ts`, `web/src/app/api/takes/[id]/audio/route.ts`, `web/src/app/api/takes/[id]/audio/route.test.ts`

**Interfaces:**
- Consumes: `requireUser()` (Task 4), `getTalk()` (Task 3), `RecordPanel` output (Task 6).
- Produces:
  - `userPrefix(userId): string` → `users/${userId}/`; `takePathname(userId, takeId, mimeType): string` → `users/${userId}/takes/${takeId}.${ext}`.
  - `createTake(db, userId, { takeId, talkId | null, kind, blobPathname, mimeType, durationMs }): Promise<Take>` — idempotent on `blobPathname`; throws `ForbiddenPathError` if pathname doesn't start with `userPrefix(userId)`; throws if `talkId` isn't the user's.
  - `listTakes(db, userId, talkId): Promise<Take[]>` (oldest first, numbered 1..n in UI); `getTake(db, userId, takeId): Promise<Take | null>`; `deleteTake(db, userId, takeId): Promise<void>` (deletes blob then row).
  - Server action `saveTake(input)` wrapping `createTake` with `requireUser()`.
  - `POST /api/takes/upload` — Blob `handleUpload` token route: requires session; `allowedContentTypes` `audio/webm, audio/mp4, audio/mpeg, audio/ogg, audio/wav, audio/x-m4a, audio/aac`; `maximumSizeInBytes` 100 MB; pathname must be under the user's prefix; store **private**.
  - `GET /api/takes/[id]/audio` — streams the private blob with correct `Content-Type` and supports `Range` requests (needed for seeking and Safari playback); 404 when not found or not owned.

- [ ] **Step 1: Failing tests:**
  - `repo.test.ts`: `createTake is idempotent on pathname` (two calls → one row, same id); `rejects pathname outside user prefix`; `rejects talkId owned by another user`; `deleteTake removes blob and row` (blob deletion mocked; assert called with pathname)
  - `upload/route.test.ts`: `rejects when signed out` (401); `rejects non-audio content type`; `rejects pathname under another user's prefix`
  - `audio/route.test.ts`: `returns 404 for another user's take audio`; `honours Range header with 206 and Content-Range`
- [ ] **Step 2:** Run → FAIL. Implement with `@vercel/blob` (`handleUpload`, `get`/`head` for private access per current docs, `del`). Run → PASS.
- [ ] **Step 3:** Commit `feat: private take upload and playback`.

### Task 8: Talk setup, talk page and takes list

**Files:**
- Create: `web/src/app/talks/page.tsx`, `web/src/app/talks/new/page.tsx`, `web/src/app/talks/new/TalkForm.tsx`, `web/src/app/talks/new/TalkForm.test.tsx`, `web/src/app/talks/[id]/page.tsx`, `web/src/app/talks/[id]/TakesList.tsx`, `web/src/talks/actions.ts`, `web/src/talks/countdown.ts`, `web/src/talks/countdown.test.ts`

**Interfaces:**
- Consumes: `talkInputSchema`, `createTalk`, `listTalks`, `getTalk` (Task 3); `RecordPanel`, `TALK_MAX_MS` (Task 6); upload route + `saveTake` + `listTakes` + audio route (Task 7); UI components (Task 5).
- Produces: server action `createTalkAction(formData) → redirect /talks/[id]`; `formatTalkCountdown(talkDate: Date, today: Date): string`; pages as listed.

Talk setup is **one screen**; only Title is required (spec 4.3). Fields: title, description ("What is this talk?"), type (6 presets with plain labels: Presentation, Pitch, Competition speech, Interview answers, Toast / ceremony, Custom), audience, script/outline (large textarea, paste-friendly), delivery goals (chips: "Sound confident", "Stay under the time limit", "Slow down", "Fewer filler words", plus free text), time limit min/max (mm:ss inputs), talk date, Q&A toggle (pre-set from type). Talk page: title, date countdown ("in 9 days" / "today" / "3 days ago"), "Record a take" (RecordPanel with `TALK_MAX_MS`), takes list (Take 1..n, date, duration, play, delete with confirm). The first take is labelled **Baseline**. Privacy line shown above the first recording: **"Your recordings are private to you and never used to train AI. You can delete them anytime."**

- [ ] **Step 1: Failing tests** `TalkForm.test.tsx`: `only title is required to submit`; `choosing Pitch turns Q&A on, Toast turns it off`; `shows error when max time is below min`; `parses mm:ss into seconds` (e.g. `5:30` → `330`).
- [ ] **Step 2:** Failing test for the countdown formatter `formatTalkCountdown(talkDate, today)` in `web/src/talks/countdown.test.ts`: `in 9 days`, `today`, `tomorrow`, `3 days ago`.
- [ ] **Step 3:** Run → FAIL. Implement pages/components in the chosen visual direction. Run → PASS.
- [ ] **Step 4:** Commit `feat: talk setup, talk page and takes`.

### Task 9: Deletion and settings

**Files:**
- Create: `web/src/account/delete-account.ts`, `web/src/account/delete-account.test.ts`, `web/src/app/settings/page.tsx`
- Modify: `web/src/talks/repo.ts` (add `deleteTalk` that removes all take blobs then the row), `web/src/talks/repo.test.ts`

**Interfaces:**
- Produces: `deleteTalk(db, userId, talkId): Promise<void>`; `deleteAccount(db, userId): Promise<void>` — deletes every blob under `userPrefix(userId)` (paginated `list` + `del`), then all rows, then the auth user and sessions.

- [ ] **Step 1: Failing tests:** `deleteTalk removes all take blobs then rows`; `deleteAccount removes all blobs under the user prefix across pages` (mock list returning 2 pages); `deleteAccount leaves other users' data intact`; `deleteAccount removes the user and sessions`.
- [ ] **Step 2:** Run → FAIL. Implement. Run → PASS.
- [ ] **Step 3:** Settings page: account info, "Delete account" with typed confirmation ("delete"), and the privacy explanation. Delete talk button on the talk page with confirmation.
- [ ] **Step 4:** Commit `feat: delete talks and account`.

### Task 10: End-to-end slice and deploy

**Files:**
- Create: `web/e2e/foundations.spec.ts` (replace placeholder), `web/e2e/fixtures/sample-take.mp3` (≈10 s, generated with `ffmpeg -f lavfi -i "sine=frequency=220:duration=10" sample-take.mp3`)

- [ ] **Step 1:** E2E tests (Chromium with `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`; WebKit for the upload path):
  - `sign up, create talk, upload a take, play it, delete it` — sign up (birthDate 20 years ago) → new talk (title only) → upload fixture → take appears labelled Baseline with duration ≈ 0:10 → audio element loads (readyState ≥ 1) → delete → list empty.
  - `record a take with the fake microphone` — record ~3 s → stop → take appears.
  - `under-13 sign-up is refused` — shows "Spark is for people 13 and older."
  - `signed-out visit to /talks redirects to sign-in`.
- [ ] **Step 2:** Run `pnpm --dir web e2e` against a Neon dev branch + Blob dev store → all PASS.
- [ ] **Step 3:** Deploy a preview, repeat the first E2E manually on a real iPhone (Safari) — record and play back. Note result in `docs/platform-notes.md`.
- [ ] **Step 4:** Commit `test: foundations end-to-end`. Promote to production only with the author's go-ahead.
