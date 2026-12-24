import "server-only";

import { captchaSiteKey, isPerson } from "@/lib/captcha";
import { sendNow } from "@/modules/messages/send";
import { tooManyTries } from "@/modules/sign-in/words";
import { authenticatorBox, box, form, type Answers } from "./boxes";
import { signInCodeEmail, type Told } from "./emails";
import { html } from "./html";
import { go, page } from "./page";
import { failed, secondStep, tellOfLock } from "./second-step";
import {
  ask,
  cookieOf,
  cookies,
  dropCookie,
  fingerprint,
  newCode,
  newToken,
  passwordIsRight,
  report,
  setCookie,
  type Visit,
} from "./visit";

/** Every wrong part gets these words. Nothing says which part it was. */
export const incorrect = "Sign-in details incorrect";
const notNow = "Couldn't sign in. Try again.";
const over = () => go("/sign-in?say=ended");

const said: Record<string, string> = {
  ended: "Your session has ended. Sign in again.",
  out: "You are signed out.",
  ready: "You are set up. Sign in now.",
};

/** Cloudflare's script fills this in, and adds what it found out to the form. Mostly nothing shows. */
const captchaBox = (siteKey: string) =>
  html`<div
    class="cf-turnstile"
    data-sitekey="${siteKey}"
    data-appearance="interaction-only"
    data-theme="light"
  ></div>`;

export const signInPage = ({ query }: Pick<Visit, "query">, answers: Answers = {}, siteKey = captchaSiteKey()) =>
  page({
    withCaptcha: Boolean(siteKey),
    title: "Sign in",
    problem: answers.problem,
    done: answers.problem ? undefined : said[query.get("say") ?? ""],
    body: form("/sign-in", "Continue", [
      box({ name: "email", label: "Email", type: "email", autocomplete: "username" }, answers),
      box({ name: "product_id", label: "Product ID" }),
      box({ name: "password", label: "Password", type: "password", autocomplete: "current-password" }),
      siteKey && captchaBox(siteKey),
    ]),
  });

export async function signIn(visit: Visit) {
  const { email = "", product_id = "", password = "" } = visit.typed;
  const again = (problem: string) => signInPage(visit, { typed: { email }, problem });
  // Before anything is counted, so that a robot can't lock a Product Admin out.
  if (!(await isPerson(visit.typed["cf-turnstile-response"] ?? "")))
    return again("Couldn't check that you aren't a robot. Reload the page and try again.");
  try {
    // An unknown email is answered sooner. Waiting hides that.
    const longEnough = new Promise((done) => setTimeout(done, 600));
    const token = newToken();
    const start = await ask<{ address: string | null; wait_seconds: number }>("console_sign_in_start", {
      typed_email: email,
      typed_product_id: product_id.trim(),
      sign_in_hash: fingerprint(token),
      from_ip: visit.from_ip,
      device: visit.device,
    });
    if (start.wait_seconds) return again(tooManyTries(start.wait_seconds));
    if (start.address && (await passwordIsRight(visit, start.address, password))) {
      await ask("console_password_right", { sign_in_hash: fingerprint(token), from_ip: visit.from_ip });
      return setCookie(go("/sign-in/authenticator"), cookies.signIn, token, 900);
    }
    const locked = await failed(visit, "details", { email, token: fingerprint(token) });
    await longEnough;
    return again(locked ? tooManyTries(1800) : incorrect);
  } catch (error) {
    report(error);
    return again(notNow);
  }
}

export const authenticatorPage = (_visit: unknown, problem?: string) =>
  page({
    title: "Authenticator code",
    problem,
    body: html`${form("/sign-in/authenticator", "Continue", authenticatorBox())}
      <p><a href="/sign-in">Start again</a></p>`,
  });

export async function useAuthenticator(visit: Visit) {
  try {
    const token = cookieOf(visit, cookies.signIn);
    const answer = await secondStep(visit, token);
    if (answer === "over") return over();
    if (answer !== "right") return authenticatorPage(visit, answer === "wrong" ? incorrect : answer.wait);
    return await sendCode(token);
  } catch (error) {
    report(error);
    return authenticatorPage(visit, notNow);
  }
}

/** Sends the emailed code. A failure is said on the next page, where the code can be asked for again. */
async function sendCode(token: string) {
  const code = newCode();
  const to = await ask<(Partial<Told> & { wait_seconds: number }) | null>("console_code_send", {
    sign_in_hash: token,
    new_code_hash: fingerprint(code),
  });
  if (!to) return over();
  if (!to.email) return go("/sign-in/email-code?say=wait");
  try {
    await sendNow(signInCodeEmail({ email: to.email, name: to.name! }, code));
    return go("/sign-in/email-code");
  } catch (error) {
    report(error);
    return go("/sign-in/email-code?say=not-sent");
  }
}

const aboutTheCode: Record<string, string> = {
  "not-sent": "We couldn't send the email. Try again.",
  wait: "3 codes were sent in 5 minutes. Wait a few minutes, then ask for a new one.",
};

export const emailCodePage = ({ query }: Visit, problem = aboutTheCode[query.get("say") ?? ""]) =>
  page({
    title: "Emailed code",
    problem,
    body: html`${problem !== aboutTheCode["not-sent"] && html`<p>We sent a 6-digit code to your email. It works for 10 minutes.</p>`}
      ${form(
        "/sign-in/email-code",
        "Sign in",
        box({ name: "code", label: "Emailed code", digits: true, autocomplete: "one-time-code" }),
      )}
      <br />
      ${form("/sign-in/new-code", "Send a new code", null)}
      <p><a href="/sign-in">Start again</a></p>`,
  });

export async function sendNewCode(visit: Visit) {
  try {
    return await sendCode(cookieOf(visit, cookies.signIn));
  } catch (error) {
    report(error);
    return emailCodePage(visit, aboutTheCode["not-sent"]);
  }
}

export async function useEmailCode(visit: Visit) {
  try {
    const session = newToken();
    const answer = await ask<{
      ok: boolean;
      over: boolean;
      wait_seconds: number;
      new_code_needed: boolean;
      tell: Told[];
    }>("console_code_use", {
      sign_in_hash: cookieOf(visit, cookies.signIn),
      typed_code_hash: fingerprint((visit.typed.code ?? "").replace(/\s/g, "")),
      new_session_hash: fingerprint(session),
      from_ip: visit.from_ip,
      device: visit.device,
    });
    if (answer.over) return over();
    if (answer.ok) return dropCookie(setCookie(go("/"), cookies.session, session), cookies.signIn);
    if (tellOfLock(answer.tell)) return emailCodePage(visit, tooManyTries(1800));
    if (answer.wait_seconds) return emailCodePage(visit, tooManyTries(answer.wait_seconds));
    return emailCodePage(visit, answer.new_code_needed ? `${incorrect}. Ask for a new code.` : incorrect);
  } catch (error) {
    report(error);
    return emailCodePage(visit, notNow);
  }
}

export async function signOut(visit: Visit) {
  await ask("console_session_end", { session_hash: cookieOf(visit, cookies.session) });
  return dropCookie(go("/sign-in?say=out"), cookies.session);
}
