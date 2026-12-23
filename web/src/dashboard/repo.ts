import { and, asc, desc, eq, ne } from "drizzle-orm";
import { practiceName, takeName } from "@/takes/take-name";
import type { Db } from "@/db/client";
import { takes, talks } from "@/db/schema";
import type { RecentTake, TalkRow, TimedTake } from "./summary";

const RECENT_TAKES = 5;
/** Covers seven calendar days in any time zone, clock changes included. */
const WEEK_REACH_MS = 8 * 86_400_000;

export type DashboardData = {
  talks: TalkRow[];
  /** Newest first. */
  recent: RecentTake[];
  /** Takes of the last 8 days. */
  week: TimedTake[];
};

/**
 * Everything the dashboard and the talks table show, for one user. What it
 * returns goes to the browser, so columns are chosen one by one: never a
 * storage path.
 */
export async function loadDashboard(
  db: Db,
  userId: string,
  now = new Date(),
): Promise<DashboardData> {
  const talkRows = await db
    .select({
      id: talks.id,
      title: talks.title,
      type: talks.type,
      audience: talks.audience,
      talkDate: talks.talkDate,
      createdAt: talks.createdAt,
      timeLimitMaxSec: talks.timeLimitMaxSec,
    })
    .from(talks)
    .where(eq(talks.userId, userId))
    .orderBy(desc(talks.createdAt));
  const takeRows = await db
    .select({
      id: takes.id,
      talkId: takes.talkId,
      durationMs: takes.durationMs,
      createdAt: takes.createdAt,
      kind: takes.kind,
    })
    .from(takes)
    // Attempts at an opening are a drill: not takes, nor counted as any.
    .where(and(eq(takes.userId, userId), ne(takes.kind, "opening")))
    // The order a talk's page numbers its takes in.
    .orderBy(asc(takes.createdAt), asc(takes.id));

  const byTalk = new Map(
    talkRows.map((talk) => [
      talk.id,
      {
        title: talk.title,
        count: 0,
        answers: 0,
        lastMs: null as number | null,
      },
    ]),
  );
  const named: RecentTake[] = [];
  for (const { id, talkId, durationMs, createdAt, kind } of takeRows) {
    const talk = talkId === null ? undefined : byTalk.get(talkId);
    if (!talk) continue;
    named.push({
      id,
      talkId: talkId!,
      talkTitle: talk.title,
      name:
        kind === "practice" ? practiceName(talk.answers) : takeName(talk.count),
      durationMs,
      createdAt: createdAt.toISOString(),
    });
    // A practice answer is not a take of the talk: not counted or timed as one.
    if (kind === "practice") {
      talk.answers += 1;
      continue;
    }
    talk.count += 1;
    talk.lastMs = durationMs;
  }
  const weekStart = now.getTime() - WEEK_REACH_MS;

  return {
    talks: talkRows.map((talk) => ({
      ...talk,
      createdAt: talk.createdAt.toISOString(),
      takeCount: byTalk.get(talk.id)!.count,
      lastDurationMs: byTalk.get(talk.id)!.lastMs,
    })),
    recent: named.slice(-RECENT_TAKES).reverse(),
    week: takeRows
      .filter((take) => take.createdAt.getTime() >= weekStart)
      .map((take) => ({
        createdAt: take.createdAt.toISOString(),
        durationMs: take.durationMs,
      })),
  };
}
