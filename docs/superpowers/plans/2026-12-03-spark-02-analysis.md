# Spark Plan 2: Analysis Pipeline and Evaluation Harness

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Every saved take is transcribed, measured, judged and coached, the speaker sees the result, and a harness shows whether the feedback can be trusted.

**Architecture:** A durable Vercel Workflow per take. Measurements are pure TypeScript over word timings, plus a private Python service for duration, pitch and loudness. Providers sit behind two small interfaces with fakes, so everything is built and tested without keys.

**Tech Stack:** Next.js 16, Workflow 5, Drizzle, AssemblyAI (transcription), Gemini (judging and coaching), FastAPI + Parselmouth + PyAV, Zod.

**Spec:** [main spec](../specs/2026-12-02-spark-design.md) sections 4.6, 4.7, 5.1-5.3, 5.6, 7. Provider facts: [research](../../research/2026-12-03-analysis-providers.md).

## Global Constraints

- **Nothing is sent to a provider unless `ANALYSIS_ENABLED=true`** (default off). It is turned on only once AssemblyAI training is opted out and the Gemini project is billed.
- Before any paid call: the server has measured the audio's duration, and the take is within limits.
- Limits: **10** analyses per account per 24 hours; **US$5** estimated provider spend per calendar month across the site (`ANALYSIS_MONTHLY_CAP_USD`). At a limit the take stays saved and the speaker is told when to retry.
- Dimensions: Content, Organization, Delivery, levels **1-5** (1 Getting started, 2 Developing, 3 Solid, 4 Strong, 5 Polished). No overall number. One or two top fixes, commend-recommend-commend, every claim anchored to timestamps.
- Delivery is judged from measured features.
- Transcription keeps fillers (`disfluencies: true`, set explicitly); no speaker diarization; the provider transcript is deleted after results are saved.
- Model ids are configuration; prompts and rubrics carry a version stored with each result.
- Every query filters by `userId`; storage paths and provider keys never reach the browser; transcripts and scripts are never logged; workflow payloads carry ids only.
- Account, talk and take deletion removes all analysis data.
- Python under `acoustic/` is licensed GPL-3.0-or-later (Parselmouth, PyAV's FFmpeg). `web/` has no dependency on that code, only HTTP.
- Tests never call a real provider. Never read `web/.env.local`. Commits carry no attribution lines.

## Review Focus

1. Silence, music or a two-second take: a clear "not enough speech" result, no paid judging.
2. A step failing after transcription: retry without paying for transcription again.
3. A take, talk or account deleted mid-analysis: the run stops, nothing is resurrected.
4. A script or filename that tries to instruct the model: treated as data, output still schema-valid.
5. Two takes saved at once near the spend cap: the cap holds.

---

## Shared types (`web/src/analysis/types.ts`, created by Task 1, exact)

```ts
export type Word = { text: string; startMs: number; endMs: number; confidence: number };
export type Transcript = { words: Word[]; language: string; providerJobId: string };
export type Span = { startMs: number; endMs: number };
export type Pause = Span & { placement: "between-sentences" | "mid-phrase" };
export type Filler = Span & { text: string };
export type Measures = {
  durationMs: number; wordCount: number;
  speakingWpm: number; articulationWpm: number;
  paceWindows: (Span & { wpm: number })[];
  pauses: Pause[]; fillers: Filler[]; fillersPerMinute: number;
  timeLimit: "under" | "within" | "over" | null; overByMs: number;
};
export type ScriptSection = { index: number; text: string; covered: number; span: Span | null };
export type Alignment = { sections: ScriptSection[]; coverage: number };
export type Acoustics = {
  durationMs: number;
  pitch: { medianHz: number; rangeSemitones: number; windows: (Span & { medianHz: number | null })[] };
  loudness: { meanDb: number; rangeDb: number; windows: (Span & { db: number })[]; trailingOff: Span[] };
};
```

### Task 1: Word-timing measurements and script alignment

**Files:** Create `web/src/analysis/{types,measures,fillers,alignment}.ts` and tests.

**Interfaces:** `measure(words: Word[], opts: { durationMs: number; limitMinSec: number | null; limitMaxSec: number | null }): Measures`; `alignScript(script: string, words: Word[]): Alignment | null` (null for an empty script).

**Rules:** speaking rate = words over total minutes, excluding fillers; articulation rate excludes pauses; a pause is a gap of at least 400 ms, "between-sentences" if the previous word ends with `. ! ?`; pace windows 15 s (last window merged if under 5 s); fillers: um, uh, erm, hmm always; "like", "you know", "so", "basically", "actually" only when set off as discourse markers (comma or pause of 250 ms on a side, never when "like" follows a pronoun or verb of preference as in "I like", "looks like"); immediate repeats of a word or two-word start count. Sections are paragraphs, split further beyond 60 words; alignment is in-order fuzzy word matching tolerant of paraphrase, insertions and skipped sections; `covered` 0-1.

- [ ] Failing tests with hand-annotated word lists (empty input, one word, long silence, legitimate "like" and "so", reordered and skipped sections, 50,000-character script finishing under 2 s). Implement. Commit `feat: measure delivery from word timings and align the script`.

### Task 2: Private acoustic service

**Files:** `acoustic/{main.py,analyze.py,auth.py,LICENSE,README.md}`, `acoustic/tests/`, `acoustic/pyproject.toml`, root `vercel.json`.

**Interfaces:** `POST /acoustic/analyze`, header `Authorization: Bearer <ACOUSTIC_SECRET>`, body `{ "url": string }` (a short-lived download URL), response `Acoustics` in camelCase. `422 {"error":"undecodable"|"too-long"}`; over 20 min (+5 s) is `too-long`. `401` otherwise unauthorised; an unset secret refuses everything.

**Rules:** decode webm/opus, mp4/aac, mp3, wav, ogg with PyAV, streaming, mono 16 kHz, stop decoding past the limit; reject non-HTTPS URLs and hosts that are not Vercel Blob (`*.blob.vercel-storage.com`), no redirects; pitch 60-500 Hz, 15 s windows; trailing off = last 600 ms of a phrase at least 6 dB under the phrase mean. Remove the public rewrite in `vercel.json` if the service binding reaches the service without it (verify in Vercel's docs; otherwise keep it, behind the secret). Remove the `/health/parselmouth` route. Add GPL-3.0 licence text for `acoustic/`. Function size must stay under 500 MB (report it).

- [ ] Failing pytest with generated tones and silence in each container, auth and URL refusals. Implement. Commit `feat: measure pitch and loudness in a private service`.

### Task 3: Rubrics, providers and coaching

**Files:** Create `web/src/analysis/{rubrics,judge,coach}.ts`, `web/src/analysis/providers/{transcriber,assemblyai,model,gemini,fake,pricing}.ts`, tests.

**Interfaces:**
- `Transcriber = { submit(audioUrl: string): Promise<string>; poll(jobId: string): Promise<Transcript | "pending">; remove(jobId: string): Promise<void> }`
- `LanguageModel = { generate<T>(req: { system: string; user: string; schema: z.ZodType<T> }): Promise<{ value: T; inputTokens: number; outputTokens: number; model: string }> }`
- `judgeTake(model, input: JudgeInput): Promise<Judgment>`; `coachTake(model, input: CoachInput): Promise<Coaching>`
- `Judgment = { rubricVersion; dimensions: { name; level: 1|2|3|4|5; evidence: string; moments: Span[] }[] }`
- `Coaching = { fixes: { title; why; how; moment: Span }[] (1-2); strengths: { text; moment: Span }[] (1-3); otherIssues: string[] }`

**Rules:** presets for every talk type in spec 4.7. Delivery level is computed in code from `Measures` and `Acoustics` against preset norms; the model judges Content and Organization and writes coaching. User text goes in clearly delimited data blocks. Output is schema-validated, one repair retry, moments clamped to the take and dropped if outside it. Fewer than 20 words: `not-enough-speech`, no model call. AssemblyAI and Gemini adapters use `fetch` (no SDK), current API shapes checked against official docs, tested against recorded-shape fixtures; Gemini model id from `GEMINI_MODEL`, default the current low-cost Flash model. `pricing.ts` estimates cost per call.

- [ ] Failing tests, implement, commit `feat: judge and coach a take behind swappable providers`.

### Task 4: Storage, limits and the pipeline

**Files:** schema + migration `0005`, `web/src/analysis/{repo,limits,pipeline,start}.ts`, `web/src/workflows/analyze-take.ts`, `web/src/takes/repo.ts`, account/talk deletion, tests.

**Rules:** table `analyses` (take id unique, cascading; user id; status `queued|transcribing|measuring|judging|done|failed|limited|no-speech`; JSON results; script snapshot taken at start; rubric and model versions; cost; error code). Spend and daily counts are reserved under an advisory lock before the first paid call, in a ledger that outlives deletion. Steps: probe and acoustics (duration check) → submit (job id saved in its own step) → poll → measure and align → judge → coach → remove provider transcript. Each step is idempotent and re-checks that the take still exists and belongs to the user. Saving a take starts a run when enabled; a failed run can be retried by its owner. The provider and acoustic service get a signed URL valid 15 minutes.

- [ ] Failing tests for limits (including concurrency), idempotent retries, deletion mid-run, disabled flag. Implement, commit `feat: run each take through a durable analysis pipeline`.

### Task 5: Showing the result

**Files:** `web/src/app/talks/[id]/analysis/*`, an owner-checked status route, privacy copy.

**Rules:** on each take: progress by step, then the top fixes with "play this moment", strengths, the three levels, pace, fillers, pauses, time against limit, script coverage. Both layouts, both themes, keyboard and screen reader. Before analysis is first used, say plainly that audio goes to AssemblyAI and text to Google, and that neither trains on it. The full report is Plan 3.

- [ ] Failing tests, implement, commit `feat: show feedback on a take`.

### Task 6: Evaluation harness, end to end and records

**Files:** `web/eval/{run,consistency,contrast,report}.ts`, `web/eval/README.md`, e2e with fake providers, docs.

**Rules:** `pnpm eval` runs the pipeline over local audio listed in a manifest (audio is git-ignored): same take 5 times within one level; contrast pairs ranked correctly on the named dimension; measured features against hand annotations; cost and latency. It refuses to run without keys and states the estimated cost first.

- [ ] Failing tests, implement, commit `test: evaluate and exercise the analysis pipeline`.

## Order

Tasks 1, 2 and 3 are independent and run in parallel (Task 3 takes the types exactly as written above). Then 4, 5, 6.
