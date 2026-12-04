// Deleting transcripts at the speech provider. Server only. The ledger, which
// outlives takes and accounts, is what remembers each job until it is deleted.
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { logSafely } from "@/auth/log";
import type { Db } from "@/db/client";
import { analyses, analysisCharges, type AnalysisCharge } from "@/db/schema";
import type { Transcriber } from "./providers/transcriber";

/** Deleting stops here, well inside the function's limit; the rest waits. */
const TIME_BUDGET_MS = 120_000;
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

/**
 * Deletes the provider's copy of every transcript no longer needed, among one
 * analysis's jobs or, without `analysisId`, the oldest of all. A failure is
 * logged and left for the next clean-up.
 */
export async function removeTranscripts(
  deps: Deps,
  { analysisId, limit = 50 }: { analysisId?: string; limit?: number } = {},
): Promise<{ removed: number; failed: number }> {
  const pending = await deps.db
    .select()
    .from(analysisCharges)
    .where(
      and(
        isNotNull(analysisCharges.providerJobId),
        isNull(analysisCharges.jobRemovedAt),
        analysisId ? eq(analysisCharges.analysisId, analysisId) : undefined,
      ),
    )
    .orderBy(asc(analysisCharges.createdAt));
  const deadline = Date.now() + TIME_BUDGET_MS;
  let removed = 0;
  let failed = 0;
  for (const charge of pending) {
    // Bounds the calls made, not the jobs looked at.
    if (removed + failed >= limit || Date.now() >= deadline) break;
    if (!(await finishedWith(deps, charge))) continue;
    try {
      await deps.transcriber().remove(charge.providerJobId!);
      await deps.db
        .update(analysisCharges)
        .set({ jobRemovedAt: deps.now() })
        .where(eq(analysisCharges.id, charge.id));
      removed++;
    } catch (error) {
      logSafely("error", "Deleting a provider transcript failed", error);
      failed++;
    }
  }
  return { removed, failed };
}
