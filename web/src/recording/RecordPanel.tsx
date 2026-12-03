"use client";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { uploadMimeType } from "./mime";
import { readDurationMs } from "./read-duration";
import { useRecorder, type RecorderState } from "./use-recorder";

const LAST_MINUTE_MS = 60_000;
/** Spark's own full-length takes can measure a touch over the cap. */
const CAP_TOLERANCE_MS = 500;
/** A click this soon after an automatic stop was meant for "Stop". */
const AUTO_STOP_GRACE_MS = 500;

const BUTTON_LABELS: Record<RecorderState, string> = {
  idle: "Start recording",
  requesting: "Waiting for microphone…",
  recording: "Stop recording",
  stopped: "Record again",
  denied: "Try again",
  unsupported: "Try again",
};

const DENIED_HELP =
  "Microphone access is blocked. To record, allow microphone access for this " +
  "site in your browser settings (often the icon beside the address bar; on " +
  "iPhone or iPad, check Safari's settings), then try again. You can also " +
  "upload an audio file below.";

const UNSUPPORTED_HELP =
  "Spark can't record with this browser or microphone. Check that a " +
  "microphone is connected and not in use by another app, then try again, or " +
  "upload an audio file below.";

export type RecordedFile = {
  blob: Blob;
  mimeType: string;
  durationMs: number;
};

type Upload = {
  reading: boolean;
  /** Why the last chosen file was refused. */
  error: string | null;
  /** The file handed to the parent, if that's the current one. */
  file: { name: string; durationMs: number } | null;
};

const NO_UPLOAD: Upload = { reading: false, error: null, file: null };

