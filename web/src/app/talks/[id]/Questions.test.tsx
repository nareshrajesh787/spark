import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavGuardProvider } from "@/components/shell/nav-guard";
import { installViewport } from "@/components/shell/testing";
import { installFakeRecording } from "@/recording/testing";
import { TalkScreen, type TalkSummary } from "./TalkScreen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  unstable_rethrow: () => {},
}));
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }));
vi.mock("@/takes/actions", () => ({
  saveTake: vi.fn(),
  removeTake: vi.fn(),
  discardUpload: vi.fn(),
}));
vi.mock("@/talks/actions", () => ({
  removeTalk: vi.fn(),
  saveScript: vi.fn(),
}));

const talk: TalkSummary = {
  id: "talk-1",
  title: "Q3 product pitch",
  type: "pitch",
  audience: "Leadership team",
  description: "Ask for one quarter.",
  script: "",
  goals: [],
  timeLimitMinSec: null,
  timeLimitMaxSec: 300,
  talkDate: null,
  hasQa: true,
};

const QUESTIONS = Array.from({ length: 5 }, (_, i) => ({
  question: `What about risk ${i}?`,
  why: "Money is tight.",
  difficulty: "hard" as const,
}));

const show = (
  props: Partial<Parameters<typeof TalkScreen>[0]> = {
    analysis: { used: true, questions: [] },
  },
) =>
  render(<TalkScreen userId="u1" talk={talk} takes={[]} {...props} />, {
    wrapper: NavGuardProvider,
  });

const click = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const section = () =>
  screen.queryByRole("region", { name: "Likely questions" });
const fetched = vi.fn();

beforeEach(() => {
  installFakeRecording();
  vi.stubGlobal("fetch", fetched);
  fetched.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe.each([
  ["a narrow window", false],
  ["a wide window", true],
])("likely questions on %s", (_name, desktop) => {
  beforeEach(() => void installViewport(desktop));

  it("is absent while analysis is off", () => {
    show({ analysis: undefined });

    expect(section()).toBeNull();
  });

  it("asks for questions and shows them", async () => {
    fetched.mockResolvedValue(Response.json({ questions: QUESTIONS }));
    show();
    await click("Predict questions");

    expect(fetched).toHaveBeenCalledWith("/api/talks/talk-1/questions", {
      method: "POST",
    });
    expect(screen.getByText("What about risk 4?")).toBeVisible();
    expect(screen.getAllByText("Hard")).toHaveLength(5);
    expect(screen.getByRole("button", { name: "New questions" })).toBeEnabled();
  });

  it.each([
    ["Predict questions", []],
    ["New questions", QUESTIONS],
  ])("keeps focus on “%s” while asking", async (name, questions) => {
    let answer!: (response: Response) => void;
    fetched.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    show({ analysis: { used: true, questions } });
    const asking = screen.getByRole("button", { name });
    asking.focus();
    await click(name);

    expect(asking).toHaveFocus();
    expect(asking).not.toHaveAttribute("disabled");
    expect(asking).toHaveAttribute("aria-disabled", "true");
    expect(asking).toHaveAccessibleName("Thinking…");
    await act(async () => {
      fireEvent.click(asking);
    });
    expect(fetched).toHaveBeenCalledTimes(1);

    await act(async () => answer(Response.json({ questions: QUESTIONS })));
    expect(asking).toHaveFocus();
    expect(asking).toHaveAttribute("aria-disabled", "false");
  });

  it("shows the question while practising it", async () => {
    show({ analysis: { used: true, questions: QUESTIONS } });
    await click("Practise this one: What about risk 1?");

    const prompt = screen.getByRole("group", { name: "Question to answer" });
    expect(prompt).toHaveTextContent("What about risk 1?");
    // Focus is what has it read out.
    expect(prompt).toHaveFocus();
    expect(
      screen.getByRole("button", { name: "Start recording" }),
    ).toBeVisible();
  });

  it("says what to add when there is too little to go on", () => {
    show({
      talk: { ...talk, description: "", audience: "" },
      analysis: { used: true, questions: [] },
    });

    expect(section()).toHaveTextContent(/script or outline/i);
    expect(section()).toHaveTextContent(/audience/i);
    expect(
      screen.getByRole("link", { name: "Add an audience" }),
    ).toHaveAttribute("href", "/talks/talk-1/edit#audience");
    expect(
      screen.queryByRole("button", { name: "Predict questions" }),
    ).toBeNull();
  });

  it.each([
    [429, "questions-daily-limit", /today’s 5 sets/],
    [429, "monthly-cap", /this month’s budget/],
    [401, "", /signed out/],
    [502, "", /couldn’t get questions/],
  ])("explains a %s %s", async (status, code, said) => {
    fetched.mockResolvedValue(
      Response.json({ code, retryAfter: "2027-01-01T00:00:00Z" }, { status }),
    );
    show();
    await click("Predict questions");

    expect(screen.getByRole("alert")).toHaveTextContent(said);
    expect(
      screen.getByRole("button", { name: "Predict questions" }),
    ).toBeEnabled();
  });
});

describe("practising a question beside the recorder", () => {
  beforeEach(() => void installViewport(true));
  const prompt = () =>
    screen.queryByRole("group", { name: "Question to answer" });
  const practise = () => click("Practise this one: What about risk 1?");

  it("takes focus, can be cleared, and waits while a recording is held", async () => {
    vi.useFakeTimers();
    show({ analysis: { used: true, questions: QUESTIONS } });
    await practise();
    expect(prompt()).toHaveFocus();
    // An answer isn't held to the talk's time limit.
    expect(screen.getByRole("timer")).not.toHaveTextContent("of 5:00");
    await click("Clear question");
    expect(prompt()).toBeNull();

    await click("Start recording");
    await act(() => vi.advanceTimersByTimeAsync(2000));
    await click("Practise this one: What about risk 2?");
    expect(prompt()).toBeNull();
    const why = "Save or discard your recording to practise a question.";
    const blocked = screen.getByRole("button", {
      name: "Practise this one: What about risk 2?",
    });
    expect(blocked).toHaveAccessibleDescription(why);
    // Said before the questions it holds back, not after the last.
    expect(
      screen.getByText(why).compareDocumentPosition(blocked) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    vi.useRealTimers();
  });
});
