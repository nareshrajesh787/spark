// How much model use may be paid for: analyses, and one-off calls (chat replies,
// predictions of questions). Server only.
//
// Each run of an analysis has a charge in `analysis_charges`, reserved before
// its first paid call. Every paid call is then added to the charge at its worst
// cost before it is made, and corrected once the real cost is known. A charge
// counts as the larger of its reservation and its spending, until the run is
// over and every call's cost is known; from then on, as what was spent.
//
// A one-off call has a charge of its own, reserved at its worst cost and settled
// once at what was billed. Never settled, it goes on counting its reservation.
//
// The monthly cap sums every kind of charge made this calendar month (UTC). Each
// kind has its own daily limit, on an account's charges of the last 24 hours.
//
// An account also has a monthly allowance of audio: each take analysed this
// calendar month counts once, at its measured length, however many runs it had.
// The ledger outlives takes, so deleting one gives nothing back.
import { and, asc, eq, gt, gte, isNull, lt, ne, sql, sum } from "drizzle-orm";
import { logSafely } from "@/auth/log";
import type { Db } from "@/db/client";
import { analysisCharges } from "@/db/schema";
import {
  DAILY_ANALYSES,
  DAILY_CHAT_REPLIES,
  DAILY_QUESTION_PREDICTIONS,
  MONTHLY_AUDIO_MINUTES,
} from "./allowance";

export { DAILY_ANALYSES };
const DEFAULT_CAP_USD = 5;
const DAY_MS = 24 * 60 * 60_000;
const HOUR_MS = 60 * 60_000;
const MONTHLY_AUDIO_MS = MONTHLY_AUDIO_MINUTES * 60_000;
/** Longer than any run takes: an unfinished charge older than this is lost. */
const IN_FLIGHT_MS = 2 * HOUR_MS;
/** Sums of fractions of a cent are not exact. */
const ROUNDING_USD = 1e-9;

/** `ANALYSIS_MONTHLY_CAP_USD`. A value that makes no sense allows nothing. */
export function monthlyCapUsd(env: Record<string, string | undefined>) {
  const value = env.ANALYSIS_MONTHLY_CAP_USD;
  if (!value) return DEFAULT_CAP_USD;
  const cap = Number(value);
  return Number.isFinite(cap) && cap >= 0 ? cap : 0;
}

export type LimitCode =
  | "daily-limit"
  | "monthly-cap"
  | "monthly-allowance"
  | "chat-daily-limit"
  | "questions-daily-limit";

/** What a charge pays for. */
export type ChargeKind = "analysis" | "chat" | "questions";

const DAILY: Record<ChargeKind, { count: number; code: LimitCode }> = {
  analysis: { count: DAILY_ANALYSES, code: "daily-limit" },
  chat: { count: DAILY_CHAT_REPLIES, code: "chat-daily-limit" },
  questions: {
    count: DAILY_QUESTION_PREDICTIONS,
    code: "questions-daily-limit",
  },
};

export type LimitRefusal = { ok: false; code: LimitCode; retryAfter: Date };

type Options = { capUsd: number; now: Date };

const { reservedUsd, spentUsd, settled, unknown, openCalls } = analysisCharges;

/** What a charge counts as, in SQL. As `counted` below. */
const countedUsd = sql<number>`case when ${settled} and not ${unknown} and ${openCalls} = 0 then ${spentUsd} else greatest(${reservedUsd}, ${spentUsd}) end`;

const isUsd = (usd: number) => Number.isFinite(usd) && usd >= 0;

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

/** The length each of the account's analyses counts for this month. */
async function audioThisMonth(db: Db, userId: string, now: Date) {
  const { analysisId, audioMs, billedMs, createdAt } = analysisCharges;
  const rows = await db
    .select({
      analysisId,
      ms: sql<number>`max(greatest(coalesce(${audioMs}, 0), coalesce(${billedMs}, 0)))`,
    })
    .from(analysisCharges)
    .where(
      and(
        eq(analysisCharges.userId, userId),
        eq(analysisCharges.kind, "analysis"),
        gte(createdAt, monthStart(now)),
        lt(createdAt, monthStart(now, 1)),
      ),
    )
    .groupBy(analysisId);
  return new Map(rows.map((row) => [row.analysisId, Number(row.ms)]));
}

