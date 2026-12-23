"use client";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { useNavGuard } from "@/components/shell/nav-guard";
import { ConsentGate } from "@/consent/ConsentGate";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { BackIcon } from "@/components/ui/icons";
import {
  OPENING_MAX_MS,
  PRACTICE_MAX_MS,
  TALK_MAX_MS,
} from "@/recording/limits";
import { RecordPanel, type RecordedFile } from "@/recording/RecordPanel";
import {
  discardPending,
  pendingTake,
  saveRecording,
  tooLargeMessage,
  type PendingTake,
} from "@/takes/save-recording";
import { useBackGuard } from "@/components/shell/back-guard";
import { monthDay } from "./analysis/format";
import { PrivacyNote, type PrivacyAnalysis } from "./PrivacyNote";
import type { TalkSummary } from "./TalkScreen";
import { useUnloadWarning } from "@/components/shell/use-unload-warning";

const LOSE = "Leave without saving? This recording will be lost.";

/** What is left of the month's feedback minutes, and when they reset. */
export type Allowance = { msLeft: number; resetsAt: string };

function MinutesLeft({ msLeft, resetsAt }: Allowance) {
  const reset = monthDay(new Date(resetsAt));
  const minutes = Math.floor(msLeft / 60_000);
  const none = `You can still record and save. Your minutes reset ${reset}.`;
  return (
    <p className="max-w-sm text-xs text-muted">
      {minutes > 0
        ? `${minutes} ${minutes === 1 ? "minute" : "minutes"} of feedback left this month. It resets ${reset}.`
        : msLeft > 0
          ? `Less than a minute of feedback left this month. ${none}`
          : `No feedback minutes left this month. ${none}`}
    </p>
  );
}

