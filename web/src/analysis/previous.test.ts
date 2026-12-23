// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { analyses, takes, talks } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import type { Judgment } from "./judgments";
import { goodAcoustics, goodMeasures } from "./testing";
import { getAnalysis, getProgression } from "./repo";
import { SCRIPT } from "./pipeline-testing";

const judgment = (levels: [number, number, number]): Judgment => ({
  rubricVersion: "test",
  dimensions: (["Content", "Organization", "Delivery"] as const).map(
    (name, i) => ({
      name,
      level: levels[i] as 1,
      evidence: "x",
      moments: [],
    }),
  ),
});

const coaching = (...titles: string[]) => ({
  fixes: titles.map((title) => ({
    title,
    why: "w",
    how: "h",
    moment: { startMs: 0, endMs: 1 },
  })),
  strengths: [],
  otherIssues: [],
});

describe("the previous take an analysis is compared with", () => {
  let db: Db;
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 12, minute));

  beforeEach(async () => {
    db = await createTestDb();
    await seedUsers(db, "me", "other");
  });

  const newTalk = async (userId = "me") =>
    (
      await db
        .insert(talks)
        .values({ userId, title: "Rivers", audience: "A", script: SCRIPT })
        .returning()
    )[0]!;

  async function add(
    userId: string,
    talkId: string,
    minute: number,
    run?: {
      status?: "done" | "failed";
      levels?: [number, number, number];
      fixes?: string[];
    },
    kind: "talk" | "practice" = "talk",
  ) {
    const id = crypto.randomUUID();
    await db.insert(takes).values({
      id,
      userId,
      talkId,
      kind,
      blobPathname: `users/${userId}/takes/${id}.webm`,
      mimeType: "audio/webm",
      durationMs: 60_000,
      createdAt: at(minute),
    });
    if (run) {
      const done = (run.status ?? "done") === "done";
      await db.insert(analyses).values({
        takeId: id,
        userId,
        status: run.status ?? "done",
        talk: {
          type: "pitch",
          title: "Rivers",
          description: "",
          audience: "A",
          script: SCRIPT,
          goals: [],
          timeLimitMinSec: null,
          timeLimitMaxSec: null,
          talkDate: null,
        },
        judgment: done ? judgment(run.levels ?? [3, 3, 3]) : null,
        coaching: done ? coaching(...(run.fixes ?? ["Slow down"])) : null,
      });
    }
    return id;
  }

  it("offers practice for what a full talk take showed, and only there", async () => {
    const talk = await newTalk();
    const full = await add("me", talk.id, 0, { levels: [5, 1, 5] });
    const answer = await add(
      "me",
      talk.id,
      1,
      { levels: [1, 1, 1] },
      "practice",
    );
    // What the pipeline stores beside the judgment.
    await db
      .update(analyses)
      .set({ measures: goodMeasures(), acoustics: goodAcoustics() });

    const bridge = { line: "your structure is hard to follow" };
    expect((await getAnalysis(db, "me", full))?.practise).toMatchObject(bridge);
    expect((await getProgression(db, "me", talk.id))?.practise).toMatchObject(
      bridge,
    );
    expect((await getAnalysis(db, "me", answer))?.practise).toBeNull();
  });

  it("is null for the first take", async () => {
    const talk = await newTalk();
    const only = await add("me", talk.id, 0, { levels: [1, 2, 3] });
    expect((await getAnalysis(db, "me", only))?.previous).toBeNull();
  });

  it("is the latest earlier finished analysis of the talk, named by position", async () => {
    const talk = await newTalk();
    await add("me", talk.id, 0, { levels: [1, 1, 1], fixes: ["Old"] });
    await add("me", talk.id, 1, { levels: [2, 3, 4], fixes: ["Slow down"] });
    await add("me", talk.id, 2); // no analysis
    const current = await add("me", talk.id, 3, { levels: [3, 3, 3] });
    await add("me", talk.id, 4, { levels: [5, 5, 5] }); // later

    expect((await getAnalysis(db, "me", current))?.previous).toEqual({
      takeName: "Take 2",
      levels: { Content: 2, Organization: 3, Delivery: 4 },
      fixTitles: ["Slow down"],
    });
  });

  it("breaks a tie in creation time by id", async () => {
    const talk = await newTalk();
    const [low, high] = [crypto.randomUUID(), crypto.randomUUID()].sort();
    for (const id of [high!, low!]) {
      await db.insert(takes).values({
        id,
        userId: "me",
        talkId: talk.id,
        kind: "talk",
        blobPathname: `users/me/takes/${id}.webm`,
        mimeType: "audio/webm",
        durationMs: 60_000,
        createdAt: at(0),
      });
    }
    const row = (takeId: string) => ({
      takeId,
      userId: "me",
      status: "done" as const,
      talk: {
        type: "pitch" as const,
        title: "Rivers",
        description: "",
        audience: "A",
        script: SCRIPT,
        goals: [],
        timeLimitMinSec: null,
        timeLimitMaxSec: null,
        talkDate: null,
      },
      judgment: judgment([2, 2, 2]),
      coaching: coaching("Slow down"),
    });
    await db.insert(analyses).values([row(low!), row(high!)]);

    expect((await getAnalysis(db, "me", high!))?.previous?.takeName).toBe(
      "Baseline",
    );
    expect((await getAnalysis(db, "me", low!))?.previous).toBeNull();
  });

  it("names the baseline", async () => {
    const talk = await newTalk();
    await add("me", talk.id, 0, { levels: [1, 1, 1] });
    const current = await add("me", talk.id, 1, {});
    expect((await getAnalysis(db, "me", current))?.previous?.takeName).toBe(
      "Baseline",
    );
  });

  it("skips practice answers, which don't count in the numbering", async () => {
    const talk = await newTalk();
    await add("me", talk.id, 0, { levels: [5, 5, 5] }, "practice");
    await add("me", talk.id, 1, { levels: [1, 1, 1] });
    await add("me", talk.id, 2, { levels: [2, 3, 4], fixes: ["Slow"] });
    await add("me", talk.id, 3, { levels: [5, 5, 5] }, "practice");
    const current = await add("me", talk.id, 4, {});

    expect((await getAnalysis(db, "me", current))?.previous).toMatchObject({
      takeName: "Take 2",
      levels: { Content: 2 },
    });
  });

  it("compares a practice answer with nothing", async () => {
    const talk = await newTalk();
    await add("me", talk.id, 0, { levels: [1, 1, 1] });
    const answer = await add("me", talk.id, 1, {}, "practice");

    expect((await getAnalysis(db, "me", answer))?.previous).toBeNull();
  });

  it("skips failed runs, and other talks and users", async () => {
    const talk = await newTalk();
    const other = await newTalk();
    await add("me", talk.id, 0, { levels: [1, 1, 1] });
    await add("me", talk.id, 1, { status: "failed" });
    await add("me", other.id, 2, { levels: [5, 5, 5] });
    const theirs = await newTalk("other");
    await add("other", theirs.id, 3, { levels: [4, 4, 4] });
    const current = await add("me", talk.id, 4, {});

    expect((await getAnalysis(db, "me", current))?.previous).toMatchObject({
      takeName: "Baseline",
      levels: { Content: 1 },
    });
    const lonely = await add("me", other.id, 5, {});
    expect((await getAnalysis(db, "me", lonely))?.previous?.takeName).toBe(
      "Baseline",
    );
  });

  describe("and the progression across a talk", () => {
    const levels = (
      content: number,
      organization: number,
      delivery: number,
    ) => ({
      Content: content,
      Organization: organization,
      Delivery: delivery,
    });

    it("runs from the first to the latest analysed full take", async () => {
      const talk = await newTalk();
      await add("me", talk.id, 0); // not analysed
      await add("me", talk.id, 1, { levels: [1, 2, 2], fixes: ["Old"] });
      await add("me", talk.id, 2, { levels: [5, 5, 5] });
      await add("me", talk.id, 3, {
        levels: [3, 3, 4],
        fixes: ["Slow down", "End strongly"],
      });
      await add("me", talk.id, 4, { status: "failed" });
      await add("me", talk.id, 5, { levels: [1, 1, 1] }, "practice");

      expect(await getProgression(db, "me", talk.id)).toStrictEqual({
        first: levels(1, 2, 2),
        latest: levels(3, 3, 4),
        fixTitles: ["Slow down", "End strongly"],
      });
    });

    it("has no latest with only one analysed take", async () => {
      const talk = await newTalk();
      await add("me", talk.id, 0, { levels: [1, 2, 3] });

      expect(await getProgression(db, "me", talk.id)).toMatchObject({
        first: levels(1, 2, 3),
        latest: null,
      });
    });

    it("is null without one, and for someone else's talk", async () => {
      const talk = await newTalk();
      await add("me", talk.id, 0, { levels: [1, 2, 3] });

      expect(await getProgression(db, "other", talk.id)).toBeNull();
      expect(await getProgression(db, "me", (await newTalk()).id)).toBeNull();
      expect(await getProgression(db, "me", "nope")).toBeNull();
    });
  });
});
