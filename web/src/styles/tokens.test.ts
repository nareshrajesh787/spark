// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (file: string) =>
  readFileSync(new URL(file, import.meta.url), "utf8");

type Theme = "light" | "dark";

const ROLES = [
  "bg",
  "surf",
  "ink",
  "muted",
  "placeholder",
  "coral",
  "oncoral",
  "block",
  "onblock",
  "line",
  "control",
  "focus",
  "danger",
  "ondanger",
  "praise",
  "caution",
  "slip",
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
  ["placeholder", "surf"], // field backgrounds, on any surface
  ["oncoral", "coral"],
  ["onblock", "block"],
  ["danger", "bg"],
  ["danger", "surf"],
  ["ondanger", "danger"],
  ["ink", "praise"],
  ["ink", "caution"],
  ["ink", "slip"],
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

  const rules = (selector: string) => {
    const css = read("./tokens.css");
    const start = css.indexOf(`\n${selector} {`);
    expect(start).toBeGreaterThanOrEqual(0);
    return css.slice(start, css.indexOf("}", start));
  };

  it("sets the secondary button colours per surface", () => {
    const surface = rules(':root,\n[data-theme],\n[data-surface="surface"]');
    expect(surface).toContain("--secondary: var(--block)");
    expect(surface).toContain("--onsecondary: var(--onblock)");
    const block = rules('[data-surface="block"]');
    expect(block).toContain("--secondary: var(--surf)");
    expect(block).toContain("--onsecondary: var(--ink)");
  });

  it("keeps field placeholders clear of the colour-block overrides", () => {
    expect(rules('[data-surface="block"]')).not.toContain("--placeholder");
    expect(read("../app/globals.css")).toMatch(
      /\.field-control::placeholder\s*\{\s*color: var\(--placeholder\);/,
    );
  });
});

describe("source files", () => {
  const src = fileURLToPath(new URL("../", import.meta.url));
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
    (file) => /\.(css|tsx)$/.test(file) && !file.startsWith("styles/palettes/"),
  );

  it("are all scanned", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "app/globals.css",
        "app/layout.tsx",
        "components/ui/Button.tsx",
        "styles/tokens.css",
      ]),
    );
  });

  it("take colour only from tokens: no hex values outside the palettes", () => {
    const offenders = files.filter((file) =>
      /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i.test(read(`../${file}`)),
    );
    expect(offenders).toEqual([]);
  });
});
