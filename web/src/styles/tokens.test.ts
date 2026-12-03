// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (file: string) =>
  readFileSync(new URL(file, import.meta.url), "utf8");

type Theme = "light" | "dark";

const ROLES = [
  "bg",
  "surf",
  "ink",
  "muted",
  "coral",
  "oncoral",
  "block",
  "onblock",
  "line",
  "control",
  "focus",
  "danger",
  "ondanger",
];

function parsePalette(name: string): Record<Theme, Record<string, string>> {
  const palette = {
    light: {} as Record<string, string>,
    dark: {} as Record<string, string>,
  };
  const declaration =
    /--([a-z]+):\s*light-dark\(\s*(#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\s*\)/gi;
  for (const [, role, light, dark] of read(`./palettes/${name}.css`).matchAll(
    declaration,
  )) {
    palette.light[role] = light;
    palette.dark[role] = dark;
  }
  return palette;
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const TEXT_PAIRS = [
  ["ink", "bg"],
  ["ink", "surf"],
  ["muted", "bg"],
  ["muted", "surf"],
  ["oncoral", "coral"],
  ["onblock", "block"],
  ["danger", "bg"],
  ["danger", "surf"],
  ["ondanger", "danger"],
];

// WCAG 1.4.11: control borders and focus rings against what they sit on.
const NON_TEXT_PAIRS = [
  ["control", "bg"],
  ["control", "surf"],
  ["focus", "bg"],
  ["focus", "surf"],
  ["coral", "block"], // the focus ring on colour blocks
];

describe.each(["deep-cobalt", "sage-forest"])("%s palette", (name) => {
  const palette = parsePalette(name);

  it("defines every colour role", () => {
    expect(Object.keys(palette.light).sort()).toEqual([...ROLES].sort());
  });

  describe.each(["light", "dark"] as const)("%s theme", (theme) => {
    it.each(TEXT_PAIRS)("%s text on %s meets 4.5:1", (fg, bg) => {
      expect(
        contrast(palette[theme][fg], palette[theme][bg]),
      ).toBeGreaterThanOrEqual(4.5);
    });

    it.each(NON_TEXT_PAIRS)("%s against %s meets 3:1", (fg, bg) => {
      expect(
        contrast(palette[theme][fg], palette[theme][bg]),
      ).toBeGreaterThanOrEqual(3);
    });
  });
});

describe("tokens.css", () => {
  it("selects exactly one palette", () => {
    expect(read("./tokens.css").match(/@import "\.\/palettes\//g)).toHaveLength(
      1,
    );
  });

  it("is the only route to colour: no hex values outside the palettes", () => {
    for (const file of ["./tokens.css", "../app/globals.css"]) {
      expect(read(file)).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    }
  });
});
