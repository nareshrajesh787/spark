import {
  purgeAbandonedSignUps,
  sweepDeletedAccounts,
} from "@/account/delete-account";
import { cleanUpAnalyses } from "@/analysis/cleanup";
import { assemblyAiFromEnv } from "@/analysis/providers/assemblyai";
import { logSafely } from "@/auth/log";
import { isScheduler } from "@/cron/is-scheduler";
import { getDb } from "@/db/client";
import { reclaimExpiredUploads } from "@/takes/quota";

/**
 * The daily clean-up, run by Vercel Cron (see `vercel.json`): purges abandoned
 * sign-ups, sweeps up after deleted accounts, reclaims expired uploads and
 * finishes off analyses, deleting transcripts left at the speech provider. Each
 * runs even if the others fail.
 */
export async function GET(request: Request): Promise<Response> {
  if (!isScheduler(request)) return new Response(null, { status: 401 });
  const db = getDb();
  const now = new Date();
  const [purge, sweep, reclaim, analyses] = await Promise.allSettled([
    purgeAbandonedSignUps(db, now),
    sweepDeletedAccounts(db, now),
    reclaimExpiredUploads(db, now),
    cleanUpAnalyses({
      db,
      now: () => now,
      transcriber: () => assemblyAiFromEnv(),
    }),
  ]);
  if (purge.status === "rejected") {
    logSafely("error", "Purging abandoned sign-ups failed", purge.reason);
  }
  if (sweep.status === "rejected") {
    logSafely("error", "Sweeping deleted accounts failed", sweep.reason);
  }
  if (reclaim.status === "rejected") {
    logSafely("error", "Reclaiming expired uploads failed", reclaim.reason);
  }
  if (analyses.status === "rejected") {
    logSafely("error", "Cleaning up analyses failed", analyses.reason);
  }
  if (
    purge.status === "rejected" ||
    sweep.status === "rejected" ||
    reclaim.status === "rejected" ||
    analyses.status === "rejected"
  ) {
    return new Response(null, { status: 500 });
  }
  const { reclaimed, failed: unreclaimed } = reclaim.value;
  const { transcriptsFailed } = analyses.value;
  return Response.json(
    {
      purged: purge.value,
      ...sweep.value,
      reclaimed,
      unreclaimed,
      ...analyses.value,
    },
    // So work left undone shows up as a failed run.
    {
      status:
        sweep.value.failed || unreclaimed || transcriptsFailed ? 500 : 200,
    },
  );
}
