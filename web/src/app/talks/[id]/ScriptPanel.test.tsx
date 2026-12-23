import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavGuardProvider, GuardedLink } from "@/components/shell/nav-guard";
import { testRouter, WithRouter } from "@/components/shell/testing";
import { saveScript } from "@/talks/actions";
import { BackGuardProvider } from "@/components/shell/back-guard";
import { ScriptPanel } from "./ScriptPanel";
import type { TalkSummary } from "./TalkScreen";

const refresh = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", async () => {
  const { testRouter } = await import("@/components/shell/testing");
  return { useRouter: () => ({ ...testRouter, refresh }) };
});
vi.mock("@/talks/actions", () => ({ saveScript: vi.fn() }));

const LOSE = "Leave without saving? Your script changes will be lost.";
const DISCARD = "Discard your changes to the script?";

const talk = { id: "talk-1", script: "one two three" } as TalkSummary;

const tree = (value: TalkSummary) => (
  <WithRouter>
    <NavGuardProvider>
      <BackGuardProvider>
        <GuardedLink href="/talks">Away</GuardedLink>
        <ScriptPanel talk={value} />
      </BackGuardProvider>
    </NavGuardProvider>
  </WithRouter>
);
const show = (value = talk) => render(tree(value));

const button = (name: string) => screen.getByRole("button", { name });
const queryButton = (name: string) => screen.queryByRole("button", { name });
const click = (name: string) =>
  act(async () => {
    fireEvent.click(button(name));
  });
const box = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", {
    name: "Script or outline",
  });
const type = (value: string) =>
  act(async () => {
    fireEvent.change(box(), { target: { value } });
  });
const guarded = () =>
  !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
const follow = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("link", { name: "Away" }));
  });
const popEntry = () => {
  window.history.replaceState(null, "");
  window.dispatchEvent(new PopStateEvent("popstate"));
};
const pressBack = () => act(async () => popEntry());

