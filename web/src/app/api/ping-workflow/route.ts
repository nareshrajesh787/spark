import { start } from "workflow/api";
import { logSafely } from "@/auth/log";
import { isScheduler } from "@/cron/is-scheduler";
import { pingWorkflow } from "@/workflows/ping";

/**
 * Starts the platform smoke test. Runs use up the monthly allowance, so only a
 * holder of `CRON_SECRET` may start one.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isScheduler(request)) return new Response(null, { status: 401 });
  try {
    const run = await start(pingWorkflow, [new URL(request.url).origin]);
    return Response.json({ runId: run.runId });
  } catch (error) {
    logSafely("error", "Starting the ping workflow failed", error);
    return new Response(null, { status: 500 });
  }
}
