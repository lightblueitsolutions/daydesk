import { createHash } from "node:crypto";
import pg from "pg";

// The temporary database only. Tests wipe data, so they refuse any other address.
export const databaseUrl = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

if (!["127.0.0.1", "localhost"].includes(new URL(databaseUrl).hostname)) {
  throw new Error("Database tests run on the temporary local database only.");
}

export function createPool() {
  return new pg.Pool({ connectionString: databaseUrl, max: 4 });
}

export type Row = Record<string, unknown>;
export type Query = <T extends Row = Row>(sql: string, values?: unknown[]) => Promise<T[]>;

/** Runs statements as the database owner, then takes everything back. */
export async function trial<T>(pool: pg.Pool, work: (query: Query) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    return await work(async <R extends Row>(sql: string, values?: unknown[]) => {
      return (await client.query<R>(sql, values)).rows;
    });
  } finally {
    await client.query("rollback");
    client.release();
  }
}

/**
 * Does the work as the API does it for a signed-in person, or for a visitor when there is no sign-in. The made-up people's
 * sessions carry the same number as their sign-in, unless a test names another one.
 */
export const as = <T>(
  query: Query,
  signIn: string | null,
  work: () => Promise<T>,
  session = signIn,
  firstStep = "password",
) =>
  withRole(
    query,
    signIn ? "authenticated" : "anon",
    { sub: signIn, session_id: session, amr: [{ method: firstStep }] },
    work,
  );

/** Does the work as DayDesk's own server does it, with the server key. */
export const asServer = <T>(query: Query, work: () => Promise<T>) => withRole(query, "service_role", {}, work);

/** From here on the statements are the website's: with the rights of this role, and with the guard that set-up.ts explains. */
export async function actAs(query: Query, role: string) {
  await query("set local safeupdate.enabled = on");
  await query(`set local role ${role}`);
}

/** From here on the statements are those of the database's owner again. */
export async function actAsOwner(query: Query) {
  await query("reset role");
  await query("set local safeupdate.enabled = off");
}

async function withRole<T>(query: Query, role: string, claims: Row, work: () => Promise<T>) {
  await query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ ...claims, role })]);
  await actAs(query, role);
  try {
    return await work();
  } finally {
    await actAsOwner(query).catch(() => {});
    await query("select set_config('request.jwt.claims', '', true)").catch(() => {});
  }
}

export const hash = (text: string) => createHash("sha256").update(text).digest("hex");

/** What one function answers. */
export const call = async <T = Row>(query: Query, sql: string, values: unknown[] = []) =>
  (await query<{ answer: T }>(`select ${sql} as answer`, values))[0]!.answer;

/** A fresh sign-in, as the sign-in service writes it down. */
export const signedIn = async (query: Query, person: { signIn: string }) =>
  (
    await query<{ id: string }>("insert into auth.sessions (id, user_id) values (gen_random_uuid(), $1) returning id", [
      person.signIn,
    ])
  )[0]!.id;

/** The error a statement gives. The transaction can go on afterwards. */
export async function refusal(query: Query, sql: string, values?: unknown[]) {
  await query("savepoint attempt");
  try {
    await query(sql, values);
    await query("release savepoint attempt");
    return undefined;
  } catch (error) {
    await query("rollback to savepoint attempt");
    const { message, detail } = error as Error & { detail?: string };
    return [message, detail].filter(Boolean).join(": ");
  }
}
