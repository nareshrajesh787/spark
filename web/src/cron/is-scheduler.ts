// Server only.
import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Whether the caller holds `CRON_SECRET`. No one does while it is unset. */
export function isScheduler(request: Request) {
  const given = request.headers.get("authorization") ?? "";
  const secret = process.env.CRON_SECRET;
  return !!secret && timingSafeEqual(digest(given), digest(`Bearer ${secret}`));
}
