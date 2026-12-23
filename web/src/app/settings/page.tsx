import type { Metadata } from "next";
import Link from "next/link";
import { DeleteAccountForm } from "@/account/DeleteAccountForm";
import { SignOutButton } from "@/account/SignOutButton";
import { analysisEnabled } from "@/analysis/enabled";
import { VerifyEmailNotice } from "@/account/VerifyEmailNotice";
import { requireUser } from "@/auth/session";
import { emailStanding } from "@/auth/verification";
import { Card } from "@/components/ui/Card";
import { Bloom } from "@/components/ui/Bloom";
import { getDb } from "@/db/client";
import { mailConfig } from "@/mail/send";
import { ThemeSetting } from "@/theme/ThemeSetting";
import { SENT_FOR_FEEDBACK } from "../talks/[id]/PrivacyNote";

export const metadata: Metadata = { title: "Settings · Spark" };

export default async function SettingsPage() {
  const user = await requireUser();
  // No database is asked while mail is off.
  const email = mailConfig(process.env)
    ? await emailStanding(getDb(), user.id, process.env)
    : "off";
  return (
    // Wide: the account and its deletion on the left, privacy beside them.
    <main className="mx-auto flex w-full max-w-xl flex-col gap-5 p-gutter lg:grid lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_18.5rem] lg:content-start lg:items-start lg:px-8 lg:py-6 xl:grid-cols-[minmax(0,1fr)_23rem]">
      {/* The sidebar does this on a wide screen. */}
      <Link
        href="/talks"
        className="self-start py-2 text-sm font-semibold lg:hidden"
      >
        Back to your talks
      </Link>
      <h1 className="text-3xl lg:col-span-2">Settings</h1>

      <Card>
        <h2 className="mb-3 text-xl">Your account</h2>
        <dl className="flex flex-col gap-3 break-words xl:grid xl:grid-cols-2 xl:gap-x-6">
          <div>
            <dt className="text-xs text-muted">Name</dt>
            <dd>{user.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Email</dt>
            <dd>{user.email}</dd>
          </div>
        </dl>
        {(email === "asked" || email === "required") && (
          <div className="mt-4">
            <VerifyEmailNotice
              address={user.email}
              required={email === "required"}
            />
          </div>
        )}
        <div className="mt-4">
          <SignOutButton />
        </div>
      </Card>

      <Card
        tone="block"
        // As tall as the cards beside it, with the promise at its foot.
        className="lg:col-start-2 lg:row-span-3 lg:row-start-2 lg:flex lg:flex-col lg:justify-between lg:gap-8 lg:self-stretch lg:rounded-xl lg:p-8"
      >
        <div className="max-lg:hidden">
          <Bloom weight="mark" size={48} />
        </div>
        <div>
          <h2 className="mb-3 text-xl lg:text-2xl">Your privacy</h2>
          <p className="lg:text-xl">
            Your recordings are private to you and never used to train AI. You
            can delete them anytime.
          </p>
          {analysisEnabled(process.env) && (
            <p className="mt-3">{SENT_FOR_FEEDBACK}</p>
          )}
          <p className="mt-3 flex gap-5">
            <Link
              href="/privacy"
              className="inline-flex min-h-control-sm items-center font-semibold underline underline-offset-4"
            >
              Privacy
            </Link>
            <Link
              href="/terms"
              className="inline-flex min-h-control-sm items-center font-semibold underline underline-offset-4"
            >
              Terms
            </Link>
          </p>
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 text-xl">Appearance</h2>
        <ThemeSetting />
      </Card>

      <Card>
        <h2 className="mb-3 text-xl">Delete your account</h2>
        <p className="mb-4">
          This removes your account, your talks and all your recordings. It
          can’t be undone.
        </p>
        <div className="lg:max-w-md">
          <DeleteAccountForm />
        </div>
      </Card>
    </main>
  );
}
