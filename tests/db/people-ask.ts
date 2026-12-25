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

/** What the form for someone who is there already sends, with everything as it is. */
export const asTheyAre = async (query: Query, person: Person, changes: Row = {}) => ({
  ...(
    await query<{ person: Row }>(
      `select to_jsonb(p) as person from (
       select u.first_name, u.last_name, u.preferred_name, l.username, l.email, u.mobile, u.employee_id, u.title, u.role_id,
         u.reporting_manager_id as manager_id, u.area_id, u.has_work_login, u.mode_override as mode, u.is_monitored,
         u.task_check_on, u.private_time_allowed,
         coalesce((select jsonb_agg(m.team_id) from public.team_members m where m.user_id = u.id), '[]') as team_ids,
         coalesce((select jsonb_agg(jsonb_build_object('side', i.side, 'kind', i.kind, 'target_id', i.target_id,
           'location_ids', i.location_ids)) from public.scope_items i where i.scope_set_id = u.scope_set_id), '[]') as scope
       from public.users u left join public.user_logins l on l.user_id = u.id where u.id = $1) p`,
      [person.id],
    )
  )[0]!.person,
  ...changes,
});
