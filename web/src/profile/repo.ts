// The analysed takes behind a speaker's profile. Server only.
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/client";
import { analyses, takes } from "@/db/schema";
import { toPoint } from "./points";
import type { Point } from "./profile";

/** Enough for every area's window. */
const LATEST = 40;

/**
 * The user's latest analysed takes, of every kind, and as many of their latest
 * talk takes, which answers to questions must not push out. Newest first.
 */
export async function loadPoints(db: Db, userId: string): Promise<Point[]> {
  const latest = (kind?: SQL) =>
    db
      .select({
        takeId: analyses.takeId,
        createdAt: takes.createdAt,
        talk: analyses.talk,
        judgment: analyses.judgment,
        measures: analyses.measures,
        acoustics: analyses.acoustics,
      })
      .from(analyses)
      .innerJoin(
        takes,
        and(eq(takes.id, analyses.takeId), eq(takes.userId, analyses.userId)),
      )
      .where(
        and(
          eq(analyses.userId, userId),
          eq(analyses.status, "done"),
          // Looped many times over, openings would crowd out the takes.
          sql`${analyses.talk}->>'opening' is distinct from 'true'`,
          kind,
        ),
      )
      .orderBy(desc(takes.createdAt), desc(takes.id))
      .limit(LATEST);
  const [every, talkTakes] = await Promise.all([
    latest(),
    latest(sql`${analyses.talk}->>'practice' is distinct from 'true'`),
  ]);
  const rows = new Map([...every, ...talkTakes].map((r) => [r.takeId, r]));
  return [...rows.values()]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .flatMap(({ judgment, measures, acoustics, createdAt, talk }) =>
      judgment && measures && acoustics
        ? [toPoint({ createdAt, talk, judgment, measures, acoustics })]
        : [],
    );
}
