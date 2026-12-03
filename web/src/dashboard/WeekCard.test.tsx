import { render, screen, within } from "@testing-library/react";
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
