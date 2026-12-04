// @vitest-environment node
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { describe, expect, it, vi } from "vitest";
import nextConfig from "../../next.config";

// The wrapper compiles workflows; the config inside it is what is under test.
vi.mock("workflow/next", () => ({
  withWorkflow: (config: unknown) => config,
}));

describe("response headers", () => {
  it.each([
    "/",
    "/sign-in",
    "/talks/new",
    "/talks/0b6f3c1e-1111-4222-8333-944444444444",
    "/api/takes/1/audio",
  ])("protect %s", async (path) => {
    const { headers } = await unstable_getResponseFromNextConfig({
      url: `https://spark.example.test${path}`,
      nextConfig,
    });
    expect(headers.get("content-security-policy")).toBe(
      "frame-ancestors 'none'",
    );
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("referrer-policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    // Recording needs the microphone; nothing needs the others.
    expect(headers.get("permissions-policy")).toBe(
      "microphone=(self), camera=(), geolocation=()",
    );
  });
});
