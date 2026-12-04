import { describe, expect, it } from "vitest";
import { formatTalkCountdown, parseCalendarDate } from "./countdown";

const today = new Date(2026, 11, 2, 23, 30);
const on = (date: string) =>
  formatTalkCountdown(parseCalendarDate(date), today);

describe("formatTalkCountdown", () => {
  it.each([
    ["2026-12-11", "in 9 days"],
    ["2026-12-02", "today"],
    ["2026-12-03", "tomorrow"],
    ["2026-12-01", "yesterday"],
    ["2026-11-29", "3 days ago"],
    ["2027-12-02", "in 365 days"],
  ])("describes %s as %s", (date, expected) => {
    expect(on(date)).toBe(expected);
  });

  it("counts calendar days across a clock change", () => {
    expect(
      formatTalkCountdown(
        parseCalendarDate("2027-03-20"),
        new Date(2027, 2, 6, 0, 15),
      ),
    ).toBe("in 14 days");
  });

  it("reads a stored date as that day in the viewer's own calendar", () => {
    const date = parseCalendarDate("2026-12-11");
    expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([
      2026, 11, 11,
    ]);
  });
});
