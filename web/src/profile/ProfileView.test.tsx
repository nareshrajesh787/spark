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
    render(<ProfileView profile={profile} />);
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
    render(<ProfileView profile={null} />);
    expect(screen.getByText(/after your first take/i)).toBeInTheDocument();
  });

  it("sums up in a card that links to the whole profile", () => {
    render(<ProfileCard profile={profile} />);
    const card = screen.getByRole("region", { name: "Speaker profile" });
    expect(card).toHaveTextContent("Filler words");
    expect(card).toHaveTextContent("Content");
    expect(
      within(card).getByRole("link", { name: "See your profile" }),
    ).toHaveAttribute("href", "/progress");
  });

  it("says so in the card when there is nothing yet", () => {
    render(<ProfileCard profile={null} />);
    expect(screen.getByText(/after your first take/i)).toBeInTheDocument();
  });
});
