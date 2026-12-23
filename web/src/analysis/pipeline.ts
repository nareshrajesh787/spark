// The steps of analysing a take. Server only.
//
// Each step may be run again at any time. It first checks that the take still
// exists and is the user's, and that the run is still the current one; it does
// nothing already done; and it saves only to a row that still passes the same
// check. Nothing is sent to a provider unless analysis is switched on, and
// nothing is paid for that isn't first added to the run's charge.
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { logSafely } from "@/auth/log";
import type { Db } from "@/db/client";
import { analyses, analysisCharges } from "@/db/schema";
import { DURATION_TOLERANCE_MS, MAX_TAKE_MS } from "@/takes/limits";
import { alignScript } from "./alignment";
import { coachTake, promptBeforeTranscript, type CoachInput } from "./coach";
import { analysisEnabled } from "./enabled";
import { removeTranscripts } from "./jobs";
import {
  judgeTake,
  MIN_WORDS,
  NotEnoughSpeechError,
  type JudgeInput,
} from "./judge";
import {
  analysisCostUsd,
  capRetryAfter,
  chargeOverrun,
  monthlyCapUsd,
  precharge,
  reserveSpend,
  resolveCharge,
  settleCharge,
} from "./limits";
import { measure } from "./measures";
import { AcousticError, type Acoustic } from "./providers/acoustic";
import { DEFAULT_ASSEMBLYAI_MODEL } from "./providers/assemblyai";
import {
  InvalidOutputError,
  ProviderError,
  type Usage,
} from "./providers/errors";
import { DEFAULT_GEMINI_MODEL } from "./providers/gemini";
import {
  MAX_OUTPUT_TOKENS,
  type JsonModel,
  type LanguageModel,
} from "./providers/model";
import {
  estimateTakeCostUsd,
  estimateTokens,
  modelCostUsd,
  transcriptionCostUsd,
} from "./providers/pricing";
import type { Transcribed, Transcriber } from "./providers/transcriber";
import {
  activeRun,
  isActive,
  loadRun,
  saveRun,
  type Analysis,
  type Ref,
} from "./repo";
import { RUBRIC_VERSION } from "./rubrics";

export type { Ref };

/** Everything a step reaches outside itself. The providers are made on use. */
export type Deps = {
  db: Db;
  env: Record<string, string | undefined>;
  now(): Date;
  /** A short-lived address of the take's audio. */
  signUrl(pathname: string): Promise<string>;
  acoustic(): Acoustic;
  transcriber(): Transcriber;
  languageModel(): LanguageModel;
};

/** `next`: carry on. `stop`: this run has nothing more to do. */
export type StepResult = "next" | "stop";

/** Why a run ended without a result; safe to store and to show. */
export type FailureCode =
  | "disabled"
  | "not-configured"
  | "undecodable"
  | "too-long"
  | "acoustic-rejected"
  | "acoustic-unavailable"
  | "submit-unknown"
  | "transcription-rejected"
  | "transcription-failed"
  | "transcription-unavailable"
  | "transcription-timeout"
  | "judging-failed"
  | "coaching-failed"
  | "internal";

/** The step should be run again later. */
export class TransientError extends Error {
  override name = "TransientError";

  constructor(
    readonly code: FailureCode | "submit-in-progress",
    readonly retryAfterMs = 10_000,
  ) {
    super(code);
  }
}

/** Shorter than this, a take can't hold the words judging needs. */
const SHORTEST_SPEECH_MS = 4_000;
/** No louder than this and without any pitch, there is only silence. */
const SILENCE_DB = -60;
/** What a decoder may add beyond the recorded length. */
const DECODE_TOLERANCE_MS = 5 * DURATION_TOLERANCE_MS;
/** Longer than a submission can take, after which its answer is lost. */
const SUBMIT_CLAIM_MS = 60_000;
const SAVE_JOB_TRIES = 3;

const chargeId = ({ analysisId, run }: Ref) => `${analysisId}:${run}`;

const speechModel = ({ env }: Deps) =>
  env.ASSEMBLYAI_MODEL || DEFAULT_ASSEMBLYAI_MODEL;
const languageModelId = ({ env }: Deps) =>
  env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;

/** The run, while there is something left for it to do. */
async function current(deps: Deps, ref: Ref) {
  const found = await loadRun(deps.db, ref);
  return found && isActive(found.analysis.status) ? found : null;
}

const save = (deps: Deps, ref: Ref, values: Parameters<typeof saveRun>[2]) =>
  saveRun(deps.db, ref, values, deps.now());

