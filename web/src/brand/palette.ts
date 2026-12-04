// Colours for the images drawn outside the stylesheet (icons, the shared-link
// preview). Read from the palette `tokens.css` selects, so switching the
// palette recolours these too.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

type Colours = Record<string, string>;
export type Palette = { light: Colours; dark: Colours };

const DECLARATION =
  /--([a-z]+):\s*light-dark\(\s*(#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\s*\)/gi;

export async function activePalette(): Promise<Palette> {
  const styles = join(process.cwd(), "src/styles");
  const tokens = await readFile(join(styles, "tokens.css"), "utf8");
  const file = tokens.match(/@import "\.\/(palettes\/[a-z-]+\.css)"/)?.[1];
  if (!file) throw new Error("tokens.css selects no palette");
  const css = await readFile(join(styles, file), "utf8");
  const palette: Palette = { light: {}, dark: {} };
  for (const [, role, light, dark] of css.matchAll(DECLARATION)) {
    palette.light[role] = light;
    palette.dark[role] = dark;
  }
  return palette;
}
