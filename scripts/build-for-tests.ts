/** Builds the site with stand-in settings, for the browser tests. The temporary database must be running. */
import { spawnSync } from "node:child_process";
import { localDatabase } from "../tests/e2e/local-database.ts";
import { errorCollectorDsn, fileStore, pushKeys } from "../tests/e2e/stand-ins.ts";

const { url, publishableKey } = localDatabase();
const { status } = spawnSync("npx", ["next", "build"], {
  stdio: "inherit",
  env: {
    ...process.env,
    APP_VERSION: "test",
    FILE_STORE_ADDRESS: fileStore.FILE_STORE_ADDRESS,
    FIXTURES: "on",
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: pushKeys.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    NEXT_PUBLIC_SENTRY_DSN: errorCollectorDsn,
    NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
  },
});
process.exitCode = status ?? 1;
