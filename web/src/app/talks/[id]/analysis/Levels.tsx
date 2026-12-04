import type { Judgment } from "@/analysis/judgments";
import { DIMENSIONS, LEVEL_LABELS } from "@/analysis/rubrics";
import { cx } from "@/components/ui/cx";
import { distinctStarts } from "./format";
import { MomentChip } from "./moments";

/** The three dimensions on the shared scale. There is no total. */
export function Levels({ judgment }: { judgment: Judgment }) {
  const dimensions = DIMENSIONS.flatMap(
    (name) => judgment.dimensions.find((d) => d.name === name) ?? [],
  );
  return (
    <section className="flex flex-col gap-4 rounded-lg bg-surf p-5">
      <h3 className="text-xl">Where you are</h3>
      <ul className="flex flex-col gap-5">
        {dimensions.map(({ name, level, evidence, moments }) => (
          <li key={name} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="font-semibold">{name}</p>
              <p className="flex items-baseline gap-2">
                <span className="font-display text-xl font-extrabold">
                  {LEVEL_LABELS[level - 1]}
                </span>{" "}
                <span className="text-xs text-muted">Level {level} of 5</span>
              </p>
            </div>
            <div aria-hidden="true" className="grid grid-cols-5 gap-1">
              {LEVEL_LABELS.map((label, i) => (
                <span
                  key={label}
                  className={cx(
                    "h-3 rounded-sm",
                    i < level ? "level-segment bg-ink" : "bg-line",
                  )}
                  style={{ animationDelay: `${i * 60}ms` }}
                />
              ))}
            </div>
            <p className="max-w-prose wrap-anywhere">{evidence}</p>
            {moments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {distinctStarts(moments).map((moment, i) => (
                  <MomentChip key={i} moment={moment} />
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
