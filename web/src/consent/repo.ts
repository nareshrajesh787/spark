// Who has agreed to what, and when. Server only.
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { consents } from "@/db/schema";
import { CONSENT_VERSION } from "./version";

/** Whether the account has agreed to the current version. */
export async function hasConsented(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ version: consents.version })
    .from(consents)
    .where(
      and(eq(consents.userId, userId), eq(consents.version, CONSENT_VERSION)),
    );
  return !!row;
}

/** Records agreement to the current version. The first time stands. */
export async function recordConsent(db: Db, userId: string, now: Date) {
  await db
    .insert(consents)
    .values({ userId, version: CONSENT_VERSION, acceptedAt: now })
    .onConflictDoNothing();
}
