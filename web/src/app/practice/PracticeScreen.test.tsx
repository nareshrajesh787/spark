import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavGuardProvider } from "@/components/shell/nav-guard";
import { findPrompt } from "@/practice/library";
import { pickSession } from "@/practice/pick";
import { PracticeScreen, type SessionSummary } from "./PracticeScreen";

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

const sessions: SessionSummary[] = [1, 2].map((n) => ({
  id: `s${n}`,
  promptId: "impromptu-rule",
  durationMs: 60_000,
  createdAt: `2026-12-0${n}T10:00:00.000Z`,
}));

const show = (given: SessionSummary[] = [], consented = true, drill?: string) =>
  render(
    <NavGuardProvider>
      <PracticeScreen
        userId="me"
        analysisOn={false}
        consented={consented}
        points={[]}
        records={{ sessions: [], goals: [] }}
        sessions={given}
        drill={drill}
      />
    </NavGuardProvider>,
  );

describe("PracticeScreen", () => {
  const now = new Date(2026, 11, 22, 9);
  beforeEach(() => {
    vi.useFakeTimers({ now });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("offers today's session, and another format", () => {
    show();
    const today = pickSession([], now);
    const card = screen.getByRole("region", { name: "Today’s session" });
    expect(card).toHaveTextContent(today.title);

    fireEvent.click(screen.getByRole("radio", { name: "Prepared topic" }));

    const other = pickSession([], now, "prepared");
    expect(document.body).toHaveTextContent(other.prompt);
  });

  it("opens on the drill a talk pointed to, and lets it be left", () => {
    show([], true, "drill-pace-decision");

    const card = screen.getByRole("region", { name: "From your talk" });
    expect(card).toHaveTextContent("Slow down for key points");

    fireEvent.click(screen.getByRole("radio", { name: "Prepared topic" }));
    expect(screen.queryByRole("region", { name: "From your talk" })).toBeNull();
  });

  it.each(["nope", "welcome", "impromptu-rule"])(
    "offers today's session for a link to %s, which is no drill",
    (drill) => {
      show([], true, drill);
      expect(
        screen.getByRole("region", { name: "Today’s session" }),
      ).toBeInTheDocument();
    },
  );

  it("counts down the time to prepare, then records", () => {
    show();
    const today = pickSession([], now);

    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByRole("timer")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(today.prepSec * 1000 + 500));

    expect(
      screen.getByRole("button", { name: "Start recording" }),
    ).toBeInTheDocument();
    expect(document.body).toHaveTextContent(today.goal);
    expect(
      screen.getByText(/Preparation is over/, { selector: "[aria-live]" }),
    ).toBeInTheDocument();
  });

  it("lets the preparing be cut short", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    fireEvent.click(screen.getByRole("button", { name: "Start speaking now" }));
    expect(
      screen.getByRole("button", { name: "Start recording" }),
    ).toBeInTheDocument();
  });

  it("asks for consent before a first session", () => {
    show([], false);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(
      screen.getByRole("form", { name: "Before your first recording" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
  });

  it("lists past sessions by their prompts, told apart", () => {
    show(sessions);
    const title = findPrompt("impromptu-rule")!.title;
    for (const name of [title, `${title} (2)`]) {
      expect(
        screen.getByRole("button", { name: `Delete ${name}` }),
      ).toBeInTheDocument();
    }
  });
});
