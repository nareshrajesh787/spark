"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FeedbackPanel } from "@/app/talks/[id]/analysis/FeedbackPanel";
import { useAnalyses } from "@/app/talks/[id]/analysis/use-analyses";
import { SessionPrivacyNote } from "@/app/talks/[id]/PrivacyNote";
import { TakeRecorder, type Allowance } from "@/app/talks/[id]/TakeRecorder";
import { TakesList, type TakeSummary } from "@/app/talks/[id]/TakesList";
import {
  VerifyEmailNotice,
  type UnverifiedEmail,
} from "@/account/VerifyEmailNotice";
import { BackGuardProvider, useBackGuard } from "@/components/shell/back-guard";
import { useIsDesktop } from "@/components/shell/use-is-desktop";
import { BackLink } from "@/components/ui/BackLink";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cx } from "@/components/ui/cx";
import { ConsentGate } from "@/consent/ConsentGate";
import { computeHabit, COUNTED_MS, type HabitRecords } from "@/practice/habit";
import { HabitCard, streakLine, weekLine } from "@/practice/HabitCard";
import {
  findPrompt,
  FORMAT_LABELS,
  FORMATS,
  type Format,
  type Prompt,
} from "@/practice/library";
import { pickSession } from "@/practice/pick";
import type { Point } from "@/profile/profile";
import { clockSeconds } from "@/talks/time";
import { useToday } from "@/talks/use-today";

export type SessionSummary = TakeSummary & { promptId: string | null };

type Props = {
  userId: string;
  analysisOn: boolean;
  /** Until the account has agreed, no session can start. */
  consented?: boolean;
  /** Given only while analysis is switched on. */
  allowance?: Allowance;
  unverified?: UnverifiedEmail;
  /** What today's pick is worked out from. */
  points: Point[];
  /** What the weekly habit is worked out from. */
  records: HabitRecords;
  /** Oldest first. */
  sessions: SessionSummary[];
  /** A drill a talk's feedback linked to, offered in place of today's. */
  drill?: string;
};

export function PracticeScreen(props: Props) {
  return (
    <BackGuardProvider>
      <Practice {...props} />
    </BackGuardProvider>
  );
}

/** A session's name in the list: its prompt's, numbered when it recurs. */
function sessionNames(sessions: SessionSummary[]) {
  const counts = new Map<string, number>();
  return sessions.map(({ promptId }) => {
    const title =
      (promptId && findPrompt(promptId)?.title) || "Practice session";
    const count = (counts.get(title) ?? 0) + 1;
    counts.set(title, count);
    return count === 1 ? title : `${title} (${count})`;
  });
}