const total = (counted: Map<unknown, number>) =>
  [...counted.values()].reduce((sum, ms) => sum + ms, 0);

/** Audio counted against the account's allowance for the month of `now`. */
export const audioMsThisMonth = async (db: Db, userId: string, now: Date) =>
  total(await audioThisMonth(db, userId, now));

/** What is left of the account's allowance, in whole minutes, and until when. */
export async function allowanceLeft(db: Db, userId: string, now: Date) {
  const left = MONTHLY_AUDIO_MS - (await audioMsThisMonth(db, userId, now));
  return {
    minutesLeft: Math.max(0, Math.floor(left / 60_000)),
    resetsAt: monthStart(now, 1).toISOString(),
  };
}

/** A take to be analysed: its analysis, and its measured length if known. */
type Audio = { analysisId?: string; audioMs?: number };

async function overAllowance(
  db: Db,
  userId: string,
  { analysisId, audioMs = 0 }: Audio,
  now: Date,
): Promise<LimitRefusal | null> {
  const counted = await audioThisMonth(db, userId, now);
  // A take counted already may run again.
  if (analysisId && counted.get(analysisId)) return null;
  const used = total(counted);
  if (used < MONTHLY_AUDIO_MS && used + audioMs <= MONTHLY_AUDIO_MS) {
    return null;
  }
  return {
    ok: false,
    code: "monthly-allowance",
    retryAfter: monthStart(now, 1),
  };
}

/**
 * How much of the month's count is only set aside by runs under way, and may be
 * given back as they finish.
 */
async function heldByRunsUnderWayUsd(db: Db, now: Date): Promise<number> {
  const [row] = await db
    .select({ usd: sum(sql`greatest(${reservedUsd} - ${spentUsd}, 0)`) })
    .from(analysisCharges)
    .where(
      and(
        eq(settled, false),
        eq(unknown, false),
        gte(analysisCharges.createdAt, monthStart(now)),
        gt(analysisCharges.createdAt, new Date(now.getTime() - IN_FLIGHT_MS)),
      ),
    );
  return Number(row?.usd ?? 0);
}

/**
 * When to try again after the monthly cap refused `usd`: in an hour if runs
 * under way are all that stand in the way, and otherwise next month.
 */
