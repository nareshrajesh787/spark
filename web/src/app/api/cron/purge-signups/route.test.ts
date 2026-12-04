// @vitest-environment node
import { del, list } from "@vercel/blob";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import { deleteAccount } from "@/account/delete-account";
import type { Db } from "@/db/client";
import { analysisCharges, deletedUsers, uploadGrants, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { fakeBlobStore, type FakeBlobStore } from "@/takes/testing";
import { GET } from "./route";

const request = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock("@/db/client", () => ({ getDb: () => request.db }));
vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  del: vi.fn(),
  list: vi.fn(),
}));

const SECRET = "cron-secret-for-tests";

const call = (authorization?: string) =>
  GET(
    new Request("http://localhost/api/cron/purge-signups", {
      headers: authorization ? { authorization } : {},
    }),
  );

describe("purge-signups cron route", () => {
  let db: Db;
  let store: FakeBlobStore;

  beforeEach(async () => {
    store = fakeBlobStore();
    vi.mocked(del).mockReset().mockImplementation(store.del);
    vi.mocked(list)
      .mockReset()
      .mockImplementation(store.list as never);
    db = await createTestDb();
    request.db = db;
    await db.insert(user).values({
      id: "old",
      name: "old",
      email: "old@example.test",
      createdAt: new Date("2020-01-01"),
    });
    vi.stubEnv("CRON_SECRET", SECRET);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("purges for a caller with the secret", async () => {
    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      purged: 1,
      swept: 0,
      failed: 0,
      reclaimed: 0,
      unreclaimed: 0,
      transcriptsRemoved: 0,
      transcriptsFailed: 0,
    });
    expect(await db.select().from(user)).toEqual([]);
  });

  /** An account deleted 90 minutes ago, then a file that arrived late. */
  async function lateUploadAfterDeletion() {
    await deleteAccount(db, "old");
    store.put("users/old/takes/late.webm");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 90 * 60_000);
  }

  it("sweeps up after a deleted account and drops its tombstone", async () => {
    await lateUploadAfterDeletion();

    const response = await call(`Bearer ${SECRET}`);

    expect(await response.json()).toMatchObject({
      purged: 0,
      swept: 1,
      failed: 0,
    });
    expect(store.blobs.size).toBe(0);
    expect(await db.select().from(deletedUsers)).toEqual([]);
  });

  it("reports a sweep that failed, keeping its tombstone", async () => {
    await lateUploadAfterDeletion();
    vi.mocked(del).mockRejectedValue(new Error("down"));
    captureConsole();

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ swept: 0, failed: 1 });
    expect(await db.select().from(deletedUsers)).toHaveLength(1);
  });

  /** An upload allowed long ago, whose file never became a take. */
  async function abandonedUpload() {
    const pathname = "users/someone/takes/orphan.webm";
    await db.insert(uploadGrants).values({
      pathname,
      userId: "someone",
      bytes: 10,
      state: "pending",
      createdAt: new Date("2020-01-01"),
    });
    store.put(pathname);
    return pathname;
  }

  it("reclaims abandoned uploads", async () => {
    const pathname = await abandonedUpload();

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      reclaimed: 1,
      unreclaimed: 0,
    });
    expect(store.blobs.has(pathname)).toBe(false);
  });

  it("reports an upload it couldn't reclaim", async () => {
    await abandonedUpload();
    vi.mocked(del).mockRejectedValue(new Error("down"));
    captureConsole();

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      reclaimed: 0,
      unreclaimed: 1,
    });
  });

  it("reports reclaiming that failed outright", async () => {
    await db.execute(sql`alter table "upload_grants" rename to "gone"`);
    const output = captureConsole();

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(500);
    expect(output()).toContain("Reclaiming expired uploads failed");
    expect(await db.select().from(user)).toEqual([]);
  });

  /** A transcript left at the provider by a take since deleted. */
  const orphanedTranscript = () =>
    db.insert(analysisCharges).values({
      id: "gone:1",
      analysisId: crypto.randomUUID(),
      takeId: crypto.randomUUID(),
      userId: "someone",
      reservedUsd: 0.1,
      providerJobId: "job-1",
    });

  it("removes transcripts left at the provider", async () => {
    await orphanedTranscript();
    vi.stubEnv("ASSEMBLYAI_API_KEY", "test-key");
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}"));

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ transcriptsRemoved: 1 });
    expect(fetch.mock.calls[0]![1]).toMatchObject({ method: "DELETE" });
  });

  it("reports a transcript it couldn't remove", async () => {
    await orphanedTranscript();
    vi.stubEnv("ASSEMBLYAI_API_KEY", "");
    captureConsole();

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ transcriptsFailed: 1 });
  });

  it("still sweeps when purging fails", async () => {
    await lateUploadAfterDeletion();
    await db.execute(sql`alter table "user" rename to "gone"`);
    captureConsole();

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(500);
    expect(store.blobs.size).toBe(0);
  });

  it.each([
    undefined,
    SECRET,
    "Bearer wrong",
    `Bearer ${SECRET}x`,
    `bearer ${SECRET}`,
  ])("refuses %j", async (authorization) => {
    const response = await call(authorization);

    expect(response.status).toBe(401);
    expect(await db.select().from(user)).toHaveLength(1);
  });

  it.each(["", undefined])(
    "refuses everyone while no secret is set (%j)",
    async (secret) => {
      vi.stubEnv("CRON_SECRET", secret);

      for (const header of ["Bearer ", "Bearer undefined"]) {
        expect((await call(header)).status).toBe(401);
      }
      expect(await db.select().from(user)).toHaveLength(1);
    },
  );

  it("answers 500 without leaking the query when the database fails", async () => {
    await db.execute(sql`alter table "user" rename to "gone"`);
    const output = captureConsole();

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("");
    expect(output()).toContain("42P01");
    expect(output()).not.toContain("birth_date");
  });
});
