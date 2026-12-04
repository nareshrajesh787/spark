// The take written out, with the coach's notes where they happened.
import { findFillers } from "@/analysis/fillers";
import type { Coaching } from "@/analysis/judgments";
import { PRESETS } from "@/analysis/rubrics";
import type { Measures, Span, Word } from "@/analysis/types";
import { cx } from "@/components/ui/cx";
import { Summary } from "@/components/ui/Summary";
import type { TalkType } from "@/talks/schema";
import { transcriptLines, type Line } from "./format";
import { MomentChip } from "./moments";

/** Each kind of stretch is framed in its own colour, under its note. */
const TONES = {
  praise: { frame: "border-coral", header: "bg-coral text-oncoral" },
  fix: { frame: "border-control", header: "bg-block text-onblock" },
};

/** A longer stretch would frame most of the take, so only its start is. */
const MOST_FRAMED_MS = 30_000;

type Note = {
  tone: keyof typeof TONES;
  label: string;
  text: string;
  moment: Span;
};

/** Neighbouring lines, and the notes about them. Most have none. */
type Stretch = { from: number; to: number; notes: Note[] };

const middle = ({ startMs, endMs }: Span) => (startMs + endMs) / 2;

const within = (at: number, { startMs, endMs }: Span) =>
  at >= startMs && at < endMs;

/** The line a moment starts in, or the next one after it. */
function lineOf(lines: Line[], { startMs }: Span) {
  const found = lines.findIndex((line) => line.endMs > startMs);
  return found < 0 ? lines.length - 1 : found;
}

/** The transcript cut where notes begin and end. Overlapping notes share. */
function stretches(lines: Line[], notes: Note[]): Stretch[] {
  const noted: Stretch[] = [];
  for (const note of notes) {
    const from = lineOf(lines, note.moment);
    let to = from;
    if (note.moment.endMs - note.moment.startMs <= MOST_FRAMED_MS) {
      while (lines[to + 1] && middle(lines[to + 1]!) < note.moment.endMs) to++;
    }
    const last = noted.at(-1);
    if (last && from <= last.to) {
      last.to = Math.max(last.to, to);
      last.notes.push(note);
    } else noted.push({ from, to, notes: [note] });
  }
  const all: Stretch[] = [];
  let next = 0;
  const plain = (end: number) => {
    for (; next < end; next++) all.push({ from: next, to: next, notes: [] });
  };
  for (const stretch of noted) {
    plain(stretch.from);
    all.push(stretch);
    next = stretch.to + 1;
  }
  plain(lines.length);
  return all;
}

/** The lines that begin a stretch said too fast or too slowly. */
function paceNotes(lines: Line[], measures: Measures, type: TalkType) {
  const [slowest, fastest] = PRESETS[type].norms.paceWpm;
  const notes = new Map<number, string>();
  for (const window of measures.paceWindows) {
    const fast = window.wpm > fastest;
    if (!fast && window.wpm >= slowest) continue;
    const at = lines.findIndex((line) => within(line.startMs, window));
    if (at >= 0) {
      notes.set(
        at,
        `${fast ? "Fast" : "Slow"} here, ${Math.round(window.wpm)} words a minute`,
      );
    }
  }
  return notes;
}

export function Transcript({
  words,
  type,
  measures,
  coaching,
}: {
  words: Word[];
  type: TalkType;
  measures: Measures | null;
  coaching: Coaching | null;
}) {
  const { indices } = findFillers(words);
  const fillers = new Set([...indices].map((i) => words[i]));
  const lines = transcriptLines(words);
  const notes: Note[] = [
    ...(coaching?.strengths.map(({ text, moment }) => ({
      tone: "praise" as const,
      label: "What worked",
      text,
      moment,
    })) ?? []),
    // Numbered as they are in "Your next fixes".
    ...(coaching?.fixes.map(({ title, moment }, i) => ({
      tone: "fix" as const,
      label: coaching.fixes.length > 1 ? `To fix ${i + 1}` : "To fix",
      text: title,
      moment,
    })) ?? []),
  ].sort((a, b) => a.moment.startMs - b.moment.startMs);
  const pace = measures ? paceNotes(lines, measures, type) : new Map();
  // Only stops mid-sentence: pauses between sentences are good, and many.
  const stops = (measures?.pauses ?? []).filter(
    (p) => p.placement === "mid-phrase",
  );

  /** The stop that follows a word, if one does. */
  const stopAfter = (word: Word) => {
    const next = words[words.indexOf(word) + 1];
    return (
      next &&
      stops.find((p) =>
        within(middle(p), { startMs: word.endMs, endMs: next.startMs }),
      )
    );
  };

  const renderLine = (line: Line, index: number) => {
    /** Neighbouring fillers share a mark. */
    const runs: { filler: boolean; words: Word[] }[] = [];
    for (const word of line.words) {
      const filler = fillers.has(word);
      const last = runs.at(-1);
      if (last && last.filler === filler && !stopAfter(last.words.at(-1)!))
        last.words.push(word);
      else runs.push({ filler, words: [word] });
    }
    return (
      <div key={line.startMs} className="flex items-start gap-3">
        <MomentChip moment={line} className="shrink-0" />
        <div className="flex min-w-0 flex-col items-start gap-2 pt-2.5">
          {pace.has(index) && (
            <p className="text-sm font-semibold text-muted">
              {pace.get(index)}
            </p>
          )}
          <p className="max-w-prose leading-7 wrap-anywhere">
            {runs.map(({ filler, words: run }, i) => {
              const text = run.map((word) => word.text).join(" ");
              const stop = stopAfter(run.at(-1)!);
              return (
                <span key={i}>
                  {filler ? (
                    <mark className="bg-transparent text-current underline decoration-coral decoration-wavy decoration-2 underline-offset-4">
                      {text}
                    </mark>
                  ) : (
                    text
                  )}{" "}
                  {stop && (
                    <>
                      <span className="rounded-full bg-coral px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-oncoral tabular-nums">
                        stopped{" "}
                        {((stop.endMs - stop.startMs) / 1000).toFixed(1)} s
                      </span>{" "}
                    </>
                  )}
                </span>
              );
            })}
          </p>
        </div>
      </div>
    );
  };

  return (
    <details className="group rounded-lg bg-surf px-5">
      <Summary className="font-display text-xl font-extrabold">
        Transcript
      </Summary>
      <p className="pb-4 text-sm text-muted">
        Written by a machine, so expect the odd slip. Filler words have an
        orange squiggle.
      </p>
      <ol className="flex flex-col gap-4 pb-5">
        {stretches(lines, notes).map(({ from, to, notes }) => {
          const said = lines
            .slice(from, to + 1)
            .map((line, i) => renderLine(line, from + i));
          if (notes.length === 0) {
            return (
              <li key={from} className="px-3.5">
                {said}
              </li>
            );
          }
          // A fix outranks praise where they share a stretch.
          const tone = notes.some((n) => n.tone === "fix") ? "fix" : "praise";
          return (
            <li
              key={from}
              data-stretch={tone}
              className={cx(
                "overflow-hidden rounded-lg border-3",
                TONES[tone].frame,
              )}
            >
              {notes.map((note, i) => (
                <p
                  key={i}
                  className={cx(
                    "px-3 py-2 text-sm wrap-anywhere",
                    TONES[note.tone].header,
                  )}
                >
                  <strong>{note.label}:</strong> {note.text}
                </p>
              ))}
              <div className="flex flex-col gap-4 p-3">{said}</div>
            </li>
          );
        })}
      </ol>
    </details>
  );
}
