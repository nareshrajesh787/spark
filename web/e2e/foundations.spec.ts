import { fileURLToPath } from "node:url";
import {
  createTalk,
  deleteAccount,
  expect,
  loadAudio,
  submitSignUp,
  test,
} from "./support";

const SAMPLE = fileURLToPath(
  new URL("fixtures/sample-take.mp3", import.meta.url),
);

test.describe("with an account", () => {
  /** Set once there is an account to remove, whether or not the test passes. */
  let signedUp = false;

  test.beforeEach(async ({ page }) => {
    signedUp = false;
    await submitSignUp(page, 20);
    await expect(page).toHaveURL(/\/talks$/, { timeout: 30_000 });
    signedUp = true;
  });

  test.afterEach(async ({ page }) => {
    if (signedUp) await deleteAccount(page);
  });

  test("sign up, create talk, upload a take, play it, delete it", async ({
    page,
  }) => {
    await createTalk(page, "E2E upload");
    await page.getByRole("button", { name: "Record a take" }).click();
    await page.locator('input[type="file"]').setInputFiles(SAMPLE);
    await expect(page.getByText(/File ready: sample-take\.mp3/)).toBeVisible();
    await page.getByRole("button", { name: "Save take" }).click();

    await expect(page.getByText("Take saved.")).toBeVisible({
      timeout: 60_000,
    });
    const take = page.getByRole("listitem").filter({ hasText: "Baseline" });
    await expect(take).toContainText("0:10");

    const audio = await loadAudio(page, "Baseline");
    const seconds = await audio.evaluate((a: HTMLAudioElement) => a.duration);
    expect(Math.abs(seconds - 10)).toBeLessThan(0.5);

    await page.getByRole("button", { name: "Delete Baseline" }).click();
    await page.getByRole("button", { name: "Yes, delete it" }).click();
    await expect(page.getByText("No takes yet.")).toBeVisible({
      timeout: 30_000,
    });
  });

  test("record a take with the fake microphone", async ({ page }) => {
    await createTalk(page, "E2E recording");
    await page.getByRole("button", { name: "Record a take" }).click();
    await page.getByRole("button", { name: "Start recording" }).click();
    await expect(page.getByRole("timer")).toContainText("0:03", {
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Stop recording" }).click();
    await page.getByRole("button", { name: "Save take" }).click();

    await expect(page.getByText("Take saved.")).toBeVisible({
      timeout: 60_000,
    });
    const take = page.getByRole("listitem").filter({ hasText: "Baseline" });
    await expect(take).toContainText(/0:0[345]/);
    const audio = await loadAudio(page, "Baseline");
    // It plays, not just loads.
    await expect
      .poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime))
      .toBeGreaterThan(0.5);
  });
});

test("under-13 sign-up is refused", async ({ page }) => {
  await submitSignUp(page, 12);
  await expect(page.getByText("Spark is for people 13 and older.")).toBeVisible(
    { timeout: 30_000 },
  );
  await expect(page).toHaveURL(/\/sign-up/);
});

test("signed-out visit to /talks redirects to sign-in", async ({ page }) => {
  await page.goto("/talks");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
