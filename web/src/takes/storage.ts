// The private blob store. Server only. Blob URLs never leave this module's
// callers: browsers get audio through `/api/takes/[id]/audio`.
import { BlobNotFoundError, del, get, head } from "@vercel/blob";

export { takePathname, userPrefix } from "./paths";

const PRIVATE_HOST = ".private.blob.vercel-storage.com";

/** What the store holds at a pathname, or null when nothing is there. */
export async function statBlob(pathname: string) {
  try {
    const { size, contentType, url, pathname: found } = await head(pathname);
    return {
      pathname: found,
      size,
      contentType,
      isPrivate: new URL(url).hostname.endsWith(PRIVATE_HOST),
    };
  } catch (error) {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  }
}

export async function deleteBlobs(pathnames: string[]): Promise<void> {
  if (pathnames.length > 0) {
    await del(pathnames.length === 1 ? pathnames[0]! : pathnames);
  }
}

/** Inclusive byte positions. */
export type ByteRange = { start: number; end: number };

/**
 * A private blob's bytes, or just those of `range`; null when the blob is gone.
 * Throws if the store answers with bytes other than the ones asked for.
 */
export async function streamBlob(
  pathname: string,
  { range, signal }: { range?: ByteRange; signal?: AbortSignal } = {},
): Promise<ReadableStream<Uint8Array> | null> {
  // A compressed response would put the byte positions out.
  const headers: Record<string, string> = { "accept-encoding": "identity" };
  if (range) headers.range = `bytes=${range.start}-${range.end}`;
  const result = await get(pathname, {
    access: "private",
    headers,
    abortSignal: signal,
  });
  if (!result || result.statusCode !== 200) return null;
  if (!range) return result.stream;

  // `get` reports a partial response as 200 too; only this header tells.
  const served = result.headers.get("content-range");
  // The whole file came back, so cut the range out here.
  if (!served) return slice(result.stream, range);
  if (!served.startsWith(`bytes ${range.start}-${range.end}/`)) {
    await result.stream.cancel();
    throw new Error("The blob store answered with another range");
  }
  return result.stream;
}

function slice(
  source: ReadableStream<Uint8Array>,
  { start, end }: ByteRange,
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  let skip = start;
  let remaining = end - start + 1;
  return new ReadableStream({
    async pull(controller) {
      while (remaining > 0) {
        const { done, value } = await reader.read();
        if (done) throw new Error("The blob ended early");
        if (value.length <= skip) {
          skip -= value.length;
          continue;
        }
        const chunk = value.subarray(skip, skip + remaining);
        skip = 0;
        remaining -= chunk.length;
        controller.enqueue(chunk);
        if (remaining > 0) return;
      }
      controller.close();
      await reader.cancel();
    },
    cancel: (reason) => reader.cancel(reason),
  });
}
