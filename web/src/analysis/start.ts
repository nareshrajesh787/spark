// Beginning, and beginning again, the analysis of a take. Server only.
import { and, eq } from "drizzle-orm";
import { logSafely } from "@/auth/log";
import { emailStanding } from "@/auth/verification";
import { hasConsented } from "@/consent/repo";
import type { Db } from "@/db/client";
import { analyses, type Analysis, type TalkSnapshot } from "@/db/schema";
import { findPrompt } from "@/practice/library";
import { getTake, type Take } from "@/takes/repo";
import { getTalk } from "@/talks/repo";
import { analysisEnabled } from "./enabled";
import { checkLimits, monthlyCapUsd, type LimitRefusal } from "./limits";
import { canRetry, findAnalysis, MAX_RUNS, saveRun, type Ref } from "./repo";

export { MAX_RUNS };

export type StartResult =
  | { status: "started" }
  /** The take has an analysis already. */
  | { status: "exists" }
  | { status: "limited"; retryAfter: Date }
  /** The run couldn't be launched; it can be retried. */
  | { status: "failed" }
  | { status: "disabled" }
  /** The account has to confirm its email address first. */
  | { status: "unverified" }
  /** The current terms have to be agreed to before any audio is sent. */
  | { status: "consent-needed" }
  | { status: "not-found" }
  | { status: "not-retryable" };

export type StartOptions = {
  env?: Record<string, string | undefined>;
  now?: () => Date;
  /** Starts the durable workflow for a run. */
  launch?: (ref: Ref) => Promise<void>;
};

async function launchWorkflow(ref: Ref) {
  // Loaded here, so that only a run that starts needs the workflow runtime.
  const [{ start }, { analyzeTake }] = await Promise.all([
    import("workflow/api"),
    import("@/workflows/analyze-take"),
  ]);
  await start(analyzeTake, [ref]);
}

const resolve = ({
  env = process.env,
  now = () => new Date(),
  launch = launchWorkflow,
}: StartOptions) => ({ env, now, launch });

/** How early a timed session may end and still have landed. */
const LANDING_SEC = 10;

async function snapshot(db: Db, take: Take): Promise<TalkSnapshot> {
  const talk = take.talkId ? await getTalk(db, take.userId, take.talkId) : null;
  const of: TalkSnapshot = {
    type: talk?.type ?? "custom",
    title: talk?.title ?? "",
    description: talk?.description ?? "",
    audience: talk?.audience ?? "",
    script: talk?.script ?? "",
    goals: talk?.goals ?? [],
    timeLimitMinSec: talk?.timeLimitMinSec ?? null,
    timeLimitMaxSec: talk?.timeLimitMaxSec ?? null,
    talkDate: talk?.talkDate ?? null,
  };
  if (!take.talkId) {
    const session = take.promptId ? findPrompt(take.promptId) : null;
    if (!session) return of;
    const { title, prompt, goal, content, timed, speakSec } = session;
    const drill = { title, prompt, goal, content };
    if (!timed) return { ...of, title, drill };
    return {
      ...of,
      title,
      drill: { ...drill, timeLimitSec: speakSec },
      timeLimitMinSec: speakSec - LANDING_SEC,
      timeLimitMaxSec: speakSec,
    };
  }
  if (take.kind === "talk") return of;
  // An answer to a question and an attempt at the opening are each a part only,
  // held to neither the script nor the time limit.
  return {
    ...of,
    ...(take.kind === "opening" ? { opening: true } : { practice: true }),
    script: "",
    timeLimitMinSec: null,
    timeLimitMaxSec: null,
  };
}

type Refusal = LimitRefusal | { code: "email-unverified"; retryAfter: null };

const limitedValues = ({ code, retryAfter }: Refusal) => ({
  status: "limited" as const,
  errorCode: code,
  retryAfter,
});

const refusalResult = (refused: Refusal): StartResult =>
  refused.code === "email-unverified"
    ? { status: "unverified" }
    : { status: "limited", retryAfter: refused.retryAfter };

