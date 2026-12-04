import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readSession } from "@/auth/session";
import BirthDatePage from "./page";

vi.mock("./actions", () => ({ saveBirthDate: vi.fn() }));
vi.mock("@/auth/session", () => ({ readSession: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

const open = (searchParams: Record<string, string> = {}) =>
  BirthDatePage({
    params: Promise.resolve({}),
    searchParams: Promise.resolve(searchParams),
  } as never);
const session = (birthDate: string | null) =>
  vi.mocked(readSession).mockResolvedValue({ user: { birthDate } } as never);

describe("date of birth page", () => {
  beforeEach(() => {
    session(null);
  });

  it("asks for the date", async () => {
    render(await open());

    expect(screen.getByLabelText("Date of birth")).toBeRequired();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText("Date of birth")).toHaveAccessibleDescription(
      "Spark is for people 18 and older. We ask once.",
    );
  });

  it("moves to the field and announces a refused date", async () => {
    render(await open({ error: "invalid" }));
    const input = screen.getByLabelText("Date of birth");

    expect(input).toHaveFocus();
    expect(input).toBeInvalid();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter a valid date of birth.",
    );
  });

  it.each([
    [
      "signed out",
      () => vi.mocked(readSession).mockResolvedValue(null),
      "/sign-in",
    ],
    ["already checked", () => session("2000-01-01"), "/dashboard"],
  ])("sends a visitor %s elsewhere", async (_name, arrange, path) => {
    arrange();

    await expect(open()).rejects.toThrow(`redirect:${path}`);
  });
});
