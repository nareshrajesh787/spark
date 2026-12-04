// Server only.
import { and, asc, eq, isNull, lt, or } from "drizzle-orm";
import { removeTranscriptsOfDeleted } from "@/analysis/jobs";
import { logSafely } from "@/auth/log";
import type { Db } from "@/db/client";
import { deletedUsers, user, verification } from "@/db/schema";
import { UPLOAD_TOKEN_LIFETIME_MS } from "@/takes/limits";
import { releaseUserUploads } from "@/takes/quota";
import { deleteUserBlobs, userPrefix } from "@/takes/storage";

/**
 * Deletes everything held about a user. `userId` must come from the session.
 *
 * 1. Everything in their blob folder. If that fails, this throws with the user
 *    row still there, so they stay signed in and can try again.
 * 2. In one transaction: the user row, which takes their talks, takes, sessions
 *    and sign-in methods with it (all cascade), and their verification records.
 *    Their stored uploads are released; any whose token may still work stay
 *    counted until they expire. A tombstone with the id is left behind.
 * 3. Any transcripts still at the speech provider are deleted, if it answers
 *    soon; the daily clean-up of analyses gets the rest. Then the folder again,
 *    for uploads that arrived meanwhile.
 * 4. Later, `sweepDeletedAccounts` goes through the folder once more and drops
 *    the tombstone. That covers a failure in step 3 (logged, not thrown: the
 *    account is gone, so its owner has nothing left to retry), a commit in step
 *    2 whose answer was lost, and uploads that finish late.
 *
 * Residual window: an upload token already issued can start an upload for up to
 * 10 minutes (see `/api/takes/upload`). One still running when the tombstone's
 * sweep happens, at least 70 minutes after deletion, would leave a file: it is
 * private, has no row and is never served, but nothing removes it.
 */
export async function deleteAccount(db: Db, userId: string): Promise<void> {
  await deleteUserBlobs(userId);
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ email: user.email })
      .from(user)
      .where(eq(user.id, userId));
    if (!row) return;
    // No foreign key ties these to the user.
    await tx
      .delete(verification)
      .where(
        or(
          eq(verification.value, userId),
          eq(verification.identifier, row.email),
        ),
      );
    await tx.delete(user).where(eq(user.id, userId));
    // After the user row: deleting it waits for a take being saved right now.
    await releaseUserUploads(tx, userId);
    await tx.insert(deletedUsers).values({ userId });
  });
  await removeTranscriptsOfDeleted(db, { userId });
  try {
    await deleteUserBlobs(userId);
  } catch (error) {
    logSafely(
      "error",
      `Final sweep after account deletion failed; check ${userPrefix(userId)}`,
      error,
    );
  }
}

/** The upload token's lifetime, and an hour for a slow upload to finish. */
export const TOMBSTONE_AGE_MS = UPLOAD_TOKEN_LIFETIME_MS + 60 * 60_000;

/**
 * Sweeps the folders of accounts deleted long enough ago, removing a tombstone
 * only once its folder is empty. Failures are logged and left for next time.
 */
export async function sweepDeletedAccounts(
  db: Db,
  now: Date,
): Promise<{ swept: number; failed: number }> {
  const cutoff = new Date(now.getTime() - TOMBSTONE_AGE_MS);
  const due = await db
    .select({ userId: deletedUsers.userId })
    .from(deletedUsers)
    .where(lt(deletedUsers.deletedAt, cutoff))
    .orderBy(asc(deletedUsers.deletedAt));
  let swept = 0;
  for (const { userId } of due) {
    try {
      await deleteUserBlobs(userId);
      await db.delete(deletedUsers).where(eq(deletedUsers.userId, userId));
      swept++;
    } catch (error) {
      logSafely("error", `Sweeping users/${userId}/ failed`, error);
    }
  }
  return { swept, failed: due.length - swept };
}

/** How long a first Google sign-in has to give a date of birth. */
const SIGN_UP_GRACE_MS = 24 * 60 * 60_000;

/**
 * Deletes accounts abandoned at the date-of-birth step, and returns how many.
 *
 * There is no audio to remove: uploading and saving takes both require a birth
 * date, and one can't be cleared once set. A single statement, so an account
 * that is given its birth date meanwhile is left alone.
 */
export async function purgeAbandonedSignUps(
  db: Db,
  now: Date,
): Promise<number> {
  const cutoff = new Date(now.getTime() - SIGN_UP_GRACE_MS);
  const purged = await db
    .delete(user)
    .where(and(isNull(user.birthDate), lt(user.createdAt, cutoff)))
    .returning({ id: user.id });
  return purged.length;
}
