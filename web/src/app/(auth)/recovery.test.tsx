import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ForgotPasswordForm } from "./forgot-password/ForgotPasswordForm";
import { ResetPasswordForm } from "./reset-password/ResetPasswordForm";

const client = vi.hoisted(() => ({
  requestPasswordReset: vi.fn(),
  resetPassword: vi.fn(),
}));

vi.mock("@/auth/auth-client", () => ({ authClient: client }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe("password recovery forms", () => {
  afterEach(() => {
    cleanup();
    vi.resetAllMocks();
  });

  const reset = () => {
    render(<ResetPasswordForm token="t" />);
    fireEvent.submit(screen.getByRole("form", { name: "Set your password" }));
  };

  it("moves focus to the answer once a link is asked for", async () => {
    client.requestPasswordReset.mockResolvedValue({ error: null });
    render(<ForgotPasswordForm />);

    fireEvent.submit(screen.getByRole("form", { name: "Reset your password" }));

    await waitFor(() =>
      expect(screen.getByRole("status").parentElement).toHaveFocus(),
    );
  });

  it("says a spent link has expired, and takes the form away", async () => {
    client.resetPassword.mockResolvedValue({
      error: { code: "INVALID_TOKEN", message: "Invalid token" },
    });
    reset();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("expired or was already used");
    expect(alert.parentElement).toHaveFocus();
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("ties any other refusal to the password", async () => {
    client.resetPassword.mockResolvedValue({
      error: { code: "PASSWORD_TOO_SHORT", message: "Password too short" },
    });
    reset();

    await screen.findByRole("alert");
    const input = screen.getByLabelText("New password");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(/Password too short/);
  });
});
