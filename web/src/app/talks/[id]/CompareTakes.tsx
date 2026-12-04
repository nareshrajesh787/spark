"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { formatTakeDate } from "@/talks/countdown";
import { timeLimitLabel } from "@/talks/labels";
import { clockSeconds } from "@/talks/time";
import { useToday } from "@/talks/use-today";
import type { TakeSummary } from "./TakesList";

export type NamedTake = TakeSummary & { name: string };

type Limit = { min: number | null; max: number | null };

/** Lengths are compared as they are shown: in whole seconds. */
const seconds = (take: TakeSummary) => Math.floor(take.durationMs / 1000);

/** How a length sits against the time limit; null when there is none. */
function verdict(length: number, { min, max }: Limit) {
  if (min === null && max === null) return null;
  if (max !== null && length > max) {
    return { text: `${clockSeconds(length - max)} over`, within: false };
  }
  if (min !== null && length < min) {
    return { text: `${clockSeconds(min - length)} under`, within: false };
  }
  return { text: "within limit", within: true };
}

function difference(first: NamedTake, second: NamedTake) {
  const change = seconds(second) - seconds(first);
  if (change === 0) return "Both takes are the same length.";
  const way = change > 0 ? "longer" : "shorter";
  return `${second.name} is ${clockSeconds(Math.abs(change))} ${way} than ${first.name}.`;
}

/**
 * Two takes side by side, across the talk workspace. It sits above the rest of
 * the page rather than over it, so the recorder stays in use.
 */
export function CompareTakes({
  takes,
  limitSec,
  onClose,
  silenced = false,
}: {
  takes: [NamedTake, NamedTake];
  limitSec: Limit;
  onClose: () => void;
  /** The microphone is in use, which playback would bleed into. */
  silenced?: boolean;
}) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const players = useRef(new Set<HTMLAudioElement>());
  const limit = timeLimitLabel(limitSec.min, limitSec.max);

  useEffect(() => heading.current?.focus(), []);

  function pauseOthers(playing: HTMLAudioElement) {
    players.current.forEach((player) => {
      if (player !== playing) player.pause();
    });
  }

  function register(player: HTMLAudioElement) {
    players.current.add(player);
    return () => {
      players.current.delete(player);
    };
  }

  return (
    <section
      aria-labelledby={headingId}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      className="flex min-w-0 flex-col gap-4 rounded-xl bg-surf p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2
            ref={heading}
            id={headingId}
            tabIndex={-1}
            className="rounded-sm text-xl"
          >
            Compare takes
          </h2>
          {limit && (
            <p className="text-sm text-muted tabular-nums">
              Time limit: {limit}
            </p>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close comparison
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {takes.map((take) => (
          <Side
            key={take.id}
            take={take}
            limit={limitSec}
            silenced={silenced}
            register={register}
            onPlay={pauseOthers}
          />
        ))}
      </div>
      <p className="font-display text-xl font-semibold tabular-nums">
        {difference(...takes)}
      </p>
      {silenced && (
        <p className="text-sm text-muted">Playback is off while you record.</p>
      )}
    </section>
  );
}

function Side({
  take,
  limit,
  silenced,
  register,
  onPlay,
}: {
  take: NamedTake;
  limit: Limit;
  silenced: boolean;
  register: (player: HTMLAudioElement) => () => void;
  onPlay: (player: HTMLAudioElement) => void;
}) {
  const nameId = useId();
  const today = useToday();
  const [broken, setBroken] = useState(false);
  const judged = verdict(seconds(take), limit);

  return (
    <div
      role="group"
      aria-labelledby={nameId}
      className="flex min-w-0 flex-col gap-2 rounded-lg border-2 border-line bg-bg p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 id={nameId} className="text-lg">
          {take.name}
        </h3>
        <time dateTime={take.createdAt} className="text-sm text-muted">
          {today ? formatTakeDate(new Date(take.createdAt), today) : " "}
        </time>
      </div>
      <p className="flex flex-wrap items-baseline gap-x-3 tabular-nums">
        <span className="font-display text-4xl font-extrabold">
          {clockSeconds(seconds(take))}
        </span>{" "}
        {judged && (
          <span
            className={cx("text-sm font-bold", !judged.within && "text-danger")}
          >
            {judged.text}
          </span>
        )}
      </p>
      {!silenced && (
        <audio
          ref={register}
          controls
          preload="metadata"
          src={`/api/takes/${take.id}/audio`}
          aria-label={`${take.name} recording`}
          onPlay={(event) => onPlay(event.currentTarget)}
          onError={() => setBroken(true)}
          className="w-full"
        />
      )}
      {!silenced && broken && (
        <p role="alert" className="text-sm font-semibold text-danger">
          We couldn’t play this recording. Close the comparison and try again.
        </p>
      )}
    </div>
  );
}
