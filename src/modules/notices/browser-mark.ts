import "server-only";

import * as Sentry from "@sentry/nextjs";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { asPerson, run } from "@/lib/database/clients";
import { cookieOptions } from "@/lib/database/cookie";
import { siteHost } from "@/lib/database/visitor";

/** By this mark Monitor and Work know that they are open in the same browser. */
const cookie = "daydesk-browser";

export const browserMark = async () => (await cookies()).get(cookie)?.value;

/** Gives this browser its mark, or takes the one it has. A browser keeps it for 400 days at most. */
export async function markBrowser() {
  const mark = (await browserMark()) ?? randomBytes(24).toString("base64url");
  const options = { ...cookieOptions(await siteHost()), name: cookie, maxAge: 400 * 24 * 60 * 60 };
  (await cookies()).set({ ...options, value: mark });
  return mark;
}

/** Someone signed in here, so messages for the person before them stop, and their own go on. */
export async function signedInHere(person: Awaited<ReturnType<typeof asPerson>>) {
  const browser = await browserMark();
  if (!browser) return;
  // Nobody is kept out because this failed.
  await run(person, "push_here", { browser }).catch((error) => void Sentry.captureException(error));
}
