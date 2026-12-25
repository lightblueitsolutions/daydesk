import { createHash, randomUUID } from "node:crypto";
import { asServer, type Query, type Row } from "./client";

export const hash = (text: string) => createHash("sha256").update(text).digest("hex");

/** Calls a console function the way DayDesk's server does. */
export const ask = <T = Row>(query: Query, sql: string, values: unknown[] = []) =>
  asServer(query, async () => (await query<{ answer: T }>(`select public.${sql} as answer`, values))[0]!.answer);

export type ProductAdmin = { id: string; email: string; signIn: string; session: string };

/** A made-up Product Admin who is signed in and has just entered an authenticator code. */
export async function createProductAdmin(query: Query, name = "Asha Varghese"): Promise<ProductAdmin> {
  const email = `${name.split(" ")[0]!.toLowerCase()}@console.example`;
  const signIn = randomUUID();
  await query("insert into auth.users (id, email) values ($1, $2)", [signIn, `${signIn}@sign-in.example`]);
  const [admin] = await query<{ id: string }>(
    `insert into public.platform_admins (name, email, auth_user_id, authenticator_secret, state)
     values ($1, $2, $3, 'locked away', 'active') returning id`,
    [name, email, signIn],
  );
  const session = hash(`session of ${email}`);
  await query("insert into public.platform_sessions (admin_id, token_hash, second_step_at) values ($1, $2, now())", [
    admin!.id,
    session,
  ]);
  return { id: admin!.id, email, signIn, session };
}

export const productId = async (query: Query) =>
  (await query<{ product_id: string }>("select product_id from public.product_identity"))[0]!.product_id;

/** What the form for a new customer sends, with everything filled in. */
export const newCustomer = {
  name: "Lakeview Traders Private Limited",
  short_name: "Lakeview",
  plan: "both",
  device_seats: 10,
  shared_seats: 0,
  work_seats: 5,
  price: "custom",
  device_price: 450,
  work_price: 90,
  starts_on: "2027-01-01",
  months: 12,
  first_name: "Nila",
  last_name: "Rao",
  email: "nila@lakeview.example",
  phone: "+910000000000",
  location: "Head Office",
  area: "Management",
  basis_confirmed_on: "2026-12-20",
  basis_confirmed_by: "Nila Rao",
};
