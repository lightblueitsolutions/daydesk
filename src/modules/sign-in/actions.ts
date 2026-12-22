"use server";

import { createHash, randomInt, randomUUID } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import { cookies, headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { asPerson, asServer, DatabaseRefusal, refusedWith, run } from "@/lib/database/clients";
import { cookieDomain } from "@/lib/database/cookie";
import { siteHost, visitorAddress } from "@/lib/database/visitor";
import { sendEmail } from "@/lib/email";
import type { Me } from "@/modules/me/data";
import type { FormAnswer } from "@/ui/form";
import { arrivedCookie, firstPage, landing, safeNext, signInPage, siteAddress } from "./addresses";
import { deviceFrom } from "./device";
import { codeEmail, wrongPasswordsEmail, type CodePurpose } from "./emails";
import { passwordProblem, tooManyTries, usernameProblem, wrongCode, wrongDetails } from "./words";

export type CodeAnswer = FormAnswer & { sent?: boolean };

type Person = Awaited<ReturnType<typeof asPerson>>;
type Start = {
  /** The random address that the sign-in service knows the person by. It never reaches the browser. */
  address: string | null;
  tries_left: number;
  wait_seconds: number;
  person?: string;
  owners?: { email: string; first_name: string }[];
};

const words = (typed: FormData, name: string) => String(typed.get(name) ?? "").trim();
const secret = (typed: FormData, name: string) => String(typed.get(name) ?? "");
const fingerprint = (text: string) => createHash("sha256").update(text).digest("hex");
const pause = (time: number) => new Promise((done) => setTimeout(done, time));

/** Reports a failure and says something plain. Moving to another page also arrives as an error, and goes on. */
function failed(error: unknown, problem: string, typed: FormAnswer["typed"] = {}): FormAnswer {
  unstable_rethrow(error);
  Sentry.captureException(error);
  return { problem, typed };
}

/** Work that the person doesn't wait for, so its time and its failures don't tell a stranger who has an account. */
const later = (work: () => Promise<unknown>) =>
  after(() => work().catch((error) => void Sentry.captureException(error)));

export async function signIn(_last: FormAnswer, typed: FormData): Promise<FormAnswer> {
  const name = words(typed, "name");
  const password = secret(typed, "password");
  const fields = {
    ...(!name && { name: "Enter your username or email." }),
    ...(!password && { password: "Enter your password." }),
  };
  if (Object.keys(fields).length) return { fields, typed: { name } };
  try {
    // A name that nobody has is answered sooner. Waiting hides that.
    const longEnough = pause(600);
    const start = await run<Start>(asServer(), "sign_in_start", { identifier: name, from_ip: await visitorAddress() });
    if (start.wait_seconds > 0) return { problem: tooManyTries(start.wait_seconds), typed: { name } };
    const person = await asPerson();
    if (start.address && (await passwordIsRight(person, start.address, password))) return await enter(person, typed);
    const { owners = [], person: who = "" } = start;
    later(() =>
      Promise.all(
        owners.map((owner) => sendEmail(wrongPasswordsEmail({ email: owner.email, name: owner.first_name }, who))),
      ),
    );
    await longEnough;
    return { problem: start.tries_left > 0 ? wrongDetails(start.tries_left) : tooManyTries(900), typed: { name } };
  } catch (error) {
    return failed(error, "Couldn't sign in. Try again.", { name });
  }
}

async function passwordIsRight(person: Person, address: string, password: string) {
  const { error } = await person.auth.signInWithPassword({ email: address, password });
  if (error && error.code !== "invalid_credentials") throw error;
  return !error;
}

/** Starts the session behind a fresh sign-in token and opens the page the person wanted. */
async function enter(person: Person, typed: FormData): Promise<never> {
  const host = await siteHost();
  const next = safeNext(words(typed, "next"));
  const { must_change_password } = await run<{ must_change_password: boolean }>(person, "session_start", {
    ...deviceFrom((await headers()).get("user-agent") ?? ""),
    from_ip: await visitorAddress(),
  });
  if (must_change_password)
    redirect(next === "/" ? "/change-password" : `/change-password?${new URLSearchParams({ next })}`);
  const me = await run<Me | null>(person, "me");
  // Someone who has just signed in and sees nothing belongs to a locked company.
  if (!me) redirect("/locked");
  const wanted = words(typed, "site") === "work" ? "work" : "monitor";
  const site = me.rights.includes("monitoring.view") ? wanted : "work";
  // Read once by the next page, which shows it as a short message.
  (await cookies()).set(arrivedCookie, site === wanted ? "yes" : "work-instead", {
    maxAge: 60,
    sameSite: "lax",
    domain: cookieDomain(host),
  });
  redirect(`${siteAddress(site, host)}${landing(next)}`);
}

export async function signOut() {
  await endSession(await asPerson());
  redirect("/sign-in");
}

async function endSession(person: Person) {
  try {
    await run(person, "session_end");
  } catch (error) {
    // A sign-in that is no longer valid has nothing left to end. Anything else must not look like a sign-out.
    if (!(error instanceof DatabaseRefusal && [401, 403].includes(error.status))) throw error;
  }
  await person.auth.signOut({ scope: "local" });
}

/** Forgot password. The same form first sends a code and then takes it. */
export async function resetPassword(_last: CodeAnswer, typed: FormData): Promise<CodeAnswer> {
  return withCode("reset", typed, async (_address, id) => {
    const { error } = await asServer().auth.admin.updateUserById(id, { password: secret(typed, "password") });
    if (error) throw error;
    redirect(signInPage({ say: "password-changed" }));
  });
}

/** Sign in another way: with an emailed code. */
export async function signInWithCode(_last: CodeAnswer, typed: FormData): Promise<CodeAnswer> {
  return withCode("sign_in", typed, async (address) => {
    const link = await asServer().auth.admin.generateLink({ type: "magiclink", email: address });
    if (link.error) throw link.error;
    const person = await asPerson();
    const { error } = await person.auth.verifyOtp({ type: "email", token_hash: link.data.properties.hashed_token });
    if (error) throw error;
    return enter(person, typed);
  });
}

async function withCode(
  purpose: CodePurpose,
  typed: FormData,
  work: (address: string, id: string) => Promise<never>,
): Promise<CodeAnswer> {
  const name = words(typed, "name");
  if (!name) return { fields: { name: "Enter your username or email." } };
  if (words(typed, "step") === "send") {
    const from_ip = await visitorAddress();
    later(() => sendCode(purpose, name, from_ip));
    return { sent: true, typed: { name } };
  }
  const code = words(typed, "code").replaceAll(" ", "");
  const problems = {
    code: /^\d{6}$/.test(code) ? undefined : "Enter the 6-digit code.",
    password: purpose === "reset" ? passwordProblem(secret(typed, "password")) : undefined,
  };
  if (problems.code || problems.password) return { sent: true, fields: problems, typed: { name, code } };
  try {
    const used = await run<{
      ok: boolean;
      tries_left: number;
      wait_seconds?: number;
      address: string;
      auth_user_id: string;
    }>(asServer(), "code_use", { identifier: name, code_purpose: purpose, typed_code_hash: fingerprint(code) });
    const wrong = () => (used.wait_seconds ? tooManyTries(used.wait_seconds) : wrongCode(used.tries_left));
    if (!used.ok) return { sent: true, fields: { code: wrong() }, typed: { name } };
    return await work(used.address, used.auth_user_id);
  } catch (error) {
    return { sent: true, ...failed(error, "That didn't work. Ask for a new code and try again.", { name }) };
  }
}

async function sendCode(purpose: CodePurpose, name: string, from_ip: string | null) {
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const to = await run<{ email: string; first_name: string } | null>(asServer(), "code_request", {
    identifier: name,
    code_purpose: purpose,
    new_code_hash: fingerprint(code),
    from_ip,
  });
  if (to) await sendEmail(codeEmail({ email: to.email, name: to.first_name }, purpose, code));
}

/** The new password that comes first when an Admin asked for one. */
export async function changePassword(_last: FormAnswer, typed: FormData): Promise<FormAnswer> {
  const password = secret(typed, "password");
  const problem = passwordProblem(password);
  if (problem) return { fields: { password: problem } };
  if (password !== secret(typed, "again")) return { fields: { again: "The two passwords are different." } };
  try {
    const person = await asPerson();
    const session = await run<{ must_change_password: boolean } | null>(person, "session_check");
    if (!session) redirect(signInPage({ say: "ended" }));
    if (!session.must_change_password) redirect(firstPage);
    const { data, error } = await person.auth.updateUser({ password });
    if (error?.code === "same_password") return { fields: { password: "Choose a password you aren't using now." } };
    // The sign-in service wants a sign-in from the last day before it takes a new password.
    if (error?.code === "reauthentication_needed") {
      await endSession(person);
      redirect(signInPage({ say: "ended", next: words(typed, "next") }));
    }
    if (error) throw error;
    // A new password signs out every device, this one too.
    if (!(await passwordIsRight(person, data.user.email!, password))) redirect(signInPage({ say: "password-changed" }));
    return await enter(person, typed);
  } catch (error) {
    return failed(error, "Couldn't save the password. Try again.");
  }
}

export async function acceptInvitation(_last: FormAnswer, typed: FormData): Promise<FormAnswer> {
  const username = words(typed, "username");
  const password = secret(typed, "password");
  const link_hash = fingerprint(secret(typed, "link"));
  const fields = { username: usernameProblem(username), password: passwordProblem(password) };
  if (fields.username || fields.password) return { fields, typed: { username } };
  try {
    const server = asServer();
    await run(server, "invite_claim", { link_hash, wanted_username: username });
    const address = `${randomUUID()}@sign-in.daydesk.in`;
    const made = await server.auth.admin.createUser({ email: address, password, email_confirm: true });
    if (made.error) throw made.error;
    try {
      await run(server, "invite_finish", { link_hash, new_auth_user_id: made.data.user.id });
    } catch (error) {
      // Nobody's sign-in is left behind. If it did reach the person after all, the database refuses to remove it.
      later(() => server.auth.admin.deleteUser(made.data.user.id));
      throw error;
    }
    const person = await asPerson();
    if (!(await passwordIsRight(person, address, password))) redirect("/sign-in");
    return await enter(person, typed);
  } catch (error) {
    if (refusedWith(error, "expired")) redirect("/invite-expired");
    if (refusedWith(error, "duplicate"))
      return { fields: { username: "That username is taken. Try another." }, typed: { username } };
    return failed(error, "Couldn't save. Try again.", { username });
  }
}

/** For the live check beside the box. Someone with an invitation isn't signed in yet, so their link stands in. */
export async function usernameIsFree(wanted: string, link?: string) {
  if (usernameProblem(wanted)) return undefined;
  try {
    if (link === undefined) return await run<boolean>(await asPerson(), "username_free", { wanted, from_ip: null });
    const server = asServer();
    if (!(await run(server, "invite_open", { link_hash: fingerprint(link) }))) return undefined;
    return await run<boolean>(server, "username_free", { wanted, from_ip: await visitorAddress() });
  } catch {
    // Saving checks again, so a failure here only means there is no early answer.
    return undefined;
  }
}
