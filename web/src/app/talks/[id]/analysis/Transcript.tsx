// The take written out, marked up the way a coach would mark a script.
import { findFillers } from "@/analysis/fillers";
import type { Coaching } from "@/analysis/judgments";
import { PRESETS } from "@/analysis/rubrics";
import type { Measures, Span, Word } from "@/analysis/types";
import { cx } from "@/components/ui/cx";
import { Summary } from "@/components/ui/Summary";
import type { TalkType } from "@/talks/schema";
import { transcriptLines, type Line } from "./format";
import { MomentChip } from "./moments";

type Tone = "filler" | "praise" | "fix";

const TONES: Record<Tone, { label: string; className: string }> = {
  praise: { label: "What worked", className: "bg-praise" },
  fix: { label: "To fix", className: "bg-caution" },
  // Underlined too, so it doesn't rest on colour.
  filler: {
    label: "Filler words",
    className: "bg-slip underline decoration-wavy underline-offset-4",
  },
};

/** A longer stretch is described by its note, not painted over. */
const MOST_PAINTED_MS = 30_000;
/** Shorter pauses between sentences are just breathing. */
const NOTABLE_PAUSE_MS = 700;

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
  const painted = notes.filter(
    ({ moment }) => moment.endMs - moment.startMs <= MOST_PAINTED_MS,
  );
  const pace = measures ? paceNotes(lines, measures, type) : new Map();
  const pauses = (measures?.pauses ?? []).filter(
    (p) =>
      p.placement === "mid-phrase" || p.endMs - p.startMs >= NOTABLE_PAUSE_MS,
  );

  const toneOf = (word: Word): Tone | null => {
    if (fillers.has(word)) return "filler";
    // A fix outranks praise where the two overlap.
    const here = painted.filter((n) => within(middle(word), n.moment));
    return here.find((n) => n.tone === "fix")?.tone ?? here[0]?.tone ?? null;
  };
  /** The pause that follows a word, if one worth marking does. */
  const pauseAfter = (word: Word) => {
    const next = words[words.indexOf(word) + 1];
    return (
      next &&
      pauses.find((p) =>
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
        Written by a machine, so expect the odd slip.
      </p>
      <ul aria-label="What the colours mean" className="flex flex-wrap gap-2">
        {Object.entries(TONES).map(([tone, { label, className }]) => (
          <li key={tone} className="text-sm font-semibold">
            <mark className={cx("rounded-sm px-2 py-0.5 text-ink", className)}>
              {label}
            </mark>
          </li>
        ))}
        <li className="rounded-full border-2 border-control px-2 text-sm font-semibold">
          Pauses
        </li>
      </ul>
      <ol className="flex flex-col gap-4 py-5">
        {lines.map((line, index) => {
          /** Neighbouring words of one tone share a mark. */
          const runs: { tone: Tone | null; words: Word[] }[] = [];
          for (const word of line.words) {
            const tone = toneOf(word);
            const last = runs.at(-1);
            if (last && last.tone === tone && !pauseAfter(last.words.at(-1)!)) {
              last.words.push(word);
            } else runs.push({ tone, words: [word] });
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
                <p className="max-w-prose leading-8 wrap-anywhere">
                  {runs.map(({ tone, words: run }, i) => {
                    const text = run.map((word) => word.text).join(" ");
                    const pause = pauseAfter(run.at(-1)!);
                    return (
                      <span key={i}>
                        {tone ? (
                          <mark
                            data-tone={tone}
                            className={cx(
                              "rounded-sm box-decoration-clone px-1 py-0.5 text-ink",
                              TONES[tone].className,
                            )}
                          >
                            {text}
                          </mark>
                        ) : (
                          text
                        )}{" "}
                        {pause && (
                          <>
                            <span
                              className={cx(
                                "rounded-full border-2 px-2 text-xs font-semibold whitespace-nowrap tabular-nums",
                                pause.placement === "mid-phrase"
                                  ? "border-transparent bg-caution"
                                  : "border-control",
                              )}
                            >
                              {pause.placement === "mid-phrase"
                                ? "stopped"
                                : "pause"}{" "}
                              {((pause.endMs - pause.startMs) / 1000).toFixed(
                                1,
                              )}{" "}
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
                      className={cx(
                        "max-w-prose rounded-md px-3 py-2 text-sm wrap-anywhere",
                        TONES[note.tone].className,
                      )}
                    >
                      <strong>{TONES[note.tone].label}:</strong> {note.text}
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
