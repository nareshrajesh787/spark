// @vitest-environment node
import { del, get, head } from "@vercel/blob";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import type { Db } from "@/db/client";
import { takes, uploadGrants } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { createTalk } from "@/talks/repo";
import { talkInputSchema } from "@/talks/schema";
import { MAX_TAKE_BYTES, TAKE_MIME_TYPES } from "./limits";
import {
  createTake,
  deleteTake,
  discardUnsavedUpload,
  ForbiddenPathError,
  getTake,
  InvalidTakeError,
  listTakes,
  TalkNotFoundError,
  UnusableUploadError,
} from "./repo";
import { reclaimExpiredUploads, reserveUpload } from "./quota";
import { takePathname, userPrefix } from "./storage";
import {
  fakeBlobStore,
  grantUpload,
  OTHER_TAKE_ID,
  seedUsers,
  TAKE_ID,
  takeInput,
  type FakeBlobStore,
} from "./testing";

vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  head: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
}));

describe("take paths", () => {
  it("puts everything of a user's under users/{id}/", () => {
    expect(userPrefix("user-a")).toBe("users/user-a/");
  });

  it.each([
    ["audio/webm", "webm"],
    ["audio/mp4", "mp4"],
    ["audio/mpeg", "mp3"],
    ["audio/ogg", "ogg"],
    ["audio/wav", "wav"],
    ["audio/x-m4a", "m4a"],
    ["audio/aac", "aac"],
  ])("names a %s take .%s", (mimeType, extension) => {
    expect(takePathname("user-a", TAKE_ID, mimeType)).toBe(
      `users/user-a/takes/${TAKE_ID}.${extension}`,
    );
  });

  it("covers exactly the accepted types, up to 100 MB", () => {
    expect(TAKE_MIME_TYPES).toEqual([
      "audio/webm",
      "audio/mp4",
      "audio/mpeg",
      "audio/ogg",
      "audio/wav",
      "audio/x-m4a",
      "audio/aac",
    ]);
    expect(MAX_TAKE_BYTES).toBe(100 * 1024 * 1024);
  });

  it.each(["", "..", "a/b", "a%2Fb", "."])("refuses the user id %j", (id) => {
    expect(() => userPrefix(id)).toThrow();
  });

  it.each(["../x", "not-a-uuid", TAKE_ID.replace("1", "A")])(
    "refuses the take id %j",
    (takeId) => {
      expect(() => takePathname("user-a", takeId, "audio/webm")).toThrow();
    },
  );

  it("refuses a type it doesn't store", () => {
    expect(() => takePathname("user-a", TAKE_ID, "video/mp4")).toThrow();
  });
});

