// What the dashboard is told, and the figures worked out from it in the
// viewer's calendar. Safe to import from client code.
import { parseCalendarDate } from "@/talks/countdown";
import type { TalkType } from "@/talks/schema";

export type TalkRow = {
  id: string;
  title: string;
  type: TalkType;
  audience: string;
  talkDate: string | null;
  /** ISO timestamp. */
  createdAt: string;
  timeLimitMaxSec: number | null;
  takeCount: number;
  lastDurationMs: number | null;
};

export type RecentTake = {
  id: string;
  talkId: string;
  talkTitle: string;
  name: string;
  durationMs: number;
  /** ISO timestamp. */
  createdAt: string;
};

export type TimedTake = { createdAt: string; durationMs: number };

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Whether the talk is dated `today` or later. */
export const isAhead = (talk: TalkRow, today: Date) =>
  talk.talkDate !== null &&
  parseCalendarDate(talk.talkDate) >= startOfDay(today);

/** The nearest talk dated today or later; failing that, the newest talk. */
export function pickNextTalk(talks: TalkRow[], today: Date): TalkRow | null {
  const ahead = talks
    .filter((talk) => isAhead(talk, today))
    .sort((a, b) => a.talkDate!.localeCompare(b.talkDate!));
  const newest = [...talks].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  return ahead[0] ?? newest[0] ?? null;
}

export type Day = { date: Date; count: number; ms: number };

/** The seven days of the viewer's calendar ending `today`, oldest first. */
export function lastSevenDays(takes: TimedTake[], today: Date): Day[] {
  const days = Array.from({ length: 7 }, (_, index) => ({
    // By calendar date, not by 24 hours, which a clock change would upset.
    date: new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - 6 + index,
    ),
    count: 0,
    ms: 0,
  }));
  const byDate = new Map(days.map((day) => [day.date.toDateString(), day]));
  for (const take of takes) {
    const day = byDate.get(new Date(take.createdAt).toDateString());
    if (!day) continue;
    day.count += 1;
    day.ms += take.durationMs;
  }
  return days;
}