export async function capRetryAfter(
  db: Db,
  usd: number,
  { capUsd, now }: Options,
): Promise<Date> {
  const nextMonth = monthStart(now, 1);
  const firm =
    (await monthSpendUsd(db, now)) - (await heldByRunsUnderWayUsd(db, now));
  const roomLater = firm + usd <= capUsd + ROUNDING_USD && firm < capUsd;
  if (!roomLater) return nextMonth;
  return new Date(Math.min(now.getTime() + HOUR_MS, nextMonth.getTime()));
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
 * Which limit one more charge of `kind` (an analysis by default), expected to
 * cost `usd`, would break. Writes nothing, so only `reserveSpend` and
 * `reserveCall` can rely on the answer.
 */
export async function checkLimits(
  db: Db,
  userId: string,
  usd: number,
  options: Options,
  kind: ChargeKind = "analysis",
  audio: Audio = {},
): Promise<LimitRefusal | null> {
  const { capUsd, now } = options;
  const recent = await db
    .select({ createdAt: analysisCharges.createdAt })
    .from(analysisCharges)
    .where(
      and(
        eq(analysisCharges.userId, userId),
        eq(analysisCharges.kind, kind),
        gt(analysisCharges.createdAt, new Date(now.getTime() - DAY_MS)),
      ),
    )
    .orderBy(asc(analysisCharges.createdAt));
  const spent = await monthSpendUsd(db, now);
  // Nothing left refuses even an analysis expected to cost nothing.
  if (spent + usd > capUsd + ROUNDING_USD || spent >= capUsd) {
    const retryAfter = await capRetryAfter(db, usd, options);
    return { ok: false, code: "monthly-cap", retryAfter };
  }
  if (kind === "analysis") {
    const refused = await overAllowance(db, userId, audio, now);
    if (refused) return refused;
  }
  const daily = DAILY[kind];
  if (recent.length >= daily.count) {
    // When enough of them have left the window.
    const leaving = recent[recent.length - daily.count]!.createdAt;
    return {
      ok: false,
      code: daily.code,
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
    /** The take's length as the server measured it. */
    audioMs?: number;
  },
  options: Options,
): Promise<{ ok: true } | LimitRefusal> {
  const { usd, ...values } = charge;
  return withSpendLock(db, async (tx) => {
    // A step run again finds what it reserved before.
    if (await findCharge(tx, charge.id)) return { ok: true as const };
    const refused = await checkLimits(
      tx,
      charge.userId,
      usd,
      options,
      "analysis",
      charge,
    );
    if (refused) return refused;
    await tx
      .insert(analysisCharges)
      .values({ ...values, reservedUsd: usd, createdAt: options.now });
    return { ok: true as const };
  });
}

/**
 * Sets spend aside for one model call outside an analysis (a chat reply, a
 * prediction of questions), at the most it may cost. Counts to the same monthly
 * cap as analyses. Keeps nothing but a random id and the account. Follow with
 * `settleCall` once the call is over; a call never settled keeps its whole
 * reservation counted. Throws, reserving nothing, if `worstCaseUsd` is not a
 * sum of money.
 */
export function reserveCall(
  db: Db,
  call: {
    userId: string;
    kind: "chat" | "questions";
    worstCaseUsd: number;
    now: Date;
    capUsd: number;
  },
): Promise<{ ok: true; chargeId: string } | LimitRefusal> {
  const { userId, kind, worstCaseUsd: usd, now, capUsd } = call;
  // A NaN stored would void the month's total, and so the cap.
  if (!isUsd(usd)) {
    return Promise.reject(new RangeError(`Invalid worstCaseUsd: ${usd}`));
  }
  return withSpendLock(db, async (tx) => {
    const refused = await checkLimits(tx, userId, usd, { capUsd, now }, kind);
    if (refused) return refused;
    const chargeId = crypto.randomUUID();
    await tx.insert(analysisCharges).values({
      id: chargeId,
      kind,
      userId,
      reservedUsd: usd,
      createdAt: now,
    });
    return { ok: true as const, chargeId };
  });
}

/**
 * The call is over, and cost `actualUsd`: from now on it counts as that, even
 * if more than was set aside, since it has been billed. Only the first
 * settlement of a one-off call takes effect, and a figure that is not a sum of
 * money is ignored, leaving the reservation counted.
 */
export async function settleCall(
  db: Db,
  chargeId: string,
  actualUsd: number,
): Promise<void> {
  if (!isUsd(actualUsd)) {
    logSafely("error", `A call's cost was not a sum of money: ${actualUsd}`);
    return;
  }
  await db
    .update(analysisCharges)
    .set({ spentUsd: actualUsd, settled: true })
    .where(
      and(
        eq(analysisCharges.id, chargeId),
        ne(analysisCharges.kind, "analysis"),
        eq(settled, false),
      ),
    );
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

/**
 * Adds what a job turned out to cost beyond what its submission was charged.
 * Past the cap if need be, since it has been billed; and once per job, however
 * often it is reported. Works from the job id, as the take may be gone.
 */
export async function chargeOverrun(
  db: Db,
  jobId: string,
  { billedMs, extraUsd }: { billedMs: number; extraUsd: number },
): Promise<void> {
  await db
    .update(analysisCharges)
    .set({
      billedMs,
      spentUsd: sql`${spentUsd} + ${extraUsd}::double precision`,
    })
    .where(
      and(
        eq(analysisCharges.providerJobId, jobId),
        isNull(analysisCharges.billedMs),
      ),
    );
}

/** The run is over: from now on its charge counts as what it spent, if known. */
export async function settleCharge(db: Db, chargeId: string): Promise<void> {
  await db
    .update(analysisCharges)
    .set({ settled: true })
    .where(eq(analysisCharges.id, chargeId));
}
