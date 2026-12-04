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

/** How each note is set: like the card it came from, further up. */
const NOTES = {
  praise: { label: "What worked", className: "border-coral" },
  fix: {
    label: "To fix",
    className: "border-transparent bg-block text-onblock",
  },
};

type Note = { tone: "praise" | "fix"; text: string; moment: Span };

const middle = ({ startMs, endMs }: Span) => (startMs + endMs) / 2;

const within = (at: number, { startMs, endMs }: Span) =>
  at >= startMs && at < endMs;

/** The line a moment starts in, or the next one after it. */
function lineOf(lines: Line[], { startMs }: Span) {
  const found = lines.findIndex((line) => line.endMs > startMs);
  return found < 0 ? lines.length - 1 : found;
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
      text,
      moment,
    })) ?? []),
    ...(coaching?.fixes.map(({ title, moment }) => ({
      tone: "fix" as const,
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

  return (
    <details className="group rounded-lg bg-surf px-5">
      <Summary className="font-display text-xl font-extrabold">
        Transcript
      </Summary>
      <p className="pb-3 text-sm text-muted">
        Written by a machine, so expect the odd slip. Filler words are in
        orange.
      </p>
      <ol className="flex flex-col gap-4 pb-5">
        {lines.map((line, index) => {
          /** Neighbouring fillers share a mark. */
          const runs: { filler: boolean; words: Word[] }[] = [];
          for (const word of line.words) {
            const filler = fillers.has(word);
            const last = runs.at(-1);
            if (
              last &&
              last.filler === filler &&
              !stopAfter(last.words.at(-1)!)
            )
              last.words.push(word);
            else runs.push({ filler, words: [word] });
          }
          return (
            <li key={line.startMs} className="flex items-start gap-3">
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
                          <mark className="rounded-sm bg-coral box-decoration-clone px-1 text-oncoral">
                            {text}
                          </mark>
                        ) : (
                          text
                        )}{" "}
                        {stop && (
                          <>
                            <span className="rounded-full border-2 border-control px-2 text-xs font-semibold whitespace-nowrap tabular-nums">
                              stopped{" "}
                              {((stop.endMs - stop.startMs) / 1000).toFixed(1)}{" "}
                              s
                            </span>{" "}
                          </>
                        )}
                      </span>
                    );
                  })}
                </p>
                {notes
                  .filter((note) => lineOf(lines, note.moment) === index)
                  .map((note, i) => (
                    <p
                      key={i}
                      data-note={note.tone}
                      className={cx(
                        "max-w-prose rounded-md border-2 px-3 py-2 text-sm wrap-anywhere",
                        NOTES[note.tone].className,
                      )}
                    >
                      <strong>{NOTES[note.tone].label}:</strong> {note.text}
                    </p>
                  ))}
              </div>
            </li>
          );
        })}
      </ol>
    </details>
  );
}
