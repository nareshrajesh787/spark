import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { mailConfig } from "@/mail/send";
import { AltLink, AuthShell, LINK_SPENT, Notice } from "../AuthShell";
import { ResetPasswordForm } from "./ResetPasswordForm";

export const metadata: Metadata = { title: "New password · Spark" };

export default async function ResetPasswordPage({
  searchParams,
}: PageProps<"/reset-password">) {
  await connection();
  if (!mailConfig(process.env)) notFound();
  const { token, error } = await searchParams;

  return (
    <AuthShell title="Choose a new password">
      {typeof token === "string" && !error ? (
        <ResetPasswordForm token={token} />
      ) : (
        <Notice tone="alert">{LINK_SPENT}</Notice>
      )}
      <AltLink>
        <Link href="/forgot-password">Send a new link</Link>
      </AltLink>
    </AuthShell>
  );
}
