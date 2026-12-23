// Automated WCAG 2.1 A and AA checks of one screen, in both themes.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, isWide } from "./support";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

/**
 * Checks what the page shows now. Failures are soft, so that one run reports
 * every screen. Also: nothing scrolls sideways, and on a phone no field is small
 * enough for iOS to zoom into.
 */
export async function checkScreen(page: Page, screen: string) {
  await expect.soft(page, `${screen}: page title`).toHaveTitle(/\S/);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    // Nothing caught part of the way through arriving or changing theme.
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getTiming().iterations !== Infinity)
          .map((a) => a.finished.catch(() => {})),
      ),
    );
    const { violations } = await new AxeBuilder({ page })
      .withTags(TAGS)
      // The development server's own button.
      .exclude("nextjs-portal")
      // The pace chart's bars show two figures, not a label: their names say
      // both in a sentence.
      .exclude('[aria-label="Pace through the take"]')
      .analyze();
    const found = violations.flatMap((v) =>
      v.nodes.map(
        (n) => `${v.id}: ${n.target.join(" ")} | ${n.failureSummary}`,
      ),
    );
    expect.soft(found, `${screen} (${colorScheme})`).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: null });
  await expect
    .soft(
      page.getByRole("heading", { level: 1 }),
      `${screen}: one main heading`,
    )
    .toHaveCount(1);
  const layout = await page.evaluate(() => ({
    overflow:
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
    small: [
      ...document.querySelectorAll<HTMLElement>(
        "input:not([type=checkbox],[type=radio],[type=file],[type=hidden]), select, textarea",
      ),
    ]
      .filter(
        (field) =>
          field.offsetParent &&
          parseFloat(getComputedStyle(field).fontSize) < 16,
      )
      .map((field) => field.outerHTML.slice(0, 120)),
  }));
  if (page.context().browser()?.browserType().name() === "chromium") {
    await checkTabbing(page, screen);
  }
  expect.soft(layout.overflow, `${screen}: sideways scroll`).toBe(0);
  if (!isWide(page)) {
    expect.soft(layout.small, `${screen}: fields iOS would zoom`).toEqual([]);
  }
}

/**
 * Tabs through the screen: every stop can be seen and shows where focus is.
 * WebKit's Tab passes over links, so this is for Chromium.
 */
async function checkTabbing(page: Page, screen: string) {
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  const bad: string[] = [];
  let first: string | null = null;
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const at = document.activeElement as HTMLElement | null;
      if (!at || at === document.body || at.tagName === "NEXTJS-PORTAL") {
        return null;
      }
      // A visually hidden choice is drawn by its label.
      const hidden =
        getComputedStyle(at).opacity === "0" || at.offsetWidth <= 1;
      const drawn = (hidden && at.closest("label")) || at;
      const box = drawn.getBoundingClientRect();
      const top = document.elementFromPoint(
        Math.min(Math.max(box.x + box.width / 2, 0), innerWidth - 1),
        Math.min(Math.max(box.y + box.height / 2, 0), innerHeight - 1),
      );
      const style = getComputedStyle(drawn);
      // A player's focus is on a control of its own, inside it.
      const own = at.tagName === "AUDIO";
      return {
        name: at.outerHTML.slice(0, 140),
        seen:
          box.width > 1 &&
          box.height > 1 &&
          !!top &&
          (drawn.contains(top) || top.contains(drawn) || top === drawn),
        ringed: own || style.outlineStyle !== "none",
      };
    });
    if (!stop) continue;
    if (stop.name === first) break;
    first ??= stop.name;
    if (!stop.seen) bad.push(`hidden or covered: ${stop.name}`);
    if (!stop.ringed) bad.push(`no focus ring: ${stop.name}`);
  }
  expect.soft(bad, `${screen}: tabbing`).toEqual([]);
}
