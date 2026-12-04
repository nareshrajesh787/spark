import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";
import { useNavGuard } from "./nav-guard";
import { testRouter, WithRouter } from "./testing";

vi.mock("next/navigation", () => ({
  useRouter: () => testRouter,
  usePathname: () => "/talks",
}));

function Page() {
  useNavGuard(true, "Lose it?");
  return <main>Page body</main>;
}

const show = () =>
  render(
    <WithRouter>
      <AppShell>
        <Page />
      </AppShell>
    </WithRouter>,
  );

describe("app shell", () => {
  it("surrounds the page with the sidebar, adding no second main", () => {
    show();

    expect(screen.getByRole("navigation", { name: "Main" })).toBeVisible();
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });

  it("lets the page hold the sidebar's links", () => {
    show();

    fireEvent.click(screen.getByRole("link", { name: "Settings" }));

    expect(screen.getByRole("alertdialog")).toHaveAccessibleName("Lose it?");
  });

  // Following the fragment would add a history entry and fire `popstate`, which
  // the recording screen reads as browser Back.
  it("skips to the page without touching history", () => {
    show();
    const skip = screen.getByRole("link", { name: "Skip to main content" });
    const target = document.querySelector(skip.getAttribute("href")!);
    const event = createEvent.click(skip);

    fireEvent(skip, event);

    expect(target).toContainElement(screen.getByRole("main"));
    expect(target).toHaveFocus();
    expect(event.defaultPrevented).toBe(true);
  });

  it("puts the skip link before the sidebar", () => {
    show();

    expect(screen.getAllByRole("link")[0]).toHaveTextContent(
      "Skip to main content",
    );
  });
});
