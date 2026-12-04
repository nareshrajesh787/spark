import { logSafely } from "@/auth/log";
import { currentUser } from "@/auth/session";
import { getDb } from "@/db/client";
import { isUnderUserPrefix } from "@/takes/paths";
import { parseRange } from "@/takes/range";
import { getTake, type Take } from "@/takes/repo";
import { statBlob, streamBlob } from "@/takes/storage";

const PRIVATE_HEADERS = {
  // Nothing is kept by a shared cache, or on disk after the take is deleted.
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
};

const empty = (status: number, headers: Record<string, string> = {}) =>
  new Response(null, { status, headers: { ...PRIVATE_HEADERS, ...headers } });

/** The take's audio, with `Range` support for seeking and for Safari. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  let take: Take | null;
  try {
    const user = await currentUser(request.headers);
    if (!user) return empty(401);
    take = await getTake(getDb(), user.id, (await params).id);
    // Another user's take is indistinguishable from one that doesn't exist.
    if (!take || !isUnderUserPrefix(user.id, take.blobPathname)) {
      return empty(404);
    }
  } catch (error) {
    logSafely("error", "Take lookup failed", error);
    return empty(500);
  }

  try {
    const blob = await statBlob(take.blobPathname);
    if (!blob) return empty(404);

    const range = parseRange(request.headers.get("range"), blob.size);
    if (range === "unsatisfiable") {
      return empty(416, { "content-range": `bytes */${blob.size}` });
    }
    const headers: Record<string, string> = {
      ...PRIVATE_HEADERS,
      "content-type": take.mimeType,
      "content-disposition": "inline",
      "accept-ranges": "bytes",
      "content-length": String(range ? range.end - range.start + 1 : blob.size),
    };
    if (range) {
      headers["content-range"] =
        `bytes ${range.start}-${range.end}/${blob.size}`;
    }
    const status = range ? 206 : 200;
    // Next.js answers HEAD with this handler; don't fetch audio to discard it.
    if (request.method === "HEAD")
      return new Response(null, { status, headers });

    const stream = await streamBlob(take.blobPathname, {
      range: range ?? undefined,
      signal: request.signal,
    });
    if (!stream) return empty(404);
    return new Response(stream, { status, headers });
  } catch (error) {
    // The name only: a store error's message can quote the pathname.
    logSafely("error", "Take audio failed", error);
    return empty(502);
  }
}
