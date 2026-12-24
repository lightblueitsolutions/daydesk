import "server-only";

import * as Sentry from "@sentry/nextjs";
import { pasted } from "./pasted";
import { within } from "./within";

/**
 * Cloudflare Turnstile tells people from robots at the two sign-ins. It is on when both keys are there, which is only on
 * the live site. The site key is public, and is always the shorter one: in each other's place, the page would show the
 * secret, so then both count as missing.
 */
function keys() {
  // Taken out like this, Next.js doesn't write the site key into the build, so one build works with and without.
  const { NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY, CLOUDFLARE_TURNSTILE_SECRET_KEY } = process.env;
  const site = pasted(NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY);
  const secret = pasted(CLOUDFLARE_TURNSTILE_SECRET_KEY);
  if (!site || !secret) return undefined;
  if (site.length < secret.length) return { site, secret };
  Sentry.captureException(new Error("The check for robots is off: its two keys can't be right"));
}

export const captchaSiteKey = () => keys()?.site;

/** What Cloudflare says when it did check the token, and it is no good. */
const refusals = ["missing-input-response", "invalid-input-response", "timeout-or-duplicate", "bad-request"];

/**
 * Asks Cloudflare whether this token came from a person. Only a clear no refuses. When Cloudflare can't answer, or
 * doesn't know our key, everyone gets in as before: the limit on wrong passwords still stands. That is why it is asked
 * about an empty token too.
 */
export async function isPerson(token: string): Promise<boolean> {
  const known = keys();
  if (!known) return true;
  // A robot chooses what it sends, and Cloudflare may stumble over something odd.
  const response = /^[\w.-]{1,2048}$/.test(token) ? token : "";
  // The visitor's address isn't sent: it can differ, because many phones reach Cloudflare and us by different networks.
  const body = new URLSearchParams({ secret: known.secret, response });
  try {
    // TURNSTILE_ADDRESS is only for the automatic tests, which have a stand-in.
    const address = process.env.TURNSTILE_ADDRESS ?? "https://challenges.cloudflare.com/turnstile/v0/siteverify";
    const answer = await within(
      5000,
      fetch(address, { method: "POST", body, signal: AbortSignal.timeout(6000) }).then((sent) => sent.json()),
    );
    if (answer?.success === true) return true;
    const codes: unknown[] = answer?.["error-codes"] ?? [];
    if (codes.length && codes.every((code) => refusals.includes(String(code)))) return false;
    throw new Error(`Cloudflare couldn't check a sign-in: ${answer ? codes.join(", ") || "no reason" : "no answer"}`);
  } catch (error) {
    Sentry.captureException(error);
    return true;
  }
}
