// The fixes last given on a talk. Server only; filtered by the owner.
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { analyses, takes } from "@/db/schema";

/** From the newest full take with finished feedback; empty if none has any. */
export async function latestFixTitles(
  db: Db,
  userId: string,
  talkId: string,
): Promise<string[]> {
  if (!z.guid().safeParse(talkId).success) return [];
  const [row] = await db
    .select({ coaching: analyses.coaching })
    .from(analyses)
    .innerJoin(
      takes,
      and(eq(takes.id, analyses.takeId), eq(takes.userId, analyses.userId)),
    )
    .where(
      and(
        eq(analyses.userId, userId),
        eq(takes.talkId, talkId),
        eq(takes.kind, "talk"),
        eq(analyses.status, "done"),
        isNotNull(analyses.coaching),
      ),
    )
    .orderBy(desc(takes.createdAt), desc(takes.id))
    .limit(1);
  return row?.coaching?.fixes.map((fix) => fix.title) ?? [];
}
