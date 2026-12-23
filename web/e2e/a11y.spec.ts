// Every screen that needs no feedback, checked with axe in both themes.
import { checkScreen } from "./a11y";
import {
  agreeIfAsked,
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

const SLOW = { timeout: 60_000 };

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

  await visit(`${talk}/opening`, "nail your opening, empty");
  for (const name of ["Attempt 1", "Attempt 2"]) {
    if (!isWide(page)) {
      await page
        .getByRole("button", { name: /Record an attempt|Go again/ })
        .click();
    }
    await recordUntil(page, /0:02/);
    if (name === "Attempt 1") await checkScreen(page, "attempt unsaved");
    await page.getByRole("button", { name: "Save take" }).click();
    await expect(
      page.getByRole("button", { name: `Play ${name}` }),
    ).toBeVisible(SLOW);
  }
  await checkScreen(page, "nail your opening, side by side");

  await visit("/dashboard", "dashboard");
  await visit("/talks", "talks");
  await visit("/progress", "progress");
  await deleteAccount(page);
});

test("the first visit and daily practice", async ({ page }) => {
  test.slow();
  await submitSignUp(page, 20);
  await expect(page).toHaveURL(/\/welcome$/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await agreeIfAsked(page);
  await checkScreen(page, "welcome");
  await recordUntil(page, /0:02/);
  await checkScreen(page, "welcome, unsaved take");
  await page.getByRole("button", { name: "Save take" }).click();
  await expect(
    page.getByRole("heading", { name: "That’s your first take" }),
  ).toBeVisible(SLOW);
  await checkScreen(page, "welcome, first take saved");

  await page.goto("/practice");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  await checkScreen(page, "practice");

  // By keyboard: choosing a goal keeps focus where it was.
  const goal = page.getByLabel("Days a week");
  await goal.focus();
  await goal.selectOption("5");
  await expect(goal).toBeFocused();
  await expect(goal).toBeEnabled();

  // Stopped, so the time to prepare can't run out under the check.
  await page.clock.install();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  await checkScreen(page, "session, getting ready");
  await page.getByRole("button", { name: "Start speaking now" }).click();
  await page.clock.resume();
  await checkScreen(page, "session, recorder");
  await recordUntil(page, /0:02/);
  await checkScreen(page, "session, unsaved");
  await page.getByRole("button", { name: "Save take" }).click();
  await expect(page.getByText("Session saved.")).toBeVisible(SLOW);
  await checkScreen(page, "session saved");

  await page.goto("/dashboard");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("link", { name: "Practise now" })).toBeVisible();
  await checkScreen(page, "dashboard with the week");
  await deleteAccount(page);
});
