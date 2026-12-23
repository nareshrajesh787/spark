// The weekly habit, worked out from the sessions on record. Safe to import from
// client code, which knows the viewer's calendar.

export const DEFAULT_GOAL = 3;
/** A session shorter than this doesn't count. */
export const COUNTED_MS = 30_000;
/** A freeze is earned for each this many weeks met. */
export const WEEKS_PER_FREEZE = 4;
export const MAX_FREEZES = 2;

export type HabitRecords = {
  sessions: { at: string; durationMs: number }[];
  /** Each time the goal was set, oldest first. */
  goals: { at: string; goal: number }[];
};

export type Habit = {
  goal: number;
  /** Which days of this week were practised, Monday first. */
  days: boolean[];
  /** How many of them. */
  done: number;
  /** Which of `days` today is. */
  today: number;
  /** Consecutive weeks meeting the goal, this one only once it has. */
  streak: number;
  /** Missed weeks that can still be covered. */
  freezes: number;
};

/** Counts calendar days, so that clock changes don't move it. */
const dayNumber = (date: Date) =>
  Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000,
  );

/** Weeks begin on Monday. Day 0 was a Thursday. */
const weekOf = (day: number) => Math.floor((day + 3) / 7);
const weekdayOf = (day: number) => (day + 3) % 7;

export function computeHabit(
  { sessions, goals }: HabitRecords,
  now: Date,
): Habit {
  const today = dayNumber(now);
  const current = weekOf(today);
  /** The practised days of each week. */
  const weeks = new Map<number, Set<number>>();
  for (const { at, durationMs } of sessions) {
    if (durationMs < COUNTED_MS) continue;
    const day = dayNumber(new Date(at));
    const week = weeks.get(weekOf(day)) ?? new Set<number>();
    weeks.set(weekOf(day), week.add(weekdayOf(day)));
  }
  // The goal as it stood when the week ended, so a change never rewrites one.
  const changes = goals.map(({ at, goal }) => ({
    week: weekOf(dayNumber(new Date(at))),
    goal,
  }));
  const goalIn = (week: number) =>
    changes.findLast((change) => change.week <= week)?.goal ?? DEFAULT_GOAL;

  let streak = 0;
  let freezes = 0;
  let met = 0;
  for (let week = Math.min(current, ...weeks.keys()); week <= current; week++) {
    if ((weeks.get(week)?.size ?? 0) >= goalIn(week)) {
      streak++;
      met++;
      if (met % WEEKS_PER_FREEZE === 0) {
        freezes = Math.min(MAX_FREEZES, freezes + 1);
      }
    } else if (week < current) {
      // A freeze is spent only where there is a streak to keep.
      if (streak > 0 && freezes > 0) freezes--;
      else streak = 0;
    }
  }

  const practised = weeks.get(current);
  return {
    goal: goalIn(current),
    days: Array.from({ length: 7 }, (_, day) => practised?.has(day) ?? false),
    done: practised?.size ?? 0,
    today: weekdayOf(today),
    streak,
    freezes,
  };
}
