import { and, desc, eq, lte } from "drizzle-orm";
import { z } from "zod";
import { removeTranscriptsOfDeleted } from "@/analysis/jobs";
import type { Db } from "@/db/client";
import { takes, talks, type Talk } from "@/db/schema";
import { releaseUploads } from "@/takes/quota";
import { deleteBlobs } from "@/takes/storage";
import {
  scriptSchema,
  talkInputSchema,
  wrapUpSchema,
  type TalkInput,
} from "./schema";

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

/**
 * Changes everything written about the talk except its script, which has its
 * own editor. False, changing nothing, if the talk isn't the user's. Analyses
 * keep the talk as it was.
 */
export async function updateTalkDetails(
  db: Db,
  userId: string,
  talkId: string,
  input: TalkInput,
): Promise<boolean> {
  if (!isUuid(talkId)) return false;
  // Re-parsing strips unknown keys, so input can't set `userId`, `id`, etc.
  const values: Partial<TalkInput> = talkInputSchema.parse(input);
  delete values.script;
  const changed = await db
    .update(talks)
    .set(values)
    .where(ownTalk(userId, talkId))
    .returning({ id: talks.id });
  return changed.length > 0;
}

/**
 * Replaces the talk's script. False, changing nothing, if the talk isn't the
 * user's or the script can't be saved.
 */
export async function updateTalkScript(
  db: Db,
  userId: string,
  talkId: string,
  script: unknown,
): Promise<boolean> {
  const parsed = scriptSchema.safeParse(script);
  if (!isUuid(talkId) || !parsed.success) return false;
  const changed = await db
    .update(talks)
    .set({ script: parsed.data })
    .where(ownTalk(userId, talkId))
    .returning({ id: talks.id });
  return changed.length > 0;
}

/**
 * Saves how the talk went. False, changing nothing, if the talk isn't the
 * user's, has not had its day, or what was said can't be saved.
 */
export async function updateTalkWrapUp(
  db: Db,
  userId: string,
  talkId: string,
  input: unknown,
): Promise<boolean> {
  const parsed = wrapUpSchema.safeParse(input);
  if (!isUuid(talkId) || !parsed.success) return false;
  const { rating, note } = parsed.data;
  // The viewer's calendar can be a day ahead of the server's.
  const latest = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const changed = await db
    .update(talks)
    .set({ wrapUpRating: rating, wrapUpNote: note || null })
    // A talk without a date matches neither.
    .where(and(ownTalk(userId, talkId), lte(talks.talkDate, latest)))
    .returning({ id: talks.id });
  return changed.length > 0;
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

/**
 * Deletes the talk, its takes and their audio. The audio goes first and the
 * rows only once it has, so a failure leaves something to retry.
 */
export async function deleteTalk(
  db: Db,
  userId: string,
  talkId: string,
): Promise<void> {
  if (!isUuid(talkId)) return;
  const deleted = await db.transaction(async (tx) => {
    // Locked until the end: a take being saved to this talk has to wait, then
    // fails, instead of being cascaded away with its audio left in the store.
    const [talk] = await tx
      .select({ id: talks.id })
      .from(talks)
      .where(ownTalk(userId, talkId))
      .for("update");
    if (!talk) return [];
    const audio = await tx
      .select({ id: takes.id, pathname: takes.blobPathname })
      .from(takes)
      .where(and(eq(takes.talkId, talk.id), eq(takes.userId, userId)));
    const pathnames = audio.map((take) => take.pathname);
    await deleteBlobs(pathnames);
    await releaseUploads(tx, pathnames);
    await tx.delete(talks).where(ownTalk(userId, talk.id));
    return audio.map((take) => take.id);
  });
  // After the commit: the rows aren't locked while the provider is asked.
  await removeTranscriptsOfDeleted(db, { takeIds: deleted });
}
