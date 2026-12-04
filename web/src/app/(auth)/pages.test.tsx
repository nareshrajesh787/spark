import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SignInPage from "./sign-in/page";
import SignUpPage from "./sign-up/page";

const client = vi.hoisted(() => ({
  signUp: { email: vi.fn() },
  signIn: { email: vi.fn(), social: vi.fn() },
}));

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock("@/auth/auth-client", () => ({ authClient: client }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/server", () => ({ connection: async () => {} }));

const UNDERAGE = "Spark is for people 13 and older.";

type Page = typeof SignInPage | typeof SignUpPage;

const pages = [
  ["sign-in", SignInPage],
  ["sign-up", SignUpPage],
] as const;

const show = async (Page: Page, searchParams: Record<string, string> = {}) =>
  render(
    await (Page as typeof SignUpPage)({
      params: Promise.resolve({}),
      searchParams: Promise.resolve(searchParams),
    } as never),
  );

const configureGoogle = () => {
  vi.stubEnv("GOOGLE_CLIENT_ID", "id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
};

describe("auth pages", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetAllMocks();
  });

  it.each(pages)(
    "%s puts the brand line beside its one main",
    async (_, Page) => {
      await show(Page);

      const line = screen.getByText("Practise out loud. Walk in ready.");
      expect(screen.getByRole("main")).not.toContainElement(line);
      expect(screen.getByRole("main")).toContainElement(
        screen.getByRole("heading", { level: 1 }),
      );
    },
  );

  it.each(pages)("%s hides Google without credentials", async (_name, Page) => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    await show(Page);

    expect(screen.queryByRole("button", { name: /google/i })).toBeNull();
  });

  it.each(pages)("%s offers Google when configured", async (_name, Page) => {
    configureGoogle();
    client.signIn.social.mockResolvedValue({ error: null });
    await show(Page);

    fireEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );

    expect(client.signIn.social).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "/dashboard",
      errorCallbackURL: "/sign-in",
    });
  });

  it("sign-up sends the date of birth and shows the server's refusal", async () => {
    client.signUp.email.mockResolvedValue({ error: { message: UNDERAGE } });
    await show(SignUpPage);
    const fill = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });

    fill("Name", "Sam");
    fill("Email", "sam@example.test");
    fill("Password", "correct-horse-battery");
    fill("Date of birth", "2020-01-01");
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(UNDERAGE),
    );
    expect(client.signUp.email).toHaveBeenCalledWith({
      name: "Sam",
      email: "sam@example.test",
      password: "correct-horse-battery",
      birthDate: "2020-01-01",
    });
  });

  it.each([
    ["Date of birth", UNDERAGE],
    ["Date of birth", "Enter a valid date of birth."],
    ["Email", "User already exists. Use another email."],
    ["Password", "Password too short"],
    ["Name", "Name can't contain control characters."],
  ])("moves to the %s field when it is refused", async (label, message) => {
    client.signUp.email.mockResolvedValue({ error: { message } });
    await show(SignUpPage);

    fireEvent.submit(screen.getByRole("form", { name: "Sign up" }));

    const input = screen.getByLabelText(label);
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(new RegExp(message));
    expect(screen.getByRole("alert")).toHaveTextContent(message);
  });

  it("sign-up explains why an under-13 Google account was removed", async () => {
    await show(SignUpPage, { error: "underage" });

    expect(screen.getByRole("alert")).toHaveTextContent(UNDERAGE);
  });

  it("sign-in moves to the password after a refusal", async () => {
    client.signIn.email.mockResolvedValue({
      error: { message: "Invalid email or password" },
    });
    await show(SignInPage);

    fireEvent.submit(screen.getByRole("form", { name: "Sign in" }));

    await waitFor(() =>
      expect(screen.getByLabelText("Password")).toHaveFocus(),
    );
  });

  it("sign-in confirms that an account was deleted", async () => {
    await show(SignInPage, { deleted: "account" });

    expect(screen.getByRole("status")).toHaveTextContent(
      "Your account and recordings have been deleted.",
    );
  });

  it("sign-in says nothing about deletion otherwise", async () => {
    await show(SignInPage);

    expect(screen.queryByRole("status")).toBeNull();
  });

  it("goes to the dashboard after signing up", async () => {
    client.signUp.email.mockResolvedValue({ error: null });
    await show(SignUpPage);

    fireEvent.submit(screen.getByRole("form", { name: "Sign up" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard"));
  });

  it("sign-in shows a refused password", async () => {
    client.signIn.email.mockResolvedValue({
      error: { message: "Invalid email or password" },
    });
    await show(SignInPage);

    fireEvent.submit(screen.getByRole("form", { name: "Sign in" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Invalid email or password",
      ),
    );
  });

  it.each(pages)(
    "%s doesn't stay stuck when the request throws",
    async (name, Page) => {
      client.signUp.email.mockRejectedValue(new TypeError("offline"));
      client.signIn.email.mockRejectedValue(new TypeError("offline"));
      await show(Page);
      const label = name === "sign-up" ? "Sign up" : "Sign in";
      const submit = name === "sign-up" ? "Create account" : "Sign in";

      fireEvent.submit(screen.getByRole("form", { name: label }));

      await waitFor(() =>
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Something went wrong. Try again.",
        ),
      );
      expect(screen.getByRole("button", { name: submit })).toBeEnabled();
    },
  );

  it.each([
    [
      "returned",
      () =>
        client.signIn.social.mockResolvedValue({
          error: { message: "Too many requests. Please try again later." },
        }),
      "Too many requests. Please try again later.",
    ],
    [
      "thrown",
      () => client.signIn.social.mockRejectedValue(new TypeError("offline")),
      "Something went wrong. Try again.",
    ],
  ])("shows a %s Google sign-in error", async (_kind, arrange, message) => {
    configureGoogle();
    arrange();
    await show(SignInPage);

    fireEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(message),
    );
  });
});
