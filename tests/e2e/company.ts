import { randomInt } from "node:crypto";
import { createCustomer, type Customer } from "../db/two-customers";
import { markEveryWord } from "../db/marks";
import type { Query, Row } from "../db/client";
import { makeSignIn, pool, sql } from "./people";

/** A saved company with a row in every customer table, whose every word begins with the mark. */
export async function fullCompany(mark: string, more?: (query: Query, company: Customer) => Promise<void>) {
  const client = await pool.connect();
  const query: Query = async <T extends Row>(words: string, values?: unknown[]) =>
    (await client.query<T>(words, values)).rows;
  try {
    await query("begin");
    const company = await createCustomer(query, "Full Traders", String(randomInt(1e9, 9e9)));
    await query("update public.roles set two_factor = 'off' where entity_id = $1", [company.id]);
    await markEveryWord(query, company.id, mark);
    await query("update public.entities set name = $2 || ' Traders', short_name = left($2, 40) where id = $1", [
      company.id,
      mark,
    ]);
    await more?.(query, company);
    await query("commit");
    return company;
  } catch (error) {
    await query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/** Gives a person of such a company the usual test password, in place of the made-up sign-in, and answers their username. */
export async function letIn({ id }: { id: string }) {
  const username = `full.${randomInt(1e8)}`;
  await sql("update public.user_logins set auth_user_id = $1, username = $2 where user_id = $3", [
    await makeSignIn(),
    username,
    id,
  ]);
  return username;
}
