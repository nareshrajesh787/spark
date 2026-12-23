"use client";

// The first 30 seconds of a talk, said again and again, two attempts side by
// side. Attempts are takes of their own kind, counted nowhere else.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  VerifyEmailNotice,
  type UnverifiedEmail,
} from "@/account/VerifyEmailNotice";
import { BackGuardProvider, useBackGuard } from "@/components/shell/back-guard";
import { useIsDesktop } from "@/components/shell/use-is-desktop";
import { BackLink } from "@/components/ui/BackLink";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { OPENING_TARGET_MS } from "@/recording/limits";
import { CompareTakes, type NamedTake } from "../CompareTakes";
import { FeedbackPanel } from "../analysis/FeedbackPanel";
import { useAnalyses, type Entry } from "../analysis/use-analyses";
import { OPENINGS_USED_UP } from "@/takes/limits";
import { OPENING_SENT, OpeningPrivacyNote } from "../PrivacyNote";
import { TakeRecorder, type Allowance } from "../TakeRecorder";
import { TakesList, type TakeSummary } from "../TakesList";

type Props = {
  userId: string;
  talk: { id: string; title: string; script: string };
  analysisOn: boolean;
  consented?: boolean;
  /** Given only while analysis is switched on. */
  allowance?: Allowance;
  unverified?: UnverifiedEmail;
  /** How many more can be saved today. */
  attemptsLeft: number;
  /** Oldest first. */
  attempts: TakeSummary[];
};

/** About 30 seconds at a steady pace. */
const OPENING_WORDS = 70;

