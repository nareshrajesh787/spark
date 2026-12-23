import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WelcomeScreen } from "./WelcomeScreen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  unstable_rethrow: () => {},
}));
vi.mock("@/takes/actions", () => ({
  removeTake: vi.fn(),
  saveTake: vi.fn(),
  uploadAllowance: vi.fn(),
  discardUpload: vi.fn(),
}));
vi.mock("@/analysis/actions", () => ({ requestAnalysis: vi.fn() }));
vi.mock("@/consent/actions", () => ({ giveConsent: vi.fn() }));

const props = {
  userId: "me",
  analysisOn: false,
  consented: false,
  points: [],
  take: null,
};

describe("WelcomeScreen", () => {
  it("asks for one easy take, after consent, and can be skipped", () => {
    render(<WelcomeScreen {...props} />);
    expect(
      screen.getByText("Tell me about something you care about."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "Before your first recording" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Skip for now" }),
    ).toBeInTheDocument();
  });

  it("offers both doors once there is a take", () => {
    render(
      <WelcomeScreen
        {...props}
        take={{
          id: "t",
          durationMs: 60_000,
          createdAt: "2026-12-22T10:00:00Z",
        }}
      />,
    );
    expect(
      screen.getByRole("link", { name: "Today’s practice" }),
    ).toHaveAttribute("href", "/practice");
    expect(
      screen.getByRole("link", { name: "I have a talk coming up" }),
    ).toHaveAttribute("href", "/talks/new");
  });
});
