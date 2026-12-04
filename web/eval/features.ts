// What Spark measured against what was counted by hand.
import type { Acoustics, Measures } from "@/analysis/types";
import type { Annotations } from "./manifest";

type Feature = keyof Annotations;

/** How far a measure may be from the hand annotation. */
const TOLERANCE: Record<Feature, (expected: number) => number> = {
  durationMs: () => 500,
  wordCount: (n) => 0.05 * n,
  speakingWpm: (n) => 0.05 * n,
  fillers: (n) => Math.max(1, 0.2 * n),
  pauses: (n) => Math.max(1, 0.2 * n),
  medianHz: (n) => 0.1 * n,
  rangeSemitones: () => 1.5,
};

export type FeatureRow = {
  feature: Feature;
  expected: number;
  measured: number;
  ok: boolean;
};

export function compareFeatures(
  annotations: Annotations,
  measures: Measures,
  { pitch }: Acoustics,
): FeatureRow[] {
  const measured: Record<Feature, number> = {
    durationMs: measures.durationMs,
    wordCount: measures.wordCount,
    speakingWpm: measures.speakingWpm,
    fillers: measures.fillers.length,
    pauses: measures.pauses.length,
    medianHz: pitch.medianHz,
    rangeSemitones: pitch.rangeSemitones,
  };
  return (Object.keys(TOLERANCE) as Feature[]).flatMap((feature) => {
    const expected = annotations[feature];
    if (expected === undefined) return [];
    const value = measured[feature];
    const ok = Math.abs(value - expected) <= TOLERANCE[feature](expected);
    return [{ feature, expected, measured: value, ok }];
  });
}
