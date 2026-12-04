# Spark: Product & System Design

**Date:** 2026-12-02
**Status:** Draft for approval
**Research:** [docs/research/2026-12-02-industry-research.md](../../research/2026-12-02-industry-research.md)

---

## 1. What Spark is and why

Spark is an AI speaking coach on the web. People come to it for one of two reasons:

1. **"I want to be a better speaker."** Short daily practice that builds general speaking skill over time.
2. **"I have a talk coming up."** They bring a specific presentation or speech, record takes, get detailed coaching, and iterate until talk day — including an optional live Q&A round with an AI judge.

Both doors lead into one shared picture of the person as a speaker. What Spark learns from someone's talks shapes their daily practice, and vice versa. The bridge runs mainly one way: people who come for a talk are naturally led into daily practice (between talks); people who come for practice are never pushed toward talks they don't have.

Spark is a ground-up successor to the *idea* behind the author's earlier SpeechScore project (record → analyze → iterate). **None of SpeechScore's implementation, architecture or data model carries over.**

### Why now / what success means

Right now Spark's main job is to be an **impressive portfolio and resume project**, with room to become a real product if it shows potential. "Impressive" has three bars, and every feature must clear all three:

| Bar | What it means | Who it's for |
|---|---|---|
| **Product** | A polished, smooth flow a real stranger can use without explanation. Real accounts, real data, works on a phone. | Product-minded reviewers |
| **AI depth** | Spark hears *how* you speak, not just what you said; judges content the way real judges do; runs a live voice Q&A judge; and is evaluated with a real test harness (with evidence of agreement with human rankings as a phase 2 stretch). | Engineers / AI reviewers |
| **Visual** | Distinctive, considered visual design. Not a template. | Design-minded reviewers |

A feature that works but is ugly or confusing is not done.

## 2. Goals, non-goals, anti-goals

**Goals**
- Two first-class entry doors (practice, talk prep) sharing one speaker profile.
- Feedback that *coaches*: every take ends with one or two prioritized fixes, each tied to a replayable moment and an explanation of audience impact.
- Separate scoring of **content, organization, delivery** (and **Q&A** where relevant), modeled on real competition ballots.
- Delivery measured from the audio signal itself (pitch, energy, pauses, pace), not only the transcript.
- A talk deadline that turns into a countdown practice plan.
- Small, forgiving daily practice (≈60-second sessions).
- Believable progress: before/after replays of the user's own takes; scoring checked by an evaluation harness (5.6), with agreement against public human rankings as an optional phase 2 stretch.
- Production-grade: real sign-up, real persistence, deployable, usable by strangers.

**Non-goals (for now)**
- Payments, subscriptions, teams/enterprise, admin dashboards.
- Human judge marketplace or peer review.
- Video / eye-contact / gesture analysis.
- Native mobile apps (the web app must work well in mobile browsers and be installable to the home screen).
- Languages other than English.

**Anti-goals (would make Spark a failure even if it works)**
- Competing on filler/pace counting. Those stats exist but are never the headline.
- A wall of scores and metrics per take.
- Public leaderboards, social sharing of recordings by default, or shaming notifications.
- Harsh streaks that reward mumbling through a session to keep a count.
- Training on or sharing users' recordings. Recordings are private.
- Claiming Spark equals a human coach.

## 3. Research grounding

Full report: `docs/research/2026-12-02-industry-research.md`. The decisions it drove:

| Finding | Decision in Spark |
|---|---|
| Filler/pace counting is commoditized (free in PowerPoint Speaker Coach; many clones). | Stats are secondary detail, never the pitch. |
| Top complaint: feedback is "a checklist, not coaching." | Every take → 1–2 prioritized fixes with clips and "why it matters." |
| Most apps ignore content/structure; real ballots (NSDA, NCFCA) score content, organization and delivery separately. | Separate dimension scoring; content judged against the user's script and goals. |
| No product links a specific upcoming talk to ongoing practice. | Shared speaker profile; talk weaknesses feed daily drills. |
| No product validates its scores against human judges. | Evaluation harness from day one; optional phase 2 check against public competition rankings + public accuracy page. |
| Immediate feedback helps low-level habits (fillers); delayed, summarized feedback is better for structure. | Live cues only in specific habit drills; structure feedback after the take. |
| Graded repeated exposure is the best-supported way to reduce speaking anxiety. | Small daily sessions; difficulty escalates over time. |
| Streaks can backfire; speaking is embarrassing. | Weekly goals with freezes; private progress; no leaderboards. |
| Privacy complaints (training on free-tier data). | No training on recordings; delete anytime. |
| Unverified whether AI models reliably judge tone from raw audio. | Measured signal features are the backbone; model commentary sits on top and is evaluated before being trusted. |

