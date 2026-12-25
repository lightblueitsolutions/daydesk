import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createPool, type Row } from "../db/client";
import { zoneWithMidday } from "../midday";
import { localDatabase } from "./local-database";
import { codeAt, encryptSecret, newSecret } from "../../src/lib/two-factor";
import { emailAddress, testAuthenticatorKey } from "./stand-ins";

export const password = "Made-up-1";
/**
 * Good enough as the site counts, but the sign-in service counts each picture once and
 * refuses it. Its list of leaked passwords can't be reached in a test, and arrives as the same refusal.
 */
export const refusedPassword = "aA1\u{1f600}\u{1f600}\u{1f600}";
export const refusedWords =
  "This password is too easy to guess. Choose a longer one, with capital letters, small letters and digits.";

export const pool = createPool();
export const sql = async <T extends Row = Row>(words: string, values: unknown[] = []) =>
  (await pool.query<T>(words, values)).rows;

const local = localDatabase();
const signIns = createClient(local.url, local.serverKey, { auth: { persistSession: false } }).auth.admin;

/** A sign-in as DayDesk makes it: under a random address, so that nobody can go to the sign-in service directly. */
export async function makeSignIn() {
  const made = await signIns.createUser({ email: `${randomUUID()}@sign-in.example`, password, email_confirm: true });
  if (made.error) throw made.error;
  return made.data.user.id;
}

/**
 * A new made-up customer with nobody in it yet. Each test makes its own, so tests can run side by side. Its roles don't
 * ask for two-factor, unless the test is about that.
 */
export async function newCustomer(name = "Test Traders", { twoFactor = false } = {}) {
  const [entity] = await sql<{ id: string }>(
    `insert into public.entities (org_id, name, short_name, support_name, support_email, support_phone)
     values (app.new_org_id(), $1, $1, 'Help desk', 'help@mail.test', '+910000000000') returning id`,
    [name],
  );
  await sql("select app.create_default_roles($1)", [entity!.id]);
  if (!twoFactor) await sql("update public.roles set two_factor = 'off' where entity_id = $1", [entity!.id]);
  const [place] = await sql<{ id: string }>(
    "insert into public.locations (entity_id, name, short_name) values ($1, 'Head Office', 'HO') returning id",
    [entity!.id],
  );
  const [area] = await sql<{ id: string }>(
    "insert into public.areas (entity_id, location_id, name) values ($1, $2, 'Sales') returning id",
    [entity!.id, place!.id],
  );
  /** Adds a person. They can sign in at once, unless they are only invited. */
  const add = async (base: string, options: { firstName?: string; invited?: boolean; mustChange?: boolean } = {}) => {
    const username = `${base.replace("_", ".")}.${randomInt(1e8)}`;
    const email = `${username}@mail.test`;
    const [user] = await sql<{ id: string }>(
      `insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status,
         has_work_login)
       select $1, app.new_user_number(), $2, 'Test', r.id, $3, $4, $5, true
       from public.roles r where r.entity_id = $1 and r.base = $6 returning id`,
      [entity!.id, options.firstName ?? "Asha", place!.id, area!.id, options.invited ? "invited" : "active", base],
    );
    const signIn = options.invited ? null : await makeSignIn();
    await sql(
      `insert into public.user_logins (entity_id, user_id, auth_user_id, username, email, password_set_by, force_password_reset)
       values ($1, $2, $3, $4, $5, 'user', $6)`,
      [entity!.id, user!.id, signIn, username, email, Boolean(options.mustChange)],
    );
    return { id: user!.id, username, email };
  };
  return { id: entity!.id, add };
}

/** Moves a customer to where it is the middle of the day now. */
export const whereItIsMidday = (customer: { id: string }) =>
  sql("update public.locations set time_zone = $2 where entity_id = $1", [customer.id, zoneWithMidday()]);

/** An invitation link for a person, as the product makes it. */
export async function invitationFor(person: { id: string }) {
  const code = randomBytes(32).toString("base64url");
  await sql("select app.create_invitation($1, $2, null)", [person.id, createHash("sha256").update(code).digest("hex")]);
  return `/invite/${code}`;
}

