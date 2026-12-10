import { defineConfig, devices } from "@playwright/test";

// One identity per run, handed to the workers through the environment. The API caps how many
// upcoming bookings an identity holds, so a fixed one fills up over runs on a kept database.
const e2eUserId = (process.env.E2E_USER_ID ??= `e2e-user-${Date.now().toString(36)}`);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:8080",
    // Controlled test identity assertion; production identity is supplied upstream.
    extraHTTPHeaders: { "X-User-Id": e2eUserId },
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
