import { afterAll, describe, expect, it } from "vitest";
import { createPool } from "./client";

const pool = createPool();
afterAll(() => pool.end());

/** Runs statements as the database owner, then takes everything back. */
async function trial<T>(work: (query: (sql: string) => Promise<{ rows: Record<string, unknown>[] }>) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    return await work((sql) => client.query(sql));
  } finally {
    await client.query("rollback");
    client.release();
  }
}

describe("a new object starts closed", () => {
  it.each(["anon", "authenticated", "service_role"])("a new table gives %s nothing", async (role) => {
    const granted = await trial(async (query) => {
      await query("create table public.trial (id int)");
      const { rows } = await query(
        `select has_table_privilege('${role}', 'public.trial', 'select, insert, update, delete, truncate') as any_right`,
      );
      return rows[0]?.any_right;
    });
    expect(granted).toBe(false);
  });

  it.each(["anon", "authenticated", "service_role"])("a new sequence gives %s nothing", async (role) => {
    const granted = await trial(async (query) => {
      await query("create sequence public.trial_numbers");
      const { rows } = await query(
        `select has_sequence_privilege('${role}', 'public.trial_numbers', 'usage, select, update') as any_right`,
      );
      return rows[0]?.any_right;
    });
    expect(granted).toBe(false);
  });

  it.each([
    ["public", "anon"],
    ["public", "authenticated"],
    ["public", "service_role"],
    ["app", "anon"],
    ["app", "authenticated"],
    ["app", "service_role"],
  ])("a new function in %s can't be run by %s", async (schema, role) => {
    const granted = await trial(async (query) => {
      await query(`create function ${schema}.trial() returns int language sql as 'select 1'`);
      const { rows } = await query(`select has_function_privilege('${role}', '${schema}.trial()', 'execute') as may`);
      return rows[0]?.may;
    });
    expect(granted).toBe(false);
  });
});

describe("the app schema", () => {
  it("exists and isn't open to a visitor who hasn't signed in", async () => {
    const { rows } = await pool.query(
      "select has_schema_privilege('anon', 'app', 'usage') as visitor, has_schema_privilege('authenticated', 'app', 'usage') as signed_in",
    );
    expect(rows[0]).toEqual({ visitor: false, signed_in: true });
  });
});

describe("names", () => {
  // PCs became devices on 25 December 2026. Only what reads an old number, such as PC-001, still has the letters.
  it("nothing in the database is called a PC", async () => {
    const { rows } = await pool.query(
      `select c.relname || coalesce('.' || a.attname, '') as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
         left join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
         where n.nspname in ('app', 'public') and c.relname || '.' || coalesce(a.attname, '') ~ '(?<![a-z])pcs?(?![a-z])'
           and c.relkind not in ('i', 'I')
       union all select k.conname from pg_constraint k join pg_namespace n on n.oid = k.connamespace
         where n.nspname in ('app', 'public') and k.conname || pg_get_constraintdef(k.oid) ~ '(?<![A-Za-z])pcs?(?![a-z])'
       union all select f.proname from pg_proc f join pg_namespace n on n.oid = f.pronamespace
         where n.nspname in ('app', 'public')
           and concat_ws(' ', f.proname, f.proargnames::text, f.prosrc) ~ '(?<![A-Za-z])(pc|PC)s?(?![A-Za-z]|-)'`,
    );
    expect(rows).toEqual([]);
  });
});
