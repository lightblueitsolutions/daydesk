import "server-only";

import { randomUUID } from "node:crypto";
import { asServer, refusedWith } from "@/lib/database/clients";
import { appLink, decryptSecret, encryptSecret, newBackupCodes, newSecret, qrCode, stepOfCode } from "@/lib/two-factor";
import { passwordProblem, refusedPassword, tooManyTries } from "@/modules/sign-in/words";
import { box, form, type Answers } from "./boxes";
import { html } from "./html";
import { go, page } from "./page";
import { failed } from "./second-step";
import { incorrect } from "./sign-in";
import { ask, cookieOf, cookies, dropCookie, fingerprint, newToken, report, setCookie, type Visit } from "./visit";

type Step = { step: "details" } | { step: "authenticator"; admin_id: string; secret: string; email: string };

const linkOf = (visit: Visit) => fingerprint(visit.path[1] ?? "");
const addressOf = (visit: Visit) => `/set-up/${encodeURIComponent(visit.path[1] ?? "")}`;
const ended = () =>
  page({
    title: "This link has ended",
    body: html`<p>It works for 7 days and once only. Ask for a new one.</p>`,
    status: 410,
  });

/** One address for the whole set-up: name and password first, then the authenticator, then the backup codes. */
export async function setUpPage(visit: Visit) {
  const now = await ask<Step | null>("console_set_up_open", {
    link_hash: linkOf(visit),
    browser_hash: cookieOf(visit, cookies.setUp),
  });
  if (!now) return ended();
  return now.step === "details" ? detailsPage(visit) : appPage(visit, now);
}

const detailsPage = (visit: Visit, answers: Answers = {}) =>
  page({
    title: "Set up your console sign-in",
    problem: answers.problem ?? (answers.problems && "Look at the boxes below."),
    body: form(
      addressOf(visit),
      "Continue",
      [
        box({ name: "product_id", label: "Product ID" }, { problems: answers.problems }),
        box({ name: "name", label: "Name", autocomplete: "name" }, answers),
        box(
          { name: "email", label: "Email", type: "email", hint: "Codes are sent here each time you sign in." },
          answers,
        ),
        box(
          {
            name: "password",
            label: "Password",
            type: "password",
            hint: "At least 12 characters, with a capital letter, a small letter and a digit.",
            autocomplete: "new-password",
          },
          answers,
        ),
        box({ name: "again", label: "Password again", type: "password", autocomplete: "new-password" }, answers),
      ],
      { step: "details" },
    ),
  });

function appPage(
  visit: Visit,
  { secret, admin_id, email }: Extract<Step, { step: "authenticator" }>,
  problem?: string,
) {
  const plain = decryptSecret(secret, admin_id);
  const { size, path } = qrCode(appLink(plain, email, "DayDesk Admin console"));
  return page({
    title: "Set up your authenticator app",
    problem,
    body: html`<p>Scan this with an authenticator app on your phone, then type the 6 digits it shows.</p>
      <svg
        role="img"
        aria-label="QR code for the authenticator app"
        width="240"
        height="240"
        viewBox="0 0 ${size} ${size}"
      >
        <path d="${path}" />
      </svg>
      <p>If you can't scan it, type this key into the app: <code>${plain.match(/.{4}/g)!.join(" ")}</code></p>
      ${form(
        addressOf(visit),
        "Continue",
        box({ name: "code", label: "Authenticator code", digits: true, autocomplete: "one-time-code" }),
        { step: "authenticator" },
      )}`,
  });
}

export const codesList = (codes: string[]) =>
  html`<p>
      Each code works once in place of your authenticator app. Save them in your password manager now. They are never
      shown again.
    </p>
    <ul>
      ${codes.map((code) => html`<li><code>${code}</code></li>`)}
    </ul>`;

export const savedTick = html`<p>
  <input type="checkbox" id="saved" name="saved" required />
  <label class="tick" for="saved">I have saved these codes</label>
</p>`;

export async function setUp(visit: Visit) {
  try {
    if (visit.typed.step === "details") return await saveDetails(visit);
    const link = { link_hash: linkOf(visit), browser_hash: cookieOf(visit, cookies.setUp) };
    if (visit.typed.step === "finish") {
      await ask("console_set_up_finish", link);
      return dropCookie(go("/sign-in?say=ready"), cookies.setUp);
    }
    const now = await ask<Step | null>("console_set_up_open", link);
    if (now?.step !== "authenticator") return now ? detailsPage(visit) : ended();
    const time_step = stepOfCode(decryptSecret(now.secret, now.admin_id), (visit.typed.code ?? "").replaceAll(" ", ""));
    const codes = newBackupCodes();
    const right =
      time_step !== null &&
      (await ask<boolean>("console_set_up_confirm", { ...link, time_step, code_hashes: codes.map(fingerprint) }));
    if (!right) return appPage(visit, now, "Code incorrect. Use the newest code in the app.");
    return page({
      title: "Save your backup codes",
      body: html`${codesList(codes)} ${form(addressOf(visit), "Finish", savedTick, { step: "finish" })}`,
    });
  } catch (error) {
    if (refusedWith(error, "expired")) return ended();
    report(error);
    return detailsPage(visit, { typed: visit.typed, problem: "Couldn't save. Try again." });
  }
}

async function saveDetails(visit: Visit) {
  const { product_id = "", name = "", email = "", password = "", again = "" } = visit.typed;
  const refuse = (answers: Answers) => detailsPage(visit, { typed: { name, email }, ...answers });
  const start = await ask<{ ok: boolean; wait_seconds: number; admin_id: string; auth_user_id: string | null }>(
    "console_set_up_start",
    { link_hash: linkOf(visit), typed_product_id: product_id.trim(), from_ip: visit.from_ip },
  );
  if (start.wait_seconds) return refuse({ problem: tooManyTries(start.wait_seconds) });
  if (!start.ok) {
    const locked = await failed(visit, "details", { token: linkOf(visit) });
    return refuse({ problem: locked ? tooManyTries(1800) : incorrect });
  }
  const problems = Object.fromEntries(
    Object.entries({
      name: name.trim().length < 2 && "Enter your name.",
      email: !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) && "Enter an email address.",
      password: password.length < 12 ? "Use at least 12 characters." : passwordProblem(password),
      again: password !== again && "The two passwords are different.",
    }).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );
  if (Object.keys(problems).length) return refuse({ problems });

  const { admin } = asServer().auth;
  // The sign-in service never learns the email address: it knows the person by a random one.
  const made = start.auth_user_id
    ? await admin.updateUserById(start.auth_user_id, { password })
    : await admin.createUser({ email: `${randomUUID()}@sign-in.daydesk.in`, password, email_confirm: true });
  const refused = refusedPassword(made.error);
  if (refused) return refuse({ problems: { password: refused } });
  if (made.error) throw made.error;
  const browser = newToken();
  try {
    await ask("console_set_up_save", {
      link_hash: linkOf(visit),
      browser_hash: fingerprint(browser),
      new_name: name,
      new_email: email,
      new_auth_user_id: made.data.user.id,
      new_secret: encryptSecret(newSecret(), start.admin_id),
    });
  } catch (error) {
    if (!start.auth_user_id) await admin.deleteUser(made.data.user.id).catch(report);
    if (refusedWith(error, "duplicate"))
      return refuse({ problems: { email: "Another Product Admin has this email. Use another one." } });
    throw error;
  }
  return setCookie(go(addressOf(visit)), cookies.setUp, browser, 3600);
}
