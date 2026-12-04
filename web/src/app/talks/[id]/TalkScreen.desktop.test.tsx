import { upload } from "@vercel/blob/client";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavGuardProvider } from "@/components/shell/nav-guard";
import {
  installViewport,
  testRouter,
  WithRouter,
} from "@/components/shell/testing";
import { installFakeRecording } from "@/recording/testing";
import { discardUpload, saveTake } from "@/takes/actions";
import { saveScript } from "@/talks/actions";
import { TalkScreen, type TalkSummary } from "./TalkScreen";

const refresh = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", async () => {
  const { testRouter } = await import("@/components/shell/testing");
  return {
    useRouter: () => ({ ...testRouter, refresh }),
    unstable_rethrow: () => {},
  };
});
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

const LOSE = "Leave without saving? This recording will be lost.";

const talk: TalkSummary = {
  id: "talk-1",
  title: "Q3 product pitch",
  type: "pitch",
  audience: "Leadership team",
  description: "Ask for one quarter.",
  script: Array(280).fill("word").join(" "),
  goals: ["Be brief"],
  timeLimitMinSec: null,
  timeLimitMaxSec: 300,
  talkDate: null,
  hasQa: false,
};

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const queryButton = (name: string | RegExp) =>
  screen.queryByRole("button", { name });
const click = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(button(name));
  });
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const guarded = () =>
  !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

const popEntry = () => {
  window.history.replaceState(null, "");
  window.dispatchEvent(new PopStateEvent("popstate"));
};
const pressBack = () => act(async () => popEntry());

let resize: (wide: boolean) => void;
const widen = (wide: boolean) => act(async () => resize(wide));

const tree = (value: TalkSummary) => (
  <WithRouter>
    <NavGuardProvider>
      <TalkScreen userId="u1" talk={value} takes={[]} />
    </NavGuardProvider>
  </WithRouter>
);
const show = (value = talk) => render(tree(value));

const record = async () => {
  await click("Start recording");
  await advance(2000);
  await click("Stop recording");
};
/** The in-app link back to the talks. */
const breadcrumb = () => screen.getByRole("link", { name: "Talks" });
const follow = () =>
  act(async () => {
    fireEvent.click(breadcrumb());
  });

