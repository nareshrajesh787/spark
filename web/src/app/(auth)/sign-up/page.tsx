import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { UNDERAGE_MESSAGE } from "@/auth/age";
import { googleCredentials } from "@/auth/auth";
import { AltLink, AuthShell, Notice } from "../AuthShell";
import { GoogleButton } from "../GoogleButton";
import { SignUpForm } from "./SignUpForm";

export const metadata: Metadata = { title: "Sign up · Spark" };

export default async function SignUpPage({
  searchParams,
}: PageProps<"/sign-up">) {
  // Read the environment per request, not once at build time.
  await connection();
  const { error } = await searchParams;

  return (
    <AuthShell
      title="Practice out loud, minus the audience."
      wideTitle="Create your account"
    >
      {error === "underage" && <Notice tone="alert">{UNDERAGE_MESSAGE}</Notice>}
      <SignUpForm />
      {googleCredentials(process.env) && <GoogleButton />}
      <AltLink>
        Read how Spark handles your data: <Link href="/privacy">Privacy</Link>{" "}
        and <Link href="/terms">Terms</Link>
      </AltLink>
      <AltLink>
        Already have an account? <Link href="/sign-in">Sign in</Link>
      </AltLink>
    </AuthShell>
  );
}
