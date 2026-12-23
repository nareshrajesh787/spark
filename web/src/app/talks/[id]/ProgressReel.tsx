"use client";

// One part of the first take, then the same part of the latest, back to back.
// No native controls: they would offer to download the recording.
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { DIMENSIONS, LEVEL_LABELS } from "@/analysis/rubrics";
import type { Span } from "@/analysis/types";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { PlayIcon, StopIcon } from "@/components/ui/icons";
import { takeNames } from "@/takes/take-name";
import { matchSections } from "./analysis/CompareFeedback";
import { playRange } from "./analysis/format";
import type { AnalysisData, AnalysisStatus } from "./analysis/types";
import { useAnalyses } from "./analysis/use-analyses";
import type { TakeSummary } from "./TakesList";

/** What is played of each take when there is no script to match. */
const OPENING_MS = 30_000;

type Named = TakeSummary & { name: string };
type Pair = [Named, Named];

export function ProgressReel({
  takes,
  statusOf,
  silenced,
}: {
  takes: TakeSummary[];
  statusOf: (take: TakeSummary) => AnalysisStatus | null;
  /** Nothing may play: the microphone is in use, or this is out of sight. */
  silenced: boolean;
}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const names = takeNames(takes);
  const analysed = takes
    .map((take, i) => ({ ...take, name: names[i]! }))
    .filter((take) => !take.practice && statusOf(take) === "done");
  if (analysed.length < 2) return null;
  const pair: Pair = [analysed[0]!, analysed.at(-1)!];

  if (!open) {
    return (
      <Button ref={opener} variant="secondary" onClick={() => setOpen(true)}>
        <PlayIcon />
        Hear your progress
      </Button>
    );
  }
  return (
    <Panel
      key={pair.map((take) => take.id).join()}
      pair={pair}
      silenced={silenced}
      onClose={() => {
        flushSync(() => setOpen(false));
        opener.current?.focus();
      }}
    />
  );
}

function Panel({
  pair,
  silenced,
  onClose,
}: {
  pair: Pair;
  silenced: boolean;
  onClose: () => void;
}) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const ids = pair.map((take) => take.id);
  const { entries, refresh } = useAnalyses(pair, ids);
  const data = ids.map((id) => entries[id]?.data);
  const ready = data.every((one) => one?.status === "done" && one.judgment);
  const failed = ids.some((id) => entries[id]?.problem);

  useEffect(() => heading.current?.focus(), []);

  return (
    <section
      aria-labelledby={headingId}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      className="flex min-w-0 flex-col gap-3 rounded-lg bg-surf p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          ref={heading}
          id={headingId}
          tabIndex={-1}
          className="rounded-sm text-xl"
        >
          Hear your progress
        </h2>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
      {ready ? (
        <Player
          pair={pair}
          data={data as [AnalysisData, AnalysisData]}
          silenced={silenced}
        />
      ) : failed ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm font-semibold">
            We couldn’t open the feedback on these takes.
          </p>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => ids.forEach((id) => void refresh(id))}
          >
            Try again
          </Button>
        </div>
      ) : (
        <p className="text-sm font-semibold">Opening your takes…</p>
      )}
    </section>
  );
}

/** The script sections spoken in both takes, numbered as in a comparison. */
function sharedSections([before, after]: [AnalysisData, AnalysisData]) {
  if (!before.alignment || !after.alignment) return [];
  return matchSections(before.alignment, after.alignment).flatMap(
    ([old, now], index) =>
      old?.span && now?.span
        ? [{ number: index + 1, text: now.text, spans: [old.span, now.span] }]
        : [],
  );
}

