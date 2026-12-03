"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BackLink } from "@/components/ui/BackLink";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DeleteTalkButton } from "@/talks/DeleteTalkButton";
import { TALK_TYPE_LABELS, timeLimitLabel } from "@/talks/labels";
import type { TalkType } from "@/talks/schema";
import { TalkCountdown } from "@/talks/TalkCountdown";
import { PrivacyNote } from "./PrivacyNote";
import { takeName } from "./take-name";
import { TakeRecorder } from "./TakeRecorder";
import { TakesList, type TakeSummary } from "./TakesList";

export type TalkSummary = {
  id: string;
  title: string;
  type: TalkType;
  description: string;
  audience: string;
  script: string;
  goals: string[];
  timeLimitMinSec: number | null;
  timeLimitMaxSec: number | null;
  talkDate: string | null;
  hasQa: boolean;
};

/** The talk page, and the recording screen it turns into. */
export function TalkScreen({
  userId,
  talk,
  takes,
}: {
  userId: string;
  talk: TalkSummary;
  takes: TakeSummary[];
}) {
  const router = useRouter();
  const [recording, setRecording] = useState(false);
  /** Set on coming back from the recording screen. */
  const [returned, setReturned] = useState<"left" | "saved" | null>(null);
  const recordButton = useRef<HTMLButtonElement>(null);
  const first = takes.length === 0;

  useEffect(() => {
    if (!recording && returned === "left") recordButton.current?.focus();
  }, [recording, returned]);

  if (recording) {
    return (
      <TakeRecorder
        userId={userId}
        talk={talk}
        takeName={takeName(takes.length)}
        first={first}
        onLeave={() => {
          setReturned("left");
          setRecording(false);
        }}
        onSaved={() => {
          router.refresh();
          setReturned("saved");
          setRecording(false);
        }}
      />
    );
  }

  const limit = timeLimitLabel(talk.timeLimitMinSec, talk.timeLimitMaxSec);

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col pb-8 sm:pt-6">
      <div
        data-surface="block"
        className="flex flex-col rounded-b-xl bg-block px-gutter pt-3 pb-6 text-onblock sm:rounded-xl"
      >
        <BackLink href="/talks" label="Talks" />
        <h1 className="mt-4 mb-4 text-4xl wrap-anywhere">{talk.title}</h1>
        <ul aria-label="About this talk" className="mb-6 flex flex-wrap gap-2">
          {[
            talk.talkDate && <TalkCountdown date={talk.talkDate} />,
            talk.audience,
            TALK_TYPE_LABELS[talk.type],
            limit,
            talk.hasQa && "Q&A",
          ].map(
            (fact, index) =>
              fact && (
                <li key={index} className="max-w-full">
                  <Badge className="max-w-full">
                    <span className="truncate">{fact}</span>
                  </Badge>
                </li>
              ),
          )}
        </ul>
        {first && <PrivacyNote className="mb-4" />}
        <Button
          ref={recordButton}
          size="lg"
          onClick={() => {
            setReturned(null);
            setRecording(true);
          }}
        >
          Record a take
        </Button>
      </div>

      <div className="flex flex-1 flex-col gap-6 px-4 pt-5">
        <TakesList
          takes={takes}
          savedNotice={returned === "saved" ? "Take saved." : ""}
        />
        <TalkNotes talk={talk} />
        <div className="mt-auto flex flex-col gap-4 px-2 sm:mt-4">
          {!first && <PrivacyNote className="text-muted" />}
          <DeleteTalkButton talkId={talk.id} />
        </div>
      </div>
    </main>
  );
}

/** What was written at setup, folded away. */
function TalkNotes({ talk }: { talk: TalkSummary }) {
  const { description, audience, goals, script } = talk;
  if (!description && !audience && !script && goals.length === 0) return null;
  return (
    <details className="rounded-lg bg-surf px-4">
      <summary className="flex min-h-control-md cursor-pointer items-center rounded-md font-display text-lg font-extrabold">
        Your notes
      </summary>
      <div className="flex flex-col gap-4 pb-4 wrap-anywhere">
        {description && <p className="whitespace-pre-wrap">{description}</p>}
        {audience && (
          <div>
            <h3 className="mb-2 text-base">Audience</h3>
            <p>{audience}</p>
          </div>
        )}
        {goals.length > 0 && (
          <div>
            <h3 className="mb-2 text-base">Goals</h3>
            <ul className="list-disc pl-5">
              {goals.map((goal, index) => (
                <li key={index}>{goal}</li>
              ))}
            </ul>
          </div>
        )}
        {script && (
          <div>
            <h3 className="mb-2 text-base">Script or outline</h3>
            <p className="whitespace-pre-wrap">{script}</p>
          </div>
        )}
      </div>
    </details>
  );
}
