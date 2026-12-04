"use client";

import { useEffect, useId, useState } from "react";
import { cx } from "@/components/ui/cx";
import { clockSeconds } from "@/talks/time";
import { useToday } from "@/talks/use-today";
import { PANEL, PANEL_HEADING } from "./panel";
import { lastSevenDays, type Day, type TimedTake } from "./summary";

const plural = (count: number, one: string) => (count === 1 ? one : `${one}s`);

function minutes(ms: number) {
  const whole = Math.round(ms / 60_000);
  return whole === 0 && ms > 0 ? "<1" : String(whole);
}

/** Takes and time spoken over the viewer's last seven days. */
export function WeekCard({ takes }: { takes: TimedTake[] }) {
  const today = useToday();
  const headingId = useId();
  const days = today ? lastSevenDays(takes, today) : null;
  const count = days?.reduce((sum, day) => sum + day.count, 0);
  const ms = days?.reduce((sum, day) => sum + day.ms, 0) ?? 0;
  const spoken = days ? minutes(ms) : "–";

  return (
    <section aria-labelledby={headingId} className={cx(PANEL, "gap-4")}>
      <h2 id={headingId} className={PANEL_HEADING}>
        Last 7 days
      </h2>
      <dl className="flex gap-8">
        <Stat value={count ?? "–"} label={plural(count ?? 0, "take")} />
        <Stat
          value={spoken}
          label={`${spoken === "1" ? "minute" : "minutes"} spoken`}
        />
      </dl>
      <div className="mt-auto flex min-h-36 flex-col justify-end">
        {days &&
          (count === 0 ? (
            <p className="grid flex-1 place-items-center rounded-md border-2 border-dashed border-line p-4 text-center text-sm text-muted">
              Record a take to see your week here.
            </p>
          ) : (
            <Bars days={days} />
          ))}
      </div>
    </section>
  );
}

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-display text-3xl font-extrabold">{value}</dd>
    </div>
  );
}

/**
 * Takes per day, one bar each, with the count on top in place of an axis. Each
 * day also says itself in text, and shows that in a tooltip on hover or focus:
 * one at a time, and until Escape.
 */
function Bars({ days }: { days: Day[] }) {
  const most = Math.max(...days.map((day) => day.count));
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  /** The day whose tooltip shows. What is pointed at comes first. */
  const shown = hovered ?? focused;

  useEffect(() => {
    if (shown === null) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setHovered(null);
      setFocused(null);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [shown]);

  return (
    <ol aria-label="Takes per day" className="grid grid-cols-7">
      {days.map(({ date, count, ms }, index) => {
        const when = date.toLocaleDateString("en-US", {
          weekday: "long",
          month: "short",
          day: "numeric",
        });
        const what =
          count === 0
            ? "no takes"
            : `${count} ${plural(count, "take")}, ${clockSeconds(Math.floor(ms / 1000))} spoken`;
        const latest = index === days.length - 1;
        return (
          <li
            key={date.toDateString()}
            tabIndex={0}
            onPointerEnter={() => setHovered(index)}
            onPointerLeave={() => setHovered(null)}
            onFocus={() => setFocused(index)}
            onBlur={() => setFocused(null)}
            className="relative flex flex-col items-center gap-1 rounded-sm hover:bg-bg focus-visible:bg-bg"
          >
            <span className="sr-only">{`${when}: ${what}`}</span>
            <span
              aria-hidden="true"
              className="flex h-28 w-full flex-col items-center justify-end gap-1 border-b-2 border-line px-1"
            >
              {count > 0 && (
                <>
                  <span className="text-xs font-semibold tabular-nums">
                    {count}
                  </span>
                  <span
                    className="w-full max-w-6 rounded-t-sm bg-control"
                    // The tallest bar leaves room for its count.
                    style={{ height: `${(count / most) * 5}rem` }}
                  />
                </>
              )}
            </span>
            <span
              aria-hidden="true"
              className={cx("text-xs", latest ? "font-bold" : "text-muted")}
            >
              {date.toLocaleDateString("en-US", { weekday: "short" })}
            </span>
            {shown === index && (
              <span
                aria-hidden="true"
                className={cx(
                  "pointer-events-none absolute bottom-full z-10 mb-1 w-max max-w-44 rounded-md bg-block px-3 py-2 text-xs text-onblock",
                  // Kept inside the card at either end of the week.
                  index < 2
                    ? "left-0"
                    : index > 4
                      ? "right-0"
                      : "left-1/2 -translate-x-1/2",
                )}
              >
                <strong className="block">{when}</strong>
                {what}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
