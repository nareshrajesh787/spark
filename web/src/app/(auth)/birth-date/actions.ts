"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/auth/auth";
import { submitBirthDate } from "@/auth/birth-date";
import { logSafely } from "@/auth/log";
import { readSession } from "@/auth/session";
import { getDb } from "@/db/client";

export async function saveBirthDate(formData: FormData): Promise<void> {
  const requestHeaders = await headers();
  const session = await readSession(requestHeaders);
  if (!session) redirect("/sign-in");

  const result = await submitBirthDate(
    getDb(),
    session.user.id,
    formData.get("birthDate"),
    new Date(),
  ).catch((error: unknown) => {
    logSafely("error", "Saving the birth date failed", error);
    // A database error would carry the birth date into Next.js's logs.
    throw new Error("Saving the birth date failed");
  });
  if (result === "invalid") redirect("/birth-date?error=invalid");
  if (result === "underage") {
    // The account is gone; this clears its cookie.
    await getAuth().api.signOut({ headers: requestHeaders });
    // Not back to this page: without a session it couldn't show the reason.
    redirect("/sign-up?error=underage");
  }
  // Only a new account reaches this step, so it is heard first.
  redirect("/welcome");
}
