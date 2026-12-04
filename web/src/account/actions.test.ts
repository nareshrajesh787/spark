// @vitest-environment node
import { del, list } from "@vercel/blob";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Auth } from "@/auth/auth";
import { captureConsole } from "@/auth/console-testing";
import { cookieFrom, post, signUpBody, testAuth } from "@/auth/testing";
import type { Db } from "@/db/client";
import { session, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { fakeBlobStore, type FakeBlobStore } from "@/takes/testing";
import { deleteMyAccount } from "./actions";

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
  del: vi.fn(),
  list: vi.fn(),
}));

const form = (fields: Record<string, string> = { confirmation: "delete" }) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

describe("deleteMyAccount", () => {
  let db: Db;
  let auth: Auth;
  let store: FakeBlobStore;
  let myId: string;
  let theirId: string;

  async function signUp(email: string) {
    const response = await auth.handler(
      post("/sign-up/email", signUpBody({ email })),
    );
    const [row] = await db.select().from(user).where(eq(user.email, email));
    store.put(`users/${row!.id}/takes/a.webm`);
    return { id: row!.id, cookie: cookieFrom(response.headers) };
  }

  const userIds = async () =>
    (await db.select().from(user)).map((row) => row.id).sort();

  beforeEach(async () => {
    db = await createTestDb();
    auth = testAuth(db);
    store = fakeBlobStore();
    vi.mocked(del).mockReset().mockImplementation(store.del);
    vi.mocked(list)
      .mockReset()
      .mockImplementation(store.list as never);
    Object.assign(request, { auth, db });
    theirId = (await signUp("alex@example.test")).id;
    const me = await signUp("sam@example.test");
    myId = me.id;
    request.cookie = me.cookie;
  });

  afterEach(() => vi.restoreAllMocks());

  it("deletes the signed-in user, signs out and says so", async () => {
    const signOut = vi.spyOn(auth.api, "signOut");

    await expect(deleteMyAccount({}, form())).rejects.toThrow(
      "redirect:/sign-in?deleted=account",
    );

    expect(await userIds()).toEqual([theirId]);
    expect([...store.blobs.keys()]).toEqual([`users/${theirId}/takes/a.webm`]);
    expect(await db.select().from(session)).toMatchObject([
      { userId: theirId },
    ]);
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("lets an account refused for its age delete itself", async () => {
    await db
      .update(user)
      .set({ birthDate: "2020-01-01" })
      .where(eq(user.id, myId));

    await expect(deleteMyAccount({}, form())).rejects.toThrow(
      "redirect:/sign-in?deleted=account",
    );

    expect(await userIds()).toEqual([theirId]);
    expect([...store.blobs.keys()]).toEqual([`users/${theirId}/takes/a.webm`]);
  });

  it("takes the user from the session, never from the form", async () => {
    await expect(
      deleteMyAccount({}, form({ confirmation: "delete", userId: theirId })),
    ).rejects.toThrow("redirect:");

    expect(await userIds()).toEqual([theirId]);
  });

  it.each(["Delete", "  delete "])("accepts %j", async (confirmation) => {
    await expect(deleteMyAccount({}, form({ confirmation }))).rejects.toThrow(
      "redirect:/sign-in",
    );

    expect(await userIds()).toEqual([theirId]);
  });

  it.each([{}, { confirmation: "" }, { confirmation: "delete my account" }])(
    "does nothing without the typed confirmation (%j)",
    async (fields) => {
      const result = await deleteMyAccount({}, form(fields as never));

      expect(result).toEqual({
        confirmationError: "Type “delete” to confirm.",
      });
      expect(await userIds()).toHaveLength(2);
      expect(list).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["signed out", async () => void (request.cookie = ""), "/sign-in"],
    [
      "without the age check",
      async () => void (await db.update(user).set({ birthDate: null })),
      "/birth-date",
    ],
  ])("refuses a visitor %s", async (_name, arrange, path) => {
    await arrange();

    await expect(deleteMyAccount({}, form())).rejects.toThrow(
      `redirect:${path}`,
    );
    expect(await userIds()).toHaveLength(2);
    expect(list).not.toHaveBeenCalled();
  });

  it("keeps the account and says so when the store fails", async () => {
    vi.mocked(list).mockRejectedValue(new Error("down"));
    captureConsole();

    const result = await deleteMyAccount({}, form());

    expect(result.error).toMatch(/couldn’t finish deleting.*try again/i);
    expect(await userIds()).toContain(myId);
  });

  it("logs a database failure without its query or parameters", async () => {
    await db.execute(sql`alter table "verification" rename to "gone"`);
    const output = captureConsole();

    const result = await deleteMyAccount({}, form());

    expect(result.error).toBeDefined();
    expect(await userIds()).toContain(myId);
    expect(output()).toContain("42P01");
    expect(output()).not.toContain("sam@example.test");
  });

  it("still finishes if clearing the cookie fails", async () => {
    vi.spyOn(auth.api, "signOut").mockRejectedValue(new Error("no"));
    captureConsole();

    await expect(deleteMyAccount({}, form())).rejects.toThrow(
      "redirect:/sign-in?deleted=account",
    );
    expect(await userIds()).toEqual([theirId]);
  });
});
