"use server";

import { logSafely } from "@/auth/log";
import { requireUser } from "@/auth/session";
import { getDb } from "@/db/client";
import { createTake, InvalidTakeError, type TakeInput } from "./repo";

export type SaveTakeResult =
  | { ok: true; takeId: string }
  /** `error` is ready to show. */
  | { ok: false; error: string };

/**
 * Saves an uploaded recording as the signed-in user's take. Safe to call again
 * with the same input.
 */
export async function saveTake(input: TakeInput): Promise<SaveTakeResult> {
  const user = await requireUser();
  try {
    const take = await createTake(getDb(), user.id, input);
    return { ok: true, takeId: take.id };
  } catch (error) {
    // Returned, not thrown: production hides a thrown error's message.
    if (error instanceof InvalidTakeError) {
      return { ok: false, error: error.message };
    }
    logSafely("error", "Saving the take failed", error);
    // A database error would carry the query into Next.js's logs.
    throw new Error("Saving the take failed");
  }
}
