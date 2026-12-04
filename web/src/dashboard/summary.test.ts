// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { lastSevenDays, pickNextTalk, type TalkRow } from "./summary";
import { talkRow } from "./testing";

/** Thursday 3 December 2026, local midnight, as `useToday` gives it. */
const TODAY = new Date(2026, 11, 3);

const pick = (...rows: TalkRow[]) => pickNextTalk(rows, TODAY)?.id ?? null;

describe("pickNextTalk", () => {
  it("takes the nearest talk dated ahead", () => {
    expect(
      pick(
        talkRow({ id: "far", talkDate: "2027-01-10" }),
        talkRow({ id: "near", talkDate: "2026-12-12" }),
        talkRow({ id: "undated", createdAt: "2026-12-02T10:00:00.000Z" }),
      ),
    ).toBe("near");
  });

  it("counts a talk today", () => {
    expect(
      pick(
        talkRow({ id: "tomorrow", talkDate: "2026-12-04" }),
        talkRow({ id: "today", talkDate: "2026-12-03" }),
      ),
    ).toBe("today");
  });

  it("counts a talk today at any hour", () => {
    const talks = [
      talkRow({ id: "tomorrow", talkDate: "2026-12-04" }),
      talkRow({ id: "today", talkDate: "2026-12-03" }),
    ];

    expect(pickNextTalk(talks, new Date(2026, 11, 3, 23, 59))?.id).toBe(
      "today",
    );
  });

  it("skips past dates", () => {
    expect(
      pick(
        talkRow({ id: "yesterday", talkDate: "2026-12-02" }),
        talkRow({ id: "ahead", talkDate: "2027-03-01" }),
      ),
    ).toBe("ahead");
  });

  it("falls back to the newest talk when none is dated ahead", () => {
    expect(
      pick(
        talkRow({ id: "old", createdAt: "2026-10-01T00:00:00.000Z" }),
        talkRow({
          id: "past",
          talkDate: "2026-11-01",
          createdAt: "2026-10-20T00:00:00.000Z",
        }),
        talkRow({ id: "new", createdAt: "2026-11-30T00:00:00.000Z" }),
      ),
    ).toBe("new");
  });

  it("is nothing with no talks", () => {
    expect(pick()).toBeNull();
  });
});

describe("lastSevenDays", () => {
  afterEach(() => vi.unstubAllEnvs());

  const take = (at: Date, durationMs = 1000) => ({
    createdAt: at.toISOString(),
    durationMs,
  });

  it("gives seven calendar days ending today, oldest first", () => {
    const days = lastSevenDays([], TODAY);

    expect(days.map((day) => day.date.toDateString())).toEqual([
      "Fri Nov 27 2026",
      "Sat Nov 28 2026",
      "Sun Nov 29 2026",
      "Mon Nov 30 2026",
      "Tue Dec 01 2026",
      "Wed Dec 02 2026",
      "Thu Dec 03 2026",
    ]);
    expect(days.every((day) => day.count === 0 && day.ms === 0)).toBe(true);
  });

  it.each(["Pacific/Auckland", "America/Los_Angeles"])(
    "splits days at the viewer's midnight in %s",
    (zone) => {
      vi.stubEnv("TZ", zone);
      const today = new Date(2026, 11, 3);

      const days = lastSevenDays(
        [
          take(new Date(2026, 11, 2, 23, 59, 59, 999), 2000),
          take(new Date(2026, 11, 3, 0, 0), 3000),
          take(new Date(2026, 11, 3, 23, 59), 4000),
        ],
        today,
      );

      expect(days.slice(5).map((day) => [day.count, day.ms])).toEqual([
        [1, 2000],
        [2, 7000],
      ]);
    },
  );

  it("starts at midnight six days ago, leaving the eighth day out", () => {
    const days = lastSevenDays(
      [
        take(new Date(2026, 10, 26, 23, 59, 59, 999)),
        take(new Date(2026, 10, 27, 0, 0), 5000),
        take(new Date(2026, 11, 4, 0, 0)),
      ],
      TODAY,
    );

    expect(days.map((day) => day.count)).toEqual([1, 0, 0, 0, 0, 0, 0]);
    expect(days[0]!.ms).toBe(5000);
  });

  it("keeps seven distinct days across a clock change", () => {
    vi.stubEnv("TZ", "America/New_York");

    const days = lastSevenDays([], new Date(2026, 10, 4));

    expect(days.map((day) => day.date.getDate())).toEqual([
      29, 30, 31, 1, 2, 3, 4,
    ]);
  });
});
