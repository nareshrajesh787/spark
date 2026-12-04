import type { Metadata } from "next";
import { requireUser } from "@/auth/session";
import { BackLink } from "@/components/ui/BackLink";
import { TalkForm } from "./TalkForm";

export const metadata: Metadata = { title: "New talk · Spark" };

export default async function NewTalkPage() {
  await requireUser();
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-2 px-gutter pt-3 pb-10 lg:max-w-6xl lg:px-8 lg:pt-6">
      <BackLink href="/talks" label="Talks" />
      <h1 className="text-3xl">New talk</h1>
      <p className="mb-4 text-muted">
        Only the title is needed. Add whatever else you know.
      </p>
      <TalkForm />
    </main>
  );
}
