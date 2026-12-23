import { describe, expect, it } from "vitest";
import { talkInputSchema } from "@/talks/schema";
import { sample } from "./report";

describe("the sample report", () => {
  const { measures, alignment, coaching, judgment, talk, transcript } = sample;
  const moments = [
    ...coaching!.fixes.map((fix) => fix.moment),
    ...coaching!.strengths.map((strength) => strength.moment),
    ...judgment!.dimensions.flatMap((dimension) => dimension.moments),
  ];

  it("is a finished report on a talk that could be set up", () => {
    expect(sample.status).toBe("done");
    expect(
      talkInputSchema.safeParse({
        ...talk,
        hasQa: true,
      }).success,
    ).toBe(true);
    expect(coaching!.fixes.length).toBeGreaterThan(0);
    expect(judgment!.dimensions.map((d) => d.name)).toEqual([
      "Content",
      "Organization",
      "Delivery",
    ]);
  });

  it("points only at moments inside the take", () => {
    for (const { startMs, endMs } of moments) {
      expect(startMs).toBeGreaterThanOrEqual(0);
      expect(endMs).toBeGreaterThan(startMs);
      expect(endMs).toBeLessThanOrEqual(measures!.durationMs);
    }
    const words = transcript!.words;
    for (let i = 1; i < words.length; i++) {
      expect(words[i]!.startMs).toBeGreaterThanOrEqual(words[i - 1]!.endMs);
    }
    expect(words.at(-1)!.endMs).toBeLessThanOrEqual(measures!.durationMs);
  });

  it("has something of every kind to show", () => {
    expect(measures!.fillers.length).toBeGreaterThan(1);
    expect(measures!.pauses.some((p) => p.placement === "mid-phrase")).toBe(
      true,
    );
    expect(measures!.paceWindows.some((w) => w.wpm > 170)).toBe(true);
    expect(alignment!.coverage).toBeGreaterThan(0.5);
    expect(alignment!.coverage).toBeLessThan(1);
    expect(alignment!.sections.some((s) => s.span === null)).toBe(true);
  });
});
