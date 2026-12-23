// @vitest-environment node
import { del, head } from "@vercel/blob";
import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { start } from "workflow/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import { cookieFrom, post, signUpBody, testAuth } from "@/auth/testing";
import { recordConsent } from "@/consent/repo";
import type { Db } from "@/db/client";
import { analyses, consents, takes, uploadGrants, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import {
  discardUpload,
  removeTake,
  saveTake,
  uploadAllowance,
} from "./actions";
import { fakeBlobStore, grantUpload, TAKE_ID, takeInput } from "./testing";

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
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("workflow/api", () => ({ start: vi.fn() }));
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
    await grantUpload(db, userId);
    const store = fakeBlobStore();
    store.put(input.blobPathname);
    vi.mocked(head)
      .mockReset()
      .mockImplementation(store.head as never);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("starts an analysis of the saved take, once", async () => {
    vi.stubEnv("ANALYSIS_ENABLED", "true");
    vi.mocked(start).mockReset();
    await recordConsent(db, userId, new Date());

    await saveTake(input);
    await saveTake(input);

    const [row] = await db.select().from(analyses);
    expect(row).toMatchObject({ takeId: TAKE_ID, userId, status: "queued" });
    expect(vi.mocked(start).mock.calls.map((call) => call[1])).toEqual([
      [{ analysisId: row!.id, userId, run: 1 }],
    ]);
  });

  it("sends nothing for an account that hasn't agreed", async () => {
    vi.stubEnv("ANALYSIS_ENABLED", "true");
    vi.mocked(start).mockReset();
    await db.delete(consents);

    expect(await saveTake(input)).toEqual({ ok: true, takeId: TAKE_ID });
    expect(start).not.toHaveBeenCalled();
  });

  it("starts nothing while analysis is off", async () => {
    vi.stubEnv("ANALYSIS_ENABLED", "");
    vi.mocked(start).mockReset();

    await saveTake(input);

    expect(start).not.toHaveBeenCalled();
    expect(await db.select().from(analyses)).toEqual([]);
  });

  it("keeps the take saved when its analysis can't be started", async () => {
    vi.stubEnv("ANALYSIS_ENABLED", "true");
    await db.execute(sql`alter table "analyses" rename to "gone"`);
    const output = captureConsole();

    expect(await saveTake(input)).toEqual({ ok: true, takeId: TAKE_ID });
    expect(output()).toContain("Starting the analysis failed");
  });

  it("saves the take for the signed-in user and returns only its id", async () => {
    const result = await saveTake({
      ...input,
      userId: "someone-else",
    } as never);

    expect(result).toStrictEqual({ ok: true, takeId: TAKE_ID });
    expect(await db.select().from(takes)).toMatchObject([{ userId }]);
  });

  it.each([
    ["signed out", async () => void (request.cookie = "")],
    [
      "without the age check",
      async () => void (await db.update(user).set({ birthDate: null })),
    ],
  ])(
    "tells a visitor %s to sign in, without redirecting",
    async (_, arrange) => {
      await arrange();

      expect(await saveTake(input)).toEqual({
        ok: false,
        signedOut: true,
        error:
          "You’ve been signed out. Sign in in another tab, then try again.",
      });
      expect(await db.select().from(takes)).toEqual([]);
    },
  );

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

describe("removeTake", () => {
  let db: Db;
  let userId: string;

  async function takeFor(owner: string) {
    const [take] = await db
      .insert(takes)
      .values({
        userId: owner,
        kind: "practice",
        blobPathname: `users/${owner}/takes/x.webm`,
        mimeType: "audio/webm",
        durationMs: 1000,
      })
      .returning();
    return take!.id;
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

  it("deletes the user's take and its audio", async () => {
    expect(await removeTake(await takeFor(userId))).toEqual({});

    expect(await db.select().from(takes)).toEqual([]);
    expect(del).toHaveBeenCalledOnce();
    expect(revalidatePath).toHaveBeenCalledWith("/talks/[id]", "page");
  });

  it("leaves another user's take alone", async () => {
    await removeTake(await takeFor("other"));

    expect(await db.select().from(takes)).toHaveLength(1);
    expect(del).not.toHaveBeenCalled();
  });

  // Not a redirect: the talk page may be holding an unsaved recording.
  it("tells a visitor who is signed out, without moving them on", async () => {
    const takeId = await takeFor(userId);
    request.cookie = "";

    expect(await removeTake(takeId)).toEqual({
      error: "You’ve been signed out. Sign in in another tab, then try again.",
    });
    expect(await db.select().from(takes)).toHaveLength(1);
    expect(del).not.toHaveBeenCalled();
  });

  it("ignores anything that isn't a take id", async () => {
    await takeFor(userId);

    expect(await removeTake({} as never)).toEqual({});
    expect(await db.select().from(takes)).toHaveLength(1);
  });

  it("keeps the take and says so when the store fails", async () => {
    const takeId = await takeFor(userId);
    vi.mocked(del).mockRejectedValue(new Error("down"));
    captureConsole();

    expect(await removeTake(takeId)).toEqual({
      error: "We couldn’t delete that take. Try again.",
    });
    expect(await db.select().from(takes)).toHaveLength(1);
  });
});

describe("discardUpload", () => {
  let db: Db;
  let userId: string;
  const path = (owner: string) => takeInput(owner).blobPathname;

  beforeEach(async () => {
    db = await createTestDb();
    const auth = testAuth(db);
    Object.assign(request, { auth, db });
    const response = await auth.handler(post("/sign-up/email", signUpBody()));
    request.cookie = cookieFrom(response.headers);
    [{ id: userId }] = await db.select().from(user);
    vi.mocked(del).mockReset();
  });

  afterEach(() => vi.restoreAllMocks());

  it("deletes the signed-in user's unsaved upload, and only theirs", async () => {
    await discardUpload(TAKE_ID, "audio/webm");

    expect(del).toHaveBeenCalledOnce();
    expect(vi.mocked(del).mock.calls[0]![0]).toBe(path(userId));
  });

  it("keeps the audio of a saved take", async () => {
    await db.insert(takes).values({
      userId,
      kind: "practice",
      blobPathname: path(userId),
      mimeType: "audio/webm",
      durationMs: 1000,
    });

    await discardUpload(TAKE_ID, "audio/webm");

    expect(del).not.toHaveBeenCalled();
  });

  it.each([
    ["../../other", "audio/webm"],
    [TAKE_ID, "text/html"],
    [{} as never, "audio/webm"],
  ])("ignores the id %j with type %s", async (takeId, mimeType) => {
    await discardUpload(takeId, mimeType);

    expect(del).not.toHaveBeenCalled();
  });

  it("does nothing for a visitor who is signed out", async () => {
    request.cookie = "";

    await discardUpload(TAKE_ID, "audio/webm");

    expect(del).not.toHaveBeenCalled();
  });

  it("doesn't fail when the store does", async () => {
    vi.mocked(del).mockRejectedValue(new Error("down"));
    captureConsole();

    await expect(discardUpload(TAKE_ID, "audio/webm")).resolves.toBeUndefined();
  });
});

describe("uploadAllowance", () => {
  const MB = 1024 * 1024;
  let db: Db;
  let userId: string;

  const fill = (owner: string, bytes: number) =>
    db.insert(uploadGrants).values({
      pathname: `users/${owner}/takes/x.webm`,
      userId: owner,
      bytes,
      state: "stored",
    });

  beforeEach(async () => {
    db = await createTestDb();
    const auth = testAuth(db);
    Object.assign(request, { auth, db });
    const response = await auth.handler(post("/sign-up/email", signUpBody()));
    request.cookie = cookieFrom(response.headers);
    [{ id: userId }] = await db.select().from(user);
    await recordConsent(db, userId, new Date());
  });

  afterEach(() => vi.restoreAllMocks());

  it("says why the signed-in user couldn't upload that much", async () => {
    await fill(userId, 100 * MB);

    expect(await uploadAllowance(60 * MB)).toEqual({
      message: expect.stringContaining("150 MB of recording space"),
    });
    expect(await uploadAllowance(50 * MB)).toEqual({ message: null });
    expect(await db.select().from(uploadGrants)).toHaveLength(1);
  });

  it("asks an account that has not agreed to do that first", async () => {
    await db.delete(consents);

    expect(await uploadAllowance(1)).toEqual({
      message: expect.stringContaining("agree"),
    });
  });

  it("goes by the user's own uploads", async () => {
    await fill("other", 100 * MB);

    expect(await uploadAllowance(60 * MB)).toEqual({ message: null });
  });

  it("tells a visitor who is signed out nothing, without redirecting", async () => {
    await fill(userId, 150 * MB);
    request.cookie = "";

    expect(await uploadAllowance(1)).toEqual({ message: null });
  });

  it.each(["5", 0, -1, 1.5, NaN, 100 * MB + 1, undefined])(
    "ignores the size %j",
    async (bytes) => {
      await fill(userId, 150 * MB);

      expect(await uploadAllowance(bytes as never)).toEqual({ message: null });
    },
  );

  it("says nothing, and logs safely, when the database fails", async () => {
    await db.execute(sql`alter table "upload_grants" rename to "gone"`);
    const output = captureConsole();

    expect(await uploadAllowance(1)).toEqual({ message: null });
    expect(output()).toContain("Checking the upload allowance failed");
    expect(output()).not.toContain(userId);
  });
});