function Player({
  pair,
  data,
  silenced,
}: {
  pair: Pair;
  data: [AnalysisData, AnalysisData];
  silenced: boolean;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  /** Counts starts and stops, so a late refusal to play is ignored. */
  const turns = useRef(0);
  /** Which take is playing: the first, the latest or neither. */
  const [playing, setPlaying] = useState<0 | 1 | null>(null);
  /** The same, for the player's events, which can arrive before a redraw. */
  const current = useRef<0 | 1 | null>(null);
  const [picked, setPicked] = useState(0);
  const [broken, setBroken] = useState(false);
  if (silenced && playing !== null) setPlaying(null);

  const sections = sharedSections(data);
  const section = sections[picked] ?? sections[0];
  const ranges = pair.map((take, i): Span => {
    const length = data[i]!.measures?.durationMs ?? take.durationMs;
    return section
      ? playRange(section.spans[i]!, length)
      : { startMs: 0, endMs: Math.min(OPENING_MS, length) };
  });
  const scripted = data.every((one) => one.alignment);

  // Silenced above, without going through `stop`.
  useEffect(() => {
    current.current = playing;
  }, [playing]);

  function stop() {
    turns.current++;
    current.current = null;
    setPlaying(null);
    audio.current?.pause();
  }

  function start(which: 0 | 1) {
    const player = audio.current;
    if (!player) return;
    const turn = ++turns.current;
    current.current = which;
    setPlaying(which);
    setBroken(false);
    // One element for both: Safari lets it carry on from the first click.
    player.src = `/api/takes/${pair[which].id}/audio`;
    player.currentTime = ranges[which]!.startMs / 1000;
    player.play()?.catch(() => {
      if (turns.current !== turn) return;
      current.current = null;
      setPlaying(null);
    });
  }

  const next = () => (current.current === 0 ? start(1) : stop());

  // One voice at a time: anything else starting stops this.
  useEffect(() => {
    const yieldTo = ({ target }: Event) => {
      if (target === audio.current) return;
      turns.current++;
      current.current = null;
      setPlaying(null);
      audio.current?.pause();
    };
    document.addEventListener("play", yieldTo, true);
    return () => document.removeEventListener("play", yieldTo, true);
  }, []);

  return (
    <>
      {section ? (
        <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold">
          Section
          <select
            value={sections.indexOf(section)}
            onChange={(event) => {
              stop();
              setPicked(Number(event.target.value));
            }}
            className="min-h-control-sm w-full rounded-md border-2 border-control bg-bg px-3 text-base font-normal"
          >
            {sections.map((one, i) => (
              <option key={one.number} value={i}>
                {one.number}. {one.text.slice(0, 60)}
                {one.text.length > 60 && "…"}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="text-sm text-muted">
          {scripted
            ? "No part of your script was said in both takes"
            : "Without a script to match"}
          , so you’ll hear the first 30 seconds of each.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        {pair.map((take, i) => {
          const label = `${i === 0 ? "First" : "Latest"}: ${take.name}`;
          return (
            <div
              key={take.id}
              role="group"
              aria-label={label}
              className={cx(
                "flex min-w-0 flex-col gap-1.5 rounded-lg border-2 bg-bg p-3 wrap-anywhere",
                playing === i ? "border-ink" : "border-line",
              )}
            >
              <h3 className="text-base">{label}</h3>
              <ul className="flex flex-col gap-1 text-sm">
                {DIMENSIONS.map((name) => {
                  const level = data[i]!.judgment!.dimensions.find(
                    (one) => one.name === name,
                  )?.level;
                  return (
                    level && (
                      <li key={name}>
                        <span className="text-muted">{name}:</span>{" "}
                        <strong>{LEVEL_LABELS[level - 1]}</strong>
                      </li>
                    )
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
      {silenced ? (
        <p className="text-sm text-muted">Playback is off while you record.</p>
      ) : (
        <>
          <Button onClick={() => (playing === null ? start(0) : stop())}>
            {playing === null ? <PlayIcon /> : <StopIcon />}
            {playing === null ? "Play first, then latest" : "Stop"}
          </Button>
          <audio
            ref={audio}
            preload="none"
            onLoadedMetadata={(event) => {
              // Where to start, for a browser that forgot on loading.
              if (current.current === null) return;
              const from = ranges[current.current]!.startMs / 1000;
              if (event.currentTarget.currentTime < from) {
                event.currentTarget.currentTime = from;
              }
            }}
            onTimeUpdate={(event) => {
              const at = event.currentTarget.currentTime * 1000;
              const which = current.current;
              if (which !== null && at >= ranges[which]!.endMs) next();
            }}
            onEnded={() => {
              if (current.current !== null) next();
            }}
            onPause={(event) => {
              // Paused from outside, as by headphones; not by reaching the end.
              const player = event.currentTarget;
              if (player.paused && !player.ended && current.current !== null) {
                stop();
              }
            }}
            onError={() => {
              setBroken(true);
              stop();
            }}
          />
        </>
      )}
      <p role="status" className="text-sm font-semibold empty:hidden">
        {playing !== null &&
          `Playing ${pair[playing].name}, ${playing + 1} of 2`}
      </p>
      {broken && (
        <p role="alert" className="text-sm font-semibold text-danger">
          We couldn’t play this recording. Close this and try again.
        </p>
      )}
    </>
  );
}
