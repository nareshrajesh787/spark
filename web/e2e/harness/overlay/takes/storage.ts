// Stands in for `src/takes/storage.ts` in the end-to-end harness.
import { blobs } from "../blobs";
import { takePathname, userPrefix } from "@/takes/paths";
import type { ByteRange } from "@/takes/storage";

export { takePathname, userPrefix };
export type { ByteRange };
export const STORE_TIMEOUT_MS = 10_000;

export async function statBlob(pathname: string) {
  const found = blobs.get(pathname);
  if (!found) return null;
  const { bytes, contentType } = found;
  return { pathname, size: bytes.length, contentType, isPrivate: true };
}

export const SIGNED_URL_MS = 15 * 60_000;

/** Nothing outside the harness can read its files, so this leads nowhere. */
export async function signedReadUrl(pathname: string): Promise<string> {
  return `https://harness.invalid/${pathname}`;
}

export async function deleteBlobs(pathnames: string[]): Promise<void> {
  for (const pathname of pathnames) blobs.delete(pathname);
}

export async function deleteUserBlobs(userId: string): Promise<void> {
  const prefix = userPrefix(userId);
  await deleteBlobs([...blobs.keys()].filter((p) => p.startsWith(prefix)));
}

export async function streamBlob(
  pathname: string,
  { range }: { range?: ByteRange; signal?: AbortSignal } = {},
): Promise<ReadableStream<Uint8Array> | null> {
  const found = blobs.get(pathname);
  if (!found) return null;
  const { bytes } = found;
  return new Blob([
    range ? bytes.slice(range.start, range.end + 1) : bytes,
  ]).stream();
}
