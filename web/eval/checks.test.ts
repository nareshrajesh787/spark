// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Judgment } from "@/analysis/judgments";
import type { Level } from "@/analysis/rubrics";
import { goodAcoustics, goodMeasures } from "@/analysis/testing";
import { consistency } from "./consistency";
import { contrast } from "./contrast";
import { compareFeatures } from "./features";
import { parseManifest } from "./manifest";

const judged = (c: Level, o: Level, d: Level): Judgment => ({
  rubricVersion: "v",
  dimensions: (
    [
      ["Content", c],
      ["Organization", o],
      ["Delivery", d],
    ] as const
  ).map(([name, level]) => ({ name, level, evidence: "e", moments: [] })),
});

describe("consistency", () => {
  it("passes levels within one of each other, per dimension", () => {
    const result = consistency([
      judged(3, 2, 4),
      judged(4, 4, 4),
      judged(3, 3, 4),
    ]);
    expect(result).toEqual([
      { dimension: "Content", levels: [3, 4, 3], spread: 1, ok: true },
      { dimension: "Organization", levels: [2, 4, 3], spread: 2, ok: false },
      { dimension: "Delivery", levels: [4, 4, 4], spread: 0, ok: true },
    ]);
  });
});

describe("contrast pairs", () => {
  const takes = new Map([
    ["good", [judged(4, 3, 5), judged(5, 3, 5), judged(4, 3, 5)]],
    ["weak", [judged(2, 3, 2), judged(2, 3, 2), judged(5, 3, 2)]],
  ]);
  const pair = { better: "good", worse: "weak" };

  it("ranks on the named dimension by the middle level", () => {
    expect(contrast([{ ...pair, dimension: "Content" }], takes)).toEqual([
      {
        ...pair,
        dimension: "Content",
        betterLevel: 4,
        worseLevel: 2,
        ok: true,
      },
    ]);
  });

  it("counts a tie as wrong", () => {
    const [row] = contrast([{ ...pair, dimension: "Organization" }], takes);
    expect(row!.ok).toBe(false);
  });

  it("fails a pair with a take that wasn't judged", () => {
    const [row] = contrast(
      [{ better: "good", worse: "gone", dimension: "Delivery" }],
      takes,
    );
    expect(row).toMatchObject({ worseLevel: null, ok: false });
  });
});

describe("measured features against hand annotations", () => {
  const measures = goodMeasures({
    wordCount: 145,
    speakingWpm: 145,
    fillers: [{ startMs: 0, endMs: 200, text: "um" }],
  });

  it("passes values within tolerance and fails those outside it", () => {
    const rows = compareFeatures(
      {
        durationMs: 60_400,
        wordCount: 150,
        speakingWpm: 170,
        fillers: 2,
        pauses: 8,
        medianHz: 190,
        rangeSemitones: 8.4,
      },
      measures,
      goodAcoustics(),
    );
    expect(Object.fromEntries(rows.map((r) => [r.feature, r.ok]))).toEqual({
      durationMs: true,
      wordCount: true,
      speakingWpm: false,
      fillers: true,
      pauses: false,
      medianHz: true,
      rangeSemitones: true,
    });
  });

  it("compares only what was annotated", () => {
    expect(compareFeatures({ fillers: 1 }, measures, goodAcoustics())).toEqual([
      { feature: "fillers", expected: 1, measured: 1, ok: true },
    ]);
  });
});

describe("the manifest", () => {
  const take = { id: "a", file: "a.mp3", type: "presentation" };

  it("fills in what a take leaves out", () => {
    expect(parseManifest({ takes: [take] })).toMatchObject({
      takes: [{ script: "", goals: [], timeLimitMaxSec: null }],
      pairs: [],
    });
  });

  it.each([
    ["no takes", { takes: [] }],
    ["a repeated id", { takes: [take, take] }],
    [
      "a pair naming an unknown take",
      {
        takes: [take],
        pairs: [{ better: "a", worse: "b", dimension: "Content" }],
      },
    ],
    [
      "a file outside the audio folder",
      { takes: [{ ...take, file: "../a.mp3" }] },
    ],
    ["an absolute file", { takes: [{ ...take, file: "/etc/passwd" }] }],
  ])("refuses %s", (_, manifest) => {
    expect(() => parseManifest(manifest)).toThrow();
  });
});
