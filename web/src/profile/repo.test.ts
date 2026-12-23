// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { goodAcoustics, goodMeasures } from "@/analysis/testing";
import type { Db } from "@/db/client";
import { analyses, takes } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import { loadPoints } from "./repo";

describe("loadPoints", () => {
  let db: Db;

  async function analysed(
    userId: string,
    level: number,
    status = "done",
    practice = false,
  ) {
    const [take] = await db
      .insert(takes)
      .values({
        userId,
        kind: "practice",
        blobPathname: `users/${userId}/${crypto.randomUUID()}`,
        mimeType: "audio/webm",
        durationMs: 60_000,
      })
      .returning();
    await db.insert(analyses).values({
      takeId: take!.id,
      userId,
      status: status as "done",
      talk: {
        type: "custom",
        title: "",
        description: "",
        audience: "",
        script: "",
        goals: [],
        timeLimitMinSec: null,
        timeLimitMaxSec: null,
        talkDate: null,
        practice,
      },
      judgment: {
        rubricVersion: "x",
        dimensions: [
          {
            name: "Content",
            level: level as 3,
            evidence: "",
            moments: [],
          },
          {
            name: "Delivery",
            level: level as 3,
            evidence: "",
            moments: [],
          },
        ],
      },
      measures: goodMeasures(),
      acoustics: goodAcoustics(),
    });
  }

  beforeEach(async () => {
    db = await createTestDb();
    await seedUsers(db, "me", "other");
  });

  it("keeps talk takes behind many newer answers to questions", async () => {
    await analysed("me", 2);
    for (let i = 0; i < 41; i++) await analysed("me", 4, "done", true);

    const points = await loadPoints(db, "me");

    expect(points.flatMap((p) => p.scores.content ?? [])).toEqual([2]);
    expect(points).toHaveLength(41);
  });

  it("reads only the user's own finished analyses", async () => {
    await analysed("me", 2);
    await analysed("me", 4, "failed");
    await analysed("other", 5);

    const points = await loadPoints(db, "me");

    expect(points.map((p) => p.scores.delivery)).toEqual([2]);
  });
});
