import "server-only";

import { createHash, randomBytes, randomInt } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import { createClient } from "@supabase/supabase-js";
import { after, type NextRequest } from "next/server";
import { asServer, run } from "@/lib/database/clients";
import { databaseUrl, publishableKey } from "@/lib/database/keys";
import { signInFetch } from "@/lib/database/sign-in-fetch";
import { addressIn } from "@/lib/database/visitor";
import type { Email } from "@/lib/email";
import { sendNow } from "@/modules/messages/send";
import { deviceFrom } from "@/modules/sign-in/device";

/** One request to the console. */
export type Visit = {
  request: NextRequest;
  path: string[];
  query: URLSearchParams;
  /** What the form sent. Empty when a page is only opened. */
  typed: Record<string, string>;
  from_ip: string | null;
  device: string;
};

export async function visitOf(request: NextRequest, path: string[]): Promise<Visit> {
  const { device, browser } = deviceFrom(request.headers.get("user-agent") ?? "");
  const typed: Record<string, string> = {};
  // A form that can't be read counts as an empty one.
  const sent = request.method === "POST" ? await request.formData().catch(() => []) : [];
  for (const [name, value] of sent) if (typeof value === "string") typed[name] = value;
  return {
    request,
    path,
    query: request.nextUrl.searchParams,
    typed,
    from_ip: addressIn(request.headers),
    device: `${browser} on ${device}`,
  };
}

// The browser sends these to the console's own address only, never with a link from another site, and never to a script.
export const cookies = {
  session: "__Host-daydesk-console",
  signIn: "__Host-daydesk-console-sign-in",
  setUp: "__Host-daydesk-console-set-up",
};

export function setCookie(answer: Response, name: string, value: string, seconds?: number) {
  const ends = seconds === undefined ? "" : `; Max-Age=${seconds}`;
  answer.headers.append("set-cookie", `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict${ends}`);
  return answer;
}
export const dropCookie = (answer: Response, name: string) => setCookie(answer, name, "", 0);

export const fingerprint = (text: string) => createHash("sha256").update(text).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
export const newCode = () => String(randomInt(1_000_000)).padStart(6, "0");

/** The fingerprint of a cookie, which is all that the database knows of it. */
export const cookieOf = (visit: Visit, name: string) => fingerprint(visit.request.cookies.get(name)?.value ?? "");

/** Runs one of the console's database functions. */
export const ask = <T>(name: string, values: Record<string, unknown>) => run<T>(asServer(), name, values);

export const report = (error: unknown) => void Sentry.captureException(error);

/** Emails that nobody waits for. */
export const tell = (emails: Email[]) => after(() => Promise.all(emails.map((email) => sendNow(email))).catch(report));

/** Asks the sign-in service whether a password is right, and ends that sign-in at once. It never reaches the browser. */
export async function passwordIsRight(visit: Visit, address: string, password: string) {
  const { auth } = createClient(databaseUrl(), publishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: signInFetch(visit.from_ip) },
  });
  const { error } = await auth.signInWithPassword({ email: address, password });
  if (error && error.code !== "invalid_credentials") throw error;
  if (!error) await auth.signOut({ scope: "local" });
  return !error;
}
