import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CountdownPlan } from "./CountdownPlan";

const show = (talkDate: string | null, takenAt?: string) =>
  render(
    <CountdownPlan
      talkDate={talkDate}
      hasQa={false}
      fixTitles={["End on the ask"]}
      takes={[
        { id: "a", durationMs: 1000, createdAt: "2026-11-20T12:00:00Z" },
        ...(takenAt ? [{ id: "b", durationMs: 1000, createdAt: takenAt }] : []),
      ]}
    />,
  );
const plan = () => screen.queryByRole("region", { name: "Your plan" });

describe("CountdownPlan", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T15:00:00Z"));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it.each([[null], ["2026-12-01"]])(
    "is absent for a talk date of %s",
    (date) => {
      show(date);
      expect(plan()).toBeNull();
    },
  );

  it("puts today's task first and folds the rest away", () => {
    show("2026-12-07");

    expect(
      within(plan()!).getByRole("heading", { name: "Work on: End on the ask" }),
    ).toBeVisible();
    expect(screen.queryByText("Done")).toBeNull();
    expect(screen.getByText("The days ahead")).toBeVisible();
    expect(screen.getByText("Talk day")).toBeInTheDocument();
  });

  it("marks today done once a full take is recorded", () => {
    show("2026-12-07", "2026-12-02T14:00:00Z");
    expect(screen.getByText("Done")).toBeVisible();
  });

  it("warms up on talk day, with nothing ahead", () => {
    show("2026-12-02");
    expect(screen.getByRole("heading", { name: "Warm up" })).toBeVisible();
    expect(screen.queryByText("The days ahead")).toBeNull();
  });
});
