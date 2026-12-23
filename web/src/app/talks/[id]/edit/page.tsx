import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/auth/session";
import { BackLink } from "@/components/ui/BackLink";
import { getDb } from "@/db/client";
import { PageHeading } from "@/talks/PageHeading";
import { getTalk } from "@/talks/repo";
import { TalkForm } from "../../new/TalkForm";

export const metadata: Metadata = { title: "Edit details · Spark" };

export default async function EditTalkPage({
  params,
}: PageProps<"/talks/[id]/edit">) {
  const user = await requireUser();
  // Null for anyone else's talk, so it can't be told apart from none.
  const talk = await getTalk(getDb(), user.id, (await params).id);
  if (!talk) notFound();

  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-2 px-gutter pt-3 pb-10 lg:pt-6">
      <BackLink href={`/talks/${talk.id}`} label="Your talk" />
      <PageHeading>Edit details</PageHeading>
      <TalkForm
        talk={{
          id: talk.id,
          title: talk.title,
          description: talk.description,
          type: talk.type,
          audience: talk.audience,
          goals: talk.goals,
          timeLimitMinSec: talk.timeLimitMinSec,
          timeLimitMaxSec: talk.timeLimitMaxSec,
          talkDate: talk.talkDate,
          hasQa: talk.hasQa,
        }}
      />
    </main>
  );
}
