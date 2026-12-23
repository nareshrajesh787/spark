"use client";

import { useId, useSyncExternalStore } from "react";
import { useToday } from "@/talks/use-today";
import { NextTalk } from "./NextTalk";
import { PANEL, PANEL_HEADING } from "./panel";
import { RecentTakes } from "./RecentTakes";
import type { RecentTake, TalkRow, TimedTake } from "./summary";
import { InviteFirstTalk, TalksTable } from "./TalksTable";
import { WeekCard } from "./WeekCard";

const never = () => () => {};

function greeting() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 18) return "Good afternoon";
  return "Good evening";
}

/** The signed-in home on a wide screen. The page supplies the `<main>`. */
export function Dashboard({
  talks,
  recent,
  week,
  children,
}: {
  talks: TalkRow[];
  recent: RecentTake[];
  week: TimedTake[];
  /** Cards about the speaker, whatever talks there are. */
  children?: React.ReactNode;
}) {
  const today = useToday();
  // The server doesn't know the viewer's clock.
  const hello = useSyncExternalStore(never, greeting, () => "Welcome back");
  const talksId = useId();

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 className="text-3xl">{hello}</h1>
        <p className="text-sm text-muted">
          {today
            ? today.toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
              })
            : " "}
        </p>
      </header>
      {talks.length === 0 ? (
        <>
          <InviteFirstTalk />
          {children}
        </>
      ) : (
        <>
          {/* Wide enough for seven days of 44px each, with the card's padding. */}
          <div className="grid grid-cols-[minmax(0,1fr)_22rem] gap-4">
            <NextTalk talks={talks} />
            <WeekCard takes={week} />
          </div>
          {children}
          {/* Under 1280px the table needs the whole width. */}
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <section aria-labelledby={talksId} className={`${PANEL} gap-3`}>
              <h2 id={talksId} className={PANEL_HEADING}>
                Your talks
              </h2>
              <TalksTable talks={talks} />
            </section>
            <RecentTakes takes={recent} />
          </div>
        </>
      )}
    </div>
  );
}
