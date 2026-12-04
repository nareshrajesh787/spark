import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Card } from "./Card";

describe("Card", () => {
  it("is a surface by default", () => {
    render(<Card>Takes</Card>);
    expect(screen.getByText("Takes")).toHaveAttribute(
      "data-surface",
      "surface",
    );
  });

  it("marks colour blocks so focus rings and secondary text stay visible", () => {
    render(
      <Card tone="block" className="mt-4" aria-label="Talk">
        Q3 product pitch
      </Card>,
    );
    const card = screen.getByText("Q3 product pitch");
    expect(card).toHaveAttribute("data-surface", "block");
    expect(card).toHaveAttribute("aria-label", "Talk");
    expect(card).toHaveClass("bg-block", "text-onblock", "mt-4");
  });
});
