// An in-memory stand-in for the private blob store. Tests only.
import { BlobNotFoundError } from "@vercel/blob";
import type { Db } from "@/db/client";
import { uploadGrants, user } from "@/db/schema";
import { MAX_TAKE_BYTES } from "./limits";
import { takePathname } from "./paths";

export const TAKE_ID = "11111111-1111-4111-8111-111111111111";
export const OTHER_TAKE_ID = "22222222-2222-4222-8222-222222222222";

export const STORE_URL = "https://teststore.private.blob.vercel-storage.com";

type Stored = { bytes: Uint8Array; contentType: string; size?: number };

export function fakeBlobStore() {
  const blobs = new Map<string, Stored>();
  const options = {
    honoursRange: true,
    pageSize: 1000,
    /** Pages by position instead, so deleting between pages skips some. */
    offsetCursors: false,
  };

  const metadata = (pathname: string, stored: Stored) => ({
    pathname,
    url: `${STORE_URL}/${pathname}`,
    contentType: stored.contentType,
    size: stored.size ?? stored.bytes.length,
  });

  return {
    blobs,
    options,
    put(
      pathname: string,
      contentType = "audio/webm",
      bytes = new TextEncoder().encode("0123456789"),
    ) {
      blobs.set(pathname, { bytes, contentType });
    },
    /** A blob that reports more bytes than are worth allocating. */
    putOversize(pathname: string, contentType = "audio/webm") {
      blobs.set(pathname, {
        bytes: new Uint8Array(),
        contentType,
        size: MAX_TAKE_BYTES + 1,
      });
    },
    head: async (pathname: string) => {
      const stored = blobs.get(pathname);
      if (!stored) throw new BlobNotFoundError();
      return metadata(pathname, stored);
    },
    get: async (pathname: string, request?: { headers?: HeadersInit }) => {
      const stored = blobs.get(pathname);
      if (!stored) return null;
      const range = new Headers(request?.headers).get("range");
      const match = options.honoursRange && range?.match(/^bytes=(\d+)-(\d+)$/);
      const headers = new Headers();
      let bytes = stored.bytes;
      if (match) {
        const [start, end] = [Number(match[1]), Number(match[2])];
        bytes = stored.bytes.slice(start, end + 1);
        headers.set(
          "content-range",
          `bytes ${start}-${end}/${stored.bytes.length}`,
        );
      }
      return {
        statusCode: 200 as const,
        headers,
        stream: new Blob([bytes.slice()]).stream(),
        blob: metadata(pathname, stored),
      };
    },
    /** Pages by pathname by default, so deleting between pages skips nothing. */
    list: async ({
      prefix = "",
      cursor = "",
    }: { prefix?: string; cursor?: string } = {}) => {
      const offset = options.offsetCursors ? Number(cursor) : 0;
      const after = options.offsetCursors ? "" : cursor;
      const found = [...blobs]
        .filter(([path]) => path.startsWith(prefix) && path > after)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .slice(offset);
      const page = found.slice(0, options.pageSize);
      const hasMore = found.length > page.length;
      const next = options.offsetCursors
        ? String(offset + page.length)
        : page.at(-1)?.[0];
      return {
        blobs: page.map(([path, stored]) => metadata(path, stored)),
        hasMore,
        cursor: hasMore ? next : undefined,
      };
    },
    del: async (pathname: string | string[]) => {
      for (const path of [pathname].flat()) blobs.delete(path);
    },
  };
}

export type FakeBlobStore = ReturnType<typeof fakeBlobStore>;

export const seedUsers = (db: Db, ...ids: string[]) =>
  db
    .insert(user)
    .values(ids.map((id) => ({ id, name: id, email: `${id}@example.test` })));

/** The pending grant that comes with an upload token. */
export const grantUpload = (db: Db, userId: string, overrides: object = {}) =>
  db.insert(uploadGrants).values({
    pathname: takePathname(userId, TAKE_ID, "audio/webm"),
    userId,
    bytes: 5000,
    state: "pending",
    ...overrides,
  });

/** Valid `createTake` input for a take that belongs to no talk. */
export const takeInput = (userId: string, overrides: object = {}) => {
  const input = {
    takeId: TAKE_ID,
    talkId: null as string | null,
    kind: "practice" as "talk" | "practice" | "onboarding",
    blobPathname: takePathname(userId, TAKE_ID, "audio/webm"),
    mimeType: "audio/webm",
    durationMs: 5000,
    promptId: undefined as string | undefined,
    ...overrides,
  };
  // A practice take with no talk is a session, which has a prompt.
  if (
    !("promptId" in overrides) &&
    input.kind === "practice" &&
    input.talkId === null
  ) {
    input.promptId = "impromptu-advice";
  }
  return input;
};
