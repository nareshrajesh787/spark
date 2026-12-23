// @vitest-environment node
// An attempt at a talk's opening is a take, but never a run of the talk.
import { del, head } from "@vercel/blob";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getProgression, getAnalysis } from "@/analysis/repo";
import { loadDashboard } from "@/dashboard/repo";
import type { Db } from "@/db/client";
import { analyses, takes, uploadGrants } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { loadPoints } from "@/profile/repo";
import { goodAcoustics } from "@/analysis/testing";
import { listSessions, loadHabit } from "@/practice/repo";
import { createTalk, deleteTalk } from "@/talks/repo";
import { talkInputSchema } from "@/talks/schema";
import { createTake, listOpenings, listTakes } from "./repo";
import { takePathname } from "./storage";
import {
  fakeBlobStore,
  grantUpload,
  seedUsers,
  TAKE_ID,
  takeInput,
  type FakeBlobStore,
} from "./testing";

vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  head: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
}));

describe("an attempt at a talk's opening", () => {
  let db: Db;
  let store: FakeBlobStore;
  let talkId: string;
  const path = takePathname("me", TAKE_ID, "audio/webm");

  beforeEach(async () => {
    db = await createTestDb();
    await seedUsers(db, "me");
    store = fakeBlobStore();
    vi.mocked(head).mockImplementation(store.head as unknown as typeof head);
    vi.mocked(del).mockImplementation(store.del);
    talkId = (
      await createTalk(db, "me", talkInputSchema.parse({ title: "Rivers" }))
    ).id;
    store.put(path);
    await grantUpload(db, "me");
  });

  const attempt = (overrides: object = {}) =>
    createTake(
      db,
      "me",
      takeInput("me", {
        talkId,
        kind: "opening",
        durationMs: 30_000,
        ...overrides,
      }),
    );

  it("is saved against its talk, and listed apart from the takes", async () => {
    const take = await attempt();

    expect(take.kind).toBe("opening");
    expect(await listTakes(db, "me", talkId)).toEqual([]);
    expect((await listOpenings(db, "me", talkId)).map((t) => t.id)).toEqual([
      take.id,
    ]);
    expect(await listOpenings(db, "someone", talkId)).toEqual([]);
  });

  it("needs a talk and takes no prompt", async () => {
    await expect(attempt({ talkId: null })).rejects.toThrow();
    await expect(attempt({ promptId: "impromptu-advice" })).rejects.toThrow();
    expect(await db.select().from(takes)).toEqual([]);
  });

  it("is refused past a minute, and its upload deleted", async () => {
    await expect(attempt({ durationMs: 62_000 })).rejects.toThrow(
      "The limit is 1 minute.",
    );
    expect(store.blobs.size).toBe(0);
  });

  it("counts in no dashboard, habit, profile, comparison or progression", async () => {
    const take = await attempt();
    await db.insert(analyses).values({
      takeId: take.id,
      userId: "me",
      status: "done",
      talk: {
        type: "custom",
        title: "Rivers",
        description: "",
        audience: "",
        script: "",
        goals: [],
        timeLimitMinSec: null,
        timeLimitMaxSec: null,
        talkDate: null,
        opening: true,
      },
      acoustics: goodAcoustics(),
      measures: {
        durationMs: 30_000,
        wordCount: 70,
        speakingWpm: 140,
        articulationWpm: 160,
        paceWindows: [],
        pauses: [],
        fillers: [],
        fillersPerMinute: 0,
        timeLimit: null,
        overByMs: 0,
      },
      judgment: {
        rubricVersion: "v",
        dimensions: (["Content", "Organization", "Delivery"] as const).map(
          (name) => ({ name, level: 3 as const, evidence: "x", moments: [] }),
        ),
      },
      coaching: { fixes: [], strengths: [], otherIssues: [] },
    });

    const dashboard = await loadDashboard(db, "me");
    expect(dashboard.talks[0]).toMatchObject({
      takeCount: 0,
      lastDurationMs: null,
    });
    expect(dashboard.recent).toEqual([]);
    expect(dashboard.week).toEqual([]);
    expect(await listSessions(db, "me")).toEqual([]);
    expect((await loadHabit(db, "me")).sessions).toEqual([]);
    expect(await loadPoints(db, "me")).toEqual([]);
    expect(await getProgression(db, "me", talkId)).toBeNull();
    expect((await getAnalysis(db, "me", take.id))?.previous).toBeNull();
  });

  it("goes with its talk, audio and all", async () => {
    await attempt();
    await deleteTalk(db, "me", talkId);

    expect(store.blobs.size).toBe(0);
    expect(await db.select().from(takes)).toEqual([]);
    expect(await db.select().from(uploadGrants)).not.toContainEqual(
      expect.objectContaining({ state: "stored" }),
    );
  });
});
