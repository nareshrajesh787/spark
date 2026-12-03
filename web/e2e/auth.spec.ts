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
