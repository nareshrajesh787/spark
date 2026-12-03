"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { logSafely } from "@/auth/log";
import { requireUser } from "@/auth/session";
import { getDb } from "@/db/client";
import { parseTalkForm, type TalkFieldErrors } from "./form";
import { createTalk, deleteTalk } from "./repo";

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
