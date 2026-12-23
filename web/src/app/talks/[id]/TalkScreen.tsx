"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  VerifyEmailNotice,
  type UnverifiedEmail,
} from "@/account/VerifyEmailNotice";
import { useIsDesktop } from "@/components/shell/use-is-desktop";
import { BackLink } from "@/components/ui/BackLink";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Summary } from "@/components/ui/Summary";
import { cx } from "@/components/ui/cx";
import { practiceName, takeName, takeNames } from "@/takes/take-name";
import { DeleteTalkButton } from "@/talks/DeleteTalkButton";
import { TALK_TYPE_LABELS, timeLimitLabel } from "@/talks/labels";
import type { TalkType } from "@/talks/schema";
import { TalkCountdown } from "@/talks/TalkCountdown";
import { takeHeadingFocus } from "@/talks/heading-focus";
import type { Question } from "@/analysis/questions";
import { BackGuardProvider, useBackGuard } from "@/components/shell/back-guard";
import { GuardedLink } from "@/components/shell/nav-guard";
import { FeedbackPanel } from "./analysis/FeedbackPanel";
import { useAnalyses } from "./analysis/use-analyses";
import { CompareTakes, type NamedTake } from "./CompareTakes";
import { CountdownPlan } from "./CountdownPlan";
import { PrivacyNote } from "./PrivacyNote";
import { ProgressReel } from "./ProgressReel";
import { Questions, useQuestions } from "./Questions";
import { ScriptPanel } from "./ScriptPanel";
import { TakeRecorder, type Allowance } from "./TakeRecorder";
import { TakesList, type TakeSummary } from "./TakesList";
import { WrapUp, type WrapUpData } from "./WrapUp";

export type TalkSummary = {
  id: string;
  title: string;
  type: TalkType;
  description: string;
  audience: string;
  script: string;
  goals: string[];
  timeLimitMinSec: number | null;
  timeLimitMaxSec: number | null;
  talkDate: string | null;
  hasQa: boolean;
};

type TalkScreenProps = {
  userId: string;
  talk: TalkSummary;
  takes: TakeSummary[];
  /** What was said after talk day, and how the takes moved. */
  wrapUp?: WrapUpData;
  /** Given while this account's address is still to be confirmed. */
  unverified?: UnverifiedEmail;
  /** Whether this account has agreed to the current terms. */
  consented?: boolean;
  /** Given only while analysis is switched on. */
  analysis?: {
    /** Whether this account has had a take analysed before. */
    used: boolean;
    /** What is left of this month's feedback minutes. */
    allowance?: Allowance;
    /** The talk's predicted questions, empty before any were asked for. */
    questions?: Question[];
    /** The fixes of the latest feedback, for the plan up to talk day. */
    fixTitles?: string[];
  };
};

export function TalkScreen(props: TalkScreenProps) {
  return (
    <BackGuardProvider>
      <TalkWorkspace {...props} />
    </BackGuardProvider>
  );
}

/**
 * The talk page. On a wide window the script sits beside the recorder; on a
 * narrow one the recorder is a screen of its own, opened from the page.
 */
