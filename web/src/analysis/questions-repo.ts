// A talk's predicted questions. Server only. Every query filters by the owner.
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { predictedQuestions } from "@/db/schema";
import type { Question } from "./questions";

/** `talkId` is one of the user's talks. */
export async function findQuestions(
  db: Db,
  userId: string,
  talkId: string,
): Promise<Question[]> {
  if (!z.guid().safeParse(talkId).success) return [];
  const [row] = await db
    .select({ questions: predictedQuestions.questions })
    .from(predictedQuestions)
    .where(
      and(
        eq(predictedQuestions.talkId, talkId),
        eq(predictedQuestions.userId, userId),
      ),
    );
  return row?.questions ?? [];
}

/** Replaces the talk's set. Throws if the talk isn't the user's or has gone. */
export async function saveQuestions(
  db: Db,
  userId: string,
  talkId: string,
  questions: Question[],
): Promise<void> {
  await db
    .insert(predictedQuestions)
    .values({ talkId, userId, questions })
    .onConflictDoUpdate({
      target: predictedQuestions.talkId,
      set: { questions, createdAt: new Date() },
      setWhere: eq(predictedQuestions.userId, userId),
    });
}
