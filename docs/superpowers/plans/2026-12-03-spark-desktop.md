# Spark Desktop and Upload Limits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Spark a real desktop website (sidebar, dashboard, talk workspace) without changing the phone experience, and cap uploads before the site goes public.

**Architecture:** One Next.js app and one set of routes. Layout switches at 1024px (Tailwind `lg`) with CSS; JavaScript asks the width only to decide whether the recorder is mounted inline. Upload limits are a ledger table checked under a database lock before a Blob token is issued.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind v4 (project tokens only), Drizzle, Neon / PGlite, Vitest + Testing Library, Playwright 1.63.0.

**Spec:** [docs/superpowers/specs/2026-12-03-spark-desktop-design.md](../specs/2026-12-03-spark-desktop-design.md). Mockup: [docs/design/desktop/directions.html](../../design/desktop/directions.html), direction A (the highlighted script sentence and sample figures in it are not requirements).

## Global Constraints

- Desktop layout at **1024px and wider**; narrower keeps today's layout, unchanged.
- Crossing 1024px never loses a recording in progress, a pending save or typed text.
- Limits per account: **150 MB** stored audio, **20** uploads started per 24 hours. Whole site: **800 MB**, **60** per 24 hours. MB = 1024 × 1024 bytes.
- Script cap **50,000** characters. Read time at **140** words a minute.
- Colours, radii and type come only from the tokens in `web/src/styles`; both themes. Touch targets at least 44px. Keyboard and screen-reader access.
- `requireUser()` / `currentUser()` is the check in every page, action and route; every query filters by `userId`. Storage paths (`blobPathname`) never reach the browser.
- Errors are logged with `logSafely`. Never read or print `web/.env.local`.
- Read `web/AGENTS.md` and the matching guide in `node_modules/next/dist/docs/` before using a Next.js API.
- Commits carry no attribution lines. Never push to or merge into `main`.
- Commands (from `web/`): `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm e2e`.

## Review Focus

1. Clicking a sidebar or breadcrumb link while recording, saving or editing the script: the user is asked first; nothing is lost silently.
2. Resizing across 1024px mid-recording or with an unsaved take: the same recording carries on (Tasks 4 and 8).
3. Two upload requests at once near a limit: only what fits is granted (Task 1).
4. A failed upload retried: refused with a message that says when it will work, never a silent loss (Task 1).
5. Pressing `R` while typing, with Ctrl/Cmd held, held down, or with a confirmation open: nothing happens (Task 6).

---

### Task 1: Upload limits

**Files:**
- Create: `web/src/takes/quota.ts`, `web/src/takes/quota.test.ts`, `web/drizzle/0004_*.sql` (generated with drizzle-kit)
- Modify: `web/src/db/schema.ts`, `web/src/takes/limits.ts`, `web/src/app/api/takes/upload/route.ts` (and its test), `web/src/takes/repo.ts`, `web/src/takes/save-recording.ts`, `web/src/talks/repo.ts`, `web/src/account/delete-account.ts`, `web/src/app/api/cron/purge-signups/route.ts`, `web/e2e/harness/` only if the token stand-in needs it

**Interfaces:**
- Produces, in `limits.ts`: `USER_STORAGE_BYTES = 150 * 1024 * 1024`, `SITE_STORAGE_BYTES = 800 * 1024 * 1024`, `USER_DAILY_UPLOADS = 20`, `SITE_DAILY_UPLOADS = 60`, `GRANT_EXPIRY_MS = UPLOAD_TOKEN_LIFETIME_MS + 60 * 60_000`.
- Table `upload_grants`: `pathname text primary key`, `userId text not null` (**no foreign key**: daily counts outlive deleted accounts), `bytes bigint (number mode) not null`, `state text not null` in `pending | stored | released`, `createdAt timestamptz not null default now`. Indexes on `userId` and `createdAt`.
- In `quota.ts`:
  - `reserveUpload(db, userId, pathname, bytes, now = new Date()): Promise<{ ok: true } | { ok: false; reason: "user-storage" | "user-daily" | "site-storage" | "site-daily" | "taken"; message: string }>`
  - `releaseUploads(db, pathnames: string[]): Promise<void>`
  - `releaseUserUploads(db, userId): Promise<void>`
  - `reclaimExpiredUploads(db, now, userId?): Promise<{ reclaimed: number; failed: number }>`

