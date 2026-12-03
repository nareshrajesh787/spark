import { expect, test } from "@playwright/test";

test("home shows Spark", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /spark/i })).toBeVisible();
});