/** Gives one of Demo Exports' people a password, so that a test can sign in as them. */
export async function openDemoPerson(username: string) {
  await sql(
    `delete from app.limits using public.user_logins l
     where l.username = $1 and split_part(key, ':', 2) in (app.scrambled(l.username), l.user_id::text)`,
    [username],
  );
  // Another test can be opening the same person at the same moment. The first one stays.
  await sql(
    "update public.user_logins set auth_user_id = $1, password_set_by = 'user' where username = $2 and auth_user_id is null",
    [await makeSignIn(), username],
  );
}

/** A box on the page that is open. The page before it can still be there, out of sight. */
export const box = (page: Page | Locator, label: string) =>
  page.getByLabel(label, { exact: true }).filter({ visible: true });

/** The tallest column of a chart is as high as the chart, and every other one is as high as its share of that. */
export async function expectColumns(page: Page) {
  const columns = page.locator(".cols").filter({ visible: true });
  await expect(columns).toHaveCount(1);
  const found = await columns.evaluate((chart) => {
    const { paddingTop, paddingBottom } = getComputedStyle(chart);
    const room = chart.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom);
    return [...chart.querySelectorAll<HTMLElement>(".c > span")].map((bar) => ({
      asked: parseFloat(bar.style.height),
      drawn: (bar.getBoundingClientRect().height / room) * 100,
    }));
  });
  expect(Math.max(...found.map(({ asked }) => asked))).toBe(100);
  for (const { asked, drawn } of found) expect(Math.abs(drawn - asked), JSON.stringify(found)).toBeLessThan(1);
}

export async function signIn(page: Page, name: string, secret = password) {
  await page.goto("/sign-in");
  await box(page, "Username or email").fill(name);
  await box(page, "Password").fill(secret);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Opens a page as one of Demo Exports' people, whose roles ask for two-factor. The second step is taken as done. */
export async function openAsDemoPerson(page: Page, username: string, address = "/me-profile") {
  await openDemoPerson(username);
  await signIn(page, username);
  // Not everyone's role asks for a second step.
  await page.waitForURL(({ pathname }) => pathname !== "/sign-in");
  await sql(
    `update public.sessions s set second_step_at = now(), second_step_method = 'app' from public.user_logins l
     where l.user_id = s.user_id and l.username = $1 and s.second_step_at is null`,
    [username],
  );
  await page.goto(address);
}

/** Sets the authenticator app up for a person, and answers with a way to read its codes. */
export async function giveApp(person: { id: string }) {
  process.env.TOTP_ENCRYPTION_KEY = testAuthenticatorKey;
  const secret = newSecret();
  await sql(
    `insert into public.two_factor_methods (entity_id, user_id, kind, secret, last_used_step)
     select entity_id, id, 'app', $2, 0 from public.users where id = $1`,
    [person.id, encryptSecret(secret, person.id)],
  );
  await sql("update public.user_logins set two_factor_on = true where user_id = $1", [person.id]);
  return {
    secret,
    /** The code the app shows now. A used one is forgotten first, so a test doesn't wait for the next. */
    code: async () => {
      await sql("update public.two_factor_methods set last_used_step = 0 where user_id = $1", [person.id]);
      return codeOf(secret);
    },
  };
}

/** The code that a phone with this secret shows now. */
export const codeOf = (secret: string) => codeAt(secret, Math.floor(Date.now() / 30_000));

/** Presses a switch where a person does: on the part that shows. */
export const flip = (choice: Locator) => choice.locator("..").click();

type Email = { to: string; subject: string; text: string; replyTo?: string };
export const emailsTo = async (address: string): Promise<Email[]> =>
  ((await (await fetch(emailAddress)).json()) as Email[]).filter((email) => email.to === address);

export async function newestEmailTo(address: string, count = 1) {
  await expect.poll(async () => (await emailsTo(address)).length).toBe(count);
  return (await emailsTo(address)).at(-1)!;
}

export const codeIn = (email: Email) => email.subject.match(/\b\d{6}$/)![0];

/** Waits until the browser has kept which module was open last. The page shows a little earlier. */
export const openedLast = (page: Page, module: "monitor" | "work") =>
  expect
    .poll(async () => (await page.context().cookies(page.url())).find(({ name }) => name === "last-module")?.value)
    .toBe(module);

/** The page someone with this kind of role starts on: Employees on My Work, people who monitor on yesterday's summary. */
export const startOf = (base: string) => (base === "employee" ? "/work-my" : "/mon-home");
