// The same take judged repeatedly should get the same levels, within one.
import type { Judgment } from "@/analysis/judgments";
import { DIMENSIONS, type Dimension, type Level } from "@/analysis/rubrics";

export type Consistency = {
  dimension: Dimension;
  levels: Level[];
  spread: number;
  ok: boolean;
};

export const levelsOf = (judgments: Judgment[], dimension: Dimension) =>
  judgments.flatMap((judgment) =>
    judgment.dimensions.filter((d) => d.name === dimension).map((d) => d.level),
  );

export function consistency(judgments: Judgment[]): Consistency[] {
  return DIMENSIONS.map((dimension) => {
    const levels = levelsOf(judgments, dimension);
    const spread = Math.max(...levels) - Math.min(...levels);
    return { dimension, levels, spread, ok: spread <= 1 };
  });
}