**Rules:**
- Storage used = sum of `bytes` over grants not `released`. Daily count = grants with `createdAt` in the last 24 hours, in any state.
- `reserveUpload` first reclaims this user's expired `pending` grants, then checks and writes in one transaction holding `pg_advisory_xact_lock(hashtext('upload_grants'))`.
- Asking again for a pathname that is `pending` and the caller's own replaces its `bytes` without counting a second upload. A `stored` or `released` pathname, or someone else's, is `taken`.
- Reclaim: a `pending` grant older than `GRANT_EXPIRY_MS` with no take row is marked `released` under the lock, then its blob is deleted; if deletion fails it goes back to `pending`. Releasing rows older than 24 hours may be deleted.
- The browser sends `clientPayload: JSON.stringify({ bytes: blob.size })` from `saveRecording`. The route rejects a missing or non-integer size, or one outside `1..MAX_TAKE_BYTES` (400), reserves, answers a refusal with 429 and `{ error: message }`, and sets `maximumSizeInBytes: bytes`.
- `createTake` marks the grant `stored` with the stored file's real size, in the same transaction as the insert and under the same lock. A `released` grant means the upload expired: `InvalidTakeError` (the client then re-uploads). No grant at all (takes made before this table): insert one as `stored`.
- `deleteTake`, `deleteTalk`, refused/discarded uploads and `deleteAccount` release after the blob is gone. Exception: discarding an upload whose grant is still `pending` deletes the blob but leaves the grant `pending`, because its token could still be used.
- The client must show the server's refusal. `upload()` hides the response body, so when an upload fails, `saveRecording` asks a new server action `uploadAllowance(bytes): Promise<{ message: string | null }>` (read-only check, own user only) and shows that message if present, keeping the take.
- The daily cron also calls `reclaimExpiredUploads(db, now)` and returns 500 if any failed.

**Messages (exact):**
- user-storage: `You’ve used your 150 MB of recording space. Delete a few takes, then try again. If an upload just failed, its space frees up within about an hour.`
- user-daily: `You’ve reached today’s limit of 20 uploads. Try again tomorrow.`
- site-storage: `Spark’s shared recording space is full right now. Please try again later.`
- site-daily: `Spark has reached today’s upload limit for everyone. Please try again tomorrow.`

- [ ] **Step 1:** Write failing tests in `quota.test.ts` (with `createTestDb`, `fakeBlobStore`): each of the four limits refuses at the boundary and allows exactly at it; `Promise.all` of two 80 MB reservations for one user grants exactly one; same pathname re-reserved counts once; another user's pathname is `taken`; release frees space but not the daily count; reclaim deletes an expired orphan and frees it, leaves a saved take and a young grant, and restores `pending` when deletion fails; account deletion frees storage.
- [ ] **Step 2:** `pnpm test quota` fails (module missing).
- [ ] **Step 3:** Add schema, migration, limits and `quota.ts`.
- [ ] **Step 4:** Write failing tests for the route (400, 429 with message, `maximumSizeInBytes`), `createTake` (marks stored; expired grant refused), deletions releasing, cron, and `saveRecording` showing the refusal message while keeping the take.
- [ ] **Step 5:** Implement; `pnpm test && pnpm lint && pnpm typecheck` pass.
- [ ] **Step 6:** Commit `feat: limit stored audio and daily uploads`.

---

### Task 2: Desktop shell, navigation guard and the dashboard route

