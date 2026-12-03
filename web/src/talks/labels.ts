// How talks are described to their owners. Safe to import from client code.
import type { TalkType } from "./schema";
import { clockSeconds } from "./time";

export const TALK_TYPE_LABELS: Record<TalkType, string> = {
  presentation: "Presentation",
  pitch: "Pitch",
  competition: "Competition speech",
  interview: "Interview answers",
  toast: "Toast / ceremony",
  custom: "Custom",
};

export const GOAL_CHIPS = [
  "Sound confident",
  "Stay under the time limit",
  "Slow down",
  "Fewer filler words",
] as const;

/** "4:00–5:00", "Up to 5:00", "At least 4:00", or null with no limit. */
export function timeLimitLabel(
  minSec: number | null,
  maxSec: number | null,
): string | null {
  if (minSec !== null && maxSec !== null) {
    return minSec === maxSec
      ? clockSeconds(maxSec)
      : `${clockSeconds(minSec)}–${clockSeconds(maxSec)}`;
  }
  if (maxSec !== null) return `Up to ${clockSeconds(maxSec)}`;
  if (minSec !== null) return `At least ${clockSeconds(minSec)}`;
  return null;
}
