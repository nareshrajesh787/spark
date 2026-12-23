// What one finished analysis says about each area of a speaker's skill. No
// model is asked: judged levels and stored measures only. Server only.
import { deliveryFindings } from "@/analysis/judge";
import type { Judgment } from "@/analysis/judgments";
import type { Acoustics, Measures } from "@/analysis/types";
import type { TalkSnapshot } from "@/db/schema";
import type { Point, SkillKey } from "./profile";

/** A skill's score by the total penalty of what was found against it. */
const scoreFor = (penalty: number) =>
  penalty === 0 ? 5 : penalty === 1 ? 3 : 1;

/** Pace needs this many stretches before its variation means anything. */
const VARIED_WINDOWS = 3;
/** Spread of the pace, as a share of its mean: below is flat, above uneven. */
const FLAT = 0.07;
const UNEVEN = 0.35;

function variation({ paceWindows }: Measures): number | null {
  const paces = paceWindows.map((w) => w.wpm);
  if (paces.length < VARIED_WINDOWS) return null;
  const mean = paces.reduce((sum, wpm) => sum + wpm, 0) / paces.length;
  if (mean <= 0) return null;
  const spread = Math.sqrt(
    paces.reduce((sum, wpm) => sum + (wpm - mean) ** 2, 0) / paces.length,
  );
  const share = spread / mean;
  return share < FLAT || share > UNEVEN ? 3 : 5;
}

export function toPoint({
  createdAt,
  talk,
  judgment,
  measures,
  acoustics,
}: {
  createdAt: Date;
  talk: TalkSnapshot;
  judgment: Judgment;
  measures: Measures;
  acoustics: Acoustics;
}): Point {
  const scores: Point["scores"] = {};
  for (const { name, level } of judgment.dimensions) {
    // An answer to an audience question says nothing of the talk's substance.
    if (talk.practice && name !== "Delivery") continue;
    scores[name.toLowerCase() as "content" | "organization" | "delivery"] =
      level;
  }
  const penalties: Partial<Record<SkillKey, number>> = {
    pace: 0,
    fillers: 0,
    pausing: 0,
    energy: 0,
    // A median of zero means no pitch could be read.
    ...(acoustics.pitch.medianHz > 0 && { pitch: 0 }),
    // Only a run of a talk with a limit can be timed.
    ...(!talk.practice && measures.timeLimit !== null && { timing: 0 }),
  };
  for (const { skill, penalty } of deliveryFindings(
    talk.type,
    measures,
    acoustics,
  )) {
    const key = skill === "time" ? "timing" : skill;
    if (key in penalties) penalties[key]! += penalty;
  }
  for (const [skill, penalty] of Object.entries(penalties)) {
    scores[skill as SkillKey] = scoreFor(penalty);
  }
  const varied = variation(measures);
  if (varied !== null) scores.paceVariation = varied;
  return { at: createdAt.toISOString(), scores };
}
