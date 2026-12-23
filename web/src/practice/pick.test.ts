import { describe, expect, it } from "vitest";
import type { Point } from "@/profile/profile";
import { pickSession } from "./pick";

const today = new Date(2026, 11, 22, 9);
const later = (days: number) => new Date(2026, 11, 22 + days, 9);
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour);
const weak = (date: Date, scores: Point["scores"]): Point => ({
  at: date.toISOString(),
  scores,
});

describe("pickSession", () => {
  it("is the same all day, whatever is recorded during it", () => {
    const before = [weak(at(20), { fillers: 1 })];
    const first = pickSession(before, today);
    const evening = pickSession(
      [weak(at(22, 10), { pitch: 1 }), ...before],
      new Date(2026, 11, 22, 23, 59),
    );
    expect(evening).toEqual(first);
  });

  it("changes format from one day to the next", () => {
    for (let day = 0; day < 8; day++) {
      expect(pickSession([], later(day)).format).not.toBe(
        pickSession([], later(day + 1)).format,
      );
    }
  });

  it("drills the current focus, taking turns between two", () => {
    const points = [weak(at(1), { fillers: 2, pitch: 2, pace: 5 })];
    const areas = new Set<string>();
    for (let day = 0; day < 16; day++) {
      const picked = pickSession(points, later(day));
      if (picked.format === "drill") areas.add(picked.area!);
    }
    expect([...areas].sort()).toEqual(["fillers", "pitch"]);
  });

  it("gives the format asked for, with the focus still behind a drill", () => {
    const points = [weak(at(1), { energy: 1 })];
    for (const format of ["impromptu", "prepared", "drill"] as const) {
      expect(pickSession(points, today, format).format).toBe(format);
    }
    expect(pickSession(points, today, "drill").area).toBe("energy");
  });

  it("goes round the prompts over the days", () => {
    const ids = new Set(
      Array.from(
        { length: 10 },
        (_, day) => pickSession([], later(day), "impromptu").id,
      ),
    );
    expect(ids.size).toBe(10);
  });
});
