import { asServer, run } from "@/lib/database/clients";
import {
  challengeOf,
  closed,
  isClosed,
  isForUs,
  isId,
  keysFor,
  readSmall,
  refused,
  type Keys,
} from "@/modules/ai/oauth";

/** Gives an app its keys: the first ones for the code that a person's Allow made, and new ones each hour. */
export async function POST(request: Request) {
  if (await isClosed()) return closed();
  const text = await readSmall(request);
  if (text === undefined) return refused("invalid_request", "Too long.");
  const asked = new URLSearchParams(text);
  const has = (name: string) => asked.get(name) ?? "";
  const app = has("client_id");
  if (!isId(app)) return refused("invalid_client", "This app isn't known here.");
  if (!isForUs(asked.get("resource"), request.headers))
    return refused("invalid_target", "This key would be for another address.");
  let keys: Keys | null;
  if (has("grant_type") === "authorization_code") {
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(has("code_verifier")))
      return refused("invalid_request", "code_verifier is missing.");
    keys = await run<Keys | null>(asServer(), "ai_code_use", {
      code: has("code"),
      app_id: app,
      return_to: has("redirect_uri"),
      challenge: challengeOf(has("code_verifier")),
    });
  } else if (has("grant_type") === "refresh_token") {
    keys = await run<Keys | null>(asServer(), "ai_key_renew", { renew: has("refresh_token"), app_id: app });
  } else return refused("unsupported_grant_type", "Use authorization_code or refresh_token.");
  return keys
    ? keysFor(keys)
    : refused("invalid_grant", "It was used, is too old, or the person ended it. Connect again.");
}
