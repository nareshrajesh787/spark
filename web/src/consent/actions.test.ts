// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { currentUser } from "@/auth/session";
import type { Db } from "@/db/client";
import { consents } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import { giveConsent } from "./actions";
import { CONSENT_VERSION } from "./version";

const app = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/db/client", () => ({ getDb: () => app.db }));
vi.mock("@/auth/session", () => ({
  currentUser: vi.fn(),
  SIGNED_OUT: "signed out",
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

describe("giveConsent", () => {
  let db: Db;

  beforeEach(async () => {
    db = await createTestDb();
    app.db = db;
    await seedUsers(db, "me");
    vi.mocked(currentUser)
      .mockReset()
      .mockResolvedValue({ id: "me", name: "me", email: "me@example.test" });
  });

  it("records it for the signed-in user", async () => {
    expect(await giveConsent(CONSENT_VERSION)).toEqual({});
    expect(await db.select().from(consents)).toMatchObject([{ userId: "me" }]);
  });

  it("refuses someone signed out", async () => {
    vi.mocked(currentUser).mockResolvedValue(null);

    expect(await giveConsent(CONSENT_VERSION)).toEqual({ error: "signed out" });
    expect(await db.select().from(consents)).toEqual([]);
  });

  it("refuses a version that is no longer asked", async () => {
    expect((await giveConsent("2000-01-01")).error).toMatch(/Reload/);
    expect(await db.select().from(consents)).toEqual([]);
  });
});
