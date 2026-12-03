import {
  purgeAbandonedSignUps,
  sweepDeletedAccounts,
} from "@/account/delete-account";
import { logSafely } from "@/auth/log";
import { isScheduler } from "@/cron/is-scheduler";
import { getDb } from "@/db/client";
import { reclaimExpiredUploads } from "@/takes/quota";

/**
 * The daily clean-up, run by Vercel Cron (see `vercel.json`): purges abandoned
 * sign-ups, sweeps up after deleted accounts and reclaims expired uploads. Each
 * runs even if the others fail.
 */
export async function GET(request: Request): Promise<Response> {
  if (!isScheduler(request)) return new Response(null, { status: 401 });
  const db = getDb();
  const now = new Date();
  const [purge, sweep, reclaim] = await Promise.allSettled([
    purgeAbandonedSignUps(db, now),
    sweepDeletedAccounts(db, now),
    reclaimExpiredUploads(db, now),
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
  if (
    purge.status === "rejected" ||
    sweep.status === "rejected" ||
    reclaim.status === "rejected"
  ) {
    return new Response(null, { status: 500 });
  }
  const { reclaimed, failed: unreclaimed } = reclaim.value;
  return Response.json(
    { purged: purge.value, ...sweep.value, reclaimed, unreclaimed },
    // So work left undone shows up as a failed run.
    { status: sweep.value.failed || unreclaimed ? 500 : 200 },
  );
}