/** `m:ss` */
function clock(ms: number, round: (n: number) => number = Math.floor) {
  const seconds = round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function RecordPanel({
  maxDurationMs,
  onComplete,
  onClear,
}: {
  maxDurationMs: number;
  onComplete: (file: RecordedFile) => void;
  /**
   * The file last given to `onComplete` was discarded without a replacement,
   * because a new recording started.
   */
  onClear?: () => void;
}) {
  const recorder = useRecorder({ maxDurationMs });
  const { state, elapsedMs, level, blob, mimeType, interrupted } = recorder;
  const [upload, setUpload] = useState<Upload>(NO_UPLOAD);
  const reading = useRef<AbortController | null>(null);
  const delivered = useRef<Blob | null>(null);
  /** Whether the parent holds a file from this panel. */
  const handedOver = useRef(false);
  const stoppedByUser = useRef(false);
  const ignoreClicksUntil = useRef(0);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => () => reading.current?.abort(), []);

  function handOver(file: RecordedFile) {
    handedOver.current = true;
    onComplete(file);
  }

  const deliver = useEffectEvent((recording: Blob, type: string) => {
    if (delivered.current === recording) return;
    delivered.current = recording;
    handOver({ blob: recording, mimeType: type, durationMs: elapsedMs });
  });

  // Before paint, so no click can reach "Record again" unguarded.
  useLayoutEffect(() => {
    if (state === "stopped" && !stoppedByUser.current) {
      ignoreClicksUntil.current = performance.now() + AUTO_STOP_GRACE_MS;
    }
  }, [state]);

  useEffect(() => {
    if (state === "stopped" && blob && mimeType) deliver(blob, mimeType);
  }, [state, blob, mimeType]);

  const busy = state === "requesting" || upload.reading;

  function onClick(event: MouseEvent) {
    // The button changes meaning in place, so the second click of a double
    // click must not stop what the first one started.
    if (event.detail > 1) return;
    if (state === "recording") {
      stoppedByUser.current = true;
      return recorder.stop();
    }
    if (busy || performance.now() < ignoreClicksUntil.current) return;
    if (handedOver.current) {
      handedOver.current = false;
      onClear?.();
    }
    stoppedByUser.current = false;
    setUpload(NO_UPLOAD);
    recorder.start();
  }

  /** Cancel disappears when permission is settled; don't lose focus with it. */
  const cancelRef = useCallback((cancel: HTMLButtonElement) => {
    return () => {
      if (document.activeElement === cancel) button.current?.focus();
    };
  }, []);

  function onKeyDown(event: KeyboardEvent) {
    // A held key would otherwise start and stop over and over.
    if (event.repeat) event.preventDefault();
  }

  // The file input is marked unavailable rather than `disabled`, which would
  // drop keyboard focus.
  const fileBlocked = state === "recording" || upload.reading;

  async function onChoose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Lets the same file be chosen again.
    input.value = "";
    if (!file || fileBlocked) return;
    // Otherwise recording could begin while the file is being read.
    if (state === "requesting") recorder.reset();

    // Anything already recorded or uploaded stays until this file passes.
    const refuse = (error: string) =>
      setUpload((previous) => ({ ...previous, reading: false, error }));
    const type = uploadMimeType(file);
    if (!type) {
      return refuse(
        "That file type isn't supported. Choose an MP3, M4A, WAV, AAC, OGG " +
          "or WebM audio file.",
      );
    }
    if (file.size === 0) return refuse("That file is empty. Choose another.");

    const controller = new AbortController();
    reading.current = controller;
    setUpload((previous) => ({ ...previous, reading: true, error: null }));
    let durationMs: number;
    try {
      durationMs = await readDurationMs(file, controller.signal);
    } catch {
      if (controller.signal.aborted) return;
      return refuse(
        "Spark couldn't read that file's length. It may be damaged; try " +
          "another file, such as an MP3, M4A or WAV.",
      );
    }
    if (controller.signal.aborted) return;
    if (durationMs > maxDurationMs + CAP_TOLERANCE_MS) {
      return refuse(
        `That file is ${clock(durationMs, Math.ceil)} long. The limit is ` +
          `${clock(maxDurationMs)}. Choose a shorter file.`,
      );
    }
    durationMs = Math.min(durationMs, maxDurationMs);
    recorder.reset();
    setUpload({ ...NO_UPLOAD, file: { name: file.name, durationMs } });
    handOver({
      blob: file.type === type ? file : file.slice(0, file.size, type),
      mimeType: type,
      durationMs,
    });
  }

  const recording = state === "recording";
  const remainingMs = maxDurationMs - elapsedMs;
  const lastMinute = recording && remainingMs <= LAST_MINUTE_MS;
  const problem = upload.error
    ? upload.error
    : state === "denied"
      ? DENIED_HELP
      : state === "unsupported"
        ? UNSUPPORTED_HELP
        : state === "stopped" && !blob
          ? "No audio was captured. Please record again."
          : null;

  // Announced to screen readers, so it changes rarely: never on each tick.
  let status = "";
  if (upload.reading) status = "Reading your file…";
  else if (upload.file) {
    status = `File ready: ${upload.file.name} (${clock(upload.file.durationMs)})`;
  } else if (state === "requesting") {
    status = "Allow microphone access when your browser asks.";
  } else if (lastMinute) status = "Recording. Under a minute left.";
  else if (recording) status = "Recording.";
  else if (state === "stopped" && blob) {
    const ending =
      elapsedMs >= maxDurationMs
        ? "Time limit reached."
        : "Recording finished.";
    status = `${ending} Length ${clock(elapsedMs)}.`;
  }

  return (
    <section aria-label="Record or upload">
      <p role="timer">
        {clock(elapsedMs)} of {clock(maxDurationMs)}
      </p>
      {recording && (
        <meter aria-label="Microphone level" min={0} max={1} value={level} />
      )}
      {lastMinute && <p>{clock(remainingMs, Math.ceil)} remaining</p>}
      <button
        ref={button}
        type="button"
        onClick={onClick}
        onKeyDown={onKeyDown}
        // Not `disabled`, which would drop keyboard focus.
        aria-disabled={busy}
      >
        {BUTTON_LABELS[state]}
      </button>
      {state === "requesting" && (
        <button ref={cancelRef} type="button" onClick={recorder.reset}>
          Cancel
        </button>
      )}
      <p role="status">{status}</p>
      {interrupted && (
        <p role="alert">
          Microphone interrupted. Part of this recording may be silent or
          missing; what was captured is kept.
        </p>
      )}
      {problem && <p role="alert">{problem}</p>}
      <label>
        Or upload an audio file (up to {clock(maxDurationMs)})
        <input
          type="file"
          accept="audio/*"
          aria-disabled={fileBlocked}
          onClick={(event) => {
            if (fileBlocked) event.preventDefault();
          }}
          onChange={onChoose}
        />
      </label>
    </section>
  );
}
