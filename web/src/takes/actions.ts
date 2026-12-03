"use server";

import { revalidatePath } from "next/cache";
import { logSafely } from "@/auth/log";
import { requireUser } from "@/auth/session";
import { getDb } from "@/db/client";
import {
  createTake,
  deleteTake,
  InvalidTakeError,
  type TakeInput,
} from "./repo";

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

export type RemoveTakeResult = {
  /** Ready to show. */
  error?: string;
};

/**
 * Deletes the signed-in user's take and its audio. Anyone else's take is left
 * alone.
 */
export async function removeTake(takeId: string): Promise<RemoveTakeResult> {
  const user = await requireUser();
  try {
    await deleteTake(
      getDb(),
      user.id,
      typeof takeId === "string" ? takeId : "",
    );
  } catch (error) {
    logSafely("error", "Deleting the take failed", error);
    return { error: "We couldn’t delete that take. Try again." };
  }
  revalidatePath("/talks/[id]", "page");
  return {};
}
