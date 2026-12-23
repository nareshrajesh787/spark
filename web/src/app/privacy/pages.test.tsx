import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TermsPage from "../terms/page";
import PrivacyPage from "./page";

vi.mock("next/server", () => ({ connection: async () => {} }));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe.each([
  ["Privacy", PrivacyPage],
  ["Terms", TermsPage],
])("the %s page", (title, Page) => {
  it("gives the contact address when one is set", async () => {
    vi.stubEnv("CONTACT_EMAIL", "hello@example.test");
    render(await Page());

    expect(
      screen.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "hello@example.test" }),
    ).toHaveAttribute("href", "mailto:hello@example.test");
  });

  it("says contact details are coming when none is set", async () => {
    vi.stubEnv("CONTACT_EMAIL", "");
    render(await Page());

    expect(screen.getByText("Contact details are coming.")).toBeVisible();
    expect(document.body.textContent).not.toMatch(/draft|lawyer|@/i);
  });

  it("says the coach is AI and Spark is for adults", async () => {
    render(await Page());

    expect(document.body.textContent).toMatch(/18 or older|18 and older/);
    expect(document.body.textContent).toMatch(/not a substitute for a human/);
  });
});
