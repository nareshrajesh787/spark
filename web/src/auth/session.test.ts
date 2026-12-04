// @vitest-environment node
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import { session, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import type { Auth } from "./auth";
import { captureConsole } from "./console-testing";
import { currentUser, requireUser } from "./session";
import { cookieFrom, post, signUpBody, testAuth } from "./testing";

const request = vi.hoisted(() => ({ cookie: "", auth: undefined as unknown }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: request.cookie }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
/** Fixes the date, leaving timers alone. Set before signing in. */
const freezeDate = (now: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
};

vi.mock("./auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./auth")>()),
  getAuth: () => request.auth,
}));

describe("requireUser", () => {
  let db: Db;
  let auth: Auth;

  beforeEach(async () => {
    db = await createTestDb();
    auth = testAuth(db);
    request.auth = auth;
    request.cookie = "";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const signUp = async () => {
    const response = await auth.handler(post("/sign-up/email", signUpBody()));
    request.cookie = cookieFrom(response.headers);
  };

  it("redirects a signed-out visitor to /sign-in", async () => {
    await expect(requireUser()).rejects.toThrow("redirect:/sign-in");
  });

  it("redirects a forged session cookie to /sign-in", async () => {
    request.cookie = "better-auth.session_token=made-up.signature";

    await expect(requireUser()).rejects.toThrow("redirect:/sign-in");
  });

  it("returns only the id, email and name", async () => {
    await signUp();
    const [row] = await db.select().from(user);

    expect(await requireUser()).toStrictEqual({
      id: row!.id,
      email: "sam@example.test",
      name: "Sam",
    });
  });

  it("sends a user with no birth date to the date-of-birth step", async () => {
    await signUp();
    await db.update(user).set({ birthDate: null });

    await expect(requireUser()).rejects.toThrow("redirect:/birth-date");
  });

  it.each([
    ["2009-01-15", "turns 18 today"],
    ["1990-05-05", "is long past it"],
  ])("lets in someone born %s, who %s", async (birthDate) => {
    freezeDate("2027-01-15T00:00:00Z");
    await signUp();
    await db.update(user).set({ birthDate });

    await expect(requireUser()).resolves.toMatchObject({ name: "Sam" });
  });

  it.each([
    ["2009-01-16", "turns 18 tomorrow"],
    ["2013-01-01", "was let in when 13 was enough"],
  ])("refuses an account born %s, which %s", async (birthDate) => {
    freezeDate("2027-01-15T23:59:59Z");
    await signUp();
    await db.update(user).set({ birthDate });

    await expect(requireUser()).rejects.toThrow("redirect:/age-restricted");
  });

  it("reports a database failure as a plain error that carries nothing", async () => {
    await signUp();
    const [{ token }] = await db.select().from(session);
    await db.execute(sql`alter table "session" rename to "session_gone"`);
    const output = captureConsole();

    const error = await requireUser().catch((e: unknown) => e as Error);

    expect(error).toMatchObject({ message: "Session lookup failed" });
    expect(error).not.toHaveProperty("cause");
    expect(output()).not.toContain(token);
  });
});

describe("currentUser", () => {
  let db: Db;
  let cookie: string;

  beforeEach(async () => {
    db = await createTestDb();
    const auth = testAuth(db);
    request.auth = auth;
    const response = await auth.handler(post("/sign-up/email", signUpBody()));
    cookie = cookieFrom(response.headers);
  });

  afterEach(() => vi.useRealTimers());

  const ask = (value: string) => currentUser(new Headers({ cookie: value }));

  it("returns only the id, email and name", async () => {
    const [row] = await db.select().from(user);

    expect(await ask(cookie)).toStrictEqual({
      id: row!.id,
      email: "sam@example.test",
      name: "Sam",
    });
  });

  it("returns null when signed out, without redirecting", async () => {
    expect(await ask("")).toBeNull();
    expect(await ask("better-auth.session_token=made-up.signature")).toBeNull();
  });

  it("returns null before the age check", async () => {
    await db.update(user).set({ birthDate: null });

    expect(await ask(cookie)).toBeNull();
  });

  it.each([false, true])(
    "refuses an under-18 account, keeping cookies: %s",
    async (keepCookies) => {
      freezeDate("2027-01-15T12:00:00Z");
      const again = await (request.auth as Auth).handler(
        post("/sign-in/email", {
          email: "sam@example.test",
          password: "correct-horse-battery",
        }),
      );
      const headers = new Headers({ cookie: cookieFrom(again.headers) });
      await db.update(user).set({ birthDate: "2009-01-15" });
      expect(await currentUser(headers, { keepCookies })).not.toBeNull();

      await db.update(user).set({ birthDate: "2009-01-16" });
      expect(await currentUser(headers, { keepCookies })).toBeNull();
    },
  );
});