---

## 4. Product specification

### 4.1 Onboarding: Spark listens first

1. **Sign up** (email or Google). Users must be **18 or older** (date-of-birth check at sign-up; an existing account under 18 is refused and can be deleted by its owner). *(Author's decision, 2026-12-03: Spark will use Gemini, whose terms require adults. It replaces a 13+ floor.)*
2. **"Let's hear you."** A single, easy prompt (e.g. "Tell me about something you care about") — 60–90 seconds. Low pressure; a skip is allowed but discouraged.
3. **Baseline result.** A short, encouraging read of where they are: a first speaker profile (see 4.2) and the one thing to work on first.
4. **Choose a door** on the same screen:
   - "Start daily practice" → today's first session.
   - "I have a talk coming up" → talk setup (4.3).

Both are always reachable from the home screen afterwards.

### 4.2 Speaker profile

A per-user, slowly updating estimate of skill on each dimension (content, organization, delivery sub-skills), built from every take: onboarding, practice and talks.

- Shows a level per dimension (see 4.6 for the scale) and the trend over time.
- Names the **current focus**: the one or two weakest, most improvable areas. This drives daily drill selection.
- Delivery sub-skills tracked: pace, pace variation, pausing, fillers/disfluency, pitch variety, energy/volume, clarity of articulation (as far as measurable).

### 4.3 Talks (prep)

**Talk setup** (one screen, most fields optional):
- Title and short description ("what is this talk?")
- Talk type (preset, see 4.7) — sets rubric weights and whether Q&A applies
- Audience (free text: "investors", "my class", "competition judges")
- Script or outline (paste; optional)
- Delivery goals (free text and/or picked chips: "sound confident", "stay under 5:00", "slow down")
- Time limit (optional; min and/or max)
- Talk date (optional; enables the countdown plan)
- Has Q&A? (defaulted from type)

Then: **record a baseline take** (record in browser or upload a file).

**Takes.** Each recording of the talk is a take. Takes are listed in order with their key results. Any take can be replayed with its transcript.

**Take feedback report** (the heart of the product). In order of prominence:
1. **Your next fixes** — one or two prioritized changes. Each has: what to change, why it matters to *this* audience, and a clip of the exact moment(s) (tap to play).
2. **Dimension levels** — content, organization, delivery (and Q&A if run) on the shared scale, with change vs previous take.
3. **Script coverage** (if a script was given) — which key points were hit, dropped, or drifted; time spent per section vs the time limit.
4. **Delivery detail** — pace over time, pauses, pitch variety, energy, fillers, shown as a timeline aligned with the transcript. Each flag is a replayable moment.
5. **What went well** — specific, so the user knows what to keep.
6. **Ask the coach** — a chat grounded in this take (transcript, measurements, script, goals) for follow-up questions.

Results stream in as they're ready (transcript first, then measurements, then judgment and coaching); the user is never staring at a blank spinner.

**Compare takes.** Side by side with any earlier take: dimension changes, and **before/after replay of the same section** (e.g. "opening, take 1 vs take 6"), using script/section alignment.

**Countdown plan** (when a talk date is set). A day-by-day plan worked backwards from talk day, adapted as takes come in. Example shape: early days — full run-throughs and content fixes; middle — targeted section drills on weak parts; final days — full runs under time, Q&A round, light warm-up on the day. Missed days re-plan gracefully rather than scolding. Optional reminders (in-app; email if enabled).

**After talk day.** A short wrap-up ("how did it go?"), the talk's overall progression, and a bridge into daily practice: "Your talk showed you rush openings — here's a practice plan for that."

### 4.4 Live Q&A judge

Available after any take for talk types with Q&A (and as a daily practice format later).

- User picks a judge persona (e.g. skeptical investor, teacher, competition judge, hiring manager, friendly audience) and a difficulty.
- The judge has the script, goals and the latest take. It speaks questions aloud in real time; the user answers out loud. Natural turn-taking; the judge can follow up or press on a weak answer.
- A round is a fixed number of questions or a time box (e.g. 3–5 questions / ~5 minutes).
- Afterwards: Q&A score and feedback per answer (directness, support, composure, delivery), with replay of each exchange and the same "next fix" format.
- The judge must not be uselessly agreeable: personas are instructed to probe the weakest claims in the talk.

### 4.5 Daily practice

**Session shape:** ~60–120 seconds of speaking, < 5 minutes total including feedback. Feedback is short: one fix, one strength, and level change. Every session contributes to the speaker profile.

**Formats (v1):**
- **Impromptu (60s):** random topic, short prep countdown (e.g. 10–15s), speak.
- **Prepared topic:** topic shown with ~1 minute to prepare, then speak 60–90s (extemp-lite).
- **Targeted drill:** chosen from the user's current focus. Examples: "open strong in 15 seconds," "pause instead of filler," "slow down for key points," "one point, explained clearly (point–reason–example–point)," "read-aloud with vocal variety."

**Today's session** is picked automatically (current focus + variety + recent talk weaknesses), with an option to choose a different format.

**Lessons (phase 2):** very short (≈30-second read) technique cards attached to drills.

**Live habit cue (phase 2):** in filler/pace drills only, a subtle on-screen cue when a filler is detected or pace runs hot. Never during talk takes.

**Habit mechanics:**
- **Weekly goal** (default 3 practice days/week, user-adjustable) instead of a strict daily streak. Streak counts consecutive weeks meeting the goal.
- **Freezes** to protect a streak for a missed week.
- A session only counts if it meets a minimum effort (e.g. ≥ 30 seconds of actual speech).
- Private progress only. No leaderboards.
- Weekly review: before/after clips of the user's own progress.

### 4.6 Scoring and feedback model

- **Dimensions:** Content, Organization, Delivery, and Q&A (only when a Q&A round was run).
- **Scale:** 1–5 levels per dimension with plain labels (e.g. 1 Getting started · 2 Developing · 3 Solid · 4 Strong · 5 Polished), each with rubric descriptors. *(Builder's note: designer's call — chosen over a single 0–100 score to avoid the "wall of numbers" anti-goal and to map onto ballot-style rubrics. A single overall number is not shown.)*
- **Talk readiness:** for talks only, a simple readiness indicator for talk day derived from the dimension levels, time-limit fit and trend.
- **Fix selection:** the coaching step ranks all detected issues by (impact on this audience/talk type) × (how fixable before talk day / next session), then shows the top one or two. Others remain discoverable in detail views.
- **Every claim is anchored:** each fix or praise links to timestamped moments in the audio.
- **Tone:** direct, specific and encouraging — commend, recommend, commend (Toastmasters evaluation style).

### 4.7 Talk types (rubric presets)

Each preset sets dimension weights, rubric descriptors, typical pace norms and whether Q&A defaults on. v1 presets:

| Preset | Q&A default | Emphasis |
|---|---|---|
| Presentation (work/class) | On | Clear structure, audience takeaways |
| Pitch | On | Hook, problem/solution, ask, persuasion |
| Competition speech (oratory, informative, extemp-style) | Off (on for extemp-style) | Ballot-style content/organization/delivery; time limits |
| Interview answers | On (follow-ups) | Concise, structured (STAR), confident |
| Toast / ceremony | Off | Warmth, story, timing |
| Custom | User choice | User-written rubric notes |

Competition rubrics should be based on published ballots (NSDA/NCFCA samples are in the research; FBLA/DECA guidelines should be checked from official sources before shipping those presets).

### 4.8 Privacy and trust

- Recordings and transcripts are private to the user. Never used to train models; providers are configured for zero/minimal retention where available.
- Users can delete any take, any talk, or their whole account and data; deletion removes audio from storage.
- Clear, short privacy explanation shown at first recording.
- Microphone permission handled gracefully with recovery instructions.
- Calibration data (4.9 / 5.6) comes only from speeches with explicit consent or from openly licensed sources — never silently from users.

### 4.9 Public "How accurate is Spark?" page (phase 2, optional stretch)

Only built if the phase 2 ranking check (5.6) produces results worth showing. A public page explaining how Spark's judgments compare with human judges' rankings in real competition rounds: method, sample size, agreement, and known limitations. Honest about where Spark is weak.

---

### 4.10 Added features (author-approved 2026-12-02)

- **Try without an account:** a visitor sees a finished sample talk with its full feedback report, then can record one 60-second take with no sign-up. Tight per-visitor limits and the global spend cap apply; the demo recording is deleted shortly after and the 18+ notice is shown.
- **Nail your opening:** a drill that loops the first ~30 seconds of a talk and compares attempts side by side.
- **Progress reel:** the first and latest take of the same moment played back to back. Private; shared only if the user explicitly chooses.
- **Question predictor:** likely audience questions generated from the talk's script, goals and audience, with an option to practise answering one. A lighter step toward the live Q&A judge.

---

## 5. AI and scoring system

### 5.1 Pipeline per take

Each take runs as a durable, resumable workflow. Steps retry independently; partial results are saved and streamed to the client as each step completes.

1. **Store** the uploaded audio (normalized to a standard format).
2. **Transcribe** with word-level timestamps and disfluency/filler detection preserved (fillers must not be cleaned out of the transcript).
3. **Measure** acoustic features from the audio signal (5.2).
4. **Align** transcript to script sections and key points (if a script exists).
5. **Judge** content and organization against rubric, script, goals and audience; judge delivery from measured features (plus audio-model commentary where it is shown to help, see 5.3).
6. **Coach**: rank issues, pick 1–2 fixes, write explanations, select clip moments, list strengths.
7. **Update** the speaker profile and (if applicable) the countdown plan.

Practice sessions use the same pipeline with lighter judging and shorter output.

### 5.2 Measured delivery features

Computed deterministically from the audio and word timings:

- Speaking rate (words/min) overall and over time; articulation rate (excluding pauses)
- Pause count, length distribution, and placement (between sentences vs mid-phrase)
- Fillers and disfluencies (um, uh, repeated starts), with context-aware treatment of words like "like"/"so" (don't count legitimate uses)
- Pitch (F0) range and variation over time (monotone detection)
- Loudness/energy level and variation; trailing-off at sentence ends
- Time per script section vs time limit

These are the trustworthy backbone of delivery scoring and are shown as timelines in the report.

### 5.3 Judging and coaching models

- Models sit behind a single gateway so providers can be swapped per task (transcription, text judging, audio-native commentary, realtime voice, coach chat).
- **Model choice per task is decided by the evaluation harness (5.6) plus the author's review of outputs, not by preference.** Default to the lowest-cost model family that passes (budget in 7.3 — e.g. Gemini Flash-class models, which also accept audio natively). Whether an audio-native model's judgment of tone/energy adds value over measured features is an open question to test; if its judgments are inconsistent or contradict the measured features, it isn't used for scoring.
- Judging outputs are structured (schema-validated): per-dimension level, rubric evidence, and timestamped moments.
- Prompts/rubrics are versioned so scores can be traced to the rubric and model version that produced them.

### 5.4 Live Q&A judge

- Real-time speech-to-speech voice session directly between the browser and the voice model, using short-lived credentials minted by the server. The user's API keys never reach the browser.
- Session context: persona, difficulty, talk type, script, goals, and a summary of the latest take.
- Both sides of the conversation are recorded/transcribed; after the round, each answer is run through the measure + judge + coach steps.
- Guardrails: time box, max questions, persona stays in role, ends cleanly on disconnect.

### 5.5 Coach chat

Text chat grounded in a specific take (transcript, measurements, judgments, script, goals) and the speaker profile. Streams responses. Stays on the topic of the user's speaking.

### 5.6 Evaluation harness

**Phase 1 — no human scores needed.** A versioned set of ~20–40 openly licensed or author-recorded speeches, and an offline harness that runs the pipeline over it per model/prompt/rubric version and reports:
- **Consistency:** the same take scored repeatedly gets the same levels (within one level).
- **Contrast pairs:** a clearly stronger and a clearly weaker version of the same speech (e.g. author-recorded good vs deliberately rushed/filler-heavy/disorganized takes) — Spark must rank them correctly on the right dimension.
- **Measured-feature checks:** unit-level tests that pace, pauses, fillers and pitch measures match hand-annotated values on short clips.
- **Cost and latency** per take.
Used to choose models and to catch regressions when prompts change.

**Phase 2 — optional stretch: agreement with human rankings.** Competition results publish judges' *rankings* of speakers in a round (not rubric scores). Using publicly available recordings of competition rounds with published results, check whether Spark ranks the speakers in the same order as the judges did (rank agreement). This needs no new human scoring, and if results are good they feed the public accuracy page (4.9). The author will source the rounds; recordings are used for evaluation only and not redistributed.

---

## 6. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| **A** | One web app (Next.js / TypeScript) on Vercel, durable workflow pipeline, a small Python service for acoustic measurement (Praat via Parselmouth), models behind a gateway, realtime voice straight from browser. | One repo/deploy, one design system, recruiter clicks a link; newer pieces (durable workflows, realtime voice) to learn. | **Chosen.** Clears all three bars; matches where the industry is heading (full-stack TS for AI products, durable pipelines, realtime voice, a small Python service only where Python's tools are the standard). |
| B | Web frontend + separate Python backend (e.g. FastAPI on another host). | Python is great for audio/eval, but two codebases, two deploys, duplicated data shapes — the SpeechScore pain. | Rejected; A keeps Python only for the one piece that needs it. |
| C | Native mobile app (Expo) + backend. | Phones suit daily habits, but polish/visual work doubles, store review slows iteration, and reviewers can't just open a link. | Deferred until after launch if daily practice takes off. |

## 7. System architecture (Approach A)

### 7.1 Components

- **Web app:** Next.js (App Router), TypeScript, responsive and installable (PWA). Server-rendered pages, server actions/route handlers for mutations.
- **Auth:** email + Google sign-in.
- **Database:** Postgres (e.g. Neon via the Vercel Marketplace).
- **Audio storage:** object storage (e.g. Vercel Blob), private; browser uploads directly via signed upload.
- **Pipeline:** durable workflow engine (Vercel Workflow) orchestrating 5.1.
- **Acoustic service:** Python function/service in the same Vercel project (Vercel Services) computing 5.2 features from an audio URL.
- **Models:** accessed through an AI gateway (Vercel AI Gateway) via the AI SDK; realtime voice via a provider's realtime API with ephemeral tokens.
- **Live updates:** client subscribes to take progress (streamed status) so results appear step by step.
- **Eval harness:** script(s) in the repo runnable locally/CI against the calibration set.

### 7.2 Core data model (entities)

- **User** — account, settings (weekly goal, reminders), consent flags.
- **SpeakerProfile** — per-dimension level estimates, trend history, current focus.
- **Talk** — title, description, type, audience, script, goals, time limit, date, has_qa, status.
- **Take** — belongs to a Talk *or* a PracticeSession *or* onboarding; audio ref, duration, pipeline status per step.
- **Analysis** — per Take: transcript (word timings), measured features, alignment, dimension levels with evidence, fixes, strengths, moments; model/rubric versions.
- **PracticeSession** — format, prompt/drill, date, counted-toward-goal flag.
- **Prompt / Drill** — content libraries (topics, drills, later lessons).
- **Plan / PlanItem** — countdown plan for a Talk; day, activity, status.
- **QARound / QAExchange** — persona, difficulty, exchanges with audio refs and per-answer judgment.
- **CoachThread / CoachMessage** — chat grounded in a Take.
- **WeeklyProgress** — goal, days completed, streak, freezes.
- **CalibrationItem** — speech, human scores, rubric version (separate from user data).

### 7.3 Non-functional requirements

- **Latency:** first results (transcript) within ~10s of upload for a short take; full report for a 5-minute take within ~60s; practice-session feedback within ~15s.
- **Recording:** works in current Chrome, Safari (incl. iOS), Firefox, Edge; handles format differences; record or upload (common audio formats); takes up to 20 minutes; practice sessions up to 3 minutes.
- **Reliability:** a failed step never loses the recording; the user can retry; partial results remain visible.
- **Budget:** run on free tiers (Vercel Hobby, free Postgres and storage tiers) and keep model spend around **$5/month** at portfolio traffic; no paid subscriptions unless a limit forces it. Default to low-cost model providers (e.g. Gemini family; free starting credits from transcription providers) subject to the eval harness.
- **Cost control:** open sign-up with tight per-user daily limits on analyses and Q&A minutes, **plus a global monthly spend cap** that pauses new analyses (with a friendly message) when reached. *(Designer's call: keeps sign-up open for real users without risking the budget.)*
- **Accessibility:** keyboard navigable, screen-reader labels, captions/transcripts everywhere audio is played, sufficient contrast in light and dark themes.
- **Observability:** pipeline step timing/errors, model cost per take.
- **Security:** private audio, server-only API keys, per-user authorization on every record.

## 8. Visual and interaction design requirements

- A distinctive visual identity for Spark (name, mark, type, colour, motion) — explicitly not a stock dashboard template. **One of the first plan steps:** present 2–3 mockup directions for the author to choose from; backend work proceeds in parallel, and UI build-out waits only on that choice.
- The **recording screen** is the signature moment: calm, focused, live waveform/level, clear timer and time-limit cues.
- The **feedback report** reads like a coach's note first and a data sheet second.
- Timelines (pace, pitch, pauses) aligned to the transcript and playable.
- Light and dark themes. Phone and desktop get distinct layouts: see [2026-12-03-spark-desktop-design.md](2026-12-03-spark-desktop-design.md).
- Purposeful motion (results arriving step by step, level changes), never gratuitous.

## 9. Phasing

No fixed deadline: Phase 1 is one continuous plan. Build order within it: foundations and visual direction → talk prep end to end (most demo-able slice) → daily practice → polish.

**Phase 1 — Core (MVP)**
- Accounts, onboarding baseline, speaker profile
- Talks: setup, takes (record/upload), full pipeline, feedback report with clips, compare takes, countdown plan, ask-the-coach
- Daily practice: impromptu, prepared topic, targeted drills; weekly goal + streak + freezes
- Talk-type presets, privacy controls and deletion
- Evaluation harness (consistency, contrast pairs, measured-feature checks) used to choose models
- Visual identity and design system

**Phase 2 — Depth**
- Live Q&A judge
- Optional: rank-agreement check against public competition rounds and the public "How accurate is Spark?" page
- Live habit cue in drills; lessons
- Email reminders; weekly before/after review

**Later (only if Spark grows)**
- Video (eye contact, gestures), human judges / peer review, payments, teams, native mobile, more languages.

## 10. Left to the builder

- Exact libraries and versions within Approach A, folder structure, ORM, testing setup.
- Transcription, judging, audio and realtime model choices — via the eval harness.
- Exact acoustic feature algorithms and thresholds (pace norms per talk type, pause thresholds).
- Prompt wording, rubric descriptor wording (grounded in published ballots).
- Countdown plan generation logic details.
- Prompt and drill library content (initial set: enough for several weeks without repeats).

## 11. Risks

- **AI tone judgment may be unreliable** → measured features are the backbone; audio-model commentary only where the harness shows it helps.
- **No human ground truth in phase 1** → harness relies on consistency, contrast pairs and measured-feature checks; phase 2 adds rank agreement with public competition results.
- **Vercel Hobby limits** (function duration for long takes, Workflow and Python Services availability/quotas on Hobby) → verify early in the plan; if a piece doesn't fit, cap take length or move that piece to another free host before building on it.
- **Realtime voice cost/latency** → time boxes, daily limits, phase 2.
- **Mobile Safari recording quirks** → test early on real devices.
- **Model costs on a free portfolio app** → per-user limits, cost tracking per take.

## 12. Decisions log

Decided by the author:
- Two entry doors with a one-way bridge (talk prep → daily practice); shared speaker profile.
- Feedback as coaching; ballot-style dimensions; measured audio delivery; deadline-driven countdown plan; forgiving habits; live judge = Q&A round; privacy-first.
- Approach A (web app on Vercel + small Python acoustic service).
- No fixed deadline; Vercel free tier; model spend ≈ $5/month; low-cost model providers preferred.
- Human-judged validation is an optional phase 2 stretch using public competition rankings.

- Google sign-in comes later; email sign-in ships first.
- Added: demo without an account, nail your opening, progress reel, question predictor (4.10).
- 2026-12-03: minimum age 18, not 13, because Spark will use Gemini, whose terms require it. High-school speakers are therefore excluded (4.1).

Designer's calls (author to check):
- 1–5 dimension levels with labels, no single overall score (4.6).
- Weekly goal + week-streak + freezes instead of a strict daily streak (4.5).
- Visual direction chosen early from mockups, UI waits only on that (8).
- Open sign-up with per-user limits and a global monthly spend cap (7.3).
- Phase 1 eval harness without human scores (5.6).