async function end(
  deps: Deps,
  ref: Ref,
  values: Parameters<typeof saveRun>[2],
): Promise<"stop"> {
  await save(deps, ref, values);
  return "stop";
}

const fail = (deps: Deps, ref: Ref, errorCode: FailureCode) =>
  end(deps, ref, { status: "failed", errorCode });

const noSpeech = (deps: Deps, ref: Ref) =>
  end(deps, ref, { status: "no-speech" });

/** Notes why, then asks for the step to be run again. */
async function again(
  deps: Deps,
  ref: Ref,
  code: FailureCode,
  retryAfterMs?: number,
): Promise<never> {
  await save(deps, ref, { errorCode: code });
  throw new TransientError(code, retryAfterMs);
}

/** Moves the run on, if it is still there to move. */
const proceed = async (
  deps: Deps,
  ref: Ref,
  values: Parameters<typeof saveRun>[2],
): Promise<StepResult> => ((await save(deps, ref, values)) ? "next" : "stop");

/**
 * A provider's refusal, for the logs. The message holds only the provider, the
 * kind of failure and the HTTP status, never what was sent or received.
 */
const logRefusal = (code: FailureCode, error: ProviderError) =>
  logSafely("error", `Analysis step ${code}: ${error.message}`);

/** Measures the audio on our own service, which costs nothing per take. */
export async function listenStep(deps: Deps, ref: Ref): Promise<StepResult> {
  const found = await current(deps, ref);
  if (!found) return "stop";
  const { analysis, take } = found;
  if (analysis.acoustics) return "next";
  if (!analysisEnabled(deps.env)) return fail(deps, ref, "disabled");
  let acoustic: Acoustic;
  try {
    acoustic = deps.acoustic();
  } catch (error) {
    logSafely("error", "The acoustic service isn't configured", error);
    return fail(deps, ref, "not-configured");
  }

  let acoustics;
  try {
    acoustics = await acoustic(await deps.signUrl(take.blobPathname));
  } catch (error) {
    if (!(error instanceof AcousticError)) throw error;
    if (error.retryable) {
      return again(deps, ref, "acoustic-unavailable", 30_000);
    }
    return fail(
      deps,
      ref,
      error.code === "undecodable" || error.code === "too-long"
        ? error.code
        : "acoustic-rejected",
    );
  }

  const { durationMs, pitch, loudness } = acoustics;
  if (durationMs > MAX_TAKE_MS[take.kind] + DECODE_TOLERANCE_MS) {
    return fail(deps, ref, "too-long");
  }
  if (
    durationMs < SHORTEST_SPEECH_MS ||
    (pitch.medianHz === 0 && loudness.meanDb <= SILENCE_DB)
  ) {
    // In one write: saved alone, the measurements would let a rerun carry on.
    return end(deps, ref, { status: "no-speech", acoustics });
  }
  return proceed(deps, ref, { acoustics });
}

/** The most this run is expected to cost, given what is already paid for. */
function estimate(deps: Deps, analysis: Analysis): number {
  const { talk, acoustics } = analysis;
  const { durationMs } = acoustics!;
  const whole = estimateTakeCostUsd({
    durationMs,
    prompt: promptBeforeTranscript(talk.type, talk, durationMs),
    speechModel: speechModel(deps),
    languageModel: languageModelId(deps),
  });
  const transcribed = analysis.transcript || analysis.providerJobId;
  return transcribed
    ? whole - transcriptionCostUsd(durationMs, speechModel(deps))
    : whole;
}

/** Sets the run's spend aside, before anything is paid for. */
export async function reserveStep(deps: Deps, ref: Ref): Promise<StepResult> {
  const found = await current(deps, ref);
  if (!found?.analysis.acoustics) return "stop";
  if (!analysisEnabled(deps.env)) return fail(deps, ref, "disabled");
  try {
    // Better to find a missing key before reserving than after paying.
    deps.transcriber();
    deps.languageModel();
  } catch (error) {
    logSafely("error", "A provider isn't configured", error);
    return fail(deps, ref, "not-configured");
  }
  const { analysis, take } = found;
  const reserved = await reserveSpend(
    deps.db,
    {
      id: chargeId(ref),
      analysisId: ref.analysisId,
      takeId: take.id,
      userId: ref.userId,
      usd: estimate(deps, analysis),
      audioMs: Math.round(analysis.acoustics!.durationMs),
    },
    { capUsd: monthlyCapUsd(deps.env), now: deps.now() },
  );
  if (!reserved.ok) {
    const { code, retryAfter } = reserved;
    return end(deps, ref, { status: "limited", errorCode: code, retryAfter });
  }
  return proceed(deps, ref, {
    status: analysis.measures
      ? "judging"
      : analysis.transcript
        ? "measuring"
        : "transcribing",
    speechModel: analysis.speechModel ?? speechModel(deps),
    languageModel: analysis.languageModel ?? languageModelId(deps),
  });
}

