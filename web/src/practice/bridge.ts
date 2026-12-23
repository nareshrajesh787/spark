// From a talk to practice: the drill for the weakness one take of it showed.
// Worked out from what was measured and judged; no model is asked. Server only.
import { PRESETS } from "@/analysis/rubrics";
import { computeProfile, type FocusKey } from "@/profile/profile";
import { toPoint } from "@/profile/points";
import { LIBRARY } from "./library";

export type Bridge = {
  drillId: string;
  /** Completes "Your talk showed …". */
  line: string;
};

const LINES: Record<FocusKey, string> = {
  content: "your point could land harder",
  organization: "your structure is hard to follow",
  pace: "your pace needs work",
  paceVariation: "your pace could change with what you say",
  pausing: "your pauses need work",
  fillers: "you lean on filler words",
  pitch: "your voice stays flat",
  energy: "your voice trails off",
  timing: "you miss your time limit",
};

/** The stretch of a take counted as its opening. */
const OPENING_MS = 30_000;

type Take = Omit<Parameters<typeof toPoint>[0], "createdAt">;

function rushedOpening({ talk, measures }: Take) {
  const opening = measures.paceWindows.filter((w) => w.startMs < OPENING_MS);
  const [, fastest] = PRESETS[talk.type].norms.paceWpm;
  return (
    opening.length > 0 &&
    opening.reduce((sum, w) => sum + w.wpm, 0) / opening.length > fastest
  );
}

const drill = (area: FocusKey, line: string): Bridge | null => {
  const found = LIBRARY.find(
    (entry) => entry.format === "drill" && entry.area === area,
  );
  return found ? { drillId: found.id, line } : null;
};

/** Null where nothing in the take stands out. */
export function bridgeFrom(take: Take): Bridge | null {
  if (rushedOpening(take)) return drill("pace", "you rush openings");
  const point = toPoint({ ...take, createdAt: new Date(0) });
  const focus = computeProfile([point])?.focus[0];
  return focus ? drill(focus, LINES[focus]) : null;
}
