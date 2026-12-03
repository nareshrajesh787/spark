"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { logSafely } from "@/auth/log";
import { requireUser } from "@/auth/session";
import { getDb } from "@/db/client";
import { deleteTalk } from "./repo";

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
