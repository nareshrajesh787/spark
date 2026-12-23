import { describe, expect, it } from "vitest";
import { goodAcoustics, goodMeasures } from "@/analysis/testing";
import type { Judgment } from "@/analysis/judgments";
import { toPoint } from "./points";

const judged = (name: "Content" | "Organization" | "Delivery", level = 4) => ({
  name,
  level: level as 4,
  evidence: "",
  moments: [],
});
const judgment: Judgment = {
  rubricVersion: "x",
  dimensions: [judged("Content"), judged("Organization"), judged("Delivery")],
};
const talk = {
  type: "presentation" as const,
  title: "",
  description: "",
  audience: "",
  script: "",
  goals: [],
  timeLimitMinSec: null,
  timeLimitMaxSec: null,
  talkDate: null,
};
const of = (change: object = {}) =>
  toPoint({
    createdAt: new Date("2026-12-01T00:00:00Z"),
    talk,
    judgment,
    measures: goodMeasures(),
    acoustics: goodAcoustics(),
    ...change,
  }).scores;

describe("toPoint", () => {
  it("takes the three levels and a score for each delivery skill", () => {
    expect(of()).toEqual({
      content: 4,
      organization: 4,
      delivery: 4,
      pace: 5,
      paceVariation: 3,
      pausing: 5,
      fillers: 5,
      pitch: 5,
      energy: 5,
    });
  });

  it("scores timing for a talk that has a time limit", () => {
    const limited = (overByMs: number) =>
      of({
        measures: goodMeasures({
          timeLimit: overByMs ? "over" : "within",
          overByMs,
        }),
      }).timing;
    expect(of()).not.toHaveProperty("timing");
    expect(limited(0)).toBe(5);
    expect(limited(1_000)).toBe(5);
    expect(limited(10_000)).toBe(3);
    expect(limited(600_000)).toBe(1);
    expect(of({ measures: goodMeasures({ timeLimit: "under" }) }).timing).toBe(
      3,
    );
  });

  it("leaves an answer to a question untimed", () => {
    const scores = of({
      talk: { ...talk, practice: true },
      measures: goodMeasures({ timeLimit: "under" }),
    });
    expect(scores).not.toHaveProperty("timing");
  });

  it("counts an answer to a question for delivery only", () => {
    const scores = of({ talk: { ...talk, practice: true } });
    expect(scores).not.toHaveProperty("content");
    expect(scores).not.toHaveProperty("organization");
    expect(scores.delivery).toBe(4);
    expect(scores.pace).toBe(5);
  });

  it("scores each skill against the norms of the talk's type", () => {
    const scores = of({
      measures: goodMeasures({
        speakingWpm: 220,
        fillers: Array.from({ length: 5 }, (_, i) => ({
          startMs: i * 1000,
          endMs: i * 1000 + 200,
          text: "um",
        })),
        pauses: [],
      }),
      acoustics: goodAcoustics({ pitch: { rangeSemitones: 3 } }),
    });
    expect(scores.pace).toBe(1);
    expect(scores.fillers).toBe(3);
    expect(scores.pausing).toBe(3);
    expect(scores.pitch).toBe(3);
    expect(scores.energy).toBe(5);
  });

  it("scores a varied pace high, and leaves unread things unscored", () => {
    const paceWindows = [120, 160, 130, 165].map((wpm, i) => ({
      startMs: i * 15_000,
      endMs: (i + 1) * 15_000,
      wpm,
    }));
    expect(of({ measures: goodMeasures({ paceWindows }) }).paceVariation).toBe(
      5,
    );
    const short = of({
      measures: goodMeasures({ paceWindows: paceWindows.slice(0, 2) }),
      acoustics: goodAcoustics({ pitch: { medianHz: 0 } }),
    });
    expect(short).not.toHaveProperty("paceVariation");
    expect(short).not.toHaveProperty("pitch");
  });
});
