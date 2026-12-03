// Server only.
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { logSafely } from "@/auth/log";
import type { Db } from "@/db/client";
import { user, verification } from "@/db/schema";
import { deleteUserBlobs, userPrefix } from "@/takes/storage";

/**
 * Deletes everything held about a user. `userId` must come from the session.
 *
 * 1. Everything in their blob folder. If that fails, this throws with the user
 *    row still there, so they stay signed in and can try again.
 * 2. The user row, which takes their talks, takes, sessions and sign-in
 *    methods with it (all cascade), and their verification records.
 * 3. The folder again, for uploads that arrived meanwhile.
 *
 * Residual window: an upload token already issued stays valid for up to 10
 * minutes (see `/api/takes/upload`), and an upload started with one can finish
 * after step 3. Such a file is private, has no row and is never served, but it
 * stays in the store until this is run again for the same id. The same goes for
 * a failure in step 3, which is logged with the folder rather than thrown: the
 * account is gone by then, so its owner has nothing left to retry.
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
  });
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
