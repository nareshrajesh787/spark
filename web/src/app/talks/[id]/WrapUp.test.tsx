import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackGuardProvider } from "@/components/shell/back-guard";
import { NavGuardProvider } from "@/components/shell/nav-guard";
import { saveWrapUp } from "@/talks/actions";
import { WrapUp } from "./WrapUp";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/talks/actions", () => ({ saveWrapUp: vi.fn() }));

const take = (id: string, durationMs: number, practice?: true) => ({
  id,
  durationMs,
  createdAt: "2026-12-01T12:00:00Z",
  ...(practice && { practice }),
});

const PROPS: Parameters<typeof WrapUp>[0] = {
  talk: {
    id: "talk-1",
    talkDate: "2026-12-11",
    timeLimitMinSec: null,
    timeLimitMaxSec: 300,
  },
  takes: [take("a", 330_000), take("b", 272_000), take("c", 9_000, true)],
  rating: null,
  note: "",
  progression: {
    first: { Content: 2, Organization: 3, Delivery: 2 },
    latest: { Content: 3, Organization: 3, Delivery: 4 },
    fixTitles: ["Slow down", "End strongly"],
  },
};

const show = (props: Partial<typeof PROPS> = {}) =>
  render(
    <NavGuardProvider>
      <BackGuardProvider>
        <WrapUp {...PROPS} {...props} />
      </BackGuardProvider>
    </NavGuardProvider>,
  );
const section = () => screen.queryByRole("region", { name: "How did it go?" });
const radio = (name: string) => screen.getByRole("radio", { name });
const note = () => screen.getByRole("textbox", { name: /note/i });
const save = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
  });
const guarded = () =>
  !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

describe("WrapUp", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 12, 9));
    window.history.replaceState(null, "");
    vi.spyOn(window.history, "back").mockImplementation(() => {
      window.history.replaceState(null, "");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    router.refresh.mockReset();
    vi.mocked(saveWrapUp).mockReset().mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("links to practice for what the talk showed", () => {
    show({
      progression: {
        ...PROPS.progression!,
        practise: { drillId: "drill-pace-decision", line: "you rush openings" },
      },
    });
    expect(
      screen.getByRole("link", {
        name: "Your talk showed you rush openings: practise that",
      }),
    ).toHaveAttribute("href", "/practice?drill=drill-pace-decision");
  });

  it.each(["2026-12-12", "2026-12-13"])(
    "waits until the talk date, %s, has passed",
    (talkDate) => {
      show({ talk: { ...PROPS.talk, talkDate } });

      expect(section()).toBeNull();
    },
  );

  it("shows how far the full takes came, with no overall score", () => {
    show();

    expect(section()).toHaveTextContent("Content: Developing → to Solid");
    expect(section()).toHaveTextContent("Delivery: Developing → to Strong");
    expect(section()).toHaveTextContent("2 full takes");
    expect(section()).toHaveTextContent(
      "Latest take: 4:32, 0:28 under your 5:00 limit",
    );
    expect(section()).toHaveTextContent(
      "What to practise next: Slow down; End strongly",
    );
    expect(section()).not.toHaveTextContent(/score|overall/i);
  });

  it("shows one level for a single analysed take", () => {
    show({ progression: { ...PROPS.progression!, latest: null } });

    expect(section()).toHaveTextContent("Content: Developing");
    expect(section()).not.toHaveTextContent("→");
  });

  it("leaves out what needs analyses or takes", () => {
    show({ progression: null, takes: [] });

    expect(section()).not.toHaveTextContent(/content|practise|take/i);
    expect(radio("About the same")).toBeInTheDocument();
  });

  it("saves the choice and note", async () => {
    show();
    fireEvent.click(radio("Better than rehearsal"));
    fireEvent.change(note(), { target: { value: "Nervous at first." } });
    expect(guarded()).toBe(true);
    await save();

    expect(saveWrapUp).toHaveBeenCalledWith("talk-1", {
      rating: "better",
      note: "Nervous at first.",
    });
    expect(screen.getByText("Saved.")).toBeInTheDocument();
    expect(router.refresh).toHaveBeenCalled();
    expect(guarded()).toBe(false);
  });

  it("is filled in with what was saved, and can be changed", async () => {
    show({ rating: "same", note: "Fine." });
    expect(radio("About the same")).toBeChecked();
    expect(note()).toHaveValue("Fine.");
    expect(note()).toHaveAttribute("maxlength", "500");
    expect(guarded()).toBe(false);

    fireEvent.click(radio("Rougher than rehearsal"));
    await save();

    expect(saveWrapUp).toHaveBeenCalledWith("talk-1", {
      rating: "rougher",
      note: "Fine.",
    });
  });

  it("asks for a choice before saving", async () => {
    show();
    await save();

    expect(saveWrapUp).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Choose how it went.");
    const first = radio("Better than rehearsal");
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute("aria-invalid", "true");
    expect(first).toHaveAccessibleDescription("Choose how it went.");

    fireEvent.click(first);
    expect(first).not.toHaveAttribute("aria-invalid");
  });

  it("keeps what was typed when saving fails", async () => {
    vi.mocked(saveWrapUp).mockRejectedValue(new Error("offline"));
    show({ rating: "same" });
    fireEvent.change(note(), { target: { value: "Keep me" } });
    await save();

    expect(screen.getByRole("alert")).toHaveTextContent(/try again/i);
    expect(note()).toHaveValue("Keep me");
    expect(guarded()).toBe(true);
  });

  it("asks before browser Back drops a changed note", async () => {
    show();
    fireEvent.change(note(), { target: { value: "Unsaved" } });
    await act(async () => {
      window.history.back();
    });

    expect(
      screen.getByRole("button", { name: "Leave and discard" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
    expect(note()).toHaveValue("Unsaved");
  });
});
