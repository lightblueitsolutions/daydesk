-- The restore drill (docs/runbook.md). Run the same query in the live project and in the restored one, and compare the
-- two answers. It counts what was there at one moment, just before the backup was made, so what came later doesn't matter.
-- Put that moment in the first line. It reads only.
with moment as (select timestamptz '2026-12-24 00:00+00' as at),
tables as (
  select c.oid, n.nspname || '.' || c.relname as name,
    exists (select from pg_attribute a where a.attrelid = c.oid and a.attname = 'created_at' and not a.attisdropped) as has_time
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and not c.relispartition and (n.nspname in ('public', 'app') or n.nspname || '.' || c.relname in ('auth.users', 'supabase_migrations.schema_migrations'))
)
select t.name, t.has_time as at_that_moment,
  (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s %s', t.oid::regclass,
    case when t.has_time then format('where created_at < %L', m.at) else '' end), false, true, '')))[1]::text::bigint as rows
from tables t cross join moment m
order by t.name;
