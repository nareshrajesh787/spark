// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { del, head, list } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "@/account/delete-account";
import { captureConsole } from "@/auth/console-testing";
import type { Db } from "@/db/client";
import * as schema from "@/db/schema";
import { takes, uploadGrants } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import {
  GRANT_EXPIRY_MS,
  SITE_DAILY_UPLOADS,
  SITE_STORAGE_BYTES,
  UPLOAD_TOKEN_LIFETIME_MS,
  USER_DAILY_UPLOADS,
  USER_STORAGE_BYTES,
} from "./limits";
import {
  checkUpload,
  reclaimExpiredUploads,
  releaseUploads,
  releaseUserUploads,
  reserveUpload,
} from "./quota";
import { createTake } from "./repo";
import {
  fakeBlobStore,
  grantUpload,
  seedUsers,
  takeInput,
  type FakeBlobStore,
} from "./testing";

vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  del: vi.fn(),
  head: vi.fn(),
  list: vi.fn(),
}));

const MB = 1024 * 1024;
const NOW = new Date("2026-12-03T12:00:00Z");
const DAY = 24 * 60 * 60_000;

const MESSAGES = {
  "user-storage":
    "You’ve used your 150 MB of recording space. Delete a few takes, then try again. Space from recently uploaded or failed recordings frees up after about an hour.",
  "user-daily":
    "You’ve reached today’s limit of 20 uploads. Try again tomorrow.",
  "site-storage":
    "Spark’s shared recording space is full right now. Please try again later.",
  "site-daily":
    "Spark has reached today’s upload limit for everyone. Please try again tomorrow.",
} as const;

const later = (ms: number) => new Date(NOW.getTime() + ms);
/** While an upload's token, or the upload it started, may still be going. */
const young = new Date(NOW.getTime() + 60_000);
const pathOf = (userId: string, name: string | number) =>
  `users/${userId}/takes/${name}.webm`;

describe("upload limits", () => {
  it("are 150 MB and 20 a day each, 800 MB and 60 a day in all", () => {
    expect(USER_STORAGE_BYTES).toBe(150 * MB);
    expect(SITE_STORAGE_BYTES).toBe(800 * MB);
    expect(USER_DAILY_UPLOADS).toBe(20);
    expect(SITE_DAILY_UPLOADS).toBe(60);
    expect(GRANT_EXPIRY_MS).toBe(UPLOAD_TOKEN_LIFETIME_MS + 60 * 60_000);
  });
});

