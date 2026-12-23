// @vitest-environment node
import { describe, expect, it } from "vitest";
import { addTake } from "@/analysis/pipeline-testing";
import { analyses, fixRatings } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import { funnelCounts } from "./counts";

describe("funnel counts", () => {
  it("counts each step by account", async () => {
    const db = await createTestDb();
    await seedUsers(db, "a", "b", "c", "d");
    const { take, talk } = await addTake(db, "a");
    await addTake(db, "a", { talkId: talk.id });
    await addTake(db, "b");
    // Looping an opening is not a take of anything.
    const loop = await addTake(db, "c", { kind: "opening" });
    await addTake(db, "c", { talkId: loop.talk.id, kind: "opening" });
    await db.insert(analyses).values({
      takeId: loop.take.id,
      userId: "c",
      status: "done",
      talk: {} as never,
    });
    await db.insert(analyses).values({
      takeId: take.id,
      userId: "a",
      status: "done",
      talk: {} as never,
    });
    await db.insert(fixRatings).values([
      { takeId: take.id, userId: "a", fixIndex: 0, rating: "helpful" },
      { takeId: take.id, userId: "a", fixIndex: 1, rating: "not-right" },
    ]);

    expect(await funnelCounts(db)).toEqual({
      accounts: 4,
      firstTalk: 3,
      firstTake: 2,
      firstReport: 1,
      secondTake: 1,
      ratedHelpful: 1,
      ratedNotRight: 1,
    });
  });

  it("is all zeroes on an empty database", async () => {
    const counts = await funnelCounts(await createTestDb());

    expect(Object.values(counts)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});
