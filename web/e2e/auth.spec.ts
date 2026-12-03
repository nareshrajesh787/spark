import { expect, test } from "@playwright/test";

// None of these reach the database, so they run without any credentials.

for (const path of ["/talks", "/talks/new", "/settings"]) {
  test(`signed-out visit to ${path} redirects to sign-in`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });
}

test("sign-up asks for a date of birth", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.getByLabel("Date of birth")).toBeVisible();
});

test("a removed under-13 account is told why", async ({ page }) => {
  await page.goto("/sign-up?error=underage");
  await expect(
    page.getByText("Spark is for people 13 and older."),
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
