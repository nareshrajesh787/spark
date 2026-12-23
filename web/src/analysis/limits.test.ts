// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { analysisCharges } from "@/db/schema";
import { createTestDb } from "@/db/test-db";
import { DAILY_CHAT_REPLIES, DAILY_QUESTION_PREDICTIONS } from "./allowance";
import {
  analysisCostUsd,
  audioMsThisMonth,
  checkLimits,
  DAILY_ANALYSES,
  monthlyCapUsd,
  monthSpendUsd,
  precharge,
  reserveCall,
  reserveSpend,
  resolveCharge,
  settleCall,
  settleCharge,
} from "./limits";

const NOW = new Date("2026-12-10T12:00:00Z");
const options = { capUsd: 5, now: NOW };
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const charge = (n: number, usd: number, userId = "user-a") => ({
  id: `${uuid(n)}:1`,
  analysisId: uuid(n),
  takeId: uuid(n + 1000),
  userId,
  usd,
});

describe("monthlyCapUsd", () => {
  it("defaults to five dollars", () => {
    expect(monthlyCapUsd({})).toBe(5);
    expect(monthlyCapUsd({ ANALYSIS_MONTHLY_CAP_USD: "" })).toBe(5);
    expect(monthlyCapUsd({ ANALYSIS_MONTHLY_CAP_USD: "2.5" })).toBe(2.5);
  });

  it.each(["five", "-1", "Infinity"])("allows nothing for %j", (value) => {
    expect(monthlyCapUsd({ ANALYSIS_MONTHLY_CAP_USD: value })).toBe(0);
  });
});

