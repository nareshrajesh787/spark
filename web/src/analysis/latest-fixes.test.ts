// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { analyses, takes, talks } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import { latestFixTitles } from "./latest-fixes";

const coaching = (title: string) => ({
  fixes: [{ title, why: "w", how: "h", moment: { startMs: 0, endMs: 1 } }],
  strengths: [],
  otherIssues: [],
});

describe("latestFixTitles", () => {
  let db: Db;
  let talkId: string;

  beforeEach(async () => {
    db = await createTestDb();
    await seedUsers(db, "me", "other");
    const [talk] = await db
      .insert(talks)
      .values({ userId: "me", title: "Rivers" })
      .returning();
    talkId = talk!.id;
  });

  async function add(
    minute: number,
    title: string,
    kind: "talk" | "practice" = "talk",
    status: "done" | "failed" = "done",
  ) {
    const id = crypto.randomUUID();
    await db.insert(takes).values({
      id,
      userId: "me",
      talkId,
      kind,
      blobPathname: `users/me/takes/${id}.webm`,
      mimeType: "audio/webm",
      durationMs: 60_000,
      createdAt: new Date(Date.UTC(2026, 11, 1, 12, minute)),
    });
    await db.insert(analyses).values({
      userId: "me",
      takeId: id,
      status,
      talk: {
        type: "pitch",
        title: "Rivers",
        description: "",
        audience: "",
        script: "",
        goals: [],
        timeLimitMinSec: null,
        timeLimitMaxSec: null,
        talkDate: null,
      },
      coaching: coaching(title),
    });
  }

  it("is empty before any take has feedback", async () => {
    expect(await latestFixTitles(db, "me", talkId)).toEqual([]);
  });

  it("gives the newest finished full take's fixes, to its owner only", async () => {
    await add(1, "Old");
    await add(2, "Newest full take");
    await add(3, "An answer", "practice");
    await add(4, "Unfinished", "talk", "failed");

    expect(await latestFixTitles(db, "me", talkId)).toEqual([
      "Newest full take",
    ]);
    expect(await latestFixTitles(db, "other", talkId)).toEqual([]);
    expect(await latestFixTitles(db, "me", "nope")).toEqual([]);
  });
});
