"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { logSafely } from "@/auth/log";
import { currentUser, requireUser, SIGNED_OUT } from "@/auth/session";
import { getDb } from "@/db/client";
import { parseTalkForm, type TalkFieldErrors } from "./form";
import { createTalk, deleteTalk, updateTalkScript } from "./repo";
import { scriptProblem } from "./schema";

export type CreateTalkState = {
  /** What's wrong, by field. */
  errors?: TalkFieldErrors;
  /** Why saving failed. Ready to show. */
  error?: string;
};

/** Creates a talk for the signed-in user from the setup form, then opens it. */
export async function createTalkAction(
  formData: FormData,
): Promise<CreateTalkState> {
  const user = await requireUser();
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
  redirect(`/talks/${talkId}`);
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
