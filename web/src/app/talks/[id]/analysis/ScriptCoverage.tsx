import type { Alignment } from "@/analysis/types";
import { Badge } from "@/components/ui/Badge";
import { clockMs, scriptState } from "./format";
import { MomentChip } from "./moments";

export const STATES = {
  said: { label: "Said", tone: "block" },
  partly: { label: "Partly said", tone: "outline" },
  missed: { label: "Not heard", tone: "accent" },
} as const;

export function ScriptCoverage({ alignment }: { alignment: Alignment }) {
  const percent = Math.round(alignment.coverage * 100);
  return (
    <section className="flex flex-col gap-4 rounded-lg bg-surf p-5">
      <h3 className="text-xl">Script coverage</h3>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-display text-4xl font-extrabold tabular-nums">
          {percent}%
        </span>{" "}
        <span className="font-semibold">of your script came through</span>
      </p>
      <ol className="flex flex-col divide-y-2 divide-line">
        {alignment.sections.map((section) => {
          const { label, tone } = STATES[scriptState(section)];
          const { span } = section;
          return (
            <li
              key={section.index}
              className="flex flex-col items-start gap-2 py-3 first:pt-0 last:pb-0"
            >
              <Badge tone={tone}>{label}</Badge>
              <p className="line-clamp-3 max-w-prose wrap-anywhere">
                {section.text}
              </p>
              {span && (
                <MomentChip
                  moment={span}
                  detail={`took ${clockMs(Math.max(1000, span.endMs - span.startMs))}`}
                />
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
