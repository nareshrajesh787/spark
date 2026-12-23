"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Span } from "@/analysis/types";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { formatTakeDate } from "@/talks/countdown";
import { timeLimitLabel } from "@/talks/labels";
import { clockSeconds } from "@/talks/time";
import { useToday } from "@/talks/use-today";
import {
  CompareFeedback,
  type ComparedFeedback,
  type PlayingSection,
} from "./analysis/CompareFeedback";
import { playRange } from "./analysis/format";
import { keyOf } from "./analysis/moments";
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
  feedback,
  title = "Compare takes",
  measured,
  children,
}: {
  takes: [NamedTake, NamedTake];
  limitSec: Limit;
  /** Absent where the comparison is part of the page, and stays. */
  onClose?: () => void;
  title?: string;
  /** What was measured of each, shown with it. */
  measured?: (take: NamedTake) => ReactNode;
  children?: ReactNode;
  /** The microphone is in use, which playback would bleed into. */
  silenced?: boolean;
  /** Given only while analysis is switched on. */
  feedback?: ComparedFeedback;
}) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const players = useRef(new Map<string, HTMLAudioElement>());
  /** The script section asked for, until it has ended or been left. */
  const [section, setSection] = useState<
    (NonNullable<PlayingSection> & { range: Span }) | null
  >(null);
  // The players have gone, and with them whatever was playing.
  if (silenced && section) setSection(null);
  const limit = timeLimitLabel(limitSec.min, limitSec.max);

  // Asked for, it takes focus; part of the page, it leaves focus where it is.
  const asked = useRef(onClose !== undefined);
  useEffect(() => {
    if (asked.current) heading.current?.focus();
  }, []);

  // One voice at a time, here and across the page.
  useEffect(() => {
    const yieldTo = ({ target }: Event) => {
      const own = [...players.current.values()];
      const others = own.includes(target as HTMLAudioElement)
        ? document.querySelectorAll("audio")
        : own;
      others.forEach((other) => {
        if (other !== target) other.pause();
      });
    };
    document.addEventListener("play", yieldTo, true);
    return () => document.removeEventListener("play", yieldTo, true);
  }, []);

  function register(takeId: string, player: HTMLAudioElement) {
    players.current.set(takeId, player);
    return () => {
      players.current.delete(takeId);
    };
  }

  /** The section of this take is over, or has been left. */
  const leave = (takeId: string) =>
    setSection((now) => (now?.takeId === takeId ? null : now));

  function toggleSection(takeId: string, span: Span, durationMs: number) {
    const player = players.current.get(takeId);
    if (!player || silenced) return;
    const key = keyOf(span);
    if (section?.takeId === takeId && section.key === key) {
      setSection(null);
      return player.pause();
    }
    const range = playRange(span, durationMs);
    setSection({ takeId, key, range });
    player.currentTime = range.startMs / 1000;
    // Within the click, or Safari refuses.
    player.play()?.catch(() => leave(takeId));
  }

  return (
    <section
      aria-labelledby={headingId}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose?.();
      }}
      className="flex min-w-0 flex-col gap-4 rounded-xl bg-surf p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2
            ref={heading}
            id={headingId}
            tabIndex={-1}
            className="rounded-sm text-xl"
          >
            {title}
          </h2>
          {limit && (
            <p className="text-sm text-muted tabular-nums">
              Time limit: {limit}
            </p>
          )}
        </div>
        {onClose && (
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close comparison
          </Button>
        )}
      </div>
      {children}
      <div className="grid grid-cols-2 gap-3">
        {takes.map((take) => (
          <Side
            key={take.id}
            take={take}
            limit={limitSec}
            silenced={silenced}
            register={register}
            range={section?.takeId === take.id ? section.range : null}
            onLeave={() => leave(take.id)}
            measured={measured?.(take)}
          />
        ))}
      </div>
      <p className="font-display text-xl font-semibold tabular-nums">
        {difference(...takes)}
      </p>
      {silenced && (
        <p className="text-sm text-muted">Playback is off while you record.</p>
      )}
      {feedback && (
        <CompareFeedback
          takes={takes}
          {...feedback}
          playing={section}
          silenced={silenced}
          onToggle={toggleSection}
          onFocusLost={() => heading.current?.focus()}
        />
      )}
    </section>
  );
}

function Side({
  take,
  limit,
  silenced,
  register,
  range,
  onLeave,
  measured,
}: {
  take: NamedTake;
  measured?: ReactNode;
  limit: Limit;
  silenced: boolean;
  register: (takeId: string, player: HTMLAudioElement) => () => void;
  /** The section being played, to stop at its end. */
  range: Span | null;
  onLeave: () => void;
}) {
  const nameId = useId();
  const today = useToday();
  const [broken, setBroken] = useState(false);
  // The talk's limit is not an answer's.
  const judged = take.practice ? null : verdict(seconds(take), limit);

  return (
    <div
      role="group"
      aria-labelledby={nameId}
      className="flex min-w-0 flex-col gap-2 rounded-lg border-2 border-line bg-bg p-3 wrap-anywhere sm:p-4"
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
          ref={(player) => {
            if (player) return register(take.id, player);
          }}
          controls
          preload="metadata"
          src={`/api/takes/${take.id}/audio`}
          aria-label={`${take.name} recording`}
          onPause={(event) => {
            // Not the late report of a pause already played past.
            if (event.currentTarget.paused) onLeave();
          }}
          onEnded={onLeave}
          onSeeking={(event) => {
            // Moved elsewhere by hand: play on from there.
            const at = event.currentTarget.currentTime * 1000;
            if (range && (at < range.startMs - 500 || at > range.endMs)) {
              onLeave();
            }
          }}
          onTimeUpdate={(event) => {
            const player = event.currentTarget;
            if (range && player.currentTime * 1000 >= range.endMs) {
              player.pause();
              onLeave();
            }
          }}
          onError={() => {
            setBroken(true);
            onLeave();
          }}
          className="w-full"
        />
      )}
      {!silenced && broken && (
        <p role="alert" className="text-sm font-semibold text-danger">
          We couldn’t play this recording. Close the comparison and try again.
        </p>
      )}
      {measured}
    </div>
  );
}