/** What of the script is said in the first 30 seconds or so. */
export function openingLines(script: string): string {
  const words = script.split(/\s+/).filter(Boolean);
  if (words.length <= OPENING_WORDS) return words.join(" ");
  const first = words.slice(0, OPENING_WORDS);
  const end = first.findLastIndex((word) => /[.!?]["”’)]?$/.test(word));
  // A sentence end too early would leave most of the half minute unscripted.
  if (end >= OPENING_WORDS / 2) return `${first.slice(0, end + 1).join(" ")} …`;
  return `${first.join(" ")} …`;
}

export function OpeningScreen(props: Props) {
  return (
    <BackGuardProvider>
      <Opening {...props} />
    </BackGuardProvider>
  );
}

function Opening({
  userId,
  talk,
  analysisOn,
  consented = true,
  allowance,
  unverified,
  attemptsLeft,
  attempts,
}: Props) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const [agreed, setAgreed] = useState(consented);
  /** A narrow window's recording screen is open. */
  const [recording, setRecording] = useState(false);
  const [micLive, setMicLive] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  /** The attempts chosen to compare; by default, and if deleted, the latest. */
  const [chosen, setChosen] = useState<[string?, string?]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const names = attempts.map((_, index) => `Attempt ${index + 1}`);
  const named: NamedTake[] = attempts.map((take, index) => ({
    ...take,
    name: names[index]!,
  }));
  const pick = (id: string | undefined, fallback: number) =>
    named.find((take) => take.id === id) ?? named.at(fallback)!;
  let pair: [NamedTake, NamedTake] | null = null;
  if (named.length >= 2) {
    const one = pick(chosen[0], -2);
    let other = pick(chosen[1], -1);
    if (other === one) other = named.findLast((take) => take !== one)!;
    pair =
      named.indexOf(one) < named.indexOf(other) ? [one, other] : [other, one];
  }
  const readingIndex = analysisOn
    ? attempts.findIndex((take) => take.id === reading)
    : -1;
  const readingTake = attempts[readingIndex];
  const { entries, statusOf, refresh } = useAnalyses(
    attempts,
    !analysisOn
      ? []
      : [
          ...new Set([
            ...(pair?.map((take) => take.id) ?? []),
            ...(readingTake ? [readingTake.id] : []),
          ]),
        ],
  );
  const away = !isDesktop && recording;
  const readingScreen = !isDesktop && !!readingTake;
  const feedbackBack = useBackGuard({
    armed: readingScreen,
    held: false,
    onHeld: () => {},
    onBack: closeFeedback,
  });

  useEffect(() => {
    heading.current?.focus();
  }, []);

  function closeFeedback() {
    const id = reading;
    flushSync(() => setReading(null));
    document.querySelector<HTMLElement>(`[data-feedback="${id}"]`)?.focus();
  }

  const recorder = (
    <TakeRecorder
      inline={isDesktop}
      userId={userId}
      talk={{ id: talk.id, title: talk.title, timeLimitMaxSec: null }}
      session={{
        kind: "opening",
        prompt: openingLines(talk.script) || "Say your first 30 seconds.",
        goal: "Stop at about 30 seconds, listen back and go again.",
        speakSec: OPENING_TARGET_MS / 1000,
        note: (
          <OpeningPrivacyNote
            analysis={analysisOn}
            className="max-w-sm text-muted"
          />
        ),
      }}
      takeName={`Attempt ${attempts.length + 1}`}
      first={false}
      agreed={agreed}
      onAgreed={() => setAgreed(true)}
      allowance={allowance}
      onEngagedChange={(engaged) => {
        if (engaged) setSaved(false);
      }}
      onMicChange={setMicLive}
      revealKey={0}
      onLeave={() => setRecording(false)}
      onSaved={() => {
        setRecording(false);
        setSaved(true);
        // The new attempt against the one before it.
        setChosen([]);
        router.refresh();
      }}
    />
  );

  return (
    <main
      className={cx(
        "mx-auto flex w-full flex-1 flex-col gap-5 outline-none max-lg:max-w-xl lg:max-w-6xl lg:px-8 lg:py-6",
        !away && "px-gutter pt-3 pb-10",
      )}
    >
      {!away && !readingScreen && (
        <header className="flex flex-col items-start gap-2">
          <BackLink href={`/talks/${talk.id}`} label="Your talk" />
          <h1
            ref={heading}
            tabIndex={-1}
            className="rounded-sm text-3xl wrap-anywhere"
          >
            Nail your opening
          </h1>
          <p className="max-w-prose wrap-anywhere">
            Say the first 30 seconds of {talk.title} until it lands. These
            attempts aren’t counted as takes.
          </p>
          {unverified && <VerifyEmailNotice {...unverified} />}
          {attemptsLeft > 0 ? (
            <Button
              size="lg"
              className="mt-2 self-stretch lg:hidden"
              onClick={() => setRecording(true)}
            >
              {attempts.length ? "Go again" : "Record an attempt"}
            </Button>
          ) : (
            <p className="font-semibold lg:hidden">{OPENINGS_USED_UP}</p>
          )}
        </header>
      )}
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start lg:gap-5">
        <div className={cx("flex min-w-0 flex-col gap-4", away && "hidden")}>
          <p role="status" className="font-semibold empty:sr-only">
            {saved && !recording ? "Attempt saved." : ""}
          </p>
          {readingTake && (
            <FeedbackPanel
              key={readingTake.id}
              session
              backLabel="Back to your attempts"
              sentNote={OPENING_SENT}
              take={readingTake}
              name={names[readingIndex]!}
              entry={entries[readingTake.id]}
              narrow={!isDesktop}
              hidden={false}
              silenced={micLive}
              onRefresh={() => refresh(readingTake.id)}
              onClose={() => feedbackBack.leave(closeFeedback)}
            />
          )}
          {!readingScreen &&
            (pair ? (
              <CompareTakes
                key={pair.map((take) => take.id).join()}
                title="Side by side"
                takes={pair}
                limitSec={{ min: null, max: null }}
                silenced={micLive}
                feedback={
                  analysisOn ? { entries, onRefresh: refresh } : undefined
                }
                measured={
                  analysisOn
                    ? (take) => <Measured entry={entries[take.id]} />
                    : undefined
                }
              >
                {named.length > 2 && (
                  <div className="grid grid-cols-2 gap-3">
                    {(["Compare", "With"] as const).map((label, side) => (
                      <label
                        key={label}
                        className="flex min-w-0 flex-col gap-1 text-sm font-semibold"
                      >
                        {label}
                        <select
                          value={pair[side]!.id}
                          onChange={(event) => {
                            const next: [string, string] = [
                              pair[0].id,
                              pair[1].id,
                            ];
                            // Choosing the other side's swaps them.
                            if (next[1 - side] === event.target.value) {
                              next[1 - side] = next[side]!;
                            }
                            next[side] = event.target.value;
                            setChosen(next);
                          }}
                          className="min-h-control-sm w-full rounded-md border-2 border-control bg-bg px-3 text-base font-normal"
                        >
                          {named.map((take) => (
                            <option key={take.id} value={take.id}>
                              {take.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                )}
              </CompareTakes>
            ) : (
              <p className="rounded-lg border-2 border-dashed border-line p-5 text-muted max-lg:hidden">
                Record two attempts to hear them side by side.
              </p>
            ))}
        </div>
        <div
          className={cx(
            "flex min-w-0 flex-col gap-4",
            readingScreen && "hidden",
          )}
        >
          {/* One place at every width, so resizing never remounts it. */}
          {(isDesktop || recording) && attemptsLeft > 0 && recorder}
          {isDesktop && attemptsLeft === 0 && (
            <p className="rounded-lg bg-surf p-5 font-semibold">
              {OPENINGS_USED_UP}
            </p>
          )}
          <div className={cx("flex flex-col gap-4", away && "hidden")}>
            <TakesList
              title="Your attempts"
              empty="No attempts yet. Half a minute is all it takes."
              takes={attempts}
              names={names}
              silenced={micLive || away}
              feedback={
                analysisOn
                  ? {
                      statusOf,
                      openId: readingTake?.id ?? null,
                      blocked: false,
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
      </div>
    </main>
  );
}

/** What was measured of one attempt, once it has been. */
function Measured({ entry }: { entry?: Entry }) {
  const measures = entry?.data?.measures;
  if (!measures) return null;
  const first = entry.data?.transcript?.words[0];
  return (
    <dl className="flex flex-col gap-1 text-sm tabular-nums">
      {(
        [
          ["Pace", `${Math.round(measures.speakingWpm)} words a minute`],
          ["Fillers", measures.fillers.length],
          ["Pauses", measures.pauses.length],
          first && [
            "First word after",
            `${(first.startMs / 1000).toFixed(1)} s`,
          ],
        ] as const
      ).map(
        (row) =>
          row && (
            <div
              key={row[0]}
              className="flex flex-wrap justify-between gap-x-2"
            >
              <dt className="text-muted">{row[0]}</dt>
              <dd className="font-semibold">{row[1]}</dd>
            </div>
          ),
      )}
    </dl>
  );
}
