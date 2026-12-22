import { defineConfig, devices } from "@playwright/test";

/** Reads the live site after a release. It never signs in and never changes anything. */
export default defineConfig({
  testDir: "tests/live",
  reporter: [["list"]],
  timeout: 12 * 60_000,
  workers: 1,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: process.env.LIVE_URL ?? "https://www.daydesk.in",
    viewport: { width: 1280, height: 800 },
    timezoneId: "Asia/Kolkata",
    locale: "en-IN",
  },
});
