// @vitest-environment node
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import { session } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import type { Auth } from "./auth";
import { captureConsole } from "./console-testing";
import { logSafely } from "./log";
import { BASE_URL, cookieFrom, post, signUpBody, testAuth } from "./testing";

const PRIVATE = [
  "sam@example.test",
  "2000-05-17",
  "correct-horse-battery",
  "params",
  "Failed query",
];

describe("what auth logs when the database fails", () => {
  let db: Db;
  let auth: Auth;

  beforeEach(async () => {
    db = await createTestDb();
    auth = testAuth(db);
  });

  afterEach(() => vi.restoreAllMocks());

  const expectNothingPrivate = (text: string, ...extra: string[]) => {
    for (const secret of [...PRIVATE, ...extra]) {
      expect(text).not.toContain(secret);
    }
  };

  it("keeps the session token out of get-session failures", async () => {
    const signedUp = await auth.handler(post("/sign-up/email", signUpBody()));
    const cookie = cookieFrom(signedUp.headers);
    const [{ token }] = await db.select().from(session);
    await db.execute(sql`alter table "session" rename to "session_gone"`);
    const output = captureConsole();

    const response = await auth.handler(
      new Request(`${BASE_URL}/api/auth/get-session`, { headers: { cookie } }),
    );

    expect(response.status).toBe(500);
    // The failure is still reported, with the Postgres error code.
    expect(output()).toContain("42P01");
    expectNothingPrivate(output(), token);
    expectNothingPrivate(await response.text(), token);
  });

  it("keeps the password hash and email out of sign-up failures", async () => {
    await db.execute(sql`alter table "account" rename to "account_gone"`);
    const output = captureConsole();

    const response = await auth.handler(post("/sign-up/email", signUpBody()));

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(output()).not.toBe("");
    expectNothingPrivate(output());
    expect(output()).not.toMatch(/[0-9a-f]{32}:[0-9a-f]{64}/);
  });

  it("redacts an error passed where the message belongs", () => {
    const output = captureConsole();
    // What Better Auth's list-sessions endpoint passes.
    const error = new Error(
      "Failed query: select from session\nparams: sam@example.test",
      { cause: { code: "42P01" } },
    );

    logSafely("error", error);

    expect(output()).toContain("42P01");
    expectNothingPrivate(output());
  });

  it("drops any other message that isn't text", () => {
    const output = captureConsole();

    logSafely("error", { email: "sam@example.test" });
    logSafely("warn", undefined);

    expect(output()).toContain("[auth]");
    expectNothingPrivate(output());
  });

  it("survives errors thrown outside any endpoint", async () => {
    await db.execute(sql`alter table "user" rename to "user_gone"`);
    const output = captureConsole();

    const response = await auth.handler(post("/sign-up/email", signUpBody()));

    expect(response.status).toBe(500);
    expectNothingPrivate(output());
  });

  it("rejects a NUL in the name without logging the email or birth date", async () => {
    const output = captureConsole();

    const response = await auth.handler(
      post("/sign-up/email", signUpBody({ name: "Sa\u0000m" })),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      message: "Name can't contain control characters.",
    });
    expectNothingPrivate(output());
  });

  it.each(["Sa\u0000m", "Sam\nAdmin", "Sam\u007f", "Sam\u0085"])(
    "rejects the name %j on update",
    async (name) => {
      const signedUp = await auth.handler(post("/sign-up/email", signUpBody()));

      const response = await auth.handler(
        post("/update-user", { name }, cookieFrom(signedUp.headers)),
      );

      expect(response.status).toBe(400);
    },
  );

  it("allows ordinary non-ASCII names", async () => {
    const response = await auth.handler(
      post("/sign-up/email", signUpBody({ name: "Zoë 李 👩‍🎤" })),
    );

    expect(response.status).toBe(200);
  });
});
