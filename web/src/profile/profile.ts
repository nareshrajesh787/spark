// A speaker's levels, trends and current focus, computed from what was found in
// each analysed take. Safe to import from client code.
import type { Level } from "@/analysis/rubrics";

export const DIMENSION_KEYS = ["content", "organization", "delivery"] as const;
export const SKILL_KEYS = [
  "pace",
  "paceVariation",
  "pausing",
  "fillers",
  "pitch",
  "energy",
  "timing",
] as const;

export type DimensionKey = (typeof DIMENSION_KEYS)[number];
export type SkillKey = (typeof SKILL_KEYS)[number];
export type AreaKey = DimensionKey | SkillKey;
/** What can be a focus: Delivery only by what makes it up. */
export type FocusKey = Exclude<AreaKey, "delivery">;

export const AREA_LABELS: Record<AreaKey, string> = {
  content: "Content",
  organization: "Organization",
  delivery: "Delivery",
  pace: "Pace",
  paceVariation: "Pace variation",
  pausing: "Pausing",
  fillers: "Filler words",
  pitch: "Pitch variety",
  energy: "Energy",
  timing: "Timing",
};

export const FOCUS_HINTS: Record<FocusKey, string> = {
  content: "Make your point early and back it with something specific.",
  organization: "Give listeners a route: point, support, then a clear finish.",
  pace: "Find a speed a listener can follow comfortably.",
  paceVariation: "Slow down for what matters and move on from what doesn’t.",
  pausing: "Pause between ideas, not in the middle of them.",
  fillers: "Let a short silence stand where a filler would go.",
  pitch: "Let your voice rise and fall with what you mean.",
  energy: "Carry your voice to the end of each sentence.",
  timing: "Rehearse against the clock, and decide what to cut or add.",
};

/** How readily practice moves each one. */
const IMPROVABILITY: Record<FocusKey, number> = {
  fillers: 1,
  timing: 0.95,
  pausing: 0.95,
  pace: 0.9,
  organization: 0.85,
  content: 0.8,
  pitch: 0.75,
  energy: 0.7,
  paceVariation: 0.6,
};

/** What one take showed, each score from 1 to 5. */
export type Point = {
  /** ISO timestamp. */
  at: string;
  scores: Partial<Record<AreaKey, number>>;
};

export type Trend = "up" | "same" | "down";

export type AreaState<K extends AreaKey = AreaKey> = {
  key: K;
  level: Level;
  score: number;
  /** Null while there is nothing earlier to compare with. */
  trend: Trend | null;
};

export type Profile = {
  dimensions: AreaState<DimensionKey>[];
  skills: AreaState<SkillKey>[];
  /** The one or two to work on, the first foremost. */
  focus: FocusKey[];
};

/** Takes of each area that count. */
const WINDOW = 10;
/** Each older take counts for this much of the one after it. */
const DECAY = 0.7;
/** How many of the newest takes the trend sets against those before. */
const RECENT = 3;
const MOVED = 0.25;
/** A gap below this from the top isn't worth a focus. */
const SMALLEST_GAP = 0.75;
/** From this many takes, one that fell short is a slip and not yet a focus. */
const HABIT_TAKES = 3;
/** A second focus must matter at least this much beside the first. */
const SECOND_SHARE = 0.75;

/** `scores` newest first. */
function weighted(scores: number[]) {
  let total = 0;
  let weights = 0;
  scores.slice(0, WINDOW).forEach((score, i) => {
    const weight = DECAY ** i;
    total += score * weight;
    weights += weight;
  });
  return total / weights;
}

function state<K extends AreaKey>(
  key: K,
  newestFirst: Point[],
): AreaState<K>[] {
  const scores = newestFirst.flatMap((p) => p.scores[key] ?? []);
  if (scores.length === 0) return [];
  const score = weighted(scores);
  let trend: Trend | null = null;
  if (scores.length > 1) {
    const recent = Math.min(RECENT, scores.length - 1);
    const moved = score - weighted(scores.slice(recent));
    trend = moved > MOVED ? "up" : moved < -MOVED ? "down" : "same";
  }
  let level = Math.round(score) as Level;
  // One take is too little to call a skill, which it scores coarsely, either
  // the best or the worst. The other levels were judged as they stand.
  if (scores.length === 1 && (SKILL_KEYS as readonly string[]).includes(key)) {
    level = Math.min(4, Math.max(2, level)) as Level;
  }
  return [{ key, score, level, trend }];
}

function isSlip(key: AreaKey, newestFirst: Point[]) {
  const scores = newestFirst
    .flatMap((p) => p.scores[key] ?? [])
    .slice(0, WINDOW);
  return scores.length >= HABIT_TAKES && scores.filter((s) => s < 5).length < 2;
}

function focusOf(areas: AreaState[], newestFirst: Point[]): FocusKey[] {
  const ranked = areas
    .flatMap((area) => {
      if (area.key === "delivery") return [];
      const gap = 5 - area.score;
      return gap >= SMALLEST_GAP && !isSlip(area.key, newestFirst)
        ? [{ key: area.key, rank: gap * IMPROVABILITY[area.key] }]
        : [];
    })
    .sort((a, b) => b.rank - a.rank);
  return ranked
    .filter(({ rank }) => rank >= ranked[0]!.rank * SECOND_SHARE)
    .slice(0, 2)
    .map(({ key }) => key);
}

/** Null while no take has been analysed. */
export function computeProfile(points: Point[]): Profile | null {
  if (points.length === 0) return null;
  const newestFirst = [...points].sort((a, b) => b.at.localeCompare(a.at));
  const dimensions = DIMENSION_KEYS.flatMap((key) => state(key, newestFirst));
  const skills = SKILL_KEYS.flatMap((key) => state(key, newestFirst));
  if (dimensions.length + skills.length === 0) return null;
  const focus = focusOf([...dimensions, ...skills], newestFirst);
  return { dimensions, skills, focus };
}
