// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { pingWorkflow } from "./ping";

const answer = (response: Response) => {
  const fetch = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// Without the compiler the directives do nothing, so these run as plain code.
describe("pingWorkflow", () => {
  it("asks the acoustic service at the given origin", async () => {
    vi.stubEnv("ACOUSTIC_URL", "");
    const fetch = answer(Response.json({ praat_version: "6.4.0" }));
    const result = await pingWorkflow("https://app.example.test");
    expect(result.praatVersion).toBe("6.4.0");
    expect(String(fetch.mock.calls[0]![0])).toBe(
      "https://app.example.test/acoustic/health/parselmouth",
    );
  });

  it("prefers the private service binding", async () => {
    vi.stubEnv("ACOUSTIC_URL", "http://acoustic.internal");
    const fetch = answer(Response.json({ praat_version: "6.4.0" }));
    await pingWorkflow("https://app.example.test");
    expect(String(fetch.mock.calls[0]![0])).toBe(
      "http://acoustic.internal/acoustic/health/parselmouth",
    );
  });

  it("fails when the service refuses", async () => {
    answer(new Response(null, { status: 401 }));
    await expect(pingWorkflow("https://app.example.test")).rejects.toThrow(
      "401",
    );
  });
});
