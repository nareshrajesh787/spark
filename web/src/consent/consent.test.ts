// @vitest-environment node
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { consents, user } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import { hasConsented, recordConsent } from "./repo";
import { CONSENT_VERSION } from "./version";

describe("consent", () => {
  let db: Db;
  const NOW = new Date("2026-12-22T10:00:00Z");

  beforeEach(async () => {
    db = await createTestDb();
    await seedUsers(db, "user-a", "user-b");
  });

  it("is not given until it is recorded", async () => {
    expect(await hasConsented(db, "user-a")).toBe(false);
  });

  it("records the version and the time, once, for that account", async () => {
    await recordConsent(db, "user-a", NOW);
    await recordConsent(db, "user-a", new Date("2026-12-23T10:00:00Z"));

    expect(await db.select().from(consents)).toEqual([
      { userId: "user-a", version: CONSENT_VERSION, acceptedAt: NOW },
    ]);
    expect(await hasConsented(db, "user-a")).toBe(true);
    expect(await hasConsented(db, "user-b")).toBe(false);
  });

  it("does not stand for a later version", async () => {
    await db
      .insert(consents)
      .values({ userId: "user-a", version: "2000-01-01", acceptedAt: NOW });

    expect(await hasConsented(db, "user-a")).toBe(false);
  });

  it("goes with the account", async () => {
    await recordConsent(db, "user-a", NOW);
    await db.delete(user).where(eq(user.id, "user-a"));

    expect(await db.select().from(consents)).toEqual([]);
  });
});
