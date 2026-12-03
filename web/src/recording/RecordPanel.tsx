"use client";

import {
  useEffect,
  useEffectEvent,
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

type Upload =
  | { status: "none" }
  | { status: "reading" }
  | { status: "ready"; name: string; durationMs: number }
  | { status: "error"; message: string };

/** `m:ss` */
function clock(ms: number, round: (n: number) => number = Math.floor) {
  const seconds = round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function RecordPanel({
  maxDurationMs,
  onComplete,
}: {
  maxDurationMs: number;
  onComplete: (file: RecordedFile) => void;
}) {
  const recorder = useRecorder({ maxDurationMs });
  const { state, elapsedMs, level, blob, mimeType } = recorder;
  const [upload, setUpload] = useState<Upload>({ status: "none" });
  const reading = useRef<AbortController | null>(null);
  const delivered = useRef<Blob | null>(null);

  useEffect(() => () => reading.current?.abort(), []);

  const deliver = useEffectEvent((recording: Blob, type: string) => {
    if (delivered.current === recording) return;
    delivered.current = recording;
    onComplete({ blob: recording, mimeType: type, durationMs: elapsedMs });
  });

  useEffect(() => {
    if (state === "stopped" && blob && mimeType) deliver(blob, mimeType);
  }, [state, blob, mimeType]);

  function onClick(event: MouseEvent) {
    // The button changes meaning in place, so the second click of a double
    // click must not stop what the first one started.
    if (event.detail > 1) return;
    if (state === "recording") return recorder.stop();
    if (state === "requesting" || upload.status === "reading") return;
    setUpload({ status: "none" });
    recorder.start();
  }

  function onKeyDown(event: KeyboardEvent) {
    // A held key would otherwise start and stop over and over.
    if (event.repeat) event.preventDefault();
  }

  async function onChoose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Lets the same file be chosen again.
    input.value = "";
    if (!file) return;
    // Drops a previous recording or a pending permission request.
    recorder.reset();

    const refuse = (message: string) => setUpload({ status: "error", message });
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
    setUpload({ status: "reading" });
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
    if (durationMs > maxDurationMs) {
      return refuse(
        `That file is ${clock(durationMs, Math.ceil)} long. The limit is ` +
          `${clock(maxDurationMs)}. Choose a shorter file.`,
      );
    }
    setUpload({ status: "ready", name: file.name, durationMs });
    onComplete({
      blob: file.type === type ? file : file.slice(0, file.size, type),
      mimeType: type,
      durationMs,
    });
  }

  const recording = state === "recording";
  const remainingMs = maxDurationMs - elapsedMs;
  const lastMinute = recording && remainingMs <= LAST_MINUTE_MS;
  const problem =
    upload.status === "error"
      ? upload.message
      : state === "denied"
        ? DENIED_HELP
        : state === "unsupported"
          ? UNSUPPORTED_HELP
          : state === "stopped" && !blob
            ? "No audio was captured. Please record again."
            : null;

  // Announced to screen readers, so it changes rarely: never on each tick.
  let status = "";
  if (upload.status === "reading") status = "Reading your file…";
  else if (upload.status === "ready") {
    status = `File ready: ${upload.name} (${clock(upload.durationMs)})`;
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
        type="button"
        onClick={onClick}
        onKeyDown={onKeyDown}
        // Not `disabled`, which would drop keyboard focus.
        aria-disabled={state === "requesting" || upload.status === "reading"}
      >
        {BUTTON_LABELS[state]}
      </button>
      <p role="status">{status}</p>
      {problem && <p role="alert">{problem}</p>}
      <label>
        Or upload an audio file (up to {clock(maxDurationMs)})
        <input
          type="file"
          accept="audio/*"
          disabled={recording || upload.status === "reading"}
          onChange={onChoose}
        />
      </label>
    </section>
  );
}
