// Shared helpers for the auth tests.
import type { Db } from "@/db/client";
import { createAuth, type AuthConfig } from "./auth";

export const BASE_URL = "http://localhost:3000";
export const TODAY = new Date("2026-12-02T12:00:00Z");

export const testAuth = (db: Db, config: Partial<AuthConfig> = {}) =>
  createAuth({
    db,
    secret: "test-secret-Zq3v9Lm2Xk7Rt5Wp8Hs4Nd6Bf1Gj0Yc",
    baseURL: BASE_URL,
    now: () => TODAY,
    ...config,
  });

/** The `cookie` request header that a response's `set-cookie`s amount to. */
export const cookieFrom = (headers: Headers) =>
  headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");

/** A same-origin POST straight to the auth API, as a browser or script would. */
export const post = (path: string, body: unknown, cookie = "") =>
  new Request(`${BASE_URL}/api/auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE_URL, cookie },
    body: JSON.stringify(body),
  });

export const signUpBody = (overrides: object = {}) => ({
  name: "Sam",
  email: "sam@example.test",
  password: "correct-horse-battery",
  birthDate: "2000-05-17",
  ...overrides,
});
