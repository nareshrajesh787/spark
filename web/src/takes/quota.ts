// How much may be uploaded. Server only.
//
// Every upload has a grant in `upload_grants`. Space used is the size of all
// grants not released; uploads in a day are all grants made in the last 24
// hours. A grant is `pending` from the moment a token is allowed, `stored` once
// its file is a take, and `released` once the file is gone and its token can no
// longer be used. A name is only ever allowed once.
import {
  and,
  asc,
  count,
  eq,
  gt,
  inArray,
  lt,
  ne,
  notExists,
  sql,
  sum,
  type SQL,
} from "drizzle-orm";
import { logSafely } from "@/auth/log";
import type { Db } from "@/db/client";
import { takes, uploadGrants } from "@/db/schema";
import {
  GRANT_EXPIRY_MS,
  SITE_DAILY_UPLOADS,
  SITE_STORAGE_BYTES,
  USER_DAILY_UPLOADS,
  USER_STORAGE_BYTES,
} from "./limits";
import { deleteBlobs } from "./storage";

const DAY_MS = 24 * 60 * 60_000;

/** Most expired uploads reclaimed while a token request waits. */
const REQUEST_RECLAIM_BATCH = 5;

const megabytes = (bytes: number) => bytes / (1024 * 1024);

const MESSAGES = {
  "user-storage": `You’ve used your ${megabytes(USER_STORAGE_BYTES)} MB of recording space. Delete a few takes, then try again. Space from recently uploaded or failed recordings frees up after about an hour.`,
  "user-daily": `You’ve reached today’s limit of ${USER_DAILY_UPLOADS} uploads. Try again tomorrow.`,
  "site-storage":
    "Spark’s shared recording space is full right now. Please try again later.",
  "site-daily":
    "Spark has reached today’s upload limit for everyone. Please try again tomorrow.",
  taken: "That upload can’t be used again. Please try again.",
} as const;

export type UploadRefusal = {
  ok: false;
  reason: keyof typeof MESSAGES;
  message: string;
};

const refusal = (reason: UploadRefusal["reason"]): UploadRefusal => ({
  ok: false,
  reason,
  message: MESSAGES[reason],
});

/**
 * Runs `work` in a transaction, one at a time across the whole app, so nothing
 * is allowed on the strength of a total that is changing. The lock lasts until
 * the transaction ends.
 */
function withUploadLock<T>(db: Db, work: (tx: Db) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await lockUploads(tx);
    return work(tx);
  });
}

