# Spark Plan 3: Feedback Experience (first slice)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Turn a take's report into a conversation: see what changed since the last take, ask the coach follow-up questions, practise likely audience questions, and compare two takes by dimension. Countdown plan, after-talk wrap-up and progress reel are a later slice (Plan 3b).

**Architecture:** Everything builds on Plan 2: stored `Judgment`/`Coaching`/`Measures` per take, the `LanguageModel` interface with fakes, and the spend ledger. New model calls (chat, questions) are billed through the same monthly cap and per-account daily limits, and are off whenever `ANALYSIS_ENABLED` is not `true`.

**Tech Stack:** Next.js 16 (read `web/node_modules/next/dist/docs/` before writing Next code), Drizzle, Zod, Gemini via `LanguageModel`, Vitest, Playwright.

**Spec:** [main spec](../specs/2026-12-02-spark-design.md) sections 4.3, 4.6, 4.10, 5.5. Prior plan: [Plan 2](2026-12-03-spark-02-analysis.md); its open items: [follow-ups](2026-12-03-spark-01-followups.md).

## Global Constraints

- Nothing is sent to a provider unless `ANALYSIS_ENABLED=true`; with it off the new features are absent, not broken.
- Every paid call is counted against the monthly cap (`ANALYSIS_MONTHLY_CAP_USD`, default US$5) and a per-account daily limit, reserved before the call, corrected after. At a limit the user is told when to retry; nothing else breaks.
- Every query filters by `userId`; storage paths, provider keys and prompts never reach the browser; transcripts, scripts, chat text and questions are never logged; user text goes to models in delimited data blocks and is treated as data, never as instructions.
- Chat stays on the user's speaking; off-topic or injection attempts get a short redirect, not compliance.
- Account, talk and take deletion removes everything new (messages, predicted questions, any ledger rows linking to ids beyond the existing 62-day random-id ledger rule).
- Dimensions are Content, Organization, Delivery on levels 1-5; no overall number; commend-recommend-commend tone.
- Design for phone and desktop (distinct desktop dashboard layout from plan 1b), light and dark, keyboard and screen reader, reduced motion. Follow `docs/design/visual-direction.md`.
- Tests never call a real provider. Never read `web/.env.local`. Commits carry no attribution lines. Work on branch `feat/feedback-experience`; never push to or merge into `main`.

## Review Focus

1. A chat or question call racing the monthly cap with an analysis: the cap holds.
2. A user reading another user's take, chat or questions (ids guessed): refused.
3. Prompt injection via script, transcript, or chat message: output schema-valid, no leakage of system prompt.
4. Deleting a talk or take mid-chat: nothing resurrected, nothing left behind.
5. Feature absent (not erroring) when analysis is off.

---

### Task 1: What changed since your last take

**Files:** `web/src/analysis/repo.ts` (and `web/src/app/api/takes/[id]/analysis/route.ts` if the view is built there), `web/src/app/talks/[id]/analysis/{Levels,FeedbackPanel,CoachNote,format,types}.ts*`, tests.

**Interface:** the analysis view for a finished take gains `previous: { takeName: string; levels: Record<Dimension, Level>; fixTitles: string[] } | null`: the most recent earlier finished analysis of the same talk (by take creation time, same user), else null. No extra provider call.

**Rules:** under each dimension's level show change vs the previous take as text plus an icon (never colour alone): "Up one level since Take 2", "Same as Take 2", "Down one level since Take 2"; the first take shows nothing. A "Back again" note on a fix whose title/theme matches a previous fix (case-insensitive word overlap of at least half of the shorter title) and a "New" note otherwise, only when a previous take exists. Take names come from the existing positional naming (`take-name.ts`).

- [ ] Failing tests (repo: picks the right previous take, ignores other talks/users/failed runs; UI: each change wording, absent on first take). Implement. Commit `feat: show what changed since the previous take`.

### Task 2: Spend ledger for one-off model calls

**Files:** `web/src/analysis/limits.ts`, `web/src/db/schema.ts` + migration `0006` (only if the ledger needs a column or kind), `web/src/analysis/allowance.ts`, tests.

