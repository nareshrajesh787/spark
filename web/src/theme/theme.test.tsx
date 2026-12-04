import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { THEME_SCRIPT } from "./theme";
import { ThemeSetting } from "./ThemeSetting";

const chosen = () => document.documentElement.dataset.theme;
const choice = (name: string) => screen.getByRole("radio", { name });

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe("the appearance setting", () => {
  it("follows the device until told otherwise", () => {
    render(<ThemeSetting />);

    expect(choice("Match device")).toBeChecked();
    expect(chosen()).toBeUndefined();
  });

  it("applies a choice, remembers it, and can go back to the device", () => {
    render(<ThemeSetting />);

    fireEvent.click(choice("Light"));
    expect(chosen()).toBe("light");
    cleanup();
    render(<ThemeSetting />);
    expect(choice("Light")).toBeChecked();

    fireEvent.click(choice("Match device"));
    expect(chosen()).toBeUndefined();
    expect(window.localStorage.length).toBe(0);
  });

  it("is restored before the page is painted", () => {
    window.localStorage.setItem("spark.theme", "dark");

    new Function(THEME_SCRIPT)();

    expect(chosen()).toBe("dark");
  });
});
