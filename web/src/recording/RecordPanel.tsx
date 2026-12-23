"use client";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Bloom } from "@/components/ui/Bloom";
import { uploadMimeType } from "./mime";
import { readDurationMs } from "./read-duration";
import { TimeBlocks } from "./TimeBlocks";
import { useRecorder, type RecorderState } from "./use-recorder";
import { useShortcutSetting } from "./use-shortcut-setting";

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

/** Whether keys pressed there are text, or a choice being typed. */
function isTypingIn(target: EventTarget | null) {
  return (
    target instanceof Element &&
    target.closest(
      // Not a checkbox or switch, which takes no letters.
      'input:not([type="checkbox"]), textarea, select, [contenteditable]:not([contenteditable="false"])',
    ) !== null
  );
}

/** An in-page question before something is thrown away. */
function Confirm({
  question,
  yes,
  no,
  onYes,
  onNo,
}: {
  question: string;
  yes: string;
  no: string;
  onYes: () => void;
  onNo: () => void;
}) {
  const questionId = useId();
  return (
    <div
      role="group"
      data-confirmation
      aria-labelledby={questionId}
      className="flex flex-col items-center gap-3 rounded-lg bg-surf p-4"
    >
      <p id={questionId} className="font-semibold wrap-anywhere">
        {question}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Button variant="danger" size="sm" onClick={onYes}>
          {yes}
        </Button>
        <Button variant="ghost" size="sm" autoFocus onClick={onNo}>
          {no}
        </Button>
      </div>
    </div>
  );
}

