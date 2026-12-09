import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright configuration for the PriorArt-Hunter Pro smoke suite.
 *
 *   npx playwright test infra/e2e --config infra/e2e/playwright.config.ts
 *
 * The suite expects a running server (`npm start`) on BASE_URL.
 */
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts/,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: "npm start",
        url: `${BASE_URL}/api/health`,
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
