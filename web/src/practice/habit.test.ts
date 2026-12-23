import { describe, expect, it } from "vitest";
import { computeHabit, type HabitRecords } from "./habit";

/** Noon on a day of December 2026 or later; the 7th is a Monday. */
const day = (n: number) => new Date(2026, 11, n, 12);
const sessions = (...days: number[]) =>
  days.map((n) => ({ at: day(n).toISOString(), durationMs: 60_000 }));
/** Three days of the week beginning `weeks` after 7 December. */
const full = (week: number) =>
  [0, 1, 2].map((n) => 7 + week * 7 + n) as number[];
const habit = (
  days: number[],
  now: number,
  goals: HabitRecords["goals"] = [],
) => computeHabit({ sessions: sessions(...days), goals }, day(now));

describe("computeHabit", () => {
  it("counts this week's practised days, Monday first", () => {
    // Two sessions on one day are one day.
    expect(habit([7, 7, 9], 10)).toMatchObject({
      goal: 3,
      done: 2,
      days: [true, false, true, false, false, false, false],
      today: 3,
      streak: 0,
      freezes: 0,
    });
  });

  it("leaves out sessions under 30 seconds", () => {
    const short = { at: day(7).toISOString(), durationMs: 29_999 };
    expect(computeHabit({ sessions: [short], goals: [] }, day(8)).done).toBe(0);
  });

  it("counts weeks in a row, this one only once it is met", () => {
    expect(habit([...full(0), ...full(1)], 22).streak).toBe(2);
    expect(habit([...full(0), ...full(1), ...full(2)], 23).streak).toBe(3);
  });

  it("starts again after a missed week with no freeze", () => {
    expect(habit([...full(0), ...full(2)], 24).streak).toBe(1);
  });

  it("keeps a streak over one missed week for each freeze", () => {
    const four = [0, 1, 2, 3].flatMap(full);
    // Week 4 is missed.
    expect(habit([...four, ...full(5)], 45)).toMatchObject({
      streak: 5,
      freezes: 0,
    });
    // Weeks 4 and 5 are both missed, with one freeze.
    expect(habit(four, 7 + 6 * 7).streak).toBe(0);
  });

  it("holds at most two freezes", () => {
    const twelve = Array.from({ length: 12 }, (_, week) => full(week)).flat();
    expect(habit(twelve, 7 + 11 * 7 + 3)).toMatchObject({
      streak: 12,
      freezes: 2,
    });
  });

  it("applies a new goal from the week it was set", () => {
    const goals = [{ at: day(15).toISOString(), goal: 5 }];
    expect(habit([...full(0), ...full(1)], 17, goals)).toMatchObject({
      goal: 5,
      // Last week was met as its goal then stood.
      streak: 1,
    });
  });
});
