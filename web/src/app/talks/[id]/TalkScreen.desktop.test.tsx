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
import { focusHeadingNext } from "@/talks/heading-focus";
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
  saveWrapUp: vi.fn(),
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

const twoTakes = [
  { id: "a", durationMs: 292_000, createdAt: "2026-11-24T12:00:00Z" },
  { id: "b", durationMs: 301_000, createdAt: "2026-11-27T12:00:00Z" },
];

const tree = (value: TalkSummary, takes: typeof twoTakes = []) => (
  <WithRouter>
    <NavGuardProvider>
      <TalkScreen userId="u1" talk={value} takes={takes} />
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

  const follows = (first: Element, then: Element) =>
    !!(first.compareDocumentPosition(then) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("puts today's task at the top, beside the recorder", () => {
    vi.setSystemTime(new Date("2026-12-02T15:00:00Z"));
    show({ ...talk, talkDate: "2026-12-07" });

    const plan = screen.getByRole("region", { name: "Your plan" });
    expect(follows(plan, button("Start recording"))).toBe(true);
    for (const heading of screen.getAllByRole("heading", { name: /script/i })) {
      expect(follows(plan, heading)).toBe(true);
    }
  });

  it("asks how it went only below the recorder", () => {
    vi.setSystemTime(new Date("2026-12-12T15:00:00Z"));
    render(
      <WithRouter>
        <NavGuardProvider>
          <TalkScreen
            userId="u1"
            talk={{ ...talk, talkDate: "2026-12-11" }}
            takes={[]}
            wrapUp={{ rating: null, note: "", progression: null }}
          />
        </NavGuardProvider>
      </WithRouter>,
    );

    const wrapUp = screen.getByRole("region", { name: "How did it go?" });
    expect(follows(button("Start recording"), wrapUp)).toBe(true);
  });

  it("focuses the heading after the details were saved, and only then", () => {
    show();
    expect(document.body).toHaveFocus();
    cleanup();

    focusHeadingNext();
    show();
    expect(
      screen.getByRole("heading", { level: 1, name: talk.title }),
    ).toHaveFocus();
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
        "Leave without saving? This recording will be lost. Your script changes will be lost.",
      ],
      [
        "script first",
        async () => {
          await edit();
          await record();
        },
        "Leave without saving? Your script changes will be lost. This recording will be lost.",
      ],
    ])(
      "names both when a link would lose both (%s)",
      async (_, dirty, asked) => {
        show();
        await dirty();

        await follow();

        expect(screen.getByRole("alertdialog")).toHaveAccessibleName(asked);
      },
    );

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

    it("asks again about a script that reads “saving” once its save fails", async () => {
      const save = later(failed);
      vi.mocked(saveScript).mockReturnValue(save.promise);
      show();
      await record();
      await edit("saving");
      await pressBack();
      await click("Leave and discard");
      expect(screen.getByText(LOSE)).toBeVisible();
      await click("Save script");
      await save.arrive();

      await click("Leave and discard");

      expect(screen.getByText(LOSE_SCRIPT)).toBeVisible();
      expect(box()).toHaveValue("saving");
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

  describe("comparing, playing and the shortcut", () => {
    const showTakes = (takes = twoTakes) => render(tree(talk, takes));
    const compare = async () => {
      await click("Compare takes");
      for (const name of ["Compare Baseline", "Compare Take 2"]) {
        await act(async () => {
          fireEvent.click(screen.getByRole("checkbox", { name }));
        });
      }
      await click("Show comparison");
    };
    const view = () => screen.queryByRole("region", { name: "Compare takes" });
    /** Players of saved takes; the unsaved one has its own tests. */
    const audios = () =>
      document.querySelectorAll('audio:not([aria-label="Unsaved recording"])');
    const pressR = (target: Element = document.body) =>
      act(async () => {
        fireEvent.keyDown(target, { key: "r" });
      });

    it("opens a comparison against the time limit and gives focus back", async () => {
      showTakes();

      await compare();

      expect(view()).toHaveTextContent("0:01 over");
      expect(view()).toHaveTextContent("Take 2 is 0:09 longer than Baseline.");
      expect(screen.getAllByRole("main")).toHaveLength(1);
      await click("Close comparison");
      expect(view()).toBeNull();
      expect(button("Compare takes")).toHaveFocus();
    });

    it("keeps a recording through opening and closing the comparison", async () => {
      showTakes();
      await click("Start recording");
      await advance(1000);

      await compare();
      expect(view()!.querySelector("audio")).toBeNull();
      await advance(1000);
      await click("Close comparison");
      await click("Stop recording");
      await compare();
      await click("Close comparison");
      await click("Save take");

      expect(saveTake).toHaveBeenCalledWith(
        expect.objectContaining({ durationMs: 2000 }),
      );
      expect(discardUpload).not.toHaveBeenCalled();
    });

    it("closes the comparison on a narrow window, for good", async () => {
      showTakes();
      await compare();

      await widen(false);
      expect(view()).toBeNull();
      expect(audios()).toHaveLength(0);
      expect(queryButton("Compare takes")).toBeNull();
      await widen(true);

      expect(view()).toBeNull();
    });

    it("closes the comparison when one of its takes is gone", () => {
      const page = showTakes();
      return compare().then(() => {
        page.rerender(tree(talk, twoTakes.slice(0, 1)));
        expect(view()).toBeNull();
        page.rerender(tree(talk, twoTakes));
        expect(view()).toBeNull();
      });
    });

    it("stops a take's player when a recording starts", async () => {
      showTakes();
      await click("Play Baseline");
      expect(audios()).toHaveLength(1);

      await pressR();

      expect(audios()).toHaveLength(0);
      expect(button("Play Baseline")).toHaveAttribute("aria-disabled", "true");
      await advance(1000);
      await pressR();
      expect(button("Play Baseline")).not.toHaveAttribute("aria-disabled");
      expect(audios()).toHaveLength(0);
    });

    it("stops playback while the microphone is being asked for", async () => {
      const { getUserMedia } = installFakeRecording();
      getUserMedia.mockReturnValue(new Promise(() => {}));
      showTakes();
      await compare();

      await click("Start recording");

      expect(audios()).toHaveLength(0);
    });

    it("stops a player that narrowing the window would hide", async () => {
      showTakes();
      await record();
      await click("Play Baseline");
      expect(audios()).toHaveLength(1);

      await widen(false);

      expect(audios()).toHaveLength(0);
    });

    it("closes an open player once as the window narrows", async () => {
      showTakes();
      await click("Play Baseline");

      await widen(false);

      expect(audios()).toHaveLength(0);
      expect(button("Play Baseline")).not.toHaveAttribute("aria-disabled");
      await click("Play Baseline");
      expect(audios()).toHaveLength(1);
      await widen(true);
      expect(audios()).toHaveLength(1);
    });

    it("focuses the comparison's heading on every open, the same pair too", async () => {
      showTakes();
      const heading = () =>
        screen.getByRole("heading", { name: "Compare takes" });
      await compare();
      expect(heading()).toHaveFocus();

      await click("Compare takes");
      for (const name of ["Compare Baseline", "Compare Take 2"]) {
        await act(async () => {
          fireEvent.click(screen.getByRole("checkbox", { name }));
        });
      }
      button("Show comparison").focus();
      await click("Show comparison");

      expect(heading()).toHaveFocus();
    });

    it.each([
      ["a take's player", () => click("Play Baseline"), "Baseline recording"],
      ["a compared player", compare, "Take 2 recording"],
    ])("moves focus from %s to the record button", async (_, open, label) => {
      showTakes();
      await open();
      const player = screen.getByLabelText<HTMLAudioElement>(label);
      // jsdom does not count a player's controls as focusable.
      player.tabIndex = 0;
      player.focus();

      await pressR(player);

      expect(button("Stop recording")).toHaveFocus();
    });

    it("brings Stop into view when a comparison opens during a recording", async () => {
      const scroll = vi.fn();
      Element.prototype.scrollIntoView = scroll;
      try {
        showTakes();
        await click("Start recording");
        scroll.mockClear();

        await compare();

        expect(scroll.mock.contexts.at(-1)).toBe(button("Stop recording"));
      } finally {
        delete (Element.prototype as Partial<Element>).scrollIntoView;
      }
    });

    it.each([
      ["while the save is still under way", false],
      ["after the save has failed", true],
    ])(
      "asks before a file read %s replaces an uploaded take",
      async (_, failFirst) => {
        let fail = () => {};
        vi.mocked(saveTake).mockReturnValue(
          new Promise(
            (__, reject) => (fail = () => reject(new Error("offline"))),
          ),
        );
        let ready = () => {};
        URL.createObjectURL = vi.fn(() => "blob:fake");
        URL.revokeObjectURL = vi.fn();
        vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(
          function (this: HTMLMediaElement) {
            if (!this.getAttribute("src")) return;
            Object.defineProperty(this, "duration", { get: () => 10 });
            ready = () => this.dispatchEvent(new Event("loadedmetadata"));
          },
        );
        showTakes();
        const choose = (name: string) =>
          act(async () => {
            fireEvent.change(screen.getByLabelText(/upload an audio file/i), {
              target: {
                files: [new File(["x"], name, { type: "audio/mpeg" })],
              },
            });
          });
        // A take from a file, which another file would replace unasked.
        await choose("first.mp3");
        await act(async () => ready());
        await choose("late.mp3");
        await click("Save take");

        if (failFirst) {
          await act(async () => fail());
          await act(async () => ready());
        } else {
          await act(async () => ready());
          await act(async () => fail());
        }

        expect(button("Try saving again")).toBeVisible();
        expect(discardUpload).not.toHaveBeenCalled();
        await click("Replace it");
        // The upload the replaced take left behind is not stranded.
        expect(discardUpload).toHaveBeenCalledOnce();
      },
    );

    it("has no shortcut on a narrow window", async () => {
      const { getUserMedia } = installFakeRecording();
      showTakes();
      await widen(false);
      await click("Record a take");

      await pressR();

      expect(getUserMedia).not.toHaveBeenCalled();
    });

    it.each([
      [
        "discarding a recording",
        async () => {
          await record();
          await click("Discard recording");
        },
      ],
      [
        "leaving by a link",
        async () => {
          await record();
          await follow();
        },
      ],
      [
        "leaving by Back",
        async () => {
          await record();
          await pressBack();
        },
      ],
      [
        "deleting a take",
        async () => {
          await click("Delete Baseline");
        },
      ],
      [
        "deleting the talk",
        async () => {
          await click("Delete talk");
        },
      ],
      [
        "cancelling script changes",
        async () => {
          await click("Edit script");
          await act(async () => {
            fireEvent.change(screen.getByRole("textbox"), {
              target: { value: "new" },
            });
          });
          await click("Cancel");
        },
      ],
    ])("ignores R while asking about %s", async (_, ask) => {
      const { getUserMedia } = installFakeRecording();
      showTakes();
      await ask();
      const before = getUserMedia.mock.calls.length;

      await pressR();

      expect(getUserMedia).toHaveBeenCalledTimes(before);
      expect(queryButton("Stop recording")).toBeNull();
    });

    it("keeps an unsaved recording when R is pressed or a file is dropped", async () => {
      showTakes();
      await record();

      await pressR();
      expect(button("Keep it")).toHaveFocus();
      await click("Keep it");
      await act(async () => {
        fireEvent.drop(
          screen.getByRole("region", { name: "Record or upload" }),
          {
            dataTransfer: {
              types: ["Files"],
              files: [new File(["x"], "n.txt", { type: "text/plain" })],
            },
          },
        );
      });

      expect(button("Save take")).toBeVisible();
      expect(guarded()).toBe(true);
      expect(discardUpload).not.toHaveBeenCalled();
    });
  });
});
