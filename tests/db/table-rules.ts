import type { Query } from "./client";

/** Product-wide tables (04-architecture.md section 4, marked P). They have no customer, and nobody reads them. */
const productWide = ["retired_org_ids", "retired_user_numbers"];

/** Functions a visitor who hasn't signed in may run. Each one is explained in docs/security-review.md. */
const openToVisitors: string[] = [];

/** Every way in which a table or function in the database breaks the rules in 04-architecture.md section 5. */
export async function brokenRules(query: Query): Promise<string[]> {
  const found = await query<{ problem: string }>(
    `
    with customer_tables as (
      select c.oid, c.relname as name, c.relrowsecurity as locked,
             case when c.relname = 'entities' then 'id' else 'entity_id' end as customer_column
      from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relname <> all ($1)
    ),
    every_table as (
      select c.oid, c.relname as name, c.relrowsecurity as locked, c.relkind
      from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
    ),
    rules as (
      select p.*, coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '') as words
      from pg_policies p where p.schemaname = 'public'
    )
    select name || ': row security is off' as problem from every_table where relkind in ('r', 'p') and not locked
    union all
    select name || ': views are not allowed, because they skip row security' from every_table where relkind in ('v', 'm', 'f')
    union all
    select t.name || ': no required ' || t.customer_column || ' column' from customer_tables t
      where not exists (select from pg_attribute a
        where a.attrelid = t.oid and a.attname = t.customer_column and a.attnotnull and not a.attisdropped)
    union all
    select t.name || ': no index that starts with ' || t.customer_column from customer_tables t
      where not exists (select from pg_index i join pg_attribute a on a.attrelid = t.oid and a.attnum = i.indkey[0]
        where i.indrelid = t.oid and a.attname = t.customer_column)
    union all
    select t.name || ': needs one read rule, has ' || count(r.policyname) from customer_tables t
      left join rules r on r.tablename = t.name and r.cmd = 'SELECT' and r.permissive = 'PERMISSIVE'
        and r.roles = '{authenticated}'
      group by t.name having count(r.policyname) <> 1
    union all
    select t.name || ': the read rule does not check the customer first' from customer_tables t
      join rules r on r.tablename = t.name and r.cmd = 'SELECT'
      where r.qual not like '((' || t.customer_column || ' = ( SELECT app.my_entity_id() AS my_entity_id)) AND %'
        and r.qual <> '(' || t.customer_column || ' = ( SELECT app.my_entity_id() AS my_entity_id))'
    union all
    select tablename || ': the rule "' || policyname || '" lets people write directly' from rules where cmd <> 'SELECT'
    union all
    select tablename || ': the rule "' || policyname || '" runs a function for every row' from rules
      where regexp_count(words, '(app|auth)\\.\\w+\\(') > regexp_count(words, 'SELECT (app|auth)\\.\\w+\\(')
    union all
    select tablename || ': the rule "' || policyname || '" names the unknown right ' || named[1] from rules,
      regexp_matches(words, 'app\\.can\\(''([^'']+)''', 'g') named
      where named[1] not in (select key from app.permissions)
    union all
    select t.name || ': ' || g.role || ' may ' || g.may from every_table t,
      (values ('anon', 'select'), ('anon', 'insert'), ('anon', 'update'), ('anon', 'delete'), ('anon', 'truncate'),
        ('authenticated', 'insert'), ('authenticated', 'update'), ('authenticated', 'delete'),
        ('authenticated', 'truncate'), ('authenticated', 'references'), ('authenticated', 'trigger')) g (role, may)
      where has_table_privilege(g.role, t.oid, g.may)
        or (g.may in ('select', 'insert', 'update') and has_any_column_privilege(g.role, t.oid, g.may))
    union all
    select name || ': a product-wide table that signed-in people can read' from every_table
      where name = any ($1) and has_any_column_privilege('authenticated', oid, 'select')
    union all
    select c.conrelid::regclass || ': ' || c.conname || ' could point at another customer' from pg_constraint c
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and exists (select from customer_tables t where t.oid = c.confrelid and t.name <> 'entities')
        and not exists (
          select from unnest(c.conkey, c.confkey) as pair (here, there)
          join pg_attribute a on a.attrelid = c.conrelid and a.attnum = pair.here
          join pg_attribute b on b.attrelid = c.confrelid and b.attnum = pair.there
          where a.attname = 'entity_id' and b.attname = 'entity_id')
    union all
    select c.conrelid::regclass || ': ' || c.conname || ' has no index' from pg_constraint c
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and not exists (select from pg_index i where i.indrelid = c.conrelid
          and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey)
    union all
    select p.oid::regprocedure || ': runs with full rights but no fixed search path' from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and p.prosecdef
        and not coalesce(p.proconfig @> array['search_path=""'], false)
    union all
    select p.oid::regprocedure || ': visitors can run it' from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace)
        and has_function_privilege('anon', p.oid, 'execute') and p.proname <> all ($2)
    `,
    [productWide, openToVisitors],
  );
  return found.map((row) => row.problem).sort();
}

export async function customerTables(query: Query) {
  const rows = await query<{ name: string }>(
    `select relname as name from pg_class
     where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and relname <> all ($1) order by 1`,
    [productWide],
  );
  return rows.map((row) => row.name);
}
