// @vitest-environment node
// The workflow called as a plain function: without the compiler its steps run
// directly, so retries by the workflow engine are played out by hand.
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "@/account/delete-account";
import {
  addTake,
  analysisOf,
  charges,
  fakeDeps,
  SCRIPT,
  seedTake,
  SIGNED_URL,
  start,
  type Fakes,
} from "@/analysis/pipeline-testing";
import { DELETION_WAIT_MS } from "@/analysis/jobs";
import { monthSpendUsd } from "@/analysis/limits";
import {
  coachStep,
  judgeStep,
  listenStep,
  measureStep,
  pollStep,
  reserveStep,
  submitStep,
  TransientError,
  type Ref,
} from "@/analysis/pipeline";
import { ProviderError } from "@/analysis/providers/errors";
import { fakeModel } from "@/analysis/providers/fake";
import { AcousticError } from "@/analysis/providers/acoustic";
import { retryAnalysis } from "@/analysis/start";
import { goodAcoustics, makeWords } from "@/analysis/testing";
import { captureConsole } from "@/auth/console-testing";
import type { Db } from "@/db/client";
import { analyses, takes } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { deleteTalk } from "@/talks/repo";
import { deleteTake } from "@/takes/repo";
import { analyzeTake } from "./analyze-take";

const live = vi.hoisted(() => ({ deps: undefined as unknown }));
vi.mock("@/analysis/deps", () => ({ liveDeps: () => live.deps }));
vi.mock("workflow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("workflow")>()),
  sleep: vi.fn(async () => {}),
}));
vi.mock("@vercel/blob", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vercel/blob")>()),
  del: vi.fn(),
  list: vi.fn(async () => ({ blobs: [], hasMore: false })),
}));

const USER = "user-a";