/**
 * An early answer for someone already at a limit. The spend itself is reserved
 * by the run, once the audio has been measured.
 */
const atLimit = async (
  db: Db,
  userId: string,
  options: ReturnType<typeof resolve>,
  analysisId?: string,
): Promise<Refusal | null> => {
  if ((await emailStanding(db, userId, options.env)) === "required") {
    return { code: "email-unverified", retryAfter: null };
  }
  return checkLimits(
    db,
    userId,
    0,
    { capUsd: monthlyCapUsd(options.env), now: options.now() },
    "analysis",
    { analysisId },
  );
};

async function launchRun(
  db: Db,
  ref: Ref,
  { launch, now }: ReturnType<typeof resolve>,
): Promise<StartResult> {
  try {
    await launch(ref);
    return { status: "started" };
  } catch (error) {
    logSafely("error", "Starting an analysis failed", error);
    await saveRun(
      db,
      ref,
      { status: "failed", errorCode: "start-failed" },
      now(),
    );
    return { status: "failed" };
  }
}

/**
 * Analyses the user's take, unless it has been or is being analysed. Safe to
 * call again. Does nothing while analysis is switched off.
 */
export async function startAnalysis(
  db: Db,
  userId: string,
  takeId: string,
  given: StartOptions = {},
): Promise<StartResult> {
  const options = resolve(given);
  if (!analysisEnabled(options.env)) return { status: "disabled" };
  const take = await getTake(db, userId, takeId);
  if (!take) return { status: "not-found" };
  if (await findAnalysis(db, userId, take.id)) return { status: "exists" };
  if (!(await hasConsented(db, userId))) return { status: "consent-needed" };
  const refused = await atLimit(db, userId, options);
  const now = options.now();
  const [row] = await db
    .insert(analyses)
    .values({
      takeId: take.id,
      userId,
      talk: await snapshot(db, take),
      ...(refused && limitedValues(refused)),
      createdAt: now,
      updatedAt: now,
    })
    // A concurrent call may have started it.
    .onConflictDoNothing()
    .returning();
  if (!row) return { status: "exists" };
  if (refused) return refusalResult(refused);
  return launchRun(db, { analysisId: row.id, userId, run: row.run }, options);
}

/** The row as it was when read, so that only one retry of it wins. */
const unchanged = (row: Analysis) =>
  and(
    eq(analyses.id, row.id),
    eq(analyses.userId, row.userId),
    eq(analyses.run, row.run),
    eq(analyses.status, row.status),
  );

/**
 * Runs a failed, limited or lost analysis of the user's again. Whatever was
 * saved is kept, so nothing is paid for twice.
 */
export async function retryAnalysis(
  db: Db,
  userId: string,
  takeId: string,
  given: StartOptions = {},
): Promise<StartResult> {
  const options = resolve(given);
  if (!analysisEnabled(options.env)) return { status: "disabled" };
  const row = await findAnalysis(db, userId, takeId);
  if (!row) return { status: "not-found" };
  const now = options.now();
  if (!canRetry(row, now)) {
    return row.status === "limited"
      ? { status: "limited", retryAfter: row.retryAfter! }
      : { status: "not-retryable" };
  }
  if (!(await hasConsented(db, userId))) return { status: "consent-needed" };
  const refused = await atLimit(db, userId, options, row.id);
  if (refused) {
    await db
      .update(analyses)
      .set({ ...limitedValues(refused), updatedAt: now })
      .where(unchanged(row));
    return refusalResult(refused);
  }
  const run = row.run + 1;
  const [claimed] = await db
    .update(analyses)
    .set({
      status: "queued",
      run,
      errorCode: null,
      retryAfter: null,
      submitClaimedAt: null,
      updatedAt: now,
    })
    .where(unchanged(row))
    .returning({ id: analyses.id });
  if (!claimed) return { status: "not-retryable" };
  const ref = { analysisId: row.id, userId, run };
  return launchRun(db, ref, options);
}
