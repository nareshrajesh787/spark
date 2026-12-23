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
  it.each([
    "/dashboard",
    "/talks",
    "/talks/new",
    "/talks/abc/takes",
    "/progress",
    "/practice",
    "/welcome",
    "/settings",
  ])("covers %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true);
  });

  it("covers the landing page", () => {
    expect(unstable_doesMiddlewareMatch({ config, url: "/" })).toBe(true);
  });

  it("shows the landing page to a visitor with no session cookie", () => {
    expect(visit("/").headers.get("location")).toBeNull();
  });

  it.each(["better-auth.session_token", "__Secure-better-auth.session_token"])(
    "sends a visitor with a %s cookie from / to their dashboard",
    (name) => {
      expect(visit("/", `${name}=abc`).headers.get("location")).toBe(
        "http://localhost:3000/dashboard",
      );
    },
  );

  it.each([
    "/sign-in",
    "/sign-up",
    "/birth-date",
    "/api/auth/ok",
    "/opengraph-image",
    "/icon",
    "/robots.txt",
    "/sitemap.xml",
  ])("leaves %s alone", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false);
  });

  it.each(["/talks", "/dashboard"])(
    "redirects %s to /sign-in without a session cookie",
    (path) => {
      expect(visit(path).headers.get("location")).toBe(
        "http://localhost:3000/sign-in",
      );
    },
  );

  it.each(["better-auth.session_token", "__Secure-better-auth.session_token"])(
    "lets a request with a %s cookie through to the real check",
    (name) => {
      expect(visit("/talks", `${name}=abc`).headers.get("location")).toBeNull();
    },
  );

  const submit = (headers: Record<string, string>, method = "POST") =>
    proxy(
      new NextRequest("http://localhost:3000/talks/abc", { method, headers }),
    ).headers.get("location");

  // Each action checks the session itself, and some must answer a signed-out
  // caller: a redirect would throw away the page's unsaved recording.
  it("leaves a server action to its own check", () => {
    expect(submit({ "next-action": "abc123" })).toBeNull();
  });

  it.each([
    ["a plain form post", {}, "POST"],
    ["a page request claiming to be an action", { "next-action": "a" }, "GET"],
  ])("still redirects %s", (_, headers, method) => {
    expect(submit(headers as Record<string, string>, method)).toBe(
      "http://localhost:3000/sign-in",
    );
  });
});
