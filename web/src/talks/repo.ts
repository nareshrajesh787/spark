import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { talks, type Talk } from "@/db/schema";
import { talkInputSchema, type TalkInput } from "./schema";

export type { Talk };

const isUuid = (value: string) => z.guid().safeParse(value).success;

/** Matches one talk only if it belongs to the user. */
const ownTalk = (userId: string, talkId: string) =>
  and(eq(talks.id, talkId), eq(talks.userId, userId));

export async function createTalk(
  db: Db,
  userId: string,
  input: TalkInput,
): Promise<Talk> {
  // Re-parsing strips unknown keys, so input can't set `userId`, `id`, etc.
  const values = talkInputSchema.parse(input);
  const [talk] = await db
    .insert(talks)
    .values({ ...values, userId })
    .returning();
  return talk!;
}

/** The user's talks, newest first. */
export async function listTalks(db: Db, userId: string): Promise<Talk[]> {
  return db
    .select()
    .from(talks)
    .where(eq(talks.userId, userId))
    .orderBy(desc(talks.createdAt));
}

export async function getTalk(
  db: Db,
  userId: string,
  talkId: string,
): Promise<Talk | null> {
  // Postgres errors on a malformed uuid; ids from URLs should just miss.
  if (!isUuid(talkId)) return null;
  const [talk] = await db.select().from(talks).where(ownTalk(userId, talkId));
  return talk ?? null;
}

/** Deletes the row (takes cascade). Stored audio is the caller's concern. */
export async function deleteTalkRow(
  db: Db,
  userId: string,
  talkId: string,
): Promise<void> {
  if (!isUuid(talkId)) return;
  await db.delete(talks).where(ownTalk(userId, talkId));
}
