// @vitest-environment node
import { del, head } from "@vercel/blob";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import { takes, talks, uploadGrants, user } from "@/db/schema";
import { eq } from "drizzle-orm";
import { createTestDb } from "@/db/test-db";
import { createTake, TalkNotFoundError } from "@/takes/repo";
import { fakeBlobStore, takeInput, type FakeBlobStore } from "@/takes/testing";
import {
  createTalk,
  deleteTalk,
  deleteTalkRow,
  getTalk,
  listTalks,
  updateTalkScript,
} from "./repo";
import { talkInputSchema } from "./schema";

vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  head: vi.fn(),
  del: vi.fn(),
}));

const input = (overrides: object = {}) =>
  talkInputSchema.parse({ title: "My talk", ...overrides });

const takeFor = (userId: string, talkId: string, name: string) => ({
  userId,
  talkId,
  kind: "talk" as const,
  blobPathname: `users/${userId}/takes/${name}.webm`,
  mimeType: "audio/webm",
  durationMs: 1000,
});

describe("talk repository", () => {
  let db: Db;

  beforeEach(async () => {
    db = await createTestDb();
    await db.insert(user).values(
      ["user-a", "user-b"].map((id) => ({
        id,
        name: id,
        email: `${id}@example.test`,
      })),
    );
  });

  describe("updateTalkScript", () => {
    const mine = () => createTalk(db, "user-a", input({ script: "Before" }));
    const stored = async () => (await db.select().from(talks))[0]!.script;

    it("changes the owner's script", async () => {
      const talk = await mine();

      expect(await updateTalkScript(db, "user-a", talk.id, "After")).toBe(true);
      expect(await stored()).toBe("After");
    });

    it("takes a script of exactly the limit, and an empty one", async () => {
      const talk = await mine();
      const longest = "x".repeat(50_000);

      expect(await updateTalkScript(db, "user-a", talk.id, longest)).toBe(true);
      expect(await updateTalkScript(db, "user-a", talk.id, "")).toBe(true);
      expect(await stored()).toBe("");
    });

    it("leaves another user's talk alone", async () => {
      const talk = await mine();

      expect(await updateTalkScript(db, "user-b", talk.id, "Theirs")).toBe(
        false,
      );
      expect(await stored()).toBe("Before");
    });

    it.each([
      ["too long", "x".repeat(50_001)],
      ["holding NUL", "a\u0000b"],
      ["not text", 42],
      ["missing", undefined],
    ])("refuses a script that is %s", async (_, script) => {
      const talk = await mine();

      expect(await updateTalkScript(db, "user-a", talk.id, script)).toBe(false);
      expect(await stored()).toBe("Before");
    });

    it("misses a malformed id", async () => {
      expect(await updateTalkScript(db, "user-a", "nonsense", "x")).toBe(false);
    });
  });

  it("createTalk then listTalks returns it", async () => {
    const created = await createTalk(
      db,
      "user-a",
      input({
        description: "About otters",
        type: "pitch",
        goals: ["Slow down", "Fewer filler words"],
        timeLimitMinSec: 240,
        timeLimitMaxSec: 300,
        talkDate: "2026-12-11",
      }),
    );

    expect(created).toMatchObject({
      userId: "user-a",
      title: "My talk",
      description: "About otters",
      type: "pitch",
      goals: ["Slow down", "Fewer filler words"],
      timeLimitMinSec: 240,
      timeLimitMaxSec: 300,
      talkDate: "2026-12-11",
      hasQa: true,
    });
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(await listTalks(db, "user-a")).toEqual([created]);
  });

  it("createTalk takes the owner from its argument, never from the input", async () => {
    const created = await createTalk(db, "user-a", {
      ...input(),
      userId: "user-b",
    } as ReturnType<typeof input>);

    expect(created.userId).toBe("user-a");
  });

  it("listTalks returns newest first", async () => {
    const row = (title: string, createdAt: string) => ({
      userId: "user-a",
      title,
      createdAt: new Date(createdAt),
    });
    await db
      .insert(talks)
      .values([
        row("middle", "2026-02-01T00:00:00Z"),
        row("oldest", "2026-01-01T00:00:00Z"),
        row("newest", "2026-03-01T00:00:00Z"),
      ]);

    const titles = (await listTalks(db, "user-a")).map((talk) => talk.title);
    expect(titles).toEqual(["newest", "middle", "oldest"]);
  });

  it("listTalks only returns the user's talks", async () => {
    const mine = await createTalk(db, "user-a", input({ title: "Mine" }));
    await createTalk(db, "user-b", input({ title: "Theirs" }));

    expect(await listTalks(db, "user-a")).toEqual([mine]);
  });

  it("getTalk returns the user's own talk", async () => {
    const mine = await createTalk(db, "user-a", input());

    expect(await getTalk(db, "user-a", mine.id)).toEqual(mine);
  });

  it("getTalk returns null for other user", async () => {
    const mine = await createTalk(db, "user-a", input());

    expect(await getTalk(db, "user-b", mine.id)).toBeNull();
  });

  it("getTalk returns null for an id that is not a uuid", async () => {
    expect(await getTalk(db, "user-a", "not-a-uuid")).toBeNull();
  });

  it("deleteTalkRow cascades takes", async () => {
    const doomed = await createTalk(db, "user-a", input());
    const kept = await createTalk(db, "user-a", input());
    await db
      .insert(takes)
      .values([
        takeFor("user-a", doomed.id, "one"),
        takeFor("user-a", doomed.id, "two"),
        takeFor("user-a", kept.id, "three"),
      ]);

    await deleteTalkRow(db, "user-a", doomed.id);

    expect(await listTalks(db, "user-a")).toEqual([kept]);
    const remaining = await db.select().from(takes);
    expect(remaining.map((take) => take.talkId)).toEqual([kept.id]);
    expect(remaining[0]?.status).toBe("uploaded");
  });

  it("deleteTalkRow leaves another user's talk and takes alone", async () => {
    const mine = await createTalk(db, "user-a", input());
    await db.insert(takes).values(takeFor("user-a", mine.id, "one"));

    await deleteTalkRow(db, "user-b", mine.id);
    await deleteTalkRow(db, "user-a", "not-a-uuid");

    expect(await listTalks(db, "user-a")).toEqual([mine]);
    expect(await db.select().from(takes)).toHaveLength(1);
  });

  describe("deleteTalk", () => {
    let store: FakeBlobStore;

    beforeEach(() => {
      store = fakeBlobStore();
      vi.mocked(del).mockReset().mockImplementation(store.del);
      vi.mocked(head)
        .mockReset()
        .mockImplementation(store.head as never);
    });

    /** A talk with takes, their audio in the store. */
    async function talkWithTakes(userId: string, ...names: string[]) {
      const talk = await createTalk(db, userId, input());
      for (const name of names) {
        const take = takeFor(userId, talk.id, name);
        await db.insert(takes).values(take);
        store.put(take.blobPathname);
      }
      return talk;
    }

    it("deleteTalk removes all take blobs then rows", async () => {
      const doomed = await talkWithTakes("user-a", "one", "two");
      const kept = await talkWithTakes("user-a", "three");

      await deleteTalk(db, "user-a", doomed.id);

      expect([...store.blobs.keys()]).toEqual([
        "users/user-a/takes/three.webm",
      ]);
      expect(await listTalks(db, "user-a")).toEqual([kept]);
      expect(await db.select().from(takes)).toMatchObject([
        { talkId: kept.id },
      ]);
    });

    it("deleteTalk releases the uploads of its takes, and no others", async () => {
      const doomed = await talkWithTakes("user-a", "one");
      await talkWithTakes("user-a", "two");
      await db.insert(uploadGrants).values(
        ["one", "two"].map((name) => ({
          pathname: `users/user-a/takes/${name}.webm`,
          userId: "user-a",
          bytes: 10,
          state: "stored" as const,
          createdAt: new Date("2020-01-01"),
        })),
      );
      const states = async () =>
        (
          await db.select().from(uploadGrants).orderBy(uploadGrants.pathname)
        ).map((grant) => grant.state);
      vi.mocked(del).mockRejectedValueOnce(new Error("store down"));

      await expect(deleteTalk(db, "user-a", doomed.id)).rejects.toThrow();
      expect(await states()).toEqual(["stored", "stored"]);

      await deleteTalk(db, "user-a", doomed.id);
      expect(await states()).toEqual(["released", "stored"]);
    });

    it("keeps the rows when the blob store fails, so it can be retried", async () => {
      const talk = await talkWithTakes("user-a", "one", "two");
      vi.mocked(del).mockRejectedValueOnce(new Error("store down"));

      await expect(deleteTalk(db, "user-a", talk.id)).rejects.toThrow(
        "store down",
      );
      expect(await listTalks(db, "user-a")).toEqual([talk]);
      expect(await db.select().from(takes)).toHaveLength(2);

      await deleteTalk(db, "user-a", talk.id);

      expect(store.blobs.size).toBe(0);
      expect(await db.select().from(talks)).toEqual([]);
    });

    it("leaves another user's talk and audio alone", async () => {
      const mine = await talkWithTakes("user-a", "one");

      await deleteTalk(db, "user-b", mine.id);
      await deleteTalk(db, "user-a", "not-a-uuid");

      expect(del).not.toHaveBeenCalled();
      expect(await listTalks(db, "user-a")).toEqual([mine]);
      expect(await db.select().from(takes)).toHaveLength(1);
    });

    it("deletes a talk with no takes without calling the store", async () => {
      const talk = await createTalk(db, "user-a", input());

      await deleteTalk(db, "user-a", talk.id);

      expect(del).not.toHaveBeenCalled();
      expect(await listTalks(db, "user-a")).toEqual([]);
    });

    it("doesn't strand a take saved while the talk is being deleted", async () => {
      const talk = await talkWithTakes("user-a", "one");
      const late = takeInput("user-a", { talkId: talk.id, kind: "talk" });
      store.put(late.blobPathname);
      let saving: Promise<unknown> | undefined;
      vi.mocked(del).mockImplementationOnce(async (pathnames) => {
        // Not awaited: it has to wait for the deletion to finish.
        saving = createTake(db, "user-a", late).catch((error) => error);
        await new Promise((resolve) => setTimeout(resolve, 20));
        await store.del(pathnames as string);
      });

      await deleteTalk(db, "user-a", talk.id);

      expect(await saving).toBeInstanceOf(TalkNotFoundError);
      expect(store.blobs.size).toBe(0);
      expect(await db.select().from(takes)).toEqual([]);
    });
  });

  it("rejects a take whose user differs from the talk owner", async () => {
    const mine = await createTalk(db, "user-a", input());

    await expect(
      db.insert(takes).values(takeFor("user-b", mine.id, "intruder")),
    ).rejects.toMatchObject({
      cause: { constraint: "takes_talk_id_user_id_talks_id_user_id_fk" },
    });
    expect(await db.select().from(takes)).toHaveLength(0);
  });

  it("allows a take that belongs to no talk", async () => {
    await db
      .insert(takes)
      .values({ ...takeFor("user-a", "", "loose"), talkId: null });

    expect(await db.select().from(takes)).toHaveLength(1);
  });

  it("rejects a second take with the same blob pathname", async () => {
    const mine = await createTalk(db, "user-a", input());
    const take = takeFor("user-a", mine.id, "same");
    await db.insert(takes).values(take);

    await expect(db.insert(takes).values(take)).rejects.toThrow();
  });

  it("rejects a talk for a user that doesn't exist", async () => {
    await expect(createTalk(db, "nobody", input())).rejects.toMatchObject({
      cause: { constraint: "talks_user_id_user_id_fk" },
    });
  });

  it("deleting a user removes their talks and takes, and no one else's", async () => {
    const mine = await createTalk(db, "user-a", input());
    const theirs = await createTalk(db, "user-b", input());
    await db
      .insert(takes)
      .values([
        takeFor("user-a", mine.id, "one"),
        { ...takeFor("user-a", "", "loose"), talkId: null },
        takeFor("user-b", theirs.id, "two"),
      ]);

    await db.delete(user).where(eq(user.id, "user-a"));

    expect(await db.select().from(talks)).toEqual([theirs]);
    const remaining = await db.select().from(takes);
    expect(remaining.map((take) => take.userId)).toEqual(["user-b"]);
  });
});
