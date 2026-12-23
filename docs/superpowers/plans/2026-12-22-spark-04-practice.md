# Spark Plan 4: Profile, Daily Practice, Habit, Onboarding

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development.

**Goal:** A reason to come back between talks, and a first visit that listens first.

**Spec:** [main spec](../specs/2026-12-02-spark-design.md) sections 4.1, 4.2, 4.5, 4.6, 4.10. Approved by the author 2026-12-22.

## Global Constraints

- Prompts and drills are a hand-written library in code. Profile, focus, streaks and session picking are computed from stored data: no extra model calls.
- A practice session is analysed like a take: same monthly cap and daily limit of 10, same pipeline, off unless `ANALYSIS_ENABLED=true`. At a limit, or with analysis off, the session is still saved and counts toward the habit.
- Practice audio counts against the storage and upload quotas in `takes/quota.ts`.
- Every query filters by `userId`; no transcripts or prompts with user text are logged; account deletion removes everything new.
- Migrations only add (they run against production while old code is live).
- Levels 1-5 per dimension, never an overall score. Private progress only. Missed days and weeks are never scolded.
- Phone and desktop (distinct desktop layout), light and dark, keyboard and screen reader, reduced motion, 44px targets; follow `docs/design/visual-direction.md`.
- Tests never call a provider. Never read `web/.env.local`. No attribution lines. Never push to `main`.

---

### Task 1: Speaker profile

A per-user profile computed from finished analyses of every take (talk and practice): level per dimension with a trend, weighted toward recent takes; delivery sub-skills (pace, pace variation, pausing, fillers, pitch variety, energy) from stored measures against the existing norms; and the current focus: the one or two weakest, most improvable areas. Q&A practice answers count for delivery only. Show it on the dashboard and on its own page, with an empty state. Commit `feat: show a speaker profile`.

### Task 2: Daily practice

Library in code: impromptu topics (60s speaking, 15s prep), prepared topics (60s prep, 60-90s), targeted drills per focus area ("open strong in 15 seconds", "pause instead of filler", "slow down for key points", "point, reason, example, point", "read aloud with variety"). "Today's session" is picked from the current focus with variety, stable for the calendar day, and another format can be chosen. A session is a take with no talk, with its prompt recorded in an additive schema change. The judge and coach are told the drill and its goal, with no script or talk time limit. Feedback is short: one fix, one strength, level change. Delivery drills need not judge content. Practice sessions never appear as talks and never count as "previous take" of a talk. Commit `feat: practise a little every day`.

### Task 3: Habit

Weekly goal (default 3 practice days, adjustable 1-7), week streak of consecutive weeks meeting it, freezes that protect one missed week (earn one per four weeks met, hold at most two). A session counts with at least 30 seconds recorded. Weeks and days are the viewer's calendar. Shown on the dashboard and after a session. Commit `feat: keep a weekly practice goal`.

### Task 4: Onboarding

After sign-up: "Let's hear you", one easy prompt, 60-90s, skippable; then a short encouraging first profile with the one thing to work on, and two doors: today's session or talk setup. Existing accounts are not forced through it. Revise against `docs/research/2026-12-22-product-and-market.md` before building. Commit `feat: listen first when someone joins`.

---

## Order

Tasks 1 and 2 in sequence (one implementer), product research alongside. Then Task 3, then Task 4. One final review and one UI review, then a draft PR.
