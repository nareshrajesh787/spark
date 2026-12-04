# Spark Build Roadmap

**Spec:** [docs/superpowers/specs/2026-12-02-spark-design.md](../specs/2026-12-02-spark-design.md)

Phase 1 of the spec is several independent subsystems, so it is built as a sequence of plans. Each plan ends with working, deployed, testable software. Each later plan is written when its turn comes, against the code that exists by then.

| # | Plan | Ends with | Spec sections |
|---|---|---|---|
| 1 | **Foundations** — [2026-12-02-spark-01-foundations.md](2026-12-02-spark-01-foundations.md) | Deployed app on Vercel free tier (platform limits verified), accounts with an age rule (13+ then, 18+ since 2026-12-03), chosen visual direction + base design system, create a talk, record or upload takes into private storage, play back, delete talk/take/account. | 4.1 (sign-up), 4.3 (setup, takes), 4.8, 7.1–7.3, 8 |
| 1b | **Desktop and upload limits** — [2026-12-03-spark-desktop.md](2026-12-03-spark-desktop.md) | A desktop website at 1024px and wider (sidebar, dashboard, talk workspace with script editing, comparing takes, drag and drop and a keyboard shortcut), the phone layout unchanged, limits on stored audio and daily uploads, migrations applied by production builds. | [desktop design](../specs/2026-12-03-spark-desktop-design.md) |
| 2 | **Analysis pipeline + eval harness** — [2026-12-03-spark-02-analysis.md](2026-12-03-spark-02-analysis.md). Built, with basic feedback screens; **off until configured** ([how](../../turning-on-analysis.md)). Not yet run against the real providers, nor the harness on real recordings. | Each take runs through the durable pipeline: transcription with word timings, Python acoustic measurement, script alignment, judging, coaching; results stored and streamed as status; eval harness (consistency, contrast pairs, measured-feature checks) chooses models; spend cap + per-user limits. | 4.6, 4.7, 5.1–5.3, 5.6, 7.3 |
| 3 | **Feedback experience** (a first take report came with Plan 2) | Take feedback report (fixes with clips, dimension levels, script coverage, delivery timelines, strengths), compare takes with section replay, ask-the-coach chat, countdown plan, after-talk wrap-up, progress reel, question predictor. | 4.3, 4.6, 4.10, 5.5 |
| 4 | **Onboarding, profile, daily practice** | "Spark listens first" onboarding, speaker profile, today's session (impromptu, prepared topic, targeted drills), weekly goal + week streak + freezes, prompt/drill libraries, talk → practice bridge, nail-your-opening drill. | 4.1, 4.2, 4.5, 4.10 |
| 5 | **Phase 1 polish** | Accessibility pass, mobile Safari device testing, empty/error states, performance against latency targets, landing page, try-without-an-account demo. | 4.10, 7.3, 8 |
| 6+ | **Phase 2** (separate plans) | Live Q&A judge; optional rank-agreement check + public accuracy page; live habit cue; lessons; email reminders; weekly review. | 4.4, 4.9, 5.4 |
