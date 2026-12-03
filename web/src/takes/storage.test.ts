// @vitest-environment node
import { del, get, head, list } from "@vercel/blob";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteBlobs,
  deleteUserBlobs,
  statBlob,
  STORE_TIMEOUT_MS,
  streamBlob,
} from "./storage";

vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  head: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
  list: vi.fn(),
}));

describe("blob store calls during an outage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
  });

  afterEach(() => vi.useRealTimers());

  /** A call that never answers, and ignores being aborted. */
  const hang = () => new Promise<never>(() => {});

  const signalOf = (mock: unknown) =>
    (
      vi.mocked(mock as typeof head).mock.calls[0]![1] as {
        abortSignal: AbortSignal;
      }
    ).abortSignal;

  it.each([
    ["head", head, () => statBlob("users/a/x.webm")],
    ["del", del, () => deleteBlobs(["users/a/x.webm"])],
    ["get", get, () => streamBlob("users/a/x.webm")],
    ["list", list, () => deleteUserBlobs("a")],
  ])("gives up on %s after the timeout", async (name, mock, call) => {
    vi.mocked(mock as typeof head).mockImplementation(hang);
    const outcome = expect(call()).rejects.toThrow("didn't answer");

    await vi.advanceTimersByTimeAsync(STORE_TIMEOUT_MS);

    await outcome;
    // The SDK stops retrying only for an `AbortError`.
    // `list` takes its options first; the others take a pathname first.
    const signal =
      name === "list"
        ? vi.mocked(list).mock.calls[0]![0]!.abortSignal!
        : signalOf(mock);
    expect(signal.reason.name).toBe("AbortError");
  });

  it("waits no longer than ten seconds", () => {
    expect(STORE_TIMEOUT_MS).toBe(10_000);
  });

  it("doesn't cut off audio that has started arriving", async () => {
    const stream = new Blob(["audio"]).stream();
    vi.mocked(get).mockResolvedValue({ statusCode: 200, stream } as never);
    const request = new AbortController();

    await streamBlob("users/a/x.webm", { signal: request.signal });
    await vi.advanceTimersByTimeAsync(STORE_TIMEOUT_MS * 2);

    expect(signalOf(get).aborted).toBe(false);
    // But the listener going away still stops it.
    request.abort();
    expect(signalOf(get).aborted).toBe(true);
  });

  it("doesn't start for a request that is already gone", async () => {
    vi.mocked(get).mockImplementation(hang);
    const outcome = expect(
      streamBlob("users/a/x.webm", { signal: AbortSignal.abort() }),
    ).rejects.toThrow();

    await vi.advanceTimersByTimeAsync(STORE_TIMEOUT_MS);

    await outcome;
    expect(signalOf(get).aborted).toBe(true);
  });
});

describe("deleting many blobs", () => {
  beforeEach(() => vi.resetAllMocks());

  const page = (pathnames: string[], cursor?: string) =>
    ({
      blobs: pathnames.map((pathname) => ({ pathname })),
      hasMore: cursor !== undefined,
      cursor,
    }) as never;

  it("deletes in batches", async () => {
    const pathnames = Array.from({ length: 250 }, (_, i) => `users/a/${i}`);

    await deleteBlobs(pathnames);

    const batches = vi.mocked(del).mock.calls.map(([batch]) => batch);
    expect(batches.map((batch) => [batch].flat().length)).toEqual([
      100, 100, 50,
    ]);
    expect(batches.flat()).toEqual(pathnames);
  });

  it("lists only the user's folder, following every page", async () => {
    vi.mocked(list)
      .mockResolvedValueOnce(page(["users/a/1", "users/a/2"], "next"))
      .mockResolvedValueOnce(page(["users/a/3"]))
      .mockResolvedValueOnce(page([]));

    await deleteUserBlobs("a");

    expect(
      vi.mocked(list).mock.calls.map(([options]) => options),
    ).toMatchObject([
      { prefix: "users/a/", cursor: undefined },
      { prefix: "users/a/", cursor: "next" },
      // And once more from the start, to see that nothing is left.
      { prefix: "users/a/", cursor: undefined },
    ]);
    expect(vi.mocked(del).mock.calls.flatMap(([batch]) => batch)).toEqual([
      "users/a/1",
      "users/a/2",
      "users/a/3",
    ]);
  });

  it("gives up, and says so, if the folder never empties", async () => {
    vi.mocked(list).mockResolvedValue(page(["users/a/1"]));

    await expect(deleteUserBlobs("a")).rejects.toThrow("still holds files");
    expect(vi.mocked(del).mock.calls.length).toBeLessThanOrEqual(20);
  });

  it("refuses a user id that could name another folder", async () => {
    await expect(deleteUserBlobs("")).rejects.toThrow("Unusable user id");
    await expect(deleteUserBlobs("a/..")).rejects.toThrow("Unusable user id");
    expect(list).not.toHaveBeenCalled();
  });

  it("deletes nothing if the store lists outside the folder", async () => {
    vi.mocked(list).mockResolvedValue(page(["users/a/1", "users/b/1"]));

    await expect(deleteUserBlobs("a")).rejects.toThrow("outside");
    expect(del).not.toHaveBeenCalled();
  });

  it("fails rather than stop early when a next page has no cursor", async () => {
    vi.mocked(list).mockResolvedValue({ blobs: [], hasMore: true } as never);

    await expect(deleteUserBlobs("a")).rejects.toThrow("cursor");
  });
});