describe("TalkScreen on a wide window", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installFakeRecording();
    resize = installViewport(true);
    refresh.mockReset();
    testRouter.push.mockReset();
    testRouter.replace.mockReset();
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

  it("shows the script beside a recorder that takes nothing over", () => {
    show();

    const script = screen.getByRole("region", { name: "Script" });
    expect(script).toHaveTextContent("word word");
    expect(screen.getByText("280 words, about 2:00 aloud")).toBeVisible();
    expect(button("Start recording")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Takes" })).toBeVisible();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(queryButton("Leave")).toBeNull();
    expect(button("Delete talk")).toBeVisible();
    expect(document.body).toHaveFocus();
    expect(window.history.pushState).not.toHaveBeenCalled();
  });

  it("says so when there is no script", () => {
    show({ ...talk, script: "  " });

    expect(screen.getByText(/no script or outline yet/i)).toBeVisible();
    expect(screen.queryByText(/aloud/)).toBeNull();
  });

  it("keeps an unsaved take while the window narrows and widens", async () => {
    show();
    await record();

    await widen(false);
    expect(button("Leave")).toBeVisible();
    expect(button("Save take")).toBeVisible();
    expect(guarded()).toBe(true);
    await widen(true);
    expect(queryButton("Leave")).toBeNull();
    await widen(false);
    await click("Save take");

    expect(upload).toHaveBeenCalledOnce();
    expect(saveTake).toHaveBeenCalledWith(
      expect.objectContaining({ durationMs: 2000 }),
    );
    expect(button("Record a take")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("Take saved.");
    expect(discardUpload).not.toHaveBeenCalled();
  });

  it("keeps a recording under way while the window narrows", async () => {
    show();
    await click("Start recording");
    await advance(1000);

    await widen(false);
    await advance(1000);
    await click("Stop recording");
    await widen(true);
    await click("Save take");

    expect(saveTake).toHaveBeenCalledWith(
      expect.objectContaining({ durationMs: 2000 }),
    );
  });

  it("keeps the recorder while the microphone is being asked for", async () => {
    const { getUserMedia } = installFakeRecording();
    getUserMedia.mockReturnValue(new Promise(() => {}));
    show();
    await click("Start recording");

    await widen(false);

    expect(button("Waiting for microphone…")).toBeVisible();
  });

  it("keeps a save under way while the window narrows", async () => {
    let arrive = () => {};
    vi.mocked(upload).mockReturnValue(
      new Promise((resolve) => (arrive = () => resolve({} as never))),
    );
    show();
    await record();
    await click("Save take");

    await widen(false);
    await act(async () => arrive());

    expect(saveTake).toHaveBeenCalledOnce();
    expect(button("Record a take")).toBeVisible();
  });

  it("is ready for the next take after saving, and says so each time", async () => {
    show();
    for (const saves of [1, 2]) {
      await record();
      expect(screen.queryByText("Take saved.")).toBeNull();
      await click("Save take");

      expect(refresh).toHaveBeenCalledTimes(saves);
      expect(screen.getByText("Take saved.")).toBeVisible();
      expect(screen.getByRole("heading", { name: "Takes" })).toHaveFocus();
      expect(button("Start recording")).toBeVisible();
      expect(screen.getByRole("timer")).toHaveTextContent("0:00");
      expect(queryButton("Save take")).toBeNull();
      expect(guarded()).toBe(false);
    }
    // The history entry that guarded each recording is used up.
    expect(window.history.pushState).toHaveBeenCalledTimes(2);
    expect(window.history.back).toHaveBeenCalledTimes(2);
  });

  it("discards a recording without leaving, after asking", async () => {
    show();
    await record();

    await click("Discard recording");
    expect(button("Keep it")).toHaveFocus();
    await click("Keep it");
    expect(button("Discard recording")).toHaveFocus();
    await click("Discard recording");
    await click("Discard");

    expect(button("Start recording")).toHaveFocus();
    expect(queryButton("Save take")).toBeNull();
    expect(guarded()).toBe(false);
    expect(window.history.back).toHaveBeenCalledOnce();
    // Nothing left to keep the recorder open for.
    await widen(false);
    expect(button("Record a take")).toBeVisible();
  });

  it("cannot discard a take being saved", async () => {
    vi.mocked(upload).mockReturnValue(new Promise(() => {}));
    show();
    await record();
    await click("Save take");

    expect(queryButton("Discard recording")).toBeNull();
  });

  it("hides talk deletion while there is a recording to lose", async () => {
    show();
    await record();

    expect(queryButton("Delete talk")).toBeNull();
    expect(screen.getByText(/to delete this talk/i)).toBeVisible();
  });

  it("asks before the breadcrumb loses a recording", async () => {
    show();
    await click("Start recording");

    await follow();

    expect(screen.getByRole("alertdialog")).toHaveAccessibleName(LOSE);
    expect(testRouter.push).not.toHaveBeenCalled();
    await click("Leave");
    // The guard's history entry is replaced, so Back needs no extra press.
    expect(testRouter.replace).toHaveBeenCalledExactlyOnceWith("/talks", {
      scroll: true,
    });
    expect(testRouter.push).not.toHaveBeenCalled();
  });

  it("lets the breadcrumb through when nothing would be lost", async () => {
    show();

    await follow();

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(testRouter.push).toHaveBeenCalledOnce();
  });

  it("keeps focus on the page when saving answers the question", async () => {
    show();
    await record();
    await follow();
    expect(button("Stay here")).toHaveFocus();

    // A click that leaves focus on the question, as a shortcut would.
    await click("Save take");

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.body).not.toHaveFocus();
  });

  describe("browser Back with a recording", () => {
    it("asks, and stays", async () => {
      show();
      await record();

      await pressBack();
      expect(screen.getByText(LOSE)).toBeVisible();
      await click("Stay here");

      expect(button("Save take")).toBeVisible();
      expect(window.history.pushState).toHaveBeenCalledTimes(2);
      expect(window.history.back).not.toHaveBeenCalled();
    });

    it("goes back for real after discarding", async () => {
      show();
      await record();
      await pressBack();

      await click("Leave and discard");

      // Once for the guard's entry, once for the page.
      expect(window.history.back).toHaveBeenCalledTimes(2);
      expect(button("Start recording")).toBeVisible();
      expect(guarded()).toBe(false);
    });
  });

  describe("with the script being edited", () => {
    const LOSE_SCRIPT =
      "Leave without saving? Your script changes will be lost.";
    const box = () =>
      screen.getByRole("textbox", { name: "Script or outline" });
    const edit = async (value = "new words") => {
      await click("Edit script");
      await act(async () => {
        fireEvent.change(box(), { target: { value } });
      });
    };

    beforeEach(() => {
      vi.mocked(saveScript).mockReset().mockResolvedValue({ ok: true });
    });

    it.each([
      [
        "recording first",
        async () => {
          await record();
          await edit();
        },
      ],
      [
        "script first",
        async () => {
          await edit();
          await record();
        },
      ],
    ])("names both when a link would lose both (%s)", async (_, dirty) => {
      show();
      await dirty();

      await follow();

      const dialog = screen.getByRole("alertdialog");
      expect(dialog).toHaveAccessibleName(
        expect.stringContaining(LOSE) as unknown as string,
      );
      expect(dialog).toHaveAccessibleName(
        expect.stringContaining(LOSE_SCRIPT) as unknown as string,
      );
    });

    it("asks again about a new recording made after one was given up", async () => {
      show();
      await edit();
      await click("Start recording");
      await advance(1000);
      await pressBack();
      await click("Leave and discard");
      expect(screen.getByText(LOSE_SCRIPT)).toBeVisible();
      await click("Stop recording");
      await click("Record again");
      await click("Discard and record");
      await advance(1000);

      await click("Leave and discard");

      expect(screen.getByText(LOSE)).toBeVisible();
      expect(button("Stop recording")).toBeVisible();
      expect(window.history.back).not.toHaveBeenCalled();
    });

    /** A promise to settle in a later step, so "saving" is rendered first. */
    const later = <T,>(value: T) => {
      let settle = () => {};
      const promise = new Promise<T>(
        (resolve) => (settle = () => resolve(value)),
      );
      return { promise, arrive: () => act(async () => settle()) };
    };
    const failed = { ok: false as const, error: "Not saved." };

    /** Gives up the script, then has saving it fail. */
    const giveUpScriptThenFailToSaveIt = async () => {
      const save = later(failed);
      vi.mocked(saveScript).mockReturnValue(save.promise);
      show();
      await record();
      await edit();
      await pressBack();
      await click("Leave and discard");
      expect(screen.getByText(LOSE)).toBeVisible();
      await click("Save script");
      await save.arrive();
      expect(screen.getByText("Not saved.")).toBeVisible();
    };

    it("asks again about a take whose save failed after it was given up", async () => {
      // A save that throws keeps the take's id, as most failures do.
      let fail = () => {};
      vi.mocked(saveTake).mockReturnValue(
        new Promise((_, reject) => (fail = () => reject(new Error("offline")))),
      );
      show();
      await edit();
      await record();
      await pressBack();
      await click("Leave and discard");
      expect(screen.getByText(LOSE_SCRIPT)).toBeVisible();
      await click("Save take");
      await act(async () => fail());

      await click("Leave and discard");

      expect(screen.getByText(LOSE)).toBeVisible();
      expect(button("Try saving again")).toBeVisible();
      expect(discardUpload).not.toHaveBeenCalled();
      expect(window.history.back).not.toHaveBeenCalled();
    });

    it("asks again about a script whose save failed after it was given up", async () => {
      await giveUpScriptThenFailToSaveIt();

      await click("Leave and discard");

      expect(screen.getByText(LOSE_SCRIPT)).toBeVisible();
      expect(box()).toHaveValue("new words");
      expect(button("Save take")).toBeVisible();
      expect(window.history.back).not.toHaveBeenCalled();
    });

    it("keeps that script when a narrow window's recording is given up", async () => {
      await giveUpScriptThenFailToSaveIt();
      await widen(false);

      await click("Leave and discard");

      expect(button("Record a take")).toBeVisible();
      expect(box()).toHaveValue("new words");
      expect(window.history.back).not.toHaveBeenCalled();
    });

    it("leaves from a narrow window once both are given up", async () => {
      show();
      await record();
      await edit();
      await widen(false);
      await pressBack();
      expect(screen.getByText(LOSE_SCRIPT)).toBeVisible();
      await click("Leave and discard");
      expect(screen.getByText(LOSE)).toBeVisible();

      await click("Leave and discard");

      // Once for the guard's entry, once for the page.
      expect(window.history.back).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(guarded()).toBe(false);
    });

    it("keeps the draft through recording and saving a take", async () => {
      show();
      await edit();

      await record();
      await click("Save take");

      expect(saveTake).toHaveBeenCalledOnce();
      expect(box()).toHaveValue("new words");
      expect(guarded()).toBe(true);
      // The one entry stays, for the script.
      expect(window.history.pushState).toHaveBeenCalledOnce();
      expect(window.history.back).not.toHaveBeenCalled();
    });

    it("keeps an unsaved take through saving the script", async () => {
      show();
      await record();
      await edit();

      await click("Save script");

      expect(button("Save take")).toBeVisible();
      expect(guarded()).toBe(true);
      expect(window.history.pushState).toHaveBeenCalledOnce();
      expect(window.history.back).not.toHaveBeenCalled();
    });

    it("uses up the one entry only when both are done with", async () => {
      show();
      await edit();
      await record();
      await click("Save take");

      await click("Save script");

      expect(window.history.pushState).toHaveBeenCalledOnce();
      expect(window.history.back).toHaveBeenCalledOnce();
    });

    it("asks about both on Back, the newest first, before leaving", async () => {
      show();
      await record();
      await edit();

      await pressBack();
      expect(screen.getByText(LOSE_SCRIPT)).toBeVisible();
      expect(screen.queryByText(LOSE)).toBeNull();
      await click("Leave and discard");

      expect(screen.getByText(LOSE)).toBeVisible();
      expect(screen.queryByText(LOSE_SCRIPT)).toBeNull();
      // Nothing is given up until everything has been asked about.
      expect(box()).toHaveValue("new words");
      expect(window.history.back).not.toHaveBeenCalled();
      await click("Leave and discard");

      expect(window.history.back).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(button("Start recording")).toBeVisible();
      expect(guarded()).toBe(false);
    });

    it("loses neither when the second question is answered with staying", async () => {
      show();
      await edit();
      await record();
      await pressBack();
      await click("Leave and discard");

      expect(screen.getByText(LOSE_SCRIPT)).toBeVisible();
      await click("Stay here");

      expect(box()).toHaveValue("new words");
      expect(button("Save take")).toBeVisible();
      expect(discardUpload).not.toHaveBeenCalled();
      expect(window.history.back).not.toHaveBeenCalled();
      // And the next Back starts over.
      await pressBack();
      expect(screen.getByText(LOSE)).toBeVisible();
    });

    it("asks again about a recording that changed after it was given up", async () => {
      vi.mocked(saveTake).mockReturnValue(new Promise(() => {}));
      show();
      await edit();
      await record();
      await pressBack();
      await click("Leave and discard");

      await click("Save take");
      await click("Leave and discard");

      expect(screen.getByText(/still saving/)).toBeVisible();
      expect(window.history.back).not.toHaveBeenCalled();
    });

    it("closes the narrow recording screen on Back and still guards the script", async () => {
      show();
      await edit();
      await widen(false);
      await click("Record a take");

      await pressBack();

      expect(button("Record a take")).toBeVisible();
      expect(box()).toHaveValue("new words");
      expect(window.history.pushState).toHaveBeenCalledTimes(2);
      await pressBack();
      expect(screen.getByText(LOSE_SCRIPT)).toBeVisible();
    });

    it("keeps the editor shown when the window narrows", async () => {
      show();
      await edit();

      await widen(false);

      expect(box().closest(".max-lg\\:hidden")).toBeNull();
    });

    it("hides deleting the talk while the script is unsaved", async () => {
      show();

      await edit();

      expect(queryButton("Delete talk")).toBeNull();
      expect(
        screen.getByText(
          "Save or cancel your script changes to delete this talk.",
        ),
      ).toBeVisible();
    });
  });

  it("drops an untouched recording screen's history entry when widened", async () => {
    resize(false);
    show();
    await click("Record a take");

    await widen(true);

    expect(window.history.back).toHaveBeenCalledOnce();
    expect(button("Start recording")).toBeVisible();
  });
});
