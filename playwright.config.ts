import { defineConfig, devices } from "@playwright/test";
import { localDatabase } from "./tests/e2e/local-database";
import {
  captcha,
  captchaPort,
  captchaSitePort,
  emailAddress,
  emailPort,
  errorCollectorDsn,
  fileStore,
  fileStorePort,
  previewPort,
  programReleases,
  pushAddress,
  pushKeys,
  sitePort,
  testAuthenticatorKey,
  testCronSecret,
} from "./tests/e2e/stand-ins";

const reuseExistingServer = !process.env.CI;

/** Starts the built site. The pages it was built with already hold the public settings. */
const site = (port: number, env: Record<string, string>) => ({
  // Without a host name: with one, Next.js takes the console's rewrite for another site and asks itself for ever.
  command: `npx next start -p ${port}`,
  url: `http://127.0.0.1:${port}/api/version`,
  reuseExistingServer,
  env: {
    SENTRY_DSN: errorCollectorDsn,
    CRON_SECRET: testCronSecret,
    EMAIL_API_URL: emailAddress,
    EMAIL_FROM: "DayDesk <hello@daydesk.test>",
    ZOHO_CPAAS_EMAIL_KEY: "stand-in",
    ...env,
  },
});

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/set-up.ts",
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 3,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${sitePort}`,
    trace: "retain-on-failure",
    timezoneId: "Asia/Kolkata",
    locale: "en-IN",
  },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } }],
  // Needs a build made with `npm run build:test`, because browser settings are fixed when the site is built.
  webServer: [
    site(sitePort, {
      SUPABASE_SECRET_KEY: localDatabase().serverKey,
      TOTP_ENCRYPTION_KEY: testAuthenticatorKey,
      ...fileStore,
      ...pushKeys,
      PUSH_ADDRESS: pushAddress,
      PROGRAM_RELEASES: programReleases,
    }),
    site(captchaSitePort, {
      SUPABASE_SECRET_KEY: localDatabase().serverKey,
      TOTP_ENCRYPTION_KEY: testAuthenticatorKey,
      ...captcha,
    }),
    site(previewPort, { SUPABASE_SECRET_KEY: "", TOTP_ENCRYPTION_KEY: "" }),
    { command: "node tests/e2e/email-stand-in.ts", url: `http://127.0.0.1:${emailPort}`, reuseExistingServer },
    { command: "node tests/e2e/push-stand-in.ts", url: pushAddress, reuseExistingServer },
    {
      command: "node tests/e2e/program-stand-in.ts",
      url: `${programReleases}/latest/download/program.json`,
      reuseExistingServer,
    },
    { command: "node tests/e2e/captcha-stand-in.ts", url: `http://127.0.0.1:${captchaPort}`, reuseExistingServer },
    { command: "node tests/e2e/file-store-stand-in.ts", url: `http://127.0.0.1:${fileStorePort}`, reuseExistingServer },
  ],
});
