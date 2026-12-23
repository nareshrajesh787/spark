// What to do on each day up to a talk, worked backwards from talk day.
// Computed from the takes each time, so a missed day just re-plans.
import { dayNumber } from "./countdown";

export type PlanKind = "run" | "fix" | "section" | "timed" | "qa" | "warmup";

export type PlanDay = {
  /** `YYYY-MM-DD` in the viewer's calendar. */
  date: string;
  kind: PlanKind;
  title: string;
  detail: string;
  /** A full take was recorded that day. */
  done: boolean;
};

/** This many days are shown ahead, today included, besides talk day. */
const SHOWN = 7;

const TASKS = {
  run: ["Full run-through", "Record the whole talk once, without stopping."],
  timed: [
    "Full run against the clock",
    "Record the whole talk and keep to your time.",
  ],
  qa: [
    "Rehearse the questions",
    "Answer likely questions out loud, then record one full run.",
  ],
  warmup: [
    "Warm up",
    "Say your opening and your ending once. Nothing new today.",
  ],
} as const;

/** Null is a day of rest. `left` is the number of days before talk day. */
function kindFor(left: number, hasQa: boolean): PlanKind | null {
  if (left === 0) return "warmup";
  if (left === 1) return "timed";
  if (left === 2) return hasQa ? "qa" : "timed";
  if (left <= SHOWN) return "section";
  // Further out, two days on and one off.
  return (["run", "fix", null] as const)[(left - SHOWN - 1) % 3]!;
}

function task(kind: PlanKind, fix: string | undefined) {
  if (kind === "fix") {
    return [
      fix ? `Fix: ${fix}` : "Tighten your content",
      "Rework that part of your script or notes, then record one full run.",
    ] as const;
  }
  if (kind === "section") {
    return [
      fix ? `Work on: ${fix}` : "Work on your weakest part",
      "Rehearse that part a few times, then record one full run.",
    ] as const;
  }
  return TASKS[kind];
}

const isoDate = (date: Date) =>
  new Date(dayNumber(date) * 86_400_000).toISOString().slice(0, 10);

export function planDays({
  today,
  talkDate,
  takes,
  latestFixTitles,
  hasQa,
}: {
  today: Date;
  talkDate: Date;
  takes: readonly { createdAt: string; practice?: boolean }[];
  latestFixTitles: readonly string[];
  hasQa: boolean;
}): PlanDay[] {
  const away = dayNumber(talkDate) - dayNumber(today);
  if (away < 0) return [];
  const taken = takes
    .filter((take) => !take.practice)
    .map((take) => dayNumber(new Date(take.createdAt)));
  // Judged by earlier days, so that today's take doesn't change today's task.
  const started = taken.some((day) => day < dayNumber(today));
  const offsets = [...Array(Math.min(away, SHOWN)).keys(), away];
  /** How many days so far have been about a fix, to take the fixes in turn. */
  let fixes = 0;

  return offsets.flatMap((offset) => {
    const date = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + offset,
    );
    let kind = kindFor(away - offset, hasQa);
    // Nothing to work on until there is a first run.
    if (offset === 0 && !started && away > 2) kind = "run";
    if (!kind) return [];
    const fix =
      kind === "fix" || kind === "section"
        ? latestFixTitles[fixes++ % latestFixTitles.length]
        : undefined;
    const [title, detail] = task(kind, fix);
    return {
      date: isoDate(date),
      kind,
      title,
      detail,
      done: taken.includes(dayNumber(date)),
    };
  });
}
