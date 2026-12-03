import { createHash, timingSafeEqual } from "node:crypto";
import { purgeAbandonedSignUps } from "@/account/delete-account";
import { logSafely } from "@/auth/log";
import { getDb } from "@/db/client";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Whether the caller holds `CRON_SECRET`. No one does while it is unset. */
function isScheduler(request: Request) {
  const given = request.headers.get("authorization") ?? "";
  const secret = process.env.CRON_SECRET;
  return !!secret && timingSafeEqual(digest(given), digest(`Bearer ${secret}`));
}

/** Run daily by Vercel Cron (see `vercel.json`). */
export async function GET(request: Request): Promise<Response> {
  if (!isScheduler(request)) return new Response(null, { status: 401 });
  try {
    const purged = await purgeAbandonedSignUps(getDb(), new Date());
    return Response.json({ purged });
  } catch (error) {
    logSafely("error", "Purging abandoned sign-ups failed", error);
    return new Response(null, { status: 500 });
  }
}
