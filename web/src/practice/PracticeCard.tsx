"use client";

// The home screen's way into practice.
import { useId } from "react";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";
import type { Point } from "@/profile/profile";
import { useToday } from "@/talks/use-today";
import { FORMAT_LABELS } from "./library";
import { pickSession } from "./pick";

export function PracticeCard({ points }: { points: Point[] }) {
  const today = useToday();
  const id = useId();
  const session = today ? pickSession(points, today) : null;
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
      <Link href="/practice" className={buttonClasses({ size: "lg" })}>
        Practise now
      </Link>
    </section>
  );
}
