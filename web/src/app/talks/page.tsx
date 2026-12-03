import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/auth/session";
import { Badge } from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Wordmark } from "@/components/ui/Wordmark";
import { getDb } from "@/db/client";
import { TALK_TYPE_LABELS } from "@/talks/labels";
import { listTalks, type Talk } from "@/talks/repo";
import { TalkCountdown } from "@/talks/TalkCountdown";

export const metadata: Metadata = { title: "Your talks · Spark" };

export default async function TalksPage() {
  const user = await requireUser();
  const talks = await listTalks(getDb(), user.id);

  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-5 px-gutter pt-3 pb-10">
      <header className="flex items-center justify-between gap-3">
        <Wordmark />
        <Link
          href="/settings"
          className="inline-flex min-h-control-sm items-center rounded-md px-2 text-sm font-semibold"
        >
          Settings
        </Link>
      </header>
      <h1 className="text-3xl">Your talks</h1>
      {talks.length === 0 ? (
        <Card tone="block" className="flex flex-col gap-3 rounded-xl p-gutter">
          <h2 className="text-2xl">Add your first talk</h2>
          <p className="mb-2">
            A pitch, a toast, an interview answer. Set it up in a minute, then
            record a take.
          </p>
          <NewTalkLink />
        </Card>
      ) : (
        <>
          <NewTalkLink />
          <ul className="flex flex-col gap-3">
            {talks.map((talk) => (
              <li key={talk.id}>
                <TalkCard talk={talk} />
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}

const NewTalkLink = () => (
  <Link href="/talks/new" className={buttonClasses({ size: "lg" })}>
    New talk
  </Link>
);

function TalkCard({ talk }: { talk: Talk }) {
  return (
    <Link
      href={`/talks/${talk.id}`}
      className="flex flex-col gap-3 rounded-lg border-2 border-transparent bg-surf p-5 ease-out hover:border-control"
    >
      <h2 className="text-xl wrap-anywhere">{talk.title}</h2>
      <span className="flex flex-wrap gap-2">
        {talk.talkDate && (
          <Badge tone="block">
            <TalkCountdown date={talk.talkDate} />
          </Badge>
        )}
        <Badge>{TALK_TYPE_LABELS[talk.type]}</Badge>
      </span>
    </Link>
  );
}
