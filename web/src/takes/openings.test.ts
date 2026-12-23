// @vitest-environment node
import { describe, expect, it } from "vitest";
import { addTake } from "@/analysis/pipeline-testing";
import { hasAnalyses } from "@/analysis/repo";
import { analyses } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { OPENING_DAILY_ATTEMPTS } from "./limits";
import { openingsLeft } from "./repo";
import { seedUsers } from "./testing";

describe("opening attempts", () => {
  it("are limited by the day, apart from other takes", async () => {
    const db = await createTestDb();
    await seedUsers(db, "a", "b");
    const now = new Date();
    const old = new Date(now.getTime() - 25 * 60 * 60 * 1000);
    await addTake(db, "a");
    await addTake(db, "a", { kind: "opening", createdAt: old });
    await addTake(db, "b", { kind: "opening" });
    expect(await openingsLeft(db, "a", now)).toBe(OPENING_DAILY_ATTEMPTS);

    for (let i = 0; i < OPENING_DAILY_ATTEMPTS + 1; i++) {
      await addTake(db, "a", { kind: "opening" });
    }
    expect(await openingsLeft(db, "a", now)).toBe(0);
  });

  it("don't make the talk page's note about what is sent short", async () => {
    const db = await createTestDb();
    await seedUsers(db, "a");
    const { take } = await addTake(db, "a", { kind: "opening" });
    await db.insert(analyses).values({
      takeId: take.id,
      userId: "a",
      status: "done",
      talk: {} as never,
    });
    expect(await hasAnalyses(db, "a")).toBe(false);
  });
});
