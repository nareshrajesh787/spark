import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readSession } from "@/auth/session";
import AgeRestrictedPage from "./page";

vi.mock("@/account/actions", () => ({ deleteMyAccount: vi.fn() }));
vi.mock("@/auth/auth-client", () => ({ authClient: {} }));
vi.mock("@/auth/session", () => ({ readSession: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

const session = (birthDate: string | null) =>
  vi.mocked(readSession).mockResolvedValue({ user: { birthDate } } as never);

describe("the page for an account under the minimum age", () => {
  beforeEach(() => session("2020-01-01"));

  it("says why, and offers to delete the account or sign out", async () => {
    render(await AgeRestrictedPage());

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Spark is for people 18 and older.",
    );
    expect(
      screen.getByRole("button", { name: "Delete account" }),
    ).toBeEnabled();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });

  // Each goes somewhere that won't send them straight back.
  it.each([
    [
      "signed out",
      () => vi.mocked(readSession).mockResolvedValue(null),
      "/sign-in",
    ],
    ["with no birth date", () => session(null), "/birth-date"],
    ["old enough", () => session("1990-01-01"), "/dashboard"],
  ])("sends a visitor %s elsewhere", async (_name, arrange, path) => {
    arrange();

    await expect(AgeRestrictedPage()).rejects.toThrow(`redirect:${path}`);
  });
});
