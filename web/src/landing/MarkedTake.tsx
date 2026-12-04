"use client";

import { useState, type KeyboardEvent } from "react";
import { cx } from "@/components/ui/cx";

type Kind = "filler" | "pause" | "rushed";

const NOTES: { kind: Kind; title: string; body: string }[] = [
  {
    kind: "filler",
    title: "Open on your point",
    body: "Two fillers before the first real word. Start at “every”.",
  },
  {
    kind: "pause",
    title: "Good pause",
    body: "You stopped after “reports” and let the problem land.",
  },
  {
    kind: "rushed",
    title: "Slow down your key line",
    body: "This is the sentence to remember, and it goes by fastest.",
  },
];

/** The waveform, stretch by stretch, in step with the sentence. */
const STRETCHES: { kind?: Kind; bars: number[] }[] = (
  [
    ["filler", 11, 0.55],
    [undefined, 34, 0.85],
    ["pause", 11, 0],
    ["rushed", 30, 1],
  ] as const
).map(([kind, count, voice], stretch) => ({
  kind,
  // Percentages of the full height, uneven the way speech is.
  bars: Array.from({ length: count }, (_, i) => {
    const wobble = Math.abs(Math.sin((i + stretch * 7) * 1.7));
    const swell = 0.55 + 0.45 * Math.abs(Math.sin((i + stretch * 3) * 0.37));
    return Math.round(7 + 93 * voice * swell * (0.25 + 0.75 * wobble));
  }),
}));

const BEFORE = STRETCHES.map((_, i) =>
  STRETCHES.slice(0, i).reduce((sum, { bars }) => sum + bars.length, 0),
);

/** How each kind is marked when it isn't the selected one: proofreader's marks. */
const MARKS: Record<Kind, string> = {
  filler: "line-through decoration-coral decoration-[0.14em]",
  pause:
    "underline decoration-coral decoration-[0.16em] underline-offset-[0.2em]",
  // Set tight, as it was said.
  rushed:
    "tracking-[-0.055em] underline decoration-coral decoration-wavy decoration-[0.07em] underline-offset-[0.22em]",
};

const noteId = (kind: Kind) => `take-note-${kind}`;

/** An invented take with Spark's notes on it. There is no audio behind it. */
export function MarkedTake() {
  const [selected, setSelected] = useState<Kind>("filler");

  const mark = (kind: Kind, words: string) => {
    const on = selected === kind;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      setSelected(kind);
    };
    return (
      // A span, not a button: a button can't break across lines.
      <span
        role="button"
        tabIndex={0}
        aria-pressed={on}
        aria-describedby={noteId(kind)}
        data-mark={kind}
        onClick={() => setSelected(kind)}
        onKeyDown={onKeyDown}
        className={cx(
          "take-mark cursor-pointer rounded-md box-decoration-clone px-1.5 py-2 ease-out",
          "transition-[background-color,color]",
          on ? "bg-coral text-oncoral" : cx("hover:bg-onblock/15", MARKS[kind]),
          kind === "rushed" && "tracking-[-0.055em]",
        )}
      >
        {words}
      </span>
    );
  };

  return (
    <section
      aria-labelledby="example-label"
      data-surface="block"
      className="flex flex-col gap-6 rounded-xl bg-block px-5 py-6 text-onblock sm:px-8 sm:py-8 lg:gap-8 lg:px-12 lg:py-10"
    >
      <Waveform selected={selected} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-10 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex flex-col justify-between gap-6">
          <p className="font-display text-take font-semibold text-pretty">
            {mark("filler", "So, um,")} every quarter we lose about a day a week
            to {mark("pause", "hand-built reports.")}
            <span
              aria-hidden="true"
              className="mx-[0.3em] font-normal text-coral"
            >
              {"//"}
            </span>
            {/* On a wide screen the rushed line gets a line of its own. */}
            <br className="max-lg:hidden" />
            {mark("rushed", "That is the problem I want to fix.")}
          </p>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 id="example-label" className="text-lg">
              An example
            </h2>
            <p className="text-sm">Select a highlight to see its note.</p>
          </div>
        </div>
        <ul className="flex flex-col gap-3">
          {NOTES.map(({ kind, title, body }, i) => {
            const on = selected === kind;
            return (
              <li
                key={kind}
                id={noteId(kind)}
                data-note={kind}
                data-selected={on || undefined}
                style={{ animationDelay: `${950 + i * 250}ms` }}
                className={cx(
                  "take-note rounded-lg border-2 px-4 py-3 text-sm ease-out xl:text-base",
                  "transition-[background-color,color,border-color,translate]",
                  on
                    ? "border-onblock bg-onblock text-block lg:-translate-x-3"
                    : "border-onblock/25",
                )}
              >
                <p className="font-display text-lg font-extrabold">{title}</p>
                <p>{body}</p>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function Waveform({ selected }: { selected: Kind }) {
  return (
    <div aria-hidden="true" className="flex h-16 gap-px sm:gap-0.5 lg:h-24">
      {STRETCHES.map(({ kind, bars }, stretch) => {
        const on = kind === selected;
        return (
          <div
            key={stretch}
            style={{ flexGrow: bars.length }}
            className={cx(
              "flex basis-0 items-center gap-px rounded-md px-px ease-out transition-[background-color] sm:gap-[3px]",
              on && "bg-onblock/15",
            )}
          >
            {bars.map((height, i) => (
              <i
                key={i}
                data-bar={kind ?? "speech"}
                data-selected={on || undefined}
                style={{
                  height: `${height}%`,
                  animationDelay: `${(BEFORE[stretch] + i) * 8}ms`,
                }}
                className={cx(
                  "take-bar min-w-0 flex-1 rounded-full ease-out transition-[background-color]",
                  on ? "bg-coral" : "bg-onblock/60",
                )}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}
