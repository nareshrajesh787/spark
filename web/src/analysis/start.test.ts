// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/auth/console-testing";
import { CONSENT_VERSION } from "@/consent/version";
import type { Db } from "@/db/client";
import {
  analyses,
  consents,
  mustVerifyEmail,
  takes,
  talks,
  user,
} from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { seedUsers } from "@/takes/testing";
import { audioMsThisMonth, reserveSpend } from "./limits";
import { listenStep, reserveStep } from "./pipeline";
import { goodAcoustics } from "./testing";
import {
  addTake,
  analysisOf,
  fakeDeps,
  SCRIPT,
  seedTake,
  type Fakes,
} from "./pipeline-testing";
import { getAnalysis } from "./repo";
import { MAX_RUNS, retryAnalysis, startAnalysis } from "./start";

describe("starting an analysis", () => {
  let db: Db;
  let fakes: Fakes;
  const launch = vi.fn(async () => {});
  const options = () => ({ env: fakes.env, now: fakes.deps.now, launch });

  beforeEach(async () => {
    db = await createTestDb();
    fakes = fakeDeps(db);
    launch.mockReset();
  });

  async function newTake() {
    await seedUsers(db, "user-a", "user-b");
    return (await addTake(db, "user-a")).take;
  }

  it.each([undefined, "false", "yes"])(
    "does nothing while ANALYSIS_ENABLED is %j",
    async (value) => {
      const take = await newTake();
      fakes.env.ANALYSIS_ENABLED = value;

      expect(await startAnalysis(db, "user-a", take.id, options())).toEqual({
        status: "disabled",
      });
      expect(await db.select().from(analyses)).toEqual([]);
      expect(launch).not.toHaveBeenCalled();
    },
  );

  it("launches one run, passing ids only", async () => {
    const take = await newTake();

    const results = await Promise.all([
      startAnalysis(db, "user-a", take.id, options()),
      startAnalysis(db, "user-a", take.id, options()),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual(["exists", "started"]);
    const row = await analysisOf(db, take.id);
    expect(launch.mock.calls).toEqual([
      [{ analysisId: row.id, userId: "user-a", run: 1 }],
    ]);
  });

  it("judges an opening attempt as an opening, with no script or limit", async () => {
    await seedUsers(db, "user-a");
    const { take, talk } = await addTake(db, "user-a");
    await db.update(talks).set({ script: SCRIPT, timeLimitMaxSec: 300 });
    await db.update(takes).set({ kind: "opening" });

    await startAnalysis(db, "user-a", take.id, options());

    expect((await analysisOf(db, take.id)).talk).toMatchObject({
      title: talk.title,
      opening: true,
      script: "",
      timeLimitMaxSec: null,
    });
  });

  it("leaves the script and time limit out of a practice answer", async () => {
    await seedUsers(db, "user-a");
    const { take } = await addTake(db, "user-a", { kind: "practice" });
    await db.update(talks).set({ timeLimitMinSec: 200, timeLimitMaxSec: 300 });

    await startAnalysis(db, "user-a", take.id, options());

    expect((await analysisOf(db, take.id)).talk).toMatchObject({
      practice: true,
      title: "Rivers",
      audience: "Classmates",
      script: "",
      timeLimitMinSec: null,
      timeLimitMaxSec: null,
    });
  });

  it.each([
    ["drill-timing-update", 60, 50],
    ["impromptu-rule", null, null],
  ])(
    "times a session only if its drill is about time: %s",
    async (promptId, max, min) => {
      await seedUsers(db, "user-a", "user-b");
      const { take } = await addTake(db, "user-a", {
        talkId: null,
        kind: "practice",
        promptId,
      });

      await startAnalysis(db, "user-a", take.id, options());

      const { talk } = (await analysisOf(db, take.id))!;
      expect(talk.timeLimitMaxSec).toBe(max);
      expect(talk.timeLimitMinSec).toBe(min);
      expect(talk.drill?.timeLimitSec).toBe(max ?? undefined);
    },
  );

  it("keeps them for a run of the talk", async () => {
    const take = await newTake();

    await startAnalysis(db, "user-a", take.id, options());

    const { talk } = await analysisOf(db, take.id);
    expect(talk.script).toBe(SCRIPT);
    expect(talk).not.toHaveProperty("practice");
  });

  it.each(["not-a-uuid", crypto.randomUUID()])(
    "finds no take %s",
    async (id) => {
      await newTake();

      expect(await startAnalysis(db, "user-a", id, options())).toEqual({
        status: "not-found",
      });
    },
  );

  it("won't start or retry someone else's", async () => {
    const take = await newTake();
    expect(await startAnalysis(db, "user-b", take.id, options())).toEqual({
      status: "not-found",
    });
    await startAnalysis(db, "user-a", take.id, options());
    await db.update(analyses).set({ status: "failed" });

    expect(await retryAnalysis(db, "user-b", take.id, options())).toEqual({
      status: "not-found",
    });
    expect(await getAnalysis(db, "user-b", take.id)).toBeNull();
    expect(launch).toHaveBeenCalledTimes(1);
  });

  it("sends nothing without consent to the current terms", async () => {
    const take = await newTake();
    await db.update(consents).set({ version: "2000-01-01" });
    const refused = { status: "consent-needed" };

    expect(await startAnalysis(db, "user-a", take.id, options())).toEqual(
      refused,
    );
    expect(await db.select().from(analyses)).toEqual([]);

    await db.update(consents).set({ version: CONSENT_VERSION });
    await startAnalysis(db, "user-a", take.id, options());
    await db.update(analyses).set({ status: "failed" });
    await db.delete(consents);
    launch.mockClear();

    expect(await retryAnalysis(db, "user-a", take.id, options())).toEqual(
      refused,
    );
    expect(await analysisOf(db, take.id)).toMatchObject({
      status: "failed",
      run: 1,
    });
    expect(launch).not.toHaveBeenCalled();
  });

  it("records a run that couldn't be launched, so it can be retried", async () => {
    const output = captureConsole();
    const take = await newTake();
    launch.mockRejectedValueOnce(new Error("queue down"));

    expect(await startAnalysis(db, "user-a", take.id, options())).toEqual({
      status: "failed",
    });
    expect(await getAnalysis(db, "user-a", take.id)).toMatchObject({
      status: "failed",
      errorCode: "start-failed",
      canRetry: true,
    });
    expect(output()).toContain("Starting an analysis failed");
    expect(await retryAnalysis(db, "user-a", take.id, options())).toEqual({
      status: "started",
    });
  });

  it("says at once when a limit is reached, and launches nothing", async () => {
    const take = await newTake();
    for (let n = 0; n < 10; n++) {
      await reserveSpend(
        db,
        {
          id: `x${n}:1`,
          analysisId: crypto.randomUUID(),
          takeId: crypto.randomUUID(),
          userId: "user-a",
          usd: 0.01,
        },
        { capUsd: 5, now: fakes.deps.now() },
      );
    }
    const retryAfter = new Date(fakes.deps.now().getTime() + 24 * 3_600_000);

    expect(await startAnalysis(db, "user-a", take.id, options())).toEqual({
      status: "limited",
      retryAfter,
    });
    expect(await getAnalysis(db, "user-a", take.id)).toMatchObject({
      status: "limited",
      errorCode: "daily-limit",
      retryAfter,
    });
    expect(await retryAnalysis(db, "user-a", take.id, options())).toEqual({
      status: "limited",
      retryAfter,
    });
    expect(launch).not.toHaveBeenCalled();

    fakes.clock.now = new Date(retryAfter.getTime() + 1);
    expect(await retryAnalysis(db, "user-a", take.id, options())).toEqual({
      status: "started",
    });
  });

  it("doesn't run a limited analysis again before the time it gave", async () => {
    const { take } = await seedTake(fakes);
    const retryAfter = new Date("2027-01-01T00:00:00Z");
    await db
      .update(analyses)
      .set({ status: "limited", errorCode: "monthly-cap", retryAfter });

    expect(await retryAnalysis(db, "user-a", take.id, options())).toEqual({
      status: "limited",
      retryAfter,
    });
    expect(
      await getAnalysis(db, "user-a", take.id, fakes.deps.now()),
    ).toMatchObject({ canRetry: false });
    expect(launch).not.toHaveBeenCalled();
  });

  it.each(["queued", "judging", "done", "no-speech"] as const)(
    "doesn't retry an analysis that is %s",
    async (status) => {
      const { take } = await seedTake(fakes);
      await db.update(analyses).set({ status, updatedAt: fakes.deps.now() });

      expect(await retryAnalysis(db, "user-a", take.id, options())).toEqual({
        status: "not-retryable",
      });
    },
  );

  it("retries a run that has gone quiet for hours", async () => {
    const { take } = await seedTake(fakes);
    await db
      .update(analyses)
      .set({ status: "judging", updatedAt: fakes.deps.now() });
    fakes.clock.now = new Date(fakes.clock.now.getTime() + 3 * 3_600_000);

    expect(await retryAnalysis(db, "user-a", take.id, options())).toEqual({
      status: "started",
    });
    expect((await analysisOf(db, take.id)).run).toBe(2);
  });

  it("launches one run for two retries at once", async () => {
    const { take } = await seedTake(fakes);
    await db.update(analyses).set({ status: "failed" });

    await Promise.all([
      retryAnalysis(db, "user-a", take.id, options()),
      retryAnalysis(db, "user-a", take.id, options()),
    ]);

    expect(launch).toHaveBeenCalledTimes(1);
  });

  it("stops retrying a take that keeps failing", async () => {
    const { take } = await seedTake(fakes);
    await db.update(analyses).set({ status: "failed", run: MAX_RUNS });

    expect(await retryAnalysis(db, "user-a", take.id, options())).toEqual({
      status: "not-retryable",
    });
    expect(await getAnalysis(db, "user-a", take.id)).toMatchObject({
      canRetry: false,
    });
  });

  it("shows its owner nothing from the provider or the store", async () => {
    const { take } = await seedTake(fakes);
    await db.update(analyses).set({
      providerJobId: "job-secret",
      transcript: { words: [], language: "en", providerJobId: "job-secret" },
    });

    const view = await getAnalysis(db, "user-a", take.id);

    expect(view).toMatchObject({ takeId: take.id, status: "queued" });
    expect(JSON.stringify(view)).not.toMatch(/job-secret|users\/user-a/);
  });
});

describe("the monthly allowance of a run", () => {
  let db: Db;
  let fakes: Fakes;
  const launch = vi.fn(async () => {});
  const options = () => ({ env: fakes.env, now: fakes.deps.now, launch });

  beforeEach(async () => {
    db = await createTestDb();
    fakes = fakeDeps(db);
    launch.mockReset();
  });

  const useUp = () =>
    reserveSpend(
      db,
      {
        id: "other:1",
        analysisId: crypto.randomUUID(),
        takeId: crypto.randomUUID(),
        userId: "user-a",
        usd: 0.001,
        audioMs: 30 * 60_000,
      },
      { capUsd: 5, now: fakes.deps.now() },
    );

  it("saves the take but starts nothing once the minutes are used", async () => {
    await seedUsers(db, "user-a");
    const { take } = await addTake(db, "user-a");
    await useUp();

    expect(await startAnalysis(db, "user-a", take.id, options())).toEqual({
      status: "limited",
      retryAfter: new Date("2027-01-01T00:00:00Z"),
    });
    expect(await analysisOf(db, take.id)).toMatchObject({
      status: "limited",
      errorCode: "monthly-allowance",
    });
    expect(launch).not.toHaveBeenCalled();
  });

  it("reserves the length the server measured, not the browser's", async () => {
    const { ref } = await seedTake(fakes);
    fakes.acoustic.mockResolvedValue({
      ...goodAcoustics(),
      durationMs: 90_000,
    });
    await listenStep(fakes.deps, ref);
    await reserveStep(fakes.deps, ref);

    expect(await audioMsThisMonth(db, "user-a", fakes.deps.now())).toBe(90_000);
  });
});

describe("an account that has to confirm its email", () => {
  let db: Db;
  let fakes: Fakes;
  const launch = vi.fn(async () => {});
  const options = () => ({ env: fakes.env, now: fakes.deps.now, launch });
  let takeId: string;

  beforeEach(async () => {
    db = await createTestDb();
    fakes = fakeDeps(db);
    launch.mockReset();
    await seedUsers(db, "user-a");
    takeId = (await addTake(db, "user-a")).take.id;
    await db.insert(mustVerifyEmail).values({ userId: "user-a" });
    fakes.env.RESEND_API_KEY = "re_test";
    fakes.env.MAIL_FROM = "mail@example.test";
  });

  it("has its take saved but not analysed until it does", async () => {
    expect(await startAnalysis(db, "user-a", takeId, options())).toEqual({
      status: "unverified",
    });
    expect(await retryAnalysis(db, "user-a", takeId, options())).toEqual({
      status: "unverified",
    });
    expect(await analysisOf(db, takeId)).toMatchObject({
      status: "limited",
      errorCode: "email-unverified",
      retryAfter: null,
      run: 1,
    });
    expect(launch).not.toHaveBeenCalled();

    await db.update(user).set({ emailVerified: true });

    expect(await retryAnalysis(db, "user-a", takeId, options())).toEqual({
      status: "started",
    });
  });

  it("is not held to it while mail is off", async () => {
    delete fakes.env.MAIL_FROM;

    expect(await startAnalysis(db, "user-a", takeId, options())).toEqual({
      status: "started",
    });
  });
});
