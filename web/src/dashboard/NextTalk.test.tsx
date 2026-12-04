import { render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextTalk } from "./NextTalk";
import { freezeToday, talkRow } from "./testing";

const region = () => screen.getByRole("region", { name: /talk/i });
const fact = (name: string) =>
  within(region()).getByText(name).nextElementSibling?.textContent;

describe("NextTalk", () => {
  beforeEach(freezeToday);
  afterEach(() => vi.useRealTimers());

  it("shows the next talk with its countdown and facts", () => {
    render(
      <NextTalk
        talks={[
          talkRow({
            id: "abc",
            talkDate: "2026-12-12",
            lastDurationMs: 291_400,
          }),
        ]}
      />,
    );

    expect(screen.getByRole("region", { name: "Next talk" })).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Q3 product pitch" }),
    ).toBeVisible();
    expect(region()).toHaveTextContent("in 9 days");
    expect(fact("Audience")).toBe("Leadership team");
    expect(fact("Time limit")).toBe("Up to 5:00");
    expect(fact("Last take")).toBe("4:51");
    expect(screen.getByRole("link", { name: "Record a take" })).toHaveAttribute(
      "href",
      "/talks/abc",
    );
    expect(
      screen.getByRole("link", { name: "Open workspace" }),
    ).toHaveAttribute("href", "/talks/abc");
  });

  it("calls an undated talk the newest, and says what isn't set", () => {
    render(
      <NextTalk talks={[talkRow({ audience: "", timeLimitMaxSec: null })]} />,
    );

    expect(screen.getByRole("region", { name: "Newest talk" })).toBeVisible();
    expect(region()).toHaveTextContent("No date set");
    expect(fact("Audience")).toBe("Not set");
    expect(fact("Time limit")).toBe("None");
    expect(fact("Last take")).toBe("None yet");
  });

  it("picks no talk before the viewer's date is known", () => {
    const html = renderToStaticMarkup(
      <NextTalk talks={[talkRow({ talkDate: "2026-12-12" })]} />,
    );

    expect(html).toContain("Next talk");
    expect(html).not.toContain("Q3 product pitch");
    expect(html).not.toContain("in 9 days");
  });
});