describe("take repository", () => {
  let db: Db;
  let store: FakeBlobStore;
  const path = takePathname("user-a", TAKE_ID, "audio/webm");

  beforeEach(async () => {
    db = await createTestDb();
    await seedUsers(db, "user-a", "user-b");
    await grantUpload(db, "user-a");
    store = fakeBlobStore();
    store.put(path);
    vi.mocked(head)
      .mockReset()
      .mockImplementation(store.head as never);
    vi.mocked(get)
      .mockReset()
      .mockImplementation(store.get as never);
    vi.mocked(del).mockReset().mockImplementation(store.del);
  });

  const talkFor = (userId: string) =>
    createTalk(db, userId, talkInputSchema.parse({ title: "My talk" }));

  const rows = () => db.select().from(takes);

  it("createTake stores the take under the given id", async () => {
    const talk = await talkFor("user-a");

    const take = await createTake(
      db,
      "user-a",
      takeInput("user-a", { talkId: talk.id, kind: "talk" }),
    );

    expect(take).toMatchObject({
      id: TAKE_ID,
      userId: "user-a",
      talkId: talk.id,
      kind: "talk",
      blobPathname: path,
      mimeType: "audio/webm",
      durationMs: 5000,
      status: "uploaded",
    });
  });

  it("createTake takes the owner from its argument, never from the input", async () => {
    const take = await createTake(db, "user-a", {
      ...takeInput("user-a"),
      userId: "user-b",
    } as ReturnType<typeof takeInput>);

    expect(take.userId).toBe("user-a");
  });

  it("createTake is idempotent on pathname", async () => {
    const first = await createTake(db, "user-a", takeInput("user-a"));
    const second = await createTake(db, "user-a", takeInput("user-a"));

    expect(second.id).toBe(first.id);
    expect(await rows()).toHaveLength(1);
  });

  it("createTake survives concurrent retries", async () => {
    const [first, second] = await Promise.all([
      createTake(db, "user-a", takeInput("user-a")),
      createTake(db, "user-a", takeInput("user-a")),
    ]);

    expect(second).toEqual(first);
    expect(await rows()).toHaveLength(1);
  });

  it.each([
    takePathname("user-b", TAKE_ID, "audio/webm"),
    `takes/${TAKE_ID}.webm`,
    `users/user-a/../user-b/takes/${TAKE_ID}.webm`,
    `users/user-a/%2e%2e/user-b/takes/${TAKE_ID}.webm`,
    `users/user-a/..%2Fuser-b/takes/${TAKE_ID}.webm`,
    `users/user-a\\..\\user-b/takes/${TAKE_ID}.webm`,
    `users%2Fuser-a%2Ftakes%2F${TAKE_ID}.webm`,
    `users/user-ab/takes/${TAKE_ID}.webm`,
    `/users/user-a/takes/${TAKE_ID}.webm`,
  ])("rejects pathname outside user prefix: %s", async (blobPathname) => {
    store.put(blobPathname);

    await expect(
      createTake(db, "user-a", takeInput("user-a", { blobPathname })),
    ).rejects.toThrow(ForbiddenPathError);
    expect(await rows()).toHaveLength(0);
    expect(head).not.toHaveBeenCalled();
  });

  it.each([
    ["another take id", { takeId: OTHER_TAKE_ID }],
    ["another type", { mimeType: "audio/mp4" }],
    ["another folder", { blobPathname: `users/user-a/${TAKE_ID}.webm` }],
    ["an unknown type", { mimeType: "text/html" }],
    ["a malformed take id", { takeId: "nope" }],
    ["a malformed talk id", { talkId: "nope" }],
    ["an unknown kind", { kind: "other" }],
    ["no duration", { durationMs: 0 }],
    ["a fractional duration", { durationMs: 10.5 }],
    ["an infinite duration", { durationMs: Infinity }],
  ])("rejects input with %s", async (_name, overrides) => {
    await expect(
      createTake(db, "user-a", takeInput("user-a", overrides)),
    ).rejects.toThrow(InvalidTakeError);
    expect(await rows()).toHaveLength(0);
  });

  it("rejects talkId owned by another user", async () => {
    const theirs = await talkFor("user-b");

    await expect(
      createTake(
        db,
        "user-a",
        takeInput("user-a", { talkId: theirs.id, kind: "talk" }),
      ),
    ).rejects.toThrow(TalkNotFoundError);
    expect(await rows()).toHaveLength(0);
  });

  it("requires a talk for a talk take, and none for onboarding", async () => {
    const mine = await talkFor("user-a");

    for (const overrides of [
      { kind: "talk", talkId: null },
      { kind: "onboarding", talkId: mine.id },
    ]) {
      await expect(
        createTake(db, "user-a", takeInput("user-a", overrides)),
      ).rejects.toThrow(InvalidTakeError);
    }
    expect(await rows()).toHaveLength(0);
  });

  it.each([
    ["talk", 20 * 60_000],
    ["practice", 3 * 60_000],
    ["onboarding", 3 * 60_000],
  ])("limits a %s take to %i ms, plus a second", async (kind, limit) => {
    const talkId = kind === "talk" ? (await talkFor("user-a")).id : null;
    const attempt = (durationMs: number) =>
      createTake(
        db,
        "user-a",
        takeInput("user-a", { kind, talkId, durationMs }),
      );

    await expect(attempt(limit + 1001)).rejects.toThrow(/too long/);
    expect(await rows()).toHaveLength(0);
    store.put(path);
    await expect(attempt(limit + 1000)).resolves.toMatchObject({ kind });
  });

  it.each([
    ["is missing", () => store.blobs.clear()],
    ["is empty", () => store.put(path, "audio/webm", new Uint8Array())],
    ["is over 100 MB", () => store.putOversize(path)],
    ["has another content type", () => store.put(path, "text/html")],
    [
      "is public",
      () =>
        vi.mocked(head).mockResolvedValue({
          pathname: path,
          url: `https://teststore.public.blob.vercel-storage.com/${path}`,
          contentType: "audio/webm",
          size: 10,
        } as never),
    ],
  ])("rejects a take whose blob %s", async (_name, arrange) => {
    arrange();

    await expect(createTake(db, "user-a", takeInput("user-a"))).rejects.toThrow(
      InvalidTakeError,
    );
    expect(await rows()).toHaveLength(0);
  });

  describe("refused uploads", () => {
    const refuse = async (overrides: object = {}) =>
      expect(
        createTake(db, "user-a", takeInput("user-a", overrides)),
      ).rejects.toThrow(InvalidTakeError);

    const expectDeleted = () => {
      expect(del).toHaveBeenCalledExactlyOnceWith(path, expect.anything());
      expect(store.blobs.has(path)).toBe(false);
    };

    it("deletes a recording that is too long", async () => {
      await refuse({ durationMs: 3_600_000 });

      expectDeleted();
    });

    it("deletes a file over 100 MB", async () => {
      store.putOversize(path);

      await refuse();

      expectDeleted();
    });

    it("deletes a file with another content type", async () => {
      store.put(path, "text/html");

      await refuse();

      expectDeleted();
    });

    it.each([
      ["another user's", async () => (await talkFor("user-b")).id],
      ["a missing", async () => OTHER_TAKE_ID],
    ])("deletes a recording for %s talk", async (_name, talkId) => {
      await refuse({ kind: "talk", talkId: await talkId() });

      expectDeleted();
    });

    it("still says why when the delete fails", async () => {
      vi.mocked(del).mockRejectedValue(new Error(`no ${path}`));
      const output = captureConsole();

      await expect(
        createTake(
          db,
          "user-a",
          takeInput("user-a", { durationMs: 3_600_000 }),
        ),
      ).rejects.toThrow(/too long/);
      expect(output()).toContain("Deleting a refused upload failed");
      expect(output()).not.toContain(path);
    });

    it("never deletes a saved take's audio on a bad retry", async () => {
      const saved = await createTake(db, "user-a", takeInput("user-a"));

      for (const overrides of [
        { durationMs: 3_600_000 },
        { kind: "talk", talkId: OTHER_TAKE_ID },
      ]) {
        await expect(
          createTake(db, "user-a", takeInput("user-a", overrides)),
        ).resolves.toEqual(saved);
      }
      store.put(path, "text/html");
      await createTake(db, "user-a", takeInput("user-a"));

      expect(del).not.toHaveBeenCalled();
    });

    it.each([
      [
        "another user's pathname",
        { blobPathname: `users/user-b/takes/${TAKE_ID}.webm` },
      ],
      [
        "a pathname for another take",
        { takeId: OTHER_TAKE_ID, durationMs: 3_600_000 },
      ],
      ["malformed input", { kind: "talk", talkId: null }],
    ])("deletes nothing for %s", async (_name, overrides) => {
      await refuse(overrides);

      expect(del).not.toHaveBeenCalled();
    });

    it("deletes nothing when the upload didn't arrive", async () => {
      store.blobs.clear();

      await refuse();

      expect(del).not.toHaveBeenCalled();
    });

    it("deletes nothing when the store or database fails", async () => {
      vi.mocked(head).mockRejectedValueOnce(new Error("store down"));
      await expect(
        createTake(db, "user-a", takeInput("user-a")),
      ).rejects.toThrow("store down");
      await db.execute(sql`alter table "talks" rename to "talks_gone"`);
      await expect(
        createTake(
          db,
          "user-a",
          takeInput("user-a", { kind: "talk", talkId: OTHER_TAKE_ID }),
        ),
      ).rejects.not.toThrow(InvalidTakeError);

      expect(del).not.toHaveBeenCalled();
    });
  });

  it("passes on a blob store failure without saving", async () => {
    vi.mocked(head).mockRejectedValue(new Error("store down"));

    await expect(createTake(db, "user-a", takeInput("user-a"))).rejects.toThrow(
      "store down",
    );
    expect(await rows()).toHaveLength(0);
  });

  it("rejects a take id already used for another pathname", async () => {
    await createTake(db, "user-a", takeInput("user-a"));
    const theirs = takePathname("user-b", TAKE_ID, "audio/webm");
    store.put(theirs);

    await expect(createTake(db, "user-b", takeInput("user-b"))).rejects.toThrow(
      InvalidTakeError,
    );
    expect(await rows()).toMatchObject([{ userId: "user-a" }]);
  });

  it("listTakes returns the user's takes of a talk, oldest first", async () => {
    const talk = await talkFor("user-a");
    const other = await talkFor("user-a");
    const row = (name: string, talkId: string, createdAt: string) => ({
      userId: "user-a",
      talkId,
      kind: "talk" as const,
      blobPathname: `users/user-a/takes/${name}.webm`,
      mimeType: "audio/webm",
      durationMs: 1000,
      createdAt: new Date(createdAt),
    });
    await db
      .insert(takes)
      .values([
        row("second", talk.id, "2026-02-01T00:00:00Z"),
        row("third", talk.id, "2026-03-01T00:00:00Z"),
        row("first", talk.id, "2026-01-01T00:00:00Z"),
        row("elsewhere", other.id, "2026-01-01T00:00:00Z"),
      ]);

    const listed = await listTakes(db, "user-a", talk.id);

    expect(listed.map((take) => take.blobPathname.split("/").pop())).toEqual([
      "first.webm",
      "second.webm",
      "third.webm",
    ]);
    expect(await listTakes(db, "user-b", talk.id)).toEqual([]);
    expect(await listTakes(db, "user-a", "nope")).toEqual([]);
  });

  it("getTake returns only the user's own take", async () => {
    const mine = await createTake(db, "user-a", takeInput("user-a"));

    expect(await getTake(db, "user-a", mine.id)).toEqual(mine);
    expect(await getTake(db, "user-b", mine.id)).toBeNull();
    expect(await getTake(db, "user-a", "nope")).toBeNull();
  });

  describe("upload grants", () => {
    const grants = () => db.select().from(uploadGrants);
    const age = () =>
      db.update(uploadGrants).set({ createdAt: new Date("2020-01-01") });
    // Each test reserves for itself.
    beforeEach(async () => void (await db.delete(uploadGrants)));
    const reserve = (now?: Date) =>
      reserveUpload(db, "user-a", path, 5000, now);
    const save = (overrides: object = {}) =>
      createTake(db, "user-a", takeInput("user-a", overrides));
    const expire = () => db.update(uploadGrants).set({ state: "released" });

    it("createTake marks the grant stored, keeping the size set aside", async () => {
      await reserve();

      await save();

      expect(await grants()).toMatchObject([
        { pathname: path, userId: "user-a", bytes: 5000, state: "stored" },
      ]);
    });

    it("counts the size a token allows, however small the file saved", async () => {
      const size = 100 * 1024 * 1024;
      await reserveUpload(db, "user-a", path, size);
      store.put(path, "audio/webm", new Uint8Array(1));
      await save();

      await deleteTake(db, "user-a", TAKE_ID);

      expect(await grants()).toMatchObject([{ bytes: size, state: "pending" }]);
      const next = takePathname("user-a", OTHER_TAKE_ID, "audio/webm");
      expect(await reserveUpload(db, "user-a", next, size)).toMatchObject({
        ok: false,
        reason: "user-storage",
      });
    });

    it("never counts less than is held when the file changes under a save", async () => {
      await reserve();
      vi.mocked(head).mockImplementationOnce(async () => {
        const small = await store.head(path);
        await discardUnsavedUpload(db, "user-a", TAKE_ID, "audio/webm");
        store.put(path, "audio/webm", new Uint8Array(5000));
        return small as never;
      });

      await save();

      const [grant] = await grants();
      expect(grant!.bytes).toBeGreaterThanOrEqual(
        store.blobs.get(path)!.bytes.length,
      );
    });

    it("createTake refuses an upload with no grant, as expired", async () => {
      await expect(save()).rejects.toThrow(
        "That upload expired. Please try again.",
      );

      expect(await rows()).toEqual([]);
      expect(await grants()).toEqual([]);
      expect(store.blobs.has(path)).toBe(false);
    });

    it("createTake returns a saved take that has no grant", async () => {
      await reserve();
      const saved = await save();
      await db.delete(uploadGrants);

      expect(await save()).toEqual(saved);
      expect(del).not.toHaveBeenCalled();
    });

    it("createTake refuses a file larger than the space set aside", async () => {
      await reserve();
      store.put(path, "audio/webm", new Uint8Array(5001));

      await expect(save()).rejects.toThrow(UnusableUploadError);

      expect(await rows()).toEqual([]);
      expect(await grants()).toMatchObject([{ bytes: 5000, state: "pending" }]);
      expect(store.blobs.has(path)).toBe(false);
    });

    it("createTake allows a file of exactly the space set aside", async () => {
      await reserve();
      store.put(path, "audio/webm", new Uint8Array(5000));

      await expect(save()).resolves.toMatchObject({ id: TAKE_ID });
    });

    it("createTake refuses an expired upload, and deletes it", async () => {
      await reserve();
      await expire();

      await expect(save()).rejects.toThrow(
        "That upload expired. Please try again.",
      );

      expect(await rows()).toEqual([]);
      expect(await grants()).toMatchObject([{ state: "released" }]);
      expect(store.blobs.has(path)).toBe(false);
    });

    it("createTake and reclaiming never both win", async () => {
      await reserve(new Date("2020-01-01"));

      const [saved] = await Promise.allSettled([
        save(),
        reclaimExpiredUploads(db, new Date()),
      ]);

      const kept = saved.status === "fulfilled";
      expect(await rows()).toHaveLength(kept ? 1 : 0);
      expect(store.blobs.has(path)).toBe(kept);
      expect(await grants()).toMatchObject([
        { state: kept ? "stored" : "released" },
      ]);
    });

    it("deleteTake releases an old upload once the audio is gone", async () => {
      await reserve();
      await save();
      await age();
      vi.mocked(del).mockRejectedValueOnce(new Error("store down"));

      await expect(deleteTake(db, "user-a", TAKE_ID)).rejects.toThrow();
      expect(await grants()).toMatchObject([{ state: "stored" }]);

      await deleteTake(db, "user-a", TAKE_ID);
      expect(await grants()).toMatchObject([{ state: "released" }]);
    });

    it("goes on counting a take deleted while its token may work", async () => {
      await reserve();
      await save();

      await deleteTake(db, "user-a", TAKE_ID);

      expect(await grants()).toMatchObject([{ bytes: 5000, state: "pending" }]);
      // The same token uploads again, and is held to what is still counted.
      store.put(path, "audio/webm", new Uint8Array(5001));
      await expect(save()).rejects.toThrow(UnusableUploadError);
      // Or never saves: reclaiming deletes the name again before freeing it.
      store.put(path);
      await reclaimExpiredUploads(db, new Date(Date.now() + 2 * 60 * 60_000));
      expect(store.blobs.has(path)).toBe(false);
      expect(await grants()).toMatchObject([{ state: "released" }]);
    });

    it("keeps a refused upload's grant pending", async () => {
      await reserve();

      await expect(save({ durationMs: 3_600_000 })).rejects.toThrow(/too long/);

      expect(store.blobs.has(path)).toBe(false);
      expect(await grants()).toMatchObject([{ state: "pending" }]);
    });

    it("keeps a discarded upload's grant pending", async () => {
      await reserve();

      await discardUnsavedUpload(db, "user-a", TAKE_ID, "audio/webm");

      expect(store.blobs.has(path)).toBe(false);
      expect(await grants()).toMatchObject([{ state: "pending" }]);
    });

    it.each([
      ["old", "released"],
      ["young", "pending"],
    ])(
      "discarding a stored upload with no take, if %s, leaves it %s",
      async (which, state) => {
        await reserve();
        await save();
        await db.delete(takes);
        if (which === "old") await age();

        await discardUnsavedUpload(db, "user-a", TAKE_ID, "audio/webm");

        expect(await grants()).toMatchObject([{ state }]);
      },
    );
  });

  it("deleteTake removes blob and row", async () => {
    await createTake(db, "user-a", takeInput("user-a"));

    await deleteTake(db, "user-a", TAKE_ID);

    expect(del).toHaveBeenCalledExactlyOnceWith(path, expect.anything());
    expect(await rows()).toHaveLength(0);
  });

  it("deleteTake leaves another user's take alone", async () => {
    await createTake(db, "user-a", takeInput("user-a"));

    await deleteTake(db, "user-b", TAKE_ID);
    await deleteTake(db, "user-a", "nope");

    expect(del).not.toHaveBeenCalled();
    expect(await rows()).toHaveLength(1);
  });

  it("deleteTake keeps the row when the blob can't be deleted", async () => {
    await createTake(db, "user-a", takeInput("user-a"));
    vi.mocked(del).mockRejectedValue(new Error("store down"));

    await expect(deleteTake(db, "user-a", TAKE_ID)).rejects.toThrow();
    expect(await rows()).toHaveLength(1);
  });
});
