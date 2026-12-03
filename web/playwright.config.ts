import { defineConfig, devices } from "@playwright/test";

// Not 3000: another local app there would be silently reused as the server under test.
const port = process.env.E2E_PORT ?? "3100";
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  reporter: "list",
  use: { baseURL },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    command: "pnpm dev",
    url: baseURL,
    env: { PORT: port },
    reuseExistingServer: !process.env.CI,
  },
});
