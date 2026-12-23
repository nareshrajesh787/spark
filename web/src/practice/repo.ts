// A user's practice sessions: takes with no talk. Server only.
import { and, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { analyses, takes } from "@/db/schema";

/** Sessions listed on the practice page. */
const SHOWN = 20;

/**
 * The latest sessions, oldest first. What it returns goes to the browser, so
 * columns are chosen one by one: never a storage path.
 */
export async function listSessions(db: Db, userId: string) {
  const rows = await db
    .select({
      id: takes.id,
      durationMs: takes.durationMs,
      createdAt: takes.createdAt,
      promptId: takes.promptId,
      analysis: analyses.status,
    })
    .from(takes)
    .leftJoin(
      analyses,
      and(eq(analyses.takeId, takes.id), eq(analyses.userId, takes.userId)),
    )
    .where(
      and(
        eq(takes.userId, userId),
        isNull(takes.talkId),
        eq(takes.kind, "practice"),
      ),
    )
    .orderBy(desc(takes.createdAt), desc(takes.id))
    .limit(SHOWN);
  return rows.reverse();
}
