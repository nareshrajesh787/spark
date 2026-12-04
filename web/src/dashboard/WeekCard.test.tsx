import { fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freezeToday } from "./testing";
import { WeekCard } from "./WeekCard";

const take = (day: number, durationMs: number) => ({
  createdAt: new Date(2026, 11, day, 8).toISOString(),
  durationMs,
});
const stat = (name: RegExp) =>
  screen.getByText(name, { selector: "dt" }).parentElement!;

describe("WeekCard", () => {
  beforeEach(freezeToday);
  afterEach(() => vi.useRealTimers());

  it("totals the takes and minutes of the last seven days", () => {
    render(
      <WeekCard takes={[take(3, 90_000), take(3, 60_000), take(1, 90_000)]} />,
    );

    expect(stat(/^takes$/)).toHaveTextContent("3");
    expect(stat(/^minutes spoken$/)).toHaveTextContent("4");
  });

  it("says each day's figures in text beside the bars", () => {
    render(<WeekCard takes={[take(3, 90_000), take(3, 60_000)]} />);

    const days = within(
      screen.getByRole("list", { name: "Takes per day" }),
    ).getAllByRole("listitem");

    expect(days).toHaveLength(7);
    expect(days[0]).toHaveTextContent("Friday, Nov 27: no takes");
    expect(days[6]).toHaveTextContent("Thursday, Dec 3: 2 takes, 2:30 spoken");
  });

  describe("a day's tooltip", () => {
    const week = () => {
      const { container } = render(<WeekCard takes={[take(3, 90_000)]} />);
      const days = within(
        screen.getByRole("list", { name: "Takes per day" }),
      ).getAllByRole("listitem");
      /** The dates on the tooltips there are. */
      const shown = () =>
        [...container.querySelectorAll("li strong")].map(
          (name) => name.textContent,
        );
      return { first: days[0]!, last: days[6]!, shown };
    };
    const escape = () => fireEvent.keyDown(document.body, { key: "Escape" });

    it("shows for the day pointed at or focused, and only then", () => {
      const { first, last, shown } = week();
      expect(shown()).toEqual([]);

      fireEvent.pointerEnter(first);
      expect(shown()).toEqual(["Friday, Nov 27"]);
      fireEvent.pointerLeave(first);
      expect(shown()).toEqual([]);

      fireEvent.focus(last);
      expect(shown()).toEqual(["Thursday, Dec 3"]);
      fireEvent.blur(last);
      expect(shown()).toEqual([]);
    });

    it("is the only one, even with one day focused and another pointed at", () => {
      const { first, last, shown } = week();
      fireEvent.focus(last);

      fireEvent.pointerEnter(first);
      expect(shown()).toEqual(["Friday, Nov 27"]);

      fireEvent.pointerLeave(first);
      expect(shown()).toEqual(["Thursday, Dec 3"]);
    });

    it.each([
      ["pointed at", fireEvent.pointerEnter],
      ["focused", fireEvent.focus],
    ])("is dismissed by Escape while its day is %s", (_, show) => {
      const { first, last, shown } = week();
      show(first);

      escape();
      expect(shown()).toEqual([]);

      // Until another day asks for one.
      show(last);
      expect(shown()).toEqual(["Thursday, Dec 3"]);
    });
  });

  it("doesn't round a short take down to no time", () => {
    render(<WeekCard takes={[take(3, 5_000)]} />);

    expect(stat(/^take$/)).toHaveTextContent("1");
    expect(stat(/^minutes spoken$/)).toHaveTextContent("<1");
  });

  it("shows zeros and a prompt, not an empty chart, with nothing this week", () => {
    // The eighth day back: sent by the server, but outside the viewer's week.
    render(
      <WeekCard
        takes={[
          {
            createdAt: new Date(2026, 10, 26, 23).toISOString(),
            durationMs: 60_000,
          },
        ]}
      />,
    );

    expect(stat(/^takes$/)).toHaveTextContent("0");
    expect(stat(/^minutes spoken$/)).toHaveTextContent("0");
    expect(
      screen.getByText("Record a take to see your week here."),
    ).toBeVisible();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("claims no figures before the viewer's date is known", () => {
    const html = renderToStaticMarkup(<WeekCard takes={[take(3, 60_000)]} />);

    expect(html).toContain("Last 7 days");
    expect(html).not.toContain("Record a take to see");
    expect(html).not.toContain("<ol");
    expect(html).not.toMatch(/>[01]</);
  });
});
