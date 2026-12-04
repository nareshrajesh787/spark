import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge } from "./Badge";

describe("Badge", () => {
  it("is an outline pill that takes the surrounding text colour", () => {
    render(<Badge>in 9 days</Badge>);
    expect(screen.getByText("in 9 days")).toHaveClass(
      "rounded-full",
      "border-current",
    );
  });

  it("can be filled with the accent colour", () => {
    render(<Badge tone="accent">Take 3</Badge>);
    expect(screen.getByText("Take 3")).toHaveClass("bg-coral", "text-oncoral");
  });
});
