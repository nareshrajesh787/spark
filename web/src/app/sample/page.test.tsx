import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SamplePage, { metadata } from "./page";

afterEach(() => vi.unstubAllGlobals());

const show = () => render(<SamplePage />);

describe("the sample report page", () => {
  it("says plainly that it is a sample", () => {
    show();
    expect(
      screen.getByRole("heading", { level: 1, name: "Sample report" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveTextContent(
      /made-up talk.*no recording to play/i,
    );
  });

  it("shows the report the product gives", () => {
    show();
    for (const name of [
      "What worked",
      "Your next fixes",
      "Where you are",
      "Delivery",
      "Script coverage",
    ]) {
      expect(screen.getByRole("heading", { name })).toBeInTheDocument();
    }
    expect(screen.getByText("Transcript")).toBeInTheDocument();
  });

  it("names moments without offering to play or rate them", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { container } = show();
    expect(container.querySelector("audio")).toBeNull();
    expect(screen.queryByRole("button", { name: /play|stop/i })).toBeNull();
    expect(screen.queryByText("Was this right?")).toBeNull();
    expect(screen.queryByText(/tap a bar/i)).toBeNull();
    const pace = screen.getByRole("list", { name: "Pace through the take" });
    expect(pace).toHaveTextContent(/words a minute, fast/);
    expect(within(pace).queryByRole("button")).toBeNull();
    expect(container.querySelector("[data-moment]")).toHaveTextContent(
      /^\d:\d\d$/,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("gives a fix's moment from start to end", () => {
    show();
    expect(screen.getAllByText(/^\d:\d\d to \d:\d\d$/)).toHaveLength(2);
  });

  it("leads to sign-up, and home", () => {
    show();
    const ctas = screen.getAllByRole("link", { name: "Create a free account" });
    expect(ctas.length).toBeGreaterThan(0);
    for (const cta of ctas) expect(cta).toHaveAttribute("href", "/sign-up");
    expect(screen.getByRole("link", { name: "spark" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(
      screen.getByRole("link", { name: "Skip to main content" }),
    ).toHaveAttribute("href", "#main");
  });

  it("describes itself to search and shared links", () => {
    expect(metadata.title).toBe("Sample report · Spark");
    expect(metadata.alternates?.canonical).toBe("/sample");
  });
});
