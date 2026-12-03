// @vitest-environment node
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import type { Db } from "@/db/client";
import { user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { GET } from "./route";

const request = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock("@/db/client", () => ({ getDb: () => request.db }));

const SECRET = "cron-secret-for-tests";

const call = (authorization?: string) =>
  GET(
    new Request("http://localhost/api/cron/purge-signups", {
      headers: authorization ? { authorization } : {},
    }),
  );

describe("purge-signups cron route", () => {
  let db: Db;

  beforeEach(async () => {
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
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("purges for a caller with the secret", async () => {
    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ purged: 1 });
    expect(await db.select().from(user)).toEqual([]);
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
