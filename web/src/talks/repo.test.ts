// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { takes, talks, user } from "@/db/schema";
import { eq } from "drizzle-orm";
import { createTestDb } from "@/db/test-db";
import { createTalk, deleteTalkRow, getTalk, listTalks } from "./repo";
import { talkInputSchema } from "./schema";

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
