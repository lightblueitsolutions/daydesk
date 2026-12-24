import "server-only";

import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import { cookies, headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { asPerson, asServer, DatabaseRefusal, run } from "@/lib/database/clients";
import { cookieDomain, cookieOptions } from "@/lib/database/cookie";
import { serverKey } from "@/lib/database/keys";
import { siteHost, visitorAddress, visitorPlace } from "@/lib/database/visitor";
import type { Me } from "@/modules/me/data";
import { secondStepWording } from "@/modules/messages/events";
import { sendDirect } from "@/modules/messages/send";
import { signedInHere } from "@/modules/notices/browser-mark";
import type { FormAnswer } from "@/ui/form";
import {
  arrivedCookie,
  landing,
  lastSiteCookie,
  safeNext,
  signInPage,
  siteAddress,
  siteAt,
  siteOf,
  stepPage,
  steps,
} from "./addresses";
import { deviceFrom } from "./device";

export type Person = Awaited<ReturnType<typeof asPerson>>;

export const words = (typed: FormData, name: string) => String(typed.get(name) ?? "").trim();
export const secret = (typed: FormData, name: string) => String(typed.get(name) ?? "");
export const fingerprint = (text: string) => createHash("sha256").update(text).digest("hex");
export const newCode = () => String(randomInt(1_000_000)).padStart(6, "0");

/** Reports a failure and says something plain. Moving to another page also arrives as an error, and goes on. */
export function failed(error: unknown, problem: string, typed: FormAnswer["typed"] = {}): FormAnswer {
  unstable_rethrow(error);
  Sentry.captureException(error);
  return { problem, typed };
}

/** Work that the person doesn't wait for, so its time and its failures don't tell a stranger who has an account. */
export const later = (work: () => Promise<unknown>) =>
  after(() => work().catch((error) => void Sentry.captureException(error)));

type Owed = { must_change_password: boolean; second_step: "code" | "set_up" | null };
type Check = Owed & { locked: boolean };
type Going = { next?: string };

/** The page a person still owes, or nothing when everything is open to them. */
function owedPage({ must_change_password, second_step }: Owed, going: Going) {
  if (must_change_password) return stepPage(steps.newPassword, going);
  if (second_step) return stepPage(second_step === "code" ? steps.code : steps.setUp, going);
}

/** Where someone goes whose session stopped answering: to the sign-in, to what they still owe, or to the locked page. */
export async function wayBack(next?: string) {
  const check = await run<Check | null>(await asPerson(), "session_check");
  if (!check) return signInPage({ say: "ended", next });
  return owedPage(check, { next }) ?? (check.locked ? "/locked" : landing(next));
}

/** Starts the session behind a fresh sign-in token and opens the page the person wanted. */
export async function enter(person: Person, typed: FormData): Promise<never> {
  const going = { next: words(typed, "next") };
  const owed = await run<Owed>(person, "session_start", {
    ...deviceFrom((await headers()).get("user-agent") ?? ""),
    from_ip: await visitorAddress(),
    place: await visitorPlace(),
    computer: (await cookies()).get(computerCookie)?.value ?? null,
  });
  if (owed.second_step && !serverKey()) {
    // A preview link opens the demo company only, and holds nothing to check a second step with.
    await run(person, "second_step_skip");
    owed.second_step = null;
  }
  if (!owed.must_change_password && owed.second_step === "code") {
    const mine = await run<{ session: string; method: string }>(person, "my_two_factor");
    if (mine.method === "email") {
      later(() => sendSecondStep(mine.session));
      redirect(stepPage(steps.code, { ...going, by: "sent" }));
    }
  }
  const page = owedPage(owed, going);
  return page ? redirect(page) : arrive(person, going);
}

/** Opens DayDesk to someone who owes nothing more. */
export async function arrive(person: Person, going: Going): Promise<never> {
  const [host, jar] = await Promise.all([siteHost(), cookies()]);
  const me = await run<Me | null>(person, "me");
  // Someone who owes nothing and still sees nothing belongs to a locked company.
  if (!me) redirect("/locked");
  await signedInHere(person);
  // The page they asked for opens at the address of its module. The first page finds its own way from there.
  const wanted = siteOf(safeNext(going.next)) ?? siteAt(host, jar.get(lastSiteCookie)?.value);
  const site = !me.modules.work ? "monitor" : me.rights.includes("monitoring.view") ? wanted : "work";
  // Read once by the next page, which shows it as a short message.
  jar.set(arrivedCookie, "yes", {
    maxAge: 60,
    sameSite: "lax",
    domain: cookieDomain(host),
  });
  redirect(`${siteAddress(site, host)}${landing(going.next)}`);
}

/**
 * Makes a sign-in with this password and ties it to a person. The sign-in service knows it by the random address that
 * comes back, so that nobody can go there directly.
 */
export async function makeSignIn(password: string, tie: (id: string) => Promise<unknown>) {
  const { admin } = asServer().auth;
  const address = `${randomUUID()}@sign-in.daydesk.in`;
  const made = await admin.createUser({ email: address, password, email_confirm: true });
  if (made.error) throw made.error;
  const { id } = made.data.user;
  try {
    await tie(id);
  } catch (error) {
    // Nobody's sign-in is left behind. If it did reach the person after all, the database refuses to remove it.
    later(() => admin.deleteUser(id));
    throw error;
  }
  return address;
}

export async function endSession(person: Person) {
  try {
    await run(person, "session_end");
  } catch (error) {
    // A sign-in that is no longer valid has nothing left to end. Anything else must not look like a sign-out.
    if (!(error instanceof DatabaseRefusal && [401, 403].includes(error.status))) throw error;
  }
  await person.auth.signOut({ scope: "local" });
}

export async function sendSecondStep(session: string) {
  const code = newCode();
  const to = await run<{ email: string; first_name: string } | null>(asServer(), "two_factor_send", {
    session,
    new_code_hash: fingerprint(code),
  });
  if (to)
    await sendDirect({
      event: "signin.code",
      to: { email: to.email, name: to.first_name },
      values: { code, code_expiry: "10 minutes" },
      standard: secondStepWording,
    });
}

const computerCookie = "daydesk-computer";

/** Makes the mark that a remembered computer keeps. The database learns only its fingerprint. */
export function newComputer(days: number) {
  const mark = randomBytes(32).toString("base64url");
  return {
    fingerprint: fingerprint(mark),
    keep: async () => {
      const options = { ...cookieOptions(await siteHost()), name: computerCookie, maxAge: days * 24 * 60 * 60 };
      (await cookies()).set({ ...options, value: mark });
    },
  };
}
