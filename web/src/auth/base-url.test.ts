import { describe, expect, it } from "vitest";
import { authBaseURL } from "./base-url";

const VERCEL_URL = "spark-abc123-team.vercel.app";

describe("authBaseURL", () => {
  it("uses BETTER_AUTH_URL when set, even on a preview", () => {
    expect(
      authBaseURL({
        BETTER_AUTH_URL: "https://spark.example.com",
        VERCEL_ENV: "preview",
        VERCEL_URL,
      }),
    ).toBe("https://spark.example.com");
  });

  it("derives it from VERCEL_URL on a preview that doesn't set it", () => {
    expect(
      authBaseURL({ BETTER_AUTH_URL: "", VERCEL_ENV: "preview", VERCEL_URL }),
    ).toBe(`https://${VERCEL_URL}`);
  });

  it.each(["production", "development", undefined])(
    "derives nothing when VERCEL_ENV is %s",
    (VERCEL_ENV) => {
      expect(authBaseURL({ VERCEL_ENV, VERCEL_URL })).toBeUndefined();
    },
  );

  it("derives nothing on a preview without VERCEL_URL", () => {
    expect(authBaseURL({ VERCEL_ENV: "preview" })).toBeUndefined();
  });
});
