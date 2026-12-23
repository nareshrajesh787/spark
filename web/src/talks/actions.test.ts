// @vitest-environment node
import { del } from "@vercel/blob";
import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import { cookieFrom, post, signUpBody, testAuth } from "@/auth/testing";
import type { Db } from "@/db/client";
import { takes, talks, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import {
  createTalkAction,
  removeTalk,
  saveScript,
  saveWrapUp,
  updateTalkAction,
} from "./actions";

const request = vi.hoisted(() => ({
  cookie: "",
  auth: undefined as unknown,
  db: undefined as unknown,
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: request.cookie }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string, type?: string) => {
    throw new Error(`redirect:${path}${type ? ` (${type})` : ""}`);
  },
  RedirectType: { push: "push", replace: "replace" },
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

const SIGNED_OUT =
  "You’ve been signed out. Sign in in another tab, then try again.";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

const useSignedInUser = () => {
  const signedIn = {} as { db: Db; userId: string };
  beforeEach(async () => {
    const db = await createTestDb();
    const auth = testAuth(db);
    Object.assign(request, { auth, db });
    const response = await auth.handler(post("/sign-up/email", signUpBody()));
    request.cookie = cookieFrom(response.headers);
    const [{ id }] = await db.select().from(user);
    Object.assign(signedIn, { db, userId: id });
    vi.mocked(del).mockReset();
    vi.mocked(revalidatePath).mockReset();
  });
  afterEach(() => vi.restoreAllMocks());
  return signedIn;
};

describe("createTalkAction", () => {
  const signedIn = useSignedInUser();

  it("saves the talk for the signed-in user and goes to its page", async () => {
    const data = form({
      title: "Q3 product pitch",
      type: "pitch",
      script: "One\r\nTwo",
      timeMin: "4:00",
      timeMax: "5:30",
      talkDate: "2026-12-11",
      hasQa: "on",
      userId: "someone-else",
    });

    const outcome = await createTalkAction(data).catch((error: Error) => error);

    const [talk] = await signedIn.db.select().from(talks);
    expect(talk).toMatchObject({
      userId: signedIn.userId,
      title: "Q3 product pitch",
      type: "pitch",
      script: "One\nTwo",
      timeLimitMinSec: 240,
      timeLimitMaxSec: 330,
      talkDate: "2026-12-11",
      hasQa: true,
    });
    // Replacing, so no entry the form added for Back is left behind.
    expect(outcome).toEqual(new Error(`redirect:/talks/${talk!.id} (replace)`));
    expect(revalidatePath).toHaveBeenCalledWith("/talks");
  });

  it("returns what is wrong with each field", async () => {
    const result = await createTalkAction(
      form({ title: " ", timeMin: "5:00", timeMax: "4:00" }),
    );

    expect(Object.keys(result.errors!)).toEqual(["title", "timeMax"]);
    expect(await signedIn.db.select().from(talks)).toEqual([]);
  });

  it.each([
    ["signed out", async () => void (request.cookie = "")],
    [
      "without the age check",
      async () =>
        void (await signedIn.db.update(user).set({ birthDate: null })),
    ],
  ])(
    "tells a visitor %s to sign in, without redirecting",
    async (_, arrange) => {
      await arrange();

      expect(await createTalkAction(form({ title: "Mine" }))).toStrictEqual({
        signedOut: true,
        error: SIGNED_OUT,
      });
      expect(await signedIn.db.select().from(talks)).toEqual([]);
    },
  );

  it("says so when saving fails, without logging the script", async () => {
    const logged = captureConsole();
    await signedIn.db.execute(sql`drop table talks cascade`);

    const result = await createTalkAction(
      form({ title: "Mine", script: "secret-script" }),
    );

    expect(result).toEqual({ error: "We couldn’t save your talk. Try again." });
    expect(logged()).not.toContain("secret-script");
  });
});

describe("saveScript", () => {
  const signedIn = useSignedInUser();
  async function talkFor(owner: string) {
    const [talk] = await signedIn.db
      .insert(talks)
      .values({ userId: owner, title: "Mine", script: "Before" })
      .returning();
    return talk!.id;
  }
  const stored = async () =>
    (await signedIn.db.select().from(talks))[0]!.script;

  it("saves the signed-in user's script", async () => {
    const talkId = await talkFor(signedIn.userId);

    expect(await saveScript(talkId, "After")).toStrictEqual({ ok: true });
    expect(await stored()).toBe("After");
  });

  it.each([
    ["signed out", async () => void (request.cookie = "")],
    [
      "without the age check",
      async () =>
        void (await signedIn.db.update(user).set({ birthDate: null })),
    ],
  ])(
    "tells a visitor %s to sign in, without redirecting",
    async (_, arrange) => {
      const talkId = await talkFor(signedIn.userId);
      await arrange();

      expect(await saveScript(talkId, "After")).toStrictEqual({
        ok: false,
        signedOut: true,
        error: SIGNED_OUT,
      });
      expect(await stored()).toBe("Before");
    },
  );

  it("can't change another user's talk", async () => {
    await signedIn.db
      .insert(user)
      .values({ id: "other", name: "other", email: "other@example.test" });
    const talkId = await talkFor("other");

    expect(await saveScript(talkId, "After")).toStrictEqual({
      ok: false,
      error: "We couldn’t find that talk. It may have been deleted.",
    });
    expect(await stored()).toBe("Before");
  });

  it.each([
    ["x".repeat(50_001), "Keep the script to 50,000 characters or fewer."],
    [
      "a\u0000b",
      "The script has a hidden character that can’t be saved. Remove it and try again.",
    ],
  ])("says why a script was refused", async (script, error) => {
    const talkId = await talkFor(signedIn.userId);

    expect(await saveScript(talkId, script)).toStrictEqual({
      ok: false,
      error,
    });
    expect(await stored()).toBe("Before");
  });

  it("says so when saving fails, without logging the script", async () => {
    const talkId = await talkFor(signedIn.userId);
    const logged = captureConsole();
    await signedIn.db.execute(sql`alter table "talks" rename to "talks_gone"`);

    expect(await saveScript(talkId, "secret-script")).toStrictEqual({
      ok: false,
      error: "We couldn’t save your script. Try again.",
    });
    expect(logged()).not.toContain("secret-script");
  });
});

describe("updateTalkAction", () => {
  const signedIn = useSignedInUser();

  async function talkFor(owner: string) {
    const [talk] = await signedIn.db
      .insert(talks)
      .values({ userId: owner, title: "Before", script: "My script" })
      .returning();
    return talk!.id;
  }
  const stored = async () => (await signedIn.db.select().from(talks))[0]!;
  const details = () =>
    form({
      title: "After",
      description: "Ask for a quarter.",
      type: "pitch",
      audience: "Leadership",
      timeMax: "5:00",
      talkDate: "2026-12-30",
      goal: "Slow down",
      script: "overwritten?",
      userId: "someone-else",
    });

  it("saves the details, keeps the script, and goes to the talk", async () => {
    const talkId = await talkFor(signedIn.userId);

    await expect(updateTalkAction(talkId, details())).rejects.toThrow(
      `redirect:/talks/${talkId} (replace)`,
    );

    expect(await stored()).toMatchObject({
      userId: signedIn.userId,
      title: "After",
      description: "Ask for a quarter.",
      type: "pitch",
      audience: "Leadership",
      goals: ["Slow down"],
      timeLimitMinSec: null,
      timeLimitMaxSec: 300,
      talkDate: "2026-12-30",
      hasQa: false,
      script: "My script",
    });
    expect(revalidatePath).toHaveBeenCalledWith(`/talks/${talkId}`);
  });

  it("can't change another user's talk", async () => {
    await signedIn.db
      .insert(user)
      .values({ id: "other", name: "other", email: "other@example.test" });
    const talkId = await talkFor("other");

    expect(await updateTalkAction(talkId, details())).toStrictEqual({
      error: "We couldn’t find that talk. It may have been deleted.",
    });
    expect((await stored()).title).toBe("Before");
  });

  it("asks a signed-out visitor to sign in", async () => {
    const talkId = await talkFor(signedIn.userId);
    request.cookie = "";

    expect(await updateTalkAction(talkId, details())).toStrictEqual({
      signedOut: true,
      error: SIGNED_OUT,
    });
    expect((await stored()).title).toBe("Before");
  });

  it("reports what is wrong by field", async () => {
    const talkId = await talkFor(signedIn.userId);

    expect(await updateTalkAction(talkId, form({ title: " " }))).toMatchObject({
      errors: { title: "Give your talk a title." },
    });
    expect((await stored()).title).toBe("Before");
  });

  it("says so when saving fails, without logging what was written", async () => {
    const talkId = await talkFor(signedIn.userId);
    const logged = captureConsole();
    await signedIn.db.execute(sql`alter table "talks" rename to "talks_gone"`);

    expect(
      await updateTalkAction(talkId, form({ title: "secret-title" })),
    ).toStrictEqual({ error: "We couldn’t save your changes. Try again." });
    expect(logged()).not.toContain("secret-title");
  });
});

describe("saveWrapUp", () => {
  const signedIn = useSignedInUser();

  const daysFromNow = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

  async function talkFor(
    owner: string,
    talkDate: string | null = "2026-01-01",
  ) {
    const [talk] = await signedIn.db
      .insert(talks)
      .values({ userId: owner, title: "Mine", talkDate })
      .returning();
    return talk!.id;
  }
  const stored = async () => {
    const [talk] = await signedIn.db.select().from(talks);
    return [talk!.wrapUpRating, talk!.wrapUpNote];
  };

  it.each([
    ["no date", null],
    ["a date still to come", daysFromNow(2)],
  ])("refuses a talk with %s", async (_name, talkDate) => {
    const talkId = await talkFor(signedIn.userId, talkDate);

    expect(
      await saveWrapUp(talkId, { rating: "same", note: "" }),
    ).toMatchObject({ ok: false });
    expect(await stored()).toStrictEqual([null, null]);
  });

  it("allows a day for a viewer whose calendar is ahead", async () => {
    const talkId = await talkFor(signedIn.userId, daysFromNow(1));

    expect(
      await saveWrapUp(talkId, { rating: "same", note: "" }),
    ).toStrictEqual({ ok: true });
  });

  it("saves, then replaces, how the talk went", async () => {
    const talkId = await talkFor(signedIn.userId);

    expect(
      await saveWrapUp(talkId, { rating: "better", note: " Went well. " }),
    ).toStrictEqual({ ok: true });
    expect(await stored()).toStrictEqual(["better", "Went well."]);

    await saveWrapUp(talkId, { rating: "rougher", note: "" });
    expect(await stored()).toStrictEqual(["rougher", null]);
  });

  it.each([
    ["an unknown rating", { rating: "great", note: "" }],
    ["a long note", { rating: "same", note: "x".repeat(501) }],
    ["a NUL", { rating: "same", note: "a\u0000b" }],
    ["nothing", null],
  ])("refuses %s", async (_name, input) => {
    const talkId = await talkFor(signedIn.userId);

    expect(await saveWrapUp(talkId, input as never)).toMatchObject({
      ok: false,
    });
    expect(await stored()).toStrictEqual([null, null]);
  });

  it("can't change another user's talk", async () => {
    await signedIn.db
      .insert(user)
      .values({ id: "other", name: "other", email: "other@example.test" });
    const talkId = await talkFor("other");

    expect(
      await saveWrapUp(talkId, { rating: "same", note: "" }),
    ).toMatchObject({ ok: false });
    expect(await stored()).toStrictEqual([null, null]);
  });

  it("asks a signed-out visitor to sign in", async () => {
    const talkId = await talkFor(signedIn.userId);
    request.cookie = "";

    expect(
      await saveWrapUp(talkId, { rating: "same", note: "" }),
    ).toStrictEqual({ ok: false, signedOut: true, error: SIGNED_OUT });
  });

  it("says so when saving fails, without logging the note", async () => {
    const talkId = await talkFor(signedIn.userId);
    const logged = captureConsole();
    await signedIn.db.execute(sql`alter table "talks" rename to "talks_gone"`);

    expect(
      await saveWrapUp(talkId, { rating: "same", note: "secret-note" }),
    ).toStrictEqual({ ok: false, error: "We couldn’t save that. Try again." });
    expect(logged()).not.toContain("secret-note");
  });
});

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
