"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { requestAnalysis } from "@/analysis/actions";
import { BackIcon, CloseIcon } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Summary } from "@/components/ui/Summary";
import { PracticeBridge } from "../PracticeBridge";
import { SENT_FOR_FEEDBACK, SESSION_SENT } from "../PrivacyNote";
import type { TakeSummary } from "../TakesList";
import { AskCoach } from "./AskCoach";
import { CoachNote } from "./CoachNote";
import { Delivery } from "./Delivery";
import { isUnderWay, problemText, steps } from "./format";
import { Levels } from "./Levels";
import { MomentPlayer } from "./moments";
import { Progress } from "./Progress";
import { ScriptCoverage } from "./ScriptCoverage";
import { Transcript } from "./Transcript";
import type { AnalysisData } from "./types";
import type { Entry } from "./use-analyses";

type Trouble =
  "signed-out" | "unreachable" | "gone" | "start" | "off" | "consent";

const TROUBLES: Record<Trouble, string> = {
  "signed-out":
    "You’ve been signed out. Sign in in another tab, then try again.",
  unreachable: "We couldn’t reach Spark. Check your connection.",
  gone: "This take’s feedback is no longer available. Reload the page.",
  start: "We couldn’t start your feedback. Try again.",
  off: "Feedback isn’t available right now.",
  consent:
    "Before this take is sent for feedback, open the recorder and agree to the terms.",
};

/**
 * The feedback on one take: the coach's note first, then what was measured.
 * Results appear as the analysis reaches them.
 */
export function FeedbackPanel({
  take,
  name,
  entry = {},
  narrow,
  hidden,
  silenced,
  deliverySlot,
  onRefresh,
  onClose,
  session = false,
  backLabel,
  sentNote,
}: {
  /** What leaving a narrow window's screen is called. */
  backLabel?: string;
  /** What is said to go out, in place of the take's or session's own. */
  sentNote?: string;
  /** Of a practice session: shorter, with no coach to ask. */
  session?: boolean;
  take: TakeSummary;
  name: string;
  entry?: Entry;
  /** A screen of its own, left by going back. */
  narrow: boolean;
  hidden: boolean;
  silenced: boolean;
  /** Where the delivery figures go when there is room beside the feedback. */
  deliverySlot?: HTMLElement | null;
  onRefresh: () => Promise<unknown>;
  /** Absent where the feedback is the page, and there is nothing to close. */
  onClose?: () => void;
}) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [refused, setRefused] = useState<Trouble | null>(null);
  const [sending, startSending] = useTransition();
  const { data, problem } = entry;
  const underWay = !!data && isUnderWay(data.status) && !data.canRetry;
  /** Seen in progress, so what follows is arriving rather than just there. */
  const [watched, setWatched] = useState(false);
  if (underWay && !watched) setWatched(true);
  const trouble = refused ?? problem ?? null;
  // On a narrow window, feedback that can be closed is the whole screen, so it
  // heads it. Otherwise the page has a heading of its own.
  const Heading = narrow && onClose ? "h1" : "h2";

  useEffect(() => heading.current?.focus(), []);

  function send() {
    setRefused(null);
    startSending(async () => {
      try {
        const { status } = await requestAnalysis(take.id);
        if (status === "signed-out") return setRefused("signed-out");
        if (status === "disabled") return setRefused("off");
        if (status === "consent-needed") return setRefused("consent");
        if (status === "not-found") return setRefused("gone");
        if (status === "failed") setRefused("start");
      } catch (thrown) {
        unstable_rethrow(thrown);
        return setRefused("unreachable");
      }
      await onRefresh();
    });
  }

  const now = new Date();
  const progress = underWay ? steps(data) : null;
  const at = progress?.findIndex((step) => step.state === "current") ?? -1;
  const announced =
    progress && at >= 0
      ? `Step ${at + 1} of ${progress.length}: ${progress[at]!.label}`
      : watched && data?.status === "done"
        ? "Your feedback is ready."
        : "";

  return (
    <section
      aria-labelledby={headingId}
      hidden={hidden}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose?.();
      }}
      onFocus={({ target }) => {
        // On focus a browser only brings a text box's caret into view, which
        // leaves the box itself under the player.
        if (target.matches("textarea, input")) {
          target.scrollIntoView?.({ block: "nearest" });
        }
      }}
      className={cx(
        "@container flex min-w-0 flex-col gap-4",
        // Keyboard focus is never left behind the player at the foot.
        "[&_:is(a,button,summary,textarea,input)]:scroll-mb-36",
        watched && "arriving",
      )}
    >
      <div className="flex flex-col gap-1 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-3">
        {narrow && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-control-sm cursor-pointer items-center gap-1 self-start rounded-md pr-3 text-sm font-semibold"
          >
            <BackIcon />
            {backLabel ?? (session ? "Back to practice" : "Back to your talk")}
          </button>
        )}
        <Heading
          ref={heading}
          id={headingId}
          tabIndex={-1}
          className="rounded-sm text-2xl wrap-anywhere lg:text-xl"
        >
          Feedback on {name}
        </Heading>
        {!narrow && onClose && (
          <Button variant="ghost" size="sm" onClick={onClose}>
            <CloseIcon />
            Close feedback
          </Button>
        )}
      </div>
      <p role="status" className="sr-only">
        {announced}
      </p>

      {trouble && !sending && (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 rounded-lg border-2 border-danger bg-surf p-4"
        >
          <p className="font-semibold text-danger">{TROUBLES[trouble]}</p>
          {trouble === "signed-out" && (
            // A new tab, so anything unsaved here is kept.
            <a
              href="/sign-in"
              target="_blank"
              rel="noopener"
              className="inline-flex min-h-control-sm items-center text-sm font-semibold underline underline-offset-4"
            >
              Sign in (opens a new tab)
            </a>
          )}
          {problem && !refused && problem !== "gone" && (
            <Button variant="ghost" size="sm" onClick={() => void onRefresh()}>
              Check again
            </Button>
          )}
        </div>
      )}

      {data === undefined && !problem && (
        <p className="rounded-lg bg-surf p-5 text-muted">
          Opening your feedback…
        </p>
      )}

      {data === null && (
        <div className="flex flex-col items-start gap-3 rounded-xl bg-surf p-6">
          <p className="font-display text-2xl font-extrabold text-balance">
            This take hasn’t had feedback yet
          </p>
          <p className="max-w-prose">
            Spark will give you one or two things to fix, what to keep, and how
            you sounded. It takes a few minutes at most.
          </p>
          <p className="max-w-prose text-sm text-muted">
            {sentNote ?? (session ? SESSION_SENT : SENT_FOR_FEEDBACK)}
          </p>
          <Button loading={sending} onClick={send}>
            Send for feedback
          </Button>
        </div>
      )}

      {data && (
        <MomentPlayer
          takeId={take.id}
          name={name}
          durationMs={data.measures?.durationMs ?? take.durationMs}
          silenced={silenced || hidden}
        >
          <Results
            data={data}
            now={now}
            sending={sending}
            deliverySlot={deliverySlot}
            onRetry={send}
            session={session}
          />
        </MomentPlayer>
      )}
    </section>
  );
}