/** For a transaction already under way. */
async function lockUploads(tx: Db): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext('upload_grants'))`,
  );
}

/** Which limit an upload of `bytes` would break, if any. Writes nothing. */
export async function checkUpload(
  db: Db,
  userId: string,
  bytes: number,
  now = new Date(),
): Promise<UploadRefusal | null> {
  const used = async (userOnly: boolean) => {
    const [row] = await db
      .select({ bytes: sum(uploadGrants.bytes) })
      .from(uploadGrants)
      .where(
        and(
          ne(uploadGrants.state, "released"),
          userOnly ? eq(uploadGrants.userId, userId) : undefined,
        ),
      );
    return Number(row?.bytes ?? 0);
  };
  const uploadsToday = async (userOnly: boolean) => {
    const [row] = await db
      .select({ uploads: count() })
      .from(uploadGrants)
      .where(
        and(
          gt(uploadGrants.createdAt, new Date(now.getTime() - DAY_MS)),
          userOnly ? eq(uploadGrants.userId, userId) : undefined,
        ),
      );
    return row!.uploads;
  };

  if ((await used(true)) + bytes > USER_STORAGE_BYTES) {
    return refusal("user-storage");
  }
  if ((await uploadsToday(true)) >= USER_DAILY_UPLOADS) {
    return refusal("user-daily");
  }
  if ((await used(false)) + bytes > SITE_STORAGE_BYTES) {
    return refusal("site-storage");
  }
  if ((await uploadsToday(false)) >= SITE_DAILY_UPLOADS) {
    return refusal("site-daily");
  }
  return null;
}

/**
 * Sets space aside for an upload about to be allowed, or says why not. A name
 * is allowed once: a second token for it would let one of the two upload more,
 * or later, than the grant accounts for.
 */
export async function reserveUpload(
  db: Db,
  userId: string,
  pathname: string,
  bytes: number,
  now = new Date(),
): Promise<{ ok: true } | UploadRefusal> {
  await reclaimExpiredUploads(db, now, userId);
  return withUploadLock(db, async (tx) => {
    const [taken] = await tx
      .select({ pathname: uploadGrants.pathname })
      .from(uploadGrants)
      .where(eq(uploadGrants.pathname, pathname));
    if (taken) return refusal("taken");
    const refused = await checkUpload(tx, userId, bytes, now);
    if (refused) return refused;
    await tx
      .insert(uploadGrants)
      .values({ pathname, userId, bytes, state: "pending", createdAt: now });
    return { ok: true as const };
  });
}

/** Undoes a reservation just made, for which no token was issued after all. */
export async function cancelReservation(
  db: Db,
  userId: string,
  pathname: string,
): Promise<void> {
  await db
    .delete(uploadGrants)
    .where(
      and(
        eq(uploadGrants.pathname, pathname),
        eq(uploadGrants.userId, userId),
        eq(uploadGrants.state, "pending"),
      ),
    );
}

/**
 * Marks an upload stored, as part of the transaction that makes it a take.
 * `expired`: it has no grant that still holds, so its file may be deleted at any
 * moment, or was never counted. `too-large`: the file, of `size` bytes, is
 * bigger than the space set aside for it.
 *
 * That space stays counted in full, however small the file: its token may allow
 * all of it, and the file may have been replaced since it was measured.
 */
export async function storeUpload(
  tx: Db,
  userId: string,
  pathname: string,
  size: number,
): Promise<"stored" | "expired" | "too-large"> {
  await lockUploads(tx);
  const own = and(
    eq(uploadGrants.pathname, pathname),
    eq(uploadGrants.userId, userId),
  );
  const [grant] = await tx
    .select({ state: uploadGrants.state, bytes: uploadGrants.bytes })
    .from(uploadGrants)
    .where(own);
  if (!grant || grant.state === "released") return "expired";
  if (size > grant.bytes) return "too-large";
  await tx.update(uploadGrants).set({ state: "stored" }).where(own);
  return "stored";
}

/**
 * Gives up stored uploads whose files are gone. One made lately may still have a
 * token that can upload to its name again, so it goes back to `pending`: still
 * counted, until reclaiming has deleted the name once more.
 */
async function release(db: Db, which: SQL, now: Date): Promise<void> {
  const spent = lt(
    uploadGrants.createdAt,
    new Date(now.getTime() - GRANT_EXPIRY_MS),
  );
  await db
    .update(uploadGrants)
    .set({
      state: sql`case when ${spent} then 'released' else 'pending' end`,
    })
    .where(and(which, eq(uploadGrants.state, "stored")));
}

/** Call once the files of these uploads are gone. */
export async function releaseUploads(
  db: Db,
  pathnames: string[],
  now = new Date(),
): Promise<void> {
  if (pathnames.length === 0) return;
  await release(db, inArray(uploadGrants.pathname, pathnames), now);
}

/** As `releaseUploads`, for everything a user has stored. */
export async function releaseUserUploads(
  db: Db,
  userId: string,
  now = new Date(),
): Promise<void> {
  await release(db, eq(uploadGrants.userId, userId), now);
}

/** Whether no take refers to the grant's file. */
const unsaved = (db: Db) =>
  notExists(
    db
      .select({ id: takes.id })
      .from(takes)
      .where(eq(takes.blobPathname, uploadGrants.pathname)),
  );

const reclaimFailed = (error: unknown) =>
  logSafely("error", "Reclaiming an expired upload failed", error);

/**
 * Drops released grants too old to count towards anything. Each file is deleted
 * once more first, for an upload that finished after its grant was released.
 * Returns how many couldn't be, whose grants are kept for next time.
 */
async function dropOldGrants(db: Db, now: Date): Promise<number> {
  const old = await db
    .select({ pathname: uploadGrants.pathname })
    .from(uploadGrants)
    .where(
      and(
        eq(uploadGrants.state, "released"),
        lt(uploadGrants.createdAt, new Date(now.getTime() - DAY_MS)),
        unsaved(db),
      ),
    );
  let failed = 0;
  for (const { pathname } of old) {
    try {
      await deleteBlobs([pathname]);
      await db
        .delete(uploadGrants)
        .where(
          and(
            eq(uploadGrants.pathname, pathname),
            eq(uploadGrants.state, "released"),
          ),
        );
    } catch (error) {
      failed++;
      reclaimFailed(error);
    }
  }
  return failed;
}

/**
 * Deletes the files of uploads that expired without becoming takes, and frees
 * their space.
 *
 * Without `userId`, for the daily run: everyone's, and old released grants are
 * dropped too. With it, for a user waiting for a token: a few of their own, and
 * none after a delete fails, so a store that is down doesn't hold them up.
 */
export async function reclaimExpiredUploads(
  db: Db,
  now: Date,
  userId?: string,
): Promise<{ reclaimed: number; failed: number }> {
  const waiting = userId !== undefined;
  // Before marking more: those get their second delete on a later run.
  let failed = waiting ? 0 : await dropOldGrants(db, now);
  // Marked first, under the lock: from then on the upload can't become a take,
  // so its file can be deleted.
  const expired = await withUploadLock(db, async (tx) => {
    const due = tx
      .select({ pathname: uploadGrants.pathname })
      .from(uploadGrants)
      .where(
        and(
          eq(uploadGrants.state, "pending"),
          lt(uploadGrants.createdAt, new Date(now.getTime() - GRANT_EXPIRY_MS)),
          waiting ? eq(uploadGrants.userId, userId) : undefined,
          unsaved(tx),
        ),
      )
      .orderBy(asc(uploadGrants.createdAt))
      .$dynamic();
    const found = await (waiting ? due.limit(REQUEST_RECLAIM_BATCH) : due);
    const pathnames = found.map((grant) => grant.pathname);
    if (pathnames.length > 0) {
      await tx
        .update(uploadGrants)
        .set({ state: "released" })
        .where(inArray(uploadGrants.pathname, pathnames));
    }
    return pathnames;
  });
  const restore = (pathnames: string[]) =>
    db
      .update(uploadGrants)
      .set({ state: "pending" })
      .where(inArray(uploadGrants.pathname, pathnames));
  let reclaimed = 0;
  for (const [index, pathname] of expired.entries()) {
    try {
      await deleteBlobs([pathname]);
      reclaimed++;
    } catch (error) {
      failed++;
      reclaimFailed(error);
      await restore(waiting ? expired.slice(index) : [pathname]);
      if (waiting) break;
    }
  }
  return { reclaimed, failed };
}
