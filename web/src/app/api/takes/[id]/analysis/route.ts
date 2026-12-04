import { analysisEnabled } from "@/analysis/enabled";
import { getAnalysis } from "@/analysis/repo";
import { logSafely } from "@/auth/log";
import { currentUser } from "@/auth/session";
import { getDb } from "@/db/client";
import { getTake } from "@/takes/repo";

const PRIVATE_HEADERS = { "cache-control": "private, no-store" };

const empty = (status: number) =>
  new Response(null, { status, headers: PRIVATE_HEADERS });

/** How far the analysis of the owner's take has got, polled by the talk page. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  // Switched off, nothing about analysis is there to be found.
  if (!analysisEnabled(process.env)) return empty(404);
  try {
    // Behind a screen that may hold an unsaved recording: no cookie changes.
    const user = await currentUser(request.headers, { keepCookies: true });
    if (!user) return empty(401);
    const db = getDb();
    const take = await getTake(db, user.id, (await params).id);
    // Another user's take is indistinguishable from one that doesn't exist.
    if (!take) return empty(404);
    const analysis = await getAnalysis(db, user.id, take.id);
    return Response.json({ analysis }, { headers: PRIVATE_HEADERS });
  } catch (error) {
    // The name only: a database error can quote the transcript.
    logSafely("error", "Reading the analysis failed", error);
    return empty(500);
  }
}
