"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { BackIcon } from "@/components/ui/icons";
import { TALK_MAX_MS } from "@/recording/limits";
import { RecordPanel, type RecordedFile } from "@/recording/RecordPanel";
import {
  pendingTake,
  saveRecording,
  tooLargeMessage,
  type PendingTake,
} from "@/takes/save-recording";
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
  const [leaving, setLeaving] = useState(false);
  /** The save under way. Aborted if the screen goes away. */
  const attempt = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const leaveButton = useRef<HTMLButtonElement>(null);
  const questionId = useId();

  const unsaved = recording || take !== null;
  useUnloadWarning(unsaved);

  useEffect(() => heading.current?.focus(), []);
  useEffect(() => () => attempt.current?.abort(), []);

  function onComplete(file: RecordedFile) {
    setTake(pendingTake(file));
    setError(tooLargeMessage(file.blob));
  }

  function onClear() {
    setTake(null);
    setError(null);
  }

  async function save() {
    if (!take || saving) return;
    const controller = new AbortController();
    attempt.current = controller;
    setSaving(true);
    setProgress(0);
    setError(null);
    const outcome = await saveRecording(take, {
      userId,
      talkId: talk.id,
      signal: controller.signal,
      onProgress: setProgress,
    });
    if (controller.signal.aborted) return;
    setSaving(false);
    if (outcome.ok) {
      setTake(null);
      onSaved();
    } else {
      setTake(outcome.next);
      setError(outcome.error);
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
          onClick={() => (unsaved ? setLeaving(true) : onLeave())}
          className="inline-flex min-h-control-sm cursor-pointer items-center gap-1 rounded-md pr-3 text-sm font-semibold"
        >
          <BackIcon />
          Leave
        </button>
        <Badge>{takeName}</Badge>
      </div>

      {leaving && unsaved && (
        <div
          role="group"
          aria-labelledby={questionId}
          className="flex w-full flex-col items-center gap-3 rounded-lg bg-surf p-4"
        >
          <p id={questionId} className="font-semibold">
            Leave without saving? This recording will be lost.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button variant="danger" size="sm" onClick={onLeave}>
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
