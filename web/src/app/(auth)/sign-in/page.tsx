import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { googleCredentials } from "@/auth/auth";
import { mailConfig } from "@/mail/send";
import { AltLink, AuthShell, Notice } from "../AuthShell";
import { GoogleButton } from "../GoogleButton";
import { SignInForm } from "./SignInForm";

export const metadata: Metadata = { title: "Sign in · Spark" };

export default async function SignInPage({
  searchParams,
}: PageProps<"/sign-in">) {
  // Read the environment per request, not once at build time.
  await connection();
  // Set by Better Auth when it sends a failed Google sign-in back here.
  const { error, deleted, reset } = await searchParams;

  return (
    <AuthShell title="Sign in">
      {deleted === "account" && (
        <Notice>Your account and recordings have been deleted.</Notice>
      )}
      {reset === "done" && (
        <Notice>Your password is changed. Sign in with the new one.</Notice>
      )}
      {error && (
        <Notice tone="alert">
          Google sign-in didn&apos;t work. Try again, or use your email and
          password.
        </Notice>
      )}
      <SignInForm canReset={!!mailConfig(process.env)} />
      {googleCredentials(process.env) && <GoogleButton />}
      <AltLink>
        New to Spark? <Link href="/sign-up">Sign up</Link>
      </AltLink>
    </AuthShell>
  );
}