describe("the analysis of a take", () => {
  let db: Db;
  let fakes: Fakes;

  beforeEach(async () => {
    db = await createTestDb();
    fakes = fakeDeps(db);
    live.deps = fakes.deps;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  /** Runs the steps up to and including a saved transcript. */
  async function transcribed(ref: Ref) {
    await listenStep(fakes.deps, ref);
    await reserveStep(fakes.deps, ref);
    await submitStep(fakes.deps, ref);
    await pollStep(fakes.deps, ref);
    await measureStep(fakes.deps, ref);
  }

  const retry = async (takeId: string) => {
    let ref: Ref | undefined;
    const result = await retryAnalysis(db, USER, takeId, {
      env: fakes.env,
      now: fakes.deps.now,
      launch: async (given) => void (ref = given),
    });
    return { result, ref: ref! };
  };

  it("saves every result, the versions used and what it cost", async () => {
    const { take, ref } = await seedTake(fakes);

    await analyzeTake(ref);

    const saved = await analysisOf(db, take.id);
    expect(saved).toMatchObject({
      status: "done",
      errorCode: null,
      talk: { title: "Rivers", script: SCRIPT },
      rubricVersion: expect.any(String),
      speechModel: "assemblyai-stt-3-7",
      languageModel: "fake-model",
      transcript: { language: "en" },
    });
    for (const result of [
      saved.acoustics,
      saved.measures,
      saved.alignment,
      saved.coaching,
    ]) {
      expect(result).not.toBeNull();
    }
    expect(saved.judgment!.dimensions.map((d) => d.name)).toEqual([
      "Content",
      "Organization",
      "Delivery",
    ]);
    expect(saved.costUsd).toBeGreaterThan(0);
    const [charge] = await charges(db);
    expect(charge).toMatchObject({
      settled: true,
      unknown: false,
      openCalls: 0,
      providerJobId: "fake-job-1",
    });
    expect(charge!.spentUsd).toBeLessThan(charge!.reservedUsd);
    expect(await monthSpendUsd(db, fakes.deps.now())).toBeCloseTo(
      charge!.spentUsd,
    );
    expect(fakes.transcriber.submitted).toEqual([SIGNED_URL]);
    expect(fakes.transcriber.removed).toEqual(["fake-job-1"]);
    expect(charge!.jobRemovedAt).not.toBeNull();
    expect(fakes.signUrl).toHaveBeenCalledWith(take.blobPathname);
  });

  it("judges the script as it was when the analysis started", async () => {
    const { ref } = await seedTake(fakes);
    await db.execute("update talks set script = 'Rewritten afterwards.'");

    await analyzeTake(ref);

    expect(fakes.model.requests[0]!.user).toContain("rivers and their banks");
    expect(fakes.model.requests[0]!.user).not.toContain("Rewritten");
  });

  it("waits for a transcript that isn't ready", async () => {
    const { take, ref } = await seedTake(fakes);
    const poll = fakes.transcriber.poll.bind(fakes.transcriber);
    const spy = vi
      .spyOn(fakes.transcriber, "poll")
      .mockResolvedValueOnce("pending")
      .mockResolvedValueOnce("pending")
      .mockImplementation(poll);

    await analyzeTake(ref);

    expect(spy).toHaveBeenCalledTimes(3);
    expect((await analysisOf(db, take.id)).status).toBe("done");
  });

  it("gives up on a transcript that never comes, and keeps the job for a retry", async () => {
    const { take, ref } = await seedTake(fakes);
    vi.spyOn(fakes.transcriber, "poll").mockResolvedValue("pending");

    await analyzeTake(ref);

    expect(await analysisOf(db, take.id)).toMatchObject({
      status: "failed",
      errorCode: "transcription-timeout",
      providerJobId: "fake-job-1",
    });
    expect(fakes.transcriber.removed).toEqual([]);
  });

  describe("when nothing may be paid for", () => {
    it.each([
      ["a two-second take", { durationMs: 2_000 }],
      [
        "silence",
        {
          pitch: { medianHz: 0, rangeSemitones: 0, windows: [] },
          loudness: { meanDb: -100, rangeDb: 0, windows: [], trailingOff: [] },
        },
      ],
    ])("sends %s to no provider", async (_, change) => {
      fakes.acoustic.mockResolvedValue({ ...goodAcoustics(), ...change });
      const { take, ref } = await seedTake(fakes);

      await analyzeTake(ref);

      expect((await analysisOf(db, take.id)).status).toBe("no-speech");
      expect(fakes.transcriber.submitted).toEqual([]);
      expect(fakes.model.requests).toEqual([]);
      expect(await charges(db)).toEqual([]);
    });

    it("never leaves silence looking ready to transcribe", async () => {
      fakes.acoustic.mockResolvedValue({
        ...goodAcoustics(),
        durationMs: 2_000,
      });
      const { ref } = await seedTake(fakes);
      // The measurements may only be saved together with the verdict.
      await db.execute(
        "alter table analyses add check (acoustics is null or status = 'no-speech')",
      );

      expect(await listenStep(fakes.deps, ref)).toBe("stop");
    });

    it("judges nothing when too few words were said", async () => {
      fakes.transcriber.poll = async (providerJobId) => ({
        words: makeWords(5),
        language: "en",
        providerJobId,
      });
      const { take, ref } = await seedTake(fakes);

      await analyzeTake(ref);

      const saved = await analysisOf(db, take.id);
      expect(saved.status).toBe("no-speech");
      expect(fakes.model.requests).toEqual([]);
      expect(fakes.transcriber.removed).toEqual(["fake-job-1"]);
      const [charge] = await charges(db);
      // Only the transcription.
      expect(saved.costUsd).toBeCloseTo(0.21 / 60);
      expect(charge!.settled).toBe(true);
    });

    it("refuses a take the server measures as too long", async () => {
      fakes.acoustic.mockResolvedValue({
        ...goodAcoustics(),
        durationMs: 20 * 60_000 + 5_001,
      });
      const { take, ref } = await seedTake(fakes);

      await analyzeTake(ref);

      expect(await analysisOf(db, take.id)).toMatchObject({
        status: "failed",
        errorCode: "too-long",
      });
      expect(fakes.transcriber.submitted).toEqual([]);
    });

    it("holds practice takes to their own limit", async () => {
      fakes.acoustic.mockResolvedValue({
        ...goodAcoustics(),
        durationMs: 3 * 60_000 + 5_001,
      });
      const { take } = await seedTake(fakes);
      await db.update(takes).set({ kind: "practice", talkId: null });
      const [row] = await db.select().from(analyses);

      await analyzeTake({ analysisId: row!.id, userId: USER, run: 1 });

      expect((await analysisOf(db, take.id)).errorCode).toBe("too-long");
    });

    it.each([
      ["undecodable", "undecodable"],
      ["too-long", "too-long"],
      ["rejected", "acoustic-rejected"],
    ] as const)("stops at an acoustic refusal: %s", async (code, errorCode) => {
      fakes.acoustic.mockRejectedValue(new AcousticError(code, false));
      const { take, ref } = await seedTake(fakes);

      await analyzeTake(ref);

      expect(await analysisOf(db, take.id)).toMatchObject({
        status: "failed",
        errorCode,
      });
      expect(fakes.transcriber.submitted).toEqual([]);
    });

    it("asks to retry a busy acoustic service", async () => {
      fakes.acoustic.mockRejectedValueOnce(
        new AcousticError("unavailable", true),
      );
      const { take, ref } = await seedTake(fakes);

      await expect(listenStep(fakes.deps, ref)).rejects.toThrow(TransientError);
      expect(await analysisOf(db, take.id)).toMatchObject({
        status: "queued",
        errorCode: "acoustic-unavailable",
      });

      expect(await listenStep(fakes.deps, ref)).toBe("next");
      expect((await analysisOf(db, take.id)).errorCode).toBeNull();
    });

    it("reserves nothing when a provider key is missing", async () => {
      const { take, ref } = await seedTake(fakes);
      fakes.deps.languageModel = () => {
        throw new Error("GEMINI_API_KEY is not set");
      };

      await analyzeTake(ref);

      expect(await analysisOf(db, take.id)).toMatchObject({
        status: "failed",
        errorCode: "not-configured",
      });
      expect(fakes.transcriber.submitted).toEqual([]);
      expect(await charges(db)).toEqual([]);
    });

    it.each([undefined, "", "false", "TRUE", "1"])(
      "sends nothing once analysis is switched off (%j)",
      async (value) => {
        const { take, ref } = await seedTake(fakes);
        fakes.env.ANALYSIS_ENABLED = value;

        await analyzeTake(ref);

        expect(await analysisOf(db, take.id)).toMatchObject({
          status: "failed",
          errorCode: "disabled",
        });
        expect(fakes.signUrl).not.toHaveBeenCalled();
        expect(fakes.transcriber.submitted).toEqual([]);
        expect(fakes.model.requests).toEqual([]);
      },
    );

    it("stops before judging if switched off after transcription", async () => {
      const { ref } = await seedTake(fakes);
      await transcribed(ref);
      fakes.env.ANALYSIS_ENABLED = "false";

      await judgeStep(fakes.deps, ref);

      expect(fakes.model.requests).toEqual([]);
    });

    it("is limited at the monthly cap before anything is sent", async () => {
      const { take, ref } = await seedTake(fakes);
      fakes.env.ANALYSIS_MONTHLY_CAP_USD = "0.001";

      await analyzeTake(ref);

      expect(await analysisOf(db, take.id)).toMatchObject({
        status: "limited",
        errorCode: "monthly-cap",
        retryAfter: new Date("2027-01-01T00:00:00Z"),
      });
      expect(fakes.transcriber.submitted).toEqual([]);
    });

    it("lets only one of two takes through near the cap", async () => {
      const first = await seedTake(fakes);
      const made = await addTake(db, USER);
      const second = await start(fakes, USER, made.take.id);
      await listenStep(fakes.deps, first.ref);
      await listenStep(fakes.deps, second.ref);
      // Room for one reservation, not two.
      await reserveStep(fakes.deps, first.ref);
      const [one] = await charges(db);
      await db.execute("delete from analysis_charges");
      fakes.env.ANALYSIS_MONTHLY_CAP_USD = String(one!.reservedUsd * 1.5);

      await Promise.all([analyzeTake(first.ref), analyzeTake(second.ref)]);

      const statuses = (await db.select().from(analyses)).map((a) => a.status);
      expect(statuses.sort()).toEqual(["done", "limited"]);
      expect(fakes.transcriber.submitted).toHaveLength(1);
    });
  });

  describe("when the provider heard more than was measured", () => {
    const HOUR_COST = 0.21;

    function heard(audioDurationMs: number) {
      const poll = fakes.transcriber.poll.bind(fakes.transcriber);
      return vi
        .spyOn(fakes.transcriber, "poll")
        .mockImplementation(async (jobId) => {
          const result = await poll(jobId);
          return result === "pending" ? result : { ...result, audioDurationMs };
        });
    }

    it("asks the provider to stop where the measured audio does", async () => {
      const { ref } = await seedTake(fakes);

      await analyzeTake(ref);

      expect(fakes.transcriber.ends).toEqual([65_000]);
    });

    it("charges what is billed, fails the take and judges nothing", async () => {
      heard(3_600_000);
      const { take, ref } = await seedTake(fakes);

      await analyzeTake(ref);

      const saved = await analysisOf(db, take.id);
      expect(saved).toMatchObject({ status: "failed", errorCode: "too-long" });
      expect(fakes.model.requests).toEqual([]);
      const [charge] = await charges(db);
      expect(charge!.spentUsd).toBeCloseTo(HOUR_COST);
      expect(saved.costUsd).toBeCloseTo(HOUR_COST);
      expect(await monthSpendUsd(db, fakes.deps.now())).toBeCloseTo(HOUR_COST);
      expect(fakes.transcriber.removed).toEqual(["fake-job-1"]);
    });

    it("charges it once, and still judges nothing on a retry", async () => {
      heard(3_600_000);
      const { take, ref } = await seedTake(fakes);
      await listenStep(fakes.deps, ref);
      await reserveStep(fakes.deps, ref);
      await submitStep(fakes.deps, ref);
      await pollStep(fakes.deps, ref);
      await pollStep(fakes.deps, ref);

      await analyzeTake((await retry(take.id)).ref);

      expect((await analysisOf(db, take.id)).errorCode).toBe("too-long");
      expect(fakes.model.requests).toEqual([]);
      expect(fakes.transcriber.submitted).toHaveLength(1);
      expect((await analysisOf(db, take.id)).costUsd).toBeCloseTo(HOUR_COST);
    });

    it("charges it even if the take is deleted as the answer arrives", async () => {
      const { take, ref } = await seedTake(fakes);
      captureConsole();
      vi.spyOn(fakes.transcriber, "poll").mockImplementation(
        async (providerJobId) => {
          await deleteTake(db, USER, take.id);
          return {
            words: makeWords(145),
            language: "en",
            providerJobId,
            audioDurationMs: 3_600_000,
          };
        },
      );

      await analyzeTake(ref);

      expect(await monthSpendUsd(db, fakes.deps.now())).toBeCloseTo(HOUR_COST);
    });

    it("allows for the provider rounding the length", async () => {
      heard(65_000);
      const { take, ref } = await seedTake(fakes);

      await analyzeTake(ref);

      expect((await analysisOf(db, take.id)).status).toBe("done");
    });
  });

  describe("retries", () => {
    it("repeats no paid call when steps run twice", async () => {
      const { take, ref } = await seedTake(fakes);
      for (const step of [
        listenStep,
        reserveStep,
        submitStep,
        pollStep,
        measureStep,
        judgeStep,
        coachStep,
      ]) {
        await step(fakes.deps, ref);
        await step(fakes.deps, ref);
      }

      expect((await analysisOf(db, take.id)).status).toBe("done");
      expect(fakes.acoustic).toHaveBeenCalledTimes(1);
      expect(fakes.transcriber.submitted).toHaveLength(1);
      expect(fakes.model.requests).toHaveLength(2);
      expect(await charges(db)).toHaveLength(1);
    });

    it("retries judging without transcribing again, and counts both calls", async () => {
      const model = fakeModel([new ProviderError("gemini", "http", true, 429)]);
      fakes.deps.languageModel = () => model;
      const { take, ref } = await seedTake(fakes);
      await transcribed(ref);

      await expect(judgeStep(fakes.deps, ref)).rejects.toThrow(TransientError);
      fakes.deps.languageModel = () => fakes.model;
      await judgeStep(fakes.deps, ref);
      await coachStep(fakes.deps, ref);

      expect((await analysisOf(db, take.id)).status).toBe("done");
      expect(fakes.transcriber.submitted).toHaveLength(1);
      const [charge] = await charges(db);
      // The failed call's cost is unknown.
      expect(charge!.unknown).toBe(true);
    });

    it("logs which provider refused a run, and with what status", async () => {
      const output = captureConsole();
      fakes.deps.languageModel = () =>
        fakeModel([new ProviderError("gemini", "http", false, 402)]);
      const { ref } = await seedTake(fakes);

      await analyzeTake(ref);

      expect(output()).toContain("judging-failed: gemini: http (HTTP 402)");
    });

    it("lets the owner retry a failed run without paying for transcription again", async () => {
      fakes.deps.languageModel = () =>
        fakeModel([new ProviderError("gemini", "http", false, 400)]);
      const { take, ref } = await seedTake(fakes);
      await analyzeTake(ref);
      expect(await analysisOf(db, take.id)).toMatchObject({
        status: "failed",
        errorCode: "judging-failed",
      });
      expect(fakes.transcriber.removed).toEqual(["fake-job-1"]);

      fakes.deps.languageModel = () => fakes.model;
      const second = await retry(take.id);
      expect(second.result).toEqual({ status: "started" });
      await analyzeTake(second.ref);

      expect((await analysisOf(db, take.id)).status).toBe("done");
      expect(fakes.transcriber.submitted).toHaveLength(1);
      expect(fakes.acoustic).toHaveBeenCalledTimes(1);
      const [first, next] = (await charges(db)).sort((a, b) =>
        a.id.localeCompare(b.id),
      );
      expect(next!.reservedUsd).toBeLessThan(first!.reservedUsd);
      // Both runs are part of what the analysis cost.
      expect((await analysisOf(db, take.id)).costUsd).toBeCloseTo(
        first!.reservedUsd + next!.spentUsd,
      );
    });

    it("shows a retried run as far along as it already was", async () => {
      const { ref } = await seedTake(fakes);
      await transcribed(ref);
      await db.update(analyses).set({ status: "queued" });

      await reserveStep(fakes.deps, ref);

      expect((await db.select().from(analyses))[0]!.status).toBe("judging");
    });

    it("can still submit after the charge couldn't be recorded", async () => {
      const { ref } = await seedTake(fakes);
      await listenStep(fakes.deps, ref);
      await reserveStep(fakes.deps, ref);
      await db.execute("alter table analysis_charges rename to gone");

      await expect(submitStep(fakes.deps, ref)).rejects.toThrow();
      await db.execute("alter table gone rename to analysis_charges");

      expect(await submitStep(fakes.deps, ref)).toBe("next");
      expect(fakes.transcriber.submitted).toHaveLength(1);
    });

    it("lets nothing but a code out of a step that fails", async () => {
      const { ref } = await seedTake(fakes);
      await transcribed(ref);
      // Neither the judgment nor the failure can be saved.
      await db.execute(
        "alter table analyses add check (judgment is null and status <> 'failed')",
      );

      const error = await analyzeTake(ref).catch((e: unknown) => e as Error);

      // Drizzle's own error would quote what it was saving.
      expect(error).toMatchObject({
        message: expect.stringMatching(/^Analysis step failed: \w+ 23514$/),
      });
      expect(error).not.toHaveProperty("cause");
    });

    it("keeps a judgment when only coaching has to be done again", async () => {
      const judged = fakeModel();
      const { ref } = await seedTake(fakes);
      fakes.deps.languageModel = () => judged;
      await transcribed(ref);
      await judgeStep(fakes.deps, ref);
      fakes.deps.languageModel = () => fakeModel([{}, {}]);

      await coachStep(fakes.deps, ref);

      const [row] = await db.select().from(analyses);
      expect(row).toMatchObject({
        status: "failed",
        errorCode: "coaching-failed",
      });
      expect(row!.judgment).not.toBeNull();
    });

    it("stops a run's extra calls at the cap", async () => {
      const { take, ref } = await seedTake(fakes);
      await transcribed(ref);
      const [charge] = await charges(db);
      fakes.env.ANALYSIS_MONTHLY_CAP_USD = String(charge!.reservedUsd);
      const failing = new ProviderError("gemini", "network", true);
      fakes.deps.languageModel = () => fakeModel(Array(20).fill(failing));

      for (let attempt = 0; attempt < 20; attempt++) {
        const result = await judgeStep(fakes.deps, ref).catch(() => "again");
        if (result === "stop") break;
      }

      expect((await analysisOf(db, take.id)).status).toBe("limited");
      expect(await monthSpendUsd(db, fakes.deps.now())).toBeLessThanOrEqual(
        charge!.reservedUsd + 1e-9,
      );
    });

    it("never submits twice when the first answer was lost", async () => {
      const { take, ref } = await seedTake(fakes);
      await listenStep(fakes.deps, ref);
      await reserveStep(fakes.deps, ref);
      const submit = vi
        .spyOn(fakes.transcriber, "submit")
        .mockRejectedValueOnce(new Error("the function was stopped"));
      await expect(submitStep(fakes.deps, ref)).rejects.toThrow();

      // The retry may be running beside the first attempt, so it waits.
      await expect(submitStep(fakes.deps, ref)).rejects.toThrow(TransientError);
      fakes.clock.now = new Date(fakes.clock.now.getTime() + 61_000);
      expect(await submitStep(fakes.deps, ref)).toBe("stop");

      expect(submit).toHaveBeenCalledTimes(1);
      expect(await analysisOf(db, take.id)).toMatchObject({
        status: "failed",
        errorCode: "submit-unknown",
      });
    });

    it("keeps the whole reservation when a submission may have been billed", async () => {
      const { ref } = await seedTake(fakes);
      vi.spyOn(fakes.transcriber, "submit").mockRejectedValue(
        new ProviderError("assemblyai", "network", false),
      );

      await analyzeTake(ref);

      const [charge] = await charges(db);
      expect(await monthSpendUsd(db, fakes.deps.now())).toBeCloseTo(
        charge!.reservedUsd,
      );
    });

    it("submits again after being told to slow down, paying once", async () => {
      const { ref } = await seedTake(fakes);
      await listenStep(fakes.deps, ref);
      await reserveStep(fakes.deps, ref);
      vi.spyOn(fakes.transcriber, "submit").mockRejectedValueOnce(
        new ProviderError("assemblyai", "http", true, 429),
      );
      await expect(submitStep(fakes.deps, ref)).rejects.toThrow(TransientError);

      expect(await submitStep(fakes.deps, ref)).toBe("next");

      const [charge] = await charges(db);
      expect(charge!.spentUsd).toBeCloseTo(0.21 / 60);
      expect(charge!.unknown).toBe(false);
    });

    it("forgets a transcription that failed, so a retry submits anew", async () => {
      const { take, ref } = await seedTake(fakes);
      vi.spyOn(fakes.transcriber, "poll").mockRejectedValueOnce(
        new ProviderError("assemblyai", "transcription-failed", false),
      );
      await analyzeTake(ref);
      expect(await analysisOf(db, take.id)).toMatchObject({
        status: "failed",
        errorCode: "transcription-failed",
        providerJobId: null,
      });
      expect(fakes.transcriber.removed).toEqual(["fake-job-1"]);

      await analyzeTake((await retry(take.id)).ref);

      expect(fakes.transcriber.submitted).toHaveLength(2);
      expect((await analysisOf(db, take.id)).status).toBe("done");
    });

    it("picks up a job still waiting at the provider", async () => {
      const { take, ref } = await seedTake(fakes);
      const poll = vi
        .spyOn(fakes.transcriber, "poll")
        .mockRejectedValueOnce(
          new ProviderError("assemblyai", "network", true),
        );
      await analyzeTake(ref);
      expect(await analysisOf(db, take.id)).toMatchObject({
        status: "failed",
        errorCode: "transcription-unavailable",
      });
      poll.mockRestore();

      await analyzeTake((await retry(take.id)).ref);

      expect(fakes.transcriber.submitted).toHaveLength(1);
      expect((await analysisOf(db, take.id)).status).toBe("done");
      expect(fakes.transcriber.removed).toEqual(["fake-job-1"]);
    });

    it("finishes even when the provider won't delete the transcript", async () => {
      const output = captureConsole();
      const { take, ref } = await seedTake(fakes);
      vi.spyOn(fakes.transcriber, "remove").mockRejectedValue(
        new ProviderError("assemblyai", "http", true, 500),
      );

      await analyzeTake(ref);

      expect((await analysisOf(db, take.id)).status).toBe("done");
      expect((await charges(db))[0]!.jobRemovedAt).toBeNull();
      expect(output()).toContain("Deleting a provider transcript failed");
      expect(output()).not.toContain("word1");
    });

    it("ignores a run that a retry has replaced", async () => {
      const { take, ref } = await seedTake(fakes);
      await db.update(analyses).set({ status: "failed" });
      await retry(take.id);

      await analyzeTake(ref);

      expect(fakes.signUrl).not.toHaveBeenCalled();
      expect((await analysisOf(db, take.id)).status).toBe("queued");
    });
  });

  describe("deletion mid-run", () => {
    const deletions: [
      string,
      (made: { takeId: string; talkId: string }) => Promise<unknown>,
    ][] = [
      ["the take", ({ takeId }) => deleteTake(db, USER, takeId)],
      ["the talk", ({ talkId }) => deleteTalk(db, USER, talkId)],
      ["the account", () => deleteAccount(db, USER)],
    ];

    // The deletion's own attempt finds no provider key here, and says so.
    beforeEach(() => void captureConsole());

    it.each(deletions)(
      "removes the provider's transcript right away when %s goes",
      async (_, remove) => {
        const { take, talk, ref } = await seedTake(fakes);
        await listenStep(fakes.deps, ref);
        await reserveStep(fakes.deps, ref);
        await submitStep(fakes.deps, ref);
        vi.stubEnv("ASSEMBLYAI_API_KEY", "test-key");
        const fetch = vi
          .spyOn(globalThis, "fetch")
          .mockImplementation(async () => new Response("{}"));

        await remove({ takeId: take.id, talkId: talk.id });

        expect(
          fetch.mock.calls.map(([url, init]) => [url, init!.method]),
        ).toEqual([
          ["https://api.assemblyai.com/v2/transcript/fake-job-1", "DELETE"],
        ]);
        expect((await charges(db))[0]!.jobRemovedAt).not.toBeNull();
      },
    );

    it.each(deletions)(
      "still deletes %s when the provider can't be reached",
      async (_, remove) => {
        const { take, talk, ref } = await seedTake(fakes);
        await listenStep(fakes.deps, ref);
        await reserveStep(fakes.deps, ref);
        await submitStep(fakes.deps, ref);
        vi.stubEnv("ASSEMBLYAI_API_KEY", "test-key");
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("down"));

        await remove({ takeId: take.id, talkId: talk.id });

        expect(await db.select().from(analyses)).toEqual([]);
        expect((await charges(db))[0]!.jobRemovedAt).toBeNull();
      },
    );

    it("doesn't keep a deletion waiting for a provider that never answers", async () => {
      const { take, ref } = await seedTake(fakes);
      await listenStep(fakes.deps, ref);
      await reserveStep(fakes.deps, ref);
      await submitStep(fakes.deps, ref);
      vi.stubEnv("ASSEMBLYAI_API_KEY", "test-key");
      vi.spyOn(globalThis, "fetch").mockImplementation(
        () => new Promise<never>(() => {}),
      );
      const began = Date.now();

      await deleteTake(db, USER, take.id);

      expect(Date.now() - began).toBeLessThan(DELETION_WAIT_MS + 5_000);
      expect(await db.select().from(analyses)).toEqual([]);
    });

    it.each(deletions)(
      "stops, resurrecting nothing, when %s goes during transcription",
      async (_, remove) => {
        const { take, talk, ref } = await seedTake(fakes);
        vi.spyOn(fakes.transcriber, "poll").mockImplementationOnce(
          async (providerJobId) => {
            await remove({ takeId: take.id, talkId: talk.id });
            return { words: makeWords(145), language: "en", providerJobId };
          },
        );

        await analyzeTake(ref);

        expect(await db.select().from(analyses)).toEqual([]);
        expect(fakes.model.requests).toEqual([]);
        expect(fakes.transcriber.removed).toEqual(["fake-job-1"]);
        // The ledger outlives the deletion.
        expect(await charges(db)).toMatchObject([{ settled: true }]);
      },
    );

    it("remembers a job submitted just as the take was deleted", async () => {
      const { take, ref } = await seedTake(fakes);
      vi.spyOn(fakes.transcriber, "submit").mockImplementationOnce(async () => {
        await deleteTake(db, USER, take.id);
        return "late-job";
      });

      await analyzeTake(ref);

      expect(await db.select().from(analyses)).toEqual([]);
      expect(fakes.transcriber.removed).toEqual(["late-job"]);
    });

    it("saves nothing a model says about a take deleted meanwhile", async () => {
      const { take, ref } = await seedTake(fakes);
      const generate = fakes.model.generate.bind(fakes.model);
      vi.spyOn(fakes.model, "generate").mockImplementation(async (request) => {
        await deleteTake(db, USER, take.id);
        return generate(request);
      });

      await analyzeTake(ref);

      expect(await db.select().from(analyses)).toEqual([]);
      expect(fakes.model.requests).toHaveLength(1);
    });

    it("does nothing for someone who doesn't own the take", async () => {
      const { take, ref } = await seedTake(fakes);

      await analyzeTake({ ...ref, userId: "user-b" });

      expect(fakes.signUrl).not.toHaveBeenCalled();
      expect((await analysisOf(db, take.id)).status).toBe("queued");
      await db.delete(takes).where(eq(takes.id, take.id));
    });
  });
});
