// @vitest-environment node
import { del, list } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import { post, signUpBody, testAuth } from "@/auth/testing";
import type { Db } from "@/db/client";
import {
  account,
  session,
  takes,
  talks,
  user,
  verification,
} from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { fakeBlobStore, type FakeBlobStore } from "@/takes/testing";
import { deleteAccount, purgeAbandonedSignUps } from "./delete-account";

vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  del: vi.fn(),
  list: vi.fn(),
}));

describe("deleteAccount", () => {
  let db: Db;
  let store: FakeBlobStore;
  let mine: { id: string; email: string };
  let theirs: { id: string; email: string };

  /** A signed-up user with a session, a talk, a saved take and its audio. */
  async function member(email: string) {
    const auth = testAuth(db);
    await auth.handler(post("/sign-up/email", signUpBody({ email })));
    const [row] = await db.select().from(user).where(eq(user.email, email));
    const [talk] = await db
      .insert(talks)
      .values({ userId: row!.id, title: "Mine" })
      .returning();
    const pathname = `users/${row!.id}/takes/saved.webm`;
    await db.insert(takes).values({
      userId: row!.id,
      talkId: talk!.id,
      kind: "talk",
      blobPathname: pathname,
      mimeType: "audio/webm",
      durationMs: 1000,
    });
    store.put(pathname);
    return row!;
  }

  const blobsOf = (userId: string) =>
    [...store.blobs.keys()].filter((path) =>
      path.startsWith(`users/${userId}/`),
    );

  const rowsOf = async (userId: string) => ({
    user: await db.select().from(user).where(eq(user.id, userId)),
    session: await db.select().from(session).where(eq(session.userId, userId)),
    account: await db.select().from(account).where(eq(account.userId, userId)),
    talks: await db.select().from(talks).where(eq(talks.userId, userId)),
    takes: await db.select().from(takes).where(eq(takes.userId, userId)),
  });

  const counts = async (userId: string) =>
    Object.fromEntries(
      Object.entries(await rowsOf(userId)).map(([name, rows]) => [
        name,
        rows.length,
      ]),
    );

  const ALL = { user: 1, session: 1, account: 1, talks: 1, takes: 1 };
  const NONE = { user: 0, session: 0, account: 0, talks: 0, takes: 0 };

  beforeEach(async () => {
    db = await createTestDb();
    store = fakeBlobStore();
    vi.mocked(del).mockReset().mockImplementation(store.del);
    vi.mocked(list)
      .mockReset()
      .mockImplementation(store.list as never);
    mine = await member("sam@example.test");
    theirs = await member("alex@example.test");
  });

  afterEach(() => vi.restoreAllMocks());

  it("removes all blobs under the user prefix across pages", async () => {
    // One saved take and two uploads that were never saved.
    store.put(`users/${mine.id}/takes/orphan.webm`);
    store.put(`users/${mine.id}/takes/stray.mp4`);
    store.options.pageSize = 2;

    await deleteAccount(db, mine.id);

    expect(blobsOf(mine.id)).toEqual([]);
    const cursors = vi.mocked(list).mock.calls.map(([call]) => call?.cursor);
    expect(cursors.slice(0, 2)).toEqual([undefined, expect.any(String)]);
  });

  it("leaves other users' data intact", async () => {
    // A folder whose name merely starts with the same characters.
    const lookalike = `users/${mine.id}x/takes/other.webm`;
    store.put(lookalike);
    await db.insert(verification).values({
      id: "theirs",
      identifier: "reset-password:theirs",
      value: theirs.id,
      expiresAt: new Date(),
    });

    await deleteAccount(db, mine.id);

    expect(await counts(theirs.id)).toEqual(ALL);
    expect(blobsOf(theirs.id)).toHaveLength(1);
    expect(store.blobs.has(lookalike)).toBe(true);
    expect(await db.select().from(verification)).toHaveLength(1);
  });

  it("removes the user and sessions", async () => {
    await db.insert(verification).values(
      [
        { identifier: "reset-password:token", value: mine.id },
        { identifier: mine.email, value: "code" },
      ].map((row, i) => ({ ...row, id: `v${i}`, expiresAt: new Date() })),
    );
    expect(await counts(mine.id)).toEqual(ALL);

    await deleteAccount(db, mine.id);

    expect(await counts(mine.id)).toEqual(NONE);
    expect(await db.select().from(verification)).toEqual([]);
  });

  it.each([
    ["listing", () => vi.mocked(list).mockRejectedValueOnce(new Error("down"))],
    ["deleting", () => vi.mocked(del).mockRejectedValueOnce(new Error("down"))],
    [
      "deleting a later page",
      () =>
        vi
          .mocked(del)
          .mockImplementationOnce(store.del)
          .mockRejectedValueOnce(new Error("down")),
    ],
  ])("keeps every row when %s fails, and can be retried", async (_n, fail) => {
    store.put(`users/${mine.id}/takes/orphan.webm`);
    store.options.pageSize = 1;
    fail();

    await expect(deleteAccount(db, mine.id)).rejects.toThrow("down");

    expect(await counts(mine.id)).toEqual(ALL);
    expect(blobsOf(mine.id).length).toBeGreaterThan(0);

    await deleteAccount(db, mine.id);

    expect(await counts(mine.id)).toEqual(NONE);
    expect(blobsOf(mine.id)).toEqual([]);
  });

  it("sweeps again for an upload that lands during the deletion", async () => {
    const late = `users/${mine.id}/takes/late.webm`;
    vi.mocked(list).mockImplementationOnce((async (call: never) => {
      const page = await store.list(call);
      // Arrives after the first sweep has looked.
      store.put(late);
      return page;
    }) as never);

    await deleteAccount(db, mine.id);

    expect(blobsOf(mine.id)).toEqual([]);
  });

  it("finishes, and records the folder, if only the second sweep fails", async () => {
    vi.mocked(list)
      .mockImplementationOnce(store.list as never)
      .mockRejectedValueOnce(new Error("down"));
    const output = captureConsole();

    await deleteAccount(db, mine.id);

    expect(await counts(mine.id)).toEqual(NONE);
    expect(output()).toContain(`users/${mine.id}/`);
    expect(output()).not.toContain(mine.email);
  });

  it("can run again after the account is gone, sweeping what remains", async () => {
    await deleteAccount(db, mine.id);
    store.put(`users/${mine.id}/takes/very-late.webm`);

    await deleteAccount(db, mine.id);

    expect(blobsOf(mine.id)).toEqual([]);
    expect(await counts(theirs.id)).toEqual(ALL);
  });
});

