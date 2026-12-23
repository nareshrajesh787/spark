import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { finished } from "./analysis/testing";
import type { AnalysisData } from "./analysis/types";
import { ProgressReel } from "./ProgressReel";

const take = (id: string, extra = {}) => ({
  id,
  durationMs: 60_000,
  createdAt: "2026-12-01T12:00:00Z",
  analysis: "done" as const,
  ...extra,
});
const takes = [
  take("a"),
  take("p", { practice: true }),
  take("b"),
  take("c", { analysis: null }),
];

let given: Record<string, AnalysisData>;

const show = (list = takes, silenced = false) => {
  const view = (quiet: boolean) => (
    <ProgressReel
      takes={list}
      statusOf={(one) => one.analysis ?? null}
      silenced={quiet}
    />
  );
  const result = render(view(silenced));
  return { silence: () => result.rerender(view(true)), ...result };
};
const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const player = () => document.querySelector("audio")!;
const reach = (seconds: number) =>
  act(async () => {
    player().currentTime = seconds;
    fireEvent.timeUpdate(player());
  });
const PLAY = "Play first, then latest";

describe("ProgressReel", () => {
  let play: ReturnType<typeof vi.spyOn>;
  let pause: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    given = { a: finished(), b: finished() };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json({ analysis: given[url.split("/")[3]!] }),
      ),
    );
    play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue(undefined);
    pause = vi
      .spyOn(HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("needs two analysed full takes", () => {
    const { container } = show([
      take("a"),
      take("p", { practice: true }),
      take("c", { analysis: null }),
    ]);
    expect(container).toBeEmptyDOMElement();
  });

  it("asks for nothing until it is opened", async () => {
    show();
    expect(fetch).not.toHaveBeenCalled();
    await click("Hear your progress");
    expect(
      screen.getByRole("heading", { name: "Hear your progress" }),
    ).toHaveFocus();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("shows both takes' levels, with nothing to share or download", async () => {
    given.b = finished({
      judgment: {
        rubricVersion: "test",
        dimensions: [
          { name: "Delivery", level: 4, evidence: "x", moments: [] },
        ],
      },
    });
    show();
    await click("Hear your progress");

    expect(
      screen.getByRole("group", { name: "First: Baseline" }),
    ).toHaveTextContent("Delivery: Developing");
    expect(
      screen.getByRole("group", { name: "Latest: Take 2" }),
    ).toHaveTextContent("Delivery: Strong");
    expect(player()).not.toHaveAttribute("controls");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("plays a section from the first take, then from the latest", async () => {
    show();
    await click("Hear your progress");
    await click(PLAY);

    expect(player()).toHaveAttribute("src", "/api/takes/a/audio");
    // A short section is played with what surrounds it.
    expect(player().currentTime).toBe(0);
    expect(play).toHaveBeenCalledTimes(1);

    await reach(3.2);
    expect(player()).toHaveAttribute("src", "/api/takes/b/audio");
    expect(play).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent("Take 2");

    await reach(3.2);
    expect(play).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: PLAY })).toBeVisible();
  });

  it("ignores what the first take still reports once the latest has begun", async () => {
    // The latest take says the section after the first take has finished it.
    const later = finished();
    later.alignment!.sections[0]!.span = { startMs: 40_000, endMs: 44_000 };
    given.b = later;
    show();
    await click("Hear your progress");
    await click(PLAY);

    // Both arrive before the page has drawn the switch.
    await act(async () => {
      player().currentTime = 3.2;
      fireEvent.timeUpdate(player());
      fireEvent.timeUpdate(player());
    });

    expect(play).toHaveBeenCalledTimes(2);
    expect(player()).toHaveAttribute("src", "/api/takes/b/audio");
    expect(screen.getByRole("status")).toHaveTextContent("Take 2");
  });

  it("plays the section picked, and stops when asked", async () => {
    show();
    await click("Hear your progress");
    // The third was not said, so it can't be picked.
    expect(screen.getAllByRole("option")).toHaveLength(2);
    fireEvent.change(screen.getByRole("combobox", { name: "Section" }), {
      target: { value: "1" },
    });
    await click(PLAY);
    expect(player().currentTime).toBe(19);

    pause.mockClear();
    await click("Stop");
    expect(pause).toHaveBeenCalled();
    await reach(60);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("gives way when something else starts playing", async () => {
    show();
    await click("Hear your progress");
    await click(PLAY);
    const other = document.body.appendChild(document.createElement("audio"));
    await act(async () => {
      fireEvent.play(other);
    });
    expect(screen.getByRole("button", { name: PLAY })).toBeVisible();
    other.remove();
  });

  it("plays the first 30 seconds of each without a script", async () => {
    given = {
      a: finished({ alignment: null }),
      b: finished({ alignment: null }),
    };
    show();
    await click("Hear your progress");
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText(/first 30 seconds of each/)).toBeVisible();
    await click(PLAY);
    await reach(29);
    expect(player()).toHaveAttribute("src", "/api/takes/a/audio");
    await reach(30);
    expect(player()).toHaveAttribute("src", "/api/takes/b/audio");
  });

  it("has no player while nothing may play", async () => {
    const { silence } = show();
    await click("Hear your progress");
    await click(PLAY);
    silence();

    expect(player()).toBeNull();
    expect(screen.getByText("Playback is off while you record.")).toBeVisible();
  });

  it("says when the feedback can't be fetched", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("offline"));
    show();
    await click("Hear your progress");
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  it("closes, giving focus back", async () => {
    show();
    await click("Hear your progress");
    await click("Close");
    expect(
      screen.getByRole("button", { name: "Hear your progress" }),
    ).toHaveFocus();
  });
});
