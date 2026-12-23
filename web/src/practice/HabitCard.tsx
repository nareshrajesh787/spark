"use client";

// The weekly goal: where this week stands, and the run of weeks behind it.
// Nothing here remarks on what was missed.
import { useId, useState } from "react";
import { cx } from "@/components/ui/cx";
import { useToday } from "@/talks/use-today";
import { setWeeklyGoal } from "./actions";
import { computeHabit, type Habit, type HabitRecords } from "./habit";

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const plural = (count: number, one: string) =>
  `${count} ${count === 1 ? one : `${one}s`}`;

export const weekLine = ({ done, goal }: Habit) =>
  done >= goal
    ? `Goal met: ${plural(done, "day")} this week.`
    : `${done} of ${plural(goal, "practice day")} this week.`;

export const streakLine = ({ streak }: Habit) =>
  streak > 0 ? `${plural(streak, "week")} in a row.` : null;

/** One mark for each day of this week, filled where it was practised. */
export function WeekDots({ habit }: { habit: Habit }) {
  return (
    <ol aria-label="This week" className="grid w-full max-w-xs grid-cols-7">
      {DAYS.map((day, index) => (
        <li key={day} className="flex flex-col items-center gap-1">
          <span
            aria-hidden="true"
            className={cx(
              "grid size-7 place-items-center rounded-full border-2 text-xs font-bold",
              habit.days[index]
                ? "border-coral bg-coral text-oncoral"
                : "border-current opacity-55",
            )}
          >
            {habit.days[index] && "✓"}
          </span>
          <span
            aria-hidden="true"
            className={cx("text-xs", index === habit.today && "font-bold")}
          >
            {day.slice(0, 2)}
          </span>
          <span className="sr-only">
            {day}: {habit.days[index] ? "practised" : "not practised"}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function HabitCard({ records }: { records: HabitRecords }) {
  const today = useToday();
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  /** Shown at once, before the server answers. */
  const [chosen, setChosen] = useState<number | null>(null);
  const habit = today ? computeHabit(records, today) : null;

  async function choose(goal: number) {
    setChosen(goal);
    setPending(true);
    setError(null);
    try {
      const result = await setWeeklyGoal(goal);
      if (result.error) {
        setError(result.error);
        setChosen(null);
      }
    } catch {
      setError("We couldn’t save your goal. Try again.");
      setChosen(null);
    }
    setPending(false);
  }

  return (
    <section
      aria-labelledby={id}
      className="flex min-w-0 flex-col gap-3 rounded-lg bg-surf p-5"
    >
      <h2 id={id} className="text-xl">
        Weekly goal
      </h2>
      {habit ? (
        <>
          <p className="font-semibold">
            {weekLine(habit)} {streakLine(habit)}
          </p>
          <WeekDots habit={habit} />
          <p className="text-sm text-muted">
            {habit.freezes > 0
              ? `${plural(habit.freezes, "freeze")} saved. Each one covers a week off.`
              : "Every four weeks you meet your goal earns a freeze, which covers a week off."}{" "}
            A session of 30 seconds or more counts.
          </p>
          <label className="flex items-center gap-3 text-sm font-semibold">
            Days a week
            <select
              value={chosen ?? habit.goal}
              disabled={pending}
              onChange={(event) => choose(Number(event.target.value))}
              className="min-h-control-sm cursor-pointer rounded-md border-2 border-control bg-surf px-3"
            >
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          {error && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {error}
            </p>
          )}
        </>
      ) : (
        <p className="text-muted">Getting your week…</p>
      )}
    </section>
  );
}