describe("purgeAbandonedSignUps", () => {
  const NOW = new Date("2026-12-02T12:00:00Z");
  const hoursAgo = (hours: number) =>
    new Date(NOW.getTime() - hours * 3600_000);

  let db: Db;

  const add = (id: string, birthDate: string | null, createdAt: Date) =>
    db
      .insert(user)
      .values({ id, name: id, email: `${id}@x.test`, birthDate, createdAt });

  beforeEach(async () => {
    db = await createTestDb();
  });

  it("deletes only accounts with no birth date older than 24 hours", async () => {
    await add("abandoned", null, hoursAgo(25));
    await add("just-over", null, new Date(hoursAgo(24).getTime() - 1));
    await add("exactly-a-day", null, hoursAgo(24));
    await add("recent", null, hoursAgo(1));
    await add("member", "2000-01-01", hoursAgo(1000));
    for (const userId of ["abandoned", "member"]) {
      await db.insert(session).values({
        id: userId,
        userId,
        token: userId,
        expiresAt: NOW,
      });
      await db.insert(account).values({
        id: userId,
        userId,
        accountId: userId,
        providerId: "google",
      });
    }

    expect(await purgeAbandonedSignUps(db, NOW)).toBe(2);

    const ids = (await db.select().from(user)).map((row) => row.id);
    expect(ids.sort()).toEqual(["exactly-a-day", "member", "recent"]);
    expect(await db.select().from(session)).toMatchObject([{ id: "member" }]);
    expect(await db.select().from(account)).toMatchObject([{ id: "member" }]);
  });

  it("does nothing when there is nothing to purge", async () => {
    expect(await purgeAbandonedSignUps(db, NOW)).toBe(0);
  });
});
