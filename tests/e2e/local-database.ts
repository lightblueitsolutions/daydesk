import { execFileSync } from "node:child_process";

/** The temporary database's own addresses and made-up keys, which every copy of it shares. */
export function localDatabase() {
  const answer = execFileSync("npx", ["supabase", "status", "-o", "json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1", DO_NOT_TRACK: "1" },
  });
  const status = JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1));
  return {
    url: status.API_URL as string,
    publishableKey: status.PUBLISHABLE_KEY as string,
    serverKey: status.SECRET_KEY as string,
  };
}
