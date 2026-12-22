// Deleting transcripts at the speech provider. Server only. The ledger, which
// outlives takes and accounts, is what remembers each job until it is deleted.
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { logSafely } from "@/auth/log";
import type { Db } from "@/db/client";
import { analyses, analysisCharges, type AnalysisCharge } from "@/db/schema";
import { assemblyAiFromEnv } from "./providers/assemblyai";
import type { Transcriber } from "./providers/transcriber";

/** Deleting stops here, well inside the function's limit; the rest waits. */
const TIME_BUDGET_MS = 120_000;
/** The longest a deletion waits for the provider before leaving it for later. */
export const DELETION_WAIT_MS = 5_000;
/** How long a failed run's job is kept, for a retry to pick up. */
const KEEP_FOR_RETRY_MS = 24 * 60 * 60_000;

type Deps = { db: Db; now(): Date; transcriber(): Transcriber };

/**
 * Whether a job's transcript is of no more use. When it was only being kept for
 * a retry that hasn't come, the analysis is made to forget it first.
 */
async function finishedWith(
  { db, now }: Deps,
  charge: AnalysisCharge,
): Promise<boolean> {
  const jobId = charge.providerJobId!;
  // Only analyses have jobs.
  if (!charge.analysisId) return true;
  const [analysis] = await db
    .select()
    .from(analyses)
    .where(eq(analyses.id, charge.analysisId));
  // Gone, or the analysis has moved on from this job.
  if (!analysis || analysis.providerJobId !== jobId) return true;
  if (analysis.transcript) return true;
  if (now().getTime() - charge.createdAt.getTime() < KEEP_FOR_RETRY_MS) {
    return false;
  }
  const forgotten = await db
    .update(analyses)
    .set({ providerJobId: null, submitClaimedAt: null })
    .where(
      and(
        eq(analyses.id, analysis.id),
        eq(analyses.providerJobId, jobId),
        // Not while a run, perhaps a retry just begun, is waiting for it.
        inArray(analyses.status, ["failed", "limited", "done", "no-speech"]),
      ),
    )
    .returning({ id: analyses.id });
  return forgotten.length > 0;
}

/** Which jobs to look at: all of them, unless narrowed. */
type Which = { analysisId?: string; takeIds?: string[]; userId?: string };

/**
 * Deletes the provider's copy of every transcript no longer needed, those not
 * tried for longest first. A failure is logged and left for the next clean-up.
 */
export async function removeTranscripts(
  deps: Deps,
  { analysisId, takeIds, userId, limit = 50 }: Which & { limit?: number } = {},
): Promise<{ removed: number; failed: number }> {
  const { jobRemovalTriedAt } = analysisCharges;
  const pending = await deps.db
    .select()
    .from(analysisCharges)
    .where(
      and(
        isNotNull(analysisCharges.providerJobId),
        isNull(analysisCharges.jobRemovedAt),
        analysisId ? eq(analysisCharges.analysisId, analysisId) : undefined,
        takeIds ? inArray(analysisCharges.takeId, takeIds) : undefined,
        userId ? eq(analysisCharges.userId, userId) : undefined,
      ),
    )
    .orderBy(
      sql`${jobRemovalTriedAt} asc nulls first`,
      asc(analysisCharges.createdAt),
    );
  const deadline = Date.now() + TIME_BUDGET_MS;
  let removed = 0;
  let failed = 0;
  for (const charge of pending) {
    // Bounds the calls made, not the jobs looked at.
    if (removed + failed >= limit || Date.now() >= deadline) break;
    if (!(await finishedWith(deps, charge))) continue;
    const mark = (values: Partial<AnalysisCharge>) =>
      deps.db
        .update(analysisCharges)
        .set(values)
        .where(eq(analysisCharges.id, charge.id));
    try {
      // Before the call, so that one cut off still goes to the back.
      await mark({ jobRemovalTriedAt: deps.now() });
      await deps.transcriber().remove(charge.providerJobId!);
      await mark({ jobRemovedAt: deps.now() });
      removed++;
    } catch (error) {
      logSafely("error", "Deleting a provider transcript failed", error);
      failed++;
    }
  }
  return { removed, failed };
}

/**
 * Tries at once to delete the provider's transcripts of takes just deleted,
 * found in the ledger. Never throws and doesn't wait long: the daily clean-up
 * gets whatever is left.
 */
export async function removeTranscriptsOfDeleted(
  db: Db,
  which: { takeIds: string[] } | { userId: string },
): Promise<void> {
  if ("takeIds" in which && which.takeIds.length === 0) return;
  const removal = removeTranscripts(
    { db, now: () => new Date(), transcriber: () => assemblyAiFromEnv() },
    which,
  ).catch((error: unknown) => {
    logSafely("error", "Deleting a provider transcript failed", error);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, DELETION_WAIT_MS);
  });
  await Promise.race([removal, waited]);
  clearTimeout(timer);
}