function Results({
  data,
  now,
  sending,
  deliverySlot,
  onRetry,
  session,
}: {
  session: boolean;
  data: AnalysisData;
  now: Date;
  sending: boolean;
  deliverySlot?: HTMLElement | null;
  onRetry: () => void;
}) {
  const { status, canRetry, talk, coaching, judgment, measures } = data;
  const problem = problemText(data, now);
  const delivery = measures && (
    <Delivery
      measures={measures}
      type={talk.type}
      limitMinSec={talk.timeLimitMinSec}
      limitMaxSec={talk.timeLimitMaxSec}
    />
  );
  const heard = (
    <>
      {/* A portal, so its moments still play in this take's player. */}
      {delivery && deliverySlot
        ? createPortal(delivery, deliverySlot)
        : delivery}
      {data.alignment && <ScriptCoverage alignment={data.alignment} />}
      {data.transcript && data.transcript.words.length > 0 && (
        <Transcript
          words={data.transcript.words}
          type={talk.type}
          measures={measures}
          coaching={coaching}
        />
      )}
    </>
  );
  return (
    <>
      {problem && (
        <div className="flex flex-col items-start gap-3 rounded-xl border-2 border-control bg-surf p-6">
          <h3 className="text-2xl">{problem.title}</h3>
          <p className="max-w-prose">{problem.detail}</p>
          {canRetry && (
            <Button loading={sending} onClick={onRetry}>
              Try again
            </Button>
          )}
        </div>
      )}
      {isUnderWay(status) && !canRetry && <Progress steps={steps(data)} />}
      {coaching && (
        <CoachNote
          takeId={data.takeId}
          coaching={coaching}
          previous={data.previous}
          ratings={data.fixRatings}
        />
      )}
      {judgment && <Levels judgment={judgment} previous={data.previous} />}
      {data.practise && <PracticeBridge {...data.practise} />}
      {session
        ? status === "done" && (
            <details className="group">
              <Summary className="font-semibold">
                How you sounded, and your words
              </Summary>
              <div className="flex flex-col gap-4">{heard}</div>
            </details>
          )
        : heard}
      {!session && status === "done" && coaching && judgment && measures && (
        <AskCoach
          takeId={data.takeId}
          topFix={coaching.fixes[0]?.title ?? "your next fix"}
          durationMs={measures.durationMs}
        />
      )}
    </>
  );
}
