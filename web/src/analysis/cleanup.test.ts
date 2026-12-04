// @vitest-environment node
import { del } from "@vercel/blob";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import type { Db } from "@/db/client";
import { analyses, analysisCharges } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { deleteTake } from "@/takes/repo";
import { cleanUpAnalyses } from "./cleanup";
import { removeTranscripts } from "./jobs";
import { listenStep, reserveStep, submitStep } from "./pipeline";
import {
  analysisOf,
  charges,
  fakeDeps,
  seedTake,
  type Fakes,
} from "./pipeline-testing";
import { ProviderError } from "./providers/errors";

vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  del: vi.fn(),
}));

const HOUR = 3_600_000;

describe("the daily clean-up of analyses", () => {
  let db: Db;
  let fakes: Fakes;

  beforeEach(async () => {
    vi.mocked(del).mockReset();
    db = await createTestDb();
    fakes = fakeDeps(db);
  });

  async function submitted() {
    const made = await seedTake(fakes);
    await listenStep(fakes.deps, made.ref);
    await reserveStep(fakes.deps, made.ref);
    await submitStep(fakes.deps, made.ref);
    await db.update(analyses).set({ updatedAt: fakes.deps.now() });
    return made;
  }
  const later = (ms: number) =>
    (fakes.clock.now = new Date(fakes.clock.now.getTime() + ms));

  it("leaves a run under way alone", async () => {
    await submitted();

    expect(await cleanUpAnalyses(fakes.deps)).toEqual({
      transcriptsRemoved: 0,
      transcriptsFailed: 0,
    });
    expect(fakes.transcriber.removed).toEqual([]);
  });

  it("removes the transcript of a deleted take, even with analysis off", async () => {
    captureConsole();
    const { take } = await submitted();
    await deleteTake(db, "user-a", take.id);
    fakes.env.ANALYSIS_ENABLED = "false";

    expect(await cleanUpAnalyses(fakes.deps)).toMatchObject({
      transcriptsRemoved: 1,
    });
    expect(fakes.transcriber.removed).toEqual(["fake-job-1"]);
    expect(await cleanUpAnalyses(fakes.deps)).toMatchObject({
      transcriptsRemoved: 0,
    });
  });

  it("tries again later when removing fails, logging no content", async () => {
    const output = captureConsole();
    const { take } = await submitted();
    await deleteTake(db, "user-a", take.id);
    vi.spyOn(fakes.transcriber, "remove").mockRejectedValueOnce(
      new ProviderError("assemblyai", "http", true, 500),
    );

    expect(await cleanUpAnalyses(fakes.deps)).toMatchObject({
      transcriptsFailed: 1,
    });
    expect(output()).toContain("Deleting a provider transcript failed");
    expect(await cleanUpAnalyses(fakes.deps)).toMatchObject({
      transcriptsRemoved: 1,
    });
  });

  it("gives up on a stalled run, and later drops its job", async () => {
    const { take } = await submitted();
    later(7 * HOUR);

    await cleanUpAnalyses(fakes.deps);

    expect(await analysisOf(db, take.id)).toMatchObject({
      status: "failed",
      errorCode: "stalled",
    });
    expect(fakes.transcriber.removed).toEqual([]);
    later(24 * HOUR);

    await cleanUpAnalyses(fakes.deps);

    expect(fakes.transcriber.removed).toEqual(["fake-job-1"]);
    expect((await analysisOf(db, take.id)).providerJobId).toBeNull();
  });

  it("drops ledger rows too old to count, but not ones with a job to remove", async () => {
    const { take } = await submitted();
    await deleteTake(db, "user-a", take.id);
    vi.spyOn(fakes.transcriber, "remove").mockRejectedValue(new Error("down"));
    captureConsole();
    later(70 * 24 * HOUR);
    await cleanUpAnalyses(fakes.deps);
    expect(await charges(db)).toHaveLength(1);

    await db.update(analysisCharges).set({ jobRemovedAt: fakes.deps.now() });
    await cleanUpAnalyses(fakes.deps);

    expect(await charges(db)).toEqual([]);
  });

  it("stops removing when its time is up, leaving the rest", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await db.insert(analysisCharges).values(
      [1, 2, 3].map((n) => ({
        id: `gone:${n}`,
        analysisId: crypto.randomUUID(),
        takeId: crypto.randomUUID(),
        userId: "user-a",
        reservedUsd: 0.1,
        providerJobId: `job-${n}`,
        createdAt: fakes.deps.now(),
      })),
    );
    vi.spyOn(fakes.transcriber, "remove").mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 70_000);
    });

    expect(await cleanUpAnalyses(fakes.deps)).toMatchObject({
      transcriptsRemoved: 2,
    });
    vi.useRealTimers();
  });

  it("doesn't let transcripts that won't delete starve the others", async () => {
    captureConsole();
    await db.insert(analysisCharges).values(
      [1, 2, 3].map((n) => ({
        id: `gone:${n}`,
        analysisId: crypto.randomUUID(),
        takeId: crypto.randomUUID(),
        userId: "user-a",
        reservedUsd: 0.1,
        providerJobId: `job-${n}`,
        createdAt: new Date(fakes.deps.now().getTime() - (4 - n) * 1000),
      })),
    );
    const tried: string[] = [];
    vi.spyOn(fakes.transcriber, "remove").mockImplementation(async (job) => {
      tried.push(job);
      if (job !== "job-3") throw new Error("refused");
    });

    for (let day = 0; day < 4; day++) {
      await removeTranscripts(fakes.deps, { limit: 1 });
      later(24 * HOUR);
    }

    expect(tried).toEqual(["job-1", "job-2", "job-3", "job-1"]);
  });

  it("needs no provider key when there is nothing to remove", async () => {
    fakes.deps.transcriber = () => {
      throw new Error("ASSEMBLYAI_API_KEY is not set");
    };

    expect(await cleanUpAnalyses(fakes.deps)).toEqual({
      transcriptsRemoved: 0,
      transcriptsFailed: 0,
    });
  });
});
