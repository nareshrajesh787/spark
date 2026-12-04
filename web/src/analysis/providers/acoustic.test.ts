// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { goodAcoustics } from "../testing";
import { acousticFromEnv } from "./acoustic";

const env = {
  ACOUSTIC_URL: "https://acoustic.internal/",
  ACOUSTIC_SECRET: "shh",
};
const AUDIO = "https://s.private.blob.vercel-storage.com/a.webm?sig=secret";

const answering = (status: number, body: unknown) =>
  vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    void url;
    void init;
    return Response.json(body, { status });
  });

describe("the acoustic service client", () => {
  it("sends the signed URL with the shared secret", async () => {
    const fetch = answering(200, goodAcoustics());

    expect(await acousticFromEnv(env, fetch)(AUDIO)).toEqual(goodAcoustics());

    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("https://acoustic.internal/acoustic/analyze");
    expect(init).toMatchObject({
      method: "POST",
      redirect: "error",
      headers: { authorization: "Bearer shh" },
      body: JSON.stringify({ url: AUDIO }),
    });
  });

  it.each([
    [400, { error: "bad-request" }, "rejected", false],
    [400, { error: "bad-url" }, "rejected", false],
    [401, {}, "rejected", false],
    [422, { error: "undecodable" }, "undecodable", false],
    [422, { error: "too-long" }, "too-long", false],
    [502, { error: "download-failed" }, "unavailable", true],
    [503, { error: "busy" }, "unavailable", true],
    [500, {}, "unavailable", true],
    [200, { durationMs: "long" }, "rejected", false],
  ])("reads %i %j", async (status, body, code, retryable) => {
    const error = await acousticFromEnv(
      env,
      answering(status, body),
    )(AUDIO).catch((e: unknown) => e as Error);

    expect(error).toMatchObject({ code, retryable });
    expect((error as Error).message).not.toContain("secret");
  });

  it("can try again after a network failure, without quoting it", async () => {
    const fetch = vi.fn(async () => {
      throw new Error(`could not reach ${AUDIO}`);
    });

    const error = await acousticFromEnv(
      env,
      fetch,
    )(AUDIO).catch((e: unknown) => e as Error);

    expect(error).toMatchObject({ code: "unavailable", retryable: true });
    expect(error).not.toHaveProperty("cause");
    expect((error as Error).message).not.toContain("secret");
  });

  it.each([
    "https://host.internal/_svc/acoustic",
    "https://host.internal/_svc/acoustic/",
  ])("keeps the path of a binding address (%s)", async (base) => {
    const asked: string[] = [];
    const listen = acousticFromEnv(
      { ACOUSTIC_URL: base, ACOUSTIC_SECRET: "s" },
      async (url) => {
        asked.push(String(url));
        return new Response(null, { status: 503 });
      },
    );

    await expect(listen("https://x.example/a")).rejects.toThrow();

    expect(asked).toEqual([
      "https://host.internal/_svc/acoustic/acoustic/analyze",
    ]);
  });

  it.each(["ACOUSTIC_URL", "ACOUSTIC_SECRET"])("needs %s", (name) => {
    expect(() => acousticFromEnv({ ...env, [name]: "" })).toThrow(name);
  });
});
