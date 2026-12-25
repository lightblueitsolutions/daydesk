"use server";

import { redirect } from "next/navigation";
import { asPerson, asServer, DatabaseRefusal, run, sessionEnded } from "@/lib/database/clients";
import { getMyCompany, getWords } from "@/modules/company/mine";
import { getMe } from "@/modules/me/data";
import { change, openSettings, type Changed } from "@/modules/settings/server";
import { sendDirect, sendNow } from "@/modules/messages/send";
import { newAddressEmail, oldAddressEmail } from "@/modules/sign-in/emails";
import { failed, fingerprint, later, makeSignIn, newCode, secret, wayBack, words } from "@/modules/sign-in/server";
import { passwordProblem, refusedPassword, usernameProblem } from "@/modules/sign-in/words";
import type { SaveResult } from "@/ui/form";
import type { PersonDetails } from "./data";
import { newLink, sendInvitation, type Invited } from "./invitation";
import { emailProblem, mobileFrom, mobileProblem, nameParts } from "./typed";

const page = "/set-users";

export async function openUser(person: string): Promise<PersonDetails | { problem: string }> {
  try {
    return await run<PersonDetails>(await asPerson(), "user_details", { person });
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(page));
    if (error instanceof DatabaseRefusal && error.code === "not_found")
      return { problem: "This person isn't in your list any more. Reload the page." };
    return { problem: failed(error, "Couldn't open this person. Try again.").problem! };
  }
}

/** The words for everything the database can refuse here. */
async function refusals() {
  const { area, team } = await getWords();
  const field = (name: string, text: string) => ({ fields: { [name]: text } });
  return {
    "invalid: name": field("name", "Use at most 50 letters for the first name, and 50 for the rest."),
    "invalid: preferred_name": field("preferred_name", "Use at most 30 letters."),
    "invalid: employee_id": field("employee_id", "Use at most 30 letters and digits."),
    "invalid: title": field("title", "Use at most 120 letters."),
    "invalid: mobile": field("mobile", "Enter a mobile number like +91 98450 00000."),
    "invalid: username": field("username", "Enter a username."),
    "invalid: email": field("email", "Enter an email address like name@company.com."),
    "invalid: role": field("role_id", "This role can't be given here. Super Admin changes hands by a hand-over."),
    "invalid: manager": field("manager_id", "This person has left. Pick someone else."),
    "invalid: area": field("area_id", `This ${area.one} isn't there any more. Pick another.`), // words-ok: the database's word
    "invalid: teams": { problem: `One of the ${team.many} isn't there any more. Reload the page.` }, // words-ok: the database's word
    "invalid: profile": field("profile_id", "This profile isn't there any more. Pick another."),
    "limit: profile": field("profile_id", "This profile has 500 picks already, and that is the most. Pick another."),
    still_counting: field(
      "profile_id",
      "Earlier reports are being counted again for this profile. Try again in a while.",
    ),
    "invalid: scope": field("scope", "Something picked here isn't there any more. Remove it and save again."),
    "invalid: place": { problem: `Their ${area.one} isn't there any more, so they can't come back to it.` },
    "duplicate: username": field("username", "This username is already used in DayDesk."),
    "duplicate: email": field("email", "This email is already used. Use another email."),
    "duplicate: employee_id": field("employee_id", "Someone else has this employee ID."),
    not_held: { problem: "This needs rights that your own role doesn't have. Ask a Super Admin." },
    own_settings: { problem: "You can't change this for yourself. Ask another Admin." },
    super_admin: { problem: "Only a Super Admin can change a Super Admin." },
    last_super_admin: { problem: "You can't deactivate the only Super Admin. Hand over first." },
    seat_needed: { problem: "All Work seats are used. Add seats before creating this login." },
    in_use: { problem: "They have joined already, so they don't need an invitation." },
    not_joined: { problem: "They haven't chosen a password yet." },
    too_many_tries: { problem: "Too many codes were sent. Try again in an hour." },
  };
}

type Names = Pick<PersonDetails, "first_name" | "last_name">;

/** What the form sent. A box that can't be changed isn't sent, and stays out of the answer. */
function readForm(typed: FormData, was?: Names) {
  const boxes = typed.getAll("boxes").map(String);
  const texts = ["preferred_name", "employee_id", "title", "username", "email"];
  const picked = ["role_id", "manager_id", "area_id", "mode", "profile_id"];
  return {
    ...nameParts(words(typed, "name"), was),
    mobile: mobileFrom(words(typed, "mobile")),
    ...Object.fromEntries([...texts, ...picked].filter((box) => typed.has(box)).map((box) => [box, words(typed, box)])),
    ...Object.fromEntries(boxes.map((box) => [box, typed.has(box)])),
    ...(typed.has("scope") && { scope: JSON.parse(words(typed, "scope")) as unknown }),
    ...(typed.has("teams_asked") && { team_ids: typed.getAll("team_ids").map(String) }),
  };
}

