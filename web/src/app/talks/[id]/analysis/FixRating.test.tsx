import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rateFix } from "@/analysis/ratings-actions";
import { FixRating } from "./FixRating";

vi.mock("@/analysis/ratings-actions", () => ({ rateFix: vi.fn() }));

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) =>
  act(async () => {
    fireEvent.click(button(name));
  });
const pressed = () =>
  ["Helpful", "Not right"].map((name) =>
    button(name).getAttribute("aria-pressed"),
  );

describe("rating a fix", () => {
  beforeEach(() => void vi.mocked(rateFix).mockReset().mockResolvedValue({}));
  afterEach(cleanup);

  const show = (saved?: "helpful" | "not-right") =>
    render(<FixRating takeId="t" index={1} title="Slow down" saved={saved} />);

  it("is a named group with nothing chosen", () => {
    show();

    expect(
      screen.getByRole("group", { name: "Was this right? Slow down" }),
    ).toBeVisible();
    expect(pressed()).toEqual(["false", "false"]);
  });

  it("shows what was saved, and can be changed", async () => {
    show("helpful");
    expect(pressed()).toEqual(["true", "false"]);

    await press("Not right");

    expect(rateFix).toHaveBeenCalledWith("t", 1, "not-right");
    expect(pressed()).toEqual(["false", "true"]);
  });

  it.each([
    ["a refusal", () => Promise.resolve({ error: "No longer there." })],
    ["a failure", () => Promise.reject(new Error("offline"))],
  ])("goes back and says so after %s", async (_, outcome) => {
    vi.mocked(rateFix).mockImplementation(outcome);
    show();

    await press("Helpful");

    expect(pressed()).toEqual(["false", "false"]);
    expect(screen.getByRole("alert")).not.toBeEmptyDOMElement();
  });
});
