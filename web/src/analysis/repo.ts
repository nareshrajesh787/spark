// Stored analyses. Server only. Every query filters by the owner.
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { analyses, takes, type Analysis, type TalkSnapshot } from "@/db/schema";
import { takeName } from "@/takes/take-name";
import { DIMENSIONS, type Dimension, type Level } from "./rubrics";

export type { Analysis, TalkSnapshot };
export type AnalysisStatus = Analysis["status"];

/** Statuses of a run still under way. */
export const ACTIVE_STATUSES = [
  "queued",
  "transcribing",
  "measuring",
  "judging",
] as const satisfies readonly AnalysisStatus[];

export const isActive = (status: AnalysisStatus) =>
  (ACTIVE_STATUSES as readonly AnalysisStatus[]).includes(status);

/** Runs a take may have, the first included. */
export const MAX_RUNS = 5;
/** A run under way that has saved nothing for this long is taken to be lost. */
export const STALE_RUN_MS = 2 * 60 * 60_000;

export function canRetry(
  { status, run, updatedAt, retryAfter }: Analysis,
  now: Date,
): boolean {
  if (status === "limited") return !retryAfter || now >= retryAfter;
  const lost =
    isActive(status) && now.getTime() - updatedAt.getTime() > STALE_RUN_MS;
  return (status === "failed" || lost) && run < MAX_RUNS;
}

/** One run of one analysis, as its workflow knows it: ids only. */
export type Ref = { analysisId: string; userId: string; run: number };

/**
 * The analysis and its take, if the take still exists and is the user's, and no
 * later run has replaced this one.
 */
export async function loadRun(db: Db, { analysisId, userId, run }: Ref) {
  const [found] = await db
    .select({ analysis: analyses, take: takes })
    .from(analyses)
    .innerJoin(
      takes,
      and(eq(takes.id, analyses.takeId), eq(takes.userId, analyses.userId)),
    )
    .where(
      and(
        eq(analyses.id, analysisId),
        eq(analyses.userId, userId),
        eq(analyses.run, run),
      ),
    );
  return found ?? null;
}

/** The row of a run still under way. */
export const activeRun = ({ analysisId, userId, run }: Ref) =>
  and(
    eq(analyses.id, analysisId),
    eq(analyses.userId, userId),
    eq(analyses.run, run),
    inArray(analyses.status, [...ACTIVE_STATUSES]),
  );

/**
 * Updates a run still under way. False, writing nothing, when it is over,
 * replaced or deleted: nothing here ever creates a row.
 */
export async function saveRun(
  db: Db,
  ref: Ref,
  values: Partial<typeof analyses.$inferInsert>,
  now: Date,
): Promise<boolean> {
  const saved = await db
    .update(analyses)
    .set({ errorCode: null, ...values, updatedAt: now })
    .where(activeRun(ref))
    .returning({ id: analyses.id });
  return saved.length > 0;
}

export async function findAnalysis(
  db: Db,
  userId: string,
  takeId: string,
): Promise<Analysis | null> {
  // Postgres errors on a malformed uuid; ids from URLs should just miss.
  if (!z.guid().safeParse(takeId).success) return null;
  const [row] = await db
    .select()
    .from(analyses)
    .where(and(eq(analyses.takeId, takeId), eq(analyses.userId, userId)));
  return row ?? null;
}

/**
 * An analysis as its owner may see it: no provider ids, costs or anything of
 * where the audio is kept. Results fill in step by step.
 */
function toView(row: Analysis, now: Date, previous: Previous | null = null) {
  const { transcript } = row;
  return {
    takeId: row.takeId,
    status: row.status,
    errorCode: row.errorCode,
    retryAfter: row.retryAfter,
    canRetry: canRetry(row, now),
    talk: row.talk,
    transcript: transcript && {
      words: transcript.words,
      language: transcript.language,
    },
    acoustics: row.acoustics,
    measures: row.measures,
    alignment: row.alignment,
    judgment: row.judgment,
    coaching: row.coaching,
    rubricVersion: row.rubricVersion,
    speechModel: row.speechModel,
    languageModel: row.languageModel,
    updatedAt: row.updatedAt,
    previous,
  };
}

/** What an earlier take of the same talk was told, to show what has changed. */
export type Previous = {
  takeName: string;
  levels: Record<Dimension, Level>;
  fixTitles: string[];
};

/**
 * The latest finished analysis of an earlier take of the same talk, named by
 * that take's place in the talk. Practice answers are neither compared nor
 * counted. No provider is asked.
 */
async function findPrevious(db: Db, row: Analysis): Promise<Previous | null> {
  if (row.status !== "done") return null;
  const [own] = await db
    .select({ talkId: takes.talkId })
    .from(takes)
    .where(and(eq(takes.id, row.takeId), eq(takes.userId, row.userId)));
  if (!own?.talkId) return null;
  const all = await db
    .select({
      takeId: takes.id,
      status: analyses.status,
      judgment: analyses.judgment,
      coaching: analyses.coaching,
    })
    .from(takes)
    .leftJoin(
      analyses,
      and(eq(analyses.takeId, takes.id), eq(analyses.userId, takes.userId)),
    )
    .where(
      and(
        eq(takes.userId, row.userId),
        eq(takes.talkId, own.talkId),
        eq(takes.kind, "talk"),
      ),
    )
    .orderBy(asc(takes.createdAt), asc(takes.id));
  // -1 for a practice answer, which is compared with nothing.
  const at = all.findIndex((found) => found.takeId === row.takeId);
  for (let index = at - 1; index >= 0; index--) {
    const { judgment, coaching, status } = all[index]!;
    if (status !== "done" || !judgment || !coaching) continue;
    const levels = {} as Record<Dimension, Level>;
    for (const name of DIMENSIONS) {
      const found = judgment.dimensions.find((d) => d.name === name);
      if (!found) break;
      levels[name] = found.level;
    }
    if (Object.keys(levels).length < DIMENSIONS.length) continue;
    return {
      takeName: takeName(index),
      levels,
      fixTitles: coaching.fixes.map((fix) => fix.title),
    };
  }
  return null;
}

export type AnalysisView = ReturnType<typeof toView>;

/** The analysis of the user's take, or null if it has none. */
export async function getAnalysis(
  db: Db,
  userId: string,
  takeId: string,
  now = new Date(),
): Promise<AnalysisView | null> {
  const row = await findAnalysis(db, userId, takeId);
  return row && toView(row, now, await findPrevious(db, row));
}

/** The status of each analysed take of the user's talk, by take id. */
export async function listAnalysisStatuses(
  db: Db,
  userId: string,
  talkId: string,
): Promise<Map<string, AnalysisStatus>> {
  if (!z.guid().safeParse(talkId).success) return new Map();
  const rows = await db
    .select({ takeId: analyses.takeId, status: analyses.status })
    .from(analyses)
    .innerJoin(
      takes,
      and(eq(takes.id, analyses.takeId), eq(takes.userId, analyses.userId)),
    )
    .where(and(eq(analyses.userId, userId), eq(takes.talkId, talkId)));
  return new Map(rows.map((row) => [row.takeId, row.status]));
}

/** Whether any of the user's takes has been analysed. */
export async function hasAnalyses(db: Db, userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: analyses.id })
    .from(analyses)
    .where(eq(analyses.userId, userId))
    .limit(1);
  return rows.length > 0;
}
