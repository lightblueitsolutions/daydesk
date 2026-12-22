import { defineConfig, devices } from "@playwright/test";
import { errorCollectorDsn, testCronSecret } from "./tests/e2e/stand-ins";

const port = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 3,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure", timezoneId: "Asia/Kolkata", locale: "en-IN" },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } }],
  // Needs a build made with `npm run build:test`, because browser settings are fixed when the site is built.
  webServer: {
    command: `npx next start -H 127.0.0.1 -p ${port}`,
    url: `http://127.0.0.1:${port}/api/version`,
    reuseExistingServer: !process.env.CI,
    env: { SENTRY_DSN: errorCollectorDsn, CRON_SECRET: testCronSecret },
  },
});
