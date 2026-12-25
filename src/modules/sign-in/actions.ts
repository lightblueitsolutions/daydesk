"use server";

import { redirect } from "next/navigation";
import { isPerson } from "@/lib/captcha";
import { asPerson, asServer, refusedWith, run } from "@/lib/database/clients";
import { visitorAddress } from "@/lib/database/visitor";
import type { FormAnswer } from "@/ui/form";
import { sendDirect } from "@/modules/messages/send";
import { firstPage, signInPage } from "./addresses";
import { openInvitation } from "./data";
import {
  endSession,
  enter,
  failed,
  fingerprint,
  later,
  makeSignIn,
  newCode,
  secret,
  words,
  type Person,
} from "./server";
import {
  notSurePerson,
  passwordProblem,
  refusedPassword,
  tooManyTries,
  usernameProblem,
  wrongCode,
  wrongDetails,
} from "./words";

export type CodeAnswer = FormAnswer & { sent?: boolean };

type Start = {
  /** The random address that the sign-in service knows the person by. It never reaches the browser. */
  address: string | null;
  tries_left: number;
  wait_seconds: number;
  person?: string;
  owners?: { email: string; first_name: string }[];
};

const pause = (time: number) => new Promise((done) => setTimeout(done, time));

export async function signIn(_last: FormAnswer, typed: FormData): Promise<FormAnswer> {
  const name = words(typed, "name");
  const password = secret(typed, "password");
  const fields = {
    ...(!name && { name: "Enter your username or email." }),
    ...(!password && { password: "Enter your password." }),
  };
  if (Object.keys(fields).length) return { fields, typed: { name } };
  // Before anything is counted or looked up, so that a robot can't lock people out or learn who has an account.
  if (!(await isPerson(secret(typed, "captcha")))) return { problem: notSurePerson, typed: { name } };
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
        owners.map((owner) =>
          sendDirect({
            event: "signin.failed_web",
            to: { email: owner.email, name: owner.first_name },
            values: { employee_name: who },
          }),
        ),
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

export async function signOut() {
  await endSession(await asPerson());
  redirect("/sign-in");
}

/** Forgot password. The same form first sends a code and then takes it. */
export async function resetPassword(_last: CodeAnswer, typed: FormData): Promise<CodeAnswer> {
  return withCode("reset", typed, async (_address, id) => {
    const { error } = await asServer().auth.admin.updateUserById(id, { password: secret(typed, "password") });
    const refused = refusedPassword(error);
    if (refused) return codeAgain(typed, refused);
    if (error) throw error;
    redirect(signInPage({ say: "password-changed" }));
  });
}

/** The code is used up by now. The same one is kept again, so that only the password has to be chosen again.
 * That counts as sending one, so after a few refusals the person waits as after too many codes. */
async function codeAgain(typed: FormData, refused: string): Promise<CodeAnswer> {
  const name = words(typed, "name");
  const code = words(typed, "code");
  const kept = await run(asServer(), "code_request", {
    identifier: name,
    code_purpose: "reset",
    new_code_hash: fingerprint(code.replaceAll(" ", "")),
    from_ip: null,
  });
  const password = kept ? refused : `${refused} Your code is used up. Ask for a new one in 5 minutes.`;
  return { sent: true, fields: { password }, typed: { name, code } };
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
  work: (address: string, id: string) => Promise<CodeAnswer>,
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

type CodePurpose = "sign_in" | "reset";
const codeEvents = { sign_in: "signin.code", reset: "password.reset_requested" };

async function sendCode(purpose: CodePurpose, name: string, from_ip: string | null) {
  const code = newCode();
  const to = await run<{ email: string; first_name: string } | null>(asServer(), "code_request", {
    identifier: name,
    code_purpose: purpose,
    new_code_hash: fingerprint(code),
    from_ip,
  });
  if (to)
    await sendDirect({
      event: codeEvents[purpose],
      to: { email: to.email, name: to.first_name },
      values: { code, code_expiry: "10 minutes" },
    });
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
    const refused = refusedPassword(error);
    if (refused) return { fields: { password: refused } };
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
    const invitation = await openInvitation(secret(typed, "link"));
    if (invitation && "wait_seconds" in invitation)
      return { problem: tooManyTries(invitation.wait_seconds), typed: { username } };
    await run(server, "invite_claim", { link_hash, wanted_username: username });
    const address = await makeSignIn(password, (id) =>
      run(server, "invite_finish", { link_hash, new_auth_user_id: id }),
    );
    const person = await asPerson();
    if (!(await passwordIsRight(person, address, password))) redirect("/sign-in");
    return await enter(person, typed);
  } catch (error) {
    const refused = refusedPassword(error);
    if (refused) return { fields: { password: refused }, typed: { username } };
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
    const invitation = await openInvitation(link);
    if (!invitation || "wait_seconds" in invitation) return undefined;
    return await run<boolean>(asServer(), "username_free", { wanted, from_ip: await visitorAddress() });
  } catch {
    // Saving checks again, so a failure here only means there is no early answer.
    return undefined;
  }
}
