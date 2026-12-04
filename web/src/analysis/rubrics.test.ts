// @vitest-environment node
import { describe, expect, it } from "vitest";
import { defaultHasQa, TALK_TYPES } from "../talks/schema";
import { LEVEL_LABELS, PRESETS, RUBRIC_VERSION } from "./rubrics";

describe("rubric presets", () => {
  it("covers every talk type", () => {
    expect(Object.keys(PRESETS).sort()).toEqual([...TALK_TYPES].sort());
  });

  it.each(TALK_TYPES)(
    "gives %s weights, descriptors, norms and a Q&A default",
    (type) => {
      const preset = PRESETS[type];
      const weights = Object.values(preset.weights);
      expect(weights).toHaveLength(3);
      expect(weights.reduce((sum, w) => sum + w, 0)).toBeCloseTo(1);
      for (const dimension of [
        "Content",
        "Organization",
        "Delivery",
      ] as const) {
        expect(preset.descriptors[dimension]).toHaveLength(5);
      }
      expect(preset.norms.paceWpm[0]).toBeLessThan(preset.norms.paceWpm[1]);
      expect(preset.qaDefault).toBe(defaultHasQa(type));
    },
  );

  it.each(["Content", "Organization", "Delivery"] as const)(
    "describes every level of %s differently for each talk type",
    (dimension) => {
      const all = TALK_TYPES.flatMap((type) => [
        ...PRESETS[type].descriptors[dimension],
      ]);
      expect(new Set(all).size).toBe(TALK_TYPES.length * 5);
    },
  );

  it("names the five levels", () => {
    expect(LEVEL_LABELS).toEqual([
      "Getting started",
      "Developing",
      "Solid",
      "Strong",
      "Polished",
    ]);
  });

  it("is versioned", () => {
    expect(RUBRIC_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
  });
});
