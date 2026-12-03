// @vitest-environment node
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "./proxy";

const visit = (path: string, cookie = "") =>
  proxy(
    new NextRequest(`http://localhost:3000${path}`, { headers: { cookie } }),
  );

describe("proxy", () => {
  it.each(["/talks", "/talks/new", "/talks/abc/takes", "/settings"])(
    "covers %s",
    (url) => {
      expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true);
    },
  );

  it.each(["/", "/sign-in", "/sign-up", "/birth-date", "/api/auth/ok"])(
    "leaves %s alone",
    (url) => {
      expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false);
    },
  );

  it("redirects to /sign-in without a session cookie", () => {
    expect(visit("/talks").headers.get("location")).toBe(
      "http://localhost:3000/sign-in",
    );
  });

  it.each(["better-auth.session_token", "__Secure-better-auth.session_token"])(
    "lets a request with a %s cookie through to the real check",
    (name) => {
      expect(visit("/talks", `${name}=abc`).headers.get("location")).toBeNull();
    },
  );
});
