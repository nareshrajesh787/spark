import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteMyAccount } from "@/account/actions";
import { requireUser } from "@/auth/session";
import SettingsPage from "./page";

vi.mock("@/account/actions", () => ({ deleteMyAccount: vi.fn() }));
vi.mock("@/auth/session", () => ({ requireUser: vi.fn() }));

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
