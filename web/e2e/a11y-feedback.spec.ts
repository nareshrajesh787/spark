// The screens that only exist with feedback on, checked with axe in both themes.
import type { Page } from "@playwright/test";
import { checkScreen } from "./a11y";
import {
  agreeIfAsked,
  createTalk,
  deleteAccount,
  expect,
  isWide,
  openRecorder,
  signUp,
  submitSignUp,
  test,
} from "./support";
import { minuteOfSilence } from "./wav";

const SLOW = { timeout: 60_000 };

/** A narrow window records on a screen of its own. */
async function openAttempt(page: Page) {
  if (!isWide(page)) {
    await page
      .getByRole("button", { name: /Record an attempt|Go again/ })
      .click();
  }
  await expect(page.locator('input[type="file"]')).toBeAttached();
}

test("feedback, the coach, questions and the reel", async ({ page }) => {
  test.slow();
  await signUp(page);
  await createTalk(page, "E2E screens");
  const talk = new URL(page.url()).pathname;
  await page.goto(`${talk}/edit`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("What is this talk?").fill("A pitch, for the check.");
  await page.getByLabel("Audience").fill("Investors");
  await page.getByLabel("Talk date").fill("2031-01-06");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(new RegExp(`${talk}$`));
  await page.waitForLoadState("networkidle");

  for (const name of ["Baseline", "Take 2"]) {
    await openRecorder(page);
    await page.locator('input[type="file"]').setInputFiles(minuteOfSilence());
    await expect(page.getByText(/File ready: minute\.wav/)).toBeVisible();
    await page.getByRole("button", { name: "Save take" }).click();
    await expect(
      page.getByRole("button", { name: `Play ${name}` }),
    ).toBeVisible(SLOW);
    await page.getByRole("button", { name: new RegExp(`, ${name}$`) }).click();
    const panel = page.getByRole("region", { name: `Feedback on ${name}` });
    if (name === "Baseline") await checkScreen(page, "feedback under way");
    await expect(
      panel.getByRole("heading", { name: "Your next fix" }),
    ).toBeVisible(SLOW);
    if (name === "Baseline") {
      await checkScreen(page, "feedback");
      await panel.locator("summary", { hasText: "Ask the coach" }).click();
      await panel
        .getByRole("button", { name: /matter most in this take/ })
        .click();
      await expect(
        panel.getByRole("button", { name: "Clear chat" }),
      ).toBeEnabled(SLOW);
      for (const fold of await panel.locator("summary").all()) {
        const open = await fold.evaluate(
          (s) => (s.parentElement as HTMLDetailsElement).open,
        );
        if (!open) await fold.click();
      }
      await checkScreen(page, "feedback, all open, with chat");
    }
    await panel
      .getByRole("button", { name: /Back to your talk|Close feedback/ })
      .click();
  }

  await page.getByRole("button", { name: "Predict questions" }).click();
  await expect(page.getByRole("button", { name: "New questions" })).toBeVisible(
    SLOW,
  );
  await checkScreen(page, "talk with questions and plan");
  await page.getByRole("button", { name: "Hear your progress" }).click();
  await expect(
    page.getByRole("button", { name: "Play first, then latest" }),
  ).toBeVisible(SLOW);
  await checkScreen(page, "progress reel");
  if (isWide(page)) {
    await page.getByRole("button", { name: "Compare takes" }).click();
    await page.getByRole("checkbox", { name: "Compare Baseline" }).check();
    await page.getByRole("checkbox", { name: "Compare Take 2" }).check();
    await page.getByRole("button", { name: "Show comparison" }).click();
    await expect(
      page.getByRole("region", { name: "Compare takes" }),
    ).toContainText("Delivery", SLOW);
    await checkScreen(page, "comparison with feedback");
  }
  // From the talk's feedback, one tap into a drill for what it showed.
  await page.goto(talk);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /, Baseline$/ }).click();
  await page.getByRole("link", { name: /practise that$/ }).click();
  await expect(
    page.getByRole("region", { name: "From your talk" }),
  ).toBeVisible(SLOW);
  await checkScreen(page, "practice, from a talk");

  await page.goto(`${talk}/opening`);
  await page.waitForLoadState("networkidle");
  for (const name of ["Attempt 1", "Attempt 2"]) {
    await openAttempt(page);
    await page.locator('input[type="file"]').setInputFiles(minuteOfSilence(58));
    await page.getByRole("button", { name: "Save take" }).click();
    await expect(
      page.getByRole("button", { name: `Play ${name}` }),
    ).toBeVisible(SLOW);
  }
  const compared = page.getByRole("region", { name: "Side by side" });
  await expect(compared).toContainText("words a minute", SLOW);
  await expect(compared).toContainText("Delivery", SLOW);
  await checkScreen(page, "opening attempts, side by side");
  await page.getByRole("button", { name: /, Attempt 2$/ }).click();
  await expect(
    page.getByRole("heading", { name: "Your next fix" }),
  ).toBeVisible(SLOW);
  await checkScreen(page, "opening attempt feedback");
  for (const path of ["/dashboard", "/progress", "/settings"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await checkScreen(page, `${path} with feedback`);
  }
  await deleteAccount(page);
});

test("feedback on the first take and on a practice session", async ({
  page,
}) => {
  test.slow();
  await submitSignUp(page, 20);
  await expect(page).toHaveURL(/\/welcome$/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await agreeIfAsked(page);
  await checkScreen(page, "welcome with feedback");
  await page.locator('input[type="file"]').setInputFiles(minuteOfSilence());
  await page.getByRole("button", { name: "Save take" }).click();
  await expect(
    page.getByRole("heading", { name: "Your next fix" }),
  ).toBeVisible(SLOW);
  await expect(page.getByText(/^Start with:/)).toBeVisible(SLOW);
  await checkScreen(page, "welcome, heard");

  await page.goto("/practice");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByRole("button", { name: "Start speaking now" }).click();
  await page.locator('input[type="file"]').setInputFiles(minuteOfSilence());
  await page.getByRole("button", { name: "Save take" }).click();
  await expect(
    page.getByRole("heading", { name: "Your next fix" }),
  ).toBeVisible(SLOW);
  await checkScreen(page, "session feedback");
  await deleteAccount(page);
});
