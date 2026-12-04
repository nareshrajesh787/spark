// @vitest-environment node
import { describe, expect, it } from "vitest";
import { activePalette } from "./palette";
import { markSvg } from "./mark-svg";
import { bloomRays } from "@/components/ui/Bloom";

describe("activePalette", () => {
  it("reads the palette that tokens.css imports", async () => {
    const palette = await activePalette();
    for (const theme of [palette.light, palette.dark]) {
      for (const role of ["bg", "ink", "block", "coral", "onblock"]) {
        expect(theme[role]).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
    expect(palette.light.bg).not.toBe(palette.dark.bg);
  });
});

describe("markSvg", () => {
  it("is the same mark, following the system theme", async () => {
    const palette = await activePalette();
    const svg = markSvg(palette);
    expect(svg.match(/<line /g)).toHaveLength(bloomRays("mark").length);
    expect(svg).toContain(palette.light.block);
    expect(svg).toContain("prefers-color-scheme: dark");
    expect(svg).toContain(palette.dark.coral);
  });
});
