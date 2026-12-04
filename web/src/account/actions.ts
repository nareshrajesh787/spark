"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/auth/auth";
import { logSafely } from "@/auth/log";
import { requireAccountHolder } from "@/auth/session";
import { getDb } from "@/db/client";
import { deleteAccount } from "./delete-account";

export type DeleteAccountState = {
  /** What's wrong with the typed confirmation. */
  confirmationError?: string;
  /** Why the deletion didn't finish. */
  error?: string;
};

/** Whether the user typed the word that confirms deleting their account. */
const isConfirmation = (value: unknown) =>
  typeof value === "string" && value.trim().toLowerCase() === "delete";

/** Deletes the signed-in user's account, once they have typed "delete". */
export async function deleteMyAccount(
  _previous: DeleteAccountState,
  formData: FormData,
): Promise<DeleteAccountState> {
  // Not `requireUser()`: an account refused for its age must still be able to go.
  const user = await requireAccountHolder();
  if (!isConfirmation(formData.get("confirmation"))) {
    return { confirmationError: "Type “delete” to confirm." };
  }
  const requestHeaders = await headers();
  try {
    await deleteAccount(getDb(), user.id);
  } catch (error) {
    logSafely("error", "Deleting the account failed", error);
    return {
      error:
        "We couldn’t finish deleting your account. Some recordings may already be gone. Try again.",
    };
  }
  try {
    // The session went with the account; this clears its cookie.
    await getAuth().api.signOut({ headers: requestHeaders });
  } catch (error) {
    logSafely("error", "Signing out a deleted account failed", error);
  }
  redirect("/sign-in?deleted=account");
}
