import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRACTICE_MAX_MS, TALK_MAX_MS } from "./limits";
import { RecordPanel } from "./RecordPanel";
import {
  FakeMediaRecorder,
  FakeStream,
  installFakeRecording,
  permissionError,
} from "./testing";

let fake: ReturnType<typeof installFakeRecording>;

/** How the fake `<audio>` element behaves for the next chosen file. */
let media: {
  duration: number;
  /** Duration revealed once the element is seeked far past the end. */
  durationAfterSeek?: number;
  outcome: "loadedmetadata" | "error" | "hang";
};

beforeEach(() => {
  vi.useFakeTimers();
  fake = installFakeRecording();
  media = { duration: 10, outcome: "loadedmetadata" };
  URL.createObjectURL = vi.fn(() => "blob:fake");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    if (!this.getAttribute("src") || media.outcome === "hang") return;
    const { duration, durationAfterSeek, outcome } = media;
    let current = duration;
    Object.defineProperty(this, "duration", { get: () => current });
    Object.defineProperty(this, "currentTime", {
      get: () => 0,
      set: () => {
        if (durationAfterSeek === undefined) return;
        current = durationAfterSeek;
        queueMicrotask(() => this.dispatchEvent(new Event("durationchange")));
      },
    });
    queueMicrotask(() => this.dispatchEvent(new Event(outcome)));
  });
});

afterEach(() => {
  // Unmount while the fakes are still installed.
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const setup = (maxDurationMs = TALK_MAX_MS) => {
  const onComplete = vi.fn();
  const onClear = vi.fn();
  const view = render(
    <StrictMode>
      <RecordPanel
        maxDurationMs={maxDurationMs}
        onComplete={onComplete}
        onClear={onClear}
      />
    </StrictMode>,
  );
  return { onComplete, onClear, ...view };
};

const click = (name: RegExp, detail = 1) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }), { detail });
  });
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const fileInput = () => screen.getByLabelText(/upload an audio file/i);
const choose = (file: File) =>
  act(async () => {
    fireEvent.change(fileInput(), { target: { files: [file] } });
  });
/** Unavailable, but still focusable: `disabled` would drop focus. */
const expectBlocked = (input: HTMLElement) => {
  expect(input).toHaveAttribute("aria-disabled", "true");
  expect(input).toBeEnabled();
  expect(fireEvent.click(input)).toBe(false);
};
const audioFile = (type = "audio/mpeg", name = "talk.mp3") =>
  new File(["sound"], name, { type });

describe("limits", () => {
  it("caps talks at 20 minutes and practice at 3", () => {
    expect(TALK_MAX_MS).toBe(1_200_000);
    expect(PRACTICE_MAX_MS).toBe(180_000);
  });
});

