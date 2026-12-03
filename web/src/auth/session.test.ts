// @vitest-environment node
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import { session, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import type { Auth } from "./auth";
import { captureConsole } from "./console-testing";
import { requireUser } from "./session";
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

  afterEach(() => vi.restoreAllMocks());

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