**Files:**
- Create: `web/src/components/shell/{AppShell,Sidebar,nav-guard}.tsx` + tests, `web/src/app/dashboard/{layout,page}.tsx`, `web/src/app/talks/layout.tsx`, `web/src/app/settings/layout.tsx`
- Modify: `web/src/proxy.ts` (add `/dashboard/:path*`), every redirect to `/talks` after signing in (`app/page.tsx`, `(auth)/GoogleButton.tsx`, `use-auth-form.ts`, `birth-date/actions.ts`, `birth-date/page.tsx`), existing tests that expect it

**Interfaces:**
- Produces: `AppShell({ children })`; `NavGuardProvider`, `useNavGuard(held: boolean, question: string): void`, `GuardedLink(props: ComponentProps<typeof Link>)`. Every in-app link that can be on screen beside a recorder or editor uses `GuardedLink`.
- `app/talks/page.tsx` exports its list as `TalkList` in `web/src/talks/TalkList.tsx`, used by `/talks` and by `/dashboard` below 1024px.

**Behaviour:**
- Sidebar at `lg` only: wordmark, Dashboard, Talks, Practice and Progress (text marked "soon", not links, not focusable), Settings, New talk. `aria-current="page"` on the active item. A skip link to main content.
- While any guard is held, `GuardedLink` shows an in-page confirmation (the held question, "Leave", "Stay here") instead of navigating; modified clicks that open a new tab pass through.
- Each page keeps exactly one `<main>`. Below `lg` every existing page renders as before.
- `/dashboard` at this point renders the phone `TalkList`; Task 3 adds the desktop view.

