import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NavGuardProvider } from "@/components/shell/nav-guard";
import { finished } from "../analysis/testing";
import { openingLines, OpeningScreen } from "./OpeningScreen";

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

const attempt = (n: number) => ({
  id: `a${n}`,
  durationMs: 28_000 + n * 1000,
  createdAt: `2026-12-0${n}T10:00:00.000Z`,
  analysis: "done" as const,
});

const show = (count: number, analysisOn = true, attemptsLeft = 6) =>
  render(
    <NavGuardProvider>
      <OpeningScreen
        userId="me"
        talk={{ id: "t1", title: "Rivers", script: "Rivers matter." }}
        analysisOn={analysisOn}
        consented
        attemptsLeft={attemptsLeft}
        attempts={Array.from({ length: count }, (_, i) => attempt(i + 1))}
      />
    </NavGuardProvider>,
  );

const side = (name: string) => screen.getByRole("group", { name });

describe("OpeningScreen", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ analysis: finished() })),
    );
  });

  it("has nothing to compare before a second attempt", () => {
    show(1);
    expect(screen.queryByRole("region", { name: "Side by side" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Play Attempt 1" }),
    ).toBeInTheDocument();
  });

  it("sets the last two side by side with what was measured", async () => {
    show(3);
    const first = side("Attempt 2");
    expect(side("Attempt 3")).toBeInTheDocument();
    expect(
      await within(first).findByText("192 words a minute"),
    ).toBeInTheDocument();
    expect(first).toHaveTextContent(/Pace.*192 words a minute/);
    expect(first).toHaveTextContent(/Fillers.*1/);
    expect(first).toHaveTextContent(/First word after.*1\.0 s/);
  });

  it("lets another attempt be picked for either side", () => {
    show(3);
    fireEvent.change(screen.getByRole("combobox", { name: "Compare" }), {
      target: { value: "a1" },
    });
    expect(side("Attempt 1")).toBeInTheDocument();
    expect(side("Attempt 3")).toBeInTheDocument();
  });

  it("stops offering a recording once the day’s attempts are used", () => {
    show(2, true, 0);
    expect(screen.queryByRole("button", { name: "Go again" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Start recording" }),
    ).toBeNull();
    expect(
      screen.getByText(/That’s today’s opening attempts/),
    ).toBeInTheDocument();
  });

  it("says where the measures come from while feedback is off", () => {
    show(2, false);
    expect(
      screen.getByRole("region", { name: "Side by side" }),
    ).not.toHaveTextContent("words a minute");
  });
});

describe("openingLines", () => {
  it("is about the first 30 seconds of the script, ending on a sentence", () => {
    const sentence = "One two three four five six seven eight nine ten. ";
    expect(openingLines(sentence.repeat(20))).toBe(
      `${sentence.repeat(7).trim()} …`,
    );
    expect(openingLines("Short.")).toBe("Short.");
    expect(openingLines("  ")).toBe("");
    expect(openingLines("word ".repeat(200))).toBe(`${"word ".repeat(70)}…`);
  });
});
