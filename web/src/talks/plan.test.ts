import { describe, expect, it } from "vitest";
import { planDays } from "./plan";

const day = (d: number) => new Date(2026, 11, d);
const at = (d: number) => new Date(2026, 11, d, 18).toISOString();

const plan = (
  daysAway: number,
  extra: Partial<Parameters<typeof planDays>[0]> = {},
) =>
  planDays({
    today: day(1),
    talkDate: day(1 + daysAway),
    takes: [{ createdAt: new Date(2026, 10, 20).toISOString() }],
    latestFixTitles: ["End on the ask", "Slow down"],
    hasQa: true,
    ...extra,
  });
const kinds = (daysAway: number, extra = {}) =>
  plan(daysAway, extra).map((one) => one.kind);

describe("planDays", () => {
  it("plans nothing for a talk already given", () => {
    expect(plan(-1)).toEqual([]);
  });

  it("only warms up on talk day", () => {
    expect(plan(0)).toMatchObject([{ date: "2026-12-01", kind: "warmup" }]);
  });

  it.each([
    [1, ["timed", "warmup"]],
    [2, ["qa", "timed", "warmup"]],
    [3, ["section", "qa", "timed", "warmup"]],
  ])("makes sense with %i days left", (away, expected) => {
    expect(kinds(away)).toEqual(expected);
  });

  it("runs against the clock instead when there are no questions", () => {
    expect(kinds(2, { hasQa: false })).toEqual(["timed", "timed", "warmup"]);
  });

  it("takes the fixes in turn over the middle days", () => {
    expect(plan(5).slice(0, 3)).toMatchObject([
      { title: "Work on: End on the ask" },
      { title: "Work on: Slow down" },
      { title: "Work on: End on the ask" },
    ]);
  });

  it("still plans section work without fixes", () => {
    expect(plan(3, { latestFixTitles: [] })[0]!.title).toBe(
      "Work on your weakest part",
    );
  });

  it("shows the next 7 days and talk day of a long runway, with rest days", () => {
    const days = plan(30);
    expect(days.at(-1)).toMatchObject({ date: "2026-12-31", kind: "warmup" });
    const before = days.slice(0, -1);
    expect(before.every((one) => one.date <= "2026-12-07")).toBe(true);
    expect(before.length).toBeLessThan(7);
    expect(new Set(before.map((one) => one.kind))).toEqual(
      new Set(["run", "fix"]),
    );
    expect(new Set(days.map((one) => one.date)).size).toBe(days.length);
  });

  it("starts with a full run when there is no take yet", () => {
    expect(kinds(5, { takes: [] })[0]).toBe("run");
    // Recording it marks it done rather than changing the task.
    expect(plan(5, { takes: [{ createdAt: at(1) }] })[0]).toMatchObject({
      kind: "run",
      done: true,
    });
  });

  it("marks a day done only for a full take recorded that day", () => {
    const done = (takes: { createdAt: string; practice?: boolean }[]) =>
      plan(2, { takes }).map((one) => one.done);
    expect(done([{ createdAt: at(1) }])).toEqual([true, false, false]);
    expect(done([{ createdAt: at(1), practice: true }])[0]).toBe(false);
    expect(done([{ createdAt: new Date(2026, 10, 30).toISOString() }])[0]).toBe(
      false,
    );
  });
});
