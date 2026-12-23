// The analysed takes behind a speaker's profile. Server only.
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { analyses, takes } from "@/db/schema";
import { toPoint } from "./points";
import type { Point } from "./profile";

/** Enough for every area's window, delivery-only takes among them. */
const LATEST = 40;

/** The user's latest analysed takes, of every kind, newest first. */
export async function loadPoints(db: Db, userId: string): Promise<Point[]> {
  const rows = await db
    .select({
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
    .where(and(eq(analyses.userId, userId), eq(analyses.status, "done")))
    .orderBy(desc(takes.createdAt), desc(takes.id))
    .limit(LATEST);
  return rows.flatMap(({ judgment, measures, acoustics, ...row }) =>
    judgment && measures && acoustics
      ? [toPoint({ ...row, judgment, measures, acoustics })]
      : [],
  );
}
