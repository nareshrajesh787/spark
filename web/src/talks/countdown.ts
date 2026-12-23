const DAY_MS = 86_400_000;

/** A stored `YYYY-MM-DD` as that day in the viewer's own calendar. */
export function parseCalendarDate(date: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year!, month! - 1, day);
}

/** Midnight UTC on the local calendar day, so clock changes don't count. */
export const dayNumber = (date: Date) =>
  Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;

/** How far off a talk is, in calendar days: "in 9 days", "today". */
export function formatTalkCountdown(talkDate: Date, today: Date): string {
  const days = dayNumber(talkDate) - dayNumber(today);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

/** "Nov 27", with the year when it isn't this one. */
export function formatDate(date: Date, today?: Date): string {
  const sameYear = today?.getFullYear() === date.getFullYear();
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  });
}

/** When a take was made, as seen `today`: "Today" or its date. */
export const formatTakeDate = (date: Date, today: Date) =>
  dayNumber(date) === dayNumber(today) ? "Today" : formatDate(date, today);
