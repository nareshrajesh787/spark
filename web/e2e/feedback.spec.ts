// Feedback on a take, with stand-ins for every provider. Runs only against the
// harness copy with analysis switched on: see `playwright.config.ts`.
import type { Page } from "@playwright/test";
import {
  createTalk,
  deleteAccount,
  expect,
  openRecorder,
  signUp,
  test,
} from "./support";

/**
 * A silent WAV as long as the stand-ins' take, so that their moments are in it:
 * 8 kHz, 8-bit, mono.
 */
function minuteOfSilence() {
  const samples = 66 * 8_000;
  const wav = Buffer.alloc(44 + samples, 0x80);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8_000, 24);
  wav.writeUInt32LE(8_000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples, 40);
  return { name: "minute.wav", mimeType: "audio/wav", buffer: wav };
}

/** A new account with one saved take, on a talk of this title. */
async function takeOn(page: Page, title: string) {
  await createTalk(page, title);
  await openRecorder(page);
  await page.locator('input[type="file"]').setInputFiles(minuteOfSilence());
  await expect(page.getByText(/File ready: minute\.wav/)).toBeVisible();
  await page.getByRole("button", { name: "Save take" }).click();
  await expect(page.getByText("Take saved.")).toBeVisible({ timeout: 60_000 });
}

async function openFeedback(page: Page, row: RegExp) {
  await page.getByRole("button", { name: row }).click();
  const panel = page.getByRole("region", { name: "Feedback on Baseline" });
  await expect(panel).toBeVisible();
  return panel;
}

const SLOW = { timeout: 60_000 };

test("progress, the result, and a moment of it played", async ({ page }) => {
  await signUp(page);
  await takeOn(page, "E2E feedback");
  const panel = await openFeedback(page, /Feedback in progress/);
  const progress = panel.getByRole("list", { name: "Progress" });
  await expect(progress).toContainText("Listening to your voice");

  await expect(
    panel.getByRole("heading", { name: "Your next fix" }),
  ).toBeVisible(SLOW);
  await expect(progress).toBeHidden();
  // Beside the feedback on a wide window, inside it on a narrow one.
  await expect(page.getByRole("heading", { name: "Delivery" })).toBeVisible();

  await panel
    .getByRole("button", { name: "Play this moment, 0:49 to 0:54" })
    .first()
    .click();
  const audio = panel.locator('audio[aria-label="Baseline playback"]');
  const state = () =>
    audio.evaluate((a: HTMLAudioElement) => ({
      at: a.currentTime,
      paused: a.paused,
      muted: a.muted,
    }));
  await expect.poll(state, SLOW).toMatchObject({ paused: false, muted: true });
  expect((await state()).at).toBeGreaterThanOrEqual(49);
  // It stops at the moment's end, well before the take's.
  await expect.poll(async () => (await state()).paused, SLOW).toBe(true);
  expect((await state()).at).toBeLessThan(56);

  await deleteAccount(page);
});

test("a run that fails keeps what was measured and can be retried", async ({
  page,
}) => {
  await signUp(page);
  // The stand-in judge refuses this talk's take once. It tells takes apart by
  // what it is asked, so the title is this test's own.
  await takeOn(page, `E2E stumbles ${crypto.randomUUID()}`);
  const panel = await openFeedback(page, /feedback/i);
  await expect(
    panel.getByRole("heading", { name: "Your feedback didn’t finish" }),
  ).toBeVisible(SLOW);
  await expect(
    panel.getByText("Judging your take didn’t finish."),
  ).toBeVisible();
  // Beside the feedback on a wide window, inside it on a narrow one.
  await expect(page.getByRole("heading", { name: "Delivery" })).toBeVisible();

  await panel.getByRole("button", { name: "Try again" }).click();
  await expect(
    panel.getByRole("heading", { name: "Your next fix" }),
  ).toBeVisible(SLOW);
  await deleteAccount(page);
});

test("a silent take says so and offers no retry", async ({ page }) => {
  await signUp(page);
  // The stand-in acoustics hear nothing in this talk's take.
  await takeOn(page, "E2E silent");
  const panel = await openFeedback(page, /feedback|speech/i);
  await expect(
    panel.getByRole("heading", { name: "Not enough speech to give feedback" }),
  ).toBeVisible(SLOW);
  await expect(panel.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await deleteAccount(page);
});

test("at the daily limit the take is saved and told when", async ({ page }) => {
  await signUp(page);
  // Spends the account's ten analyses, in the harness's database.
  expect((await page.request.post("/api/harness-limit")).status()).toBe(204);
  await takeOn(page, "E2E limit");
  const panel = await openFeedback(page, /Feedback is waiting/);
  await expect(
    panel.getByRole("heading", { name: "You’ve reached today’s limit" }),
  ).toBeVisible();
  await expect(panel).toContainText("Your take is saved. Ask again after");
  await expect(panel.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await deleteAccount(page);
});
