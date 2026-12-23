import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ForgotPasswordForm } from "@/app/(auth)/forgot-password/ForgotPasswordForm";
import { ResetPasswordForm } from "@/app/(auth)/reset-password/ResetPasswordForm";
import { SignInForm } from "@/app/(auth)/sign-in/SignInForm";
import { VerifyEmailNotice } from "./VerifyEmailNotice";

const client = vi.hoisted(() => ({
  requestPasswordReset: vi.fn(),
  resetPassword: vi.fn(),
  sendVerificationEmail: vi.fn(),
  signIn: { email: vi.fn() },
}));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("@/auth/auth-client", () => ({ authClient: client }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("the email screens", () => {
  beforeEach(() => {
    for (const call of [
      client.requestPasswordReset,
      client.resetPassword,
      client.sendVerificationEmail,
    ]) {
      call.mockReset().mockResolvedValue({ error: null });
    }
  });
  afterEach(cleanup);

  it("offers a reset from sign-in only when mail is set up", () => {
    const { rerender } = render(<SignInForm />);
    expect(screen.queryByRole("link", { name: "Forgot password?" })).toBeNull();

    rerender(<SignInForm canReset />);
    expect(
      screen.getByRole("link", { name: "Forgot password?" }),
    ).toHaveAttribute("href", "/forgot-password");
  });

  it("says the same whether or not the account exists", async () => {
    render(<ForgotPasswordForm />);
    type("Email", "sam@example.test");
    await press("Send a reset link");

    expect(client.requestPasswordReset).toHaveBeenCalledWith({
      email: "sam@example.test",
      redirectTo: "/reset-password",
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "If there is an account",
    );
  });

  it("saves a new password, then goes to sign-in", async () => {
    render(<ResetPasswordForm token="abc" />);
    type("New password", "a-new-long-password");
    await press("Save new password");

    expect(client.resetPassword).toHaveBeenCalledWith({
      token: "abc",
      newPassword: "a-new-long-password",
    });
    expect(router.push).toHaveBeenCalledWith("/sign-in?reset=done");
  });

  it("sends the verification link and says so", async () => {
    render(<VerifyEmailNotice address="sam@example.test" required />);
    await press("Send the link");

    expect(client.sendVerificationEmail).toHaveBeenCalledWith({
      email: "sam@example.test",
    });
    expect(screen.getByRole("status")).toHaveTextContent("Link sent");
  });

  it("says to wait after too many tries", async () => {
    client.sendVerificationEmail.mockResolvedValue({ error: { status: 429 } });
    render(<VerifyEmailNotice address="sam@example.test" required={false} />);
    await press("Send the link");

    expect(screen.getByRole("status")).toHaveTextContent("Too many tries");
  });
});
