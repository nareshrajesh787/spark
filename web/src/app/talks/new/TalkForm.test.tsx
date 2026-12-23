import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GuardedLink, NavGuardProvider } from "@/components/shell/nav-guard";
import { testRouter, WithRouter } from "@/components/shell/testing";
import { createTalkAction, updateTalkAction } from "@/talks/actions";
import { parseTalkForm } from "@/talks/form";
import { TalkForm } from "./TalkForm";

vi.mock("@/talks/actions", () => ({
  createTalkAction: vi.fn(),
  updateTalkAction: vi.fn(),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => testRouter,
}));

const field = (name: string | RegExp) => screen.getByLabelText(name);
const fill = (name: string | RegExp, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: "Create talk" }));
const qa = () => screen.getByRole("switch", { name: /q&a/i });
const choose = (type: string) =>
  fireEvent.click(screen.getByRole("radio", { name: type }));
const leave = () => fireEvent.click(screen.getByRole("link", { name: "Away" }));
const question = () => screen.queryByRole("alertdialog");
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) =>
  act(async () => {
    fireEvent.click(button(name));
  });
/** Whether leaving the page would be questioned. */
const guarded = () =>
  !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
/** What the browser does on Back: leaves the entry, then says so. */
const popEntry = () => {
  window.history.replaceState(null, "");
  window.dispatchEvent(new PopStateEvent("popstate"));
};
const pressBack = () => act(async () => popEntry());

/** What the server action was given, read the way the server reads it. */
async function sentTalk() {
  await waitFor(() => expect(createTalkAction).toHaveBeenCalledOnce());
  const parsed = parseTalkForm(vi.mocked(createTalkAction).mock.calls[0]![0]);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  return parsed.input;
}

