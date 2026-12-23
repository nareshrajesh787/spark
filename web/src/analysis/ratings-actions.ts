"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { logSafely } from "@/auth/log";
import { currentUser, SIGNED_OUT } from "@/auth/session";
import { getDb } from "@/db/client";
import { FIX_RATINGS, fixRatings, type FixRating } from "@/db/schema";
import { findAnalysis } from "./repo";

const input = z.object({
  takeId: z.string(),
  index: z.int().nonnegative(),
  rating: z.enum(FIX_RATINGS),
});

const FAILED = "We couldn’t save that. Try again.";

/** Records what the signed-in user says of a fix on their own take. */
export async function rateFix(
  takeId: string,
  index: number,
  rating: FixRating,
): Promise<{ error?: string }> {
  // Not `requireUser()`: the talk page may be holding an unsaved recording.
  const user = await currentUser(await headers(), { keepCookies: true });
  if (!user) return { error: SIGNED_OUT };
  // Arguments are whatever the request holds.
  const parsed = input.safeParse({ takeId, index, rating });
  if (!parsed.success) return { error: FAILED };
  try {
    const db = getDb();
    const analysis = await findAnalysis(db, user.id, parsed.data.takeId);
    if (!analysis?.coaching?.fixes[parsed.data.index]) return { error: FAILED };
    const values = { rating, rubricVersion: analysis.rubricVersion };
    await db
      .insert(fixRatings)
      .values({
        takeId: analysis.takeId,
        userId: user.id,
        fixIndex: parsed.data.index,
        ...values,
      })
      .onConflictDoUpdate({
        target: [fixRatings.takeId, fixRatings.fixIndex],
        set: { ...values, updatedAt: new Date() },
      });
  } catch (error) {
    logSafely("error", "Saving a rating failed", error);
    return { error: FAILED };
  }
  return {};
}
