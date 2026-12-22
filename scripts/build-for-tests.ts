/** Builds the site with stand-in settings, for the browser tests. */
import { spawnSync } from "node:child_process";
import { errorCollectorDsn } from "../tests/e2e/stand-ins.ts";

const { status } = spawnSync("npx", ["next", "build"], {
  stdio: "inherit",
  env: {
    ...process.env,
    APP_VERSION: "test",
    FIXTURES: "on",
    NEXT_PUBLIC_SENTRY_DSN: errorCollectorDsn,
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  },
});
process.exitCode = status ?? 1;
