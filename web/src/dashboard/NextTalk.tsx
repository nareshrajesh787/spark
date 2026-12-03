"use client";

import { GuardedLink } from "@/components/shell/nav-guard";
import { Badge } from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/Button";
import { formatTalkCountdown, parseCalendarDate } from "@/talks/countdown";
import { timeLimitLabel } from "@/talks/labels";
import { clockSeconds } from "@/talks/time";
import { useToday } from "@/talks/use-today";
import { isAhead, pickNextTalk, type TalkRow } from "./summary";

const HERO =
  "flex min-h-80 min-w-0 flex-col items-start gap-4 rounded-xl bg-block p-8 text-onblock";

/** The talk to work on now. Which one that is depends on the viewer's date. */
export function NextTalk({ talks }: { talks: TalkRow[] }) {
  const today = useToday();
  const talk = today && pickNextTalk(talks, today);

  if (!today || !talk) {
    return (
      <section aria-label="Next talk" data-surface="block" className={HERO}>
        <p className="text-sm font-semibold">Next talk</p>
      </section>
    );
  }

  const label = isAhead(talk, today) ? "Next talk" : "Newest talk";
  const href = `/talks/${talk.id}`;
  const facts = [
    ["Audience", talk.audience || "Not set"],
    ["Time limit", timeLimitLabel(null, talk.timeLimitMaxSec) ?? "None"],
    [
      "Last take",
      talk.lastDurationMs === null
        ? "None yet"
        : clockSeconds(Math.floor(talk.lastDurationMs / 1000)),
    ],
  ] as const;

  return (
    <section aria-label={label} data-surface="block" className={HERO}>
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone="accent">
          {talk.talkDate ? (
            <time dateTime={talk.talkDate}>
              {formatTalkCountdown(parseCalendarDate(talk.talkDate), today)}
            </time>
          ) : (
            "No date set"
          )}
        </Badge>
        <p className="text-sm font-semibold">{label}</p>
      </div>
      <h2 className="line-clamp-3 max-w-full text-4xl wrap-anywhere">
        {talk.title}
      </h2>
      <dl className="flex max-w-full flex-wrap gap-x-10 gap-y-3">
        {facts.map(([name, value]) => (
          <div key={name} className="flex min-w-0 flex-col">
            <dt className="text-sm">{name}</dt>
            <dd className="line-clamp-2 text-lg font-semibold tabular-nums wrap-anywhere">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-auto flex flex-wrap gap-3 pt-3">
        <GuardedLink href={href} className={buttonClasses()}>
          Record a take
        </GuardedLink>
        <GuardedLink
          href={href}
          className={buttonClasses({ variant: "ghost" })}
        >
          Open workspace
        </GuardedLink>
      </div>
    </section>
  );
}
