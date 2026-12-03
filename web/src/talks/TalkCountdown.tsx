"use client";

import {
  formatDate,
  formatTalkCountdown,
  parseCalendarDate,
} from "./countdown";
import { useToday } from "./use-today";

/** "in 9 days" for a stored talk date; the date itself until that is known. */
export function TalkCountdown({ date }: { date: string }) {
  const today = useToday();
  const talkDate = parseCalendarDate(date);
  return (
    <time dateTime={date}>
      {today ? formatTalkCountdown(talkDate, today) : formatDate(talkDate)}
    </time>
  );
}
