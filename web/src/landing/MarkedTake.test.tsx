import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarkedTake } from "./MarkedTake";

const show = () => render(<MarkedTake />);
const example = () => screen.getByRole("region", { name: "An example" });
const marks = () => within(example()).getAllByRole("button");
const selected = (container: HTMLElement) => ({
  note: [...container.querySelectorAll("[data-note][data-selected]")].map(
    (element) => element.getAttribute("data-note"),
  ),
  wave: new Set(
    [...container.querySelectorAll("[data-bar][data-selected]")].map((bar) =>
      bar.getAttribute("data-bar"),
    ),
  ),
});

describe("the marked-up take", () => {
  it("is labelled as an example, with the filler, the pause and the rush", () => {
    show();
    expect(marks().map((mark) => mark.textContent)).toEqual([
      "So, um,",
      "hand-built reports.",
      "That is the problem I want to fix.",
    ]);
  });

  it("describes each highlight with its note", () => {
    show();
    expect(marks()[0]).toHaveAccessibleDescription(/Open on your point/);
    expect(marks()[1]).toHaveAccessibleDescription(/Good pause/);
    expect(marks()[2]).toHaveAccessibleDescription(/Slow down/);
  });

  it("starts on the filler", () => {
    const { container } = show();
    expect(marks()[0]).toHaveAttribute("aria-pressed", "true");
    expect(selected(container)).toEqual({
      note: ["filler"],
      wave: new Set(["filler"]),
    });
  });

  it.each([
    ["click", (mark: HTMLElement) => fireEvent.click(mark)],
    ["Enter", (mark: HTMLElement) => fireEvent.keyDown(mark, { key: "Enter" })],
    ["Space", (mark: HTMLElement) => fireEvent.keyDown(mark, { key: " " })],
  ])("selects a highlight's note and waveform section by %s", (_, press) => {
    const { container } = show();
    press(marks()[1]);
    expect(marks().map((m) => m.getAttribute("aria-pressed"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    expect(selected(container)).toEqual({
      note: ["pause"],
      wave: new Set(["pause"]),
    });
  });

  it("puts every highlight in the tab order", () => {
    show();
    for (const mark of marks()) expect(mark).toHaveAttribute("tabindex", "0");
  });

  it("claims no audio", () => {
    const { container } = show();
    expect(container.querySelector("audio")).toBeNull();
    expect(example()).not.toHaveTextContent(/hear|listen|play/i);
  });
});
