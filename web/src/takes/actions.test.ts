// @vitest-environment node
import { head } from "@vercel/blob";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import { cookieFrom, post, signUpBody, testAuth } from "@/auth/testing";
import type { Db } from "@/db/client";
import { takes, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { saveTake } from "./actions";
import { fakeBlobStore, TAKE_ID, takeInput } from "./testing";

const request = vi.hoisted(() => ({
  cookie: "",
  auth: undefined as unknown,
  db: undefined as unknown,
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: request.cookie }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/auth/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/auth/auth")>()),
  getAuth: () => request.auth,
}));
vi.mock("@/db/client", () => ({ getDb: () => request.db }));
vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  head: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
}));

describe("saveTake", () => {
  let db: Db;
  let userId: string;
  let input: ReturnType<typeof takeInput>;

  beforeEach(async () => {
    db = await createTestDb();
    const auth = testAuth(db);
    Object.assign(request, { auth, db });
    const response = await auth.handler(post("/sign-up/email", signUpBody()));
    request.cookie = cookieFrom(response.headers);
    [{ id: userId }] = await db.select().from(user);
    input = takeInput(userId);
    const store = fakeBlobStore();
    store.put(input.blobPathname);
    vi.mocked(head)
      .mockReset()
      .mockImplementation(store.head as never);
  });

  afterEach(() => vi.restoreAllMocks());

  it("saves the take for the signed-in user and returns only its id", async () => {
    const result = await saveTake({
      ...input,
      userId: "someone-else",
    } as never);

    expect(result).toStrictEqual({ ok: true, takeId: TAKE_ID });
    expect(await db.select().from(takes)).toMatchObject([{ userId }]);
  });

  it("requires a signed-in user", async () => {
    request.cookie = "";

    await expect(saveTake(input)).rejects.toThrow("redirect:/sign-in");
    expect(await db.select().from(takes)).toHaveLength(0);
  });

  it("requires the age check", async () => {
    await db.update(user).set({ birthDate: null });

    await expect(saveTake(input)).rejects.toThrow("redirect:/birth-date");
    expect(await db.select().from(takes)).toHaveLength(0);
  });

  it("says why a take was refused", async () => {
    const result = await saveTake({ ...input, durationMs: 4 * 60_000 });

    expect(result).toStrictEqual({
      ok: false,
      error: "That recording is too long. The limit is 3 minutes.",
    });
  });

  it("refuses another user's pathname", async () => {
    const result = await saveTake(takeInput("someone-else"));

    expect(result).toMatchObject({ ok: false });
    expect(await db.select().from(takes)).toHaveLength(0);
  });

  it("reports a database failure without its query or parameters", async () => {
    await db.execute(sql`alter table "takes" rename to "takes_gone"`);
    const output = captureConsole();

    const error = await saveTake(input).catch((e: unknown) => e as Error);

    expect(error).toMatchObject({ message: "Saving the take failed" });
    expect(error).not.toHaveProperty("cause");
    expect(output()).toContain("42P01");
    expect(output()).not.toContain(input.blobPathname);
  });
});
