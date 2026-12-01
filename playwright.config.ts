import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  timeout: 165 * 60 * 1000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: process.env.E2E_BASE_URL || "https://clipforge-ai-ava2lon.vercel.app",
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // The authenticated lifecycle can run for hours. A retained video grows
    // linearly with test duration and can exceed GitHub's artifact size cap.
    // Keep the failure screenshot and trace; they are sufficient for diagnosis.
    video: "off",
  },
});
