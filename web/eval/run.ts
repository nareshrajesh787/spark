// `pnpm eval`: runs Spark's analysis over local recordings and reports whether
// the feedback can be trusted. See `README.md`.
//
// Costs money. It refuses to run without keys and with analysis switched off,
// states the most it expects to spend, and sends nothing to a provider without
// `--yes`.
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { alignScript } from "@/analysis/alignment";
import { coachTake, promptBeforeTranscript } from "@/analysis/coach";
import { analysisEnabled } from "@/analysis/enabled";
import { judgeTake, MIN_WORDS, type JudgeInput } from "@/analysis/judge";
import type { Judgment } from "@/analysis/judgments";
import { measure } from "@/analysis/measures";
import { acousticFromEnv } from "@/analysis/providers/acoustic";
import {
  assemblyAiFromEnv,
  DEFAULT_ASSEMBLYAI_MODEL,
} from "@/analysis/providers/assemblyai";
import {
  DEFAULT_GEMINI_MODEL,
  geminiFromEnv,
} from "@/analysis/providers/gemini";
import { meter, type LanguageModel } from "@/analysis/providers/model";
import {
  estimateTakeCostUsd,
  modelCostUsd,
  transcriptionCostUsd,
} from "@/analysis/providers/pricing";
import type {
  Transcribed,
  Transcriber,
} from "@/analysis/providers/transcriber";
import { RUBRIC_VERSION } from "@/analysis/rubrics";
import type { Acoustics } from "@/analysis/types";
import { DURATION_TOLERANCE_MS, MAX_TAKE_MS } from "@/takes/limits";
import { consistency } from "./consistency";
import { contrast } from "./contrast";
import { compareFeatures } from "./features";
import { parseManifest, type EvalTake, type Manifest } from "./manifest";
import {
  passed,
  toMarkdown,
  usd,
  type Report,
  type TakeResult,
} from "./report";
import { uploadToAssemblyAi } from "./upload";

export type EvalDeps = {
  /** Measures a file of the audio folder, by its name there. */
  acoustic(file: string): Promise<Acoustics>;
  /** Puts a local file where the transcriber can read it. */
  upload(path: string): Promise<string>;
  transcriber: Transcriber;
  model: LanguageModel;
  now(): number;
  sleep(ms: number): Promise<void>;
};

type Env = Record<string, string | undefined>;

export type Io = { print(line: string): void; make(env: Env): EvalDeps };

const REQUIRED = [
  "ASSEMBLYAI_API_KEY",
  "GEMINI_API_KEY",
  "ACOUSTIC_URL",
  "ACOUSTIC_SECRET",
];

/** The host a local recording is named under: `acoustic/local.py` serves it. */
const LOCAL_AUDIO = "https://eval.blob.vercel-storage.com/";

const POLL_MS = 3_000;
const TRANSCRIPT_TIMEOUT_MS = 20 * 60_000;
/** As the pipeline: what a decoder may add, and what counts as silence. */
const DECODE_TOLERANCE_MS = 5 * DURATION_TOLERANCE_MS;
const SHORTEST_SPEECH_MS = 4_000;
const SILENCE_DB = -60;

const EVAL = fileURLToPath(new URL(".", import.meta.url));

function options(args: string[]) {
  const { values } = parseArgs({
    args: args.filter((arg) => arg !== "--"),
    options: {
      manifest: { type: "string", default: join(EVAL, "manifest.json") },
      audio: { type: "string", default: join(EVAL, "audio") },
      out: { type: "string", default: join(EVAL, "results") },
      repeats: { type: "string", default: "5" },
      yes: { type: "boolean", default: false },
    },
  });
  const repeats = Number(values.repeats);
  if (!Number.isInteger(repeats) || repeats < 2 || repeats > 20) {
    throw new Error("--repeats must be a whole number from 2 to 20");
  }
  return { ...values, repeats };
}

async function load(path: string, audio: string): Promise<Manifest> {
  const manifest = parseManifest(JSON.parse(await readFile(path, "utf8")));
  for (const { file } of manifest.takes) {
    await stat(join(audio, file)).catch(() => {
      throw new Error(`No recording at ${join(audio, file)}`);
    });
  }
  return manifest;
}

const speechModel = (env: Env) =>
  env.ASSEMBLYAI_MODEL || DEFAULT_ASSEMBLYAI_MODEL;
const languageModel = (env: Env) => env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;

