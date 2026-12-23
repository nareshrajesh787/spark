// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { takes, talks } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import { loadDashboard } from "./repo";

const NOW = new Date("2026-12-03T12:00:00Z");
const DAY_MS = 86_400_000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);

describe("loadDashboard", () => {
  let db: Db;
  let files = 0;

  beforeEach(async () => {
    db = await createTestDb();
    await seedUsers(db, "me", "other");
  });

  async function addTalk(
    userId: string,
    title: string,
    created: Date,
    extra: Partial<typeof talks.$inferInsert> = {},
  ) {
    const [talk] = await db
      .insert(talks)
      .values({ userId, title, createdAt: created, ...extra })
      .returning();
    return talk!;
  }

  async function addTake(
    userId: string,
    talkId: string | null,
    created: Date,
    durationMs: number,
    kind: "talk" | "practice" = talkId ? "talk" : "practice",
  ) {
    const [take] = await db
      .insert(takes)
      .values({
        userId,
        talkId,
        kind,
        blobPathname: `users/${userId}/takes/secret-${++files}.webm`,
        mimeType: "audio/webm",
        durationMs,
        createdAt: created,
      })
      .returning();
    return take!;
  }

  it("is empty for someone with nothing", async () => {
    expect(await loadDashboard(db, "me", NOW)).toEqual({
      talks: [],
      recent: [],
      week: [],
    });
  });

  it("lists practice answers without counting them as takes", async () => {
    const talk = await addTalk("me", "Talk", daysAgo(5));
    await addTake("me", talk.id, daysAgo(3), 100_000);
    await addTake("me", talk.id, daysAgo(2), 40_000, "practice");
    await addTake("me", talk.id, daysAgo(1), 200_000);
    await addTake("me", talk.id, daysAgo(0), 30_000, "practice");

    const { talks: rows, recent, week } = await loadDashboard(db, "me", NOW);

    expect(rows[0]).toMatchObject({ takeCount: 2, lastDurationMs: 200_000 });
    expect(recent.map((take) => take.name)).toEqual([
      "Practice answer 2",
      "Take 2",
      "Practice answer",
      "Baseline",
    ]);
    expect(week).toHaveLength(4);
  });

  it("returns talks newest first with take counts and the last length", async () => {
    const older = await addTalk("me", "Older", daysAgo(20), {
      audience: "Leadership",
      talkDate: "2026-12-12",
      timeLimitMaxSec: 300,
      script: "secret-script",
    });
    const newer = await addTalk("me", "Newer", daysAgo(10), { type: "toast" });
    await addTake("me", older.id, daysAgo(1), 291_000);
    await addTake("me", older.id, daysAgo(3), 360_000);

    const { talks: rows } = await loadDashboard(db, "me", NOW);

    expect(rows).toEqual([
      {
        id: newer.id,
        title: "Newer",
        type: "toast",
        audience: "",
        talkDate: null,
        createdAt: newer.createdAt.toISOString(),
        timeLimitMaxSec: null,
        takeCount: 0,
        lastDurationMs: null,
      },
      {
        id: older.id,
        title: "Older",
        type: "presentation",
        audience: "Leadership",
        talkDate: "2026-12-12",
        createdAt: older.createdAt.toISOString(),
        timeLimitMaxSec: 300,
        takeCount: 2,
        lastDurationMs: 291_000,
      },
    ]);
  });

  it("returns the five newest talk takes, named by their place in the talk", async () => {
    const pitch = await addTalk("me", "Pitch", daysAgo(40));
    const toast = await addTalk("me", "Toast", daysAgo(40));
    const made = [];
    for (const days of [30, 20, 6, 4, 2]) {
      made.push(await addTake("me", pitch.id, daysAgo(days), days * 1000));
    }
    const only = await addTake("me", toast.id, daysAgo(3), 7000);
    await addTake("me", null, daysAgo(0), 1000);

    const { recent } = await loadDashboard(db, "me", NOW);

    expect(recent.map((take) => [take.talkTitle, take.name])).toEqual([
      ["Pitch", "Take 5"],
      ["Toast", "Baseline"],
      ["Pitch", "Take 4"],
      ["Pitch", "Take 3"],
      ["Pitch", "Take 2"],
    ]);
    expect(recent[1]).toEqual({
      id: only.id,
      talkId: toast.id,
      talkTitle: "Toast",
      name: "Baseline",
      durationMs: 7000,
      createdAt: only.createdAt.toISOString(),
    });
  });

  it("returns every take of the last 8 days for the week", async () => {
    const talk = await addTalk("me", "Pitch", daysAgo(40));
    await addTake("me", talk.id, daysAgo(8.01), 1000);
    await addTake("me", talk.id, daysAgo(7.5), 2000);
    await addTake("me", null, daysAgo(1), 3000);

    const { week } = await loadDashboard(db, "me", NOW);

    expect(week).toEqual([
      { createdAt: daysAgo(7.5).toISOString(), durationMs: 2000 },
      { createdAt: daysAgo(1).toISOString(), durationMs: 3000 },
    ]);
  });

  it("returns only the caller's rows, and never where audio is stored", async () => {
    const mine = await addTalk("me", "Mine", daysAgo(2));
    const theirs = await addTalk("other", "Not mine", daysAgo(1));
    await addTake("me", mine.id, daysAgo(1), 1000);
    await addTake("other", theirs.id, daysAgo(1), 9000);

    const data = await loadDashboard(db, "me", NOW);

    expect(data.talks.map((talk) => talk.title)).toEqual(["Mine"]);
    expect(data.recent.map((take) => take.talkTitle)).toEqual(["Mine"]);
    expect(data.week.map((take) => take.durationMs)).toEqual([1000]);
    expect(JSON.stringify(data)).not.toMatch(
      /secret|blobPathname|userId|Not mine/,
    );
  });
});
