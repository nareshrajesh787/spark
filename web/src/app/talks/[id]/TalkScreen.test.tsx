import { upload } from "@vercel/blob/client";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavGuardProvider } from "@/components/shell/nav-guard";
import { installFakeRecording } from "@/recording/testing";
import { giveConsent } from "@/consent/actions";
import { discardUpload, saveTake } from "@/takes/actions";
import { TalkScreen, type TalkSummary } from "./TalkScreen";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  unstable_rethrow: () => {},
}));
vi.mock("@vercel/blob/client", () => ({ upload: vi.fn() }));
vi.mock("@/takes/actions", () => ({
  saveTake: vi.fn(),
  removeTake: vi.fn(),
  discardUpload: vi.fn(),
}));
vi.mock("@/talks/actions", () => ({ removeTalk: vi.fn() }));
vi.mock("@/consent/actions", () => ({ giveConsent: vi.fn(async () => ({})) }));

const PRIVACY =
  "Your recordings are private to you and never used to train AI. You can delete them anytime.";

const talk: TalkSummary = {
  id: "talk-1",
  title: "Q3 product pitch",
  type: "pitch",
  audience: "Leadership team",
  description: "",
  script: "",
  goals: [],
  timeLimitMinSec: null,
  timeLimitMaxSec: 300,
  talkDate: "2026-12-11",
  hasQa: true,
};
const oneTake = [
  { id: "a", durationMs: 1000, createdAt: "2026-12-01T12:00:00Z" },
];

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const queryButton = (name: string | RegExp) =>
  screen.queryByRole("button", { name });
const click = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(button(name));
  });
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Whether leaving the page would be questioned. */
const guarded = () =>
  !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

/** What the browser does on Back: leaves the entry, then says so. */
const popEntry = () => {
  window.history.replaceState(null, "");
  window.dispatchEvent(new PopStateEvent("popstate"));
};
const pressBack = () => act(async () => popEntry());

const show = (takes = oneTake.slice(0, 0)) =>
  render(<TalkScreen userId="u1" talk={talk} takes={takes} />, {
    wrapper: NavGuardProvider,
  });

const record = async () => {
  await click("Record a take");
  await click("Start recording");
  await advance(2000);
  await click("Stop recording");
};

