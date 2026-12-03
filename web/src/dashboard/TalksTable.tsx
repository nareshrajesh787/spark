"use client";

import { GuardedLink } from "@/components/shell/nav-guard";
import { buttonClasses } from "@/components/ui/Button";
import { TALK_TYPE_LABELS } from "@/talks/labels";
import { clockSeconds } from "@/talks/time";
import { TalkCountdown } from "@/talks/TalkCountdown";
import type { TalkRow } from "./summary";

const CELL = "border-t-2 border-line px-3 py-2 align-middle";

/** The user's talks as a table, for wide screens. */
export function TalksTable({ talks }: { talks: TalkRow[] }) {
  if (talks.length === 0) return <InviteFirstTalk />;

  return (
    <table aria-label="Your talks" className="w-full table-fixed text-sm">
      <thead>
        <tr className="text-left text-xs text-muted">
          <th scope="col" className="px-3 pb-2 font-semibold">
            Talk
          </th>
          <th scope="col" className="w-28 px-3 pb-2 font-semibold">
            When
          </th>
          <th scope="col" className="w-20 px-3 pb-2 text-right font-semibold">
            Takes
          </th>
          <th scope="col" className="w-44 px-3 pb-2 font-semibold">
            Last length / limit
          </th>
        </tr>
      </thead>
      <tbody>
        {talks.map((talk) => (
          <tr key={talk.id} className="ease-out hover:bg-bg">
            <td className={`${CELL} relative py-3`}>
              {/* Stretched over the cell, for a target taller than the text. */}
              <GuardedLink
                href={`/talks/${talk.id}`}
                className="line-clamp-2 rounded-sm text-base font-bold underline-offset-4 wrap-anywhere after:absolute after:inset-0 hover:underline"
              >
                {talk.title}
              </GuardedLink>
              <span className="block text-xs text-muted">
                {TALK_TYPE_LABELS[talk.type]}
              </span>
            </td>
            <td className={CELL}>
              {talk.talkDate ? (
                <TalkCountdown date={talk.talkDate} />
              ) : (
                <span className="text-muted">No date</span>
              )}
            </td>
            <td className={`${CELL} text-right tabular-nums`}>
              {talk.takeCount}
            </td>
            <td className={`${CELL} tabular-nums`}>
              <LastLength talk={talk} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LastLength({ talk }: { talk: TalkRow }) {
  const { lastDurationMs, timeLimitMaxSec: limit } = talk;
  if (lastDurationMs === null) {
    return <span className="text-muted">No takes yet</span>;
  }
  const seconds = Math.floor(lastDurationMs / 1000);
  const over = limit === null ? 0 : seconds - limit;

  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span>
        {clockSeconds(seconds)}
        {limit !== null && ` / ${clockSeconds(limit)}`}
      </span>
      {over > 0 && (
        <span className="text-xs font-bold text-danger">
          {clockSeconds(over)} over
        </span>
      )}
    </span>
  );
}

export function InviteFirstTalk() {
  return (
    <div
      data-surface="block"
      className="flex flex-col items-start gap-4 rounded-xl bg-block p-10 text-onblock"
    >
      <h2 className="text-4xl">Add your first talk</h2>
      <p className="mb-2 max-w-md text-lg">
        A pitch, a toast, an interview answer. Set it up in a minute, then
        record a take.
      </p>
      <GuardedLink href="/talks/new" className={buttonClasses({ size: "lg" })}>
        Add a talk
      </GuardedLink>
    </div>
  );
}
