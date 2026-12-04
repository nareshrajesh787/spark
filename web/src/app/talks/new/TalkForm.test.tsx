import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GuardedLink, NavGuardProvider } from "@/components/shell/nav-guard";
import { testRouter, WithRouter } from "@/components/shell/testing";
import { createTalkAction } from "@/talks/actions";
import { parseTalkForm } from "@/talks/form";
import { TalkForm } from "./TalkForm";

vi.mock("@/talks/actions", () => ({ createTalkAction: vi.fn() }));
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
    render(
      <WithRouter>
        <NavGuardProvider>
          <TalkForm />
          <GuardedLink href="/talks">Away</GuardedLink>
        </NavGuardProvider>
      </WithRouter>,
    );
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
});