describe("TalkScreen", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T15:00:00Z"));
    installFakeRecording();
    router.refresh.mockReset();
    window.history.replaceState(null, "");
    vi.spyOn(window.history, "back").mockImplementation(popEntry);
    vi.spyOn(window.history, "pushState");
    vi.mocked(discardUpload).mockReset().mockResolvedValue();
    vi.mocked(upload)
      .mockReset()
      .mockResolvedValue({} as never);
    vi.mocked(saveTake)
      .mockReset()
      .mockResolvedValue({ ok: true, takeId: "x" });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("links to editing the talk’s details", () => {
    show();

    expect(screen.getByRole("link", { name: "Edit details" })).toHaveAttribute(
      "href",
      "/talks/talk-1/edit",
    );
  });

  it("shows the talk with its countdown and a way to delete it", () => {
    show(oneTake);

    expect(
      screen.getByRole("heading", { level: 1, name: "Q3 product pitch" }),
    ).toBeVisible();
    expect(screen.getByText("in 9 days")).toBeVisible();
    expect(
      within(screen.getByRole("list", { name: "About this talk" })).getByText(
        "Leadership team",
      ),
    ).toBeVisible();
    expect(screen.getByText("Up to 5:00")).toBeVisible();
    expect(button("Delete talk")).toBeVisible();
    expect(screen.getByRole("link", { name: "Talks" })).toHaveAttribute(
      "href",
      "/talks",
    );
  });

  it("explains privacy above the first recording", async () => {
    show();
    const before = (element: HTMLElement) =>
      screen.getByText(PRIVACY).compareDocumentPosition(element) &
      Node.DOCUMENT_POSITION_FOLLOWING;

    expect(before(button("Record a take"))).toBeTruthy();
    await click("Record a take");
    expect(before(button("Start recording"))).toBeTruthy();
    expect(screen.getByText("Baseline")).toBeVisible();
  });

  it("suggests a short first take, on the first take only", async () => {
    show();
    await click("Record a take");
    expect(screen.getByText(/30 to 60 seconds/)).toBeVisible();

    cleanup();
    window.history.replaceState(null, "");
    show(oneTake);
    await click("Record a take");
    expect(screen.queryByText(/30 to 60 seconds/)).toBeNull();
  });

  it("opens the recording screen on the talk's title and leaves it again", async () => {
    show(oneTake);
    await click("Record a take");

    expect(
      screen.getByRole("heading", { level: 1, name: "Q3 product pitch" }),
    ).toHaveFocus();
    expect(screen.getByText("Take 2")).toBeVisible();
    expect(screen.getByText(/wrap up by 5:00/i)).toBeVisible();
    expect(screen.getByRole("timer")).toHaveTextContent("0:00 of 5:00");

    await click("Leave");
    expect(button("Record a take")).toHaveFocus();
  });

  it("warns before the page is left while recording or unsaved", async () => {
    show();
    await click("Record a take");
    expect(guarded()).toBe(false);
    await click("Start recording");
    expect(guarded()).toBe(true);
    await advance(2000);
    await click("Stop recording");
    expect(guarded()).toBe(true);
    await click("Save take");
    expect(guarded()).toBe(false);
  });

  it("saves an answer to a question as a practice take", async () => {
    render(
      <TalkScreen
        userId="u1"
        talk={talk}
        takes={oneTake}
        analysis={{
          used: true,
          questions: [
            { question: "Why now?", why: "Timing.", difficulty: "pointed" },
          ],
        }}
      />,
      { wrapper: NavGuardProvider },
    );
    await click("Practise this one: Why now?");

    expect(screen.getByText("Practice answer")).toBeVisible();
    // Held to the practice limit, or saving it would be refused.
    expect(screen.getByRole("timer")).toHaveTextContent("0:00 of 3:00");
    await click("Start recording");
    await advance(2000);
    await click("Stop recording");
    await click("Save take");

    expect(saveTake).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "practice", talkId: "talk-1" }),
    );
  });

  it("saves the take, then shows the takes again", async () => {
    show();
    await record();
    await click("Save take");

    expect(upload).toHaveBeenCalledOnce();
    expect(saveTake).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "talk",
        talkId: "talk-1",
        durationMs: 2000,
      }),
    );
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Take saved.");
    expect(screen.getByRole("heading", { name: "Takes" })).toHaveFocus();
  });

  it("keeps the recording after a failed save and retries only the save", async () => {
    vi.mocked(saveTake).mockRejectedValueOnce(new Error("down"));
    show();
    await record();
    await click("Save take");

    expect(screen.getByRole("alert")).toHaveTextContent(/uploaded/i);
    expect(guarded()).toBe(true);
    await click("Try saving again");
    expect(upload).toHaveBeenCalledOnce();
    expect(saveTake).toHaveBeenCalledTimes(2);
    expect(router.refresh).toHaveBeenCalled();
  });

  it("can't start over while a take is being saved", async () => {
    vi.mocked(upload).mockReturnValue(new Promise(() => {}));
    show();
    await record();
    await click("Save take");

    expect(button("Record again")).toHaveAttribute("aria-disabled", "true");
    await click("Record again");
    expect(queryButton("Stop recording")).toBeNull();
    expect(queryButton("Discard and record")).toBeNull();
  });

  it("asks before replacing an unsaved take, and drops it on yes", async () => {
    show();
    await record();
    await advance(1000);
    await click("Record again");

    expect(button("Keep it")).toHaveFocus();
    await click("Keep it");
    expect(button("Save take")).toBeVisible();

    await click("Record again");
    await click("Discard and record");
    expect(button("Stop recording")).toHaveFocus();
    expect(queryButton("Save take")).toBeNull();
  });

  it("asks before leaving an unsaved take", async () => {
    show();
    await record();
    await click("Leave");

    expect(button("Stay here")).toHaveFocus();
    await click("Stay here");
    expect(button("Save take")).toBeVisible();

    await click("Leave");
    await click("Leave and discard");
    expect(button("Record a take")).toBeVisible();
    expect(guarded()).toBe(false);
    expect(upload).not.toHaveBeenCalled();
  });

  it("can't be left while a take is being saved", async () => {
    vi.mocked(upload).mockReturnValue(new Promise(() => {}));
    show();
    await record();
    await click("Save take");

    expect(button("Leave")).toBeDisabled();
    await pressBack();
    expect(screen.getByRole("timer")).toBeVisible();
    expect(screen.getByText(/still saving/i)).toBeVisible();
    expect(queryButton("Leave and discard")).toBeNull();
    expect(window.history.pushState).toHaveBeenCalledTimes(2);
  });

  describe("browser Back", () => {
    it("keeps asking if the recording finishes meanwhile", async () => {
      show();
      await click("Record a take");
      await click("Start recording");
      await advance(2000);
      await pressBack();

      await click("Stop recording");

      expect(button("Leave and discard")).toBeVisible();
      expect(button("Save take")).toBeVisible();
    });

    it("closes an untouched recording screen", async () => {
      show();
      await click("Record a take");
      expect(window.history.pushState).toHaveBeenCalledOnce();

      await pressBack();

      expect(button("Record a take")).toHaveFocus();
      expect(window.history.back).not.toHaveBeenCalled();
    });

    it.each([
      [
        "while recording",
        async () => {
          await click("Record a take");
          await click("Start recording");
        },
      ],
      ["with an unsaved take", record],
    ])("asks first %s", async (_, arrange) => {
      show();
      await arrange();

      await pressBack();

      expect(button("Stay here")).toHaveFocus();
      expect(window.history.pushState).toHaveBeenCalledTimes(2);
      await click("Stay here");
      // And again, as often as it is pressed.
      await pressBack();
      await click("Leave and discard");
      expect(button("Record a take")).toBeVisible();
      expect(window.history.back).toHaveBeenCalledOnce();
    });

    it.each([
      ["Leave", () => click("Leave")],
      [
        "saving",
        async () => {
          await record();
          await click("Save take");
        },
      ],
    ])("has nothing left over after %s", async (name, leave) => {
      show();
      if (name === "Leave") await click("Record a take");
      await leave();

      expect(button("Record a take")).toBeVisible();
      expect(window.history.pushState).toHaveBeenCalledOnce();
      expect(window.history.back).toHaveBeenCalledOnce();
    });
  });

  describe("discarding a take that may have reached the store", () => {
    const strand = async () => {
      vi.mocked(saveTake).mockRejectedValue(new Error("down"));
      show();
      await record();
      await click("Save take");
      return vi.mocked(saveTake).mock.calls[0]![0].takeId;
    };

    it.each([
      [
        "leaving",
        async () => {
          await click("Leave");
          await click("Leave and discard");
        },
      ],
      [
        "recording again",
        async () => {
          await advance(1000);
          await click("Record again");
          await click("Discard and record");
        },
      ],
    ])("deletes its upload on %s", async (_, discard) => {
      const takeId = await strand();
      expect(discardUpload).not.toHaveBeenCalled();

      await discard();

      expect(discardUpload).toHaveBeenCalledExactlyOnceWith(
        takeId,
        "audio/webm",
      );
    });

    it("asks nothing of the store for a take never uploaded", async () => {
      show();
      await record();
      await click("Leave");
      await click("Leave and discard");

      expect(discardUpload).not.toHaveBeenCalled();
    });
  });

  it("keeps the take when signed out, with a way to sign in", async () => {
    vi.mocked(saveTake).mockResolvedValue({
      ok: false,
      signedOut: true,
      error: "You’ve been signed out. Sign in in another tab, then try again.",
    });
    show();
    await record();
    await click("Save take");

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Sign in in another tab, then try again.",
    );
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute(
      "target",
      "_blank",
    );
    expect(guarded()).toBe(true);
    expect(button("Try saving again")).toBeEnabled();
  });

  it("plays an unsaved take back before it is saved", async () => {
    const created = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mine");
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    show();
    await record();

    const player = screen.getByLabelText("Unsaved recording");
    expect(player).toHaveAttribute("src", "blob:mine");
    expect(player).toHaveAttribute("controls");
    expect(saveTake).not.toHaveBeenCalled();

    await click("Record again");
    await click("Discard and record");
    expect(screen.queryByLabelText("Unsaved recording")).toBeNull();
    expect(revoked).toHaveBeenCalledWith("blob:mine");
    expect(created).toHaveBeenCalledTimes(1);
  });
});