/** What can be said without asking the database. A monitored-only person needs neither a username nor an email. */
function mistakesIn(typed: FormData, needsLogin: "work" | "sign-in" | undefined) {
  const [username, email] = [words(typed, "username"), words(typed, "email")];
  const why = needsLogin && (needsLogin === "work" ? " A Work login needs one." : " A sign-in needs one.");
  const needed = why ?? (username || email ? "" : undefined);
  const fields = {
    name: words(typed, "name") ? undefined : "Enter a name.",
    mobile: mobileProblem(mobileFrom(words(typed, "mobile"))),
    username: username ? usernameProblem(username) : needed === undefined ? undefined : `Enter a username.${needed}`,
    email: email ? emailProblem(email) : needed === undefined ? undefined : `Enter an email address.${needed}`,
    scope: typed.has("scope_waiting")
      ? "You ticked something but didn't add it. Add it, or press Cancel there."
      : undefined,
  };
  const found = Object.entries(fields).filter((field): field is [string, string] => Boolean(field[1]));
  return found.length ? { ok: false as const, fields: Object.fromEntries(found) } : undefined;
}

type Added = { user_number: string; first_name: string; email: string | null; company: string };

/** The sign-in service sees the password first: while it refuses that, nobody is added. */
async function addWithPassword(
  password: string,
  link: string,
  must_change: boolean,
  add: () => Promise<Changed<Added>>,
): Promise<Changed<Added> & { signsIn?: boolean }> {
  // The database asks this again. It comes first here, so that nobody else can have sign-ins made.
  if (!(await openSettings(page)).may("masters.manage")) return add();
  let added: Changed<Added> | undefined;
  try {
    await makeSignIn(password, async (new_auth_user_id) => {
      added = await add();
      if (!added.ok) throw new Error("not added");
      await run(asServer(), "user_first_password", { link_hash: fingerprint(link), new_auth_user_id, must_change });
    });
    return { ...added!, signsIn: true };
  } catch (error) {
    const refused = refusedPassword(error);
    if (refused) return { ok: false, fields: { password: refused } };
    if (added && !added.ok) return added;
    const { problem } = failed(error, "Couldn't save. Try again.");
    return added ?? { ok: false, problem };
  }
}

export async function addUser(typed: FormData): Promise<SaveResult> {
  const ownPassword = typed.has("password_now");
  const password = secret(typed, "password");
  const mistakes = mistakesIn(typed, typed.has("has_work_login") ? "work" : ownPassword ? "sign-in" : undefined);
  const passwordMistakes = ownPassword && {
    password: passwordProblem(password),
    again: password === secret(typed, "again") ? undefined : "The two passwords are different.",
  };
  if (mistakes || (passwordMistakes && (passwordMistakes.password || passwordMistakes.again)))
    return {
      ok: false,
      fields: Object.fromEntries(
        Object.entries({ ...mistakes?.fields, ...passwordMistakes }).filter((field) => field[1]),
      ) as Record<string, string>,
    };

  const link = newLink();
  const { password_now: _now, must_change: _must, ...person } = readForm(typed) as Record<string, unknown>;
  const known = await refusals();
  const add = () => change<Added>(page, "user_create", { typed: person, link_hash: fingerprint(link) }, known);
  const added = ownPassword
    ? await addWithPassword(password, link, typed.has("must_change"), add)
    : { ...(await add()), signsIn: false };
  if (!added.ok) return added;
  const { user_number, email, ...rest } = added.answer;
  const say = (more?: string): SaveResult => ({
    ok: true,
    done: ["Added", `User ID ${user_number}`, more].filter(Boolean).join(" · "),
  });
  const { first_name } = rest;
  if (!email) return say();
  if (added.signsIn) return say("they can sign in now");
  if (ownPassword)
    return {
      ok: true,
      unfinished: `${first_name} is added, but the password couldn't be set, so it won't work. Open ${first_name} here and press "Send a new invitation".`,
    };
  try {
    await sendInvitation({ ...rest, email }, link);
    return say("invitation emailed");
  } catch (error) {
    failed(error, "");
    return {
      ok: true,
      unfinished: `${first_name} is added, but the invitation couldn't be emailed. Open ${first_name} here and press "Send a new invitation".`,
    };
  }
}

