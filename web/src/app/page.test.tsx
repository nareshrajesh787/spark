import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import Home from "./page";

test("renders the Spark name", () => {
  render(<Home />);
  expect(screen.getByText(/spark/i)).toBeInTheDocument();
});
