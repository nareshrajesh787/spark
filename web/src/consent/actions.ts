"use server";

import { headers } from "next/headers";
import { logSafely } from "@/auth/log";
import { currentUser, SIGNED_OUT } from "@/auth/session";
import { getDb } from "@/db/client";
import { recordConsent } from "./repo";
import { CONSENT_VERSION } from "./version";

/** `version` is the one the user was shown. */
export async function giveConsent(
  version: string,
): Promise<{ error?: string }> {
  // Not `requireUser()`: the talk page may be holding unsaved work.
  const user = await currentUser(await headers(), { keepCookies: true });
  if (!user) return { error: SIGNED_OUT };
  if (version !== CONSENT_VERSION) {
    return { error: "The terms have changed. Reload the page to read them." };
  }
  try {
    await recordConsent(getDb(), user.id, new Date());
  } catch (error) {
    logSafely("error", "Recording consent failed", error);
    return { error: "We couldn’t save that. Try again." };
  }
  return {};
}
