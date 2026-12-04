"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { keepScreenAwake, watchMicrophone } from "./interruptions";
import { baseMimeType, pickRecordingMimeType } from "./mime";

export type RecorderState =
  | "idle"
  | "requesting"
  | "recording"
  | "stopped"
  /** The user or the browser refused microphone access. */
  | "denied"
  /** Recording can't work here: no API, no format, or no usable microphone. */
  | "unsupported";

const TICK_MS = 100;
/** How often the recorder hands over audio. */
const CHUNK_MS = 1000;
/** Speech RMS is small; this spreads it over the meter's range. */
const LEVEL_GAIN = 4;

type Meter = { context: AudioContext; analyser?: AnalyserNode };

/** Everything owned by one attempt to record. */
type Session = {
  meter: Meter | null;
  stream?: MediaStream;
  recorder?: MediaRecorder;
  timer?: ReturnType<typeof setInterval>;
  startedAt: number;
  /** Set once the length is final. */
  durationMs?: number;
  /** Undo what was set up around the recording. */
  cleanups: (() => void)[];
  interrupted: boolean;
};

type Snapshot = {
  state: RecorderState;
  elapsedMs: number;
  level: number;
  blob: Blob | null;
  mimeType: string | null;
  /** The microphone was muted or lost, so audio may be missing. */
  interrupted: boolean;
};

const IDLE: Snapshot = {
  state: "idle",
  elapsedMs: 0,
  level: 0,
  blob: null,
  mimeType: null,
  interrupted: false,
};

function createMeter(): Meter | null {
  try {
    const context = new AudioContext();
    context.resume().catch(() => {});
    return { context };
  } catch {
    // The meter is a nicety; recording works without it.
    return null;
  }
}

function connectMeter(meter: Meter | null, stream: MediaStream) {
  if (!meter) return;
  try {
    const analyser = meter.context.createAnalyser();
    meter.context.createMediaStreamSource(stream).connect(analyser);
    meter.analyser = analyser;
  } catch {
    // As above.
  }
}

function readLevel(analyser: AnalyserNode | undefined): number {
  if (!analyser) return 0;
  const samples = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(samples);
  const sum = samples.reduce((total, sample) => total + sample * sample, 0);
  return Math.min(1, Math.sqrt(sum / samples.length) * LEVEL_GAIN);
}

const stopTracks = (stream: MediaStream) =>
  stream.getTracks().forEach((track) => track.stop());

/** Lets go of everything but the audio. Safe to call twice. */
function releaseInputs(session: Session) {
  clearInterval(session.timer);
  session.cleanups.splice(0).forEach((cleanup) => cleanup());
  if (session.stream) stopTracks(session.stream);
  session.meter?.context.close().catch(() => {});
  session.meter = null;
}

/** Throws the session away, including any audio it holds. */
function discard(session: Session) {
  const { recorder } = session;
  if (recorder) {
    recorder.ondataavailable = null;
    recorder.onstop = null;
    if (recorder.state !== "inactive") recorder.stop();
  }
  releaseInputs(session);
}

export function useRecorder({ maxDurationMs }: { maxDurationMs: number }) {
  const [snapshot, setSnapshot] = useState<Snapshot>(IDLE);
  /** The live attempt; callbacks from any other session are stale. */
  const current = useRef<Session | null>(null);

  const abandon = useCallback(() => {
    const session = current.current;
    current.current = null;
    if (session) discard(session);
  }, []);

  useEffect(() => abandon, [abandon]);

  const reset = useCallback(() => {
    abandon();
    setSnapshot(IDLE);
  }, [abandon]);

  const measure = useCallback(
    (session: Session) =>
      Math.min(
        maxDurationMs,
        Math.round(performance.now() - session.startedAt),
      ),
    [maxDurationMs],
  );

  /** Ends a recording and keeps its audio. */
  const finish = useCallback(
    (session: Session) => {
      const { recorder } = session;
      if (!recorder || recorder.state === "inactive") return;
      session.durationMs = measure(session);
      // The last chunk and `onstop` still arrive after this.
      recorder.stop();
      releaseInputs(session);
    },
    [measure],
  );

  const stop = useCallback(() => {
    const session = current.current;
    if (!session) return;
    // No recorder yet means permission is still pending.
    if (session.recorder) finish(session);
    else reset();
  }, [finish, reset]);

  const record = useCallback(
    (session: Session, stream: MediaStream, preferred: string) => {
      const recorder = new MediaRecorder(stream, { mimeType: preferred });
      const chunks: Blob[] = [];
      const mimeType = baseMimeType(recorder.mimeType || preferred);

      recorder.ondataavailable = ({ data }) => {
        if (data.size > 0) chunks.push(data);
        // Hidden tabs throttle timers, so the cap is checked here too.
        if (measure(session) >= maxDurationMs) finish(session);
      };
      // Also fires when the browser ends the recording itself.
      recorder.onstop = () => {
        const elapsedMs = session.durationMs ?? measure(session);
        releaseInputs(session);
        current.current = null;
        const blob = new Blob(chunks, { type: mimeType });
        setSnapshot({
          state: "stopped",
          elapsedMs,
          level: 0,
          blob: blob.size > 0 ? blob : null,
          mimeType,
          interrupted: session.interrupted,
        });
      };

      recorder.start(CHUNK_MS);
      session.recorder = recorder;
      session.startedAt = performance.now();
      connectMeter(session.meter, stream);
      const interrupt = () => {
        session.interrupted = true;
        setSnapshot((previous) => ({ ...previous, interrupted: true }));
      };
      session.cleanups.push(
        keepScreenAwake(),
        watchMicrophone(stream, {
          onMute: interrupt,
          onEnded: () => {
            interrupt();
            // Not every browser stops the recorder by itself.
            finish(session);
          },
        }),
      );
      session.timer = setInterval(() => {
        const elapsedMs = measure(session);
        const level = readLevel(session.meter?.analyser);
        setSnapshot((previous) => ({ ...previous, elapsedMs, level }));
        if (elapsedMs >= maxDurationMs) finish(session);
      }, TICK_MS);
      setSnapshot({ ...IDLE, state: "recording", mimeType });
    },
    [finish, maxDurationMs, measure],
  );

  const start = useCallback(() => {
    if (current.current) return;

    const supported =
      typeof MediaRecorder !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia);
    const preferred = supported
      ? pickRecordingMimeType((type) => MediaRecorder.isTypeSupported(type))
      : null;
    if (!preferred) {
      setSnapshot({ ...IDLE, state: "unsupported" });
      return;
    }

    // The meter is created now because iOS only allows it during the tap.
    const session: Session = {
      meter: createMeter(),
      startedAt: 0,
      cleanups: [],
      interrupted: false,
    };
    current.current = session;
    setSnapshot({ ...IDLE, state: "requesting" });

    const fail = (state: RecorderState) => {
      discard(session);
      current.current = null;
      setSnapshot({ ...IDLE, state });
    };

    navigator.mediaDevices.getUserMedia({ audio: true }).then(
      (stream) => {
        // Cancelled or unmounted while the permission prompt was open.
        if (current.current !== session) return stopTracks(stream);
        session.stream = stream;
        try {
          record(session, stream, preferred);
        } catch {
          fail("unsupported");
        }
      },
      (error: unknown) => {
        if (current.current !== session) return;
        const name = error instanceof DOMException ? error.name : "";
        const refused = name === "NotAllowedError" || name === "SecurityError";
        fail(refused ? "denied" : "unsupported");
      },
    );
  }, [record]);

  return { ...snapshot, start, stop, reset };
}
