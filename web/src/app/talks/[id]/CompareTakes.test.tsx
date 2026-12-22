import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { finished, underWay } from "./analysis/testing";
import type { Entry } from "./analysis/use-analyses";
import { CompareTakes } from "./CompareTakes";

const take = (id: string, name: string, durationMs: number, day = "27") => ({
  id,
  name,
  durationMs,
  createdAt: `2026-11-${day}T12:00:00Z`,
});

const NO_LIMIT = { min: null, max: null };
const BAND = { min: 240, max: 300 };

const show = (
  lengths: [number, number] = [292_000, 271_000],
  limitSec: { min: number | null; max: number | null } = NO_LIMIT,
  silenced = false,
) => {
  const onClose = vi.fn();
  const view = render(
    <CompareTakes
      takes={[
        take("a", "Baseline", lengths[0], "24"),
        take("b", "Take 2", lengths[1]),
      ]}
      limitSec={limitSec}
      onClose={onClose}
      silenced={silenced}
    />,
  );
  return { onClose, ...view };
};

const side = (name: string) => screen.getByRole("group", { name });
const player = (name: string) =>
  screen.getByLabelText<HTMLAudioElement>(`${name} recording`);

describe("CompareTakes", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T15:00:00Z"));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("takes focus and shows each take's name, date, length and player", () => {
    show();

    expect(
      screen.getByRole("heading", { name: "Compare takes" }),
    ).toHaveFocus();
    expect(side("Baseline")).toHaveTextContent(/Nov 24.*4:52/);
    expect(side("Take 2")).toHaveTextContent(/Nov 27.*4:31/);
    expect(player("Baseline")).toHaveAttribute("src", "/api/takes/a/audio");
    expect(player("Take 2")).toHaveAttribute("src", "/api/takes/b/audio");
    expect(player("Take 2")).not.toHaveAttribute("autoplay");
  });

  it.each([
    [300_000, BAND, "within limit"],
    [300_999, BAND, "within limit"],
    [301_000, BAND, "0:01 over"],
    [372_000, BAND, "1:12 over"],
    [240_000, BAND, "within limit"],
    [239_999, BAND, "0:01 under"],
    [180_000, BAND, "1:00 under"],
    [1_000, { min: null, max: 300 }, "within limit"],
    [301_000, { min: null, max: 300 }, "0:01 over"],
    [999_000, { min: 240, max: null }, "within limit"],
    [239_000, { min: 240, max: null }, "0:01 under"],
  ])("judges %i ms against %o as %s", (durationMs, limit, verdict) => {
    show([durationMs, 270_000], limit);

    expect(side("Baseline")).toHaveTextContent(verdict);
  });

  it("does not judge a practice answer by the talk's limit", () => {
    render(
      <CompareTakes
        takes={[
          { ...take("a", "Practice answer", 40_000), practice: true },
          take("b", "Take 2", 270_000),
        ]}
        limitSec={BAND}
        onClose={() => {}}
      />,
    );

    expect(side("Practice answer")).not.toHaveTextContent(/limit| under/);
    expect(side("Take 2")).toHaveTextContent("within limit");
  });

  it("says nothing of a limit when the talk has none", () => {
    const { container } = show([292_000, 271_000], NO_LIMIT);

    expect(container).not.toHaveTextContent(/limit| over| under/i);
  });

  it.each([
    [292_000, 271_000, "Take 2 is 0:21 shorter than Baseline."],
    [271_000, 365_000, "Take 2 is 1:34 longer than Baseline."],
    // As shown: both read 4:31.
    [271_000, 271_999, "Both takes are the same length."],
    // As shown: 4:31 and 4:32.
    [271_999, 272_000, "Take 2 is 0:01 longer than Baseline."],
  ])("gives the difference between %i and %i ms", (first, second, text) => {
    show([first, second]);

    expect(screen.getByText(text)).toBeVisible();
  });

  it("pauses the other player when one starts", () => {
    const pause = vi
      .spyOn(HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => {});
    show();

    fireEvent.play(player("Take 2"));
    expect(pause.mock.contexts).toEqual([player("Baseline")]);
    pause.mockClear();
    fireEvent.play(player("Baseline"));
    expect(pause.mock.contexts).toEqual([player("Take 2")]);
  });

  it("has no players while the microphone is in use", () => {
    const { container } = show([292_000, 271_000], BAND, true);

    expect(container.querySelector("audio")).toBeNull();
    expect(screen.getByText(/playback is off while you record/i)).toBeVisible();
  });

  it("says when a recording can't be played", () => {
    show();

    fireEvent.error(player("Take 2"));

    expect(screen.getByRole("alert")).toHaveTextContent(
      /couldn’t play this recording/i,
    );
  });

  it("closes from the button and from Escape", () => {
    const { onClose } = show();

    fireEvent.click(screen.getByRole("button", { name: "Close comparison" }));
    fireEvent.keyDown(screen.getByRole("heading", { name: "Compare takes" }), {
      key: "Escape",
    });

    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

const later = () => {
  const done = finished({ takeId: "b" });
  return finished({
    takeId: "b",
    judgment: {
      ...done.judgment!,
      dimensions: done.judgment!.dimensions.map((d) => ({
        ...d,
        level:
          d.name === "Content"
            ? (4 as const)
            : d.name === "Organization"
              ? (3 as const)
              : d.level,
      })),
    },
    alignment: {
      coverage: 0.9,
      sections: [
        {
          index: 0,
          text: "Rivers matter.",
          covered: 1,
          span: { startMs: 4_000, endMs: 9_000 },
        },
        {
          index: 1,
          text: "Banks hold them.",
          covered: 0,
          span: null,
        },
        {
          index: 2,
          text: "Join us today.",
          covered: 1,
          span: { startMs: 30_000, endMs: 36_000 },
        },
      ],
    },
  });
};

/** A section's words, under its number. */
const sectionText = (li: HTMLElement) =>
  li.querySelectorAll("p")[1]!.textContent;

describe("CompareTakes with feedback", () => {
  const takes = [
    take("a", "Baseline", 60_000, "24"),
    take("b", "Take 2", 60_000),
  ] as const;
  const both = (): Record<string, Entry> => ({
    a: { data: finished() },
    b: { data: later() },
  });
  const compare = (
    entries: Record<string, Entry>,
    { silenced = false, onRefresh = vi.fn(async () => true) } = {},
  ) => {
    const ui = (quiet: boolean) => (
      <CompareTakes
        takes={[...takes]}
        limitSec={NO_LIMIT}
        onClose={() => {}}
        silenced={quiet}
        feedback={{ entries, onRefresh }}
      />
    );
    const view = render(ui(silenced));
    return { onRefresh, silence: () => view.rerender(ui(true)), ...view };
  };
  const region = (name: string) => screen.getByRole("region", { name });
  const item = (within_: string, text: string) =>
    within(region(within_)).getByText(text).closest("li")!;
  const button = (name: string | RegExp) =>
    screen.getByRole("button", { name });
  const announced = (text: string) =>
    waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(text));
  let playing: HTMLMediaElement[];
  let paused: HTMLMediaElement[];

  beforeEach(() => {
    playing = [];
    paused = [];
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      playing.push(this);
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      paused.push(this);
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows both levels of each dimension and the change in words", () => {
    compare(both());

    const content = item("Levels", "Content");
    expect(content).toHaveTextContent(/Baseline.*Level 3 of 5/);
    expect(content).toHaveTextContent(/Take 2.*Level 4 of 5/);
    expect(content).toHaveTextContent("Up one level since Baseline");
    expect(item("Levels", "Organization")).toHaveTextContent(
      "Down one level since Baseline",
    );
    expect(item("Levels", "Delivery")).toHaveTextContent("Same as Baseline");
  });

  it("lists each script section with each take's coverage", () => {
    compare(both());

    const sections = within(region("Script sections")).getAllByRole("listitem");
    expect(sections.map(sectionText)).toEqual([
      "Rivers matter.",
      "Banks hold them.",
      "Join us today.",
      "So fund the banks.",
    ]);
    const banks = within(sections[1]!);
    expect(banks.getByRole("group", { name: "Baseline" })).toHaveTextContent(
      "Partly said",
    );
    expect(banks.getByRole("group", { name: "Take 2" })).toHaveTextContent(
      "Not heard",
    );
    expect(
      within(sections[2]!).getByRole("group", { name: "Baseline" }),
    ).toHaveTextContent("Not in this take’s script");
    expect(
      within(sections[3]!).getByRole("group", { name: "Take 2" }),
    ).toHaveTextContent("Not in this take’s script");
  });

  it("plays the same section in either take, one at a time, to its end", () => {
    compare(both());
    const first = player("Baseline");
    const second = player("Take 2");

    fireEvent.click(button("Play Baseline, section 1, 0:01 to 0:02"));
    // Too short to follow alone, so it has a second either side.
    expect(first.currentTime).toBe(0);
    expect(playing).toEqual([first]);
    fireEvent.play(first);
    expect(paused).toContain(second);

    paused = [];
    fireEvent.click(button("Play Take 2, section 1, 0:04 to 0:09"));
    expect(second.currentTime).toBe(4);
    fireEvent.play(second);
    expect(paused).toContain(first);
    fireEvent.pause(first);
    expect(button("Stop Take 2, section 1, 0:04 to 0:09")).toBeVisible();
    expect(button("Play Baseline, section 1, 0:01 to 0:02")).toBeVisible();

    paused = [];
    second.currentTime = 9;
    fireEvent.timeUpdate(second);
    expect(paused).toEqual([second]);
    expect(button("Play Take 2, section 1, 0:04 to 0:09")).toBeVisible();
  });

  it("stops a section from its own button", () => {
    compare(both());

    fireEvent.click(button("Play Take 2, section 1, 0:04 to 0:09"));
    fireEvent.click(button("Stop Take 2, section 1, 0:04 to 0:09"));

    expect(paused).toEqual([player("Take 2")]);
    expect(button("Play Take 2, section 1, 0:04 to 0:09")).toBeVisible();
  });

  it("stops other audio on the page, and yields to it", () => {
    compare(both());
    const other = document.body.appendChild(document.createElement("audio"));

    fireEvent.play(player("Take 2"));
    expect(paused).toContain(other);
    paused = [];
    fireEvent.play(other);
    expect(paused).toEqual([player("Baseline"), player("Take 2")]);
    other.remove();
  });

  it("plays no section while the microphone is in use", () => {
    const { silence } = compare(both());
    fireEvent.click(button("Play Take 2, section 1, 0:04 to 0:09"));

    silence();

    const chip = button("Play Take 2, section 1, 0:04 to 0:09");
    expect(chip).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(chip);
    expect(playing).toHaveLength(1);
  });

  it.each([
    ["never analysed", { data: null }, "Take 2 hasn’t had feedback yet."],
    [
      "under way",
      { data: underWay({ takeId: "b" }) },
      "Feedback on Take 2 is still in progress.",
    ],
    [
      "failed",
      { data: underWay({ status: "failed", errorCode: "judging-failed" }) },
      "Take 2: Your feedback didn’t finish. Judging your take didn’t finish.",
    ],
    ["not fetched yet", {}, "Opening feedback on Take 2…"],
  ])("says why a take %s has nothing to compare", async (_, entry, reason) => {
    const { container } = compare({ a: { data: finished() }, b: entry });

    expect(
      screen.getByText(reason, { selector: "p:not([role])", exact: false }),
    ).toBeVisible();
    await announced(reason);
    expect(screen.queryByRole("region", { name: "Levels" })).toBeNull();
    expect(container).toHaveTextContent("Both takes are the same length.");
  });

  it("offers to check again when Spark couldn't be reached", async () => {
    const { onRefresh } = compare({
      a: { data: finished() },
      b: { problem: "unreachable" },
    });

    fireEvent.click(button("Check again"));

    await announced("We couldn’t reach Spark for Take 2’s feedback.");
    expect(onRefresh).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("says when one take had no script to compare", async () => {
    compare({
      a: { data: finished({ alignment: null }) },
      b: { data: later() },
    });

    await announced(
      "Baseline has no script coverage, so sections aren’t compared.",
    );
    expect(region("Levels")).toBeVisible();
    expect(
      screen.queryByRole("region", { name: "Script sections" }),
    ).toBeNull();
  });

  const scripted = (takeId: string, texts: string[]): Entry => ({
    data: finished({
      takeId,
      alignment: {
        coverage: 1,
        sections: texts.map((text, index) => ({
          index,
          text,
          covered: 1,
          span: {
            startMs: (index + 1) * 10_000,
            endMs: (index + 1) * 10_000 + 5_000,
          },
        })),
      },
    }),
  });
  const rows = () =>
    within(region("Script sections"))
      .getAllByRole("listitem")
      .map((li) => [
        sectionText(li),
        ...within(li)
          .getAllByRole("group")
          .map((side) =>
            side.textContent!.includes("Not in this") ? "absent" : "there",
          ),
      ]);

  it("matches sections that were reordered between takes", () => {
    compare({
      a: scripted("a", ["One.", "Two.", "Three."]),
      b: scripted("b", ["Three.", "One.", "Two."]),
    });

    expect(rows()).toEqual([
      ["Three.", "there", "there"],
      ["One.", "there", "there"],
      ["Two.", "there", "there"],
    ]);
    // The older take plays its own span for the section, wherever it sat.
    expect(
      button("Play Baseline, section 1, 0:30 to 0:35"),
    ).toBeInTheDocument();
  });

  it("lists an edited section's old and new words once each", () => {
    compare({
      a: scripted("a", ["One.", "Two.", "Three.", "Again."]),
      b: scripted("b", ["Three.", "Two, better.", "One.", "Again.", "Again."]),
    });

    expect(rows()).toEqual([
      ["Three.", "there", "there"],
      ["Two, better.", "absent", "there"],
      ["One.", "there", "there"],
      ["Two.", "there", "absent"],
      ["Again.", "there", "there"],
      ["Again.", "absent", "there"],
    ]);
  });

  it("numbers the sections where they can be seen", () => {
    compare(both());

    const sections = within(region("Script sections")).getAllByRole("listitem");
    expect(within(sections[1]!).getByText("Section 2")).toBeVisible();
  });

  const PLAY = "Play Take 2, section 1, 0:04 to 0:09";
  const STOP = "Stop Take 2, section 1, 0:04 to 0:09";

  it.each([
    ["the recording ends", (audio: HTMLAudioElement) => fireEvent.ended(audio)],
    [
      "it is moved past the section",
      (audio: HTMLAudioElement) => {
        audio.currentTime = 40;
        fireEvent.seeking(audio);
      },
    ],
    [
      "the recording fails",
      (audio: HTMLAudioElement) => fireEvent.error(audio),
    ],
  ])("is no longer playing a section when %s", (_, happen) => {
    compare(both());
    fireEvent.click(button(PLAY));
    expect(button(STOP)).toBeVisible();

    happen(player("Take 2"));

    expect(button(PLAY)).toBeVisible();
  });

  it("is not playing a section the browser refused to play", async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(
      new DOMException("NotAllowedError"),
    );
    compare(both());

    fireEvent.click(button(PLAY));

    await waitFor(() => expect(button(PLAY)).toBeVisible());
    expect(screen.queryByRole("button", { name: STOP })).toBeNull();
  });

  it("keeps focus in the comparison once checking again has worked", () => {
    const onRefresh = vi.fn(async () => true);
    const ui = (entry: Entry) => (
      <CompareTakes
        takes={[...takes]}
        limitSec={NO_LIMIT}
        onClose={() => {}}
        feedback={{ entries: { a: { data: finished() }, b: entry }, onRefresh }}
      />
    );
    const view = render(ui({ problem: "unreachable" }));
    button("Check again").focus();
    fireEvent.click(button("Check again"));
    // Still unreachable: the button stays, and focus on it.
    view.rerender(ui({ problem: "unreachable" }));
    expect(button("Check again")).toHaveFocus();

    view.rerender(ui({ data: later() }));

    expect(
      screen.getByRole("heading", { name: "Compare takes" }),
    ).toHaveFocus();
  });

  it("has its live region in place before it says anything", async () => {
    const view = compare({ a: { data: finished() }, b: {} });
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    await announced("Opening feedback on Take 2…");

    view.rerender(
      <CompareTakes
        takes={[...takes]}
        limitSec={NO_LIMIT}
        onClose={() => {}}
        feedback={{ entries: both(), onRefresh: view.onRefresh }}
      />,
    );

    await announced("Levels are ready to compare.");
    expect(screen.getByRole("status")).toBe(status);
  });

  it("says nothing of feedback when analysis is off", () => {
    const { container } = show();

    expect(container).not.toHaveTextContent(/feedback|level|section/i);
  });
});
