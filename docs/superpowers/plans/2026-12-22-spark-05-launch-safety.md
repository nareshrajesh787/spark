# Spark Plan 5: Launch Safety

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development.

**Goal:** Safe to invite strangers: nobody can drain the month, people know and agree to what happens to their voice, accounts can be recovered, and we learn whether the feedback helps.

**Basis:** [product research](../../research/2026-12-22-product-and-market.md) sections 6-8. Direction approved by the author 2026-12-22. Daily practice (Plan 4) is on hold.

## Global Constraints

- Every query filters by `userId`; no talk text, transcripts, emails or tokens are logged; account deletion removes everything new.
- Migrations only add (they run against production while old code is live).
- No third-party analytics or trackers. Never infer emotion or identity from voice.
- Nobody's personal email is written into the repo or the pages.
- Phone and desktop, light and dark, keyboard and screen reader, 44px targets; follow `docs/design/visual-direction.md`.
- Tests never call a provider or send mail. Never read `web/.env.local`. No attribution lines. Never push to `main`.

---

### Task 1: Monthly allowance per account

Each account may have **30** minutes of audio analysed per calendar month (UTC), alongside the daily limit of 10 and the site cap; a named constant. Reserved with the existing advisory lock from the server-measured duration. Deleting takes does not give minutes back. At the limit the take is saved and the speaker is told the date it resets; show minutes left near the recorder. Commit `feat: give each account a monthly allowance`.

### Task 2: Consent, privacy and terms

Public `/privacy` and `/terms` pages in plain English, matching what the code actually does (read it): what is collected, processors (Vercel, Neon, AssemblyAI, Google), retention (until the user deletes; provider transcript deleted after results), deletion, no training on recordings, 18+, the coach is AI and not a substitute for a human, cookies. Contact address from `CONTACT_EMAIL`; if unset the pages say contact details are coming. Mark both as drafts not reviewed by a lawyer in the repo (not on the page). Before the first recording or upload, an explicit unticked consent, recorded with version and time (additive column or table), enforced on the server for uploads; existing accounts are asked once. Link the pages from landing, sign-up and settings. Commit `feat: ask consent and publish privacy and terms`.

### Task 3: Email verification and password reset

Built with the auth library's own flows and a small mail sender over `fetch` (Resend API). Off unless both `RESEND_API_KEY` and `MAIL_FROM` are set: then behaviour is exactly as today. When on: new email-and-password accounts must verify before analysis (not before recording); "forgot password" works; rate-limited; no account enumeration; Google accounts count as verified; existing accounts are asked, not locked out. Commit `feat: verify email and reset passwords when mail is set up`.

### Task 4: Was this right?

Under each fix: "Helpful" / "Not right", changeable, stored per fix with the rubric version. A script (`pnpm funnel`) prints counts from the database: accounts, first talk, first take, first report, second take, fix ratings. Commit `feat: ask whether each fix was right`.

---

## Order

Tasks in order, one implementer, while Plan 4's speaker profile finishes in another worktree. One final review (most capable model, security included), one UI review, draft PR.
