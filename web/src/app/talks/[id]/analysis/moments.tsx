"use client";

// Playing moments of a take: one player, and the buttons that drive it.
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cx } from "@/components/ui/cx";
import { PlayIcon, StopIcon } from "@/components/ui/icons";
import type { Span } from "@/analysis/types";
import { clockMs, playRange } from "./format";

type Moments = {
  /** The key of the moment now playing. */
  playing: string | null;
  silenced: boolean;
  /** There is no recording: moments are named, not played. */
  still?: boolean;
  toggle: (moment: Span) => void;
};

export const MomentContext = createContext<Moments | null>(null);

export const keyOf = ({ startMs, endMs }: Span) => `${startMs}-${endMs}`;

const STILL: Moments = {
  playing: null,
  silenced: false,
  still: true,
  toggle: () => {},
};

/** For a report with no recording behind it, such as the sample. */
export function StillMoments({ children }: { children: ReactNode }) {
  return <MomentContext value={STILL}>{children}</MomentContext>;
}

/** Where a moment was, in place of a button that would play it. */
function When({
  time,
  detail,
  className,
}: {
  time: string;
  detail?: string;
  className?: string;
}) {
  return (
    <span
      data-moment
      className={cx(
        "inline-flex flex-wrap items-baseline gap-x-1.5 self-start text-sm font-semibold tabular-nums",
        // Set apart from its neighbours in a row of them.
        detail && "rounded-md border-2 border-line px-2.5 py-0.5",
        className,
      )}
    >
      <span>{time}</span>
      {detail && <span className="font-normal">{detail}</span>}
    </span>
  );
}

/**
 * Holds the take's one player, which stays at the foot of the view, and lets
 * everything above it play a moment.
 */