- [ ] **Step 1:** Failing tests: guard blocks and then allows navigation; new-tab click passes; sidebar marks the current page and "soon" items are not links; proxy redirects a signed-out `/dashboard`.
- [ ] **Step 2:** Run them; they fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm test && pnpm lint && pnpm typecheck && pnpm build` pass.
- [ ] **Step 5:** Commit `feat: add the desktop shell and dashboard route`.

---

### Task 3: Dashboard and talks table

**Files:**
- Create: `web/src/dashboard/{repo,summary}.ts` + tests, `web/src/dashboard/{Dashboard,NextTalk,WeekCard,TalksTable,RecentTakes}.tsx` + tests
- Modify: `web/src/app/dashboard/page.tsx`, `web/src/app/talks/page.tsx`

**Interfaces:**
- Consumes: `AppShell`, `TalkList`, `GuardedLink`; `GET /api/takes/{id}/audio`.
- Produces:
  - `loadDashboard(db, userId): Promise<{ talks: TalkRow[]; recent: RecentTake[]; week: { createdAt: string; durationMs: number }[] }>` (`week`: takes of the last 8 days)
  - `TalkRow = { id; title; type; audience; talkDate: string | null; createdAt: string; timeLimitMaxSec: number | null; takeCount: number; lastDurationMs: number | null }`
  - `RecentTake = { id; talkId; talkTitle; name: string; durationMs; createdAt: string }` (`name` positional within its talk, as `takeName`)
  - `pickNextTalk(talks, today: Date): TalkRow | null` — nearest `talkDate` today or later; else newest `createdAt`.
  - `lastSevenDays(takes, today: Date): { date: Date; count: number; ms: number }[]` — seven viewer-local calendar days ending today, oldest first.
  - `TalksTable({ talks })`.

**Behaviour:** as spec "Dashboard". Date-dependent figures are computed in the browser (`useToday`), with a stable placeholder before then. The bar chart has a text equivalent. Only one recent take plays at a time. No talks: one invite panel. No takes in seven days: zeros and "Record a take to see your week here." `/talks` shows the table at `lg`, `TalkList` below. Only fields listed above are sent to client components.

- [ ] **Step 1:** Failing tests: `loadDashboard` returns only the caller's rows, correct counts, last duration and take names, and no `blobPathname`; `pickNextTalk` (past dates skipped, today included, none dated, empty); `lastSevenDays` (local midnight edges, eighth day excluded); components' empty states.
- [ ] **Step 2:** Run; fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Suite, lint, typecheck, build pass.
- [ ] **Step 5:** Commit `feat: add the desktop dashboard and talks table`.

---

### Task 4: Talk workspace

**Files:**
- Create: `web/src/components/shell/use-is-desktop.ts`, `web/src/talks/read-time.ts` + test, `web/src/app/talks/[id]/ScriptPanel.tsx`
- Modify: `web/src/app/talks/[id]/{TalkScreen,TakeRecorder,TakesList}.tsx` and tests, `use-back-guard.ts` if needed

**Interfaces:**
- Consumes: `useNavGuard`, `GuardedLink`.
- Produces: `useIsDesktop(): boolean` (`matchMedia("(min-width: 64rem)")` via `useSyncExternalStore`, server value `false`); `wordCount(script): number`; `readTimeSeconds(words): number` (`Math.round(words / 140 * 60)`); `ScriptPanel({ talk })`.

**Behaviour:**
- `lg`: header (breadcrumb, title, fact badges); left column `ScriptPanel` (script, word count, "about m:ss aloud", empty state) with notes beneath; right column the recorder then takes. Talk deletion and privacy note remain reachable.
- `TakeRecorder` keeps **one position in the React tree** at every width. It is mounted when `isDesktop || recording`. Whenever it holds anything unsaved it sets `recording`, so narrowing the window keeps it. Other regions are hidden with `max-lg:hidden` while `recording`.
- Inline on desktop: no Leave button, no second title, no focus stealing on mount. After a save it resets for the next take, the list refreshes and "Take saved." is announced. Discarding is possible without leaving.
- `useNavGuard(unsaved || saving, "Leave without saving? This recording will be lost.")`. Browser back and tab close stay guarded.
- Below `lg` behaviour is identical to today; existing tests pass unchanged except for new wrappers.

- [ ] **Step 1:** Failing tests: read-time functions (empty script 0; 140 words 60 s); desktop shows script and recorder together; **an unsaved take survives `matchMedia` flipping desktop→narrow and back** (same pending take, save still works); after saving on desktop the recorder is ready again; a guarded breadcrumb asks first.
- [ ] **Step 2:** Run; fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Suite, lint, typecheck, build pass.
- [ ] **Step 5:** Commit `feat: add the desktop talk workspace`.

---

### Task 5: Edit the script in place

**Files:**
- Modify: `web/src/talks/{repo,actions,schema}.ts` + tests, `web/src/app/talks/[id]/ScriptPanel.tsx` + test

**Interfaces:**
- Produces: `updateTalkScript(db, userId, talkId, script: unknown): Promise<boolean>` (false if not the user's talk or invalid); action `saveScript(talkId: string, script: string): Promise<{ ok: true } | { ok: false; error: string; signedOut?: true }>` using `currentUser`, never a redirect. The script validator is shared with `talkInputSchema`.

**Behaviour:** "Edit script" turns the text into a labelled textarea with a live word count and read time; Save and Cancel. Over 50,000 characters or containing NUL: refused with a message. Cancel with changes asks first. While changed, `useNavGuard` and the unload warning are held. A failed or signed-out save keeps the text. Editing continues to work while a take is being recorded beside it.

- [ ] **Step 1:** Failing tests: owner updates; other user gets `false` and the row is unchanged; 50,001 characters refused; signed-out action returns `signedOut`; component keeps text on failure and asks before cancelling changes.
- [ ] **Step 2:** Run; fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Suite, lint, typecheck pass.
- [ ] **Step 5:** Commit `feat: edit a talk's script in place`.

---

### Task 6: Compare takes, drag and drop, and the R shortcut

**Files:**
- Create: `web/src/app/talks/[id]/CompareTakes.tsx` + test
- Modify: `web/src/recording/RecordPanel.tsx` + test, `web/src/app/talks/[id]/{TakesList,TakeRecorder,TalkScreen}.tsx`

