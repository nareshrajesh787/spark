"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/auth/auth";
import { submitBirthDate } from "@/auth/birth-date";
import { getDb } from "@/db/client";

export async function saveBirthDate(formData: FormData): Promise<void> {
  const requestHeaders = await headers();
  const auth = getAuth();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/sign-in");

  const result = await submitBirthDate(
    getDb(),
    session.user.id,
    formData.get("birthDate"),
    new Date(),
  );
  if (result === "invalid") redirect("/birth-date?error=invalid");
  if (result === "underage") {
    // The account is gone; this clears its cookie.
    await auth.api.signOut({ headers: requestHeaders });
    // Not back to this page: without a session it couldn't show the reason.
    redirect("/sign-up?error=underage");
  }
  redirect("/talks");
}
