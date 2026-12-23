// Today's session: from the focus, varied, and the same all day. Safe to import
// from client code, which knows the viewer's calendar.
import { computeProfile, type Point } from "@/profile/profile";
import { LIBRARY, type Format, type Prompt } from "./library";

/** What the days take turns through, with and without a focus. */
const FOCUSED: Format[] = ["drill", "impromptu", "drill", "prepared"];
const OPEN: Format[] = ["impromptu", "prepared", "impromptu", "drill"];

/** Counts calendar days, so that clock changes don't move it. */
const dayNumber = (date: Date) =>
  Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000,
  );

const at = <T>(items: readonly T[], index: number) =>
  items[index % items.length]!;

/**
 * The session for `today` in the viewer's calendar. The focus is as it stood
 * when the day began, so practising doesn't change the day's pick.
 */
export function pickSession(
  points: Point[],
  today: Date,
  format?: Format,
): Prompt {
  const midnight = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  ).toISOString();
  const focus =
    computeProfile(points.filter((point) => point.at < midnight))?.focus ?? [];
  const day = dayNumber(today);
  const chosen = format ?? at(focus.length ? FOCUSED : OPEN, day);
  let choices = LIBRARY.filter((entry) => entry.format === chosen);
  if (chosen === "drill") {
    const areas = focus.length
      ? focus
      : [...new Set(choices.map((entry) => entry.area!))];
    // Every other day is a drill, so a count of days would repeat one area.
    const area = at(areas, Math.floor(day / 2));
    choices = choices.filter((entry) => entry.area === area);
    return at(choices, Math.floor(day / 2 / areas.length));
  }
  return at(choices, day);
}