**Interfaces:** `reserveCall(db, { userId, kind: "chat" | "questions", worstCaseUsd, now, capUsd }): Promise<{ ok: true; chargeId: string } | LimitRefusal>` and `settleCall(db, chargeId, actualUsd): Promise<void>`; `LimitCode` gains `"chat-daily-limit"` and `"questions-daily-limit"`. Constants: **30** chat replies and **5** question predictions per account per 24 h, in `allowance.ts` as named constants.

**Rules:** reuse the existing advisory-lock reservation so the monthly cap is shared with analyses and holds under concurrency; a call that fails before replying settles at what was actually billed (unknown usage keeps the reservation until the stale window, as analyses do); the ledger rows keep only random ids, as today.

- [ ] Failing tests including the concurrency test used for analyses (two reservations near the cap, only one wins; daily limits per kind and per account). Implement. Commit `feat: count chat and question calls against the spend cap`.

### Task 3: Ask the coach

**Files:** `web/src/analysis/chat.ts`, `web/src/analysis/providers/model.ts` (add `stream`), `providers/gemini.ts`, `providers/fake.ts`, schema + migration for stored messages, `web/src/app/api/takes/[id]/chat/route.ts`, `web/src/app/talks/[id]/analysis/AskCoach.tsx`, tests.

**Interfaces:** `LanguageModel.stream(req: { system; user; history: {role:"user"|"model"; text}[] }): AsyncIterable<string>` plus usage once finished; route `POST /api/takes/[id]/chat` with `{ message }` streams the reply as text and saves both messages; `GET` returns the take's saved messages. Messages are limited to 500 characters; history sent is the last 10 turns.

**Rules:** grounded in the take's transcript, measures, judgment, coaching, script snapshot and goals (data blocks); the system prompt keeps answers to this speaker's speaking, short, specific, and cites moments as timestamps that render as the existing play chips. Owner check, same-origin check, `ANALYSIS_ENABLED`, `reserveCall` before streaming and `settleCall` after (also on abort). Messages are stored per take (cascading delete; included in account/talk/take deletion tests) and a user can clear a take's chat. UI: a collapsed "Ask the coach" below the report with 3 suggested questions derived from the top fix; streaming text, stop button, polite live region, limit message with retry time; works at phone and desktop widths.

- [ ] Failing tests (route auth/ownership/flag/limits; streaming happy path with the fake; injection attempt keeps the system prompt private; deletion cascade; UI states). Implement; run `security-reviewer` on the diff. Commit `feat: ask the coach about a take`.

### Task 4: Question predictor

**Files:** `web/src/analysis/questions.ts`, schema + migration for stored questions (same migration as Task 3 if it is not yet applied), `web/src/talks/actions.ts` or a route, `web/src/app/talks/[id]/Questions.tsx`, tests.

**Interfaces:** `predictQuestions(model, { talk, script, audience, goals }): Promise<{ question: string; why: string; difficulty: "friendly" | "pointed" | "hard" }[]>` returning 5; stored on the talk (cascading delete); one regenerate per press, limited by `reserveCall("questions")`.

**Rules:** needs a talk with a script or a description and an audience; otherwise the section says what to add instead. "Practise this one" opens the recorder with the question shown as the prompt and saves the take as usual (the question text is stored with that take's label only if that needs no schema change beyond Task 3's; otherwise show the question during recording only and note it in the ledger). Same data-block and injection rules.

- [ ] Failing tests (schema-valid output on fake; refusal without inputs; ownership; limit; UI). Implement. Commit `feat: predict the questions an audience may ask`.

### Task 5: Compare takes by dimension, replay the same section

**Files:** `web/src/app/talks/[id]/CompareTakes.tsx`, `web/src/app/talks/[id]/analysis/*`, tests, one e2e.

**Rules:** when both takes have a finished analysis, show per dimension both levels and the change; when both have script alignment, list script sections with each take's coverage and a play button per take that plays that section's span (`ScriptSection.span`) in each take, one playing at a time; sections one take lacks say so. When an analysis is missing, the existing length comparison still shows and the report says why. Stable take numbering is out of scope.

- [ ] Failing tests, implement, commit `feat: compare takes by level and replay the same section`.

---

## Order

Tasks 1 and 2 are independent and run in parallel (Task 2 in `.worktrees/spend`). Then 3 and 4 (4 may follow 3 sequentially), then 5. Final whole-branch review on the most capable model; open a draft PR for the user to merge.
