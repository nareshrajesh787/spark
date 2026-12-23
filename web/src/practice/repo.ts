// A user's practice sessions: takes with no talk. Server only.
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { analyses, takes, weeklyGoals } from "@/db/schema";
import type { HabitRecords } from "./habit";
import { WELCOME } from "./library";

/**
 * Every session, oldest first: each can only be played or deleted from this
 * list, and storage quota bounds how many there are. What it returns goes to the
 * browser, so columns are chosen one by one: never a storage path.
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
    .orderBy(asc(takes.createdAt), asc(takes.id));
  return rows;
}

/** The user's latest first-visit take, if any, without its storage path. */
export async function findWelcome(db: Db, userId: string) {
  const [found] = await db
    .select({
      id: takes.id,
      durationMs: takes.durationMs,
      createdAt: takes.createdAt,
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
        eq(takes.promptId, WELCOME.id),
      ),
    )
    .orderBy(desc(takes.createdAt), desc(takes.id))
    .limit(1);
  return found ?? null;
}

/** What the weekly habit is worked out from. */
export async function loadHabit(db: Db, userId: string): Promise<HabitRecords> {
  const [sessions, goals] = await Promise.all([
    db
      .select({ at: takes.createdAt, durationMs: takes.durationMs })
      .from(takes)
      .where(
        and(
          eq(takes.userId, userId),
          isNull(takes.talkId),
          eq(takes.kind, "practice"),
        ),
      ),
    db
      .select({ at: weeklyGoals.createdAt, goal: weeklyGoals.goal })
      .from(weeklyGoals)
      .where(eq(weeklyGoals.userId, userId))
      .orderBy(asc(weeklyGoals.createdAt)),
  ]);
  const dated = <T extends { at: Date }>(rows: T[]) =>
    rows.map((row) => ({ ...row, at: row.at.toISOString() }));
  return { sessions: dated(sessions), goals: dated(goals) };
}

/**
 * Records the goal, which must be from 1 to 7. Earlier ones are kept: which week
 * a change falls in depends on the viewer's calendar, unknown here.
 */
export async function saveWeeklyGoal(
  db: Db,
  userId: string,
  goal: number,
  now = new Date(),
) {
  const [latest] = await db
    .select({ goal: weeklyGoals.goal })
    .from(weeklyGoals)
    .where(eq(weeklyGoals.userId, userId))
    .orderBy(desc(weeklyGoals.createdAt))
    .limit(1);
  if (latest?.goal === goal) return;
  await db.insert(weeklyGoals).values({ userId, goal, createdAt: now });
}
