import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteMyAccount } from "@/account/actions";
import { requireUser } from "@/auth/session";
import SettingsPage from "./page";

vi.mock("@/account/actions", () => ({ deleteMyAccount: vi.fn() }));
vi.mock("@/auth/session", () => ({ requireUser: vi.fn() }));
const auth = vi.hoisted(() => ({ signOut: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("@/auth/auth-client", () => ({ authClient: auth }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const confirmation = () => screen.getByLabelText("Type “delete” to confirm");
const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: "Delete account" }));

describe("settings page", () => {
  beforeEach(() => {
    vi.mocked(requireUser).mockResolvedValue({
      id: "u1",
      name: "Sam",
      email: "sam@example.test",
    });
    vi.mocked(deleteMyAccount).mockReset().mockResolvedValue({});
  });

  const show = async () => render(await SettingsPage());

  it("requires a signed-in user", async () => {
    vi.mocked(requireUser).mockRejectedValue(new Error("redirect:/sign-in"));

    await expect(SettingsPage()).rejects.toThrow("redirect:/sign-in");
  });

  it("shows the account and explains privacy and deletion", async () => {
    await show();

    expect(screen.getByText("Sam")).toBeVisible();
    expect(screen.getByText("sam@example.test")).toBeVisible();
    expect(
      screen.getByText(
        "Your recordings are private to you and never used to train AI. You can delete them anytime.",
      ),
    ).toBeVisible();
    expect(screen.getByText(/can’t be undone/)).toBeVisible();
  });

  it("says where analysis sends recordings, once it is on", async () => {
    vi.stubEnv("ANALYSIS_ENABLED", "true");
    await show();
    vi.unstubAllEnvs();

    expect(
      screen.getByText(/audio goes to AssemblyAI.*Google.*Neither trains/),
    ).toBeVisible();
  });

  it("signs out to the sign-in page", async () => {
    auth.signOut.mockResolvedValue({ error: null });
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/sign-in"));
    expect(auth.signOut).toHaveBeenCalledOnce();
  });

  it.each([
    ["returned", () => auth.signOut.mockResolvedValue({ error: {} })],
    ["thrown", () => auth.signOut.mockRejectedValue(new Error("offline"))],
  ])("stays and says so after a %s failure", async (_, arrange) => {
    router.push.mockReset();
    arrange();
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /couldn’t sign you out/i,
    );
    expect(router.push).not.toHaveBeenCalled();
  });

  it("sends what was typed to the server", async () => {
    await show();
    fireEvent.change(confirmation(), { target: { value: "delete" } });
    submit();

    await waitFor(() => expect(deleteMyAccount).toHaveBeenCalledOnce());
    const data = vi.mocked(deleteMyAccount).mock.calls[0]![1];
    expect(data.get("confirmation")).toBe("delete");
  });

  it("marks and focuses the field when the server refuses it", async () => {
    vi.mocked(deleteMyAccount).mockResolvedValue({
      confirmationError: "Type “delete” to confirm.",
    });
    await show();
    fireEvent.change(confirmation(), { target: { value: "nope" } });
    submit();

    await waitFor(() => expect(confirmation()).toBeInvalid());
    expect(confirmation()).toHaveAccessibleDescription(
      "Type “delete” to confirm.",
    );
    expect(confirmation()).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Type “delete” to confirm.",
    );
  });

  it("announces a failed deletion", async () => {
    vi.mocked(deleteMyAccount).mockResolvedValue({ error: "Not yet." });
    await show();
    fireEvent.change(confirmation(), { target: { value: "delete" } });
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent("Not yet.");
  });
});
