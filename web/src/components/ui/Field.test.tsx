import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Field } from "./Field";

describe("Field", () => {
  it("associates label with input", () => {
    render(
      <Field label="Email">
        <input type="email" />
      </Field>,
    );
    expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
  });

  it("shows error text and sets aria-invalid", () => {
    render(
      <Field label="Email" error="Enter an email address.">
        <input />
      </Field>,
    );
    const input = screen.getByLabelText("Email");
    expect(screen.getByText("Enter an email address.")).toBeVisible();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Enter an email address.");
  });

  it("announces its error", () => {
    render(
      <Field label="Email" error="Enter an email address.">
        <input />
      </Field>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter an email address.",
    );
  });

  it("is not invalid without an error, and describes the input with the hint", () => {
    render(
      <Field label="Password" hint="At least 8 characters.">
        <input type="password" />
      </Field>,
    );
    const input = screen.getByLabelText("Password");
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).toHaveAccessibleDescription("At least 8 characters.");
  });

  it("keeps the input's own id, class and description", () => {
    render(
      <>
        <p id="outside">Only you can see this.</p>
        <Field label="Notes" hint="Optional." error="Too long.">
          <textarea
            id="notes"
            className="min-h-32"
            aria-describedby="outside"
          />
        </Field>
      </>,
    );
    const input = screen.getByLabelText("Notes");
    expect(input).toHaveAttribute("id", "notes");
    expect(input).toHaveClass("min-h-32", "field-control");
    expect(input).toHaveAccessibleDescription(
      "Only you can see this. Optional. Too long.",
    );
  });

  it("gives separate fields separate ids", () => {
    render(
      <>
        <Field label="First">
          <input />
        </Field>
        <Field label="Second">
          <select />
        </Field>
      </>,
    );
    expect(screen.getByLabelText("First").id).not.toBe(
      screen.getByLabelText("Second").id,
    );
  });
});
