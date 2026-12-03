import { useId } from "react";
import { readTimeSeconds, wordCount } from "@/talks/read-time";
import { clockSeconds } from "@/talks/time";
import type { TalkSummary } from "./TalkScreen";

/** The talk's script, to read from while recording. For wide windows. */
export function ScriptPanel({ talk }: { talk: TalkSummary }) {
  const headingId = useId();
  const words = wordCount(talk.script);

  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-lg bg-surf p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id={headingId} className="text-xl">
          Script
        </h2>
        {words > 0 && (
          <p className="text-sm text-muted tabular-nums">
            {words.toLocaleString("en-US")} {words === 1 ? "word" : "words"},
            about {clockSeconds(readTimeSeconds(words))} aloud
          </p>
        )}
      </div>
      {words > 0 ? (
        // Scrolls by itself, so a long script doesn't push the recorder away.
        <div
          role="region"
          aria-labelledby={headingId}
          tabIndex={0}
          className="max-h-[max(18rem,calc(100dvh-15rem))] overflow-y-auto rounded-sm"
        >
          <p className="max-w-prose text-lg leading-8 whitespace-pre-wrap wrap-anywhere">
            {talk.script}
          </p>
        </div>
      ) : (
        <p className="rounded-lg border-2 border-dashed border-line p-5 text-muted">
          No script or outline yet. You can still record: speak from memory or
          your own notes.
        </p>
      )}
    </section>
  );
}
