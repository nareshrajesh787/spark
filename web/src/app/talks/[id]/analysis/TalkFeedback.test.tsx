import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestAnalysis } from "@/analysis/actions";
import { NavGuardProvider } from "@/components/shell/nav-guard";
import {
  installViewport,
  testRouter,
  WithRouter,
} from "@/components/shell/testing";
import { installFakeRecording } from "@/recording/testing";
import { TalkScreen, type TalkSummary } from "../TalkScreen";
import type { TakeSummary } from "../TakesList";
import { finished, underWay } from "./testing";
import type { AnalysisData } from "./types";

vi.mock("next/navigation", async () => {
  const { testRouter } = await import("@/components/shell/testing");
  return {
    useRouter: () => ({ ...testRouter, refresh: vi.fn() }),
    unstable_rethrow: () => {},
  };
});
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }));
vi.mock("@/takes/actions", () => ({
  saveTake: vi.fn(),
  removeTake: vi.fn(),
  discardUpload: vi.fn(),
}));
vi.mock("@/talks/actions", () => ({
  removeTalk: vi.fn(),
  saveScript: vi.fn(),
}));
vi.mock("@/analysis/actions", () => ({ requestAnalysis: vi.fn() }));

const talk: TalkSummary = {
  id: "talk-1",
  title: "Q3 product pitch",
  type: "pitch",
  audience: "Leadership team",
  description: "",
  script: "Rivers matter.",
  goals: [],
  timeLimitMinSec: null,
  timeLimitMaxSec: 50,
  talkDate: null,
  hasQa: false,
};

const take = (analysis?: TakeSummary["analysis"]): TakeSummary => ({
  id: "a",
  durationMs: 60_000,
  createdAt: "2026-12-01T12:00:00Z",
  analysis,
});

/** What the status route answers with, in turn; the last one repeats. */
let answers: (AnalysisData | null | number)[];
const fetched = vi.fn(async () => {
  const next = answers.length > 1 ? answers.shift()! : answers[0]!;
  return typeof next === "number"
    ? new Response(null, { status: next })
    : Response.json({ analysis: next });
});

const played: { at: number }[] = [];

const show = ({
  status,
  on = true,
  used = true,
}: {
  status?: TakeSummary["analysis"];
  on?: boolean;
  used?: boolean;
}) =>
  render(
    <WithRouter>
      <NavGuardProvider>
        <TalkScreen
          userId="u1"
          talk={talk}
          takes={[take(on ? (status ?? null) : undefined)]}
          analysis={on ? { used } : undefined}
        />
      </NavGuardProvider>
    </WithRouter>,
  );

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(button(name));
  });
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const panel = () =>
  screen.getByRole("region", { name: "Feedback on Baseline" });
const queryPanel = () =>
  screen.queryByRole("region", { name: "Feedback on Baseline" });