describe("the feedback minutes left, by the recorder", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const open = async (msLeft: number) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T15:00:00Z"));
    installFakeRecording();
    window.history.replaceState(null, "");
    render(
      <TalkScreen
        userId="u1"
        talk={talk}
        takes={[]}
        analysis={{
          used: true,
          allowance: { msLeft, resetsAt: "2027-01-01T00:00:00.000Z" },
        }}
      />,
      { wrapper: NavGuardProvider },
    );
    await click("Record a take");
  };

  it("says how many and when they reset", async () => {
    await open(12.5 * 60_000);

    expect(
      screen.getByText(/12 minutes of feedback left this month/),
    ).toHaveTextContent("It resets January 1");
  });

  it("says one minute in the singular", async () => {
    await open(60_000);

    expect(screen.getByText(/1 minute of feedback left/)).toBeInTheDocument();
  });

  it("says when less than a minute is left", async () => {
    await open(59_000);

    expect(
      screen.getByText(/Less than a minute of feedback left/),
    ).toHaveTextContent("still record and save");
  });

  it("says a take can still be saved when none are left", async () => {
    await open(0);

    expect(
      screen.getByText(/No feedback minutes left this month/),
    ).toHaveTextContent("still record and save");
  });

  it("gets out of the way while recording", async () => {
    await open(12 * 60_000);
    await click("Start recording");

    expect(screen.getByRole("button", { name: /Stop/ })).toBeInTheDocument();
    expect(screen.queryByText(/of feedback left/)).not.toBeInTheDocument();
  });
});

