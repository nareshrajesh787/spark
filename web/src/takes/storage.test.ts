// @vitest-environment node
import { del, get, head } from "@vercel/blob";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteBlobs, statBlob, STORE_TIMEOUT_MS, streamBlob } from "./storage";

vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  head: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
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
  ])("gives up on %s after the timeout", async (_name, mock, call) => {
    vi.mocked(mock as typeof head).mockImplementation(hang);
    const outcome = expect(call()).rejects.toThrow("didn't answer");

    await vi.advanceTimersByTimeAsync(STORE_TIMEOUT_MS);

    await outcome;
    // The SDK stops retrying only for an `AbortError`.
    expect(signalOf(mock).reason.name).toBe("AbortError");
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