const popEntry = () => {
  window.history.replaceState(null, "");
  window.dispatchEvent(new PopStateEvent("popstate"));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-02T15:00:00Z"));
  window.history.replaceState(null, "");
  vi.spyOn(window.history, "back").mockImplementation(popEntry);
  testRouter.push.mockReset();
  answers = [finished()];
  fetched.mockClear();
  vi.stubGlobal("fetch", fetched);
  vi.mocked(requestAnalysis).mockReset();
  played.length = 0;
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    played.push({ at: this.currentTime });
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("with analysis switched off", () => {
  it("shows nothing about it and asks for nothing", async () => {
    show({ on: false });
    await advance(10_000);

    expect(document.body.textContent).not.toMatch(
      /feedback|AssemblyAI|Google|analys/i,
    );
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe("before analysis is first used", () => {
  const SAID = /audio goes to AssemblyAI[\s\S]*Google[\s\S]*Neither trains/;

  it("says plainly where the audio and text go", () => {
    show({ used: false });

    expect(screen.getAllByText(SAID).length).toBeGreaterThan(0);
  });

  it("says so beside the recorder, even on a talk with takes", async () => {
    installViewport(true);
    installFakeRecording();
    show({ used: false });

    expect(
      within(document.querySelector<HTMLElement>("[data-recorder]")!).getByText(
        SAID,
      ),
    ).toBeVisible();
  });

  it("never claims that nothing is retained", () => {
    show({ used: false });

    expect(document.body.textContent).not.toMatch(/retain|stored|keep/i);
  });
});

describe("a take that has no analysis", () => {
  it("explains, sends on request and follows the progress", async () => {
    answers = [null, underWay(), finished()];
    vi.mocked(requestAnalysis).mockResolvedValue({ status: "started" });
    show({ used: false });

    await click(/Get feedback/);
    expect(within(panel()).getByText(/AssemblyAI/)).toBeVisible();
    expect(requestAnalysis).not.toHaveBeenCalled();

    await click("Send for feedback");
    expect(requestAnalysis).toHaveBeenCalledWith("a");
    expect(
      within(panel()).getByRole("list", { name: "Progress" }),
    ).toHaveTextContent("Listening to your voice");

    await advance(3_000);
    expect(
      within(panel()).getByRole("heading", { name: "End on the ask" }),
    ).toBeVisible();
    expect(
      within(panel()).queryByRole("list", { name: "Progress" }),
    ).toBeNull();
  });

  it.each([
    [{ status: "signed-out" } as const, /signed out/i],
    [{ status: "failed" } as const, /couldn’t start/i],
    [{ status: "disabled" } as const, /isn’t available/i],
    [{ status: "consent-needed" } as const, /agree to the terms/i],
  ])("says what happened on %o", async (result, words) => {
    answers = [null];
    vi.mocked(requestAnalysis).mockResolvedValue(result);
    show({});
    await click(/Get feedback/);
    await click("Send for feedback");

    expect(within(panel()).getByRole("alert")).toHaveTextContent(words);
  });

  it("survives the request not arriving", async () => {
    answers = [null];
    vi.mocked(requestAnalysis).mockRejectedValue(new Error("offline"));
    show({});
    await click(/Get feedback/);
    await click("Send for feedback");

    expect(within(panel()).getByRole("alert")).toHaveTextContent(
      /couldn’t reach/i,
    );
    expect(button("Send for feedback")).toBeEnabled();
  });
});

describe("an analysis under way", () => {
  it("is polled until it is done, and then no more", async () => {
    const { acoustics, transcript, measures } = finished();
    answers = [
      underWay({ status: "judging", acoustics, transcript, measures }),
      finished(),
    ];
    show({ status: "queued" });
    await advance(3_000);
    expect(button(/Feedback in progress/)).toBeVisible();

    await advance(3_000);
    expect(button(/See feedback/)).toBeVisible();
    const calls = fetched.mock.calls.length;
    await advance(60_000);
    expect(fetched.mock.calls.length).toBe(calls);
  });

  it("shows what has arrived while the rest is on its way", async () => {
    const { acoustics, transcript, measures } = finished();
    answers = [
      underWay({ status: "judging", acoustics, transcript, measures }),
    ];
    show({ status: "judging" });
    await click(/Feedback in progress/);

    const view = within(panel());
    expect(view.getByRole("heading", { name: "Delivery" })).toBeVisible();
    expect(view.getByText("Transcript")).toBeVisible();
    expect(view.queryByRole("heading", { name: /next fix/i })).toBeNull();
    expect(view.getByRole("status")).toHaveTextContent(
      "Step 4 of 5: Judging content and delivery",
    );
  });

  it("says when it can't be reached, and carries on", async () => {
    answers = [500, finished()];
    show({ status: "queued" });
    await click(/Feedback in progress/);
    expect(within(panel()).getByRole("alert")).toHaveTextContent(
      /couldn’t reach/i,
    );

    await advance(10_000);
    expect(
      within(panel()).getByRole("heading", { name: "End on the ask" }),
    ).toBeVisible();
  });

  it("stops asking once signed out", async () => {
    answers = [401];
    show({ status: "queued" });
    await click(/Feedback in progress/);
    await advance(60_000);

    expect(within(panel()).getByRole("alert")).toHaveTextContent(/signed out/i);
    expect(fetched).toHaveBeenCalledTimes(1);
  });
});

describe("finished feedback", () => {
  const open = async () => {
    show({ status: "done" });
    await click(/See feedback/);
    return within(panel());
  };

  it("puts the delivery figures under the takes on a wide window", async () => {
    installViewport(true);
    show({ status: "done" });
    await click(/See feedback/);

    const heading = screen.getByRole("heading", { name: "Delivery" });
    expect(heading).toBeVisible();
    expect(panel()).not.toContainElement(heading);

    // Their moments still play in the open take's player.
    await act(async () => {
      fireEvent.click(
        within(heading.closest("section")!).getAllByRole("button", {
          name: /^Play/,
        })[0]!,
      );
    });
    expect(played).toHaveLength(1);
  });

  it("puts the coach's notes and the measures into the transcript", async () => {
    const base = finished();
    const word = (text: string, startMs: number) => ({
      text,
      startMs,
      endMs: startMs + 300,
      confidence: 0.9,
    });
    answers = [
      finished({
        transcript: {
          language: "en",
          words: [
            word("Rivers", 1_000),
            word("um", 1_400),
            word("matter.", 1_800),
            word("So", 31_000),
            word("fund", 40_000),
            word("banks.", 40_400),
          ],
        },
        measures: {
          ...base.measures!,
          pauses: [{ startMs: 31_300, endMs: 40_000, placement: "mid-phrase" }],
        },
      }),
    ];
    const view = await open();
    const transcript = view.getByText("Transcript").closest("details")!;
    // Only fillers are highlighted. "So" is one: the long stop sets it off.
    expect(
      [...transcript.querySelectorAll("mark")].map((mark) => mark.textContent),
    ).toEqual(["um", "So"]);
    expect(transcript).toHaveTextContent(
      "What worked: Your first line landed.",
    );
    expect(transcript).toHaveTextContent("To fix: End on the ask");
    // Each note frames the words it is about.
    const stretch = (tone: string) =>
      transcript.querySelector(`[data-stretch="${tone}"]`);
    expect(stretch("praise")).toHaveTextContent(/landed\..*Rivers um matter\./);
    expect(stretch("praise")).not.toHaveTextContent("fund");
    expect(stretch("fix")).toHaveTextContent(/End on the ask.*fund banks\./);
    expect(transcript).toHaveTextContent("stopped 8.7 s");
    // The second half was said faster than a pitch is comfortable at.
    expect(transcript).toHaveTextContent("Fast here, 210 words a minute");
  });

  it("reads as a note: praise, the fix, more praise, then the data", async () => {
    const view = await open();

    const order = [
      "Your first line landed.",
      "End on the ask",
      "You paused after the problem.",
      "Where you are",
      "Delivery",
      "Script coverage",
    ].map((text) => panel().textContent!.indexOf(text));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order).not.toContain(-1);
    expect(view.getByRole("heading", { name: "Your next fix" })).toBeVisible();
    expect(view.getByText("Say the number, then stop.")).toBeVisible();
  });

  it("links to practice for what the take showed", async () => {
    answers = [
      finished({
        practise: { drillId: "drill-pace-decision", line: "you rush openings" },
      }),
    ];
    const view = await open();

    expect(
      view.getByRole("link", {
        name: "Your talk showed you rush openings: practise that",
      }),
    ).toHaveAttribute("href", "/practice?drill=drill-pace-decision");
  });

  it("gives three levels in words and no overall score", async () => {
    const view = await open();

    for (const level of ["Level 3 of 5", "Level 4 of 5", "Level 2 of 5"]) {
      expect(view.getByText(level, { exact: false })).toBeInTheDocument();
    }
    expect(panel().textContent).not.toMatch(/overall|score/i);
  });

  describe("against the previous take", () => {
    const previous = (fixTitles: string[]) => ({
      takeName: "Take 2",
      levels: { Content: 2, Organization: 4, Delivery: 3 } as const,
      fixTitles,
    });
    const openWith = async (fixTitles: string[] | null) => {
      answers = [finished({ previous: fixTitles && previous(fixTitles) })];
      return open();
    };

    it("says in words how each level moved", async () => {
      const view = await openWith(["Slow down"]);

      expect(view.getByText("Up one level since Take 2")).toBeInTheDocument();
      expect(view.getByText("Same as Take 2")).toBeInTheDocument();
      expect(view.getByText("Down one level since Take 2")).toBeInTheDocument();
    });

    it("marks a fix that is back again, and one that is new", async () => {
      const back = await openWith(["End on the ask"]);
      const again = back.getByText("Back again");
      expect(again).toHaveClass("rounded-full");
      expect(again.querySelector("svg")).not.toBeNull();
      expect(back.queryByText("New")).not.toBeInTheDocument();
      cleanup();

      const fresh = await openWith(["Slow down"]);
      const added = fresh.getByText("New");
      expect(added).toHaveClass("rounded-full");
      expect(added.querySelector("svg")).not.toBeNull();
      expect(fresh.queryByText("Back again")).not.toBeInTheDocument();
    });

    it("shows nothing of it on the first take", async () => {
      const view = await openWith(null);

      expect(view.queryByText(/since|Same as/)).not.toBeInTheDocument();
      expect(view.queryByText("Back again")).not.toBeInTheDocument();
      expect(view.queryByText("New")).not.toBeInTheDocument();
    });
  });

  it("gives the delivery measures and the script's fate", async () => {
    await open();
    const text = panel().textContent!;

    expect(text).toContain("192 words a minute");
    expect(text).toContain("0:10 over your 0:50 limit");
    expect(text).toContain("1 filler");
    expect(text).toContain("2 pauses");
    expect(text).toContain("62%");
    expect(text).toContain("Not heard");
  });

  it("plays a moment from where it starts, and stops it at its end", async () => {
    const view = await open();
    const audio = view.getByLabelText<HTMLAudioElement>("Baseline playback");
    expect(audio).toHaveAttribute("src", "/api/takes/a/audio");

    await click("Play this moment, 0:40 to 0:52");
    expect(played).toEqual([{ at: 40 }]);

    vi.mocked(HTMLMediaElement.prototype.pause).mockClear();
    audio.currentTime = 52.1;
    fireEvent.timeUpdate(audio);
    expect(audio.pause).toHaveBeenCalled();
  });

  it("takes focus, closes on Escape and gives focus back", async () => {
    await open();
    expect(
      screen.getByRole("heading", { name: "Feedback on Baseline" }),
    ).toHaveFocus();

    await act(async () => {
      fireEvent.keyDown(panel(), { key: "Escape" });
    });

    expect(queryPanel()).toBeNull();
    expect(button(/See feedback/)).toHaveFocus();
  });

  it("is a screen of its own when narrow, which Back closes", async () => {
    await open();
    expect(screen.queryByRole("button", { name: "Record a take" })).toBeNull();

    await act(async () => popEntry());

    expect(queryPanel()).toBeNull();
    expect(button("Record a take")).toBeVisible();
  });
});

describe("when it didn't work out", () => {
  const open = async (data: AnalysisData) => {
    answers = [data];
    show({ status: data.status });
    await click(
      /Feedback didn’t finish|Feedback is waiting|Not enough speech|in progress/,
    );
    return within(panel());
  };

  it("offers another try after a failure, keeping what was measured", async () => {
    const view = await open(
      finished({
        status: "failed",
        errorCode: "coaching-failed",
        canRetry: true,
        coaching: null,
      }),
    );
    vi.mocked(requestAnalysis).mockResolvedValue({ status: "started" });
    answers = [finished()];
    expect(view.getByRole("heading", { name: "Delivery" })).toBeVisible();

    await click("Try again");

    expect(requestAnalysis).toHaveBeenCalledWith("a");
    expect(
      within(panel()).getByRole("heading", { name: "End on the ask" }),
    ).toBeVisible();
  });

  it("offers no retry for silence", async () => {
    const view = await open(underWay({ status: "no-speech" }));

    expect(view.getByText("Not enough speech to give feedback")).toBeVisible();
    expect(view.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("says when a limit lifts", async () => {
    const view = await open(
      underWay({
        status: "limited",
        errorCode: "daily-limit",
        retryAfter: "2026-12-03T15:00:00.000Z",
      }),
    );

    expect(view.getByText(/Ask again after Dec 3/)).toBeVisible();
    expect(view.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

describe("beside the recorder", () => {
  beforeEach(() => {
    installViewport(true);
    installFakeRecording();
  });

  it("keeps an unsaved recording while feedback is read", async () => {
    show({ status: "done" });
    await click("Start recording");
    await advance(2_000);
    await click("Stop recording");

    await click(/See feedback/);
    expect(button("Save take")).toBeInTheDocument();
    await click("Close feedback");

    expect(button("Save take")).toBeInTheDocument();
  });

  it("keeps a script being typed, and in sight", async () => {
    show({ status: "done" });
    await click("Edit script");
    const field = screen.getByRole("textbox");
    fireEvent.change(field, { target: { value: "Half a thought" } });

    await click(/See feedback/);

    expect(screen.getByRole("textbox")).toHaveValue("Half a thought");
    expect(screen.getByRole("textbox")).toBeVisible();
  });

  it("gives the script its place back while recording", async () => {
    show({ status: "done" });
    await click(/See feedback/);

    await click("Start recording");

    expect(queryPanel()).toBeNull();
    expect(screen.getByRole("heading", { name: "Script" })).toBeVisible();
  });
});

describe("comparing two analysed takes", () => {
  it("asks for both takes' feedback and shows their levels", async () => {
    installViewport(true);
    installFakeRecording();
    answers = [finished()];
    render(
      <WithRouter>
        <NavGuardProvider>
          <TalkScreen
            userId="u1"
            talk={talk}
            takes={[take("done"), { ...take("done"), id: "b" }]}
            analysis={{ used: true }}
          />
        </NavGuardProvider>
      </WithRouter>,
    );

    await click("Compare takes");
    for (const name of ["Compare Baseline", "Compare Take 2"]) {
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox", { name }));
      });
    }
    await click("Show comparison");

    expect(fetched.mock.calls.map((call) => String(call.at(0)))).toEqual([
      "/api/takes/a/analysis",
      "/api/takes/b/analysis",
    ]);
    expect(screen.getByRole("region", { name: "Levels" })).toBeVisible();
  });
});

describe("Ask the coach", () => {
  const openFeedback = async (name: RegExp) => {
    fireEvent.click(screen.getByRole("button", { name }));
    await act(() => vi.advanceTimersByTimeAsync(0));
  };

  it("sits below a finished report, and not before", async () => {
    answers = [underWay({ status: "judging" })];
    show({ status: "judging" });
    await openFeedback(/Feedback in progress/);
    expect(screen.queryByText("Ask the coach")).toBeNull();
    cleanup();

    answers = [finished()];
    show({ status: "done" });
    await openFeedback(/See feedback/);

    expect(screen.getByText("Ask the coach")).toBeTruthy();
  });
});