function Practice({
  userId,
  analysisOn,
  consented = true,
  allowance,
  unverified,
  points,
  records,
  sessions,
  drill,
}: Props) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const today = useToday();
  /** Another format than today's, if one was chosen. */
  const [format, setFormat] = useState<Format | null>(null);
  const [agreed, setAgreed] = useState(consented);
  /** The session waiting for consent. */
  const [asking, setAsking] = useState<Prompt | null>(null);
  /** The session under way, held so that nothing changes it midway. */
  const [current, setCurrent] = useState<{
    entry: Prompt;
    phase: "prep" | "record";
  } | null>(null);
  /** The recorder has something that unmounting it would lose. */
  const [engaged, setEngaged] = useState(false);
  const [micLive, setMicLive] = useState(false);
  const [saved, setSaved] = useState(false);
  /** The session whose feedback is open. */
  const [reading, setReading] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const names = sessionNames(sessions);
  const { entries, statusOf, refresh } = useAnalyses(
    sessions,
    analysisOn && reading ? [reading] : [],
  );
  const index = analysisOn
    ? sessions.findIndex((session) => session.id === reading)
    : -1;
  const readingSession = sessions[index];
  const linked = drill ? findPrompt(drill) : null;
  /** Until another format is chosen. */
  const [left, setLeft] = useState(false);
  const fromTalk = !left && linked?.format === "drill" ? linked : null;
  const picked = today
    ? (fromTalk ?? pickSession(points, today, format ?? undefined))
    : null;

  /** A narrow window showing the recorder or feedback: the rest steps aside. */
  const away = !isDesktop && current?.phase === "record";
  const readingScreen = !isDesktop && !!readingSession;
  const feedbackBack = useBackGuard({
    armed: readingScreen,
    held: false,
    onHeld: () => {},
    onBack: closeFeedback,
  });

  useEffect(() => {
    heading.current?.focus();
  }, [current?.phase]);

  function closeFeedback() {
    const id = reading;
    flushSync(() => setReading(null));
    document.querySelector<HTMLElement>(`[data-feedback="${id}"]`)?.focus();
  }

  function start(entry: Prompt) {
    if (!agreed) return setAsking(entry);
    setSaved(false);
    setReading(null);
    setCurrent({ entry, phase: "prep" });
  }

  function onSaved(takeId: string) {
    setCurrent(null);
    setEngaged(false);
    setSaved(true);
    if (analysisOn) setReading(takeId);
    router.refresh();
  }

  return (
    <main
      className={cx(
        "mx-auto flex w-full flex-1 flex-col gap-5 outline-none max-lg:max-w-xl lg:max-w-6xl lg:px-8 lg:py-6",
        !away && "px-gutter pt-3 pb-10",
      )}
    >
      {!away && !readingScreen && (
        <header className="flex flex-col items-start gap-1">
          <div className="lg:hidden">
            <BackLink href="/dashboard" label="Home" />
          </div>
          <h1 ref={heading} tabIndex={-1} className="rounded-sm text-3xl">
            Practice
          </h1>
          {unverified && <VerifyEmailNotice {...unverified} />}
        </header>
      )}
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start lg:gap-5">
        <div className="flex min-w-0 flex-col gap-4">
          {saved && !current && today && (
            <p role="status" className="rounded-lg bg-surf p-4 font-semibold">
              {sessions.at(-1) && sessions.at(-1)!.durationMs < COUNTED_MS
                ? "Saved. Sessions of 30 seconds or more count toward your week."
                : `Nice work. ${weekLine(computeHabit(records, today))} ${streakLine(computeHabit(records, today)) ?? ""}`}
            </p>
          )}
          {readingSession && (
            <FeedbackPanel
              key={readingSession.id}
              session
              take={readingSession}
              name={names[index]!}
              entry={entries[readingSession.id]}
              narrow={!isDesktop}
              hidden={false}
              silenced={micLive}
              onRefresh={() => refresh(readingSession.id)}
              onClose={() => feedbackBack.leave(closeFeedback)}
            />
          )}
          {asking && (
            <ConsentGate
              onAgreed={() => {
                setAgreed(true);
                setAsking(null);
                setSaved(false);
                setCurrent({ entry: asking, phase: "prep" });
              }}
            />
          )}
          {!current &&
            !asking &&
            !readingSession &&
            (picked && today ? (
              <Choose
                entry={picked}
                todays={pickSession(points, today).format}
                fromTalk={fromTalk !== null}
                onFormat={(format) => {
                  setLeft(true);
                  setFormat(format);
                }}
                onStart={() => start(picked)}
              />
            ) : (
              <p className="rounded-lg bg-surf p-5 text-muted">
                Getting today’s session…
              </p>
            ))}
          {/* Always there, so its filling is announced when preparing ends. */}
          <p aria-live="polite" className="sr-only">
            {current?.phase === "record"
              ? "Preparation is over. Start recording when you’re ready."
              : ""}
          </p>
          {current?.phase === "prep" && (
            <Prep
              entry={current.entry}
              onReady={() =>
                setCurrent({ entry: current.entry, phase: "record" })
              }
              onCancel={() => setCurrent(null)}
            />
          )}
          {current?.phase === "record" && (
            <>
              {/* One place at every width, so resizing never remounts it. */}
              <TakeRecorder
                inline={isDesktop}
                userId={userId}
                talk={{
                  id: null,
                  title: current.entry.title,
                  timeLimitMaxSec: null,
                }}
                session={{
                  promptId: current.entry.id,
                  prompt: current.entry.prompt,
                  goal: current.entry.goal,
                  speakSec: current.entry.speakSec,
                  note: (
                    <SessionPrivacyNote
                      analysis={analysisOn}
                      className="max-w-sm text-muted"
                    />
                  ),
                }}
                takeName={FORMAT_LABELS[current.entry.format]}
                first={false}
                allowance={allowance}
                onEngagedChange={setEngaged}
                onMicChange={setMicLive}
                revealKey={0}
                onLeave={() => setCurrent(null)}
                onSaved={onSaved}
              />
              {isDesktop && !engaged && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  onClick={() => setCurrent(null)}
                >
                  Choose something else
                </Button>
              )}
            </>
          )}
        </div>
        <div
          className={cx(
            "flex min-w-0 flex-col gap-4",
            (away || readingScreen) && "hidden",
          )}
        >
          <HabitCard records={records} />
          <TakesList
            title="Your sessions"
            empty="No sessions yet. The first one takes about a minute."
            takes={sessions}
            names={names}
            savedNotice={saved ? "Session saved." : ""}
            silenced={micLive || away}
            feedback={
              analysisOn
                ? {
                    statusOf,
                    openId: readingSession?.id ?? null,
                    blocked: current !== null,
                    onToggle: (id) =>
                      id === reading
                        ? feedbackBack.leave(closeFeedback)
                        : setReading(id),
                  }
                : undefined
            }
          />
        </div>
      </div>
    </main>
  );
}

