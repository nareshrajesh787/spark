import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dashboard } from "./Dashboard";
import { freezeToday, recentTake, talkRow } from "./testing";

const headings = () =>
  screen.getAllByRole("heading").map((heading) => heading.textContent);

describe("Dashboard", () => {
  beforeEach(freezeToday);
  afterEach(() => vi.useRealTimers());

  it("greets the viewer by their own clock", () => {
    render(<Dashboard talks={[]} recent={[]} week={[]} />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Good morning" }),
    ).toBeVisible();
    expect(screen.getByText("Thursday, December 3")).toBeVisible();
  });

  it("assumes no time of day on the server", () => {
    const html = renderToStaticMarkup(
      <Dashboard talks={[]} recent={[]} week={[]} />,
    );

    expect(html).toContain("Welcome back");
    expect(html).not.toContain("December");
  });

  it("shows one invitation and nothing else with no talks", () => {
    render(<Dashboard talks={[]} recent={[]} week={[]} />);

    expect(headings()).toEqual(["Good morning", "Add your first talk"]);
  });

  it("shows the next talk, the week, the talks and the recent takes", () => {
    render(
      <Dashboard
        talks={[talkRow()]}
        recent={[recentTake()]}
        week={[recentTake()]}
      />,
    );

    expect(headings()).toEqual([
      "Good morning",
      "Q3 product pitch",
      "Last 7 days",
      "Your talks",
      "Recent takes",
    ]);
  });
});