describe("RecordPanel recording", () => {
  it("records and hands over the audio once", async () => {
    const { onComplete } = setup();
    await click(/start recording/i);
    await advance(2_000);
    expect(screen.getByRole("timer")).toHaveTextContent("0:02 of 20:00");
    expect(
      screen.getByRole("meter", { name: /microphone level/i }),
    ).toBeInTheDocument();
    expectBlocked(fileInput());

    await click(/stop recording/i);

    expect(onComplete).toHaveBeenCalledTimes(1);
    const [file] = onComplete.mock.calls[0];
    expect(file).toMatchObject({ mimeType: "audio/webm", durationMs: 2_000 });
    expect(file.blob.size).toBeGreaterThan(0);
    expect(screen.getByRole("status")).toHaveTextContent(/finished.*0:02/i);
    expect(screen.getByRole("button", { name: /record again/i })).toBeEnabled();
  });

  it("keeps one focusable button through the whole flow", async () => {
    setup();
    const button = screen.getByRole("button", { name: /start recording/i });
    button.focus();
    await click(/start recording/i);
    expect(button).toHaveAccessibleName(/stop recording/i);
    expect(button).toHaveFocus();
  });

  it("does not stop on the second click of a double click", async () => {
    const { onComplete } = setup();
    await click(/start recording/i, 1);
    await click(/stop recording/i, 2);

    expect(onComplete).not.toHaveBeenCalled();
    expect(fake.getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("asks once while permission is pending", async () => {
    fake.getUserMedia.mockReturnValue(new Promise<FakeStream>(() => {}));
    setup();
    await click(/start recording/i);
    await click(/waiting for microphone/i);

    expect(fake.getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("choosing a file abandons a pending permission request", async () => {
    let grant!: (stream: FakeStream) => void;
    fake.getUserMedia.mockReturnValue(
      new Promise<FakeStream>((done) => (grant = done)),
    );
    const { onComplete } = setup();
    await click(/start recording/i);
    await choose(audioFile());
    await act(async () => grant(fake.stream));

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(fake.stream.tracks[0].stop).toHaveBeenCalled();
  });

  it("shows recovery and upload when permission denied", async () => {
    fake.getUserMedia.mockRejectedValue(permissionError());
    setup();
    await click(/start recording/i);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/allow microphone access/i);
    expect(alert).toHaveTextContent(/browser settings/i);
    expect(fileInput()).toHaveAttribute("accept", "audio/*");
    expect(fileInput()).toBeEnabled();
    expect(screen.getByRole("button", { name: /try again/i })).toBeEnabled();
  });

  it("offers upload when recording is unsupported", async () => {
    vi.stubGlobal("MediaRecorder", undefined);
    setup();
    await click(/start recording/i);

    expect(screen.getByRole("alert")).toHaveTextContent(/can't record/i);
    expect(fileInput()).toBeEnabled();
  });

  it("shows time remaining in the last minute", async () => {
    setup(PRACTICE_MAX_MS);
    await click(/start recording/i);
    await advance(119_000);
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument();

    await advance(16_000);
    expect(screen.getByText("0:45 remaining")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/under a minute/i);
  });

  it("says so when the time limit ends the recording", async () => {
    const { onComplete } = setup(5_000);
    await click(/start recording/i);
    await advance(5_000);

    expect(screen.getByRole("status")).toHaveTextContent(/time limit reached/i);
    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ durationMs: 5_000 }),
    );
  });

  it("does not hand over an empty recording", async () => {
    const { onComplete } = setup();
    await click(/start recording/i);
    FakeMediaRecorder.instances[0].finalChunk = "";
    await click(/stop recording/i);

    expect(screen.getByRole("alert")).toHaveTextContent(/no audio/i);
    expect(onComplete).not.toHaveBeenCalled();
  });
});

describe("RecordPanel upload", () => {
  it("hands over a chosen file with its duration", async () => {
    media.duration = 12.3456;
    const { onComplete } = setup();
    const file = audioFile();
    await choose(file);

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith({
      blob: file,
      mimeType: "audio/mpeg",
      durationMs: 12_346,
    });
    expect(screen.getByRole("status")).toHaveTextContent("talk.mp3");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:fake");
  });

  it("relabels the blob when the browser's type is not the upload type", async () => {
    const { onComplete } = setup();
    await choose(audioFile("video/webm", "talk.webm"));

    const [file] = onComplete.mock.calls[0];
    expect(file.mimeType).toBe("audio/webm");
    expect(file.blob.type).toBe("audio/webm");
  });

  it("finds the duration of a file that reports Infinity", async () => {
    media = {
      duration: Infinity,
      durationAfterSeek: 42,
      outcome: "loadedmetadata",
    };
    const { onComplete } = setup();
    await choose(audioFile("audio/webm", "talk.webm"));

    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ durationMs: 42_000 }),
    );
  });

  it.each([
    ["never resolves", { duration: Infinity, outcome: "loadedmetadata" }],
    ["is not a number", { duration: NaN, outcome: "loadedmetadata" }],
    ["is zero", { duration: 0, outcome: "loadedmetadata" }],
    ["errors", { duration: 0, outcome: "error" }],
    ["never loads", { duration: 0, outcome: "hang" }],
  ] as const)("rejects a file whose duration %s", async (_, behaviour) => {
    media = behaviour;
    const { onComplete } = setup();
    await choose(audioFile());
    await advance(15_000);

    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't read/i);
    expect(onComplete).not.toHaveBeenCalled();
    expect(fileInput()).toBeEnabled();
  });

  it("rejects a file over the time cap with a clear message", async () => {
    media.duration = 180.6;
    const { onComplete } = setup(PRACTICE_MAX_MS);
    await choose(audioFile());

    expect(screen.getByRole("alert")).toHaveTextContent(
      "That file is 3:01 long. The limit is 3:00. Choose a shorter file.",
    );
    expect(onComplete).not.toHaveBeenCalled();
  });

  it.each([180, 180.5])(
    "accepts a %s s file within the cap's tolerance",
    async (duration) => {
      media.duration = duration;
      const { onComplete } = setup(PRACTICE_MAX_MS);
      await choose(audioFile());

      expect(onComplete).toHaveBeenCalledWith(
        expect.objectContaining({ durationMs: 180_000 }),
      );
    },
  );

  it.each([
    [audioFile("audio/flac", "talk.flac"), /isn't supported/i],
    [new File([], "talk.mp3", { type: "audio/mpeg" }), /empty/i],
  ])("rejects an unusable file", async (file, message) => {
    const { onComplete } = setup();
    await choose(file);

    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("blocks recording and further files while reading one", async () => {
    media.outcome = "hang";
    const { onComplete } = setup();
    fileInput().focus();
    await choose(audioFile());

    expectBlocked(fileInput());
    expect(fileInput()).toHaveFocus();
    // E.g. a file dropped onto the input.
    await choose(audioFile("audio/flac", "talk.flac"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(onComplete).not.toHaveBeenCalled();
    await click(/start recording/i);
    expect(fake.getUserMedia).not.toHaveBeenCalled();
  });

  it("drops a file still being read when unmounted", async () => {
    media.outcome = "hang";
    const { onComplete, unmount } = setup();
    await choose(audioFile());
    unmount();
    await advance(15_000);

    expect(onComplete).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:fake");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears an upload error when recording starts", async () => {
    setup();
    await choose(audioFile("audio/flac", "talk.flac"));
    await click(/start recording/i);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("RecordPanel cancelling a permission request", () => {
  const pendingPermission = () => {
    let grant!: (stream: FakeStream) => void;
    fake.getUserMedia.mockReturnValue(
      new Promise<FakeStream>((done) => (grant = done)),
    );
    return () => act(async () => grant(fake.stream));
  };
  const queryCancel = () => screen.queryByRole("button", { name: /cancel/i });

  it("returns to Start, and a late grant stops the tracks", async () => {
    const grant = pendingPermission();
    const { onComplete } = setup();
    expect(queryCancel()).not.toBeInTheDocument();
    await click(/start recording/i);
    queryCancel()!.focus();
    await click(/cancel/i);

    const startButton = screen.getByRole("button", {
      name: /start recording/i,
    });
    expect(startButton).toHaveFocus();
    expect(queryCancel()).not.toBeInTheDocument();

    await grant();
    expect(fake.stream.tracks[0].stop).toHaveBeenCalled();
    expect(FakeMediaRecorder.instances).toHaveLength(0);
    expect(startButton).toHaveAccessibleName(/start recording/i);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("keeps focus on the panel when permission arrives", async () => {
    const grant = pendingPermission();
    setup();
    await click(/start recording/i);
    queryCancel()!.focus();
    await grant();

    expect(
      screen.getByRole("button", { name: /stop recording/i }),
    ).toHaveFocus();
  });
});

describe("RecordPanel interruptions", () => {
  it("warns that the microphone was interrupted and keeps the audio", async () => {
    const { onComplete } = setup();
    await click(/start recording/i);
    await act(async () => {
      fake.stream.tracks[0].dispatchEvent(new Event("mute"));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      /microphone interrupted/i,
    );

    await click(/stop recording/i);
    expect(screen.getByRole("alert")).toHaveTextContent(
      /microphone interrupted/i,
    );
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the time limit", () => advance(5_000)],
    [
      "a lost microphone",
      () =>
        act(async () => {
          fake.stream.tracks[0].dispatchEvent(new Event("ended"));
        }),
    ],
  ])("ignores clicks just after %s stops the recording", async (_, end) => {
    const { onClear } = setup(5_000);
    await click(/start recording/i);
    await end();

    await advance(400);
    await click(/record again/i);
    expect(fake.getUserMedia).toHaveBeenCalledTimes(1);
    expect(onClear).not.toHaveBeenCalled();

    await advance(100);
    await click(/record again/i);
    expect(fake.getUserMedia).toHaveBeenCalledTimes(2);
  });

  it("allows recording again at once after the user stops", async () => {
    setup();
    await click(/start recording/i);
    await click(/stop recording/i);
    await click(/record again/i);

    expect(fake.getUserMedia).toHaveBeenCalledTimes(2);
  });
});

describe("RecordPanel replacing a file", () => {
  const record = async () => {
    await click(/start recording/i);
    await advance(2_000);
    await click(/stop recording/i);
  };

  it.each([
    ["type", audioFile("audio/flac", "talk.flac"), 10],
    ["length", audioFile(), 5_000],
    ["metadata", audioFile(), NaN],
  ])(
    "keeps the recording when a file has a bad %s",
    async (_, file, length) => {
      media.duration = length;
      const { onComplete, onClear } = setup();
      await record();
      await choose(file);

      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent(/finished.*0:02/i);
      expect(screen.getByRole("timer")).toHaveTextContent("0:02");
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onClear).not.toHaveBeenCalled();
    },
  );

  it("keeps an uploaded file when the next one is refused", async () => {
    const { onClear } = setup();
    await choose(audioFile());
    await choose(audioFile("audio/flac", "talk.flac"));

    expect(screen.getByRole("status")).toHaveTextContent("talk.mp3");
    expect(onClear).not.toHaveBeenCalled();
  });

  it("replaces the recording with a good file", async () => {
    const { onComplete, onClear } = setup();
    await record();
    await choose(audioFile());

    expect(onComplete).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent("talk.mp3");
    expect(screen.getByRole("timer")).toHaveTextContent("0:00");
    expect(onClear).not.toHaveBeenCalled();
  });

  it.each([
    ["a recording", record, /record again/i],
    ["an upload", () => choose(audioFile()), /start recording/i],
  ])("clears %s when a new recording starts", async (_, make, button) => {
    const { onClear } = setup();
    await make();
    await click(button);

    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("has nothing to clear on the first recording", async () => {
    const { onClear } = setup();
    await click(/start recording/i);

    expect(onClear).not.toHaveBeenCalled();
  });
});

describe("RecordPanel time cues", () => {
  const record = async (ms: number) => {
    await click(/start recording/i);
    await advance(ms);
  };
  const withTarget = (targetMs?: number) =>
    render(
      <RecordPanel
        maxDurationMs={TALK_MAX_MS}
        targetMs={targetMs}
        onComplete={() => {}}
      />,
    );

  it("counts down to the talk's own limit, then says it has passed", async () => {
    withTarget(120_000);
    expect(
      screen.getByText("Each block is a minute. Wrap up by 2:00."),
    ).toBeInTheDocument();
    await record(121_000);

    expect(
      screen.getByText("You’re past 2:00. Bring it to a close."),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/past your 2:00/i);
  });

  it.each([undefined, 30 * 60_000])(
    "names the recorder's cap when the limit is %s",
    (targetMs) => {
      withTarget(targetMs);

      expect(
        screen.getByText("Each block is a minute. Recording stops at 20:00."),
      ).toBeInTheDocument();
    },
  );
});

describe("RecordPanel's timer and upload", () => {
  it("shows the talk's own limit under the timer", () => {
    render(
      <RecordPanel
        maxDurationMs={TALK_MAX_MS}
        targetMs={300_000}
        onComplete={() => {}}
      />,
    );

    expect(screen.getByRole("timer")).toHaveTextContent("0:00 of 5:00");
  });

  it("puts the file upload away while recording", async () => {
    setup();
    expect(fileInput()).toBeVisible();
    await click(/start recording/i);
    expect(fileInput()).not.toBeVisible();
    await click(/stop recording/i);
    expect(fileInput()).toBeVisible();
  });
});

describe("RecordPanel with its screen", () => {
  const props = { maxDurationMs: TALK_MAX_MS, onComplete: vi.fn() };
  const finishTake = async () => {
    await click(/start recording/i);
    await advance(1_000);
    await click(/stop recording/i);
  };

  it("reports when recording starts and stops", async () => {
    const onRecordingChange = vi.fn();
    render(<RecordPanel {...props} onRecordingChange={onRecordingChange} />);
    await click(/start recording/i);
    expect(onRecordingChange).toHaveBeenLastCalledWith(true);
    await click(/stop recording/i);
    expect(onRecordingChange).toHaveBeenLastCalledWith(false);
  });

  it("neither records nor takes files while locked", async () => {
    render(<RecordPanel {...props} locked />);
    await click(/start recording/i);

    expect(fake.getUserMedia).not.toHaveBeenCalled();
    expectBlocked(fileInput());
  });

  it("confirms before recording over a file that would be lost", async () => {
    const onClear = vi.fn();
    render(
      <RecordPanel {...props} onClear={onClear} replaceWarning="Discard it?" />,
    );
    await finishTake();
    await click(/record again/i);

    expect(screen.getByRole("group", { name: "Discard it?" })).toBeVisible();
    expect(onClear).not.toHaveBeenCalled();
    expect(fake.getUserMedia).toHaveBeenCalledTimes(1);

    await click(/discard and record/i);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(fake.getUserMedia).toHaveBeenCalledTimes(2);
  });

  it.each([
    [/replace it/i, 2],
    [/keep my recording/i, 1],
  ])(
    "asks before a file replaces an unsaved recording: %s",
    async (answer, handedOver) => {
      const onComplete = vi.fn();
      render(
        <RecordPanel
          {...props}
          onComplete={onComplete}
          replaceWarning="Discard it?"
        />,
      );
      await finishTake();
      await choose(audioFile());

      expect(
        screen.getByRole("group", { name: /replace your unsaved recording/i }),
      ).toBeVisible();
      expect(onComplete).toHaveBeenCalledTimes(1);

      await click(answer);
      expect(onComplete).toHaveBeenCalledTimes(handedOver);
      expect(screen.queryByRole("group")).not.toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent(
        handedOver === 2 ? /talk\.mp3/ : /recording finished/i,
      );
    },
  );
});

/** What the shortcut and the drop target are tried with. */
const desk = (
  props: Partial<React.ComponentProps<typeof RecordPanel>> = {},
) => {
  const onComplete = vi.fn();
  const tree = (extra: typeof props) => (
    <StrictMode>
      <input aria-label="A box" />
      <textarea aria-label="A long box" />
      <select aria-label="A choice" />
      <div contentEditable suppressContentEditableWarning data-testid="rich">
        <span data-testid="inside-rich">words</span>
      </div>
      <p data-testid="elsewhere">Elsewhere</p>
      <RecordPanel
        desktopControls
        maxDurationMs={TALK_MAX_MS}
        onComplete={onComplete}
        {...props}
        {...extra}
      />
    </StrictMode>
  );
  const view = render(tree({}));
  return {
    onComplete,
    ...view,
    update: (extra: typeof props) => view.rerender(tree(extra)),
  };
};

const press = async (init: KeyboardEventInit = {}, target?: Element) => {
  let allowed = true;
  await act(async () => {
    allowed = fireEvent.keyDown(target ?? document.body, { key: "r", ...init });
  });
  return allowed;
};
const recordButton = () =>
  screen.getByRole("button", { name: /recording|record again|microphone/i });

describe("RecordPanel R shortcut", () => {
  it("starts and stops recording, like the button", async () => {
    const { onComplete } = desk();

    await press();
    expect(recordButton()).toHaveAccessibleName("Stop recording");
    await advance(2_000);
    await press({ key: "R", shiftKey: true });

    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("shows the hint without changing the button's name", () => {
    desk();

    const button = screen.getByRole("button", { name: "Start recording" });
    expect(button).toHaveAttribute("aria-keyshortcuts", "r");
    expect(button.querySelector("kbd")).toHaveTextContent("R");
  });

  it("is off without desktop controls", async () => {
    desk({ desktopControls: false });

    await press();

    expect(fake.getUserMedia).not.toHaveBeenCalled();
    const button = screen.getByRole("button", { name: "Start recording" });
    expect(button).not.toHaveAttribute("aria-keyshortcuts");
    expect(button.querySelector("kbd")).toBeNull();
    expect(screen.queryByText(/drop an audio file/i)).toBeNull();
  });

  it("stops listening once gone", async () => {
    const view = desk();
    view.unmount();

    await press();

    expect(fake.getUserMedia).not.toHaveBeenCalled();
  });

  it.each([
    ["in a text box", () => screen.getByRole("textbox", { name: "A box" })],
    ["in a text area", () => screen.getByLabelText("A long box")],
    ["in a select", () => screen.getByLabelText("A choice")],
    ["in editable text", () => screen.getByTestId("rich")],
    ["inside editable text", () => screen.getByTestId("inside-rich")],
    ["on the file input", () => fileInput()],
  ])("is ignored %s", async (_, target) => {
    desk();

    expect(await press({}, target())).toBe(true);

    expect(fake.getUserMedia).not.toHaveBeenCalled();
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Meta", { metaKey: true }],
    ["Alt", { altKey: true }],
    ["key repeat", { repeat: true }],
    ["composition", { isComposing: true }],
    ["another key", { key: "e" }],
  ])("is ignored with %s", async (_, init) => {
    desk();

    expect(await press(init)).toBe(true);

    expect(fake.getUserMedia).not.toHaveBeenCalled();
  });

  it("is ignored while any confirmation is open", async () => {
    desk();
    const question = document.createElement("div");
    question.setAttribute("data-confirmation", "");
    document.body.append(question);

    await press();
    question.remove();

    expect(fake.getUserMedia).not.toHaveBeenCalled();
  });

  it("asks before replacing an unsaved recording, and then waits", async () => {
    desk({ replaceWarning: "Discard it?" });
    await press();
    await advance(1_000);
    await press();
    await advance(1_000);

    await press();
    expect(screen.getByRole("group", { name: "Discard it?" })).toBeVisible();
    await press();

    expect(screen.getByRole("group", { name: "Discard it?" })).toBeVisible();
    expect(fake.getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("does nothing while locked", async () => {
    desk({ locked: true });

    await press();

    expect(fake.getUserMedia).not.toHaveBeenCalled();
  });
});

/** A drag of files, as the browser reports one. Returns whether it ran on. */
const drag = async (
  type: "dragOver" | "drop" | "dragLeave",
  target: Element,
  files: File[] = [],
  types = ["Files"],
) => {
  const dataTransfer = { types, files, dropEffect: "copy" };
  let allowed = true;
  await act(async () => {
    allowed = fireEvent[type](target, { dataTransfer });
  });
  return { allowed, dataTransfer };
};
const panel = () => screen.getByRole("region", { name: "Record or upload" });

describe("RecordPanel drag and drop", () => {
  it("takes a dropped file as the file input would, the first of several", async () => {
    const { onComplete } = desk();

    const { allowed } = await drag("drop", panel(), [
      audioFile("audio/mpeg", "first.mp3"),
      audioFile("audio/mpeg", "second.mp3"),
    ]);
    await advance(0);

    expect(allowed).toBe(false);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("first.mp3");
  });

  it("shows where to drop while a file is over the panel", async () => {
    desk();
    expect(screen.getByText("or drop an audio file here")).toBeVisible();

    const over = await drag("dragOver", panel());
    expect(over.allowed).toBe(false);
    expect(over.dataTransfer.dropEffect).toBe("copy");
    expect(panel()).toHaveAttribute("data-drag-over");

    await drag("dragOver", screen.getByTestId("elsewhere"));
    expect(panel()).not.toHaveAttribute("data-drag-over");

    await drag("dragOver", panel());
    // Out of the window.
    await drag("dragLeave", panel());
    expect(panel()).not.toHaveAttribute("data-drag-over");
  });

  it("clears the drag-over state on drop", async () => {
    desk();
    await drag("dragOver", panel());

    await drag("drop", panel(), [audioFile()]);

    expect(panel()).not.toHaveAttribute("data-drag-over");
  });

  it("refuses a dropped file of the wrong type", async () => {
    const { onComplete } = desk();

    await drag("drop", panel(), [audioFile("text/plain", "notes.txt")]);

    expect(screen.getByRole("alert")).toHaveTextContent(/isn't supported/i);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("refuses a dropped file that is too long", async () => {
    media.duration = TALK_MAX_MS / 1000 + 60;
    const { onComplete } = desk();

    await drag("drop", panel(), [audioFile()]);
    await advance(0);

    expect(screen.getByRole("alert")).toHaveTextContent(/the limit is 20:00/i);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("asks before a dropped file replaces a recording", async () => {
    const { onComplete } = desk({ replaceWarning: "Discard it?" });
    await click(/start recording/i);
    await advance(1_000);
    await click(/stop recording/i);

    await drag("drop", panel(), [audioFile()]);
    await advance(0);

    expect(
      screen.getByRole("group", {
        name: "Replace your unsaved recording with talk.mp3?",
      }),
    ).toBeVisible();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["while recording", {}, true],
    ["while locked", { locked: true }, false],
  ])("ignores a drop %s", async (_, props, recordFirst) => {
    const { onComplete } = desk(props);
    if (recordFirst) await click(/start recording/i);

    const over = await drag("dragOver", panel());
    expect(over.dataTransfer.dropEffect).toBe("none");
    expect(panel()).not.toHaveAttribute("data-drag-over");
    const { allowed } = await drag("drop", panel(), [audioFile()]);
    await advance(0);

    expect(allowed).toBe(false);
    expect(onComplete).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    if (recordFirst) expect(recordButton()).toHaveAccessibleName(/stop/i);
  });

  it("does nothing with a file dropped elsewhere, and stays on the page", async () => {
    const { onComplete } = desk();
    const elsewhere = screen.getByTestId("elsewhere");

    const over = await drag("dragOver", elsewhere);
    const dropped = await drag("drop", elsewhere, [audioFile()]);
    await advance(0);

    expect(over.allowed).toBe(false);
    expect(over.dataTransfer.dropEffect).toBe("none");
    expect(dropped.allowed).toBe(false);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("leaves dragged text alone", async () => {
    desk();
    const box = screen.getByLabelText("A long box");

    expect((await drag("dragOver", box, [], ["text/plain"])).allowed).toBe(
      true,
    );
    expect((await drag("drop", box, [], ["text/plain"])).allowed).toBe(true);
  });

  it("leaves drops to the browser without desktop controls, and once gone", async () => {
    const off = desk({ desktopControls: false });
    expect((await drag("drop", panel(), [audioFile()])).allowed).toBe(true);
    off.unmount();

    const gone = desk();
    gone.unmount();
    expect((await drag("drop", document.body, [audioFile()])).allowed).toBe(
      true,
    );
  });

  it("holds a file read while the panel became locked", async () => {
    media.outcome = "hang";
    let ready = () => {};
    vi.mocked(HTMLMediaElement.prototype.load).mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      if (!this.getAttribute("src")) return;
      Object.defineProperty(this, "duration", { get: () => 10 });
      ready = () => this.dispatchEvent(new Event("loadedmetadata"));
    });
    const view = desk();
    await choose(audioFile("audio/mpeg", "late.mp3"));
    view.update({ locked: true });

    await act(async () => ready());

    expect(view.onComplete).not.toHaveBeenCalled();
    view.update({ locked: false });
    expect(screen.getByRole("group", { name: /late\.mp3/ })).toBeVisible();
  });

  it("reports when the microphone is in use, until gone", async () => {
    const onMicChange = vi.fn();
    const view = desk({ onMicChange });
    expect(onMicChange).not.toHaveBeenCalled();

    await click(/start recording/i);
    expect(onMicChange).toHaveBeenLastCalledWith(true);
    await click(/stop recording/i);
    expect(onMicChange).toHaveBeenLastCalledWith(false);

    await click(/record again/i);
    view.unmount();
    expect(onMicChange).toHaveBeenLastCalledWith(false);
  });
});

/** A file whose length is read only when the test says so. */
const slowFile = () => {
  const reader = { ready: () => {} };
  vi.mocked(HTMLMediaElement.prototype.load).mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    if (!this.getAttribute("src")) return;
    Object.defineProperty(this, "duration", { get: () => 10 });
    reader.ready = () => this.dispatchEvent(new Event("loadedmetadata"));
  });
  return reader;
};

const shortcutSwitch = () =>
  screen.getByRole("switch", { name: "Keyboard shortcut (R)" });
const toggleShortcut = () => act(async () => shortcutSwitch().click());

describe("RecordPanel shortcut switch", () => {
  beforeEach(() => window.localStorage.clear());

  it("is on at first, and only with desktop controls", () => {
    const view = desk();
    expect(shortcutSwitch()).toBeChecked();
    view.unmount();

    desk({ desktopControls: false });
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("turns off the key, the hint and the announcement, and remembers", async () => {
    const listening = vi.spyOn(window, "addEventListener");
    const view = desk();

    await toggleShortcut();
    await press();

    expect(shortcutSwitch()).not.toBeChecked();
    expect(fake.getUserMedia).not.toHaveBeenCalled();
    expect(recordButton()).not.toHaveAttribute("aria-keyshortcuts");
    expect(recordButton().querySelector("kbd")).toBeNull();
    view.unmount();
    listening.mockClear();
    desk();
    expect(shortcutSwitch()).not.toBeChecked();
    expect(listening.mock.calls.map(([type]) => type)).not.toContain("keydown");

    await toggleShortcut();
    await press();
    expect(fake.getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("leaves dropping files on when off", async () => {
    const { onComplete } = desk();
    await toggleShortcut();

    await drag("drop", panel(), [audioFile()]);
    await advance(0);

    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("renders on the server as on, whatever was stored", () => {
    window.localStorage.setItem("spark.shortcut.r", "off");

    const html = renderToString(
      <RecordPanel
        desktopControls
        maxDurationMs={1000}
        onComplete={() => {}}
      />,
    );

    expect(html).toContain('aria-keyshortcuts="r"');
  });

  // Last: what it chooses outlives the test, as it would the page.
  it("still switches when storage is unavailable", async () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    desk();
    expect(shortcutSwitch()).toBeChecked();

    await toggleShortcut();
    await press();

    expect(shortcutSwitch()).not.toBeChecked();
    expect(fake.getUserMedia).not.toHaveBeenCalled();
    await toggleShortcut();
    await press();
    expect(fake.getUserMedia).toHaveBeenCalledTimes(1);
  });
});

describe("RecordPanel focus, view and drop hint", () => {
  const scroll = vi.fn();
  beforeEach(() => {
    scroll.mockReset();
    Element.prototype.scrollIntoView = scroll;
  });
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it("takes focus from a player a recording is about to remove", async () => {
    desk();
    const player = document.createElement("audio");
    player.tabIndex = 0;
    document.body.append(player);
    player.focus();
    expect(player).toHaveFocus();

    await press({}, player);

    expect(recordButton()).toHaveFocus();
    player.remove();
  });

  it("leaves focus elsewhere where it is", async () => {
    desk();
    const elsewhere = screen.getByTestId("elsewhere");
    elsewhere.tabIndex = 0;
    elsewhere.focus();

    await press({}, elsewhere);

    expect(elsewhere).toHaveFocus();
  });

  it("brings the button into view when recording starts, and when asked", async () => {
    const view = desk({ revealKey: 0 });
    view.update({ revealKey: 1 });
    expect(scroll).not.toHaveBeenCalled();

    await press();
    expect(scroll).toHaveBeenLastCalledWith({ block: "nearest" });
    expect(scroll.mock.contexts.at(-1)).toBe(recordButton());
    scroll.mockClear();
    view.update({ revealKey: 2 });
    expect(scroll).toHaveBeenCalled();
  });

  it("does not scroll without desktop controls", async () => {
    desk({ desktopControls: false });

    await click(/start recording/i);

    expect(scroll).not.toHaveBeenCalled();
  });

  it("offers dropping only while a drop would be taken", async () => {
    slowFile();
    const view = desk();
    const hint = () => screen.queryByText("or drop an audio file here");

    view.update({ locked: true });
    expect(hint()).toBeNull();
    view.update({ locked: false });
    expect(hint()).toBeVisible();
    await choose(audioFile());
    expect(hint()).toBeNull();
  });

  it("outlines the panel only while a file is over it", () => {
    desk();

    const outlines = panel()
      .className.split(" ")
      .filter((name) => name.includes("outline"));

    expect(outlines.length).toBeGreaterThan(0);
    for (const name of outlines) expect(name).toMatch(/^data-drag-over:/);
  });

  it("holds a file if the panel was locked at any time while reading", async () => {
    const reader = slowFile();
    const view = desk();
    await choose(audioFile("audio/mpeg", "late.mp3"));
    view.update({ locked: true });
    view.update({ locked: false });

    await act(async () => reader.ready());

    expect(view.onComplete).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: /late\.mp3/ })).toBeVisible();
  });

  it("hands a slow file to the parent as it is by then", async () => {
    const reader = slowFile();
    const view = desk();
    await choose(audioFile());
    const later = vi.fn();
    view.update({ onComplete: later });

    await act(async () => reader.ready());

    expect(later).toHaveBeenCalledTimes(1);
    expect(view.onComplete).not.toHaveBeenCalled();
  });
});