describe("TalkForm", () => {
  beforeEach(() => {
    vi.mocked(createTalkAction).mockReset().mockResolvedValue({});
    testRouter.push.mockReset();
    window.history.replaceState(null, "");
    vi.spyOn(window.history, "back").mockImplementation(popEntry);
    vi.spyOn(window.history, "pushState");
    render(
      <WithRouter>
        <NavGuardProvider>
          <TalkForm />
          <GuardedLink href="/talks">Away</GuardedLink>
        </NavGuardProvider>
      </WithRouter>,
    );
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("only title is required to submit", async () => {
    submit();

    expect(createTalkAction).not.toHaveBeenCalled();
    expect(field(/title/i)).toBeInvalid();
    expect(field(/title/i)).toHaveFocus();
    expect(field(/title/i)).toHaveAccessibleDescription(
      /give your talk a title/i,
    );

    fill(/title/i, "Q3 product pitch");
    submit();

    expect(await sentTalk()).toMatchObject({
      title: "Q3 product pitch",
      description: "",
      type: "presentation",
      audience: "",
      script: "",
      goals: [],
      timeLimitMinSec: null,
      timeLimitMaxSec: null,
      talkDate: null,
      hasQa: true,
    });
  });

  it("shows only the title until the rest is asked for", () => {
    const details = document.querySelector("details")!;
    expect(details).not.toHaveAttribute("open");
    expect(details.querySelector("summary")).toHaveTextContent(
      "Add details (optional)",
    );
    expect(details).not.toContainElement(field(/title/i));
    expect(details).not.toContainElement(button("Create talk"));
    for (const name of [
      "What is this talk?",
      "Script or outline",
      "Audience",
    ]) {
      expect(details).toContainElement(field(new RegExp(name.slice(0, 6))));
    }
    expect(details).toContainElement(qa());
  });

  it("opens the details to show a field there that is wrong", () => {
    fill(/title/i, "Q3 product pitch");
    fill("Maximum (mm:ss)", "soon");
    submit();

    expect(document.querySelector("details")).toHaveAttribute("open");
    expect(field("Maximum (mm:ss)")).toHaveFocus();
  });

  it("choosing Pitch turns Q&A on, Toast turns it off", () => {
    choose("Toast / ceremony");
    expect(qa()).not.toBeChecked();
    choose("Pitch");
    expect(qa()).toBeChecked();
    choose("Toast / ceremony");
    expect(qa()).not.toBeChecked();
  });

  it("offers the six talk types with plain labels", () => {
    expect(
      screen.getAllByRole("radio").map((radio) => radio.closest("label")!),
    ).toHaveLength(6);
    for (const name of [
      "Presentation",
      "Pitch",
      "Competition speech",
      "Interview answers",
      "Toast / ceremony",
      "Custom",
    ]) {
      expect(screen.getByRole("radio", { name })).toBeInTheDocument();
    }
  });

  it("keeps a Q&A choice made by hand", async () => {
    fill(/title/i, "Mine");
    fireEvent.click(qa());
    submit();

    expect((await sentTalk()).hasQa).toBe(false);
  });

  it("shows error when max time is below min", () => {
    fill(/title/i, "Mine");
    fill(/minimum/i, "5:00");
    fill(/maximum/i, "4:59");
    submit();

    expect(createTalkAction).not.toHaveBeenCalled();
    expect(field(/maximum/i)).toBeInvalid();
    expect(field(/maximum/i)).toHaveFocus();
    expect(field(/maximum/i)).toHaveAccessibleDescription(
      /can’t be less than the minimum/i,
    );
  });

  it.each(["5", "5:60", "five", "0:00"])("refuses the time %s", (time) => {
    fill(/title/i, "Mine");
    fill(/minimum/i, time);
    submit();

    expect(createTalkAction).not.toHaveBeenCalled();
    expect(field(/minimum/i)).toBeInvalid();
    expect(field(/minimum/i)).toHaveFocus();
  });

  it("parses mm:ss into seconds", async () => {
    fill(/title/i, "Mine");
    fill(/minimum/i, "5:30");
    fill(/maximum/i, "12:05");
    submit();

    expect(await sentTalk()).toMatchObject({
      timeLimitMinSec: 330,
      timeLimitMaxSec: 725,
    });
  });

  it("sends every field, with picked and written goals", async () => {
    fill(/title/i, "  Mine ");
    fill(/what is this talk/i, "A demo");
    fill(/audience/i, "Leadership team");
    fill(/script or outline/i, "One\nTwo");
    fireEvent.click(screen.getByRole("checkbox", { name: "Slow down" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Sound confident" }));
    fill(/another goal/i, "Land the ask");
    fill(/talk date/i, "2026-12-11");
    submit();

    expect(await sentTalk()).toMatchObject({
      title: "Mine",
      description: "A demo",
      audience: "Leadership team",
      script: "One\nTwo",
      goals: ["Sound confident", "Slow down", "Land the ask"],
      talkDate: "2026-12-11",
    });
  });

  it("moves to the field the server refused, keeping what was typed", async () => {
    vi.mocked(createTalkAction).mockResolvedValue({
      errors: { talkDate: "Enter a date from 1900 onwards." },
    });
    fill(/title/i, "Mine");
    submit();

    await waitFor(() => expect(field(/talk date/i)).toHaveFocus());
    expect(field(/talk date/i)).toBeInvalid();
    expect(field(/title/i)).toHaveValue("Mine");
  });

  it("keeps the form and says so when the action can't be reached", async () => {
    vi.mocked(createTalkAction).mockRejectedValue(new TypeError("offline"));
    fill(/title/i, "Mine");
    fill(/script or outline/i, "Long script");
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /couldn’t save your talk/i,
    );
    expect(field(/script or outline/i)).toHaveValue("Long script");
    expect(screen.getByRole("button", { name: "Create talk" })).toBeEnabled();
  });

  it("drops a field's error once it is edited, without moving focus", () => {
    fill(/minimum/i, "x");
    submit();
    expect(field(/title/i)).toBeInvalid();
    expect(field(/title/i)).toHaveFocus();

    fireEvent.input(field(/title/i), { target: { value: "M" } });

    expect(field(/title/i)).toBeValid();
    expect(field(/title/i)).toHaveFocus();
    expect(field(/minimum/i)).toBeInvalid();
  });

  it("announces a failed save", async () => {
    vi.mocked(createTalkAction).mockResolvedValue({
      error: "We couldn’t save your talk. Try again.",
    });
    fill(/title/i, "Mine");
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn’t save your talk.",
    );
    expect(screen.getByRole("button", { name: "Create talk" })).toBeEnabled();
  });

  it("lets an untouched form be left without asking", () => {
    leave();

    expect(question()).toBeNull();
    expect(testRouter.push).toHaveBeenCalledOnce();
  });

  it.each([
    [/title/i, "Q3"],
    [/what is this talk/i, "A demo"],
    [/audience/i, "My class"],
    [/script or outline/i, "Hello"],
    [/another goal/i, "Land it"],
    [/minimum/i, "4:00"],
    [/maximum/i, "5:00"],
    [/talk date/i, "2026-12-11"],
  ])("asks before leaving once %s is filled in", (name, value) => {
    fill(name, value);
    leave();

    expect(question()).toHaveAccessibleName(
      "Leave without saving? Your new talk will be lost.",
    );
    expect(testRouter.push).not.toHaveBeenCalled();
  });

  it("stops asking once what was typed is cleared again", () => {
    fill(/title/i, "Q3");
    fill(/title/i, "  ");
    leave();

    expect(question()).toBeNull();
  });

  it("goes on asking after a failed save", async () => {
    vi.mocked(createTalkAction).mockRejectedValue(new TypeError("offline"));
    fill(/title/i, "Mine");
    submit();
    await screen.findByRole("alert");
    leave();

    expect(question()).toBeInTheDocument();
  });

  it("offers a way back in when the session has gone", async () => {
    vi.mocked(createTalkAction).mockResolvedValue({
      signedOut: true,
      error: "You’ve been signed out.",
    });
    fill(/script or outline/i, "Long script");
    fill(/title/i, "Mine");
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You’ve been signed out.",
    );
    const signIn = screen.getByRole("link", {
      name: "Sign in (opens a new tab)",
    });
    expect(signIn).toHaveAttribute("href", "/sign-in");
    expect(signIn).toHaveAttribute("target", "_blank");
    expect(field(/script or outline/i)).toHaveValue("Long script");
    expect(guarded()).toBe(true);
  });

  it("guards what was typed before the page came to life", async () => {
    cleanup();
    const page = (
      <WithRouter>
        <NavGuardProvider>
          <TalkForm />
        </NavGuardProvider>
      </WithRouter>
    );
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(page);
    container.querySelector<HTMLInputElement>("[name=title]")!.value = "Early";

    await act(async () => void render(page, { container, hydrate: true }));

    expect(guarded()).toBe(true);
    expect(window.history.pushState).toHaveBeenCalledOnce();
  });

  describe("closing the tab and browser Back", () => {
    it("leaves an untouched form alone", () => {
      expect(guarded()).toBe(false);
      expect(window.history.pushState).not.toHaveBeenCalled();
    });

    it("are watched while something is typed, and no longer", async () => {
      fill(/title/i, "Q");
      fill(/title/i, "Q3");
      expect(guarded()).toBe(true);
      expect(window.history.pushState).toHaveBeenCalledOnce();

      await act(async () => fill(/title/i, ""));

      expect(guarded()).toBe(false);
      // The entry is used up, so Back needs no second press.
      expect(window.history.back).toHaveBeenCalledOnce();
      expect(window.history.pushState).toHaveBeenCalledOnce();
    });

    it("asks on Back, and keeps the text on staying", async () => {
      fill(/title/i, "Mine");
      field(/title/i).focus();

      await pressBack();

      expect(
        screen.getByRole("group", {
          name: "Leave without saving? Your new talk will be lost.",
        }),
      ).toBeVisible();
      expect(button("Stay here")).toHaveFocus();
      expect(window.history.pushState).toHaveBeenCalledTimes(2);
      await click("Stay here");
      expect(field(/title/i)).toHaveValue("Mine");
      expect(field(/title/i)).toHaveFocus();
      expect(button("Create talk")).toBeEnabled();
      // And again, as often as it is pressed.
      await pressBack();
      expect(button("Stay here")).toHaveFocus();
    });

    it("goes back in one go once agreed", async () => {
      fill(/title/i, "Mine");
      await pressBack();

      await click("Leave and discard");

      // Once over the guard's entry, once off the page.
      expect(window.history.back).toHaveBeenCalledTimes(2);
      expect(guarded()).toBe(false);
      expect(field(/title/i)).toHaveValue("");
    });

    it("takes typing on as an answer", async () => {
      fill(/title/i, "Mine");
      await pressBack();

      fill(/title/i, "Mine too");

      expect(screen.queryByRole("button", { name: "Stay here" })).toBeNull();
    });

    it("can't discard a talk that is being saved", async () => {
      vi.mocked(createTalkAction).mockReturnValue(new Promise(() => {}));
      fill(/title/i, "Mine");
      await act(async () => submit());

      await pressBack();

      expect(screen.getByRole("alert")).toHaveTextContent(/still saving/i);
      expect(
        screen.queryByRole("button", { name: "Leave and discard" }),
      ).toBeNull();
      expect(guarded()).toBe(true);
    });
  });
});

describe("TalkForm for an existing talk", () => {
  const talk = {
    id: "talk-1",
    title: "Q3 product pitch",
    description: "Ask for one quarter.",
    type: "pitch" as const,
    audience: "Leadership",
    goals: ["Slow down", "Land the ask"],
    timeLimitMinSec: 240,
    timeLimitMaxSec: 330,
    talkDate: "2026-12-30",
    // Not the type's default.
    hasQa: false,
  };

  beforeEach(() => {
    vi.mocked(updateTalkAction).mockReset().mockResolvedValue({});
    window.history.replaceState(null, "");
    vi.spyOn(window.history, "back").mockImplementation(popEntry);
    vi.spyOn(window.history, "pushState");
    render(
      <WithRouter>
        <NavGuardProvider>
          <TalkForm talk={talk} />
          <GuardedLink href="/talks">Away</GuardedLink>
        </NavGuardProvider>
      </WithRouter>,
    );
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  async function saved() {
    await click("Save changes");
    await waitFor(() => expect(updateTalkAction).toHaveBeenCalledOnce());
    const [id, data] = vi.mocked(updateTalkAction).mock.calls[0]!;
    const parsed = parseTalkForm(data);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    return { id, input: parsed.input };
  }

  it("shows every detail at once", () => {
    expect(document.querySelector("details")).toBeNull();
  });

  it("is filled in, without the script, and saves what it holds", async () => {
    expect(field(/title/i)).toHaveValue("Q3 product pitch");
    expect(field(/minimum/i)).toHaveValue("4:00");
    expect(field("Another goal")).toHaveValue("Land the ask");
    expect(screen.queryByLabelText(/script/i)).not.toBeInTheDocument();

    const { id, input } = await saved();

    const { id: talkId, ...details } = talk;
    expect(id).toBe(talkId);
    expect(input).toMatchObject(details);
  });

  it("asks before leaving only once something has changed", () => {
    expect(guarded()).toBe(false);

    fill(/title/i, "Q4 product pitch");
    expect(guarded()).toBe(true);
    leave();
    expect(question()).toHaveTextContent(/changes will be lost/i);

    fill(/title/i, "Q3 product pitch");
    expect(guarded()).toBe(false);
  });

  it("focuses nothing in the form unless a field was asked for", () => {
    expect(document.body).toHaveFocus();
  });

  it("gives back the talk's own Q&A on choosing its type again", async () => {
    choose("Interview answers");
    expect(qa()).toBeChecked();
    choose("Pitch");

    expect(qa()).not.toBeChecked();
    expect((await saved()).input.hasQa).toBe(false);
  });
});

describe("TalkForm on opening", () => {
  const stored = {
    id: "talk-1",
    title: "Q3 product pitch",
    description: "",
    type: "pitch" as const,
    audience: "",
    goals: ["Slow down"],
    timeLimitMinSec: null,
    timeLimitMaxSec: null,
    talkDate: null,
    hasQa: true,
  };
  const open = (talk: typeof stored) =>
    render(
      <WithRouter>
        <NavGuardProvider>
          <TalkForm talk={talk} />
        </NavGuardProvider>
      </WithRouter>,
    );
  beforeEach(() => window.history.replaceState(null, ""));
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });

  it("is clean when untouched, even if the stored talk no longer passes", () => {
    open({ ...stored, title: "x".repeat(121) });
    expect(guarded()).toBe(false);
  });

  it("is clean when its own goals only come back in another order", () => {
    open({ ...stored, goals: ["Land the ask", "Slow down", "Be funny"] });
    fill(/title/i, "Other");
    fill(/title/i, "Q3 product pitch");
    expect(guarded()).toBe(false);
  });

  it("opens at the audience when asked to", () => {
    window.history.replaceState(null, "", "#audience");
    open(stored);
    expect(field("Audience")).toHaveFocus();
  });
});