describe("before the first recording", () => {
  beforeEach(() => {
    installFakeRecording();
    window.history.replaceState(null, "");
    vi.mocked(giveConsent).mockClear();
  });
  afterEach(cleanup);

  const open = async () => {
    render(
      <TalkScreen userId="u1" talk={talk} takes={[]} consented={false} />,
      { wrapper: NavGuardProvider },
    );
    await click("Record a take");
  };
  const box = () => screen.getByRole("checkbox", { name: /I agree/ });

  it("offers nothing to record or upload with, and an unticked box", async () => {
    await open();

    expect(box()).not.toBeChecked();
    expect(queryButton("Start recording")).toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.getByRole("link", { name: /Privacy/ })).toHaveAttribute(
      "href",
      "/privacy",
    );
  });

  it("says it once: no privacy note or minutes beside the card", async () => {
    render(
      <TalkScreen
        userId="u1"
        talk={talk}
        takes={[]}
        consented={false}
        analysis={{
          used: false,
          allowance: { msLeft: 60_000, resetsAt: "2027-01-01T00:00:00.000Z" },
        }}
      />,
      { wrapper: NavGuardProvider },
    );
    await click("Record a take");

    expect(screen.queryByText(/minute of feedback/)).toBeNull();
    expect(screen.queryByText(/AssemblyAI/)).toBeNull();

    await act(async () => fireEvent.click(box()));
    await click("Agree and continue");

    expect(screen.getByText(/minute of feedback/)).toBeInTheDocument();
    expect(screen.getByText(/AssemblyAI/)).toBeInTheDocument();
  });

  it("does not take an unticked box for agreement", async () => {
    await open();
    await click("Agree and continue");

    expect(giveConsent).not.toHaveBeenCalled();
    expect(queryButton("Start recording")).toBeNull();
  });

  it("opens the recorder once agreed", async () => {
    await open();
    await act(async () => fireEvent.click(box()));
    await click("Agree and continue");

    expect(giveConsent).toHaveBeenCalledOnce();
    expect(button("Start recording")).toBeInTheDocument();
  });
});
