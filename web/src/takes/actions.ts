"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { startAnalysis } from "@/analysis/start";
import { logSafely } from "@/auth/log";
import { currentUser, SIGNED_OUT } from "@/auth/session";
import { hasConsented } from "@/consent/repo";
import { CONSENT_NEEDED } from "@/consent/version";
import { getDb } from "@/db/client";
import { isUploadSize } from "./limits";
import { checkUpload } from "./quota";
import {
  createTake,
  deleteTake,
  discardUnsavedUpload,
  InvalidTakeError,
  type TakeInput,
} from "./repo";

export type SaveTakeResult =
  | { ok: true; takeId: string }
  /** `error` is ready to show. */
  | { ok: false; error: string; signedOut?: true };

/** Never fails the save: the take is kept, and its analysis can be asked for. */
async function analyseSaved(userId: string, takeId: string) {
  try {
    await startAnalysis(getDb(), userId, takeId);
  } catch (error) {
    logSafely("error", "Starting the analysis failed", error);
  }
}

/**
 * Saves an uploaded recording as the signed-in user's take, and starts its
 * analysis when that is switched on. Safe to call again with the same input.
 */
export async function saveTake(input: TakeInput): Promise<SaveTakeResult> {
  // Not `requireUser()`: its redirect would take the unsaved recording with it.
  const user = await currentUser(await headers(), { keepCookies: true });
  if (!user) return { ok: false, signedOut: true, error: SIGNED_OUT };
  try {
    const take = await createTake(getDb(), user.id, input);
    await analyseSaved(user.id, take.id);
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

/**
 * Why the signed-in user can't upload a file of this size right now, ready to
 * show, or null if no limit stands in the way. The browser asks after an upload
 * fails, since `upload()` hides what the server said. Reserves nothing.
 */
export async function uploadAllowance(
  bytes: number,
): Promise<{ message: string | null }> {
  // As in `saveTake`: no redirect behind the recording screen.
  const user = await currentUser(await headers(), { keepCookies: true });
  if (!user || !isUploadSize(bytes)) return { message: null };
  try {
    if (!(await hasConsented(getDb(), user.id))) {
      return { message: CONSENT_NEEDED };
    }
    const refused = await checkUpload(getDb(), user.id, bytes);
    return { message: refused?.message ?? null };
  } catch (error) {
    logSafely("error", "Checking the upload allowance failed", error);
    return { message: null };
  }
}

/**
 * Deletes an upload of the signed-in user's that will never be saved. A saved
 * take's audio is left alone.
 */
export async function discardUpload(
  takeId: string,
  mimeType: string,
): Promise<void> {
  // As in `saveTake`: this runs behind the recording screen, which a redirect
  // would throw away.
  const user = await currentUser(await headers(), { keepCookies: true });
  if (!user) return;
  try {
    await discardUnsavedUpload(getDb(), user.id, takeId, mimeType);
  } catch (error) {
    logSafely("error", "Discarding an upload failed", error);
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
  // As in `saveTake`: the talk page may be holding an unsaved recording.
  const user = await currentUser(await headers(), { keepCookies: true });
  if (!user) return { error: SIGNED_OUT };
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
  revalidatePath("/practice");
  return {};
}