describe("upload quota", () => {
  let db: Db;
  let store: FakeBlobStore;

  beforeEach(async () => {
    db = await createTestDb();
    await seedUsers(db, "user-a", "user-b");
    store = fakeBlobStore();
    vi.mocked(del).mockReset().mockImplementation(store.del);
    vi.mocked(list)
      .mockReset()
      .mockImplementation(store.list as never);
  });

  afterEach(() => vi.restoreAllMocks());

  const reserve = (
    userId: string,
    name: string | number,
    bytes: number,
    now = NOW,
  ) => reserveUpload(db, userId, pathOf(userId, name), bytes, now);

  const grants = () =>
    db.select().from(uploadGrants).orderBy(uploadGrants.pathname);

  const grantOf = async (pathname: string) =>
    (
      await db
        .select()
        .from(uploadGrants)
        .where(eq(uploadGrants.pathname, pathname))
    )[0];

  const refusal = (reason: keyof typeof MESSAGES) => ({
    ok: false,
    reason,
    message: MESSAGES[reason],
  });

  /** Reserves `count` one-byte uploads for the user. */
  async function reserveMany(userId: string, count: number, now = NOW) {
    for (let i = 0; i < count; i++) {
      expect(await reserve(userId, `many-${i}`, 1, now)).toEqual({ ok: true });
    }
  }

  it("records a pending grant", async () => {
    expect(await reserve("user-a", "one", 10)).toEqual({ ok: true });

    expect(await grants()).toEqual([
      {
        pathname: pathOf("user-a", "one"),
        userId: "user-a",
        bytes: 10,
        state: "pending",
        createdAt: NOW,
      },
    ]);
  });

  it("allows a user exactly their space, and not a byte more", async () => {
    await reserve("user-a", 1, 100 * MB);

    expect(await reserve("user-a", 2, 50 * MB + 1)).toEqual(
      refusal("user-storage"),
    );
    expect(await reserve("user-a", 2, 50 * MB)).toEqual({ ok: true });
    expect(await reserve("user-a", 3, 1)).toEqual(refusal("user-storage"));
    expect(await reserve("user-b", 1, 1)).toEqual({ ok: true });
  });

  it("allows a user 20 uploads in 24 hours", async () => {
    await reserveMany("user-a", 20);

    expect(await reserve("user-a", "extra", 1, later(DAY - 1))).toEqual(
      refusal("user-daily"),
    );
    expect(await reserve("user-b", "extra", 1)).toEqual({ ok: true });
    expect(await reserve("user-a", "extra", 1, later(DAY + 1))).toEqual({
      ok: true,
    });
  });

  it("allows everyone together exactly the shared space", async () => {
    for (let i = 0; i < 8; i++) {
      expect(await reserve(`filler-${i}`, 1, 100 * MB)).toEqual({ ok: true });
    }

    expect(await reserve("user-a", 1, 1)).toEqual(refusal("site-storage"));
  });

  it("allows everyone together 60 uploads in 24 hours", async () => {
    for (const userId of ["one", "two", "three"]) {
      await reserveMany(userId, 20);
    }

    expect(await reserve("user-a", 1, 1)).toEqual(refusal("site-daily"));
    expect(await reserve("user-a", 1, 1, later(DAY + 1))).toEqual({ ok: true });
  });

  it("grants only one of two reservations that don't both fit", async () => {
    const results = await Promise.all([
      reserve("user-a", 1, 80 * MB),
      reserve("user-a", 2, 80 * MB),
    ]);

    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(await grants()).toHaveLength(1);
  });

  it.each(["pending", "stored", "released"] as const)(
    "refuses a pathname asked for again while its grant is %s",
    async (state) => {
      await reserve("user-a", "one", 100 * MB);
      await db.update(uploadGrants).set({ state });

      expect(await reserve("user-a", "one", 1, later(1000))).toMatchObject({
        ok: false,
        reason: "taken",
        message: expect.any(String),
      });
      expect(await grants()).toMatchObject([
        { bytes: 100 * MB, state, createdAt: NOW },
      ]);
    },
  );

  it("refuses another user's pathname", async () => {
    const pathname = pathOf("user-a", "one");
    await reserveUpload(db, "user-a", pathname, 10, NOW);

    expect(await reserveUpload(db, "user-b", pathname, 20, NOW)).toMatchObject({
      ok: false,
      reason: "taken",
    });
    expect(await grantOf(pathname)).toMatchObject({
      userId: "user-a",
      bytes: 10,
    });
  });

  /** Just past the time an upload's token and a slow upload are given. */
  const aged = later(GRANT_EXPIRY_MS + 1);

  const storeAll = () => db.update(uploadGrants).set({ state: "stored" });

  it("frees the space of a released upload, but not its place in the day", async () => {
    await reserveMany("user-a", 19);
    await reserve("user-a", "big", 100 * MB);
    await storeAll();

    await releaseUploads(db, [pathOf("user-a", "big")], aged);

    expect(await grantOf(pathOf("user-a", "big"))).toMatchObject({
      state: "released",
    });
    expect(
      await checkUpload(db, "user-a", 100 * MB, later(DAY + 1)),
    ).toBeNull();
    expect(await reserve("user-a", "next", 100 * MB, aged)).toEqual(
      refusal("user-daily"),
    );
  });

  it.each([
    ["by pathname", () => releaseUploads(db, [pathOf("user-a", 1)], young)],
    ["by user", () => releaseUserUploads(db, "user-a", young)],
  ])(
    "goes on counting an upload released %s while its token may work",
    async (_, release) => {
      await reserve("user-a", 1, 100 * MB);
      await storeAll();

      await release();

      expect(await grants()).toMatchObject([{ state: "pending" }]);
      expect(await reserve("user-a", 2, 100 * MB, young)).toEqual(
        refusal("user-storage"),
      );
      // Whatever has been uploaded under the name since goes before the space.
      store.put(pathOf("user-a", 1));
      expect(await reserve("user-a", 2, 100 * MB, aged)).toEqual({ ok: true });
      expect(store.blobs.size).toBe(0);
    },
  );

  it("leaves a pending grant pending, however old", async () => {
    await reserve("user-a", "one", 10);

    await releaseUploads(db, [pathOf("user-a", "one")], aged);
    await releaseUserUploads(db, "user-a", aged);
    await releaseUploads(db, [], aged);

    expect(await grants()).toMatchObject([{ state: "pending" }]);
  });

  it("releases only the user's own stored uploads", async () => {
    await reserve("user-a", "one", 10);
    await reserve("user-b", "one", 10);
    await storeAll();

    await releaseUserUploads(db, "user-a", aged);

    expect(await grants()).toMatchObject([
      { userId: "user-a", state: "released" },
      { userId: "user-b", state: "stored" },
    ]);
  });

  it.each([
    ["just made", "pending", new Date()],
    ["old", "released", new Date("2020-01-01")],
  ])("leaves a deleted account's %s upload %s", async (_, state, createdAt) => {
    await reserve("user-a", "one", 100 * MB, createdAt);
    await storeAll();
    await db.insert(takes).values({
      userId: "user-a",
      kind: "practice",
      blobPathname: pathOf("user-a", "one"),
      mimeType: "audio/webm",
      durationMs: 1000,
    });

    await deleteAccount(db, "user-a");

    expect(await grants()).toMatchObject([{ userId: "user-a", state }]);
    // Either way the space is free once the token can't be used.
    await reclaimExpiredUploads(db, new Date(Date.now() + GRANT_EXPIRY_MS));
    expect(
      (await grants()).filter((grant) => grant.state !== "released"),
    ).toEqual([]);
  });

  it("keeps a deleted account's uploads in the daily count", async () => {
    for (const userId of ["user-a", "two", "three"]) {
      await reserveMany(userId, 20);
    }

    await deleteAccount(db, "user-a");

    expect(await reserve("user-b", 1, 1)).toEqual(refusal("site-daily"));
  });

  it("checks without writing or reclaiming anything", async () => {
    await reserve("user-a", "one", 100 * MB);
    const before = await grants();

    expect(
      await checkUpload(db, "user-a", 60 * MB, later(2 * GRANT_EXPIRY_MS)),
    ).toEqual(refusal("user-storage"));
    expect(await checkUpload(db, "user-a", 50 * MB, NOW)).toBeNull();
    expect(await grants()).toEqual(before);
    expect(del).not.toHaveBeenCalled();
  });

  describe("reclaiming", () => {
    const expired = later(GRANT_EXPIRY_MS + 1);

    /** A reservation whose file arrived. */
    async function uploaded(userId: string, name: string, now = NOW) {
      await reserve(userId, name, 10, now);
      store.put(pathOf(userId, name));
      return pathOf(userId, name);
    }

    it("deletes an expired orphan and frees its space", async () => {
      const orphan = await uploaded("user-a", "orphan");

      expect(await reclaimExpiredUploads(db, expired)).toEqual({
        reclaimed: 1,
        failed: 0,
      });

      expect(store.blobs.has(orphan)).toBe(false);
      expect(await grantOf(orphan)).toMatchObject({ state: "released" });
    });

    it("leaves a saved take and a young grant", async () => {
      const saved = await uploaded("user-a", "saved");
      await db.insert(takes).values({
        userId: "user-a",
        kind: "practice",
        blobPathname: saved,
        mimeType: "audio/webm",
        durationMs: 1000,
      });
      const young = await uploaded("user-a", "young", later(1));

      expect(await reclaimExpiredUploads(db, expired)).toEqual({
        reclaimed: 0,
        failed: 0,
      });

      expect(del).not.toHaveBeenCalled();
      expect(store.blobs.size).toBe(2);
      expect(await grantOf(saved)).toMatchObject({ state: "pending" });
      expect(await grantOf(young)).toMatchObject({ state: "pending" });
    });

    it("leaves a stored grant, however old", async () => {
      await uploaded("user-a", "kept");
      await db.update(uploadGrants).set({ state: "stored" });

      await reclaimExpiredUploads(db, expired);

      expect(del).not.toHaveBeenCalled();
    });

    it("keeps a grant pending when its file can't be deleted", async () => {
      const stuck = await uploaded("user-a", "stuck");
      const orphan = await uploaded("user-b", "orphan");
      vi.mocked(del).mockImplementation(async (pathnames) => {
        if (pathnames === stuck) throw new Error("down");
        await store.del(pathnames);
      });
      const output = captureConsole();

      expect(await reclaimExpiredUploads(db, expired)).toEqual({
        reclaimed: 1,
        failed: 1,
      });

      expect(await grantOf(stuck)).toMatchObject({ state: "pending" });
      expect(await grantOf(orphan)).toMatchObject({ state: "released" });
      expect(output()).toContain("Reclaiming an expired upload failed");
      expect(output()).not.toContain(stuck);
    });

    it("can be limited to one user", async () => {
      await uploaded("user-a", "mine");
      const theirs = await uploaded("user-b", "theirs");

      await reclaimExpiredUploads(db, expired, "user-a");

      expect([...store.blobs.keys()]).toEqual([theirs]);
    });

    it("happens to the user's own expired uploads before they reserve", async () => {
      await reserve("user-a", "one", 100 * MB);
      await reserve("user-b", "one", 100 * MB);

      expect(await reserve("user-a", "two", 100 * MB, expired)).toEqual({
        ok: true,
      });

      expect(del).toHaveBeenCalledExactlyOnceWith(
        pathOf("user-a", "one"),
        expect.anything(),
      );
      expect(await grantOf(pathOf("user-b", "one"))).toMatchObject({
        state: "pending",
      });
    });

    it("stops at the first failed delete when someone is waiting", async () => {
      for (const name of ["a", "b", "c"]) await uploaded("user-a", name);
      vi.mocked(del).mockRejectedValue(new Error("down"));
      captureConsole();

      expect(await reclaimExpiredUploads(db, expired, "user-a")).toEqual({
        reclaimed: 0,
        failed: 1,
      });

      expect(del).toHaveBeenCalledOnce();
      expect(await grants()).toMatchObject(Array(3).fill({ state: "pending" }));
    });

    it("reclaims only a few at a time when someone is waiting", async () => {
      for (let i = 0; i < 7; i++) await uploaded("user-a", `${i}`);

      expect(await reclaimExpiredUploads(db, expired, "user-a")).toEqual({
        reclaimed: 5,
        failed: 0,
      });
      expect(store.blobs.size).toBe(2);

      // The daily run takes them all.
      expect(await reclaimExpiredUploads(db, expired)).toEqual({
        reclaimed: 2,
        failed: 0,
      });
    });

    describe("released grants too old to count", () => {
      const old = later(DAY + 1);

      async function releasedUpload() {
        const pathname = await uploaded("user-a", "orphan");
        await reclaimExpiredUploads(db, expired);
        return pathname;
      }

      it("are kept until then", async () => {
        await releasedUpload();

        await reclaimExpiredUploads(db, later(DAY - 1));

        expect(await grants()).toHaveLength(1);
      });

      it("are dropped, after their file is deleted once more", async () => {
        const pathname = await releasedUpload();
        // An upload that finished after the grant was reclaimed.
        store.put(pathname);

        expect(await reclaimExpiredUploads(db, old)).toEqual({
          reclaimed: 0,
          failed: 0,
        });

        expect(store.blobs.size).toBe(0);
        expect(await grants()).toEqual([]);
      });

      it("are kept while their file can't be deleted", async () => {
        await releasedUpload();
        vi.mocked(del).mockRejectedValue(new Error("down"));
        captureConsole();

        expect(await reclaimExpiredUploads(db, old)).toEqual({
          reclaimed: 0,
          failed: 1,
        });

        expect(await grants()).toMatchObject([{ state: "released" }]);
      });

      it("never cost a take its audio", async () => {
        const pathname = await releasedUpload();
        store.put(pathname);
        await db.insert(takes).values({
          userId: "user-a",
          kind: "practice",
          blobPathname: pathname,
          mimeType: "audio/webm",
          durationMs: 1000,
        });

        await reclaimExpiredUploads(db, old);

        expect(store.blobs.has(pathname)).toBe(true);
        expect(await grants()).toHaveLength(1);
      });

      it("are left to the daily run", async () => {
        await releasedUpload();

        await reclaimExpiredUploads(db, old, "user-a");

        expect(await grants()).toHaveLength(1);
      });
    });
  });
});

