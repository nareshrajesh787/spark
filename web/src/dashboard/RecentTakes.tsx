"use client";

import { useId, useState } from "react";
import { GuardedLink } from "@/components/shell/nav-guard";
import { cx } from "@/components/ui/cx";
import { CloseIcon, PlayIcon } from "@/components/ui/icons";
import { formatTakeDate } from "@/talks/countdown";
import { clockSeconds } from "@/talks/time";
import { useToday } from "@/talks/use-today";
import { PANEL, PANEL_HEADING } from "./panel";
import type { RecentTake } from "./summary";

/** The newest takes across talks, one playable at a time. */
export function RecentTakes({ takes }: { takes: RecentTake[] }) {
  const headingId = useId();
  const [playing, setPlaying] = useState<string | null>(null);

  return (
    <section aria-labelledby={headingId} className={cx(PANEL, "gap-3")}>
      <h2 id={headingId} className={PANEL_HEADING}>
        Recent takes
      </h2>
      {takes.length === 0 ? (
        <p className="rounded-md border-2 border-dashed border-line p-4 text-sm text-muted">
          No takes yet. Record one and it will be here to play back.
        </p>
      ) : (
        <ul className="flex flex-col divide-y-2 divide-line">
          {takes.map((take) => (
            <Row
              key={take.id}
              take={take}
              playing={playing === take.id}
              onPlay={(play) => setPlaying(play ? take.id : null)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function Row({
  take,
  playing,
  onPlay,
}: {
  take: RecentTake;
  playing: boolean;
  onPlay: (play: boolean) => void;
}) {
  const today = useToday();
  const [broken, setBroken] = useState(false);
  const label = `${take.name} of ${take.talkTitle}`;

  return (
    <li className="flex flex-col gap-2 py-1.5 first:pt-0 last:pb-0">
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={playing ? `Close ${label} player` : `Play ${label}`}
          onClick={() => {
            setBroken(false);
            onPlay(!playing);
          }}
          className="grid size-control-sm shrink-0 cursor-pointer place-items-center rounded-md bg-block text-onblock ease-out hover:brightness-110"
        >
          {playing ? <CloseIcon /> : <PlayIcon />}
        </button>
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="flex items-baseline justify-between gap-2">
            <strong>{take.name}</strong>
            <span className="tabular-nums">
              {clockSeconds(Math.floor(take.durationMs / 1000))}
            </span>
          </p>
          <p className="flex items-center justify-between gap-2 text-xs text-muted">
            {/* Padded to a 44px target without making the row taller. */}
            <GuardedLink
              href={`/talks/${take.talkId}`}
              className="-my-3 min-w-control-sm truncate rounded-sm py-3 leading-5 underline-offset-4 hover:text-ink hover:underline"
            >
              {take.talkTitle}
            </GuardedLink>
            <time dateTime={take.createdAt} className="shrink-0">
              {today ? formatTakeDate(new Date(take.createdAt), today) : " "}
            </time>
          </p>
        </div>
      </div>
      {playing && (
        <>
          <audio
            controls
            autoPlay
            src={`/api/takes/${take.id}/audio`}
            aria-label={`${label} recording`}
            onError={() => setBroken(true)}
            className="w-full"
          />
          {broken && (
            <p role="alert" className="text-sm font-semibold text-danger">
              We couldn’t play this recording. Close the player and try again.
            </p>
          )}
        </>
      )}
    </li>
  );
}
