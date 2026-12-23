import { and, asc, count, eq, gt, ne, type SQL } from "drizzle-orm";
import { z } from "zod";
import { removeTranscriptsOfDeleted } from "@/analysis/jobs";
import { logSafely } from "@/auth/log";
import type { Db } from "@/db/client";
import { TAKE_KINDS, takes, type Take } from "@/db/schema";
import { findPrompt } from "@/practice/library";
import { getTalk } from "@/talks/repo";
import {
  DURATION_TOLERANCE_MS,
  isTakeMimeType,
  MAX_TAKE_BYTES,
  MAX_TAKE_MS,
  OPENING_DAILY_ATTEMPTS,
  OPENINGS_USED_UP,
  TAKE_MIME_TYPES,
} from "./limits";
import { isTakeId, isUnderUserPrefix, takePathname } from "./paths";
import { releaseUploads, storeUpload } from "./quota";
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
    promptId: z
      .string()
      .refine((id) => findPrompt(id) !== null)
      .optional(),
  })
  // A talk take or opening attempt belongs to a talk; an onboarding take to none.
  .refine(
    ({ kind, talkId }) =>
      (kind !== "talk" && kind !== "opening") || talkId !== null,
  )
  .refine(({ kind, talkId }) => kind !== "onboarding" || talkId === null)
  // A practice take with no talk is a session, and only a session has a prompt.
  .refine(
    ({ kind, talkId, promptId }) =>
      (promptId !== undefined) === (kind === "practice" && talkId === null),
  );

export type TakeInput = {
  takeId: string;
  talkId: string | null;
  kind: Take["kind"];
  blobPathname: string;
  mimeType: string;
  durationMs: number;
  /** Given for a practice session, and for nothing else. */
  promptId?: string;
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

/**
 * Checks the uploaded file itself, rather than what the client says of it, and
 * returns its size.
 */
async function checkStoredAudio(pathname: string, mimeType: string) {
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
  return blob.size;
}

/** Best effort: the sender still needs to hear why the take was refused. */
async function discardUpload(db: Db, userId: string, pathname: string) {
  try {
    // Never a saved take's audio, including one saved while we were checking.
    if (await findByPathname(db, userId, pathname)) return;
    await deleteBlobs([pathname]);
    await releaseUploads(db, [pathname]);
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
  const { takeId, talkId, kind, blobPathname, mimeType, durationMs, promptId } =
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
        `That recording is too long. The limit is ${limit / 60_000} ${limit === 60_000 ? "minute" : "minutes"}.`,
      );
    }
    if (talkId !== null && !(await getTalk(db, userId, talkId))) {
      throw new TalkNotFoundError();
    }
    if (kind === "opening" && (await openingsLeft(db, userId)) === 0) {
      throw new UnusableUploadError(OPENINGS_USED_UP);
    }
    const bytes = await checkStoredAudio(blobPathname, mimeType);
    return await insertTake(
      db,
      {
        id: takeId,
        userId,
        talkId,
        kind,
        blobPathname,
        mimeType,
        durationMs,
        promptId,
      },
      bytes,
    );
  } catch (error) {
    if (error instanceof UnusableUploadError) {
      await discardUpload(db, userId, blobPathname);
    }
    throw error;
  }
}

/** How many more attempts at an opening the user can save today. */
export async function openingsLeft(
  db: Db,
  userId: string,
  now = new Date(),
): Promise<number> {
  const [row] = await db
    .select({ used: count() })
    .from(takes)
    .where(
      and(
        eq(takes.userId, userId),
        eq(takes.kind, "opening"),
        gt(takes.createdAt, new Date(now.getTime() - 24 * 60 * 60 * 1000)),
      ),
    );
  return Math.max(0, OPENING_DAILY_ATTEMPTS - row!.used);
}

/** Saves the row and counts its file as stored, or neither. */
async function insertTake(
  db: Db,
  values: typeof takes.$inferInsert & { id: string },
  bytes: number,
): Promise<Take> {
  const { userId, blobPathname } = values;
  const created = await db.transaction(async (tx) => {
    // Inserted before `storeUpload` takes the upload lock: the insert may wait
    // for a talk or account being deleted, which mustn't stall other uploads.
    const [row] = await tx
      .insert(takes)
      .values(values)
      // A concurrent retry may have saved it first.
      .onConflictDoNothing()
      .returning();
    if (!row) return row;
    // Throwing undoes the insert.
    const outcome = await storeUpload(tx, userId, blobPathname, bytes);
    if (outcome === "expired") {
      throw new UnusableUploadError("That upload expired. Please try again.");
    }
    if (outcome === "too-large") throw new UnusableUploadError();
    return row;
  });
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

const talkTakes = (db: Db, userId: string, talkId: string, kind: SQL) =>
  db
    .select()
    .from(takes)
    .where(and(eq(takes.userId, userId), eq(takes.talkId, talkId), kind))
    .orderBy(asc(takes.createdAt), asc(takes.id));

/**
 * A talk's takes, oldest first, without the attempts at its opening. Don't send
 * `blobPathname` to the browser.
 */
export async function listTakes(
  db: Db,
  userId: string,
  talkId: string,
): Promise<Take[]> {
  if (!z.guid().safeParse(talkId).success) return [];
  return talkTakes(db, userId, talkId, ne(takes.kind, "opening"));
}

/** The attempts at a talk's opening, likewise. */
export async function listOpenings(
  db: Db,
  userId: string,
  talkId: string,
): Promise<Take[]> {
  if (!z.guid().safeParse(talkId).success) return [];
  return talkTakes(db, userId, talkId, eq(takes.kind, "opening"));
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
  await releaseUploads(db, [take.blobPathname]);
  await db.delete(takes).where(ownTake(userId, take.id));
  await removeTranscriptsOfDeleted(db, { takeIds: [take.id] });
}