export function MomentPlayer({
  takeId,
  name,
  durationMs,
  silenced,
  children,
}: {
  takeId: string;
  name: string;
  durationMs: number;
  /** Nothing may play: the microphone is in use, or this is out of sight. */
  silenced: boolean;
  children: ReactNode;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  /** The moment asked for, until it has ended or been left. */
  const [moment, setMoment] = useState<{ key: string; range: Span } | null>(
    null,
  );
  const [sounding, setSounding] = useState(false);
  const [broken, setBroken] = useState(false);
  const playing = sounding && moment ? moment.key : null;

  useEffect(() => {
    if (silenced) audio.current?.pause();
  }, [silenced]);

  // One voice at a time: another player starting stops this one.
  useEffect(() => {
    const yieldTo = (event: Event) => {
      if (event.target !== audio.current) audio.current?.pause();
    };
    document.addEventListener("play", yieldTo, true);
    return () => document.removeEventListener("play", yieldTo, true);
  }, []);

  function toggle(asked: Span) {
    const player = audio.current;
    if (!player || silenced) return;
    const key = keyOf(asked);
    if (playing === key) {
      setSounding(false);
      return player.pause();
    }
    const range = playRange(asked, durationMs);
    setMoment({ key, range });
    setSounding(true);
    setBroken(false);
    player.currentTime = range.startMs / 1000;
    // Within the click, or Safari refuses.
    player.play()?.catch(() => setSounding(false));
  }

  return (
    <MomentContext value={{ playing, silenced, toggle }}>
      {children}
      <div className="sticky bottom-0 z-10 -mx-1 flex flex-col gap-1.5 bg-bg px-1 pt-2 pb-3">
        <div className="flex flex-col gap-1.5 rounded-lg border-2 border-line bg-surf p-2">
          <p aria-hidden="true" className="px-1 text-xs font-semibold">
            {silenced
              ? "Playback is off while you record."
              : playing
                ? `Playing ${clockMs(moment!.range.startMs)} to ${clockMs(moment!.range.endMs)}`
                : `${name}, whole take`}
          </p>
          <audio
            ref={audio}
            controls={!silenced}
            preload="metadata"
            src={`/api/takes/${takeId}/audio`}
            aria-label={`${name} playback`}
            onPlay={(event) => {
              if (silenced) return event.currentTarget.pause();
              setSounding(true);
              document.querySelectorAll("audio").forEach((other) => {
                if (other !== event.currentTarget) other.pause();
              });
            }}
            onPause={() => setSounding(false)}
            onEnded={() => setSounding(false)}
            onSeeking={(event) => {
              // Moved elsewhere by hand: play on from there.
              const at = event.currentTarget.currentTime * 1000;
              if (
                moment &&
                (at < moment.range.startMs - 500 || at > moment.range.endMs)
              ) {
                setMoment(null);
              }
            }}
            onTimeUpdate={(event) => {
              const player = event.currentTarget;
              if (moment && player.currentTime * 1000 >= moment.range.endMs) {
                player.pause();
                setMoment(null);
                setSounding(false);
              }
            }}
            onError={() => {
              setBroken(true);
              setSounding(false);
            }}
            className="w-full"
          />
          {broken && (
            <p role="alert" className="px-1 text-sm font-semibold text-danger">
              We couldn’t play this recording. Close the feedback and try again.
            </p>
          )}
        </div>
      </div>
    </MomentContext>
  );
}

export function useMoments(): Moments {
  const moments = useContext(MomentContext);
  if (!moments) throw new Error("useMoments needs a MomentPlayer");
  return moments;
}

/** The main way to hear what a fix is about. */
export function PlayThisMoment({ moment }: { moment: Span }) {
  const { playing, silenced, still, toggle } = useMoments();
  if (still) {
    const { startMs, endMs } = moment;
    return <When time={`${clockMs(startMs)} to ${clockMs(endMs)}`} />;
  }
  const on = playing === keyOf(moment);
  const { startMs, endMs } = moment;
  const times = `${clockMs(startMs)} to ${clockMs(endMs)}`;
  const label = on ? "Stop playing" : "Play this moment";
  return (
    <button
      type="button"
      aria-label={`${label}, ${times}`}
      aria-disabled={silenced || undefined}
      onClick={() => toggle(moment)}
      className="inline-flex min-h-control-md cursor-pointer flex-wrap items-center justify-center gap-x-2.5 self-stretch rounded-lg @md:self-start bg-coral px-5 py-2 font-bold text-oncoral ease-out hover:brightness-95 active:translate-y-px aria-disabled:cursor-not-allowed aria-disabled:opacity-55"
    >
      {on ? <StopIcon /> : <PlayIcon />}
      <span>{label}</span>{" "}
      <span className="text-sm font-semibold tabular-nums">{times}</span>
    </button>
  );
}

/** A timestamp that plays its moment. */
export function MomentChip({
  moment,
  detail,
  of,
  className,
}: {
  moment: Span;
  /** Which recording and part, where one screen plays more than one. */
  of?: string;
  /** What was found there, shown after the time. */
  detail?: string;
  className?: string;
}) {
  const { playing, silenced, still, toggle } = useMoments();
  // What the chip would have said it heard is for a recording only.
  if (still) {
    return (
      <When
        time={clockMs(moment.startMs)}
        detail={detail === "hear it" ? undefined : detail}
        className={className}
      />
    );
  }
  const on = playing === keyOf(moment);
  const time = clockMs(moment.startMs);
  return (
    <button
      type="button"
      // What the chip shows stays in one piece, so it can be asked for by voice.
      aria-label={`${on ? "Stop" : "Play"} ${of ? `${of}, ` : ""}${time}${detail ? ` ${detail}, ends` : " to"} ${clockMs(moment.endMs)}`}
      aria-disabled={silenced || undefined}
      onClick={() => toggle(moment)}
      className={cx(
        "inline-flex min-h-control-sm cursor-pointer items-center gap-2 rounded-full border-2 px-3.5 text-sm font-semibold tabular-nums ease-out",
        "aria-disabled:cursor-not-allowed aria-disabled:opacity-55",
        on
          ? "border-transparent bg-coral text-oncoral"
          : "border-control hover:bg-current/10",
        className,
      )}
    >
      {on ? <StopIcon size={12} /> : <PlayIcon size={12} />}
      <span>{time}</span>
      {detail && (
        <>
          {" "}
          <span className="font-normal">{detail}</span>
        </>
      )}
    </button>
  );
}
