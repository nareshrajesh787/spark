import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
