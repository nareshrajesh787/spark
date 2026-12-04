import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { user } from "@/db/schema";
import { isOldEnough, parseBirthDate } from "./age";

export type BirthDateResult = "saved" | "underage" | "invalid" | "already-set";

/**
 * The date-of-birth step for accounts created without one. Saves an old-enough
 * date, or deletes an under-age account (sessions and all data cascade). Only
 * ever acts on an account that has no birth date yet.
 *
 * This writes to the table directly because the auth API refuses all changes to
 * `birthDate`. `userId` must come from the session.
 */
export async function submitBirthDate(
  db: Db,
  userId: string,
  input: unknown,
  today: Date,
): Promise<BirthDateResult> {
  const birthDate = parseBirthDate(input, today);
  if (!birthDate) return "invalid";
  const unset = and(eq(user.id, userId), isNull(user.birthDate));
  const allowed = isOldEnough(birthDate, today);
  const changed = allowed
    ? await db
        .update(user)
        .set({ birthDate: birthDate.toISOString().slice(0, 10) })
        .where(unset)
        .returning({ id: user.id })
    : await db.delete(user).where(unset).returning({ id: user.id });
  if (changed.length === 0) return "already-set";
  return allowed ? "saved" : "underage";
}
