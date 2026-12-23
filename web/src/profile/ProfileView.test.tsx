import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProfileCard, ProfileView } from "./ProfileView";
import { computeProfile } from "./profile";

const profile = computeProfile([
  { at: "2026-12-01T00:00:00Z", scores: { content: 2, fillers: 2, pace: 5 } },
  { at: "2026-12-02T00:00:00Z", scores: { content: 4, fillers: 2, pace: 5 } },
])!;

describe("ProfileView", () => {
  it("shows a level for each area, its trend and the focus, with no total", () => {
    render(<ProfileView analysisEnabled profile={profile} />);
    const focus = screen.getByRole("region", { name: "Work on next" });
    expect(focus).toHaveTextContent("Filler words");
    const content = screen.getByRole("listitem", { name: "Content" });
    expect(content).toHaveTextContent("Level 3 of 5");
    expect(content).toHaveTextContent("Up lately");
    const delivery = screen.getByRole("region", { name: "Delivery skills" });
    expect(
      within(delivery).getByRole("listitem", { name: "Pace" }),
    ).toHaveTextContent("Level 5 of 5");
    expect(screen.queryByText(/overall|total|score/i)).toBeNull();
  });

  it("invites a first take when there is nothing to show", () => {
    render(<ProfileView analysisEnabled profile={null} />);
    expect(screen.getByText(/after your first take/i)).toBeInTheDocument();
  });

  it("sums up in a card that links to the whole profile", () => {
    render(<ProfileCard analysisEnabled profile={profile} />);
    const card = screen.getByRole("region", { name: "Speaker profile" });
    expect(card).toHaveTextContent("Filler words");
    expect(card).toHaveTextContent("Content");
    expect(
      within(card).getByRole("link", { name: "See your profile" }),
    ).toHaveAttribute("href", "/progress");
  });

  it("says so in the card when there is nothing yet", () => {
    render(<ProfileCard analysisEnabled profile={null} />);
    expect(screen.getByText(/after your first take/i)).toBeInTheDocument();
  });

  it("promises nothing when feedback is off", () => {
    render(<ProfileView analysisEnabled={false} profile={null} />);
    expect(screen.getByText(/turned off/i)).toBeInTheDocument();
    expect(screen.queryByText(/after your first take/i)).toBeNull();
  });

  it("offers a new talk from the empty page", () => {
    render(<ProfileView analysisEnabled profile={null} />);
    expect(screen.getByRole("link", { name: "New talk" })).toHaveAttribute(
      "href",
      "/talks/new",
    );
  });

  it("names the card without an id, as it is shown in both layouts", () => {
    render(<ProfileCard analysisEnabled profile={profile} />);
    const card = screen.getByRole("region", { name: "Speaker profile" });
    expect(card.querySelector("[id]")).toBeNull();
    expect(card).not.toHaveAttribute("aria-labelledby");
  });

  it("sets the levels beside the focus on a wide screen", () => {
    render(<ProfileCard analysisEnabled profile={profile} />);
    const card = screen.getByRole("region", { name: "Speaker profile" });
    expect(card.className).toMatch(/\blg:grid-cols-/);
    expect(card.querySelector("dl")!.className).toContain("lg:col-start-2");
  });

  it("says a drop without sizing it", () => {
    const falling = computeProfile([
      { at: "2026-12-01T00:00:00Z", scores: { content: 5 } },
      { at: "2026-12-02T00:00:00Z", scores: { content: 1 } },
    ]);
    render(<ProfileView analysisEnabled profile={falling} />);
    expect(screen.getByText("Down lately")).toBeInTheDocument();
  });
});
