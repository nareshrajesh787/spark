// The private blob store. Server only. Blob URLs never leave this module's
// callers: browsers get audio through `/api/takes/[id]/audio`.
import {
  BlobNotFoundError,
  del,
  get,
  head,
  issueSignedToken,
  list,
  presignUrl,
} from "@vercel/blob";
import { takePathname, userPrefix } from "./paths";

export { takePathname, userPrefix };

const PRIVATE_HOST = ".private.blob.vercel-storage.com";

/** Pathnames per delete call, so each call fits well inside the deadline. */
const DELETE_BATCH = 100;

/** Times a folder is gone through before giving up on emptying it. */
const MAX_SWEEPS = 10;

/** Longest wait for the store to answer. */
export const STORE_TIMEOUT_MS = 10_000;

/**
 * A store call with a deadline. The SDK retries failures up to ten times with
 * growing pauses and takes no option for fewer, so the call is both aborted,
 * which ends the retries, and no longer waited for.
 */
async function withDeadline<T>(
  call: (abortSignal: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  // No reason given: the SDK stops retrying only for an `AbortError`.
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  // Left in place afterwards, so it can still stop a download.
  else signal?.addEventListener("abort", abort, { once: true });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      abort();
      reject(new Error("The blob store didn't answer in time"));
    }, STORE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([call(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** What the store holds at a pathname, or null when nothing is there. */
export async function statBlob(pathname: string) {
  try {
    const {
      size,
      contentType,
      url,
      pathname: found,
    } = await withDeadline((abortSignal) => head(pathname, { abortSignal }));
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

/** How long a signed address can be used to read a recording. */
export const SIGNED_URL_MS = 15 * 60_000;

/**
 * An address that reads one recording, for the acoustic service and the speech
 * provider. It needs no credential, so it is never stored, logged or sent to a
 * browser.
 */
export async function signedReadUrl(pathname: string): Promise<string> {
  const validUntil = Date.now() + SIGNED_URL_MS;
  const token = await withDeadline((abortSignal) =>
    issueSignedToken({
      pathname,
      operations: ["get"],
      validUntil,
      abortSignal,
    }),
  );
  const { presignedUrl } = await presignUrl(token, {
    operation: "get",
    pathname,
    validUntil,
    access: "private",
  });
  return presignedUrl;
}

/** Throws at the first failure; deleting the same pathnames again is safe. */
export async function deleteBlobs(pathnames: string[]): Promise<void> {
  for (let from = 0; from < pathnames.length; from += DELETE_BATCH) {
    const batch = pathnames.slice(from, from + DELETE_BATCH);
    const target = batch.length === 1 ? batch[0]! : batch;
    await withDeadline((abortSignal) => del(target, { abortSignal }));
  }
}

/**
 * Deletes everything in the user's folder, including uploads that never became
 * takes. Returns only once a listing from the start comes back empty: deleting
 * while paging may make the store's cursor skip files, so the folder is gone
 * through again until none are left. After a failure, calling it again carries
 * on.
 */
export async function deleteUserBlobs(userId: string): Promise<void> {
  const prefix = userPrefix(userId);
  const listFrom = (cursor?: string) =>
    withDeadline((abortSignal) => list({ prefix, cursor, abortSignal }));

  for (let sweep = 0; ; sweep++) {
    let page = await listFrom();
    if (page.blobs.length === 0 && !page.hasMore) return;
    if (sweep === MAX_SWEEPS) {
      throw new Error("The folder still holds files after repeated deletion");
    }
    for (;;) {
      const pathnames = page.blobs.map((blob) => blob.pathname);
      if (!pathnames.every((pathname) => pathname.startsWith(prefix))) {
        throw new Error("The blob store listed files outside the folder");
      }
      await deleteBlobs(pathnames);
      if (!page.hasMore) break;
      if (!page.cursor) {
        throw new Error("The blob store gave no cursor for the next page");
      }
      page = await listFrom(page.cursor);
    }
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
  // The deadline covers the wait for a response, not the download after it.
  const result = await withDeadline(
    (abortSignal) => get(pathname, { access: "private", headers, abortSignal }),
    signal,
  );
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
