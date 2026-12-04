import { defineConfig, devices } from "@playwright/test";

// Not 3000: another local app is often there.
const port = process.env.E2E_PORT ?? "3100";
// A deployment to test instead of the local harness. Never point it at
// production: the tests create and delete accounts.
const remote = process.env.E2E_BASE_URL;
const baseURL = remote ?? `http://localhost:${port}`;
// A second copy of the app, with feedback switched on and stand-in providers.
const feedbackPort = String(Number(port) + 1);
const FEEDBACK = /feedback\.spec\.ts/;
const PRODUCTION_HOST = "spark-orcin-one.vercel.app";
if (remote && new URL(remote).hostname === PRODUCTION_HOST) {
  throw new Error(`E2E_BASE_URL must not be production (${PRODUCTION_HOST})`);
}

const browsers = [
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
];

/** The app with no cloud services and no `.env.local`: `e2e/harness/start.mjs`. */
function harness(port: string, analysis: boolean) {
  return {
    command: "node e2e/harness/start.mjs",
    url: `http://localhost:${port}`,
    env: {
      PORT: port,
      HARNESS_ANALYSIS: String(analysis),
      HARNESS_DELAY_MS: "1500",
    },
    // Another server on the port might hold real credentials.
    reuseExistingServer: false,
    timeout: 120_000,
  };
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
    ...browsers.map((project) => ({ ...project, testIgnore: FEEDBACK })),
    // A deployment has no stand-ins, so feedback is tried on the harness only.
    ...(remote
      ? []
      : browsers.map(({ name, use }) => ({
          name: `feedback-${name}`,
          testMatch: FEEDBACK,
          use: { ...use, baseURL: `http://localhost:${feedbackPort}` },
        }))),
  ],
  webServer: remote
    ? undefined
    : [harness(port, false), harness(feedbackPort, true)],
});
