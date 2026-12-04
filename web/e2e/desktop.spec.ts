import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import {
  createTalk,
  deleteAccount,
  expect,
  fillNewTalk,
  loadAudio,
  recordUntil,
  saveTake,
  signUp,
  test,
} from "./support";

const SAMPLE = fileURLToPath(
  new URL("fixtures/sample-take.mp3", import.meta.url),
);
const TALK_URL = /\/talks\/[0-9a-f-]{36}$/;
const LOSE_RECORDING = "Leave without saving? This recording will be lost.";

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Main" });
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const take = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ hasText: name });

/** The sample recording, as the browser holds a file being dragged. */
const draggedSample = (page: Page) =>
  page.evaluateHandle((base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(
      new File([bytes], "sample-take.mp3", { type: "audio/mpeg" }),
    );
    return data;
  }, readFileSync(SAMPLE).toString("base64"));

test.describe("the desktop website", () => {
  test.skip(({ isMobile }) => isMobile, "Phones get the narrow layout.");

  /** Set once there is an account to remove, whether or not the test passes. */
  let signedUp = false;

  test.beforeEach(async ({ page }) => {
    signedUp = false;
    await signUp(page);
    signedUp = true;
  });

  test.afterEach(async ({ page }) => {
    if (signedUp) await deleteAccount(page);
  });

  test("from an empty dashboard to a first take, and back to see it", async ({
    page,
  }) => {
    await expect(sidebar(page)).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Add your first talk" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Add a talk" }).click();
    await expect(page).toHaveURL(/\/talks\/new$/);
    await page.waitForLoadState("networkidle");
    await fillNewTalk(page, "E2E desktop");

    // The recorder is beside the script, with no screen to open first.
    await expect(page.getByRole("heading", { name: "Script" })).toBeVisible();
    await expect(button(page, "Record a take")).toBeHidden();
    await recordUntil(page, /0:03/);
    await expect(page).toHaveURL(TALK_URL);
    await expect(page.getByRole("heading", { name: "Script" })).toBeVisible();
    await saveTake(page, "Baseline");

    await sidebar(page).getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    const next = page.getByRole("region", { name: "Newest talk" });
    await expect(next).toContainText("E2E desktop");
    await expect(next).toContainText(/Last take\s*0:0[345]/);
    const week = page.getByRole("region", { name: "Last 7 days" });
    await expect(week.getByRole("definition").first()).toHaveText("1");
    await expect(
      week.getByRole("list", { name: "Takes per day" }),
    ).toBeVisible();
    const row = page
      .getByRole("table", { name: "Your talks" })
      .getByRole("row")
      .filter({ hasText: "E2E desktop" });
    await expect(row.getByRole("cell").nth(2)).toHaveText("1");
    await loadAudio(page, "Baseline of E2E desktop");
  });

  test("an edited script is still there after a reload", async ({ page }) => {
    await createTalk(page, "E2E script");
    await button(page, "Edit script").click();
    const editor = page.getByRole("textbox", { name: "Script or outline" });
    await editor.fill("Good morning.\nHere is the plan.");
    await button(page, "Save script").click();
    await expect(page.getByText("Script saved.")).toBeVisible();

    await page.reload();

    const script = page.getByRole("region", { name: "Script" });
    await expect(script).toContainText("Good morning.\nHere is the plan.", {
      useInnerText: true,
    });
    await expect(page.getByText(/^6 words, about 0:0\d aloud$/)).toBeVisible();
  });

  test("two takes can be compared side by side", async ({ page }) => {
    await createTalk(page, "E2E compare");
    await recordUntil(page, /0:02/);
    await saveTake(page, "Baseline");
    await recordUntil(page, /0:04/);
    await saveTake(page, "Take 2");

    await button(page, "Compare takes").click();
    await page.getByRole("checkbox", { name: "Compare Baseline" }).check();
    await page.getByRole("checkbox", { name: "Compare Take 2" }).check();
    await button(page, "Show comparison").click();

    const comparison = page.getByRole("region", { name: "Compare takes" });
    for (const name of ["Baseline", "Take 2"]) {
      const side = comparison.getByRole("group", { name, exact: true });
      await expect(side).toContainText(/0:0\d/);
      await expect
        .poll(
          () =>
            side
              .locator("audio")
              .evaluate((a: HTMLAudioElement) => a.readyState),
          { timeout: 30_000 },
        )
        .toBeGreaterThanOrEqual(1);
    }
    await expect(comparison).toContainText(
      /Take 2 is 0:0\d longer than Baseline\./,
    );
    await button(page, "Close comparison").click();
    await expect(comparison).toBeHidden();
    await expect(button(page, "Compare takes")).toBeFocused();
  });

  test("a file dropped on the recorder is uploaded; elsewhere it does nothing", async ({
    page,
  }) => {
    await createTalk(page, "E2E drop");
    const url = page.url();
    const recorder = page.getByRole("region", { name: "Record or upload" });
    const dataTransfer = await draggedSample(page);

    // A cancelled `drop` is one the browser won't open in place of the page.
    const cancelled = await page
      .getByRole("heading", { name: "Script" })
      .evaluate(
        (element, data) =>
          !element.dispatchEvent(
            new DragEvent("drop", {
              dataTransfer: data,
              bubbles: true,
              cancelable: true,
            }),
          ),
        dataTransfer,
      );
    expect(cancelled).toBe(true);
    await expect(page).toHaveURL(url);
    await expect(page.getByText(/File ready/)).toBeHidden();

    await recorder.dispatchEvent("dragover", { dataTransfer });
    await recorder.dispatchEvent("drop", { dataTransfer });
    await expect(page.getByText(/File ready: sample-take\.mp3/)).toBeVisible();
    await saveTake(page, "Baseline");
    await expect(take(page, "Baseline")).toContainText("0:10");
    await expect(page).toHaveURL(url);
  });

  test("R starts and stops a recording, but not while typing", async ({
    page,
  }) => {
    await createTalk(page, "E2E shortcut");
    await button(page, "Edit script").click();
    const editor = page.getByRole("textbox", { name: "Script or outline" });
    await editor.press("r");
    await expect(editor).toHaveValue("r");
    await expect(button(page, "Start recording")).toBeVisible();
    await button(page, "Cancel").click();
    await button(page, "Discard changes").click();

    await page.keyboard.press("r");
    await expect(button(page, "Stop recording")).toBeVisible();
    await expect(page.getByRole("timer")).toContainText(/0:02/);
    await page.keyboard.press("r");
    await saveTake(page, "Baseline");
  });

  test("a recording survives the window narrowing and widening", async ({
    page,
  }) => {
    await createTalk(page, "E2E resize");
    const size = page.viewportSize()!;
    expect(size.width).toBe(1280);
    const timer = page.getByRole("timer");
    await button(page, "Start recording").click();
    await expect(timer).toContainText(/0:02/);

    await page.setViewportSize({ width: 800, height: size.height });
    // The narrow layout's recording screen, with the same recording on it.
    await expect(sidebar(page)).toBeHidden();
    await expect(button(page, "Leave")).toBeVisible();
    await expect(button(page, "Stop recording")).toBeVisible();
    await expect(timer).toContainText(/0:04/);

    await page.setViewportSize(size);
    await expect(sidebar(page)).toBeVisible();
    await expect(button(page, "Leave")).toBeHidden();
    await expect(timer).toContainText(/0:05/);
    await button(page, "Stop recording").click();
    await saveTake(page, "Baseline");
    // One recording from start to finish, not one begun again on the way.
    await expect(take(page, "Baseline")).toContainText(/0:0[5-9]/);
    const audio = await loadAudio(page, "Baseline");
    await expect
      .poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime))
      .toBeGreaterThan(0.5);
  });

  test("leaving mid-recording asks first, and staying keeps it", async ({
    page,
    context,
  }) => {
    await createTalk(page, "E2E guard");
    const url = page.url();
    const timer = page.getByRole("timer");
    await button(page, "Start recording").click();
    await expect(timer).toContainText(/0:02/);
    const dashboard = sidebar(page).getByRole("link", { name: "Dashboard" });
    const question = page.getByRole("alertdialog");

    // A new tab takes nothing away, so it isn't asked about.
    const opened = context.waitForEvent("page");
    await dashboard.click({ modifiers: ["ControlOrMeta"] });
    await (await opened).close();
    await page.bringToFront();
    await expect(question).toBeHidden();

    await dashboard.click();
    await expect(question).toHaveAccessibleName(LOSE_RECORDING);
    await button(page, "Stay here").click();
    await expect(question).toBeHidden();
    await expect(dashboard).toBeFocused();
    await expect(page).toHaveURL(url);
    await expect(timer).toContainText(/0:04/);
    await button(page, "Stop recording").click();
    await saveTake(page, "Baseline");
    await expect(take(page, "Baseline")).toContainText(/0:0[4-9]/);
  });

  test("the dashboard's small targets are at least 44px", async ({ page }) => {
    // As short a title as there can be, for the narrowest link.
    await createTalk(page, "A");
    await recordUntil(page, /0:02/);
    await saveTake(page, "Baseline");
    await sidebar(page).getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    const days = page
      .getByRole("list", { name: "Takes per day" })
      .getByRole("listitem");
    const link = page
      .getByRole("region", { name: "Recent takes" })
      .getByRole("link", { name: "A", exact: true });
    await expect(days).toHaveCount(7);
    // The narrowest desktop layout, and a usual one.
    for (const width of [1024, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      for (const target of [...(await days.all()), link]) {
        const box = (await target.boundingBox())!;
        expect(box.width, `width at ${width}`).toBeGreaterThanOrEqual(44);
        expect(box.height, `height at ${width}`).toBeGreaterThanOrEqual(44);
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
    }
  });
});
