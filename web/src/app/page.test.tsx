import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Home, { metadata } from "./page";

const show = () => render(<Home />);
const region = (name: string) => screen.getByRole("region", { name });

describe("the landing page", () => {
  it("opens on the promise and the way in", () => {
    show();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Hear what your audience hears.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Record your talk. Spark marks the filler, the rushed line and the pause that worked, then tells you what to fix first.",
      ),
    ).toBeInTheDocument();
    const ctas = screen.getAllByRole("link", { name: "Create a free account" });
    expect(ctas).toHaveLength(2); // the hero and the close
    for (const cta of ctas) {
      expect(cta).toHaveAttribute("href", "/sign-up");
      expect(cta.querySelector("svg")).toBeNull(); // plain, by choice
    }
  });

  it("offers a sample report before any account", () => {
    show();
    expect(
      screen.getByRole("link", { name: "See a sample report" }),
    ).toHaveAttribute("href", "/sample");
  });

  it("has a navigation to its sections and to sign-in", () => {
    const { container } = show();
    const nav = within(screen.getByRole("navigation", { name: "Main" }));
    for (const [name, href] of [
      ["How it works", "#how-it-works"],
      ["Privacy", "#privacy"],
      ["Sign in", "/sign-in"],
    ]) {
      expect(nav.getByRole("link", { name })).toHaveAttribute("href", href);
    }
    for (const id of ["how-it-works", "privacy", "main"]) {
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }
    expect(
      screen.getByRole("link", { name: "Skip to main content" }),
    ).toHaveAttribute("href", "#main");
  });

  it("gives the three steps in order", () => {
    show();
    const steps = within(region("How it works")).getAllByRole("heading", {
      level: 3,
    });
    expect(steps.map((step) => step.textContent)).toEqual([
      "Set up your talk",
      "Record a take",
      "Fix what matters first",
    ]);
  });

  it("marks everyday practice as not built yet", () => {
    show();
    const practice = screen.getByRole("article", { name: "Everyday practice" });
    expect(practice).toHaveTextContent("Coming soon");
    expect(practice).toHaveTextContent("not built yet");
    expect(
      screen.getByRole("article", { name: "Talk preparation" }),
    ).not.toHaveTextContent("Coming soon");
  });

  it("says plainly what happens to a recording", () => {
    show();
    const privacy = region("Your recordings stay yours");
    for (const fact of [
      /private to you/,
      /delete/i,
      /never used to train AI/,
      /AssemblyAI/,
      /Google/,
      /18 and over/,
    ]) {
      expect(privacy).toHaveTextContent(fact);
    }
  });

  it("closes with the large bloom and links the source", () => {
    const { container } = show();
    expect(
      container.querySelectorAll('svg[data-bloom="detail"] line'),
    ).toHaveLength(60);
    expect(
      within(screen.getByRole("contentinfo")).getByRole("link", {
        name: "Spark on GitHub",
      }),
    ).toHaveAttribute("href", "https://github.com/nareshrajesh787/spark");
  });

  it("describes itself to search and shared links", () => {
    expect(metadata.title).toBe("Spark · AI speaking coach");
    expect(String(metadata.description).length).toBeGreaterThan(60);
    expect(metadata.alternates?.canonical).toBe("/");
    expect(metadata.openGraph).toMatchObject({ url: "/", siteName: "Spark" });
  });
});
