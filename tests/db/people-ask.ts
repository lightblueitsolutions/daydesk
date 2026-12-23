import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { as, call, refusal, trial, type Query, type Row } from "./client";
import { createTwoCustomers, type Customer, type Person } from "./two-customers";

/** Two customers, for one test. Nothing is kept. */
export const withTwoCustomers = (pool: Pool) => (work: (query: Query, a: Customer, b: Customer) => Promise<void>) =>
  trial(pool, async (query) => {
    const { a, b } = await createTwoCustomers(query);
    await work(query, a, b);
  });

export const asked = <T = unknown>(query: Query, person: Person, sql: string, values: unknown[] = []) =>
  as(query, person.signIn, () => call<T>(query, sql, values));
export const refused = (query: Query, person: Person, sql: string, values: unknown[] = []) =>
  as(query, person.signIn, () => refusal(query, `select ${sql}`, values));

export async function addTask(query: Query, person: Person, changes: Row = {}) {
  const id = randomUUID();
  const typed = { title: "Call the printer", assignee_id: person.id, ...changes };
  const code = await asked<string>(query, person, "public.task_save($1, $2, true)", [id, typed]);
  return { id, code };
}