describe("ScriptPanel", () => {
  beforeEach(() => {
    refresh.mockReset();
    testRouter.push.mockReset();
    window.history.replaceState(null, "");
    vi.spyOn(window.history, "back").mockImplementation(popEntry);
    vi.spyOn(window.history, "pushState");
    vi.mocked(saveScript).mockReset().mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("turns the script into a focused, labelled box with a live count", async () => {
    show();

    await click("Edit script");

    expect(box()).toHaveValue("one two three");
    expect(box()).toHaveFocus();
    expect(box()).toHaveAccessibleDescription("3 words, about 0:01 aloud");
    await type(Array(140).fill("w").join(" "));
    expect(box()).toHaveAccessibleDescription("140 words, about 1:00 aloud");
  });

  it("holds nothing until something changes", async () => {
    show();
    await click("Edit script");

    expect(guarded()).toBe(false);
    expect(window.history.pushState).not.toHaveBeenCalled();
    await click("Cancel");

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(button("Edit script")).toHaveFocus();
  });

  it("holds links, Back and the tab while changed, and lets go when reverted", async () => {
    show();
    await click("Edit script");

    await type("new words");

    expect(guarded()).toBe(true);
    expect(window.history.pushState).toHaveBeenCalledOnce();
    await follow();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(LOSE);

    await type("one two three");

    expect(guarded()).toBe(false);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(window.history.back).toHaveBeenCalledOnce();
  });

  it("saves, shows the new text and lets go", async () => {
    show();
    await click("Edit script");
    await type("new words");

    await click("Save script");

    expect(saveScript).toHaveBeenCalledWith("talk-1", "new words");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("new words")).toBeVisible();
    expect(screen.getByText("Script saved.")).toHaveAttribute(
      "aria-live",
      "polite",
    );
    expect(button("Edit script")).toHaveFocus();
    expect(refresh).toHaveBeenCalledOnce();
    expect(window.history.back).toHaveBeenCalledOnce();
    expect(guarded()).toBe(false);
  });

  it("does nothing when a save lands after the page has gone", async () => {
    let arrive = () => {};
    vi.mocked(saveScript).mockReturnValue(
      new Promise((resolve) => (arrive = () => resolve({ ok: true }))),
    );
    const view = show();
    await click("Edit script");
    await type("new words");
    await click("Save script");
    view.unmount();

    await act(async () => arrive());

    expect(window.history.back).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows what the page says once it has caught up", async () => {
    const view = show();
    await click("Edit script");
    await type("new words");
    await click("Save script");

    view.rerender(tree({ ...talk, script: "changed elsewhere" }));

    expect(screen.getByText("changed elsewhere")).toBeVisible();
  });

  it("can't be typed in or cancelled while saving", async () => {
    vi.mocked(saveScript).mockReturnValue(new Promise(() => {}));
    show();
    await click("Edit script");
    await type("new words");

    await click("Save script");

    expect(box()).toHaveAttribute("readonly");
    expect(button("Saving…")).toHaveAttribute("aria-disabled", "true");
    expect(button("Cancel")).toBeDisabled();
    await pressBack();
    expect(screen.getByRole("alert")).toHaveTextContent(/still saving/);
    expect(queryButton("Leave and discard")).toBeNull();
  });

  it.each([
    [
      "refused",
      () =>
        vi.mocked(saveScript).mockResolvedValue({ ok: false, error: "Nope." }),
      "Nope.",
    ],
    [
      "thrown",
      () => vi.mocked(saveScript).mockRejectedValue(new Error("offline")),
      "We couldn’t save your script. Try again.",
    ],
  ])("keeps the text when saving is %s", async (_, arrange, message) => {
    arrange();
    show();
    await click("Edit script");
    await type("new words");

    await click("Save script");

    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(box()).toHaveValue("new words");
    expect(guarded()).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: /sign in/i })).toBeNull();
  });

  it("keeps the text when signed out, and offers sign-in in a new tab", async () => {
    vi.mocked(saveScript).mockResolvedValue({
      ok: false,
      signedOut: true,
      error: "You’ve been signed out.",
    });
    show();
    await click("Edit script");
    await type("new words");

    await click("Save script");

    expect(box()).toHaveValue("new words");
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute(
      "target",
      "_blank",
    );
  });

  it.each([
    ["x".repeat(50_001), "Keep the script to 50,000 characters or fewer."],
    ["a\u0000b", /hidden character/],
  ])("refuses a script that can't be saved", async (script, message) => {
    show();
    await click("Edit script");

    await type(script);

    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(box()).toBeInvalid();
    await click("Save script");
    expect(saveScript).not.toHaveBeenCalled();
    expect(box()).toHaveFocus();
  });

  it("asks before cancelling changes", async () => {
    show();
    await click("Edit script");
    await type("new words");

    await click("Cancel");
    expect(screen.getByRole("group", { name: DISCARD })).toBeVisible();
    await click("Keep editing");

    expect(box()).toHaveValue("new words");
    expect(box()).toHaveFocus();

    await click("Cancel");
    await click("Discard changes");

    expect(screen.getByText("one two three")).toBeVisible();
    expect(button("Edit script")).toHaveFocus();
    expect(guarded()).toBe(false);
    expect(saveScript).not.toHaveBeenCalled();
  });

  it("asks on browser Back, and stays", async () => {
    show();
    await click("Edit script");
    await type("new words");

    await pressBack();
    expect(screen.getByRole("group", { name: LOSE })).toBeVisible();
    await click("Stay here");

    expect(box()).toHaveValue("new words");
    expect(box()).toHaveFocus();
    expect(window.history.back).not.toHaveBeenCalled();
  });

  it("goes back for real after discarding", async () => {
    show();
    await click("Edit script");
    await type("new words");
    await pressBack();

    await click("Leave and discard");

    // Once for the guard's entry, once for the page.
    expect(window.history.back).toHaveBeenCalledTimes(2);
    expect(guarded()).toBe(false);
  });
});
