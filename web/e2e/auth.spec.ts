import { expect, test } from "./support";

// Signed-out pages and refusals.

const TALK = "/talks/99999999-9999-4999-8999-999999999999";

// "/talks" itself is in `foundations.spec.ts`.
for (const path of ["/dashboard", "/talks/new", TALK, "/settings"]) {
  test(`signed-out visit to ${path} redirects to sign-in`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });
}

test("signed-out visit to /age-restricted redirects to sign-in", async ({
  page,
}) => {
  await page.goto("/age-restricted");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("signed-out visit to the home page ends at sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("sign-up asks for a date of birth", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.getByLabel("Date of birth")).toBeVisible();
});

// Wider screens never overflow if the narrowest phone we design for doesn't.
for (const path of ["/sign-in", "/sign-up?error=underage"]) {
  test(`${path} fits a 390px screen`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await page.goto(path);
    await expect(page.getByLabel("Email")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
}

test("a removed under-18 account is told why", async ({ page }) => {
  await page.goto("/sign-up?error=underage");
  await expect(
    page.getByText("Spark is for people 18 and older."),
  ).toBeVisible();
});

test("a deleted account is confirmed", async ({ page }) => {
  await page.goto("/sign-in?deleted=account");
  await expect(
    page.getByText("Your account and recordings have been deleted."),
  ).toBeVisible();
});

test("the purge job refuses callers without the secret", async ({
  request,
}) => {
  const response = await request.get("/api/cron/purge-signups");
  expect(response.status()).toBe(401);
});
