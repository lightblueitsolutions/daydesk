import { afterAll, describe, expect, it } from "vitest";
import { asServer, createPool, refusal, trial, type Query } from "./client";

const pool = createPool();
afterAll(() => pool.end());

/** Reads every statement of every function with the website's guard on, also those that no test runs. */
async function withoutWhere(query: Query) {
  await query("create extension if not exists plpgsql_check");
  await query("set local safeupdate.enabled = on");
  await query("set local check_function_bodies = on");
  const found = await query<{ name: string }>(
    `with ours as (
       select p.oid, p.prorettype = 'trigger'::regtype as is_trigger from pg_proc p
       where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace)
         and p.prolang = (select oid from pg_language where lanname = 'plpgsql')
     ), said as (
       select o.oid, c.message from ours o, plpgsql_check_function_tb(o.oid, fatal_errors := false) c where not o.is_trigger
       union all
       select o.oid, c.message from ours o join pg_trigger t on t.tgfoid = o.oid and not t.tgisinternal,
         plpgsql_check_function_tb(o.oid, t.tgrelid, fatal_errors := false,
           oldtable := t.tgoldtable, newtable := t.tgnewtable) c
     )
     select distinct oid::regprocedure::text as name from said where message like '%requires a WHERE clause' order by 1`,
  );
  const names = found.map((row) => row.name);
  const inSql = await query<{ oid: string; name: string }>(
    `select p.oid, p.oid::regprocedure::text as name from pg_proc p
     where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace)
       and p.prolang = (select oid from pg_language where lanname = 'sql') order by 2`,
  );
  for (const { oid, name } of inSql) {
    const said = await refusal(query, "select fmgr_sql_validator($1::oid)", [oid]);
    if (said?.includes("requires a WHERE clause")) names.push(name);
  }
  return names;
}

describe("the live database refuses a change or a delete without a WHERE", () => {
  it("and so does this one, when it is asked as the website asks", async () => {
    await trial(pool, async (query) => {
      await query(
        "create function public.trial() returns void language sql security definer as 'delete from app.limits'",
      );
      await query("grant execute on function public.trial() to service_role");
      expect(await asServer(query, () => refusal(query, "select public.trial()"))).toBe(
        "DELETE requires a WHERE clause",
      );
    });
  });

  it("no function of DayDesk has such a statement", async () => {
    await trial(pool, async (query) => expect(await withoutWhere(query)).toEqual([]));
  });

  it("one that has it would be found, however it is written", async () => {
    await trial(pool, async (query) => {
      const bodies = {
        a: ["void", "plpgsql", "begin if false then update app.limits set started_at = now(); end if; end"],
        b: ["trigger", "plpgsql", "begin delete from app.limits; return null; end"],
        c: ["void", "sql", "with gone as (delete from app.limits returning 1) select from gone"],
      };
      await query("set local check_function_bodies = off");
      for (const [name, [answer, language, body]] of Object.entries(bodies)) {
        await query(`create function app.trial_${name}() returns ${answer} language ${language} as '${body}'`);
      }
      await query("create trigger trial after insert on app.limits for each row execute function app.trial_b()");
      const found = await withoutWhere(query);
      expect(found).toEqual(expect.arrayContaining(["app.trial_a()", "app.trial_b()", "app.trial_c()"]));
    });
  });
});