async function overCap(deps: Deps, ref: Ref, usd: number) {
  const retryAfter = await capRetryAfter(deps.db, usd, {
    capUsd: monthlyCapUsd(deps.env),
    now: deps.now(),
  });
  return end(deps, ref, {
    status: "limited",
    errorCode: "monthly-cap",
    retryAfter,
  });
}

/**
 * Records a submitted job: in the ledger first and whatever has happened to the
 * take, so that the transcript can always be deleted.
 */
async function recordJob(
  deps: Deps,
  ref: Ref,
  jobId: string,
  precharged: number,
): Promise<boolean> {
  return deps.db.transaction(async (tx) => {
    await tx
      .update(analysisCharges)
      .set({ providerJobId: jobId })
      .where(eq(analysisCharges.id, chargeId(ref)));
    await resolveCharge(tx, chargeId(ref), { precharged, actual: precharged });
    return saveRun(tx, ref, { providerJobId: jobId }, deps.now());
  });
}

/**
 * Starts the paid transcription, once. Its job id is saved before anything else
 * happens; if the answer is lost instead, nothing is submitted again until the
 * owner asks for a retry.
 */
export async function submitStep(deps: Deps, ref: Ref): Promise<StepResult> {
  const found = await current(deps, ref);
  if (!found?.analysis.acoustics) return "stop";
  const { analysis, take } = found;
  if (analysis.transcript || analysis.providerJobId) return "next";
  if (!analysisEnabled(deps.env)) return fail(deps, ref, "disabled");
  const transcriber = deps.transcriber();
  const audioUrl = await deps.signUrl(take.blobPathname);

  const now = deps.now();
  const claimed = await deps.db
    .update(analyses)
    .set({ submitClaimedAt: now, updatedAt: now })
    .where(and(activeRun(ref), isNull(analyses.submitClaimedAt)))
    .returning({ id: analyses.id });
  if (claimed.length === 0) {
    const latest = (await current(deps, ref))?.analysis;
    if (!latest) return "stop";
    if (latest.providerJobId) return "next";
    const since = now.getTime() - (latest.submitClaimedAt?.getTime() ?? 0);
    if (since < SUBMIT_CLAIM_MS) {
      throw new TransientError("submit-in-progress", SUBMIT_CLAIM_MS);
    }
    return fail(deps, ref, "submit-unknown");
  }
  const release = () => save(deps, ref, { submitClaimedAt: null });

  const cost = transcriptionCostUsd(
    analysis.acoustics!.durationMs,
    speechModel(deps),
  );
  const options = { capUsd: monthlyCapUsd(deps.env) };
  let added;
  try {
    added = await precharge(deps.db, chargeId(ref), cost, options);
  } catch (error) {
    // Nothing was submitted, so the next attempt may.
    await release();
    throw error;
  }
  if (!added) {
    await release();
    return overCap(deps, ref, cost);
  }

  let jobId: string;
  try {
    jobId = await transcriber.submit(audioUrl, {
      endAtMs: longestExpected(analysis),
    });
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    logRefusal("transcription-rejected", error);
    if (error.retryable) {
      // Refused before any job was made.
      await resolveCharge(deps.db, chargeId(ref), {
        precharged: cost,
        actual: 0,
      });
      await release();
      return again(deps, ref, "transcription-unavailable", 30_000);
    }
    await resolveCharge(deps.db, chargeId(ref), {
      precharged: cost,
      actual: cost,
      unknown: true,
    });
    const refused =
      error.code === "http" && error.status !== undefined && error.status < 500;
    return fail(
      deps,
      ref,
      refused ? "transcription-rejected" : "submit-unknown",
    );
  }

  for (let attempt = 1; ; attempt++) {
    try {
      return (await recordJob(deps, ref, jobId, cost)) ? "next" : "stop";
    } catch (error) {
      if (attempt < SAVE_JOB_TRIES) continue;
      // A job nothing remembers could never be deleted later.
      await transcriber.remove(jobId).catch((removal: unknown) => {
        logSafely("error", "Deleting a provider transcript failed", removal);
      });
      throw error;
    }
  }
}

/** The most audio a transcription of this take should find. */
const longestExpected = ({ acoustics }: Analysis) =>
  acoustics!.durationMs + DECODE_TOLERANCE_MS;

/**
 * The length the provider heard, if the file holds more than was measured: what
 * is billed can't be trusted to our measure of it.
 */
