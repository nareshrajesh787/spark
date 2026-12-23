import type { Judgment } from "@/analysis/judgments";
import type { Previous } from "@/analysis/repo";
import { DIMENSIONS, LEVEL_LABELS } from "@/analysis/rubrics";
import { cx } from "@/components/ui/cx";
import { ArrowDownIcon, ArrowUpIcon, EqualsIcon } from "@/components/ui/icons";
import { changeText, distinctStarts } from "./format";
import { MomentChip } from "./moments";

const CHANGE_ICONS = {
  up: ArrowUpIcon,
  same: EqualsIcon,
  down: ArrowDownIcon,
};

/** The three dimensions on the shared scale. There is no total. */
export function Levels({
  judgment,
  previous = null,
}: {
  judgment: Judgment;
  previous?: Previous | null;
}) {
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
            {previous?.levels[name] !== undefined && (
              <Change
                {...changeText(previous.levels[name], level, previous.takeName)}
              />
            )}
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

/** Text and an icon both say it, so colour is never all there is. */
export function Change({
  direction,
  text,
}: {
  direction: keyof typeof CHANGE_ICONS;
  text: string;
}) {
  const Arrow = CHANGE_ICONS[direction];
  return (
    <p className="flex items-center gap-1.5 text-sm font-semibold">
      <Arrow />
      {text}
    </p>
  );
}
