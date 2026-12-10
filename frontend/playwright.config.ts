import { defineConfig, devices } from "@playwright/test";

// One id per run, handed to global setup and the workers through the environment: the run's
// doctor, staff and patient accounts carry it, so runs never share data on a kept database.
process.env.E2E_RUN_ID ??= Date.now().toString(36);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // Every browser of a run reaches Nginx from one address; more workers than this break the API
  // flood guard (20 requests a second, bursts of 40) on their own.
  workers: process.env.CI ? 1 : 2,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:8080",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: /rate-limit\.spec\.ts/,
    },
    {
      // Floods the API on purpose, so it starts only once every other test has finished.
      name: "rate-limit",
      testMatch: /rate-limit\.spec\.ts/,
      dependencies: ["chromium"],
    },
  ],
});
