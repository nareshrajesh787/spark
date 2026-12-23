import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell, Notice } from "../(auth)/AuthShell";

export const metadata: Metadata = { title: "Your email · Spark" };

/** Where a verification link lands, signed in or not. */
export default async function EmailConfirmedPage({
  searchParams,
}: PageProps<"/email-confirmed">) {
  const { error } = await searchParams;
  return (
    <AuthShell title={error ? "Email not confirmed" : "Email confirmed"}>
      {error ? (
        <Notice tone="alert">
          That link has expired or isn’t right. Send a new one from Settings.
        </Notice>
      ) : (
        <Notice>Thank you. Your email address is confirmed.</Notice>
      )}
      <Link
        href={error ? "/settings" : "/dashboard"}
        className="inline-flex min-h-control-sm items-center justify-center font-semibold underline underline-offset-4"
      >
        {error ? "Go to Settings" : "Go to Spark"}
      </Link>
    </AuthShell>
  );
}
