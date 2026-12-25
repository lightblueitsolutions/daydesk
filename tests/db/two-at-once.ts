import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { expect } from "vitest";
import type { Query, Row } from "./client";

export const demo = "(select id from public.entities where org_id = '4820193756')";

/** Two transactions side by side. `waits` says when the first one stands still for something the second one holds. */
export const twoAtOnce =
  (pool: Pool) => async (work: (one: Query, two: Query, waits: () => Promise<unknown>) => Promise<void>) => {
    const clients = [await pool.connect(), await pool.connect()] as const;
    const [one, two] = clients.map(
      (client): Query =>
        async <R extends Row>(sql: string, values?: unknown[]) =>
          (await client.query<R>(sql, values)).rows,
    ) as [Query, Query];
    try {
      for (const query of [one, two]) await query("begin");
      const [{ pid }] = (await one("select pg_backend_pid() as pid")) as [{ pid: number }];
      const waits = () =>
        expect
          .poll(
            async () => (await pool.query("select wait_event_type from pg_stat_activity where pid = $1", [pid])).rows,
          )
          .toEqual([{ wait_event_type: "Lock" }]);
      await work(one, two, waits);
    } finally {
      for (const client of clients) {
        await client.query("rollback");
        client.release();
      }
    }
  };

/** Signs someone of Demo Exports in, for one transaction. */
export async function signedIn(query: Query, base = "super_admin", place = 0) {
  const signIn = randomUUID();
  await query("insert into auth.users (id, email) values ($1, $2)", [signIn, `${signIn}@sign-in.example`]);
  await query("insert into auth.sessions (id, user_id) values ($1, $1)", [signIn]);
  const [owner] = await query(
    `select u.id from public.users u join public.roles r on r.id = u.role_id
     where u.entity_id = ${demo} and r.base = $1 and u.has_work_login order by u.user_number offset $2 limit 1`,
    [base, place],
  );
  await query("update public.user_logins set auth_user_id = $1 where user_id = $2", [signIn, owner!.id]);
  await query(
    `insert into public.sessions (entity_id, user_id, auth_session_id, second_step_at, second_step_method)
     values (${demo}, $2, $1, now(), 'app')`,
    [signIn, owner!.id],
  );
  return signIn;
}
