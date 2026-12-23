"use client";

// The home screen's way into practice.
import { useId } from "react";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";
import type { Point } from "@/profile/profile";
import { useToday } from "@/talks/use-today";
import { computeHabit, type HabitRecords } from "./habit";
import { streakLine, WeekDots, weekLine } from "./HabitCard";
import { FORMAT_LABELS } from "./library";
import { pickSession } from "./pick";

export function PracticeCard({
  points,
  records,
}: {
  points: Point[];
  records: HabitRecords;
}) {
  const today = useToday();
  const id = useId();
  const session = today ? pickSession(points, today) : null;
  const habit = today ? computeHabit(records, today) : null;
  return (
    <section
      aria-labelledby={id}
      data-surface="block"
      className="flex flex-col items-start gap-3 rounded-xl bg-block p-6 text-onblock"
    >
      <h2 id={id} className="text-2xl">
        Today’s practice
      </h2>
      <p className="max-w-prose">
        {session
          ? `${FORMAT_LABELS[session.format]}: ${session.title}. A minute of speaking.`
          : "A minute of speaking."}
      </p>
      {habit && (
        <>
          <p className="text-sm font-semibold">
            {weekLine(habit)} {streakLine(habit)}
          </p>
          <WeekDots habit={habit} />
        </>
      )}
      <Link href="/practice" className={buttonClasses({ size: "lg" })}>
        Practise now
      </Link>
    </section>
  );
}
