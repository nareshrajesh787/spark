import type { Page } from "@playwright/test";
import { deleteAccount, expect, signUp, test } from "./support";

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const mark = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "An example" })
    .getByRole("button", { name, exact: true });

test("a signed-out visitor gets the landing page, and the way in", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Hear what your audience hears.",
    }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Create a free account" })
    .first()
    .click();
  await expect(page).toHaveURL(/\/sign-up$/);
  await page.goBack();
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Sign in" })
    .click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("a visitor reads a sample report without an account", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "See a sample report" }).click();
  await expect(page).toHaveURL(/\/sample$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Sample report" }),
  ).toBeVisible();
  await page.getByText("Transcript", { exact: true }).click();
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await overflow(page), `${width}px`).toBeLessThanOrEqual(0);
    // Not the development server's own button.
    const targets = page
      .locator("body > header, body > main, body > footer")
      .locator("a:visible, button:visible, summary:visible");
    for (const target of await targets.all()) {
      const box = (await target.boundingBox())!;
      // The skip link is off screen until focused.
      if (box.y >= 0) {
        expect(box.height, await target.innerText()).toBeGreaterThanOrEqual(44);
      }
    }
  }
});

test("selecting a highlight picks out its note", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const filler = mark(page, "So, um,");
  const pause = mark(page, "hand-built reports.");
  await expect(filler).toHaveAttribute("aria-pressed", "true");
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-note][data-selected]")).toContainText(
    "Good pause",
  );
  await filler.focus();
  await page.keyboard.press("Space");
  await expect(filler).toHaveAttribute("aria-pressed", "true");
});

// The narrowest phone, a small tablet and the narrowest desktop layout.
for (const width of [390, 768, 1024]) {
  test(`the landing page fits ${width}px with targets of 44px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    const targets = page.locator('a:visible, [role="button"]');
    for (const target of await targets.all()) {
      // The skip link is off screen until focused.
      const name = (await target.textContent())!;
      // A highlight that wraps is as tall as each of its lines.
      const heights = await target.evaluate((element) =>
        Array.from(element.getClientRects(), (box) => box.height),
      );
      for (const height of heights) {
        expect(height, name).toBeGreaterThanOrEqual(44);
      }
    }
  });
}

test("less motion means no reveal and no turning", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page
    .getByRole("link", { name: "Create a free account" })
    .first()
    .hover();
  const running = await page.evaluate(() =>
    document
      .getAnimations()
      .map((a) =>
        a instanceof CSSTransition
          ? `transition ${a.transitionProperty} ${a.effect?.getTiming().duration}`
          : `animation ${(a as CSSAnimation).animationName}`,
      ),
  );
  // The base rule leaves transitions, too short to see; nothing else moves.
  expect(
    running.filter((name) => !/^transition \S+ 0\.01$/.test(name)),
  ).toEqual([]);
});

test("the landing page keeps the security headers", async ({ request }) => {
  for (const path of ["/", "/sample", "/opengraph-image", "/icon"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()).toMatchObject({
      "content-security-policy": "frame-ancestors 'none'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "permissions-policy": "microphone=(self), camera=(), geolocation=()",
    });
  }
});

test("search and install files are served", async ({ page, request }) => {
  await page.goto("/");
  for (const selector of [
    'link[rel="icon"]',
    'link[rel="apple-touch-icon"]',
    'link[rel="manifest"]',
  ]) {
    const href = await page.locator(selector).first().getAttribute("href");
    expect((await request.get(href!)).status(), selector).toBe(200);
  }
  const image = await page
    .locator('meta[property="og:image"]')
    .getAttribute("content");
  const preview = await request.get(new URL(image!).pathname);
  expect(preview.headers()["content-type"]).toBe("image/png");
  for (const path of [
    "/robots.txt",
    "/sitemap.xml",
    "/home-icon/192",
    "/home-icon/512",
  ]) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
});

test("a signed-in visit to the landing page goes to the dashboard", async ({
  page,
}) => {
  await signUp(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/dashboard$/);
  await deleteAccount(page);
});