// PGlite has one connection, so its transactions never overlap and the test of
// two reservations can't tell whether the lock is there. These can.
describe("the upload lock", () => {
  const pathname = takeInput("user-a").blobPathname;

  /** A database that notes the statements each transaction runs. */
  async function watchedDb() {
    const queries: string[] = [];
    const db = drizzle(new PGlite(), {
      schema,
      logger: { logQuery: (query) => void queries.push(query) },
    });
    await migrate(db, {
      migrationsFolder: fileURLToPath(
        new URL("../../drizzle", import.meta.url),
      ),
    });
    await seedUsers(db, "user-a");
    const transactions: { queries: string[]; locks: number }[] = [];
    const run = db.transaction.bind(db);
    vi.spyOn(db, "transaction").mockImplementation((work, config) =>
      run(async (tx) => {
        const from = queries.length;
        const result = await work(tx);
        const made = queries.slice(from);
        const held = await tx.execute(
          "select 1 from pg_locks where locktype = 'advisory'",
        );
        transactions.push({ queries: made, locks: held.rows.length });
        return result;
      }, config),
    );
    const locksLeft = async () =>
      (await db.execute("select 1 from pg_locks where locktype = 'advisory'"))
        .rows.length;
    return { db, transactions, locksLeft };
  }

  const LOCK = "pg_advisory_xact_lock(hashtext('upload_grants'))";

  afterEach(() => vi.restoreAllMocks());

  it("is taken before a reservation is checked or written", async () => {
    const { db, transactions, locksLeft } = await watchedDb();

    await reserveUpload(db, "user-a", pathname, 1, NOW);

    // The last transaction is the reservation; reclaiming comes first.
    const { queries, locks } = transactions.at(-1)!;
    expect(queries[0]).toContain(LOCK);
    expect(queries.some((query) => query.startsWith("insert"))).toBe(true);
    expect(locks).toBe(1);
    expect(await locksLeft()).toBe(0);
  });

  it("is held while a take is saved and its upload marked stored", async () => {
    const { db, transactions, locksLeft } = await watchedDb();
    const store = fakeBlobStore();
    store.put(pathname);
    vi.mocked(head)
      .mockReset()
      .mockImplementation(store.head as never);

    await grantUpload(db, "user-a");

    await createTake(db, "user-a", takeInput("user-a"));

    expect(transactions).toHaveLength(1);
    const { queries, locks } = transactions[0]!;
    expect(queries.map((query) => query.split(" ")[0])).toEqual([
      "insert",
      "select",
      "select",
      "update",
    ]);
    expect(queries[0]).toContain('"takes"');
    expect(queries[1]).toContain(LOCK);
    expect(locks).toBe(1);
    expect(await locksLeft()).toBe(0);
  });
});
