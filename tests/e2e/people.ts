import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createPool, type Row } from "../db/client";
import { localDatabase } from "./local-database";
import { emailAddress } from "./stand-ins";

export const password = "Made-up-1";

export const pool = createPool();
export const sql = async <T extends Row = Row>(words: string, values: unknown[] = []) =>
  (await pool.query<T>(words, values)).rows;

const local = localDatabase();
const signIns = createClient(local.url, local.serverKey, { auth: { persistSession: false } }).auth.admin;

/** A new made-up customer with nobody in it yet. Each test makes its own, so tests can run side by side. */
export async function newCustomer(name = "Test Traders") {
  const [entity] = await sql<{ id: string }>(
    `insert into public.entities (org_id, name, short_name, support_name, support_email, support_phone)
     values (app.new_org_id(), $1, $1, 'Help desk', 'help@mail.test', '+910000000000') returning id`,
    [name],
  );
  await sql("select app.create_default_roles($1)", [entity!.id]);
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
    let signIn: string | null = null;
    if (!options.invited) {
      const made = await signIns.createUser({ email, password, email_confirm: true });
      if (made.error) throw made.error;
      signIn = made.data.user.id;
    }
    await sql(
      `insert into public.user_logins (entity_id, user_id, auth_user_id, username, email, password_set_by, force_password_reset)
       values ($1, $2, $3, $4, $5, 'user', $6)`,
      [entity!.id, user!.id, signIn, username, email, Boolean(options.mustChange)],
    );
    return { id: user!.id, username, email };
  };
  return { id: entity!.id, add };
}

/** An invitation link for a person, as the product makes it. */
export async function invitationFor(person: { id: string }) {
  const code = randomBytes(32).toString("base64url");
  await sql("select app.create_invitation($1, $2, null)", [person.id, createHash("sha256").update(code).digest("hex")]);
  return `/invite/${code}`;
}

const loginOf = async (username: string) =>
  (
    await sql<{ email: string; auth_user_id: string | null }>(
      "select email, auth_user_id from public.user_logins where username = $1",
      [username],
    )
  )[0]!;

/** Gives one of Demo Exports' people a password, so that a test can sign in as them. */
export async function openDemoPerson(username: string) {
  const login = await loginOf(username);
  await sql(
    "delete from app.limits where key = (select 'sign-in:' || user_id from public.user_logins where username = $1)",
    [username],
  );
  if (login.auth_user_id) return;
  const made = await signIns.createUser({ email: login.email, password, email_confirm: true });
  // Another test can be opening the same person at the same moment.
  if (made.error?.code === "email_exists")
    return void (await expect.poll(async () => (await loginOf(username)).auth_user_id).not.toBeNull());
  if (made.error) throw made.error;
  await sql("update public.user_logins set auth_user_id = $1, password_set_by = 'user' where username = $2", [
    made.data.user.id,
    username,
  ]);
}

export async function makeSignInWithoutInvitation(email: string) {
  const made = await signIns.createUser({ email, password: `Other-${randomUUID()}`, email_confirm: true });
  if (made.error) throw made.error;
  return made.data.user.id;
}

/** A box on the page that is open. The page before it can still be there, out of sight. */
export const box = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });

export async function signIn(page: Page, name: string, secret = password) {
  await page.goto("/sign-in");
  await box(page, "Username or email").fill(name);
  await box(page, "Password").fill(secret);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

type Email = { to: string; subject: string; text: string };
export const emailsTo = async (address: string): Promise<Email[]> =>
  ((await (await fetch(emailAddress)).json()) as Email[]).filter((email) => email.to === address);

export async function newestEmailTo(address: string, count = 1) {
  await expect.poll(async () => (await emailsTo(address)).length).toBe(count);
  return (await emailsTo(address)).at(-1)!;
}

export const codeIn = (email: Email) => email.subject.match(/\b\d{6}$/)![0];