function unexpectedLength(analysis: Analysis, transcript: Transcribed) {
  const heard = transcript.audioDurationMs;
  return heard !== undefined && heard > longestExpected(analysis)
    ? heard
    : null;
}

/** Asks for the transcript, and saves it once it is ready. */
export async function pollStep(
  deps: Deps,
  ref: Ref,
): Promise<StepResult | "pending"> {
  const found = await current(deps, ref);
  if (!found) return "stop";
  const { analysis } = found;
  const { transcript, providerJobId } = analysis;
  if (transcript) return "next";
  if (!providerJobId) return fail(deps, ref, "submit-unknown");

  let result;
  try {
    result = await deps.transcriber().poll(providerJobId);
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    logRefusal("transcription-failed", error);
    if (error.retryable) return again(deps, ref, "transcription-unavailable");
    // A job that failed or is gone is no use to a retry.
    const spent = error.code === "transcription-failed" || error.status === 404;
    return end(deps, ref, {
      status: "failed",
      errorCode: "transcription-failed",
      ...(spent && { providerJobId: null, submitClaimedAt: null }),
    });
  }
  if (result === "pending") {
    return (await save(deps, ref, {})) ? "pending" : "stop";
  }
  const billedMs = unexpectedLength(analysis, result);
  if (billedMs !== null) {
    const cost = (ms: number) => transcriptionCostUsd(ms, speechModel(deps));
    // To the ledger first, whatever has become of the take.
    await chargeOverrun(deps.db, providerJobId, {
      billedMs,
      extraUsd: cost(billedMs) - cost(analysis.acoustics!.durationMs),
    });
    return end(deps, ref, {
      status: "failed",
      errorCode: "too-long",
      transcript: result,
    });
  }
  return proceed(deps, ref, { status: "measuring", transcript: result });
}

/** Measures delivery and lines the words up with the script. */
export async function measureStep(deps: Deps, ref: Ref): Promise<StepResult> {
  const found = await current(deps, ref);
  const analysis = found?.analysis;
  if (!analysis?.transcript || !analysis.acoustics) return "stop";
  const { talk, transcript, acoustics } = analysis;
  // Again here, for a retry, which finds the transcript already saved.
  if (unexpectedLength(analysis, transcript) !== null) {
    return fail(deps, ref, "too-long");
  }
  if (transcript.words.length < MIN_WORDS) return noSpeech(deps, ref);
  if (analysis.measures) return "next";
  return proceed(deps, ref, {
    status: "judging",
    measures: measure(transcript.words, {
      durationMs: acoustics.durationMs,
      limitMinSec: talk.timeLimitMinSec,
      limitMaxSec: talk.timeLimitMaxSec,
    }),
    alignment: alignScript(talk.script, transcript.words),
  });
}

function judgeInput(analysis: Analysis): JudgeInput {
  const { talk, transcript, measures, acoustics, alignment } = analysis;
  const { type, title, description, audience, script, goals } = talk;
  const { practice, opening, drill } = talk;
  return {
    type,
    talk: {
      title,
      description,
      audience,
      script,
      goals,
      practice,
      opening,
      drill,
    },
    words: transcript!.words,
    measures: measures!,
    acoustics: acoustics!,
    alignment,
  };
}

/** The run ended while a model was being asked. */
class RunGoneError extends Error {
  override name = "RunGoneError";
}
class OverCapError extends Error {
  override name = "OverCapError";

  constructor(readonly usd: number) {
    super("The monthly cap is reached");
  }
}
class DisabledError extends Error {
  override name = "DisabledError";
}

/**
 * The model, with every call added to the run's charge at its worst cost before
 * it is made, and refused once the run is gone or the cap is reached.
 */
function charged(
  deps: Deps,
  ref: Ref,
): { model: JsonModel; answeredBy: () => string | undefined } {
  const inner = deps.languageModel();
  const id = chargeId(ref);
  let answeredBy: string | undefined;
  const model: JsonModel = {
    async generate(request) {
      if (!analysisEnabled(deps.env)) throw new DisabledError();
      if (!(await current(deps, ref))) throw new RunGoneError();
      const sent =
        request.system +
        request.user +
        JSON.stringify(z.toJSONSchema(request.schema));
      const worst = modelCostUsd({
        model: languageModelId(deps),
        inputTokens: estimateTokens(sent),
        outputTokens: MAX_OUTPUT_TOKENS,
      });
      const options = { capUsd: monthlyCapUsd(deps.env) };
      if (!(await precharge(deps.db, id, worst, options))) {
        throw new OverCapError(worst);
      }
      const record = (usage: Usage | undefined, unknown: boolean) => {
        if (usage) answeredBy = usage.model;
        return resolveCharge(deps.db, id, {
          precharged: worst,
          actual: usage ? modelCostUsd(usage) : worst,
          unknown,
        });
      };
      let reply;
      try {
        reply = await inner.generate(request);
      } catch (error) {
        if (error instanceof InvalidOutputError) {
          await record(error.usage, false);
        } else {
          // What it carries, if anything, is only the worst it may have been.
          await record(
            error instanceof ProviderError ? error.usage : undefined,
            true,
          );
        }
        throw error;
      }
      await record(reply, false);
      return reply;
    },
  };
  return { model, answeredBy: () => answeredBy };
}

