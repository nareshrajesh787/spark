import { test as base, expect, type Page } from "@playwright/test";

/** Set when the tests run against a deployment rather than the local harness. */
export const REMOTE = process.env.E2E_BASE_URL;

/**
 * Keeps the tests silent in every browser: media elements are muted before they
 * can sound, and nothing reaches Web Audio's output. Muted audio still loads and
 * plays, and the microphone is untouched. Runs in the page.
 */
function silence() {
  const mute = (media: HTMLMediaElement) => {
    media.muted = true;
    media.volume = 0;
  };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    mute(this);
    return play.call(this);
  };
  // One that plays by itself never calls `play()`.
  new MutationObserver(() =>
    document.querySelectorAll<HTMLMediaElement>("audio, video").forEach(mute),
  ).observe(document, { childList: true, subtree: true });
  for (const type of ["loadstart", "play"]) {
    document.addEventListener(
      type,
      (event) => mute(event.target as HTMLMediaElement),
      true,
    );
  }
  const connect = AudioNode.prototype.connect as (...to: unknown[]) => unknown;
  AudioNode.prototype.connect = function (this: AudioNode, ...to: unknown[]) {
    if (to[0] instanceof AudioDestinationNode) return to[0];
    return connect.apply(this, to);
  } as typeof AudioNode.prototype.connect;
}

/**
 * Every spec uses this `test`, for the silence. It also gets a request past a
 * preview's protection with a Vercel development token, added for the
 * deployment's own origin only, so it is never sent elsewhere.
 */
export const test = base.extend({
  context: async ({ context }, provide) => {
    await context.addInitScript(silence);
    const token = process.env.VERCEL_OIDC_TOKEN;
    // Vercel's comment toolbar on previews sits over the page's controls.
    if (REMOTE) await context.route("https://vercel.live/**", (r) => r.abort());
    if (REMOTE && token) {
      await context.route(`${new URL(REMOTE).origin}/**`, (route) =>
        route.continue({
          headers: {
            ...route.request().headers(),
            "x-vercel-trusted-oidc-idp-token": token,
          },
        }),
      );
    }
    await provide(context);
  },
});

export { expect };

/**
 * A production build allows three sign-ups per ten seconds from one address.
 * The development server has no limit.
 */
export async function paceAuth(page: Page) {
  if (REMOTE) await page.waitForTimeout(11_000);
}

const yearsAgo = (years: number) => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date.toISOString().slice(0, 10);
};

/** Fills in and sends the sign-up form, for someone of this age. */
export async function submitSignUp(page: Page, age: number) {
  await paceAuth(page);
  await page.goto("/sign-up");
  // Before hydration the form would be sent without its script.
  await page.waitForLoadState("networkidle");
  const email = `spark-e2e+${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  await page.getByLabel("Name").fill("E2E Test (fake)");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery-staple");
  await page.getByLabel("Date of birth").fill(yearsAgo(age));
  await page.getByRole("button", { name: "Create account" }).click();
  return email;
}

/** Signs up an adult, who skips the first take and lands on the dashboard. */
export async function signUp(page: Page) {
  await submitSignUp(page, 20);
  await expect(page).toHaveURL(/\/welcome$/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  // The wide window's link, or the narrow recording screen's button.
  await page
    .getByRole("link", { name: "Skip for now" })
    .or(page.getByRole("button", { name: "Skip for now" }))
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}

/** Whether this project's window gets the desktop layout. */
export const isWide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024;

/** A new account is asked to agree before it can record or upload. */
export async function agreeIfAsked(page: Page) {
  const box = page.getByRole("checkbox", { name: /I agree/ });
  if (!(await box.isVisible())) return;
  await box.check();
  await page.getByRole("button", { name: "Agree and continue" }).click();
  await expect(box).toBeHidden();
}

/** On a narrow window the recorder is a screen of its own, to be opened. */
export async function openRecorder(page: Page) {
  if (!isWide(page)) {
    await page.getByRole("button", { name: "Record a take" }).click();
  }
  await expect(
    page.locator('input[type="file"], input[type="checkbox"]').first(),
  ).toBeAttached();
  await agreeIfAsked(page);
}

/** Records from the fake microphone until the timer shows `until`. */
export async function recordUntil(page: Page, until: RegExp) {
  await page.getByRole("button", { name: "Start recording" }).click();
  await expect(page.getByRole("timer")).toContainText(until);
  await page.getByRole("button", { name: "Stop recording" }).click();
}

/** Saves the take in hand and waits for it to be listed under `name`. */
export async function saveTake(page: Page, name: string) {
  await page.getByRole("button", { name: "Save take" }).click();
  await expect(page.getByRole("button", { name: `Play ${name}` })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText("Take saved.")).toBeVisible();
}

export async function createTalk(page: Page, title: string) {
  await page.getByRole("link", { name: "New talk" }).click();
  await expect(page).toHaveURL(/\/talks\/new$/);
  await page.waitForLoadState("networkidle");
  await fillNewTalk(page, title);
}

/** Fills in and sends the new-talk form, ending on the talk's page. */
export async function fillNewTalk(page: Page, title: string) {
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Create talk" }).click();
  await expect(page).toHaveURL(/\/talks\/[0-9a-f-]{36}$/);
  await page.waitForLoadState("networkidle");
  // Beside the script, the recorder is already there, and asks.
  await agreeIfAsked(page);
}

/** Deletes the signed-in account and everything in it, through Settings. */
export async function deleteAccount(page: Page) {
  await page.goto("/settings");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Type “delete” to confirm").fill("delete");
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page).toHaveURL(/\/sign-in\?deleted=account$/, {
    timeout: 30_000,
  });
}

/** Opens the take's player and waits until the browser has read its audio. */
export async function loadAudio(page: Page, name: string) {
  await page.getByRole("button", { name: `Play ${name}` }).click();
  const audio = page.locator(`audio[aria-label="${name} recording"]`);
  await expect
    .poll(() => audio.evaluate((a: HTMLAudioElement) => a.readyState), {
      timeout: 30_000,
    })
    .toBeGreaterThanOrEqual(1);
  // A player the silencing missed would be heard.
  expect(await audio.evaluate((a: HTMLAudioElement) => a.muted)).toBe(true);
  return audio;
}
