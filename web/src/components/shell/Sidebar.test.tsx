import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NavGuardProvider, useNavGuard } from "./nav-guard";
import { Sidebar } from "./Sidebar";
import { testRouter, WithRouter } from "./testing";

const location = vi.hoisted(() => ({ pathname: "/dashboard" }));
const signOut = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock("@/auth/auth-client", () => ({ authClient: { signOut } }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ ...testRouter, refresh: vi.fn() }),
  usePathname: () => location.pathname,
}));

function Holder() {
  useNavGuard(true, "Lose it?");
  return null;
}

const show = (pathname: string, held = false) => {
  location.pathname = pathname;
  return render(
    <WithRouter>
      <NavGuardProvider>
        {held && <Holder />}
        <Sidebar />
      </NavGuardProvider>
    </WithRouter>,
  );
};
const nav = () => screen.getByRole("navigation", { name: "Main" });

describe("sidebar", () => {
  beforeEach(() => {
    testRouter.push.mockReset();
    signOut.mockClear();
  });

  it("signs out and goes to sign-in", async () => {
    show("/dashboard");

    await act(async () => {
      fireEvent.click(within(nav()).getByRole("button", { name: "Sign out" }));
    });

    expect(signOut).toHaveBeenCalledOnce();
    expect(testRouter.push).toHaveBeenCalledWith("/sign-in");
  });

  it("doesn't sign out over unsaved work", async () => {
    show("/dashboard", true);

    await act(async () => {
      fireEvent.click(within(nav()).getByRole("button", { name: "Sign out" }));
    });

    expect(signOut).not.toHaveBeenCalled();
    expect(within(nav()).getByRole("alert")).toHaveTextContent(
      "Save or discard your work before signing out.",
    );
  });

  it("links the dashboard, talks, settings and a new talk", () => {
    show("/dashboard");

    expect(
      within(nav())
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["Dashboard", "/dashboard"],
      ["Talks", "/talks"],
      ["Progress", "/progress"],
      ["Settings", "/settings"],
      ["New talk", "/talks/new"],
    ]);
    expect(nav()).toHaveTextContent("spark");
  });

  it.each([
    ["/dashboard", "Dashboard"],
    ["/talks", "Talks"],
    ["/talks/new", "Talks"],
    ["/talks/abc", "Talks"],
    ["/settings", "Settings"],
  ])("marks the current page on %s", (pathname, name) => {
    show(pathname);

    const current = within(nav())
      .getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page");
    expect(current.map((link) => link.textContent)).toEqual([name]);
  });

  it.each(["Practice"])(
    "shows %s as coming soon, with nothing to follow or focus",
    (name) => {
      show("/dashboard");

      const item = within(nav()).getByText(name).closest("li")!;
      expect(item).toHaveTextContent(`${name} soon`);
      expect(item.querySelector("a, button, [tabindex]")).toBeNull();
      expect(item).not.toHaveAttribute("tabindex");
    },
  );

  it.each(["Dashboard", "Talks", "Settings", "New talk"])(
    "asks before %s leaves something unsaved",
    (name) => {
      show("/talks/abc", true);

      fireEvent.click(screen.getByRole("link", { name }));

      expect(screen.getByRole("alertdialog")).toHaveAccessibleName("Lose it?");
      expect(testRouter.push).not.toHaveBeenCalled();
    },
  );
});
