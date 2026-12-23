"use client";

// The days up to the talk: today's task, and the rest folded away.
import { useId } from "react";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { CheckIcon } from "@/components/ui/icons";
import { Summary } from "@/components/ui/Summary";
import { parseCalendarDate } from "@/talks/countdown";
import { planDays, type PlanDay } from "@/talks/plan";
import { useToday } from "@/talks/use-today";
import type { TakeSummary } from "./TakesList";

const dayName = (date: string) =>
  parseCalendarDate(date).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

export function CountdownPlan({
  talkDate,
  hasQa,
  takes,
  fixTitles,
}: {
  talkDate: string | null;
  hasQa: boolean;
  takes: TakeSummary[];
  /** The latest feedback's fixes; empty without feedback. */
  fixTitles: string[];
}) {
  const headingId = useId();
  const today = useToday();
  if (!talkDate || !today) return null;
  const days = planDays({
    today,
    talkDate: parseCalendarDate(talkDate),
    takes,
    latestFixTitles: fixTitles,
    hasQa,
  });
  if (days.length === 0) return null;
  const todays = parseCalendarDate(days[0]!.date);
  const isToday = todays.toDateString() === today.toDateString();
  const now = isToday ? days[0]! : null;
  const ahead = isToday ? days.slice(1) : days;

  return (
    <section aria-labelledby={headingId}>
      <Card tone="block" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id={headingId} className="text-xl">
            Your plan
          </h2>
          {now?.done && (
            <Badge tone="accent" className="gap-1.5">
              <CheckIcon />
              Done
            </Badge>
          )}
        </div>
        {now ? (
          <div className="flex flex-col gap-1 wrap-anywhere">
            <p className="text-xs font-semibold text-muted">
              {now.date === talkDate ? "Today, talk day" : "Today"}
            </p>
            <h3 className="font-display text-2xl font-extrabold">
              {now.title}
            </h3>
            <p className="max-w-prose text-sm">{now.detail}</p>
          </div>
        ) : (
          <p className="text-sm font-semibold">
            Nothing planned today. Rest counts too.
          </p>
        )}
        {ahead.length > 0 && (
          <details className="group">
            <Summary className="text-sm font-bold">The days ahead</Summary>
            <ol className="flex flex-col gap-3 pt-2 wrap-anywhere">
              {ahead.map((day) => (
                <Ahead
                  key={day.date}
                  day={day}
                  talkDay={day.date === talkDate}
                />
              ))}
            </ol>
          </details>
        )}
      </Card>
    </section>
  );
}

function Ahead({ day, talkDay }: { day: PlanDay; talkDay: boolean }) {
  return (
    <li className="flex flex-col">
      <span className="text-xs text-muted">
        <time dateTime={day.date}>{dayName(day.date)}</time>
        {talkDay && (
          <>
            {" · "}
            <span>Talk day</span>
          </>
        )}
      </span>
      <span className="font-semibold">{day.title}</span>
    </li>
  );
}