/** A failure in words safe to keep: provider and service errors carry no data. */
const describe = (error: unknown) =>
  error instanceof Error &&
  ["ProviderError", "AcousticError"].includes(error.name)
    ? error.message
    : error instanceof Error
      ? error.name
      : "unknown error";

const blank = (
  take: EvalTake,
  status: TakeResult["status"],
  durationMs: number,
  error?: string,
): TakeResult => ({
  id: take.id,
  status,
  durationMs,
  ...(error && { error }),
  consistency: [],
  features: [],
  costUsd: 0,
  analysisCostUsd: 0,
});

type Heard = { take: EvalTake; acoustics: Acoustics; acousticMs: number };

/** Our own service, which costs nothing per take: the length comes from here. */
async function listen(
  deps: EvalDeps,
  take: EvalTake,
): Promise<Heard | TakeResult> {
  const from = deps.now();
  let acoustics: Acoustics;
  try {
    acoustics = await deps.acoustic(take.file);
  } catch (error) {
    return blank(take, "failed", 0, describe(error));
  }
  const { durationMs, pitch, loudness } = acoustics;
  if (durationMs > MAX_TAKE_MS.talk + DECODE_TOLERANCE_MS) {
    return blank(take, "too-long", durationMs);
  }
  if (
    durationMs < SHORTEST_SPEECH_MS ||
    (pitch.medianHz === 0 && loudness.meanDb <= SILENCE_DB)
  ) {
    return blank(take, "no-speech", durationMs);
  }
  return { take, acoustics, acousticMs: deps.now() - from };
}

/** The most a take should cost: every judgment and the coaching repaired once. */
function estimate({ take, acoustics }: Heard, env: Env, repeats: number) {
  const { durationMs } = acoustics;
  const speech = transcriptionCostUsd(durationMs, speechModel(env));
  const whole = estimateTakeCostUsd({
    durationMs,
    prompt: promptBeforeTranscript(take.type, take, durationMs),
    speechModel: speechModel(env),
    languageModel: languageModel(env),
  });
  // `whole` covers four calls: two questions, each repaired once.
  return speech + ((whole - speech) / 4) * 2 * (repeats + 1);
}

async function transcribe(deps: EvalDeps, jobId: string): Promise<Transcribed> {
  const deadline = deps.now() + TRANSCRIPT_TIMEOUT_MS;
  for (;;) {
    const result = await deps.transcriber.poll(jobId);
    if (result !== "pending") return result;
    if (deps.now() > deadline) throw new Error("Transcript timed out");
    await deps.sleep(POLL_MS);
  }
}

async function analyse(
  deps: EvalDeps,
  heard: Heard,
  { env, audio, repeats }: { env: Env; audio: string; repeats: number },
): Promise<{ result: TakeResult; judgments: Judgment[] }> {
  const { take, acoustics, acousticMs } = heard;
  const { durationMs } = acoustics;
  const result = blank(take, "failed", durationMs);
  const judgments: Judgment[] = [];
  const judging = meter(deps.model);
  const coaching = meter(deps.model);
  const cost = (calls: typeof judging.calls) =>
    calls.reduce((sum, call) => sum + modelCostUsd(call), 0);
  let speech = 0;
  let jobId: string | undefined;
  try {
    let from = deps.now();
    const url = await deps.upload(join(audio, take.file));
    const endAtMs = durationMs + DECODE_TOLERANCE_MS;
    // Counted once asked for: a lost answer may still be billed.
    speech = transcriptionCostUsd(durationMs, speechModel(env));
    jobId = await deps.transcriber.submit(url, { endAtMs });
    const transcript = await transcribe(deps, jobId);
    const transcriptionMs = deps.now() - from;
    const billedMs = transcript.audioDurationMs ?? 0;
    if (billedMs > endAtMs) {
      speech = transcriptionCostUsd(billedMs, speechModel(env));
      result.status = "too-long";
    } else if (transcript.words.length < MIN_WORDS) {
      result.status = "no-speech";
    } else {
      const measures = measure(transcript.words, {
        durationMs,
        limitMinSec: take.timeLimitMinSec,
        limitMaxSec: take.timeLimitMaxSec,
      });
      result.features = compareFeatures(
        take.annotations ?? {},
        measures,
        acoustics,
      );
      const input: JudgeInput = {
        type: take.type,
        talk: take,
        words: transcript.words,
        measures,
        acoustics,
        alignment: alignScript(take.script, transcript.words),
      };
      from = deps.now();
      for (let i = 0; i < repeats; i++) {
        judgments.push(await judgeTake(judging.model, input));
      }
      const judgingMs = (deps.now() - from) / repeats;
      from = deps.now();
      await coachTake(coaching.model, {
        ...input,
        judgment: judgments[0]!,
        daysUntilTalk: null,
      });
      const coachingMs = deps.now() - from;
      result.status = "judged";
      result.consistency = consistency(judgments);
      result.analysisCostUsd =
        speech + cost(judging.calls) / repeats + cost(coaching.calls);
      result.latencyMs = {
        acoustic: acousticMs,
        transcription: transcriptionMs,
        judging: judgingMs,
        coaching: coachingMs,
        total: acousticMs + transcriptionMs + judgingMs + coachingMs,
      };
    }
  } catch (error) {
    result.error = describe(error);
  } finally {
    result.costUsd = speech + cost(judging.calls) + cost(coaching.calls);
    if (jobId) {
      await deps.transcriber.remove(jobId).catch((error: unknown) => {
        result.error = `transcript ${jobId} not deleted: ${describe(error)}`;
        result.status = "failed";
      });
    }
  }
  return { result, judgments };
}

