// Takes made up for tests of judging and coaching.
import type { JudgeInput } from "./judge";
import type { Acoustics, Measures, Word } from "./types";

export const DURATION_MS = 60_000;

/** `count` words, 400 ms apart, each sentence ten words long. */
export const makeWords = (count: number): Word[] =>
  Array.from({ length: count }, (_, i) => ({
    text: i % 10 === 9 ? `word${i}.` : `word${i}`,
    startMs: i * 400,
    endMs: i * 400 + 300,
    confidence: 0.95,
  }));

export const goodMeasures = (change: Partial<Measures> = {}): Measures => ({
  durationMs: DURATION_MS,
  wordCount: 145,
  speakingWpm: 145,
  articulationWpm: 165,
  paceWindows: [0, 15_000, 30_000, 45_000].map((startMs) => ({
    startMs,
    endMs: startMs + 15_000,
    wpm: 145,
  })),
  pauses: [5_000, 12_000, 25_000, 40_000].map((startMs) => ({
    startMs,
    endMs: startMs + 600,
    placement: "between-sentences" as const,
  })),
  fillers: [],
  fillersPerMinute: 0,
  timeLimit: null,
  overByMs: 0,
  ...change,
});

export const goodAcoustics = (
  change: {
    pitch?: Partial<Acoustics["pitch"]>;
    loudness?: Partial<Acoustics["loudness"]>;
  } = {},
): Acoustics => ({
  durationMs: DURATION_MS,
  pitch: { medianHz: 180, rangeSemitones: 8, windows: [], ...change.pitch },
  loudness: {
    meanDb: -20,
    rangeDb: 12,
    windows: [],
    trailingOff: [],
    ...change.loudness,
  },
});

export const judgeInput = (change: Partial<JudgeInput> = {}): JudgeInput => ({
  type: "presentation",
  talk: {
    title: "Rivers",
    description: "A class talk",
    audience: "Classmates",
    script: "",
    goals: ["Slow down"],
  },
  words: makeWords(145),
  measures: goodMeasures(),
  acoustics: goodAcoustics(),
  alignment: null,
  ...change,
});
