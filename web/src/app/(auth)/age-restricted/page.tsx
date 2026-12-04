import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { DeleteAccountForm } from "@/account/DeleteAccountForm";
import { SignOutButton } from "@/account/SignOutButton";
import { ageStanding, UNDERAGE_MESSAGE } from "@/auth/age";
import { readSession } from "@/auth/session";
import { AuthShell, Notice } from "../AuthShell";

export const metadata: Metadata = { title: "Account unavailable · Spark" };

/**
 * Where `requireUser()` sends an account under the minimum age. It must not use
 * that itself, and the redirects below match it, so nobody goes round in
 * circles.
 */
export default async function AgeRestrictedPage() {
  const session = await readSession(await headers());
  if (!session) redirect("/sign-in");
  const standing = ageStanding(session.user.birthDate, new Date());
  if (standing === "unchecked") redirect("/birth-date");
  if (standing === "allowed") redirect("/dashboard");

  return (
    <AuthShell title="Your account is unavailable">
      <Notice tone="alert">{UNDERAGE_MESSAGE}</Notice>
      <p>
        The date of birth on this account is under that, so Spark can’t open it.
        You can delete the account, with its talks and recordings. This can’t be
        undone.
      </p>
      <DeleteAccountForm />
      <SignOutButton />
    </AuthShell>
  );
}