export function RecordPanel({
  maxDurationMs,
  targetMs,
  onComplete,
  onClear,
  onRecordingChange,
  onBusyChange,
  onMicChange,
  desktopControls = false,
  revealKey,
  focusOnMount = false,
  locked = false,
  replaceWarning = null,
  actions,
}: {
  maxDurationMs: number;
  /** How long the speaker means to talk, if that's shorter than the cap. */
  targetMs?: number;
  onComplete: (file: RecordedFile) => void;
  /**
   * The file last given to `onComplete` was discarded without a replacement,
   * because a new recording started.
   */
  onClear?: () => void;
  onRecordingChange?: (recording: boolean) => void;
  /** Waiting for the microphone, or reading a chosen file. */
  onBusyChange?: (busy: boolean) => void;
  /** The microphone has been asked for, or is recording. */
  onMicChange?: (live: boolean) => void;
  /**
   * A file can be dropped on the panel, and `R` works the record button unless
   * switched off there. While on, a file dropped elsewhere in the window does
   * nothing.
   */
  desktopControls?: boolean;
  /**
   * Change it when something may have pushed the record button out of view,
   * to have it brought back if recording.
   */
  revealKey?: number;
  /** Takes focus to the record button, as when replacing an earlier panel. */
  focusOnMount?: boolean;
  /** Keeps the current file: nothing can be recorded or chosen meanwhile. */
  locked?: boolean;
  /** If set, asked before a new recording replaces the current file. */
  replaceWarning?: string | null;
  /** What can be done with the finished file; shown above the record button. */
  actions?: ReactNode;
}) {
  const recorder = useRecorder({ maxDurationMs });
  const { state, elapsedMs, level, blob, mimeType, interrupted } = recorder;
  const [upload, setUpload] = useState<Upload>(NO_UPLOAD);
  const [confirming, setConfirming] = useState(false);
  /** A good file waiting for permission to replace an unsaved recording. */
  const [held, setHeld] = useState<{ name: string; file: RecordedFile } | null>(
    null,
  );
  const reading = useRef<AbortController | null>(null);
  const delivered = useRef<Blob | null>(null);
  /** Whether the parent holds a file from this panel. */
  const handedOver = useRef(false);
  const stoppedByUser = useRef(false);
  const ignoreClicksUntil = useRef(0);
  const button = useRef<HTMLButtonElement>(null);
  const section = useRef<HTMLElement>(null);
  /** A file is being dragged over the panel, which would take it. */
  const [dragOver, setDragOver] = useState(false);
  const [shortcutWanted, setShortcutWanted] = useShortcutSetting();
  const shortcut = desktopControls && shortcutWanted;
  /** Counts the times the panel has been locked. */
  const locks = useRef(0);
  useLayoutEffect(() => {
    if (locked) locks.current += 1;
  }, [locked]);
  /** The parent's present one, for a file that takes a while to read. */
  const complete = useRef(onComplete);
  useLayoutEffect(() => {
    complete.current = onComplete;
  });

  const busy = state === "requesting" || upload.reading;
  const reportRecording = useEffectEvent((recording: boolean) =>
    onRecordingChange?.(recording),
  );
  // Before paint, so the page is guarded as soon as it shows as recording.
  useLayoutEffect(() => {
    reportRecording(state === "recording");
  }, [state]);
  const reportBusy = useEffectEvent((value: boolean) => onBusyChange?.(value));
  useLayoutEffect(() => {
    reportBusy(busy);
  }, [busy]);

  const micLive = state === "requesting" || state === "recording";
  const reportMic = useEffectEvent((live: boolean) => onMicChange?.(live));
  useLayoutEffect(() => {
    if (!micLive) return;
    // The parent removes any player now, and focus must not go with it.
    if (document.activeElement instanceof HTMLAudioElement) {
      button.current?.focus();
    }
    reportMic(true);
    return () => reportMic(false);
  }, [micLive]);

  const takeFocus = useRef(focusOnMount);
  useEffect(() => {
    if (takeFocus.current) button.current?.focus();
  }, []);

  useEffect(() => () => reading.current?.abort(), []);

  function handOver(file: RecordedFile) {
    handedOver.current = true;
    complete.current(file);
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

  // In the same commit that reports recording as over, so the parent never sees
  // a moment with neither a recording under way nor a file in hand.
  useLayoutEffect(() => {
    if (state === "stopped" && blob && mimeType) deliver(blob, mimeType);
  }, [state, blob, mimeType]);

  function onClick(event: MouseEvent) {
    // The button changes meaning in place, so the second click of a double
    // click must not stop what the first one started.
    if (event.detail > 1) return;
    press();
  }

  /** What the record button does, however it is pressed. */
  function press() {
    if (state === "recording") {
      stoppedByUser.current = true;
      return recorder.stop();
    }
    if (locked || busy || performance.now() < ignoreClicksUntil.current) return;
    if (handedOver.current && replaceWarning) return setConfirming(true);
    record();
  }

  /** Starts a new recording, discarding any file handed over before. */
  function record() {
    setConfirming(false);
    setHeld(null);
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
  const fileBlocked = locked || state === "recording" || upload.reading;

  function onChoose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Lets the same file be chosen again.
    input.value = "";
    void chooseFile(file);
  }

  /** Checks a file chosen or dropped, then hands it over. */
  async function chooseFile(file: File | undefined) {
    if (!file || fileBlocked) return;
    setConfirming(false);
    setHeld(null);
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
    const locksBefore = locks.current;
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
    const chosen = {
      name: file.name,
      file: {
        blob: file.type === type ? file : file.slice(0, file.size, type),
        mimeType: type,
        durationMs,
      },
    };
    // A file can be chosen again; a recording replaced by mistake is gone. Nor
    // may anything be replaced unasked if the panel was locked, even briefly,
    // while the file was read: a save may have begun.
    if (
      locks.current !== locksBefore ||
      (replaceWarning && handedOver.current && state === "stopped")
    ) {
      setUpload((previous) => ({ ...previous, reading: false }));
      return setHeld(chosen);
    }
    takeFile(chosen);
  }

  function takeFile({ name, file }: { name: string; file: RecordedFile }) {
    setHeld(null);
    recorder.reset();
    setUpload({ ...NO_UPLOAD, file: { name, durationMs: file.durationMs } });
    handOver(file);
  }

  const onShortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.key.toLowerCase() !== "r" || event.defaultPrevented) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.repeat || event.isComposing || isTypingIn(event.target)) return;
    // A question on the page is answered first.
    if (document.querySelector("[data-confirmation]")) return;
    event.preventDefault();
    press();
  });

  const onDrag = useEffectEvent((event: DragEvent) => {
    // Dragged text and links behave as usual.
    if (!event.dataTransfer?.types.includes("Files")) return;
    // Otherwise the browser would open the file in place of the page.
    event.preventDefault();
    const inside = section.current?.contains(event.target as Node) ?? false;
    const welcome = inside && !fileBlocked;
    if (event.type === "drop") {
      setDragOver(false);
      if (welcome) void chooseFile(event.dataTransfer.files[0]);
      return;
    }
    event.dataTransfer.dropEffect = welcome ? "copy" : "none";
    setDragOver(welcome);
  });

  useEffect(() => {
    if (!shortcut) return;
    const key = (event: globalThis.KeyboardEvent) => onShortcut(event);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [shortcut]);

  // Stop must not be left below the fold.
  useEffect(() => {
    if (!desktopControls || state !== "recording") return;
    // Missing under jsdom.
    button.current?.scrollIntoView?.({ block: "nearest" });
  }, [desktopControls, state, revealKey]);

  useEffect(() => {
    if (!desktopControls) return;
    const drag = (event: DragEvent) => onDrag(event);
    // No element is entered when a drag leaves the window.
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragOver(false);
    };
    window.addEventListener("dragover", drag);
    window.addEventListener("drop", drag);
    window.addEventListener("dragleave", leave);
    return () => {
      window.removeEventListener("dragover", drag);
      window.removeEventListener("drop", drag);
      window.removeEventListener("dragleave", leave);
      setDragOver(false);
    };
  }, [desktopControls]);

  const recording = state === "recording";
  const remainingMs = maxDurationMs - elapsedMs;
  const lastMinute = recording && remainingMs <= LAST_MINUTE_MS;
  const target =
    targetMs !== undefined && targetMs < maxDurationMs ? targetMs : null;
  const pastTarget = target !== null && elapsedMs > target;
  const cue =
    target === null
      ? `Each block is a minute. Recording stops at ${clock(maxDurationMs)}.`
      : recording && pastTarget
        ? `You’re past ${clock(target)}. Bring it to a close.`
        : `Each block is a minute. Wrap up by ${clock(target)}.`;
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
  else if (recording && pastTarget) {
    status = `Recording. You’re past your ${clock(target!)} limit.`;
  } else if (recording) status = "Recording.";
  else if (state === "stopped" && blob) {
    const ending =
      elapsedMs >= maxDurationMs
        ? "Time limit reached."
        : "Recording finished.";
    status = `${ending} Length ${clock(elapsedMs)}.`;
  }

  /** A friendly line under the bloom; the status line says what matters. */
  const say = recording
    ? "I’m with you. Keep going."
    : state === "idle" && !upload.file && !upload.reading
      ? "Ready when you are."
      : null;
  /** Once there's a file, saving it is the main thing; recording isn't. */
  const secondary = Boolean(actions) && !recording;

  return (
    <section
      ref={section}
      aria-label="Record or upload"
      data-drag-over={dragOver || undefined}
      // No outline otherwise: forced colours would paint even a clear one.
      className="flex w-full flex-1 flex-col items-center gap-3 rounded-lg text-center data-drag-over:bg-surf data-drag-over:outline-2 data-drag-over:outline-offset-8 data-drag-over:outline-control data-drag-over:outline-dashed"
    >
      <div className="relative aspect-square w-full max-w-80 lg:max-w-48">
        <Bloom level={recording ? level : 0} />
        <p
          role="timer"
          className="absolute inset-0 flex flex-col items-center justify-center text-onblock tabular-nums"
        >
          <span className="font-display text-3xl font-extrabold">
            {clock(elapsedMs)}
          </span>{" "}
          <span className="text-xs">of {clock(target ?? maxDurationMs)}</span>
        </p>
      </div>
      {recording && (
        <meter
          aria-label="Microphone level"
          min={0}
          max={1}
          value={level}
          // The bloom shows this.
          className="sr-only"
        />
      )}
      {say && <p className="font-display text-xl font-semibold">{say}</p>}
      <p
        role="status"
        className={cx(
          "font-display text-xl font-semibold wrap-anywhere empty:hidden",
          recording && "sr-only",
        )}
      >
        {status}
      </p>
      <TimeBlocks elapsedMs={elapsedMs} totalMs={target ?? maxDurationMs} />
      <p className="text-xs text-muted">{cue}</p>
      {lastMinute && (
        <p className="rounded-md bg-coral px-4 py-1.5 font-bold text-oncoral tabular-nums">
          {clock(remainingMs, Math.ceil)} remaining
        </p>
      )}
      {interrupted && (
        <p role="alert" className="text-sm font-semibold text-danger">
          Microphone interrupted. Part of this recording may be silent or
          missing; what was captured is kept.
        </p>
      )}
      {problem && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {problem}
        </p>
      )}

      <div className="mt-auto flex w-full flex-col gap-3 pt-3">
        {actions}
        {confirming && replaceWarning && !locked && (
          <Confirm
            question={replaceWarning}
            yes="Discard and record"
            no="Keep it"
            onYes={() => {
              button.current?.focus();
              record();
            }}
            onNo={() => {
              button.current?.focus();
              setConfirming(false);
            }}
          />
        )}
        {held && !locked && (
          <Confirm
            question={`Replace your unsaved recording with ${held.name}?`}
            yes="Replace it"
            no="Keep my recording"
            onYes={() => {
              button.current?.focus();
              takeFile(held);
            }}
            onNo={() => {
              button.current?.focus();
              setHeld(null);
            }}
          />
        )}
        <Button
          ref={button}
          type="button"
          size="lg"
          variant={secondary ? "ghost" : "primary"}
          onClick={onClick}
          onKeyDown={onKeyDown}
          // Not `disabled`, which would drop keyboard focus.
          aria-disabled={busy || locked}
          aria-keyshortcuts={shortcut ? "r" : undefined}
          className={secondary ? undefined : "min-h-17"}
        >
          <span
            aria-hidden="true"
            className={cx(
              "size-5 shrink-0 bg-current",
              recording ? "rounded-sm" : "rounded-full",
            )}
          />
          {BUTTON_LABELS[state]}
          {shortcut && (
            <kbd
              aria-hidden="true"
              className="grid size-6 shrink-0 place-items-center rounded-sm border-2 border-current font-sans text-xs font-bold"
            >
              R
            </kbd>
          )}
        </Button>
        {state === "requesting" && (
          <Button ref={cancelRef} variant="ghost" onClick={recorder.reset}>
            Cancel
          </Button>
        )}
        {desktopControls && (
          // A single-key shortcut has to be one that can be turned off.
          <label className="flex min-h-control-sm cursor-pointer items-center gap-3 self-center text-sm font-semibold">
            Keyboard shortcut (R)
            <input
              type="checkbox"
              role="switch"
              checked={shortcutWanted}
              onChange={(event) => setShortcutWanted(event.target.checked)}
              className="switch"
            />
          </label>
        )}
      </div>

      <label
        // Of no use mid-recording, and one less thing to look at.
        hidden={recording}
        className="flex w-full min-w-0 flex-col items-center gap-2 pt-2 text-sm font-semibold [&[hidden]]:hidden"
      >
        Or upload an audio file (up to {clock(maxDurationMs)})
        <input
          type="file"
          accept="audio/*"
          aria-disabled={fileBlocked}
          onClick={(event) => {
            if (fileBlocked) event.preventDefault();
          }}
          onChange={onChoose}
          className="file-input"
        />
      </label>
      {desktopControls && !fileBlocked && (
        <p className="text-xs text-muted">or drop an audio file here</p>
      )}
    </section>
  );
}