/** Lets a take be heard before it is saved. It never leaves the browser. */
function UnsavedPlayer({ blob }: { blob: Blob }) {
  const load = useCallback(
    (player: HTMLAudioElement) => {
      const url = URL.createObjectURL(blob);
      player.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [blob],
  );
  return (
    <div className="flex w-full flex-col gap-1.5 text-sm font-semibold">
      <span aria-hidden="true">Listen before saving</span>
      <audio
        ref={load}
        controls
        preload="metadata"
        aria-label="Unsaved recording"
        className="w-full"
      />
    </div>
  );
}

/**
 * Record or choose a file, then save it as a take. A screen of its own on a
 * narrow window; `inline` beside the script on a wide one. It can switch
 * between the two while holding a recording, so must stay mounted as it does.
 */
export function TakeRecorder({
  inline,
  userId,
  talk,
  takeName,
  first,
  privacy = "off",
  allowance,
  agreed = true,
  onAgreed,
  onEngagedChange,
  onMicChange,
  revealKey,
  prompt = null,
  onClearPrompt,
  onLeave,
  onSaved,
  session,
}: {
  inline: boolean;
  userId: string;
  /** For a practice session there is no talk, and `id` is null. */
  talk: Pick<TalkSummary, "title" | "timeLimitMaxSec"> & { id: string | null };
  /** The practice session being recorded. */
  session?: {
    /** An attempt at the talk's opening, rather than a practice session. */
    kind?: "opening";
    promptId?: string;
    prompt: string;
    goal: string;
    speakSec: number;
    /** Said about what is sent, in place of the talk's note. */
    note: ReactNode;
    /** What leaving a narrow window's screen is called. */
    leaveLabel?: string;
  };
  takeName: string;
  first: boolean;
  /** What the privacy note is to say about analysis. */
  privacy?: PrivacyAnalysis;
  /** Given only while analysis is switched on. */
  allowance?: Allowance;
  /** Until then there is nothing to record or upload with. */
  agreed?: boolean;
  onAgreed?: () => void;
  /** Whether there is anything here that unmounting would lose. */
  onEngagedChange: (engaged: boolean) => void;
  /** The microphone has been asked for, or is recording. */
  onMicChange: (live: boolean) => void;
  /** Changes when the record button may have been pushed out of view. */
  revealKey: number;
  /** A question to answer aloud, shown while recording. */
  prompt?: string | null;
  onClearPrompt?: () => void;
  /** The screen is to close. Never called while `inline`. */
  onLeave: () => void;
  onSaved: (takeId: string) => void;
}) {
  const [take, setTake] = useState<PendingTake | null>(null);
  const [recording, setRecording] = useState(false);
  /** Counts the recordings started, to tell one under way from the next. */
  const [started, setStarted] = useState(0);
  const [busy, setBusy] = useState(false);
  /** Counts the recordings finished with; each gets a fresh panel. */
  const [round, setRound] = useState(0);
  const [focusPanel, setFocusPanel] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  /** What asked to leave: the Leave button, or browser Back. */
  const [leaving, setLeaving] = useState<"button" | "back" | null>(null);
  /** The save under way. Aborted if the screen goes away. */
  const attempt = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const leaveButton = useRef<HTMLButtonElement>(null);
  const discardButton = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const questionId = useId();
  const discardId = useId();
  const promptId = useId();

  const unsaved = recording || take !== null;
  const held = unsaved || saving;
  useUnloadWarning(unsaved);
  useNavGuard(held, LOSE);
  const back = useBackGuard({
    // A screen of its own always catches Back; inline, only to protect work.
    armed: !inline || held,
    held,
    onHeld: () => setLeaving("back"),
    // Only a screen of its own is armed with nothing to lose.
    onBack: () => onLeave(),
    discard: () => {
      discardPending(take);
      reset();
    },
    work: recording
      ? `recording ${started}`
      : `${saving ? "saving" : "take"} ${take?.takeId}`,
  });

  const engaged = held || busy;
  const reportEngaged = useEffectEvent((value: boolean) =>
    onEngagedChange(value),
  );
  useLayoutEffect(() => {
    reportEngaged(engaged);
  }, [engaged]);

  const openedAsScreen = useRef(!inline);
  useEffect(() => {
    if (openedAsScreen.current) heading.current?.focus();
  }, []);
  useEffect(() => () => attempt.current?.abort(), []);
  const promptBox = useRef<HTMLDivElement>(null);
  // A question chosen: focus has it read out, and brings it to where the answer
  // is recorded. After the heading's own focus, so this one stands.
  useEffect(() => {
    if (prompt) promptBox.current?.focus();
  }, [prompt]);

  /** Gives up the take in hand, if any, for `next`. */
  function replace(next: PendingTake | null) {
    discardPending(take);
    setTake(next);
    setError(next && tooLargeMessage(next.blob));
    setSignedOut(false);
    setDiscarding(false);
  }

  /** Empties the recorder, ready for the next take. */
  function reset({ focus = false } = {}) {
    setTake(null);
    setRecording(false);
    setBusy(false);
    setSaving(false);
    setError(null);
    setSignedOut(false);
    setLeaving(null);
    setDiscarding(false);
    setFocusPanel(focus);
    setRound((round) => round + 1);
  }

  const onComplete = (file: RecordedFile) =>
    replace(
      session
        ? pendingTake(file, session.kind ?? "practice", session.promptId)
        : pendingTake(file, prompt ? "practice" : "talk"),
    );
  function onClear() {
    replace(null);
    // Recording anew answers a question about leaving.
    setLeaving(null);
  }

  function discard() {
    discardPending(take);
    reset({ focus: true });
  }

  function discardAndLeave() {
    // A narrow window's screen only closes, unless leaving the page has been
    // agreed to elsewhere.
    if (leaving === "back" && (inline || back.agreedElsewhere())) {
      // Kept until anything else on the page has been asked about too.
      setLeaving(null);
      return back.proceed();
    }
    discardPending(take);
    // The Leave button was pressed before the window widened: nowhere to go.
    if (inline) return reset({ focus: true });
    back.leave(onLeave);
  }

  async function save() {
    if (!take || saving) return;
    const controller = new AbortController();
    attempt.current = controller;
    setSaving(true);
    setProgress(0);
    setError(null);
    setSignedOut(false);
    setLeaving(null);
    setDiscarding(false);
    let savedId = take.takeId;
    const outcome = await saveRecording(take, {
      onSaved: (id) => (savedId = id),
      userId,
      talkId: talk.id,
      signal: controller.signal,
      onProgress: setProgress,
    });
    if (controller.signal.aborted) return;
    if (outcome.ok) {
      // Still "saving" until the history entry is used up, so nothing else
      // starts.
      setTake(null);
      back.leave(() => {
        reset();
        onSaved(savedId);
      });
    } else {
      setSaving(false);
      setTake(outcome.next);
      setError(outcome.error);
      setSignedOut(outcome.signedOut ?? false);
    }
  }

  const tooLarge = take !== null && tooLargeMessage(take.blob) !== null;
  const saveLabel = saving
    ? "Saving…"
    : take?.stage === "uploaded"
      ? "Try saving again"
      : error
        ? "Try again"
        : "Save take";

  return (
    <div
      ref={root}
      data-recorder
      tabIndex={-1}
      className={cx(
        "flex w-full flex-col items-center gap-3 text-center",
        inline
          ? "rounded-xl border-2 border-line p-5"
          : "mx-auto max-w-xl flex-1 px-gutter pt-3 pb-6",
      )}
    >
      {/* Each part keeps its place, present or not, so the panel stays put. */}
      <div className="flex w-full items-center justify-between gap-3">
        {inline ? (
          <h2 className="text-xl">Record</h2>
        ) : (
          <button
            ref={leaveButton}
            type="button"
            // The take may be saved at any moment, so it can't be discarded.
            disabled={saving}
            onClick={() =>
              unsaved ? setLeaving("button") : back.leave(onLeave)
            }
            className="inline-flex min-h-control-sm cursor-pointer items-center gap-1 rounded-md pr-3 text-sm font-semibold disabled:cursor-wait disabled:opacity-55"
          >
            <BackIcon />
            {session?.leaveLabel ?? "Leave"}
          </button>
        )}
        <Badge>{takeName}</Badge>
      </div>

      {leaving && saving && (
        <p role="alert" className="text-sm font-semibold">
          Your take is still saving. Stay here until it finishes.
        </p>
      )}

      {leaving && unsaved && !saving && (
        <div
          role="group"
          data-confirmation
          aria-labelledby={questionId}
          className="flex w-full flex-col items-center gap-3 rounded-lg bg-surf p-4"
        >
          <p id={questionId} className="font-semibold">
            {LOSE}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button variant="danger" size="sm" onClick={discardAndLeave}>
              Leave and discard
            </Button>
            <Button
              variant="ghost"
              size="sm"
              autoFocus
              onClick={() => {
                setLeaving(null);
                (leaveButton.current ?? root.current)?.focus();
              }}
            >
              Stay here
            </Button>
          </div>
        </div>
      )}

      {!inline && (
        <h1
          ref={heading}
          tabIndex={-1}
          className="mt-2 max-w-full rounded-sm text-2xl wrap-anywhere"
        >
          {talk.title}
        </h1>
      )}
      {session && (
        <div className="flex w-full flex-col items-center gap-2 rounded-lg bg-surf p-4">
          <p className="max-w-prose font-display text-xl font-extrabold wrap-anywhere">
            {session.prompt}
          </p>
          <p className="max-w-prose text-sm">{session.goal}</p>
        </div>
      )}
      {/* The consent card says this itself. */}
      {agreed && session?.note}
      {agreed && !session && (first || privacy === "new") && (
        <PrivacyNote analysis={privacy} className="max-w-sm text-muted" />
      )}
      {agreed && !recording && allowance && <MinutesLeft {...allowance} />}
      {/* Kept while recording, when it says when to stop. */}
      {agreed && first && !prompt && !take && (
        <p className="max-w-sm rounded-lg bg-surf px-4 py-2 font-semibold">
          Start short: 30 to 60 seconds is plenty for a first take.
        </p>
      )}

      {prompt && (
        <div
          ref={promptBox}
          role="group"
          tabIndex={-1}
          aria-labelledby={promptId}
          className="flex w-full flex-col items-center gap-1 rounded-lg bg-surf p-4"
        >
          <span id={promptId} className="text-xs font-semibold text-muted">
            Question to answer
          </span>
          <p className="max-w-prose font-display text-xl font-extrabold wrap-anywhere">
            {prompt}
          </p>
          {inline && !unsaved && (
            <button
              type="button"
              onClick={() => {
                onClearPrompt?.();
                root.current?.focus();
              }}
              className="inline-flex min-h-control-sm cursor-pointer items-center rounded-md px-3 text-sm font-semibold underline underline-offset-4"
            >
              Clear question
            </button>
          )}
        </div>
      )}

      {!agreed ? (
        <ConsentGate
          onAgreed={() => {
            setFocusPanel(true);
            onAgreed?.();
          }}
        />
      ) : (
        <RecordPanel
          key={round}
          focusOnMount={focusPanel}
          // A longer answer would be refused on saving.
          maxDurationMs={
            session?.kind === "opening"
              ? OPENING_MAX_MS
              : prompt || session
                ? PRACTICE_MAX_MS
                : TALK_MAX_MS
          }
          targetMs={
            // The talk's limit is not an answer's.
            session
              ? session.speakSec * 1000
              : prompt || talk.timeLimitMaxSec === null
                ? undefined
                : talk.timeLimitMaxSec * 1000
          }
          onComplete={onComplete}
          onClear={onClear}
          onRecordingChange={(next) => {
            setRecording(next);
            if (next) setStarted((count) => count + 1);
          }}
          onBusyChange={setBusy}
          onMicChange={onMicChange}
          desktopControls={inline}
          revealKey={revealKey}
          locked={saving}
          replaceWarning={
            take ? "This take isn’t saved. Discard it and record again?" : null
          }
          actions={
            take && (
              <div className="flex w-full flex-col gap-3">
                <UnsavedPlayer blob={take.blob} />
                {saving && (
                  <label className="flex flex-col gap-1.5 text-sm font-semibold">
                    {take.stage === "uploaded"
                      ? "Saving your take…"
                      : `Uploading… ${Math.round(progress)}%`}
                    <progress max={100} value={progress} className="progress" />
                  </label>
                )}
                {!saving && error && (
                  <p role="alert" className="text-sm font-semibold text-danger">
                    {error}
                  </p>
                )}
                {!saving && signedOut && (
                  // A new tab, so this one keeps the recording.
                  <a
                    href="/sign-in"
                    target="_blank"
                    rel="noopener"
                    className="inline-flex min-h-control-sm items-center justify-center text-sm font-semibold underline underline-offset-4"
                  >
                    Sign in (opens a new tab)
                  </a>
                )}
                {!tooLarge && (
                  <Button size="lg" loading={saving} onClick={save}>
                    {saveLabel}
                  </Button>
                )}
                {inline &&
                  !saving &&
                  (discarding ? (
                    <div
                      role="group"
                      data-confirmation
                      aria-labelledby={discardId}
                      className="flex flex-col items-center gap-3 rounded-lg bg-surf p-4"
                    >
                      <p id={discardId} className="font-semibold">
                        Discard this recording? It will be lost.
                      </p>
                      <div className="flex flex-wrap justify-center gap-3">
                        <Button variant="danger" size="sm" onClick={discard}>
                          Discard
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          autoFocus
                          onClick={() => {
                            // Back first, so focus has somewhere to return to.
                            flushSync(() => setDiscarding(false));
                            discardButton.current?.focus();
                          }}
                        >
                          Keep it
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <button
                      ref={discardButton}
                      type="button"
                      onClick={() => setDiscarding(true)}
                      className="inline-flex min-h-control-sm cursor-pointer items-center justify-center self-center rounded-md px-3 text-sm font-semibold underline underline-offset-4"
                    >
                      Discard recording
                    </button>
                  ))}
              </div>
            )
          }
        />
      )}
    </div>
  );
}
