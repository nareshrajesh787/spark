// A clearly stronger version of a speech should rank above a weaker one.
import type { Judgment } from "@/analysis/judgments";
import type { Dimension } from "@/analysis/rubrics";
import { levelsOf } from "./consistency";
import type { Pair } from "./manifest";

export type Contrast = Pair & {
  betterLevel: number | null;
  worseLevel: number | null;
  ok: boolean;
};

/** The middle level of the repeats; between two, their mean. */
function middle(judgments: Judgment[] | undefined, dimension: Dimension) {
  const levels = levelsOf(judgments ?? [], dimension).sort((a, b) => a - b);
  if (!levels.length) return null;
  const half = (levels.length - 1) / 2;
  return (levels[Math.floor(half)]! + levels[Math.ceil(half)]!) / 2;
}

/** `judged`: each take's judgments, by its id. */
export function contrast(
  pairs: Pair[],
  judged: Map<string, Judgment[]>,
): Contrast[] {
  return pairs.map((pair) => {
    const betterLevel = middle(judged.get(pair.better), pair.dimension);
    const worseLevel = middle(judged.get(pair.worse), pair.dimension);
    const ok =
      betterLevel !== null && worseLevel !== null && betterLevel > worseLevel;
    return { ...pair, betterLevel, worseLevel, ok };
  });
}
