// How much analysis may be paid for. Server only.
//
// Each run of an analysis has a charge in `analysis_charges`, reserved before
// its first paid call. Every paid call is then added to the charge at its worst
// cost before it is made, and corrected once the real cost is known. A charge
// counts as the larger of its reservation and its spending, until the run is
// over and every call's cost is known; from then on, as what was spent. The
// monthly cap sums the charges made this calendar month (UTC), and the daily
// limit counts an account's charges of the last 24 hours.
import { and, asc, eq, gt, gte, lt, sql, sum } from "drizzle-orm";
import type { Db } from "@/db/client";
import { analysisCharges } from "@/db/schema";
import { DAILY_ANALYSES } from "./allowance";

export { DAILY_ANALYSES };
const DEFAULT_CAP_USD = 5;
const DAY_MS = 24 * 60 * 60_000;
/** Sums of fractions of a cent are not exact. */
const ROUNDING_USD = 1e-9;

/** `ANALYSIS_MONTHLY_CAP_USD`. A value that makes no sense allows nothing. */
export function monthlyCapUsd(env: Record<string, string | undefined>) {
  const value = env.ANALYSIS_MONTHLY_CAP_USD;
  if (!value) return DEFAULT_CAP_USD;
  const cap = Number(value);
  return Number.isFinite(cap) && cap >= 0 ? cap : 0;
}

export type LimitCode = "daily-limit" | "monthly-cap";

export type LimitRefusal = { ok: false; code: LimitCode; retryAfter: Date };

type Options = { capUsd: number; now: Date };

const { reservedUsd, spentUsd, settled, unknown, openCalls } = analysisCharges;

/** What a charge counts as, in SQL. As `counted` below. */
const countedUsd = sql<number>`case when ${settled} and not ${unknown} and ${openCalls} = 0 then ${spentUsd} else greatest(${reservedUsd}, ${spentUsd}) end`;

const monthStart = (date: Date, monthsOn = 0) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + monthsOn));

/** Estimated provider spend counted against the calendar month of `now`. */
export async function monthSpendUsd(db: Db, now: Date): Promise<number> {
  const [row] = await db
    .select({ usd: sum(countedUsd) })
    .from(analysisCharges)
    .where(
      and(
        gte(analysisCharges.createdAt, monthStart(now)),
        lt(analysisCharges.createdAt, monthStart(now, 1)),
      ),
    );
  return Number(row?.usd ?? 0);
}

/** What all of an analysis's runs count as. */
export async function analysisCostUsd(
  db: Db,
  analysisId: string,
): Promise<number> {
  const [row] = await db
    .select({ usd: sum(countedUsd) })
    .from(analysisCharges)
    .where(eq(analysisCharges.analysisId, analysisId));
  return Number(row?.usd ?? 0);
}

/**
 * Which limit one more analysis, expected to cost `usd`, would break. Writes
 * nothing, so only `reserveSpend` can rely on the answer.
 */
export async function checkLimits(
  db: Db,
  userId: string,
  usd: number,
  { capUsd, now }: Options,
): Promise<LimitRefusal | null> {
  const recent = await db
    .select({ createdAt: analysisCharges.createdAt })
    .from(analysisCharges)
    .where(
      and(
        eq(analysisCharges.userId, userId),
        gt(analysisCharges.createdAt, new Date(now.getTime() - DAY_MS)),
      ),
    )
    .orderBy(asc(analysisCharges.createdAt));
  const spent = await monthSpendUsd(db, now);
  // Nothing left refuses even an analysis expected to cost nothing.
  if (spent + usd > capUsd + ROUNDING_USD || spent >= capUsd) {
    return { ok: false, code: "monthly-cap", retryAfter: monthStart(now, 1) };
  }
  if (recent.length >= DAILY_ANALYSES) {
    // When enough of them have left the window.
    const leaving = recent[recent.length - DAILY_ANALYSES]!.createdAt;
    return {
      ok: false,
      code: "daily-limit",
      retryAfter: new Date(leaving.getTime() + DAY_MS),
    };
  }
  return null;
}

/**
 * Runs `work` in a transaction, one at a time across the whole app, so nothing
 * is allowed on the strength of a total that is changing. The lock lasts until
 * the transaction ends.
 */
function withSpendLock<T>(db: Db, work: (tx: Db) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('analysis_charges'))`,
    );
    return work(tx);
  });
}

/** Sets spend aside for a run, or says which limit stands in the way. */
export function reserveSpend(
  db: Db,
  charge: {
    id: string;
    analysisId: string;
    takeId: string;
    userId: string;
    usd: number;
  },
  options: Options,
): Promise<{ ok: true } | LimitRefusal> {
  const { usd, ...values } = charge;
  return withSpendLock(db, async (tx) => {
    // A step run again finds what it reserved before.
    if (await findCharge(tx, charge.id)) return { ok: true as const };
    const refused = await checkLimits(tx, charge.userId, usd, options);
    if (refused) return refused;
    await tx
      .insert(analysisCharges)
      .values({ ...values, reservedUsd: usd, createdAt: options.now });
    return { ok: true as const };
  });
}

async function findCharge(db: Db, id: string) {
  const [charge] = await db
    .select()
    .from(analysisCharges)
    .where(eq(analysisCharges.id, id));
  return charge;
}

/**
 * Adds a paid call to a run's charge, at the most it may cost, before it is
 * made. False, adding nothing, if that would take the month past the cap or the
 * run has no charge. `resolveCharge` must follow once the call is over.
 */
export function precharge(
  db: Db,
  chargeId: string,
  usd: number,
  { capUsd }: { capUsd: number },
): Promise<boolean> {
  return withSpendLock(db, async (tx) => {
    const charge = await findCharge(tx, chargeId);
    if (!charge) return false;
    const { reservedUsd: reserved, spentUsd: spent } = charge;
    const counted =
      charge.settled && !charge.unknown && charge.openCalls === 0
        ? spent
        : Math.max(reserved, spent);
    const more = Math.max(reserved, spent + usd) - counted;
    // Against the month the charge counts in.
    const total = (await monthSpendUsd(tx, charge.createdAt)) + more;
    if (total > capUsd + ROUNDING_USD) return false;
    await tx
      .update(analysisCharges)
      .set({
        spentUsd: sql`${spentUsd} + ${usd}`,
        openCalls: sql`${openCalls} + 1`,
        settled: false,
      })
      .where(eq(analysisCharges.id, chargeId));
    return true;
  });
}

/**
 * Records what a precharged call cost. With `unknown`, `actual` is a guess and
 * the whole reservation stays counted.
 */
export async function resolveCharge(
  db: Db,
  chargeId: string,
  call: { precharged: number; actual: number; unknown?: boolean },
): Promise<void> {
  await db
    .update(analysisCharges)
    .set({
      spentUsd: sql`${spentUsd} + ${call.actual - call.precharged}::double precision`,
      openCalls: sql`${openCalls} - 1`,
      unknown: call.unknown ? true : undefined,
    })
    .where(eq(analysisCharges.id, chargeId));
}

/** The run is over: from now on its charge counts as what it spent, if known. */
export async function settleCharge(db: Db, chargeId: string): Promise<void> {
  await db
    .update(analysisCharges)
    .set({ settled: true })
    .where(eq(analysisCharges.id, chargeId));
}
