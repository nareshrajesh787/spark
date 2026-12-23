import { describe, expect, it } from "vitest";
import { computeProfile, type Point } from "./profile";

const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}T12:00:00Z`;
const point = (n: number, scores: Point["scores"]): Point => ({
  at: day(n),
  scores,
});
const area = (points: Point[], key: string) => {
  const profile = computeProfile(points)!;
  return [...profile.dimensions, ...profile.skills].find((a) => a.key === key)!;
};

describe("computeProfile", () => {
  it("is null with nothing analysed", () => {
    expect(computeProfile([])).toBeNull();
  });

  it("weighs recent takes more, whatever order they are given in", () => {
    const newer = [point(1, { content: 1 }), point(2, { content: 5 })];
    expect(area(newer, "content").score).toBeGreaterThan(3);
    expect(area([...newer].reverse(), "content").score).toBeGreaterThan(3);
  });

  it("gives a whole level from 1 to 5 for each thing measured only", () => {
    const profile = computeProfile([point(1, { delivery: 4, fillers: 5 })])!;
    expect(profile.dimensions.map((d) => [d.key, d.level])).toEqual([
      ["delivery", 4],
    ]);
    expect(profile.skills.map((s) => [s.key, s.level])).toEqual([
      ["fillers", 5],
    ]);
  });

  it("tells the trend, and none from a single take", () => {
    expect(area([point(1, { content: 3 })], "content").trend).toBeNull();
    const of = (levels: number[]) =>
      area(
        levels.map((content, i) => point(i + 1, { content })),
        "content",
      ).trend;
    expect(of([2, 2, 4, 5])).toBe("up");
    expect(of([5, 5, 2, 1])).toBe("down");
    expect(of([3, 3, 3, 3])).toBe("same");
  });

  it("focuses on the weakest, most improvable areas, at most two", () => {
    const profile = computeProfile([
      point(1, {
        content: 4,
        organization: 4,
        delivery: 3,
        fillers: 2,
        pitch: 2,
        pace: 5,
        energy: 4,
      }),
    ])!;
    // Equal gaps: fillers are the easier habit to change. Delivery as a whole
    // is never a focus, only what makes it up.
    expect(profile.focus).toEqual(["fillers", "pitch"]);
  });

  it("leaves out a second focus that is far behind the first", () => {
    const profile = computeProfile([
      point(1, { fillers: 1, content: 4, pace: 5 }),
    ])!;
    expect(profile.focus).toEqual(["fillers"]);
  });

  it("has no focus when everything is strong", () => {
    expect(computeProfile([point(1, { content: 5, pace: 5 })])!.focus).toEqual(
      [],
    );
  });
});
