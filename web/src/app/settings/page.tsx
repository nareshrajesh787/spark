import Link from "next/link";
import { DeleteAccountForm } from "@/account/DeleteAccountForm";
import { SignOutButton } from "@/account/SignOutButton";
import { requireUser } from "@/auth/session";
import { Card } from "@/components/ui/Card";

export default async function SettingsPage() {
  const user = await requireUser();
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-5 p-gutter">
      <Link href="/talks" className="self-start py-2 text-sm font-semibold">
        Back to your talks
      </Link>
      <h1 className="text-3xl">Settings</h1>

      <Card>
        <h2 className="mb-3 text-xl">Your account</h2>
        <dl className="flex flex-col gap-3 break-words">
          <div>
            <dt className="text-xs text-muted">Name</dt>
            <dd>{user.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Email</dt>
            <dd>{user.email}</dd>
          </div>
        </dl>
        <div className="mt-4">
          <SignOutButton />
        </div>
      </Card>

      <Card tone="block">
        <h2 className="mb-3 text-xl">Your privacy</h2>
        <p>
          Your recordings are private to you and never used to train AI. You can
          delete them anytime.
        </p>
      </Card>

      <Card>
        <h2 className="mb-3 text-xl">Delete your account</h2>
        <p className="mb-4">
          This removes your account, your talks and all your recordings. It
          can’t be undone.
        </p>
        <DeleteAccountForm />
      </Card>
    </main>
  );
}
