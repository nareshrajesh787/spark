import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TalksTable } from "./TalksTable";
import { freezeToday, talkRow } from "./testing";

const cells = (title: string) =>
  within(screen.getByRole("row", { name: new RegExp(title) }))
    .getAllByRole("cell")
    .map((cell) => cell.textContent);

describe("TalksTable", () => {
  beforeEach(freezeToday);
  afterEach(() => vi.useRealTimers());

  it("lists each talk with its countdown, takes and last length", () => {
    render(
      <TalksTable
        talks={[
          talkRow({
            id: "abc",
            talkDate: "2026-12-12",
            takeCount: 4,
            lastDurationMs: 291_000,
          }),
        ]}
      />,
    );

    expect(screen.getByRole("table", { name: "Your talks" })).toBeVisible();
    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent),
    ).toEqual(["Talk", "When", "Takes", "Last length / limit"]);
    expect(
      screen.getByRole("link", { name: "Q3 product pitch" }),
    ).toHaveAttribute("href", "/talks/abc");
    expect(cells("Q3 product pitch").slice(1)).toEqual([
      "in 9 days",
      "4",
      "4:51 / 5:00",
    ]);
  });

  it("says in words how far over the limit the last take ran", () => {
    render(
      <TalksTable
        talks={[talkRow({ takeCount: 1, lastDurationMs: 310_500 })]}
      />,
    );

    expect(cells("Q3 product pitch")[3]).toBe("5:10 / 5:000:10 over");
  });

  it("handles a talk with no date, limit or takes", () => {
    render(
      <TalksTable
        talks={[
          talkRow({ title: "Bare", timeLimitMaxSec: null }),
          talkRow({
            id: "talk-2",
            title: "Unlimited",
            timeLimitMaxSec: null,
            takeCount: 1,
            lastDurationMs: 65_000,
          }),
        ]}
      />,
    );

    expect(cells("Bare").slice(1)).toEqual(["No date", "0", "No takes yet"]);
    expect(cells("Unlimited")[3]).toBe("1:05");
  });

  it("invites a first talk instead of showing an empty table", () => {
    render(<TalksTable talks={[]} />);

    expect(screen.queryByRole("table")).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Add your first talk" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Add a talk" })).toHaveAttribute(
      "href",
      "/talks/new",
    );
  });
});