const speaking = ({ format, speakSec }: Prompt) =>
  format === "prepared"
    ? "Speak for 60 to 90 seconds"
    : `Speak for ${speakSec} seconds`;

function Choose({
  entry,
  todays,
  fromTalk,
  onFormat,
  onStart,
}: {
  entry: Prompt;
  /** The format today's own pick has. */
  todays: Format;
  /** Linked to from a talk, not picked for the day. */
  fromTalk: boolean;
  onFormat: (format: Format | null) => void;
  onStart: () => void;
}) {
  const id = useId();
  return (
    <>
      <section
        aria-labelledby={id}
        data-surface="block"
        className="flex flex-col items-start gap-3 rounded-xl bg-block p-6 text-onblock"
      >
        <h2 id={id} className="text-xl text-coral">
          {fromTalk
            ? "From your talk"
            : entry.format === todays
              ? "Today’s session"
              : "Your session"}
        </h2>
        <p className="text-sm font-semibold">
          {FORMAT_LABELS[entry.format]}: {entry.title}
        </p>
        <p className="max-w-prose font-display text-2xl font-extrabold wrap-anywhere">
          {entry.format === "drill" ? entry.goal : entry.prompt}
        </p>
        <p className="text-sm">
          {speaking(entry)}, after {entry.prepSec} seconds to prepare.
        </p>
        <Button size="lg" onClick={onStart}>
          Start
        </Button>
      </section>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">
          Or choose another format
        </legend>
        <div className="flex flex-wrap gap-2">
          {FORMATS.map((format) => (
            <Chip
              key={format}
              type="radio"
              name="format"
              checked={entry.format === format}
              onChange={() => onFormat(format === todays ? null : format)}
            >
              {FORMAT_LABELS[format]}
            </Chip>
          ))}
        </div>
      </fieldset>
    </>
  );
}

/** Time to think, counted down, which can be cut short. */
function Prep({
  entry,
  onReady,
  onCancel,
}: {
  entry: Prompt;
  onReady: () => void;
  onCancel: () => void;
}) {
  const [left, setLeft] = useState(entry.prepSec);
  const id = useId();
  const ready = useEffectEvent(onReady);
  useEffect(() => {
    // By the clock: timers slow down in a background tab.
    const end = Date.now() + entry.prepSec * 1000;
    const timer = setInterval(() => {
      const seconds = Math.ceil((end - Date.now()) / 1000);
      setLeft(Math.max(0, seconds));
      if (seconds <= 0) {
        clearInterval(timer);
        ready();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [entry]);
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col items-center gap-4 rounded-xl bg-surf p-6 text-center"
    >
      <h2 id={id} className="text-xl">
        Get ready: {entry.title}
      </h2>
      <p className="max-w-prose font-display text-2xl font-extrabold wrap-anywhere">
        {entry.prompt}
      </p>
      <p className="max-w-prose">{entry.goal}</p>
      <p role="timer" className="font-display text-4xl font-extrabold">
        {clockSeconds(left)}
      </p>
      <Button size="lg" onClick={onReady}>
        Start speaking now
      </Button>
      <Button variant="ghost" size="sm" onClick={onCancel}>
        Choose something else
      </Button>
    </section>
  );
}
