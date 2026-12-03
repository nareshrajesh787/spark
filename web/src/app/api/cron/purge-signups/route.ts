import { createHash, timingSafeEqual } from "node:crypto";
import {
  purgeAbandonedSignUps,
  sweepDeletedAccounts,
} from "@/account/delete-account";
import { logSafely } from "@/auth/log";
import { getDb } from "@/db/client";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Whether the caller holds `CRON_SECRET`. No one does while it is unset. */
function isScheduler(request: Request) {
  const given = request.headers.get("authorization") ?? "";
  const secret = process.env.CRON_SECRET;
  return !!secret && timingSafeEqual(digest(given), digest(`Bearer ${secret}`));
}

/**
 * The daily clean-up, run by Vercel Cron (see `vercel.json`): purges abandoned
 * sign-ups and sweeps up after deleted accounts. Either runs if the other fails.
 */
export async function GET(request: Request): Promise<Response> {
  if (!isScheduler(request)) return new Response(null, { status: 401 });
  const db = getDb();
  const now = new Date();
  const [purge, sweep] = await Promise.allSettled([
    purgeAbandonedSignUps(db, now),
    sweepDeletedAccounts(db, now),
  ]);
  if (purge.status === "rejected") {
    logSafely("error", "Purging abandoned sign-ups failed", purge.reason);
  }
  if (sweep.status === "rejected") {
    logSafely("error", "Sweeping deleted accounts failed", sweep.reason);
  }
  if (purge.status === "rejected" || sweep.status === "rejected") {
    return new Response(null, { status: 500 });
  }
  return Response.json(
    { purged: purge.value, ...sweep.value },
    // So a sweep that failed shows up as a failed run.
    { status: sweep.value.failed ? 500 : 200 },
  );
}
