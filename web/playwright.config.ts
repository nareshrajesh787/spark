import { defineConfig, devices } from "@playwright/test";

// Not 3000: another local app is often there.
const port = process.env.E2E_PORT ?? "3100";
// A deployment to test instead of the local harness. Never point it at
// production: the tests create and delete accounts.
const remote = process.env.E2E_BASE_URL;
const baseURL = remote ?? `http://localhost:${port}`;
const PRODUCTION_HOST = "spark-orcin-one.vercel.app";
if (remote && new URL(remote).hostname === PRODUCTION_HOST) {
  throw new Error(`E2E_BASE_URL must not be production (${PRODUCTION_HOST})`);
}

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  // One at a time against a deployment, for its rate limits and quotas.
  workers: remote ? 1 : undefined,
  // The development server compiles each page when it is first asked for.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: { baseURL, permissions: ["microphone"] },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Chromium records its fake device; WebKit has its own mock one.
        launchOptions: {
          args: [
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            // No sound from the machine running the tests. WebKit has no such
            // switch: see `silence` in `e2e/support.ts`.
            "--mute-audio",
          ],
        },
      },
    },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "mobile-safari", use: { ...devices["iPhone 13"] } },
  ],
  webServer: remote
    ? undefined
    : {
        // No cloud services and no `.env.local`: see `e2e/harness/start.mjs`.
        command: "node e2e/harness/start.mjs",
        url: baseURL,
        env: { PORT: port },
        // Another server on the port might hold real credentials.
        reuseExistingServer: false,
        timeout: 120_000,
      },
});
