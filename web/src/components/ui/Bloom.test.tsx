import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Bloom, bloomRays } from "./Bloom";

const lengths = (rays: ReturnType<typeof bloomRays>) =>
  rays.map((ray) => ray.to - ray.from);

describe("bloomRays", () => {
  it("draws the mark with 12 to 16 rays of uneven length", () => {
    const rays = bloomRays("mark");
    expect(rays.length).toBeGreaterThanOrEqual(12);
    expect(rays.length).toBeLessThanOrEqual(16);
    expect(new Set(lengths(rays)).size).toBeGreaterThan(3);
  });

  it("draws the detailed form with 60 rays that reach out with the voice", () => {
    expect(bloomRays("detail")).toHaveLength(60);
    const total = (level: number) =>
      lengths(bloomRays("detail", level)).reduce((a, b) => a + b);
    expect(total(0.5)).toBeGreaterThan(total(0));
  });
});

describe("Bloom", () => {
  const draw = (ui: React.ReactElement) =>
    render(ui).container.querySelector("svg")!;

  it.each(["mark", "detail"] as const)(
    "draws a hidden %s: a disc ringed by rounded rays",
    (weight) => {
      const svg = draw(<Bloom weight={weight} />);
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(svg.querySelectorAll("circle")).toHaveLength(1);
      expect(svg.querySelectorAll("line")).toHaveLength(
        bloomRays(weight).length,
      );
      expect(svg.querySelector("g")).toHaveAttribute("stroke-linecap", "round");
    },
  );

  it("is coral rays around a disc the surface colours", () => {
    const svg = draw(<Bloom weight="mark" />);
    expect(svg.querySelector("g")).toHaveClass("stroke-coral");
    expect(svg.querySelector("circle")).toHaveClass("fill-(--bloom-disc)");
  });

  it("can take the colour of the text around it, for a coral button", () => {
    const svg = draw(<Bloom weight="mark" tone="current" />);
    expect(svg.querySelector("g")).toHaveAttribute("stroke", "currentColor");
    expect(svg.querySelector("circle")).toHaveAttribute("fill", "currentColor");
  });
});
