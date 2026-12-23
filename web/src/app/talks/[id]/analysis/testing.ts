// An analysis made up for tests of the feedback screens. Tests only.
import { goodAcoustics, goodMeasures } from "@/analysis/testing";
import type { Word } from "@/analysis/types";
import type { AnalysisData } from "./types";

const said = (text: string, startMs: number): Word[] =>
  text.split(" ").map((word, i) => ({
    text: word,
    startMs: startMs + i * 400,
    endMs: startMs + i * 400 + 300,
    confidence: 0.9,
  }));

export const finished = (change: Partial<AnalysisData> = {}): AnalysisData => ({
  takeId: "a",
  status: "done",
  errorCode: null,
  retryAfter: null,
  canRetry: false,
  fixRatings: {},
  practise: null,
  talk: {
    type: "pitch",
    title: "Q3 product pitch",
    description: "",
    audience: "Leadership team",
    script: "Rivers matter.\n\nBanks hold them.\n\nSo fund the banks.",
    goals: [],
    timeLimitMinSec: null,
    timeLimitMaxSec: 50,
    talkDate: null,
  },
  transcript: {
    language: "en",
    words: [...said("Rivers um matter.", 1000), ...said("Banks hold.", 20_000)],
  },
  acoustics: goodAcoustics(),
  measures: goodMeasures({
    speakingWpm: 192,
    paceWindows: [
      { startMs: 0, endMs: 30_000, wpm: 150 },
      { startMs: 30_000, endMs: 60_000, wpm: 210 },
    ],
    pauses: [
      { startMs: 8_000, endMs: 8_600, placement: "between-sentences" },
      { startMs: 33_000, endMs: 34_400, placement: "mid-phrase" },
    ],
    fillers: [{ startMs: 1_400, endMs: 1_700, text: "um" }],
    fillersPerMinute: 1,
    timeLimit: "over",
    overByMs: 10_000,
  }),
  alignment: {
    coverage: 0.62,
    sections: [
      {
        index: 0,
        text: "Rivers matter.",
        covered: 1,
        span: { startMs: 1000, endMs: 2100 },
      },
      {
        index: 1,
        text: "Banks hold them.",
        covered: 0.5,
        span: { startMs: 20_000, endMs: 20_700 },
      },
      { index: 2, text: "So fund the banks.", covered: 0, span: null },
    ],
  },
  judgment: {
    rubricVersion: "test",
    dimensions: [
      {
        name: "Content",
        level: 3,
        evidence: "The problem is clear.",
        moments: [{ startMs: 5_000, endMs: 12_000 }],
      },
      {
        name: "Organization",
        level: 4,
        evidence: "You built to the point.",
        moments: [{ startMs: 20_000, endMs: 26_000 }],
      },
      {
        name: "Delivery",
        level: 2,
        evidence: "You rushed the end.",
        moments: [{ startMs: 30_000, endMs: 60_000 }],
      },
    ],
  },
  coaching: {
    fixes: [
      {
        title: "End on the ask",
        why: "The leadership team needs to know what you want.",
        how: "Say the number, then stop.",
        moment: { startMs: 40_000, endMs: 52_000 },
      },
    ],
    strengths: [
      {
        text: "Your first line landed.",
        moment: { startMs: 1_000, endMs: 4_000 },
      },
      {
        text: "You paused after the problem.",
        moment: { startMs: 8_000, endMs: 10_000 },
      },
    ],
    otherIssues: ["The middle repeats itself."],
  },
  rubricVersion: "test",
  speechModel: "fake",
  languageModel: "fake",
  updatedAt: "2026-12-02T14:00:00.000Z",
  previous: null,
  ...change,
});

/** A run that has got no further than `change` says. */
export const underWay = (change: Partial<AnalysisData> = {}): AnalysisData =>
  finished({
    status: "queued",
    transcript: null,
    acoustics: null,
    measures: null,
    alignment: null,
    judgment: null,
    coaching: null,
    ...change,
  });
