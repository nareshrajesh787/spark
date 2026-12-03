// @vitest-environment node
import { del } from "@vercel/blob";
import { revalidatePath } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import { cookieFrom, post, signUpBody, testAuth } from "@/auth/testing";
import type { Db } from "@/db/client";
import { takes, talks, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { removeTalk } from "./actions";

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
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/auth/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/auth/auth")>()),
  getAuth: () => request.auth,
}));
vi.mock("@/db/client", () => ({ getDb: () => request.db }));
vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  del: vi.fn(),
}));

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

describe("removeTalk", () => {
  let db: Db;
  let userId: string;

  async function talkFor(owner: string) {
    const [talk] = await db
      .insert(talks)
      .values({ userId: owner, title: "Mine" })
      .returning();
    await db.insert(takes).values({
      userId: owner,
      talkId: talk!.id,
      kind: "talk",
      blobPathname: `users/${owner}/takes/${talk!.id}.webm`,
      mimeType: "audio/webm",
      durationMs: 1000,
    });
    return talk!.id;
  }

  beforeEach(async () => {
    db = await createTestDb();
    const auth = testAuth(db);
    Object.assign(request, { auth, db });
    const response = await auth.handler(post("/sign-up/email", signUpBody()));
    request.cookie = cookieFrom(response.headers);
    [{ id: userId }] = await db.select().from(user);
    await db
      .insert(user)
      .values({ id: "other", name: "other", email: "other@example.test" });
    vi.mocked(del).mockReset();
    vi.mocked(revalidatePath).mockReset();
  });

  afterEach(() => vi.restoreAllMocks());

  it("deletes the user's talk and goes to the talks list", async () => {
    const talkId = await talkFor(userId);

    await expect(removeTalk({}, form({ talkId }))).rejects.toThrow(
      "redirect:/talks",
    );

    expect(await db.select().from(talks)).toEqual([]);
    expect(del).toHaveBeenCalledOnce();
    expect(revalidatePath).toHaveBeenCalledWith("/talks");
  });

  it("can't delete another user's talk, whatever the form claims", async () => {
    const talkId = await talkFor("other");

    await expect(
      removeTalk({}, form({ talkId, userId: "other" })),
    ).rejects.toThrow("redirect:/talks");

    expect(await db.select().from(talks)).toHaveLength(1);
    expect(del).not.toHaveBeenCalled();
  });

  it.each([
    ["signed out", async () => void (request.cookie = ""), "/sign-in"],
    [
      "without the age check",
      async () => void (await db.update(user).set({ birthDate: null })),
      "/birth-date",
    ],
  ])("refuses a visitor %s", async (_name, arrange, path) => {
    const talkId = await talkFor(userId);
    await arrange();

    await expect(removeTalk({}, form({ talkId }))).rejects.toThrow(
      `redirect:${path}`,
    );
    expect(await db.select().from(talks)).toHaveLength(1);
    expect(del).not.toHaveBeenCalled();
  });

  it("does nothing for a missing talk id", async () => {
    await talkFor(userId);

    await expect(removeTalk({}, form({}))).rejects.toThrow("redirect:/talks");
    expect(await db.select().from(talks)).toHaveLength(1);
  });

  it("keeps the talk and says so when the store fails", async () => {
    const talkId = await talkFor(userId);
    vi.mocked(del).mockRejectedValue(new Error("down"));
    captureConsole();

    const result = await removeTalk({}, form({ talkId }));

    expect(result).toEqual({
      error: "We couldn’t delete that talk. Try again.",
    });
    expect(await db.select().from(talks)).toHaveLength(1);
  });
});
