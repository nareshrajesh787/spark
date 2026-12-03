import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RecentTakes } from "./RecentTakes";
import { freezeToday, recentTake } from "./testing";

const takes = [
  recentTake({ id: "b", name: "Take 2" }),
  recentTake({
    id: "a",
    talkId: "talk-2",
    talkTitle: "Wedding toast",
    createdAt: new Date(2026, 10, 27, 18).toISOString(),
    durationMs: 65_900,
  }),
];
const play = (name: RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const players = () => document.querySelectorAll("audio");

describe("RecentTakes", () => {
  beforeEach(freezeToday);
  afterEach(() => vi.useRealTimers());

  it("lists each take with its talk, date and length", () => {
    render(<RecentTakes takes={takes} />);

    const [first, second] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent("Take 2");
    expect(first).toHaveTextContent("Today");
    expect(second).toHaveTextContent("Nov 27");
    expect(second).toHaveTextContent("1:05");
    expect(screen.getByRole("link", { name: "Wedding toast" })).toHaveAttribute(
      "href",
      "/talks/talk-2",
    );
    expect(players()).toHaveLength(0);
  });

  it("plays only one take at a time, through the take's audio route", () => {
    render(<RecentTakes takes={takes} />);

    play(/play take 2 of q3 product pitch/i);
    expect(players()[0]).toHaveAttribute("src", "/api/takes/b/audio");

    play(/play baseline of wedding toast/i);
    expect(players()).toHaveLength(1);
    expect(players()[0]).toHaveAttribute("src", "/api/takes/a/audio");

    play(/close baseline of wedding toast/i);
    expect(players()).toHaveLength(0);
  });

  it("says when a recording can't be played", () => {
    render(<RecentTakes takes={takes} />);
    play(/play take 2/i);

    fireEvent.error(players()[0]!);

    expect(screen.getByRole("alert")).toHaveTextContent(/couldn’t play/i);
  });

  it("says what will appear when there are none", () => {
    render(<RecentTakes takes={[]} />);

    expect(screen.getByText(/No takes yet\. Record one/)).toBeVisible();
    expect(screen.queryByRole("list")).toBeNull();
  });
});
