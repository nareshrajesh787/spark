import { vi } from "vitest";

/** Test doubles for the browser recording APIs that jsdom lacks. */
export class FakeTrack extends EventTarget {
  stop = vi.fn();
}

export class FakeWakeLockSentinel {
  released = false;
  release = vi.fn(async () => {
    this.released = true;
  });
}

export class FakeStream {
  tracks = [new FakeTrack()];
  getTracks() {
    return this.tracks;
  }
}

export class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static supported: string[] = ["audio/webm;codecs=opus", "audio/webm"];
  static isTypeSupported(type: string) {
    return FakeMediaRecorder.supported.includes(type);
  }

  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  /** What the recorder emits as its final chunk. */
  finalChunk = "audio";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;

  constructor(
    public stream: FakeStream,
    options: { mimeType: string },
  ) {
    this.mimeType = options.mimeType;
    FakeMediaRecorder.instances.push(this);
  }

  start() {
    this.state = "recording";
  }

  stop() {
    this.state = "inactive";
    // Real recorders deliver the last chunk and `stop` asynchronously.
    queueMicrotask(() => {
      this.ondataavailable?.({ data: new Blob([this.finalChunk]) });
      this.onstop?.();
    });
  }
}

export class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  /** Amplitude of the constant signal the analyser reports. */
  static amplitude = 0.1;

  close = vi.fn(async () => {});
  resume = vi.fn(async () => {});

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  createMediaStreamSource() {
    return { connect: vi.fn() };
  }

  createAnalyser() {
    return {
      fftSize: 2048,
      getFloatTimeDomainData: (samples: Float32Array) =>
        samples.fill(FakeAudioContext.amplitude),
    };
  }
}

/** Installs the fakes; undo with `vi.unstubAllGlobals()`. */
export function installFakeRecording() {
  FakeMediaRecorder.instances = [];
  FakeMediaRecorder.supported = ["audio/webm;codecs=opus", "audio/webm"];
  FakeAudioContext.instances = [];
  FakeAudioContext.amplitude = 0.1;
  const stream = new FakeStream();
  const getUserMedia = vi.fn(async (): Promise<FakeStream> => stream);
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  return { stream, getUserMedia };
}

/** Adds `navigator.wakeLock`; call after `installFakeRecording`. */
export function installFakeWakeLock() {
  const sentinels: FakeWakeLockSentinel[] = [];
  const request = vi.fn(async (): Promise<FakeWakeLockSentinel> => {
    const sentinel = new FakeWakeLockSentinel();
    sentinels.push(sentinel);
    return sentinel;
  });
  Object.assign(navigator, { wakeLock: { request } });
  return { request, sentinels };
}

export const permissionError = (name = "NotAllowedError") =>
  new DOMException("nope", name);
