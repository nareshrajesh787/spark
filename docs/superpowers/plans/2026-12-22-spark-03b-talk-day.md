# Spark Plan 3b: Talk Day

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development.

**Goal:** Finish Plan 3: edit a talk's details after creating it, a countdown plan to talk day, an after-talk wrap-up, and a progress reel.

**Spec:** [main spec](../specs/2026-12-02-spark-design.md) sections 4.3, 4.6, 4.10. Prior: [Plan 3](2026-12-22-spark-03-feedback-experience.md).

## Global Constraints

- No new model calls: everything here is computed from stored data, and works with analysis off (parts that need analyses are absent then).
- Every query filters by `userId`; server actions check session and ownership; no talk text is logged.
- Migrations only add (they run against production at build while old code is live).
- Talk and account deletion removes everything new.
- Never a single overall score. Missed days re-plan without scolding.
- Phone and desktop, light and dark, keyboard and screen reader, reduced motion; follow `docs/design/visual-direction.md`; targets at least 44px.
- Tests never call a provider. Never read `web/.env.local`. No attribution lines. Never push to `main`.
- Date logic uses the viewer's calendar (`talks/countdown.ts`, `use-today.ts`).

---

## Track A

### Task 1: Edit talk details

On the talk screen, "Edit details" changes title, description, type, audience, goals, time limits, talk date and Q&A (the script keeps its own panel). Reuse `TalkForm` and `talkInputSchema`; a server action updates the owner's talk only. Existing analyses keep their snapshot. The questions section's "add an audience" message links to it. Commit `feat: edit a talk's details`.

### Task 2: After-talk wrap-up

When the talk date has passed (viewer's calendar), the talk screen shows "How did it go?": a choice (Better than rehearsal / About the same / Rougher than rehearsal) and an optional note (500 characters), editable afterwards; stored on the talk (new nullable columns, additive migration). Below it, the progression: each dimension's level on the first and latest analysed full take ("Delivery: Developing → Strong"), take count, and latest length against the limit; then a "what to practise next" line from the latest fix titles. Practice takes are excluded. Commit `feat: wrap up after talk day`.

## Track B

### Task 3: Countdown plan

A pure function `planDays({ today, talkDate, takes, latestFixTitles, hasQa }) -> { date; kind; title; detail; done }[]` plus a card on the talk screen, shown when a future (or today's) talk date is set. Worked backwards from talk day: early days full run-throughs and content fixes; middle targeted section work on the latest fixes; final days full runs against the time limit, Q&A rehearsal when `hasQa`, and a light warm-up on the day. One or zero tasks a day; very short runways (0-3 days) still make sense; long runways collapse to the next 7 days plus talk day. A day is done when a full take was recorded that day. Missed days are not shown as failures. Commit `feat: plan the days up to a talk`.

### Task 4: Progress reel

With two or more analysed full takes and a script: "Hear your progress" plays the same script section from the first and latest take back to back (first, then latest), with labels and both levels; pick another section; stop at any time. Without a script, play the first 30 seconds of each. Private: no sharing or download. Reuse the section player and alignment from the comparison (`analysis/CompareFeedback.tsx`); works on phone and desktop. Commit `feat: play progress from first take to latest`.

---

## Order

Track A and Track B run in parallel in separate worktrees (at most two agents, `--maxWorkers=2`), then merge, one final review (most capable model), one UI review, draft PR.
