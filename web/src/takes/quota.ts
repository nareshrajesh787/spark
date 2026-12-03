// How much may be uploaded. Server only.
//
// Every upload has a grant in `upload_grants`. Space used is the size of all
// grants not released; uploads in a day are all grants made in the last 24
// hours. A grant is `pending` from the moment a token is allowed, `stored` once
// its file is a take, and `released` once the file is gone.
import {
  and,
  count,
  eq,
  gt,
  inArray,
  lt,
  ne,
  notExists,
  sql,
  sum,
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

const megabytes = (bytes: number) => bytes / (1024 * 1024);

const MESSAGES = {
  "user-storage": `You’ve used your ${megabytes(USER_STORAGE_BYTES)} MB of recording space. Delete a few takes, then try again. If an upload just failed, its space frees up within about an hour.`,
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

/**
 * Which limit an upload of `bytes` would break, if any. Writes nothing.
 * `replacing` is a pending grant of the user's whose size this one takes the
 * place of: it isn't counted twice, as space or as an upload.
 */
export async function checkUpload(
  db: Db,
  userId: string,
  bytes: number,
  now = new Date(),
  replacing?: string,
): Promise<UploadRefusal | null> {
  const used = async (userOnly: boolean) => {
    const [row] = await db
      .select({ bytes: sum(uploadGrants.bytes) })
      .from(uploadGrants)
      .where(
        and(
          ne(uploadGrants.state, "released"),
          userOnly ? eq(uploadGrants.userId, userId) : undefined,
          replacing ? ne(uploadGrants.pathname, replacing) : undefined,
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
  const counted = replacing === undefined;

  if ((await used(true)) + bytes > USER_STORAGE_BYTES) {
    return refusal("user-storage");
  }
  if (counted && (await uploadsToday(true)) >= USER_DAILY_UPLOADS) {
    return refusal("user-daily");
  }
  if ((await used(false)) + bytes > SITE_STORAGE_BYTES) {
    return refusal("site-storage");
  }
  if (counted && (await uploadsToday(false)) >= SITE_DAILY_UPLOADS) {
    return refusal("site-daily");
  }
  return null;
}

/**
 * Sets space aside for an upload about to be allowed, or says why not. Asking
 * again for a pathname still pending replaces its size, and starts its expiry
 * again, since a new token goes with it.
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
    const [grant] = await tx
      .select({ userId: uploadGrants.userId, state: uploadGrants.state })
      .from(uploadGrants)
      .where(eq(uploadGrants.pathname, pathname));
    if (grant && (grant.userId !== userId || grant.state !== "pending")) {
      return refusal("taken");
    }
    const refused = await checkUpload(
      tx,
      userId,
      bytes,
      now,
      grant ? pathname : undefined,
    );
    if (refused) return refused;
    await tx
      .insert(uploadGrants)
      .values({ pathname, userId, bytes, state: "pending", createdAt: now })
      .onConflictDoUpdate({
        target: uploadGrants.pathname,
        set: { bytes, createdAt: now },
      });
    return { ok: true as const };
  });
}

/**
 * Marks an upload stored, at its file's real size, as part of the transaction
 * that makes it a take. False if it expired: its file may be deleted at any
 * moment. An upload from before there were grants is given one.
 */
export async function storeUpload(
  tx: Db,
  userId: string,
  pathname: string,
  bytes: number,
): Promise<boolean> {
  await lockUploads(tx);
  const [grant] = await tx
    .select({ state: uploadGrants.state })
    .from(uploadGrants)
    .where(eq(uploadGrants.pathname, pathname));
  if (grant?.state === "released") return false;
  await tx
    .insert(uploadGrants)
    .values({ pathname, userId, bytes, state: "stored" })
    .onConflictDoUpdate({
      target: uploadGrants.pathname,
      set: { bytes, state: "stored" },
    });
  return true;
}

const release = (db: Db, which: ReturnType<typeof eq>) =>
  db
    .update(uploadGrants)
    .set({ state: "released" })
    // A pending grant's token may still work, so only reclaiming frees it.
    .where(and(which, eq(uploadGrants.state, "stored")));

/** Frees the space of stored uploads. Call once their files are gone. */
export async function releaseUploads(
  db: Db,
  pathnames: string[],
): Promise<void> {
  if (pathnames.length === 0) return;
  await release(db, inArray(uploadGrants.pathname, pathnames));
}

/** As `releaseUploads`, for everything a user has stored. */
export async function releaseUserUploads(
  db: Db,
  userId: string,
): Promise<void> {
  await release(db, eq(uploadGrants.userId, userId));
}

/**
 * Deletes the files of uploads that expired without becoming takes, and frees
 * their space: those of one user, or of everyone. For everyone, it also drops
 * released grants too old to count towards anything.
 */
export async function reclaimExpiredUploads(
  db: Db,
  now: Date,
  userId?: string,
): Promise<{ reclaimed: number; failed: number }> {
  const ago = (ms: number) => new Date(now.getTime() - ms);
  // Marked first, under the lock: from then on the upload can't become a take,
  // so its file can be deleted.
  const expired = await withUploadLock(db, async (tx) => {
    // Before marking more: a grant is kept until a later run than the one that
    // deletes its file, which may yet fail.
    if (userId === undefined) {
      await tx
        .delete(uploadGrants)
        .where(
          and(
            eq(uploadGrants.state, "released"),
            lt(uploadGrants.createdAt, ago(DAY_MS)),
          ),
        );
    }
    return tx
      .update(uploadGrants)
      .set({ state: "released" })
      .where(
        and(
          eq(uploadGrants.state, "pending"),
          lt(uploadGrants.createdAt, ago(GRANT_EXPIRY_MS)),
          userId === undefined ? undefined : eq(uploadGrants.userId, userId),
          notExists(
            tx
              .select({ id: takes.id })
              .from(takes)
              .where(eq(takes.blobPathname, uploadGrants.pathname)),
          ),
        ),
      )
      .returning({ pathname: uploadGrants.pathname });
  });
  let failed = 0;
  for (const { pathname } of expired) {
    try {
      await deleteBlobs([pathname]);
    } catch (error) {
      failed++;
      logSafely("error", "Reclaiming an expired upload failed", error);
      await db
        .update(uploadGrants)
        .set({ state: "pending" })
        .where(eq(uploadGrants.pathname, pathname));
    }
  }
  return { reclaimed: expired.length - failed, failed };
}