function TalkWorkspace({
  userId,
  talk,
  takes,
  wrapUp,
  consented = true,
  unverified,
  analysis,
}: TalkScreenProps) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  /** Kept here, so that reopening the recorder doesn't ask again. */
  const [agreed, setAgreed] = useState(consented);
  /** The recorder is to stay, and fills a narrow window. */
  const [recording, setRecording] = useState(false);
  /** The recorder has something that unmounting it would lose. */
  const [engaged, setEngaged] = useState(false);
  /** The script is open for editing, or has changes not yet saved. */
  const [script, setScript] = useState({ editing: false, unsaved: false });
  /** Set on coming back from the recording screen, or on saving. */
  const [returned, setReturned] = useState<"left" | "saved" | null>(null);
  /** Counts openings of the recording screen. */
  const [visit, setVisit] = useState(0);
  /** The microphone has been asked for, or is recording. */
  const [micLive, setMicLive] = useState(false);
  /** The ids of the two takes being compared, on a wide window. */
  const [compared, setCompared] = useState<[string, string] | null>(null);
  /** Counts the times a comparison has been asked for. */
  const [openings, setOpenings] = useState(0);
  const compareButton = useRef<HTMLButtonElement>(null);
  const recordButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** The room under the takes, for part of the feedback on a wide window. */
  const [rail, setRail] = useState<HTMLDivElement | null>(null);
  /** The take whose feedback is open. */
  const [reading, setReading] = useState<string | null>(null);
  const predicted = useQuestions(talk.id, analysis?.questions ?? []);
  /**
   * The question the next recording answers, which makes it a practice take.
   * The question itself is never saved.
   */
  const [prompt, setPrompt] = useState<string | null>(null);
  const first = takes.length === 0;
  /** A narrow window showing the recording screen: the rest steps aside. */
  const away = recording && !isDesktop;
  const readingIndex = analysis
    ? takes.findIndex((take) => take.id === reading)
    : -1;
  const readingTake = takes[readingIndex];
  // Deleted since it was opened.
  if (reading && !readingTake) setReading(null);
  const privacy = !analysis ? "off" : analysis.used ? "used" : "new";
  const { entries, statusOf, refresh } = useAnalyses(
    takes,
    !analysis ? [] : (compared ?? (readingTake ? [readingTake.id] : [])),
  );
  /** Beside the recorder, the script gets its place back while recording. */
  const scriptWanted = isDesktop && micLive && talk.script !== "";
  const feedbackShown = !!readingTake && !away && !scriptWanted;
  /** A narrow window showing feedback: the rest steps aside. */
  const readingScreen = feedbackShown && !isDesktop;
  const aside = away || readingScreen;
  const feedbackBack = useBackGuard({
    armed: readingScreen,
    held: false,
    onHeld: () => {},
    onBack: closeFeedback,
  });
  const limit = timeLimitLabel(talk.timeLimitMinSec, talk.timeLimitMaxSec);

  const names = takeNames(takes);
  const answers = takes.filter((take) => take.practice).length;
  const plan = (
    <CountdownPlan
      talkDate={talk.talkDate}
      hasQa={talk.hasQa}
      takes={takes}
      fixTitles={analysis?.fixTitles ?? []}
    />
  );
  const pair = takes.flatMap((take, index): NamedTake[] =>
    compared?.includes(take.id) ? [{ ...take, name: names[index]! }] : [],
  );
  const comparing: [NamedTake, NamedTake] | null =
    isDesktop && pair.length === 2 ? [pair[0]!, pair[1]!] : null;
  // Over for good once the window is narrow or one of the takes has gone.
  if (compared && !comparing) setCompared(null);

  function closeFeedback() {
    const id = reading;
    // Closed first, so the button is there to take focus back.
    flushSync(() => setReading(null));
    document.querySelector<HTMLElement>(`[data-feedback="${id}"]`)?.focus();
  }

  function toggleFeedback(id: string) {
    if (id === reading) return feedbackBack.leave(closeFeedback);
    setCompared(null);
    setReading(id);
  }

  function openComparison(ids: [string, string]) {
    setReading(null);
    setCompared(ids);
    setOpenings((count) => count + 1);
  }

  function closeComparison() {
    // Closed first, so focus doesn't leave with it.
    flushSync(() => setCompared(null));
    compareButton.current?.focus();
  }

  /** A narrow window's recording screen. */
  function openRecorder() {
    setReturned(null);
    setVisit((visit) => visit + 1);
    setRecording(true);
  }

  function practise(question: string) {
    setPrompt(question);
    // Beside the script, the recorder is already there.
    if (!isDesktop) openRecorder();
  }

  const questions = analysis && (
    <Questions
      talk={talk}
      {...predicted}
      blocked={
        engaged || micLive
          ? "Save or discard your recording to practise a question."
          : null
      }
      onPractise={practise}
    />
  );

  useEffect(() => {
    if (takeHeadingFocus()) heading.current?.focus();
  }, []);

  useEffect(() => {
    if (!recording && returned === "left") recordButton.current?.focus();
  }, [recording, returned]);

  function onEngagedChange(next: boolean) {
    setEngaged(next);
    if (next) {
      setRecording(true);
      setReturned(null);
    } else if (isDesktop) {
      // A narrow window's screen stays until it is left.
      setRecording(false);
    }
  }

  return (
    <main
      className={cx(
        "mx-auto flex w-full flex-1 flex-col outline-none max-lg:max-w-xl lg:max-w-6xl lg:gap-5 lg:px-8 lg:py-6",
        !aside && "max-lg:pb-8 sm:max-lg:pt-6",
      )}
    >
      {!aside && (
        <header
          data-surface="narrow-block"
          className="flex flex-col max-lg:rounded-b-xl max-lg:bg-block max-lg:px-gutter max-lg:pt-3 max-lg:pb-6 max-lg:text-onblock sm:max-lg:rounded-xl"
        >
          <BackLink href="/talks" label="Talks" />
          <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-end lg:justify-between lg:gap-x-6 lg:gap-y-3">
            <h1
              ref={heading}
              tabIndex={-1}
              className="mt-4 mb-4 min-w-0 rounded-sm text-4xl wrap-anywhere lg:m-0 lg:text-3xl"
            >
              {talk.title}
            </h1>
            <ul
              aria-label="About this talk"
              className="mb-6 flex min-w-0 flex-wrap gap-2 lg:mb-1"
            >
              {[
                talk.talkDate && <TalkCountdown date={talk.talkDate} />,
                talk.audience,
                TALK_TYPE_LABELS[talk.type],
                limit,
                talk.hasQa && "Q&A",
              ].map(
                (fact, index) =>
                  fact && (
                    <li key={index} className="max-w-full">
                      <Badge className="max-w-full">
                        <span className="truncate lg:max-w-60">{fact}</span>
                      </Badge>
                    </li>
                  ),
              )}
            </ul>
          </div>
          <div className="mb-4 flex flex-wrap gap-2 lg:mt-3 lg:mb-0">
            <GuardedLink
              href={`/talks/${talk.id}/opening`}
              className={buttonClasses({ variant: "ghost", size: "sm" })}
            >
              Nail your opening
            </GuardedLink>
            <GuardedLink
              href={`/talks/${talk.id}/edit`}
              className={buttonClasses({ variant: "ghost", size: "sm" })}
            >
              Edit details
            </GuardedLink>
          </div>
          {first && (
            <PrivacyNote analysis={privacy} className="mb-4 lg:hidden" />
          )}
          <Button
            ref={recordButton}
            size="lg"
            className="lg:hidden"
            onClick={() => {
              setPrompt(null);
              openRecorder();
            }}
          >
            Record a take
          </Button>
        </header>
      )}

      {comparing && (
        <CompareTakes
          // Fresh each time it is asked for, so it takes focus again.
          key={openings}
          takes={comparing}
          limitSec={{ min: talk.timeLimitMinSec, max: talk.timeLimitMaxSec }}
          silenced={micLive}
          onClose={closeComparison}
          feedback={analysis && { entries, onRefresh: refresh }}
        />
      )}

      <div className="flex flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start lg:gap-5">
        {/* Kept when narrow, only hidden, so nothing typed here is lost. */}
        {/* An editor left open stays in sight, with any question it asks. */}
        <div
          className={cx(
            "flex min-w-0 flex-col gap-4",
            script.editing || readingScreen
              ? "max-lg:px-4 max-lg:pt-5"
              : "max-lg:hidden",
          )}
        >
          {/* Wide: at the top, where today's task is seen. */}
          {isDesktop && (
            <div
              hidden={feedbackShown || scriptWanted}
              className="empty:hidden"
            >
              {plan}
            </div>
          )}
          {readingTake && (
            // One place at every width, so resizing never remounts it.
            <FeedbackPanel
              key={readingTake.id}
              take={readingTake}
              name={names[readingIndex]!}
              entry={entries[readingTake.id]}
              narrow={!isDesktop}
              hidden={!feedbackShown}
              silenced={micLive}
              deliverySlot={isDesktop ? rail : null}
              onRefresh={() => refresh(readingTake.id)}
              onClose={() => feedbackBack.leave(closeFeedback)}
            />
          )}
          {/* An editor left open stays in sight, below any feedback. */}
          <div className="contents" hidden={feedbackShown && !script.editing}>
            <ScriptPanel talk={talk} onStateChange={setScript} />
            <div className="contents max-lg:hidden">
              <DeskNotes talk={talk} />
            </div>
            {isDesktop && questions}
          </div>
        </div>

        <div
          className={cx(
            "flex min-w-0 flex-1 flex-col lg:gap-5",
            !aside && "max-lg:gap-6 max-lg:px-4 max-lg:pt-5",
            readingScreen && "max-lg:hidden",
          )}
        >
          {unverified && !aside && <VerifyEmailNotice {...unverified} />}
          {/* One place at every width, so resizing never remounts it. */}
          {(isDesktop || recording) && (
            <TakeRecorder
              inline={isDesktop}
              userId={userId}
              talk={talk}
              takeName={
                prompt
                  ? practiceName(answers)
                  : takeName(takes.length - answers)
              }
              first={first}
              privacy={privacy}
              allowance={analysis?.allowance}
              agreed={agreed}
              onAgreed={() => setAgreed(true)}
              onEngagedChange={onEngagedChange}
              onMicChange={setMicLive}
              revealKey={openings}
              prompt={prompt}
              onClearPrompt={() => setPrompt(null)}
              onLeave={() => {
                setPrompt(null);
                setReturned("left");
                setRecording(false);
              }}
              onSaved={() => {
                setPrompt(null);
                router.refresh();
                setReturned("saved");
                setRecording(false);
              }}
            />
          )}
          {wrapUp && talk.talkDate && (
            // Only hidden while away, so a note half written is kept.
            <div hidden={aside} className="empty:hidden">
              <WrapUp
                talk={{ ...talk, talkDate: talk.talkDate }}
                takes={takes}
                {...wrapUp}
              />
            </div>
          )}
          {/* Fresh after each visit to the recording screen: nothing playing. */}
          <div
            key={visit}
            hidden={aside}
            className="flex flex-1 flex-col gap-6 lg:gap-5"
          >
            {!isDesktop && plan}
            <TakesList
              takes={takes}
              savedNotice={returned === "saved" ? "Take saved." : ""}
              silenced={micLive || aside}
              onCompare={isDesktop ? openComparison : undefined}
              compareRef={compareButton}
              feedback={
                analysis && {
                  statusOf,
                  openId: readingTake?.id ?? null,
                  blocked: scriptWanted,
                  onToggle: toggleFeedback,
                }
              }
            />
            {/* Escape closes the feedback from here too: portal events bubble. */}
            <div
              ref={setRail}
              hidden={!feedbackShown}
              className="@container empty:hidden"
            />
            {analysis && (
              <ProgressReel
                takes={takes}
                statusOf={statusOf}
                silenced={micLive || aside}
              />
            )}
            {!isDesktop && questions}
            <TalkNotes talk={talk} />
            <div className="mt-auto flex flex-col gap-4 px-2 sm:mt-4 lg:mt-0 lg:px-0">
              {/* Not twice: beside the recorder it is already said. */}
              {!first && !(isDesktop && privacy === "new") && (
                <PrivacyNote analysis={privacy} className="text-muted" />
              )}
              {(isDesktop && engaged) || script.unsaved ? (
                // Deleting the talk would take the unsaved work with it.
                <p className="text-xs text-muted">
                  {isDesktop && engaged
                    ? "Save or discard your recording to delete this talk."
                    : "Save or cancel your script changes to delete this talk."}
                </p>
              ) : (
                <DeleteTalkButton talkId={talk.id} />
              )}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

/** What was written at setup besides the script, open beneath it. */
function DeskNotes({ talk }: { talk: TalkSummary }) {
  const { description, audience, goals } = talk;
  if (!description && !audience && goals.length === 0) return null;
  return (
    <section
      aria-label="Your notes"
      className="flex flex-col gap-4 rounded-lg bg-surf p-5 wrap-anywhere"
    >
      <h2 className="text-xl">Your notes</h2>
      <NoteFields talk={talk} />
    </section>
  );
}

function NoteFields({ talk }: { talk: TalkSummary }) {
  const { description, audience, goals } = talk;
  return (
    <>
      {description && (
        <p className="max-w-prose whitespace-pre-wrap">{description}</p>
      )}
      {audience && (
        <div>
          <h3 className="mb-2 text-base">Audience</h3>
          <p>{audience}</p>
        </div>
      )}
      {goals.length > 0 && (
        <div>
          <h3 className="mb-2 text-base">Goals</h3>
          <ul className="list-disc pl-5">
            {goals.map((goal, index) => (
              <li key={index}>{goal}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** What was written at setup, folded away. */
function TalkNotes({ talk }: { talk: TalkSummary }) {
  const { description, audience, goals, script } = talk;
  if (!description && !audience && !script && goals.length === 0) return null;
  return (
    <details className="group rounded-lg bg-surf px-4 lg:hidden">
      <Summary className="font-display text-lg font-extrabold">
        Your notes
      </Summary>
      <div className="flex flex-col gap-4 pb-4 wrap-anywhere">
        <NoteFields talk={talk} />
        {script && (
          <div>
            <h3 className="mb-2 text-base">Script or outline</h3>
            <p className="whitespace-pre-wrap">{script}</p>
          </div>
        )}
      </div>
    </details>
  );
}