**Interfaces:**
- Produces: `RecordPanel` prop `desktopControls?: boolean` (drop target and shortcut on); `CompareTakes({ takes: [TakeSummary & { name: string }, same], limitSec: { min: number | null; max: number | null }, onClose })`.

**Behaviour:**
- Compare (desktop only, offered with two or more takes): choose exactly two, then a view across the workspace with each take's name, date, length, player, and "m:ss over", "m:ss under" or "within limit" when a limit exists, plus the difference in length. Starting one player pauses the other. Close returns focus. The recorder stays mounted.
- Drop: a file dropped on the record panel goes through the same path as the file input (type, size, length, replace confirmation, `locked`, recording blocks it). Several files: the first. A visible drag-over state and hint "or drop an audio file here". While mounted, a file dropped elsewhere in the window does nothing (no navigation).
- `R`: same effect as pressing the record button, including its confirmations and locks. Ignored when focus is in an input, textarea, select or contenteditable, with Ctrl/Meta/Alt, on key repeat, or while any confirmation is open. The button shows the `R` hint and sets `aria-keyshortcuts="r"`.

- [ ] **Step 1:** Failing tests for each ignore case of `R`, for start/stop, for drop (accepted, refused type, while recording, while locked, outside the panel), and for compare labels at limit edges.
- [ ] **Step 2:** Run; fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Suite, lint, typecheck, build pass.
- [ ] **Step 5:** Commit `feat: compare takes, drop audio files and record from the keyboard`.

---

### Task 7: Desktop layouts for the remaining screens

**Files:**
- Modify: `web/src/app/talks/new/{page,TalkForm}.tsx`, `web/src/app/settings/page.tsx`, `web/src/app/(auth)/AuthShell.tsx`, `web/src/app/talks/[id]/not-found.tsx`

**Behaviour (`lg` only; below it unchanged):** New talk: details in the left column, a tall script box on the right, one form, same field order for keyboard and screen readers, back-swipe and failed-submit protections intact, `useNavGuard` held once anything is typed. Settings: two columns inside the shell, no "Back to your talks" link. Sign in, sign up, date of birth: split screen, brand panel (wordmark and one line: "Practise out loud. Walk in ready.") beside the form. Not-found sits inside the shell.

Use the `frontend-design:frontend-design` skill's guidance within the existing tokens.

- [ ] **Step 1:** Failing test: typing in the new-talk form holds the guard. Run; fails.
- [ ] **Step 2:** Implement all layouts.
- [ ] **Step 3:** Suite, lint, typecheck, build pass.
- [ ] **Step 4:** Commit `feat: lay out forms, settings and sign-in for desktop`.

---

### Task 8: End-to-end checks and records

**Files:**
- Create: `web/e2e/desktop.spec.ts`
- Modify: `web/e2e/{support.ts,foundations.spec.ts,auth.spec.ts}`, `web/playwright.config.ts` if needed, `docs/superpowers/plans/2026-12-03-spark-01-followups.md`, `docs/superpowers/plans/2026-12-02-spark-roadmap.md`, `.claude/agents/ui-reviewer.md` (check both layouts)

**Scenarios:** existing specs pass on `mobile-safari` as before and on `chromium`/`webkit` (1280px) through the desktop UI. `desktop.spec.ts` (skipped on the phone profile): sign up → dashboard empty state → new talk → record inline → dashboard shows it; edit script and reload; record two takes and compare; drop a file; `R` records; **start recording at 1280px, resize to 800px, then back, stop and save**; click Dashboard mid-recording and choose "Stay here".

Record that upload limits are done, add roadmap row "1b Desktop and upload limits", and keep the other launch items open.

- [ ] **Step 1:** Write the scenarios; `pnpm e2e` — fix what fails in the app, not by weakening assertions.
- [ ] **Step 2:** `pnpm test && pnpm lint && pnpm typecheck && pnpm build && pnpm e2e` all pass.
- [ ] **Step 3:** Commit `test: desktop end to end`.
