// Stored analyses. Server only. Every query filters by the owner.
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
} from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import {
  analyses,
  fixRatings,
  takes,
  type Analysis,
  type FixRating,
  type TalkSnapshot,
} from "@/db/schema";
import { bridgeFrom, type Bridge } from "@/practice/bridge";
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
function toView(
  row: Analysis,
  now: Date,
  previous: Previous | null = null,
  ratings: Record<number, FixRating> = {},
  practise: Bridge | null = null,
) {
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
    practise,
    /** What the speaker said of each fix, by its place. */
    fixRatings: ratings,
  };
}

/** What an earlier take of the same talk was told, to show what has changed. */
export type Previous = {
  takeName: string;
  /** A practice session may not have judged every dimension. */
  levels: Partial<Record<Dimension, Level>>;
  fixTitles: string[];
};

/** The talk's full takes and their analyses, oldest first. Not practice. */
function fullTakes(db: Db, userId: string, talkId: string) {
  return db
    .select({
      takeId: takes.id,
      status: analyses.status,
      judgment: analyses.judgment,
      coaching: analyses.coaching,
      talk: analyses.talk,
      measures: analyses.measures,
      acoustics: analyses.acoustics,
    })
    .from(takes)
    .leftJoin(
      analyses,
      and(eq(analyses.takeId, takes.id), eq(analyses.userId, takes.userId)),
    )
    .where(
      and(
        eq(takes.userId, userId),
        eq(takes.talkId, talkId),
        eq(takes.kind, "talk"),
      ),
    )
    .orderBy(asc(takes.createdAt), asc(takes.id));
}

/** What a finished analysis said, or null unless it covers every dimension. */
function results({
  status,
  judgment,
  coaching,
}: Awaited<ReturnType<typeof fullTakes>>[number]) {
  if (status !== "done" || !judgment || !coaching) return null;
  const levels = {} as Record<Dimension, Level>;
  for (const name of DIMENSIONS) {
    const found = judgment.dimensions.find((d) => d.name === name);
    if (!found) return null;
    levels[name] = found.level;
  }
  return { levels, fixTitles: coaching.fixes.map((fix) => fix.title) };
}

/**
 * The latest finished analysis of an earlier take of the same talk, named by
 * that take's place in the talk. Practice answers are neither compared nor
 * counted. No provider is asked.
 */
async function findPrevious(db: Db, row: Analysis): Promise<Previous | null> {
  if (row.status !== "done") return null;
  const [own] = await db
    .select({
      talkId: takes.talkId,
      kind: takes.kind,
      createdAt: takes.createdAt,
    })
    .from(takes)
    .where(and(eq(takes.id, row.takeId), eq(takes.userId, row.userId)));
  if (!own) return null;
  if (!own.talkId) {
    return own.kind === "practice"
      ? lastSession(db, row.userId, own.createdAt)
      : null;
  }
  const all = await fullTakes(db, row.userId, own.talkId);
  // -1 for a practice answer, which is compared with nothing.
  const at = all.findIndex((found) => found.takeId === row.takeId);
  for (let index = at - 1; index >= 0; index--) {
    const found = results(all[index]!);
    if (found) return { takeName: takeName(index), ...found };
  }
  return null;
}

/** The latest finished analysis of a practice session made before `before`. */
async function lastSession(
  db: Db,
  userId: string,
  before: Date,
): Promise<Previous | null> {
  const [found] = await db
    .select({ judgment: analyses.judgment, coaching: analyses.coaching })
    .from(takes)
    .innerJoin(
      analyses,
      and(eq(analyses.takeId, takes.id), eq(analyses.userId, takes.userId)),
    )
    .where(
      and(
        eq(takes.userId, userId),
        isNull(takes.talkId),
        eq(takes.kind, "practice"),
        lt(takes.createdAt, before),
        eq(analyses.status, "done"),
      ),
    )
    .orderBy(desc(takes.createdAt), desc(takes.id))
    .limit(1);
  if (!found?.judgment || !found.coaching) return null;
  return {
    takeName: "your last session",
    levels: Object.fromEntries(
      found.judgment.dimensions.map(({ name, level }) => [name, level]),
    ),
    fixTitles: found.coaching.fixes.map((fix) => fix.title),
  };
}

/** How the talk's analysed full takes have moved. */
export type Progression = {
  first: Record<Dimension, Level>;
  /** Null while only one take has been analysed. */
  latest: Record<Dimension, Level> | null;
  /** From the latest analysis. */
  fixTitles: string[];
  /** The drill for what the latest take showed, if anything stood out. */
  practise?: Bridge;
};

/** Null while no full take of the user's talk has a finished analysis. */
export async function getProgression(
  db: Db,
  userId: string,
  talkId: string,
): Promise<Progression | null> {
  if (!z.guid().safeParse(talkId).success) return null;
  const found = (await fullTakes(db, userId, talkId)).flatMap((take) => {
    const said = results(take);
    return said ? [{ take, ...said }] : [];
  });
  const first = found[0];
  const last = found.at(-1);
  if (!first || !last) return null;
  const bridge = bridgeOf(last.take);
  return {
    first: first.levels,
    latest: found.length > 1 ? last.levels : null,
    fixTitles: last.fixTitles,
    ...(bridge && { practise: bridge }),
  };
}

/** Null until everything it is worked out from has arrived. */
function bridgeOf({
  talk,
  judgment,
  measures,
  acoustics,
}: Pick<Analysis, "judgment" | "measures" | "acoustics"> & {
  talk: Analysis["talk"] | null;
}): Bridge | null {
  return talk && judgment && measures && acoustics
    ? bridgeFrom({ talk, judgment, measures, acoustics })
    : null;
}

/** Only a full run of a talk says what to practise for it. */
async function practiseFor(db: Db, row: Analysis): Promise<Bridge | null> {
  if (row.status !== "done") return null;
  const [own] = await db
    .select({ kind: takes.kind })
    .from(takes)
    .where(and(eq(takes.id, row.takeId), eq(takes.userId, row.userId)));
  return own?.kind === "talk" ? bridgeOf(row) : null;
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
  if (!row) return null;
  const rated = await db
    .select({ index: fixRatings.fixIndex, rating: fixRatings.rating })
    .from(fixRatings)
    .where(and(eq(fixRatings.takeId, takeId), eq(fixRatings.userId, userId)));
  return toView(
    row,
    now,
    await findPrevious(db, row),
    Object.fromEntries(rated.map(({ index, rating }) => [index, rating])),
    await practiseFor(db, row),
  );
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

/**
 * Whether any take of a talk of the user's has been analysed, after which the
 * talk page's note about what is sent can be short.
 */
export async function hasAnalyses(db: Db, userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: analyses.id })
    .from(analyses)
    .innerJoin(
      takes,
      and(eq(takes.id, analyses.takeId), eq(takes.userId, analyses.userId)),
    )
    .where(
      and(
        eq(analyses.userId, userId),
        isNotNull(takes.talkId),
        // An opening sends no script, so its note says less.
        ne(takes.kind, "opening"),
      ),
    )
    .limit(1);
  return rows.length > 0;
}
