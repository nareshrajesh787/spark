"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { BackIcon } from "@/components/ui/icons";
import { TALK_MAX_MS } from "@/recording/limits";
import { RecordPanel, type RecordedFile } from "@/recording/RecordPanel";
import {
  discardPending,
  pendingTake,
  saveRecording,
  tooLargeMessage,
  type PendingTake,
} from "@/takes/save-recording";
import { useBackGuard } from "./use-back-guard";
import { PrivacyNote } from "./PrivacyNote";
import type { TalkSummary } from "./TalkScreen";
import { useUnloadWarning } from "./use-unload-warning";

/** The recording screen: record or choose a file, then save it as a take. */
export function TakeRecorder({
  userId,
  talk,
  takeName,
  first,
  onLeave,
  onSaved,
}: {
  userId: string;
  talk: TalkSummary;
  takeName: string;
  first: boolean;
  onLeave: () => void;
  onSaved: () => void;
}) {
  const [take, setTake] = useState<PendingTake | null>(null);
  const [recording, setRecording] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [leaving, setLeaving] = useState(false);
  /** The save under way. Aborted if the screen goes away. */
  const attempt = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const leaveButton = useRef<HTMLButtonElement>(null);
  const questionId = useId();

  const unsaved = recording || take !== null;
  useUnloadWarning(unsaved);
  const leave = useBackGuard({
    held: unsaved || saving,
    onHeld: () => setLeaving(true),
    onBack: onLeave,
  });

  useEffect(() => heading.current?.focus(), []);
  useEffect(() => () => attempt.current?.abort(), []);

  /** Gives up the take in hand, if any, for `next`. */
  function replace(next: PendingTake | null) {
    discardPending(take);
    setTake(next);
    setError(next && tooLargeMessage(next.blob));
    setSignedOut(false);
  }

  const onComplete = (file: RecordedFile) => replace(pendingTake(file));
  function onClear() {
    replace(null);
    // Recording anew answers a question about leaving.
    setLeaving(false);
  }

  function discardAndLeave() {
    discardPending(take);
    leave(onLeave);
  }

  async function save() {
    if (!take || saving) return;
    const controller = new AbortController();
    attempt.current = controller;
    setSaving(true);
    setProgress(0);
    setError(null);
    setSignedOut(false);
    setLeaving(false);
    const outcome = await saveRecording(take, {
      userId,
      talkId: talk.id,
      signal: controller.signal,
      onProgress: setProgress,
    });
    if (controller.signal.aborted) return;
    if (outcome.ok) {
      // Still "saving" until the screen closes, so nothing else starts.
      setTake(null);
      leave(onSaved);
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
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center gap-3 px-gutter pt-3 pb-6 text-center">
      <div className="flex w-full items-center justify-between gap-3">
        <button
          ref={leaveButton}
          type="button"
          // The take may be saved at any moment, so it can't be discarded.
          disabled={saving}
          onClick={() => (unsaved ? setLeaving(true) : leave(onLeave))}
          className="inline-flex min-h-control-sm cursor-pointer items-center gap-1 rounded-md pr-3 text-sm font-semibold disabled:cursor-wait disabled:opacity-55"
        >
          <BackIcon />
          Leave
        </button>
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
          aria-labelledby={questionId}
          className="flex w-full flex-col items-center gap-3 rounded-lg bg-surf p-4"
        >
          <p id={questionId} className="font-semibold">
            Leave without saving? This recording will be lost.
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
                setLeaving(false);
                leaveButton.current?.focus();
              }}
            >
              Stay here
            </Button>
          </div>
        </div>
      )}

      <h1
        ref={heading}
        tabIndex={-1}
        className="mt-2 max-w-full rounded-sm text-2xl wrap-anywhere"
      >
        {talk.title}
      </h1>
      {first && <PrivacyNote className="max-w-sm text-muted" />}

      <RecordPanel
        maxDurationMs={TALK_MAX_MS}
        targetMs={
          talk.timeLimitMaxSec === null
            ? undefined
            : talk.timeLimitMaxSec * 1000
        }
        onComplete={onComplete}
        onClear={onClear}
        onRecordingChange={setRecording}
        locked={saving}
        replaceWarning={
          take ? "This take isn’t saved. Discard it and record again?" : null
        }
        actions={
          take && (
            <div className="flex w-full flex-col gap-3">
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
            </div>
          )
        }
      />
    </main>
  );
}
