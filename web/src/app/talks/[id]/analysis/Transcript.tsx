import { findFillers } from "@/analysis/fillers";
import type { Word } from "@/analysis/types";
import { cx } from "@/components/ui/cx";
import { transcriptLines } from "./format";
import { MomentChip } from "./moments";

export function Transcript({ words }: { words: Word[] }) {
  const { indices } = findFillers(words);
  const fillers = new Set([...indices].map((i) => words[i]));
  return (
    <details className="rounded-lg bg-surf px-5">
      <summary className="flex min-h-control-md cursor-pointer items-center rounded-md font-display text-xl font-extrabold">
        Transcript
      </summary>
      <p className="pb-3 text-sm text-muted">
        Written by a machine, so expect the odd slip. Filler words are
        underlined.
      </p>
      <ol className="flex flex-col gap-3 pb-5">
        {transcriptLines(words).map((line) => (
          <li key={line.startMs} className="flex items-start gap-3">
            <MomentChip moment={line} className="shrink-0" />
            <p className="max-w-prose min-w-0 pt-2.5 wrap-anywhere">
              {line.words.map((word, i) => (
                <span key={i}>
                  <span
                    className={cx(
                      fillers.has(word) &&
                        "underline decoration-wavy underline-offset-4",
                    )}
                  >
                    {word.text}
                  </span>{" "}
                </span>
              ))}
            </p>
          </li>
        ))}
      </ol>
    </details>
  );
}
