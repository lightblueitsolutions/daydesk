import "server-only";

import { generateRequestDetails } from "web-push";
import type { Browser } from "./written";

type Told = { title: string; body: string; link: string; tag: string };

const keys = () => {
  const { NEXT_PUBLIC_VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = process.env;
  return publicKey && privateKey ? { publicKey, privateKey, subject: "https://monitor.daydesk.in" } : undefined;
};
export const pushIsSetUp = () => keys() !== undefined;

/** The services of Chrome and Edge on Android, Firefox, Safari, and Edge on Windows. */
const services =
  /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;

/** The page sends this address, so it could be any. Only a browser's own service gets a request from the server. */
export function mayBePushedTo(address: string) {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, port, username, password, origin } = new URL(address);
  // PUSH_ADDRESS is only for the automatic tests, which have a stand-in.
  if (process.env.PUSH_ADDRESS && origin === process.env.PUSH_ADDRESS) return true;
  return protocol === "https:" && !port && !username && !password && services.test(hostname);
}

/** Tells one browser. "gone" means that it takes no more messages; anything else than "sent" is what went wrong. */
export async function sendPush({ endpoint, public_key, secret }: Browser, told: Told) {
  if (!mayBePushedTo(endpoint)) return "gone";
  const request = generateRequestDetails(
    { endpoint, keys: { p256dh: public_key, auth: secret } },
    JSON.stringify(told),
    { vapidDetails: keys(), TTL: 24 * 60 * 60 },
  );
  const { "Content-Length": _length, ...headers } = request.headers;
  const answer = await fetch(endpoint, {
    method: "POST",
    headers: headers as Record<string, string>,
    body: new Uint8Array(request.body!),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
  if (!answer) return "no_answer";
  if (answer.ok) return "sent";
  return [404, 410].includes(answer.status) ? "gone" : `answered_${answer.status}`;
}
