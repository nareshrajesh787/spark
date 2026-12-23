import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { mailConfig } from "@/mail/send";
import { AltLink, AuthShell } from "../AuthShell";
import { ForgotPasswordForm } from "./ForgotPasswordForm";

export const metadata: Metadata = { title: "Forgot password · Spark" };

export default async function ForgotPasswordPage() {
  // Read the environment per request, not once at build time.
  await connection();
  if (!mailConfig(process.env)) notFound();

  return (
    <AuthShell title="Forgot your password?">
      <ForgotPasswordForm />
      <AltLink>
        <Link href="/sign-in">Back to sign in</Link>
      </AltLink>
    </AuthShell>
  );
}
