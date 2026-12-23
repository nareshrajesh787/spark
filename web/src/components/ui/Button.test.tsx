import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./Button";

describe("Button", () => {
  it("shows loading, ignores presses and stays focusable", () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Save take
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save take" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute("aria-busy", "true");
    button.focus();
    expect(button).toHaveFocus();
    expect(button.querySelector("[data-spinner]")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("does not send its form while loading", () => {
    const onSubmit = vi.fn((event) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" loading>
          Sign in
        </Button>
      </form>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("is enabled, with no spinner, when not loading", () => {
    render(<Button>Save take</Button>);
    const button = screen.getByRole("button", { name: "Save take" });
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute("aria-busy");
    expect(button.querySelector("[data-spinner]")).toBeNull();
  });

  it("stays disabled when disabled without loading", () => {
    render(<Button disabled>Save take</Button>);
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("defaults to a medium primary button and accepts other variants", () => {
    render(
      <>
        <Button>One</Button>
        <Button variant="danger" size="lg" className="w-full" type="submit">
          Two
        </Button>
      </>,
    );
    const one = screen.getByRole("button", { name: "One" });
    expect(one).toHaveAttribute("data-variant", "primary");
    expect(one).toHaveAttribute("data-size", "md");
    const two = screen.getByRole("button", { name: "Two" });
    expect(two).toHaveAttribute("data-variant", "danger");
    expect(two).toHaveAttribute("data-size", "lg");
    expect(two).toHaveAttribute("type", "submit");
    expect(two).toHaveClass("w-full", "bg-danger");
  });

  it.each([
    ["primary", "font-bold"],
    ["secondary", "font-semibold"],
    ["ghost", "font-semibold"],
    ["danger", "font-semibold"],
  ] as const)("gives %s exactly one font weight: %s", (variant, weight) => {
    render(<Button variant={variant}>Record</Button>);
    const weights = [...screen.getByRole("button").classList].filter((name) =>
      /^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/.test(
        name,
      ),
    );
    expect(weights).toEqual([weight]);
  });

  it("takes the secondary fill from the nearest surface, not any ancestor", () => {
    render(<Button variant="secondary">Edit</Button>);
    const button = screen.getByRole("button");
    expect(button).toHaveClass("bg-secondary", "text-onsecondary");
    expect(button.className).not.toContain("in-data-");
  });

  it("tints a ghost button on hover", () => {
    render(<Button variant="ghost">Leave</Button>);
    expect(screen.getByRole("button")).toHaveClass(
      "enabled:hover:bg-current/15",
    );
  });
});
