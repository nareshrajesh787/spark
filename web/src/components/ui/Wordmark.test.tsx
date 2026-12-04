import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { bloomRays } from "./Bloom";
import { Wordmark } from "./Wordmark";

it("sets the bloom mark beside the name", () => {
  const { container } = render(<Wordmark />);
  expect(screen.getByText("spark")).toBeInTheDocument();
  expect(container.querySelectorAll("svg line")).toHaveLength(
    bloomRays("mark").length,
  );
});
