import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FakeAudioContext,
  FakeMediaRecorder,
  FakeStream,
  installFakeRecording,
  permissionError,
} from "./testing";
import { useRecorder } from "./use-recorder";

let fake: ReturnType<typeof installFakeRecording>;

beforeEach(() => {
  vi.useFakeTimers();
  fake = installFakeRecording();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const setup = (maxDurationMs = 60_000) =>
  renderHook(() => useRecorder({ maxDurationMs }));

type Hook = ReturnType<typeof setup>["result"];

const start = (result: Hook) => act(async () => result.current.start());
const stop = (result: Hook) => act(async () => result.current.stop());
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const deferredStream = () => {
  let resolve!: (stream: FakeStream) => void;
  fake.getUserMedia.mockReturnValue(
    new Promise<FakeStream>((done) => (resolve = done)),
  );
  return (stream = fake.stream) => act(async () => resolve(stream));
};

describe("useRecorder", () => {
  it("moves idle → recording → stopped and returns a blob", async () => {
    const grant = deferredStream();
    const { result } = setup();
    expect(result.current.state).toBe("idle");

    await start(result);
    expect(result.current.state).toBe("requesting");

    await grant();
    expect(result.current.state).toBe("recording");

    await advance(2_000);
    expect(result.current.elapsedMs).toBe(2_000);
    expect(result.current.level).toBeGreaterThan(0);
    expect(result.current.level).toBeLessThanOrEqual(1);

    await stop(result);
    expect(result.current.state).toBe("stopped");
    expect(result.current.blob?.size).toBeGreaterThan(0);
    expect(result.current.blob?.type).toBe("audio/webm");
    expect(result.current.mimeType).toBe("audio/webm");
    expect(result.current.elapsedMs).toBe(2_000);
    expect(result.current.level).toBe(0);
  });

  it("records audio/mp4 when webm is unsupported (iOS Safari)", async () => {
    FakeMediaRecorder.supported = ["audio/mp4"];
    const { result } = setup();
    await start(result);
    await stop(result);

    expect(result.current.mimeType).toBe("audio/mp4");
    expect(result.current.blob?.type).toBe("audio/mp4");
  });

  it("clamps a loud level to 1", async () => {
    FakeAudioContext.amplitude = 0.9;
    const { result } = setup();
    await start(result);
    await advance(100);

    expect(result.current.level).toBe(1);
  });

  it("still records when the level meter is unavailable", async () => {
    vi.stubGlobal("AudioContext", undefined);
    const { result } = setup();
    await start(result);
    await advance(500);
    await stop(result);

    expect(result.current.state).toBe("stopped");
    expect(result.current.blob?.size).toBeGreaterThan(0);
  });

  it("auto-stops at max duration and keeps audio", async () => {
    const { result } = setup(5_000);
    await start(result);

    await advance(4_900);
    expect(result.current.state).toBe("recording");

    await advance(100);
    expect(result.current.state).toBe("stopped");
    expect(result.current.blob?.size).toBeGreaterThan(0);
    expect(result.current.elapsedMs).toBe(5_000);
    expect(fake.stream.tracks[0].stop).toHaveBeenCalled();
  });

  it("enforces the cap from data events when timers are throttled", async () => {
    const { result } = setup(5_000);
    await start(result);
    const recorder = FakeMediaRecorder.instances[0];

    // Moves the clock without running the interval, as a hidden tab would.
    vi.spyOn(performance, "now").mockReturnValue(performance.now() + 9_000);
    await act(async () =>
      recorder.ondataavailable?.({ data: new Blob(["a"]) }),
    );

    expect(result.current.state).toBe("stopped");
    expect(result.current.elapsedMs).toBe(5_000);
    vi.restoreAllMocks();
  });

  it("keeps the audio when the browser ends the recording itself", async () => {
    const { result } = setup();
    await start(result);
    await advance(1_000);
    // E.g. the microphone is unplugged or a phone call interrupts.
    await act(async () => FakeMediaRecorder.instances[0].stop());

    expect(result.current.state).toBe("stopped");
    expect(result.current.elapsedMs).toBe(1_000);
    expect(result.current.blob?.size).toBeGreaterThan(0);
    expect(fake.stream.tracks[0].stop).toHaveBeenCalled();
  });

  it("reports no blob when nothing was captured", async () => {
    const { result } = setup();
    await start(result);
    FakeMediaRecorder.instances[0].finalChunk = "";
    await stop(result);

    expect(result.current.state).toBe("stopped");
    expect(result.current.blob).toBeNull();
  });

  it.each(["NotAllowedError", "SecurityError"])(
    "sets denied when permission rejected (%s)",
    async (name) => {
      fake.getUserMedia.mockRejectedValue(permissionError(name));
      const { result } = setup();
      await start(result);

      expect(result.current.state).toBe("denied");
      expect(FakeAudioContext.instances[0].close).toHaveBeenCalled();
    },
  );

  it("can try again after a denial", async () => {
    fake.getUserMedia.mockRejectedValueOnce(permissionError());
    const { result } = setup();
    await start(result);
    await start(result);

    expect(result.current.state).toBe("recording");
  });

  it("sets unsupported when there is no usable microphone", async () => {
    fake.getUserMedia.mockRejectedValue(permissionError("NotFoundError"));
    const { result } = setup();
    await start(result);

    expect(result.current.state).toBe("unsupported");
  });

  it.each([
    ["MediaRecorder", () => vi.stubGlobal("MediaRecorder", undefined)],
    ["getUserMedia", () => vi.stubGlobal("navigator", {})],
    ["a known format", () => (FakeMediaRecorder.supported = [])],
  ])("sets unsupported without %s", async (_, remove) => {
    remove();
    const { result } = setup();
    await start(result);

    expect(result.current.state).toBe("unsupported");
    expect(fake.getUserMedia).not.toHaveBeenCalled();
  });

  it("releases the microphone if the recorder cannot be created", async () => {
    vi.spyOn(FakeMediaRecorder.prototype, "start").mockImplementation(() => {
      throw permissionError("NotSupportedError");
    });
    const { result } = setup();
    await start(result);

    expect(result.current.state).toBe("unsupported");
    expect(fake.stream.tracks[0].stop).toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("ignores a second start while requesting or recording", async () => {
    const grant = deferredStream();
    const { result } = setup();
    await act(async () => {
      result.current.start();
      result.current.start();
    });
    await grant();
    await start(result);

    expect(fake.getUserMedia).toHaveBeenCalledTimes(1);
    expect(FakeMediaRecorder.instances).toHaveLength(1);
  });

  it("stops mic tracks on stop and unmount", async () => {
    const first = setup();
    await start(first.result);
    await stop(first.result);
    expect(fake.stream.tracks[0].stop).toHaveBeenCalled();
    expect(FakeAudioContext.instances[0].close).toHaveBeenCalled();

    const next = new FakeStream();
    fake.getUserMedia.mockResolvedValue(next);
    const second = setup();
    await start(second.result);
    second.unmount();

    expect(next.tracks[0].stop).toHaveBeenCalled();
    expect(FakeMediaRecorder.instances[1].state).toBe("inactive");
    expect(FakeAudioContext.instances[1].close).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("releases a microphone granted after unmount", async () => {
    const grant = deferredStream();
    const { result, unmount } = setup();
    await start(result);
    unmount();
    await grant();

    expect(fake.stream.tracks[0].stop).toHaveBeenCalled();
    expect(FakeMediaRecorder.instances).toHaveLength(0);
  });

  it.each(["stop", "reset"] as const)(
    "%s cancels a pending permission request",
    async (action) => {
      const grant = deferredStream();
      const { result } = setup();
      await start(result);
      await act(async () => result.current[action]());
      expect(result.current.state).toBe("idle");

      await grant();
      expect(result.current.state).toBe("idle");
      expect(fake.stream.tracks[0].stop).toHaveBeenCalled();
      expect(FakeMediaRecorder.instances).toHaveLength(0);
    },
  );

  it("reset discards the recording", async () => {
    const { result } = setup();
    await start(result);
    await advance(1_000);
    await stop(result);
    await act(async () => result.current.reset());

    expect(result.current).toMatchObject({
      state: "idle",
      elapsedMs: 0,
      level: 0,
      blob: null,
      mimeType: null,
    });
  });

  it("reset while recording releases the microphone and stays idle", async () => {
    const { result } = setup();
    await start(result);
    await act(async () => result.current.reset());

    expect(result.current.state).toBe("idle");
    expect(result.current.blob).toBeNull();
    expect(fake.stream.tracks[0].stop).toHaveBeenCalled();
  });

  it("works under StrictMode's double-mounted effects", async () => {
    const { result } = renderHook(
      () => useRecorder({ maxDurationMs: 60_000 }),
      { wrapper: StrictMode },
    );
    await start(result);
    await stop(result);

    expect(result.current.state).toBe("stopped");
  });
});