/** Returns the exit code: 0 all well, 1 a check failed, 2 refused to run. */
export async function main(
  args: string[],
  env: Env,
  { print, make }: Io,
): Promise<number> {
  const missing = [
    ...(analysisEnabled(env) ? [] : ["ANALYSIS_ENABLED=true"]),
    ...REQUIRED.filter((name) => !env[name]),
  ];
  if (missing.length) {
    print(`Not running: set ${missing.join(", ")} in the shell.`);
    return 2;
  }
  let chosen: ReturnType<typeof options>;
  let manifest: Manifest;
  try {
    chosen = options(args);
    manifest = await load(chosen.manifest, chosen.audio);
  } catch (error) {
    print(`Not running: ${(error as Error).message}`);
    return 2;
  }
  const { audio, repeats } = chosen;
  const deps = make(env);

  const heard: (Heard | TakeResult)[] = [];
  for (const take of manifest.takes) heard.push(await listen(deps, take));
  const sendable = heard.filter((h): h is Heard => "acoustics" in h);
  const most = sendable.reduce((sum, h) => sum + estimate(h, env, repeats), 0);
  const minutes = sendable.reduce(
    (sum, h) => sum + h.acoustics.durationMs / 60_000,
    0,
  );
  print(
    `${sendable.length} of ${heard.length} takes to send, ${minutes.toFixed(1)} minutes of audio, ${repeats} judgments each: at most ${usd(most)}.`,
  );
  if (!chosen.yes) {
    print("Nothing was sent to a provider. Run again with --yes to spend it.");
    return 0;
  }

  const takes: TakeResult[] = [];
  const judged = new Map<string, Judgment[]>();
  for (const item of heard) {
    if (!("acoustics" in item)) {
      takes.push(item);
      continue;
    }
    print(`Analysing ${item.take.id}`);
    const { result, judgments } = await analyse(deps, item, {
      env,
      audio,
      repeats,
    });
    takes.push(result);
    judged.set(result.id, judgments);
  }
  const pairs = contrast(manifest.pairs, judged);
  const at = new Date().toISOString();
  const report: Report = {
    at,
    rubricVersion: RUBRIC_VERSION,
    speechModel: speechModel(env),
    languageModel: languageModel(env),
    repeats,
    takes,
    contrast: pairs,
    passed: passed(takes, pairs),
  };
  const markdown = toMarkdown(report);
  await mkdir(chosen.out, { recursive: true });
  const stem = join(chosen.out, at.replaceAll(":", "-"));
  await writeFile(`${stem}.json`, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(`${stem}.md`, markdown);
  print(markdown);
  print(`Written to ${stem}.md and .json`);
  return report.passed ? 0 : 1;
}

function live(env: Env): EvalDeps {
  const acoustic = acousticFromEnv(env);
  return {
    acoustic: (file) =>
      acoustic(
        new URL(file.split("/").map(encodeURIComponent).join("/"), LOCAL_AUDIO)
          .href,
      ),
    upload: (path) => uploadToAssemblyAi(path, env.ASSEMBLYAI_API_KEY!),
    transcriber: assemblyAiFromEnv(env),
    model: geminiFromEnv(env),
    now: Date.now,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  };
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href) {
  process.exitCode = await main(process.argv.slice(2), process.env, {
    print: console.log,
    make: live,
  });
}
