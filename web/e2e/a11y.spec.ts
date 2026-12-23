// Every screen that needs no feedback, checked with axe in both themes.
import { checkScreen } from "./a11y";
import {
  createTalk,
  deleteAccount,
  expect,
  isWide,
  openRecorder,
  recordUntil,
  saveTake,
  signUp,
  submitSignUp,
  test,
} from "./support";

const PUBLIC = [
  "/",
  "/sample",
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/reset-password?token=not-a-token",
  "/reset-password",
  "/email-confirmed",
  "/privacy",
  "/terms",
  "/no-such-page",
];

test("public pages", async ({ page }) => {
  for (const path of PUBLIC) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await checkScreen(page, path);
  }
  // What the forms say when they are sent empty.
  await page.goto("/sign-up");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await checkScreen(page, "sign-up errors");
});

test("the age limit", async ({ page }) => {
  await submitSignUp(page, 15);
  // Email sign-up is refused on the spot; `/age-restricted` is for accounts
  // made through Google, which the harness has none of.
  await expect(page.getByRole("alert").first()).toBeVisible();
  await checkScreen(page, "refused for age");
});

test("signed-in screens", async ({ page }) => {
  test.slow();
  const visit = async (path: string, screen = path) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await checkScreen(page, screen);
  };
  await signUp(page);
  await checkScreen(page, "empty dashboard");
  await visit("/talks", "empty talks");
  await visit("/progress", "empty progress");
  await visit("/settings");
  await visit("/talks/new");
  await page.getByText("Add details (optional)").click();
  await checkScreen(page, "new talk, unfolded");
  await page.getByRole("button", { name: "Create talk" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await checkScreen(page, "new talk errors");

  await page.goto("/talks");
  await page.waitForLoadState("networkidle");
  if (!isWide(page)) await page.goto("/talks/new");
  if (isWide(page)) await createTalk(page, "E2E screens");
  else {
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Title").fill("E2E screens");
    await page.getByRole("button", { name: "Create talk" }).click();
    await expect(page).toHaveURL(/\/talks\/[0-9a-f-]{36}$/);
    await page.waitForLoadState("networkidle");
  }
  const talk = new URL(page.url()).pathname;

  await visit(`${talk}/edit`, "edit talk");
  await page.getByLabel("What is this talk?").fill("A pitch, for the check.");
  await page.getByLabel("Audience").fill("Investors");
  // Past, so that the talk asks how it went.
  await page.getByLabel("Talk date").fill("2026-01-05");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(new RegExp(`${talk}$`));
  await page.waitForLoadState("networkidle");
  await checkScreen(page, "talk after talk day");

  await openRecorder(page);
  await checkScreen(page, "recorder");
  await recordUntil(page, /0:02/);
  await checkScreen(page, "unsaved take");
  await saveTake(page, "Baseline");
  await checkScreen(page, "talk with a take");
  await page.getByRole("button", { name: "Play Baseline" }).click();
  await checkScreen(page, "take playing");
  await page.getByRole("button", { name: "Delete Baseline" }).click();
  await checkScreen(page, "delete take");
  await page.getByRole("button", { name: "Cancel" }).click();

  await openRecorder(page);
  await recordUntil(page, /0:03/);
  await saveTake(page, "Take 2");
  if (isWide(page)) {
    await page.getByRole("button", { name: "Compare takes" }).click();
    await checkScreen(page, "choosing takes");
    await page.getByRole("checkbox", { name: "Compare Baseline" }).check();
    await page.getByRole("checkbox", { name: "Compare Take 2" }).check();
    await page.getByRole("button", { name: "Show comparison" }).click();
    await checkScreen(page, "comparison");
    await page.getByRole("button", { name: "Edit script" }).click();
    await checkScreen(page, "script editor");
  }

  await visit("/dashboard", "dashboard");
  await visit("/talks", "talks");
  await visit("/progress", "progress");
  await deleteAccount(page);
});
