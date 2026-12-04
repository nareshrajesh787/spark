// The durable analysis of one take. Its arguments, and everything its steps
// return, are ids and short words: the take's content stays in the database.
import { RetryableError, sleep } from "workflow";
import { liveDeps } from "@/analysis/deps";
import {
  coachStep,
  finishStep,
  giveUpStep,
  judgeStep,
  listenStep,
  measureStep,
  pollStep,
  reserveStep,
  submitStep,
  TransientError,
  type Deps,
  type FailureCode,
  type Ref,
} from "@/analysis/pipeline";

/** A third of an hour in all: a few seconds apart at first, then less often. */
const POLLS = [
  { times: 20, wait: "3s" },
  { times: 24, wait: "10s" },
  { times: 30, wait: "30s" },
] as const;

export async function analyzeTake(ref: Ref) {
  "use workflow";
  try {
    await stages(ref);
  } catch {
    await giveUp(ref);
  }
  await finish(ref);
}

async function stages(ref: Ref) {
  if ((await listen(ref)) === "stop") return;
  if ((await reserve(ref)) === "stop") return;
  if ((await submit(ref)) === "stop") return;
  if ((await transcribe(ref)) === "stop") return;
  if ((await measureTake(ref)) === "stop") return;
  if ((await judge(ref)) === "stop") return;
  await coach(ref);
}

async function transcribe(ref: Ref) {
  for (const { times, wait } of POLLS) {
    for (let i = 0; i < times; i++) {
      const result = await poll(ref);
      if (result !== "pending") return result;
      await sleep(wait);
    }
  }
  await giveUp(ref, "transcription-timeout");
  return "stop";
}

/**
 * Runs a step. Whatever it throws is stored and logged by the workflow engine,
 * so only a code leaves: a database error would carry the query, transcript and
 * script included.
 */
async function guarded<T>(step: (deps: Deps) => Promise<T>): Promise<T> {
  try {
    return await step(liveDeps());
  } catch (error) {
    if (error instanceof TransientError) {
      throw new RetryableError(error.code, { retryAfter: error.retryAfterMs });
    }
    const name = error instanceof Error ? error.name : "unknown";
    const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
    const code = typeof cause?.code === "string" ? ` ${cause.code}` : "";
    throw new Error(`Analysis step failed: ${name}${code}`);
  }
}

async function listen(ref: Ref) {
  "use step";
  return guarded((deps) => listenStep(deps, ref));
}

async function reserve(ref: Ref) {
  "use step";
  return guarded((deps) => reserveStep(deps, ref));
}

async function submit(ref: Ref) {
  "use step";
  return guarded((deps) => submitStep(deps, ref));
}

async function poll(ref: Ref) {
  "use step";
  return guarded((deps) => pollStep(deps, ref));
}
poll.maxRetries = 5;

async function measureTake(ref: Ref) {
  "use step";
  return guarded((deps) => measureStep(deps, ref));
}

// Every attempt at these two is paid for, so there are fewer.
async function judge(ref: Ref) {
  "use step";
  return guarded((deps) => judgeStep(deps, ref));
}
judge.maxRetries = 2;

async function coach(ref: Ref) {
  "use step";
  return guarded((deps) => coachStep(deps, ref));
}
coach.maxRetries = 2;

async function giveUp(ref: Ref, code?: FailureCode) {
  "use step";
  return guarded((deps) => giveUpStep(deps, ref, code));
}
giveUp.maxRetries = 10;

async function finish(ref: Ref) {
  "use step";
  return guarded((deps) => finishStep(deps, ref));
}
finish.maxRetries = 5;