describe("spend and daily limits", () => {
  let db: Db;
  beforeEach(async () => void (db = await createTestDb()));

  const HOUR_LATER = new Date(NOW.getTime() + 3_600_000);
  const NEXT_MONTH = new Date("2027-01-01T00:00:00Z");

  /** A run that is over, having spent `usd`. */
  async function spent(n: number, usd: number, unknown = false) {
    await reserveSpend(db, charge(n, usd), options);
    await precharge(db, charge(n, usd).id, usd, options);
    await resolveCharge(db, charge(n, usd).id, {
      precharged: usd,
      actual: usd,
      unknown,
    });
    await settleCharge(db, charge(n, usd).id);
  }

  it("says to try again soon when only runs under way fill the cap", async () => {
    await spent(1, 1);
    await reserveSpend(db, charge(2, 4), options);

    expect(await reserveSpend(db, charge(3, 0.5), options)).toEqual({
      ok: false,
      code: "monthly-cap",
      retryAfter: HOUR_LATER,
    });
    // Also for someone only being told they are at the cap.
    expect(await checkLimits(db, "user-b", 0, options)).toMatchObject({
      retryAfter: HOUR_LATER,
    });
  });

  it.each([
    ["spent", () => spent(1, 5)],
    ["held by calls whose cost is unknown", () => spent(1, 5, true)],
    [
      "held by a run long dead",
      () =>
        reserveSpend(db, charge(1, 5), {
          ...options,
          now: new Date(NOW.getTime() - 3 * 3_600_000),
        }),
    ],
  ])("says to wait for next month when the cap is %s", async (_, fill) => {
    await fill();

    expect(await reserveSpend(db, charge(2, 0.5), options)).toMatchObject({
      retryAfter: NEXT_MONTH,
    });
  });

  it("says next month for an analysis too dear even once runs finish", async () => {
    await spent(1, 3);
    await reserveSpend(db, charge(2, 1), options);

    expect(await reserveSpend(db, charge(3, 2.5), options)).toMatchObject({
      retryAfter: NEXT_MONTH,
    });
  });

  it("reserves up to the cap and no further", async () => {
    await spent(1, 3);
    await spent(2, 2);
    expect(await reserveSpend(db, charge(3, 0.01), options)).toEqual({
      ok: false,
      code: "monthly-cap",
      retryAfter: new Date("2027-01-01T00:00:00Z"),
    });
    expect(await monthSpendUsd(db, NOW)).toBeCloseTo(5);
  });

  it("holds the cap against two takes saved at once", async () => {
    const results = await Promise.all([
      reserveSpend(db, charge(1, 3), options),
      reserveSpend(db, charge(2, 3), options),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await db.select().from(analysisCharges)).toHaveLength(1);
  });

  it("reserves a charge once, however often it is asked for", async () => {
    await reserveSpend(db, charge(1, 4), options);

    expect(await reserveSpend(db, charge(1, 4), options)).toEqual({ ok: true });
    expect(await monthSpendUsd(db, NOW)).toBeCloseTo(4);
  });

  it("counts only this calendar month", async () => {
    await reserveSpend(db, charge(1, 5), {
      ...options,
      now: new Date("2026-11-30T23:59:59Z"),
    });

    expect(await reserveSpend(db, charge(2, 5), options)).toEqual({ ok: true });
  });

  it("allows ten analyses per account in any 24 hours", async () => {
    for (let n = 0; n < DAILY_ANALYSES; n++) {
      const now = new Date(NOW.getTime() + n * 60_000);
      await reserveSpend(db, charge(n, 0.01), { ...options, now });
    }
    const later = new Date(NOW.getTime() + 3_600_000);

    expect(DAILY_ANALYSES).toBe(10);
    expect(
      await reserveSpend(db, charge(50, 0.01), { ...options, now: later }),
    ).toEqual({
      ok: false,
      code: "daily-limit",
      retryAfter: new Date(NOW.getTime() + 24 * 3_600_000),
    });
    expect(
      await reserveSpend(db, charge(51, 0.01, "user-b"), {
        ...options,
        now: later,
      }),
    ).toEqual({ ok: true });
    expect(
      await checkLimits(db, "user-a", 0.01, {
        ...options,
        now: new Date(NOW.getTime() + 24 * 3_600_000 + 1),
      }),
    ).toBeNull();
  });

  it("settles to what was actually spent", async () => {
    await reserveSpend(db, charge(1, 1), options);
    expect(await precharge(db, charge(1, 1).id, 0.4, options)).toBe(true);
    await resolveCharge(db, charge(1, 1).id, { precharged: 0.4, actual: 0.1 });
    // Until the run is over, the whole reservation counts.
    expect(await monthSpendUsd(db, NOW)).toBeCloseTo(1);

    await settleCharge(db, charge(1, 1).id);

    expect(await monthSpendUsd(db, NOW)).toBeCloseTo(0.1);
    expect(await analysisCostUsd(db, uuid(1))).toBeCloseTo(0.1);
  });

  it.each([
    [
      "a call's cost is unknown",
      { precharged: 0.4, actual: 0.4, unknown: true },
    ],
    ["a call never came back", null],
  ])("keeps the whole reservation when %s", async (_, resolution) => {
    await reserveSpend(db, charge(1, 1), options);
    await precharge(db, charge(1, 1).id, 0.4, options);
    if (resolution) await resolveCharge(db, charge(1, 1).id, resolution);

    await settleCharge(db, charge(1, 1).id);

    expect(await monthSpendUsd(db, NOW)).toBeCloseTo(1);
  });

  it("counts extra calls beyond the reservation, and stops them at the cap", async () => {
    await reserveSpend(db, charge(1, 1), options);
    await reserveSpend(db, charge(2, 3.5), options);
    const id = charge(1, 1).id;
    expect(await precharge(db, id, 1, options)).toBe(true);
    expect(await precharge(db, id, 0.4, options)).toBe(true);
    expect(await monthSpendUsd(db, NOW)).toBeCloseTo(4.9);

    expect(await precharge(db, id, 0.4, options)).toBe(false);
    expect(await monthSpendUsd(db, NOW)).toBeCloseTo(4.9);
  });

  it("refuses a call for a charge that was never reserved", async () => {
    expect(await precharge(db, "nothing:1", 0.1, options)).toBe(false);
  });

  it("refuses calls within a reservation once the cap is lowered", async () => {
    await reserveSpend(db, charge(1, 1), options);

    expect(
      await precharge(db, charge(1, 1).id, 0.1, { ...options, capUsd: 0 }),
    ).toBe(false);
  });

  describe("one-off calls", () => {
    const call = (
      kind: "chat" | "questions",
      usd: number,
      extra: { userId?: string; now?: Date; capUsd?: number } = {},
    ) =>
      reserveCall(db, {
        userId: extra.userId ?? "user-a",
        kind,
        worstCaseUsd: usd,
        now: extra.now ?? NOW,
        capUsd: extra.capUsd ?? 5,
      });

    it("has the limits the spec names", () => {
      expect(DAILY_CHAT_REPLIES).toBe(30);
      expect(DAILY_QUESTION_PREDICTIONS).toBe(5);
    });

    it("shares the monthly cap with analyses", async () => {
      await spent(1, 4);
      const first = await call("chat", 0.5);
      expect(first).toMatchObject({ ok: true });
      expect(await monthSpendUsd(db, NOW)).toBeCloseTo(4.5);

      expect(await call("questions", 0.6)).toMatchObject({
        ok: false,
        code: "monthly-cap",
      });
      // The cap holds analyses too, against what calls have reserved.
      expect(await reserveSpend(db, charge(2, 0.6), options)).toMatchObject({
        ok: false,
        code: "monthly-cap",
      });
    });

    it("holds the cap against two calls at once", async () => {
      const results = await Promise.all([
        call("chat", 3),
        call("questions", 3, { userId: "user-b" }),
        reserveSpend(db, charge(1, 3), options),
      ]);

      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(await db.select().from(analysisCharges)).toHaveLength(1);
    });

    it("settles to what was billed, and keeps the reservation if never settled", async () => {
      const a = await call("chat", 1);
      const b = await call("chat", 1);
      if (!a.ok || !b.ok) throw new Error("expected reservations");

      await settleCall(db, a.chargeId, 0.2);
      expect(await monthSpendUsd(db, NOW)).toBeCloseTo(1.2);

      // A call that billed more than expected is counted as billed.
      await settleCall(db, b.chargeId, 1.5);
      expect(await monthSpendUsd(db, NOW)).toBeCloseTo(1.7);
      // Settling twice is harmless.
      await settleCall(db, a.chargeId, 0.2);
      expect(await monthSpendUsd(db, NOW)).toBeCloseTo(1.7);
    });

    it("keeps the first settlement", async () => {
      const a = await call("chat", 1);
      if (!a.ok) throw new Error("expected a reservation");

      await settleCall(db, a.chargeId, 0.2);
      await settleCall(db, a.chargeId, 0);

      expect(await monthSpendUsd(db, NOW)).toBeCloseTo(0.2);
    });

    it("leaves analysis charges alone", async () => {
      await reserveSpend(db, charge(1, 1), options);

      await settleCall(db, charge(1, 1).id, 0);

      expect(await monthSpendUsd(db, NOW)).toBeCloseTo(1);
      const [row] = await db.select().from(analysisCharges);
      expect(row).toMatchObject({ settled: false, spentUsd: 0 });
    });

    it.each([NaN, Infinity, -0.1])(
      "keeps the reservation when settled at %d",
      async (actual) => {
        const a = await call("chat", 1);
        if (!a.ok) throw new Error("expected a reservation");

        await settleCall(db, a.chargeId, actual);

        expect(await monthSpendUsd(db, NOW)).toBeCloseTo(1);
        // A sound figure can still follow.
        await settleCall(db, a.chargeId, 0.3);
        expect(await monthSpendUsd(db, NOW)).toBeCloseTo(0.3);
      },
    );

    it.each([NaN, Infinity, -0.1])(
      "throws rather than reserve %d",
      async (worstCase) => {
        await expect(async () => call("chat", worstCase)).rejects.toThrow(
          RangeError,
        );
        expect(await db.select().from(analysisCharges)).toHaveLength(0);
      },
    );

    it("stores only a random id and the user", async () => {
      const result = await call("chat", 1);
      if (!result.ok) throw new Error("expected a reservation");
      const [row] = await db.select().from(analysisCharges);

      expect(row).toMatchObject({
        id: result.chargeId,
        userId: "user-a",
        kind: "chat",
        analysisId: null,
        takeId: null,
      });
      expect(result.chargeId).toMatch(/^[0-9a-f-]{36}$/);
    });

    it("allows 30 chat replies per account in 24 hours", async () => {
      for (let n = 0; n < DAILY_CHAT_REPLIES; n++) {
        const now = new Date(NOW.getTime() + n * 60_000);
        expect(await call("chat", 0.001, { now })).toMatchObject({ ok: true });
      }
      const later = new Date(NOW.getTime() + 3_600_000);

      expect(await call("chat", 0.001, { now: later })).toEqual({
        ok: false,
        code: "chat-daily-limit",
        retryAfter: new Date(NOW.getTime() + 24 * 3_600_000),
      });
      // Another account, another kind, and analyses are not held up.
      expect(
        await call("chat", 0.001, { now: later, userId: "user-b" }),
      ).toMatchObject({ ok: true });
      expect(await call("questions", 0.001, { now: later })).toMatchObject({
        ok: true,
      });
      expect(
        await reserveSpend(db, charge(1, 0.01), { ...options, now: later }),
      ).toEqual({ ok: true });
      // Free again once the oldest has left the window.
      expect(
        await call("chat", 0.001, {
          now: new Date(NOW.getTime() + 24 * 3_600_000 + 1),
        }),
      ).toMatchObject({ ok: true });
    });

    it("allows 5 question predictions per account in 24 hours", async () => {
      for (let n = 0; n < DAILY_QUESTION_PREDICTIONS; n++) {
        await call("questions", 0.001);
      }

      expect(await call("questions", 0.001)).toMatchObject({
        ok: false,
        code: "questions-daily-limit",
      });
      expect(await call("chat", 0.001)).toMatchObject({ ok: true });
    });

    it("does not count calls towards the analysis daily limit", async () => {
      for (let n = 0; n < 12; n++) await call("chat", 0.001);

      for (let n = 0; n < DAILY_ANALYSES; n++) {
        expect(await reserveSpend(db, charge(n, 0.001), options)).toEqual({
          ok: true,
        });
      }
    });

    it("refuses nothing-left even for a free call", async () => {
      await spent(1, 5);

      expect(await call("chat", 0)).toMatchObject({
        ok: false,
        code: "monthly-cap",
      });
    });
  });
});

describe("the monthly allowance", () => {
  let db: Db;
  beforeEach(async () => void (db = await createTestDb()));

  const MINUTE = 60_000;
  const NEXT_MONTH = new Date("2027-01-01T00:00:00Z");
  const take = (n: number, minutes: number, userId = "user-a") => ({
    ...charge(n, 0.001, userId),
    audioMs: minutes * MINUTE,
  });
  const refused = {
    ok: false,
    code: "monthly-allowance",
    retryAfter: NEXT_MONTH,
  };

  it("allows 30 minutes a month, to the millisecond", async () => {
    expect(await reserveSpend(db, take(1, 25), options)).toEqual({ ok: true });
    expect(await reserveSpend(db, take(2, 5), options)).toEqual({ ok: true });
    expect(
      await reserveSpend(db, { ...take(3, 0), audioMs: 1 }, options),
    ).toEqual(refused);
  });

  it("refuses a take that doesn't fit what is left, and allows one that does", async () => {
    await reserveSpend(db, take(1, 27), options);

    expect(await reserveSpend(db, take(2, 4), options)).toEqual(refused);
    expect(await reserveSpend(db, take(3, 3), options)).toEqual({ ok: true });
  });

  it("is each account's own", async () => {
    await reserveSpend(db, take(1, 30), options);

    expect(await reserveSpend(db, take(2, 30, "user-b"), options)).toEqual({
      ok: true,
    });
  });

  it("starts again with the calendar month, in UTC", async () => {
    await reserveSpend(db, take(1, 30), options);
    const next = { ...options, now: NEXT_MONTH };

    expect(await reserveSpend(db, take(2, 30), next)).toEqual({ ok: true });
  });

  it("counts a take once, however many runs it has", async () => {
    await reserveSpend(db, take(1, 20), options);

    expect(
      await reserveSpend(
        db,
        { ...take(1, 20), id: `${uuid(1)}:2` },
        options,
      ),
    ).toEqual({ ok: true });
    expect(await audioMsThisMonth(db, "user-a", NOW)).toBe(20 * MINUTE);
    expect(await reserveSpend(db, take(2, 10), options)).toEqual({ ok: true });
  });

  it("lets a take already counted run again when nothing is left", async () => {
    await reserveSpend(db, take(1, 30), options);

    expect(
      await reserveSpend(
        db,
        { ...take(1, 30), id: `${uuid(1)}:2` },
        options,
      ),
    ).toEqual({ ok: true });
  });

  it("counts the longer of what was measured and what was billed", async () => {
    await reserveSpend(db, take(1, 1), options);
    await db.update(analysisCharges).set({ billedMs: 2 * MINUTE });

    expect(await audioMsThisMonth(db, "user-a", NOW)).toBe(2 * MINUTE);
  });

  it("is not passed by takes reserved at once", async () => {
    const results = await Promise.all([
      reserveSpend(db, take(1, 20), options),
      reserveSpend(db, take(2, 20), options),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("leaves chat and questions alone", async () => {
    await reserveSpend(db, take(1, 30), options);

    expect(
      await reserveCall(db, {
        userId: "user-a",
        kind: "chat",
        worstCaseUsd: 0.001,
        ...options,
      }),
    ).toMatchObject({ ok: true });
  });
});
