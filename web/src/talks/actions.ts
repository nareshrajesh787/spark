"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { logSafely } from "@/auth/log";
import { currentUser, requireUser, SIGNED_OUT } from "@/auth/session";
import { getDb } from "@/db/client";
import { parseTalkForm, type TalkFieldErrors } from "./form";
import {
  createTalk,
  deleteTalk,
  updateTalkDetails,
  updateTalkScript,
  updateTalkWrapUp,
} from "./repo";
import { scriptProblem } from "./schema";

export type CreateTalkState = {
  /** What's wrong, by field. */
  errors?: TalkFieldErrors;
  /** Why saving failed. Ready to show. */
  error?: string;
  signedOut?: true;
};

/**
 * Creates a talk for the signed-in user from the setup form, then opens it.
 * Never redirects to sign-in: the form holds what was typed.
 */
export async function createTalkAction(
  formData: FormData,
): Promise<CreateTalkState> {
  const user = await currentUser(await headers(), { keepCookies: true });
  if (!user) return { signedOut: true, error: SIGNED_OUT };
  const parsed = parseTalkForm(formData);
  if (!parsed.ok) return { errors: parsed.errors };
  let talkId: string;
  try {
    ({ id: talkId } = await createTalk(getDb(), user.id, parsed.input));
  } catch (error) {
    logSafely("error", "Creating the talk failed", error);
    return { error: "We couldn’t save your talk. Try again." };
  }
  revalidatePath("/talks");
  // Replaces the entry on top, which is the one the form adds to catch Back.
  redirect(`/talks/${talkId}`, RedirectType.replace);
}

/**
 * Saves the edit form over the signed-in user's talk, all but its script, then
 * opens it. Never redirects to sign-in: the form holds what was typed.
 */
export async function updateTalkAction(
  talkId: string,
  formData: FormData,
): Promise<CreateTalkState> {
  const user = await currentUser(await headers(), { keepCookies: true });
  if (!user) return { signedOut: true, error: SIGNED_OUT };
  const parsed = parseTalkForm(formData);
  if (!parsed.ok) return { errors: parsed.errors };
  try {
    if (!(await updateTalkDetails(getDb(), user.id, talkId, parsed.input))) {
      return {
        error: "We couldn’t find that talk. It may have been deleted.",
      };
    }
  } catch (error) {
    logSafely("error", "Saving the talk failed", error);
    return { error: "We couldn’t save your changes. Try again." };
  }
  revalidatePath("/talks");
  revalidatePath(`/talks/${talkId}`);
  // Replaces the entry on top, which is the one the form adds to catch Back.
  redirect(`/talks/${talkId}`, RedirectType.replace);
}

export type SaveScriptResult =
  | { ok: true }
  /** `error` is ready to show. */
  | { ok: false; error: string; signedOut?: true };

/**
 * Replaces the script of the signed-in user's talk. Never redirects or
 * revalidates: the page holds the typed text, and perhaps a recording, so the
 * caller refreshes it when ready.
 */
export async function saveScript(
  talkId: string,
  script: string,
): Promise<SaveScriptResult> {
  const user = await currentUser(await headers(), { keepCookies: true });
  if (!user) return { ok: false, signedOut: true, error: SIGNED_OUT };
  const failed = "We couldn’t save your script. Try again.";
  // Arguments are whatever the request holds.
  if (typeof script !== "string") return { ok: false, error: failed };
  const problem = scriptProblem(script);
  if (problem) return { ok: false, error: problem };
  try {
    if (await updateTalkScript(getDb(), user.id, talkId, script)) {
      return { ok: true };
    }
  } catch (error) {
    logSafely("error", "Saving the script failed", error);
    return { ok: false, error: failed };
  }
  return {
    ok: false,
    error: "We couldn’t find that talk. It may have been deleted.",
  };
}

/**
 * Saves how the signed-in user's talk went. Like `saveScript`, never redirects
 * or revalidates: the caller refreshes the page.
 */
export async function saveWrapUp(
  talkId: string,
  input: { rating: string; note: string },
): Promise<SaveScriptResult> {
  const user = await currentUser(await headers(), { keepCookies: true });
  if (!user) return { ok: false, signedOut: true, error: SIGNED_OUT };
  const failed = "We couldn’t save that. Try again.";
  try {
    if (await updateTalkWrapUp(getDb(), user.id, talkId, input)) {
      return { ok: true };
    }
  } catch (error) {
    logSafely("error", "Saving the wrap-up failed", error);
  }
  return { ok: false, error: failed };
}

export type RemoveTalkState = {
  /** Ready to show. */
  error?: string;
};

/**
 * Deletes the signed-in user's talk named by the form's `talkId`, with its
 * recordings, then goes to the talks list. Anyone else's talk is left alone.
 */
export async function removeTalk(
  _previous: RemoveTalkState,
  formData: FormData,
): Promise<RemoveTalkState> {
  const user = await requireUser();
  const talkId = formData.get("talkId");
  try {
    await deleteTalk(
      getDb(),
      user.id,
      typeof talkId === "string" ? talkId : "",
    );
  } catch (error) {
    logSafely("error", "Deleting the talk failed", error);
    return { error: "We couldn’t delete that talk. Try again." };
  }
  revalidatePath("/talks");
  redirect("/talks");
}
