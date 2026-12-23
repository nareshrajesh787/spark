// @vitest-environment node
import { describe, expect, it } from "vitest";
import { goodAcoustics, goodMeasures } from "@/analysis/testing";
import type { TalkSnapshot } from "@/db/schema";
import { bridgeFrom } from "./bridge";
import { findPrompt } from "./library";

const talk: TalkSnapshot = {
  type: "presentation",
  title: "Rivers",
  description: "",
  audience: "",
  script: "",
  goals: [],
  timeLimitMinSec: null,
  timeLimitMaxSec: null,
  talkDate: null,
};

const judgment = (content: 1 | 5, organization: 1 | 5) => ({
  rubricVersion: "v",
  dimensions: [
    { name: "Content" as const, level: content, evidence: "x", moments: [] },
    {
      name: "Organization" as const,
      level: organization,
      evidence: "x",
      moments: [],
    },
  ],
});

const take = (change: Partial<Parameters<typeof bridgeFrom>[0]> = {}) => ({
  talk,
  judgment: judgment(5, 5),
  measures: goodMeasures({ paceWindows: [] }),
  acoustics: goodAcoustics(),
  ...change,
});

describe("bridgeFrom", () => {
  it("names a rushed opening, and sends it to the pace drill", () => {
    const bridge = bridgeFrom(
      take({
        measures: goodMeasures({
          paceWindows: [
            { startMs: 0, endMs: 15_000, wpm: 200 },
            { startMs: 15_000, endMs: 30_000, wpm: 190 },
            { startMs: 30_000, endMs: 45_000, wpm: 140 },
          ],
        }),
      }),
    )!;

    expect(bridge.line).toBe("you rush openings");
    expect(findPrompt(bridge.drillId)).toMatchObject({
      format: "drill",
      area: "pace",
    });
  });

  it("otherwise picks a drill for what most needs work", () => {
    const fillers = Array.from({ length: 9 }, (_, i) => ({
      startMs: 40_000 + i * 800,
      endMs: 40_300 + i * 800,
      text: "um",
    }));
    const bridge = bridgeFrom(
      take({
        measures: goodMeasures({
          paceWindows: [],
          fillers,
          fillersPerMinute: 9,
        }),
      }),
    )!;

    expect(bridge.line).toBe("you lean on filler words");
    expect(findPrompt(bridge.drillId)?.area).toBe("fillers");
  });

  it("goes by what was judged too", () => {
    const bridge = bridgeFrom(take({ judgment: judgment(5, 1) }))!;
    expect(findPrompt(bridge.drillId)?.area).toBe("organization");
  });

  it("says nothing where nothing stands out", () => {
    expect(bridgeFrom(take())).toBeNull();
  });
});
