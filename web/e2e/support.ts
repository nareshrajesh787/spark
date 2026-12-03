import { test as base, expect, type Page } from "@playwright/test";

/** Set when the tests run against a deployment rather than the local harness. */
export const REMOTE = process.env.E2E_BASE_URL;

/**
 * A protected preview lets in a request carrying a Vercel development token.
 * Added for the deployment's own origin only, so it is never sent elsewhere.
 */
export const test = base.extend({
  context: async ({ context }, provide) => {
    const token = process.env.VERCEL_OIDC_TOKEN;
    // Vercel's comment toolbar on previews sits over the page's controls.
    if (REMOTE) await context.route("https://vercel.live/**", (r) => r.abort());
    if (REMOTE && token) {
      await context.route(`${new URL(REMOTE).origin}/**`, (route) =>
        route.continue({
          headers: {
            ...route.request().headers(),
            "x-vercel-trusted-oidc-idp-token": token,
          },
        }),
      );
    }
    await provide(context);
  },
});

export { expect };

/**
 * A production build allows three sign-ups per ten seconds from one address.
 * The development server has no limit.
 */
export async function paceAuth(page: Page) {
  if (REMOTE) await page.waitForTimeout(11_000);
}

const yearsAgo = (years: number) => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date.toISOString().slice(0, 10);
};

/** Fills in and sends the sign-up form, for someone of this age. */
export async function submitSignUp(page: Page, age: number) {
  await paceAuth(page);
  await page.goto("/sign-up");
  // Before hydration the form would be sent without its script.
  await page.waitForLoadState("networkidle");
  const email = `spark-e2e+${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  await page.getByLabel("Name").fill("E2E Test (fake)");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery-staple");
  await page.getByLabel("Date of birth").fill(yearsAgo(age));
  await page.getByRole("button", { name: "Create account" }).click();
  return email;
}

export async function createTalk(page: Page, title: string) {
  await page.getByRole("link", { name: "New talk" }).click();
  await expect(page).toHaveURL(/\/talks\/new$/);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Create talk" }).click();
  await expect(page).toHaveURL(/\/talks\/[0-9a-f-]{36}$/);
  await page.waitForLoadState("networkidle");
}

/** Deletes the signed-in account and everything in it, through Settings. */
export async function deleteAccount(page: Page) {
  await page.goto("/settings");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Type “delete” to confirm").fill("delete");
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page).toHaveURL(/\/sign-in\?deleted=account$/, {
    timeout: 30_000,
  });
}

/** Opens the take's player and waits until the browser has read its audio. */
export async function loadAudio(page: Page, name: string) {
  await page.getByRole("button", { name: `Play ${name}` }).click();
  const audio = page.locator(`audio[aria-label="${name} recording"]`);
  await expect
    .poll(() => audio.evaluate((a: HTMLAudioElement) => a.readyState), {
      timeout: 30_000,
    })
    .toBeGreaterThanOrEqual(1);
  return audio;
}
