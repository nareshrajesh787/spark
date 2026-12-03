import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { logSafely } from "@/auth/log";
import type { Db } from "@/db/client";
import { TAKE_KINDS, takes, type Take } from "@/db/schema";
import { getTalk } from "@/talks/repo";
import {
  DURATION_TOLERANCE_MS,
  isTakeMimeType,
  MAX_TAKE_BYTES,
  MAX_TAKE_MS,
  TAKE_MIME_TYPES,
} from "./limits";
import { isTakeId, isUnderUserPrefix, takePathname } from "./paths";
import { deleteBlobs, statBlob } from "./storage";

export type { Take };

/** A take that can't be saved. The message is safe to show its sender. */
export class InvalidTakeError extends Error {
  override name = "InvalidTakeError";
  constructor(message = "That recording couldn't be saved.") {
    super(message);
  }
}

export class ForbiddenPathError extends InvalidTakeError {
  override name = "ForbiddenPathError";
}

/**
 * The upload can never become a take, so it is deleted: a recording with no row
 * would be one its owner can't see or delete.
 */
export class UnusableUploadError extends InvalidTakeError {
  override name = "UnusableUploadError";
}

export class TalkNotFoundError extends UnusableUploadError {
  override name = "TalkNotFoundError";
  constructor() {
    super("That talk no longer exists.");
  }
}

const takeInputSchema = z
  .object({
    takeId: z.string().refine(isTakeId),
    talkId: z.guid().nullable(),
    kind: z.enum(TAKE_KINDS),
    blobPathname: z.string(),
    mimeType: z.enum(TAKE_MIME_TYPES),
    durationMs: z.int32().positive(),
  })
  // A talk take belongs to a talk; an onboarding take to none.
  .refine(({ kind, talkId }) => kind !== "talk" || talkId !== null)
  .refine(({ kind, talkId }) => kind !== "onboarding" || talkId === null);

export type TakeInput = {
  takeId: string;
  talkId: string | null;
  kind: Take["kind"];
  blobPathname: string;
  mimeType: string;
  durationMs: number;
};

/** Matches one take only if it belongs to the user. */
const ownTake = (userId: string, takeId: string) =>
  and(eq(takes.id, takeId), eq(takes.userId, userId));

async function findByPathname(db: Db, userId: string, pathname: string) {
  const [take] = await db
    .select()
    .from(takes)
    .where(and(eq(takes.blobPathname, pathname), eq(takes.userId, userId)));
  return take;
}

/** Checks the uploaded file itself, rather than what the client says of it. */
async function assertStoredAudio(pathname: string, mimeType: string) {
  const blob = await statBlob(pathname);
  if (!blob) {
    throw new InvalidTakeError("The upload didn't arrive. Please try again.");
  }
  if (blob.size > MAX_TAKE_BYTES) {
    throw new UnusableUploadError(
      "That file is too large. The limit is 100 MB.",
    );
  }
  if (blob.size === 0) throw new InvalidTakeError("That file is empty.");
  if (!blob.isPrivate || blob.pathname !== pathname) {
    throw new InvalidTakeError();
  }
  if (blob.contentType !== mimeType) throw new UnusableUploadError();
}

/** Best effort: the sender still needs to hear why the take was refused. */
async function discardUpload(db: Db, userId: string, pathname: string) {
  try {
    // Never a saved take's audio, including one saved while we were checking.
    if (await findByPathname(db, userId, pathname)) return;
    await deleteBlobs([pathname]);
  } catch (error) {
    logSafely("error", "Deleting a refused upload failed", error);
  }
}

/**
 * Records an uploaded file as a take. Safe to retry: a pathname that is already
 * saved returns its take. Nothing in `input` is trusted: the pathname must be
 * the user's own for this id and type, and the file must be in the store.
 *
 * `durationMs` is the client's measurement; only its limit is enforced.
 */
export async function createTake(
  db: Db,
  userId: string,
  input: TakeInput,
): Promise<Take> {
  if (
    typeof input?.blobPathname !== "string" ||
    !isUnderUserPrefix(userId, input.blobPathname)
  ) {
    throw new ForbiddenPathError();
  }
  const parsed = takeInputSchema.safeParse(input);
  if (!parsed.success) throw new InvalidTakeError();
  const { takeId, talkId, kind, blobPathname, mimeType, durationMs } =
    parsed.data;
  if (blobPathname !== takePathname(userId, takeId, mimeType)) {
    throw new InvalidTakeError();
  }

  const saved = await findByPathname(db, userId, blobPathname);
  if (saved) return saved;

  try {
    const limit = MAX_TAKE_MS[kind];
    if (durationMs > limit + DURATION_TOLERANCE_MS) {
      throw new UnusableUploadError(
        `That recording is too long. The limit is ${limit / 60_000} minutes.`,
      );
    }
    if (talkId !== null && !(await getTalk(db, userId, talkId))) {
      throw new TalkNotFoundError();
    }
    await assertStoredAudio(blobPathname, mimeType);
  } catch (error) {
    if (error instanceof UnusableUploadError) {
      await discardUpload(db, userId, blobPathname);
    }
    throw error;
  }

  const [created] = await db
    .insert(takes)
    .values({
      id: takeId,
      userId,
      talkId,
      kind,
      blobPathname,
      mimeType,
      durationMs,
    })
    // A concurrent retry may have saved it first.
    .onConflictDoNothing()
    .returning();
  const take = created ?? (await findByPathname(db, userId, blobPathname));
  // The conflict was on the id: it names some other take.
  if (!take) throw new InvalidTakeError();
  return take;
}

/**
 * Deletes an upload the user has given up on, unless a take references it. Best
 * effort; anything that isn't the name of a take's audio is ignored.
 */
export async function discardUnsavedUpload(
  db: Db,
  userId: string,
  takeId: unknown,
  mimeType: unknown,
): Promise<void> {
  if (typeof takeId !== "string" || !isTakeId(takeId)) return;
  if (typeof mimeType !== "string" || !isTakeMimeType(mimeType)) return;
  await discardUpload(db, userId, takePathname(userId, takeId, mimeType));
}

/** A talk's takes, oldest first. Don't send `blobPathname` to the browser. */
export async function listTakes(
  db: Db,
  userId: string,
  talkId: string,
): Promise<Take[]> {
  if (!z.guid().safeParse(talkId).success) return [];
  return db
    .select()
    .from(takes)
    .where(and(eq(takes.userId, userId), eq(takes.talkId, talkId)))
    .orderBy(asc(takes.createdAt), asc(takes.id));
}

export async function getTake(
  db: Db,
  userId: string,
  takeId: string,
): Promise<Take | null> {
  // Postgres errors on a malformed uuid; ids from URLs should just miss.
  if (!z.guid().safeParse(takeId).success) return null;
  const [take] = await db.select().from(takes).where(ownTake(userId, takeId));
  return take ?? null;
}

/** Deletes the audio, then the row, so a failure leaves something to retry. */
export async function deleteTake(
  db: Db,
  userId: string,
  takeId: string,
): Promise<void> {
  const take = await getTake(db, userId, takeId);
  if (!take) return;
  await deleteBlobs([take.blobPathname]);
  await db.delete(takes).where(ownTake(userId, take.id));
}
