import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PageHeading } from "./PageHeading";

describe("PageHeading", () => {
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, "", "/");
  });
  const heading = () => screen.getByRole("heading", { level: 1 });

  it("takes focus as the page opens", () => {
    render(<PageHeading>Edit details</PageHeading>);
    expect(heading()).toHaveFocus();
  });

  it("leaves focus for a field the address asks for", () => {
    window.history.replaceState(null, "", "#audience");
    render(<PageHeading>Edit details</PageHeading>);
    expect(heading()).not.toHaveFocus();
  });
});
