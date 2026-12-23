import "server-only";

import { createHash } from "node:crypto";
import { connection } from "next/server";
import { serverKey } from "@/lib/database/keys";
import { allowPage } from "@/modules/sign-in/addresses";
import { connectorAddress, siteOrigin } from "./address";

/**
 * The sign-in of an AI app, by the rules that all of them follow: OAuth 2.1 with a proof key (RFC 7636), for apps that
 * introduce themselves (RFC 7591). The database keeps the apps, the codes and the keys, and decides.
 */
const base = "/api/connect-ai";

type Sent = Pick<Headers, "get">;

export const aboutConnector = (sent: Sent) => ({
  resource: connectorAddress(sent),
  authorization_servers: [siteOrigin(sent)],
  bearer_methods_supported: ["header"],
  resource_name: "DayDesk",
});

export const aboutSignIn = (sent: Sent) => {
  const origin = siteOrigin(sent);
  return {
    issuer: origin,
    authorization_endpoint: origin + allowPage,
    token_endpoint: `${origin}${base}/token`,
    registration_endpoint: `${origin}${base}/register`,
    revocation_endpoint: `${origin}${base}/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    authorization_response_iss_parameter_supported: true,
  };
};

/** Previews share the live database, and hold no server key. An assistant connects to the live site only. */
export async function isClosed() {
  // Asked with each visit: without this, Next.js would keep the answer from when the site was built.
  await connection();
  return process.env.VERCEL_ENV === "preview" || !serverKey();
}
export const closed = () => new Response("Not found", { status: 404 });

export const said = (status: number, body: unknown, more: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", Pragma: "no-cache", ...more } });
export const refused = (error: string, error_description: string) => said(400, { error, error_description });

/** What an app may send, read up to a size that no honest one needs. */
export async function readSmall(request: Request) {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.length;
    if (size > 16 * 1024) return undefined;
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

/** Apps that open on a computer by an address of their own. Never one that a browser would run or show by itself. */
const ownAddresses = ["cursor:"];

/**
 * An address where an app may have the person sent back to: on the internet with encryption, on the person's own
 * computer, or one of the few apps above.
 */
export function isReturnAddress(address: unknown): address is string {
  if (typeof address !== "string" || address.length > 500 || !URL.canParse(address)) return false;
  const { protocol, hostname, hash, username, password } = new URL(address);
  if (hash || address.endsWith("#") || username || password || /[\s\\<>"'`]/.test(address)) return false;
  const onThisComputer = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  return protocol === "https:" || (protocol === "http:" && onThisComputer) || ownAddresses.includes(protocol);
}

export const challengeOf = (proof: string) => createHash("sha256").update(proof).digest("base64url");
export const isId = (typed: unknown): typed is string =>
  typeof typed === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(typed);

/** The app may name the address that the key is for. If it does, it has to be ours. */
export const isForUs = (resource: string | null | undefined, sent: Sent) =>
  !resource ||
  resource.replace(/\/$/, "") === connectorAddress(sent) ||
  resource.replace(/\/$/, "") === siteOrigin(sent);

export type Keys = { key: string; renew: string; seconds: number };
export const keysFor = ({ key, renew, seconds }: Keys) =>
  said(200, { access_token: key, token_type: "Bearer", expires_in: seconds, refresh_token: renew });
