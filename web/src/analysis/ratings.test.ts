// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import { currentUser } from "@/auth/session";
import type { Db } from "@/db/client";
import { analyses, fixRatings, takes } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import { rateFix } from "./ratings-actions";
import { getAnalysis } from "./repo";
import { addTake } from "./pipeline-testing";

const app = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/db/client", () => ({ getDb: () => app.db }));
vi.mock("@/auth/session", () => ({
  currentUser: vi.fn(),
  SIGNED_OUT: "signed out",
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

describe("rating a fix", () => {
  let db: Db;
  let takeId: string;
  const signIn = (id: string) =>
    vi
      .mocked(currentUser)
      .mockResolvedValue({ id, name: id, email: `${id}@example.test` });
  const fix = (title: string) => ({
    title,
    why: "",
    how: "",
    moment: { startMs: 0, endMs: 1 },
  });
  const stored = () => db.select().from(fixRatings);

  beforeEach(async () => {
    db = await createTestDb();
    app.db = db;
    await seedUsers(db, "me", "other");
    takeId = (await addTake(db, "me")).take.id;
    await db.insert(analyses).values({
      takeId,
      userId: "me",
      status: "done",
      talk: {} as never,
      coaching: {
        fixes: [fix("One"), fix("Two")],
        strengths: [],
        otherIssues: [],
      },
      rubricVersion: "r1",
    });
    signIn("me");
  });

  it("stores it with the rubric version, and it can be changed", async () => {
    expect(await rateFix(takeId, 1, "helpful")).toEqual({});
    expect(await rateFix(takeId, 1, "not-right")).toEqual({});

    expect(await stored()).toMatchObject([
      {
        takeId,
        userId: "me",
        fixIndex: 1,
        rating: "not-right",
        rubricVersion: "r1",
      },
    ]);
    expect((await getAnalysis(db, "me", takeId))?.fixRatings).toEqual({
      1: "not-right",
    });
  });

  it.each([
    [2, "helpful"],
    [-1, "helpful"],
    [0.5, "helpful"],
    [0, "meh"],
  ])("refuses fix %j rated %j", async (index, rating) => {
    expect((await rateFix(takeId, index, rating as never)).error).toBeTruthy();
    expect(await stored()).toEqual([]);
  });

  it("refuses someone else's take, and someone signed out", async () => {
    signIn("other");
    expect((await rateFix(takeId, 0, "helpful")).error).toBeTruthy();

    vi.mocked(currentUser).mockResolvedValue(null);
    expect(await rateFix(takeId, 0, "helpful")).toEqual({
      error: "signed out",
    });
    expect(await stored()).toEqual([]);
  });

  it("refuses an id that is no id without asking the database", async () => {
    const logged = captureConsole();

    expect((await rateFix("nonsense", 0, "helpful")).error).toBeTruthy();
    expect(logged()).toBe("");
  });

  it("goes with the take", async () => {
    await rateFix(takeId, 0, "helpful");
    await db.delete(takes);

    expect(await stored()).toEqual([]);
  });
});