/** What a failure while judging or coaching means for the run. */
async function modelFailure(
  deps: Deps,
  ref: Ref,
  error: unknown,
  code: "judging-failed" | "coaching-failed",
): Promise<"stop"> {
  if (error instanceof RunGoneError) return "stop";
  if (error instanceof OverCapError) return overCap(deps, ref, error.usd);
  if (error instanceof DisabledError) return fail(deps, ref, "disabled");
  if (error instanceof NotEnoughSpeechError) return noSpeech(deps, ref);
  if (error instanceof InvalidOutputError) return fail(deps, ref, code);
  if (error instanceof ProviderError) {
    logRefusal(code, error);
    return error.retryable
      ? again(deps, ref, code, 30_000)
      : fail(deps, ref, code);
  }
  throw error;
}

export async function judgeStep(deps: Deps, ref: Ref): Promise<StepResult> {
  const found = await current(deps, ref);
  const analysis = found?.analysis;
  if (!analysis?.measures) return "stop";
  if (analysis.judgment) return "next";
  if (!analysisEnabled(deps.env)) return fail(deps, ref, "disabled");
  const { model, answeredBy } = charged(deps, ref);
  let judgment;
  try {
    judgment = await judgeTake(model, judgeInput(analysis));
  } catch (error) {
    return modelFailure(deps, ref, error, "judging-failed");
  }
  return proceed(deps, ref, {
    judgment,
    rubricVersion: RUBRIC_VERSION,
    languageModel: answeredBy(),
  });
}

/** Whole days from today to the talk, in UTC. */
function daysUntil(talkDate: string | null, now: Date) {
  if (!talkDate) return null;
  const today = Date.parse(now.toISOString().slice(0, 10));
  return Math.round((Date.parse(talkDate) - today) / (24 * 60 * 60_000));
}

export async function coachStep(deps: Deps, ref: Ref): Promise<StepResult> {
  const found = await current(deps, ref);
  const analysis = found?.analysis;
  if (!analysis?.judgment) return "stop";
  if (!analysisEnabled(deps.env)) return fail(deps, ref, "disabled");
  const { model, answeredBy } = charged(deps, ref);
  const input: CoachInput = {
    ...judgeInput(analysis),
    judgment: analysis.judgment,
    daysUntilTalk: daysUntil(analysis.talk.talkDate, deps.now()),
  };
  let coaching;
  try {
    coaching = await coachTake(model, input);
  } catch (error) {
    return modelFailure(deps, ref, error, "coaching-failed");
  }
  return proceed(deps, ref, {
    status: "done",
    coaching,
    languageModel: answeredBy(),
  });
}

/**
 * Ends a run whose steps could not. Keeps the reason the last attempt noted,
 * unless one is given.
 */
export async function giveUpStep(
  deps: Deps,
  ref: Ref,
  code?: FailureCode,
): Promise<void> {
  const found = await current(deps, ref);
  if (!found) return;
  const noted = found.analysis.errorCode as FailureCode | null;
  await fail(deps, ref, code ?? noted ?? "internal");
}

/**
 * Closes the run's accounts: settles its charge, records what the analysis cost
 * and deletes the provider's transcript if it is of no more use. Runs however
 * the run ended, deletion included.
 */
export async function finishStep(deps: Deps, ref: Ref): Promise<void> {
  const found = await loadRun(deps.db, ref);
  // Still under way: only a run that is over may be settled.
  if (found && isActive(found.analysis.status)) return;
  await settleCharge(deps.db, chargeId(ref));
  const costUsd = await analysisCostUsd(deps.db, ref.analysisId);
  await deps.db
    .update(analyses)
    .set({ costUsd })
    .where(
      and(eq(analyses.id, ref.analysisId), eq(analyses.userId, ref.userId)),
    );
  await removeTranscripts(deps, { analysisId: ref.analysisId });
}