export async function saveUser(
  { id, first_name, last_name, has_login }: Names & { id: string; has_login: boolean },
  typed: FormData,
): Promise<SaveResult> {
  const mistakes = mistakesIn(typed, typed.has("has_work_login") ? "work" : has_login ? "sign-in" : undefined);
  if (mistakes) return mistakes;
  const link = newLink();
  const saved = await change<Invited | null>(
    page,
    "user_update",
    { person: id, typed: readForm(typed, { first_name, last_name }), link_hash: fingerprint(link) },
    await refusals(),
  );
  // Whoever gets an address before they have ever signed in is invited there.
  if (!saved.ok || !saved.answer) return saved;
  const to = saved.answer;
  try {
    await sendInvitation(to, link);
    return { ok: true, done: `Saved · invitation emailed to ${to.email}` };
  } catch (error) {
    failed(error, "");
    return {
      ok: true,
      unfinished: `Everything is saved, but the invitation couldn't be emailed to ${to.email}. Open ${to.first_name} here and press "Send a new invitation".`,
    };
  }
}

export const deactivateUser = async (person: string): Promise<SaveResult> =>
  change(page, "user_deactivate", { person }, await refusals());

/** With a place when their own is gone. */
export const reactivateUser = async (person: string, new_area?: string): Promise<SaveResult> =>
  change(page, "user_reactivate", { person, new_area: new_area ?? null }, await refusals());

export async function inviteUser(person: string): Promise<SaveResult> {
  const link = newLink();
  const made = await change<Invited>(
    page,
    "invite_send",
    { person, link_hash: fingerprint(link) },
    {
      ...(await refusals()),
      "invalid: email": { problem: "They have no email address yet. Enter one and save first." },
    },
  );
  if (!made.ok) return made;
  try {
    await sendInvitation(made.answer, link);
    return { ok: true, done: `Invitation emailed to ${made.answer.email}. The link before it has stopped working.` };
  } catch (error) {
    return { ok: false, problem: failed(error, "Couldn't email the invitation. Try again later.").problem };
  }
}

export const askNewPassword = async (person: string): Promise<SaveResult> =>
  change(page, "user_new_password", { person }, await refusals());

export async function resetTwoFactor(person: string): Promise<SaveResult> {
  const me = await getMe();
  const reset = await change<{ email: string; first_name: string } | null>(
    page,
    "two_factor_reset",
    { person },
    await refusals(),
  );
  if (!reset.ok || !reset.answer) return reset;
  const { email, first_name } = reset.answer;
  later(() =>
    sendDirect({ event: "security.2fa_reset", to: { email, name: first_name }, values: { changed_by: me.name } }),
  );
  return { ok: true };
}

/** Sends a code to the new address, which shows that it is right and that someone reads it. */
export async function startNewEmail(person: string, typed: FormData): Promise<SaveResult> {
  const new_email = words(typed, "new_email").toLowerCase();
  const problem = emailProblem(new_email);
  if (problem) return { ok: false, fields: { new_email: problem } };
  const code = newCode();
  const all = await refusals();
  const sent = await change<{ email: string; first_name: string }>(
    page,
    "user_email_start",
    { person, new_email, code_hash: fingerprint(code) },
    {
      ...all,
      "invalid: email": { fields: { new_email: "Enter an email address like name@company.com." } },
      "duplicate: email": { fields: { new_email: "This email is already used. Use another email." } },
    },
  );
  if (!sent.ok) return sent;
  try {
    const { email, first_name } = sent.answer;
    const [me, company] = await Promise.all([getMe(), getMyCompany()]);
    await sendNow(newAddressEmail({ email, name: first_name }, me.name, company.name, code));
    return { ok: true };
  } catch (error) {
    return { ok: false, problem: failed(error, "Couldn't send the code. Try again later.").problem };
  }
}

export async function finishNewEmail(person: string, typed: FormData): Promise<SaveResult> {
  const code = words(typed, "code").replaceAll(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return { ok: false, fields: { code: "Enter the 6-digit code." } };
  const all = await refusals();
  const changed = await change<{ old_email: string; first_name: string } | null>(
    page,
    "user_email_finish",
    { person, code_hash: fingerprint(code) },
    { ...all, "duplicate: email": { problem: "Someone else took this email meanwhile. Use another email." } },
  );
  if (!changed.ok) return changed;
  if (!changed.answer) return { ok: false, fields: { code: "Code incorrect or too old." } };
  const { old_email, first_name } = changed.answer;
  const [me, company] = await Promise.all([getMe(), getMyCompany()]);
  later(() => sendNow(oldAddressEmail({ email: old_email, name: first_name }, me.name, company.name)));
  return { ok: true };
}
