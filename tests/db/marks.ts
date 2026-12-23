import type { Query } from "./client";

/**
 * Puts a mark before every word of a company that has room for it, without the checks and triggers of ordinary use.
 * A security test then sees where words of that company turn up, and how.
 */
export async function markEveryWord(query: Query, customer: string, mark: string) {
  await query("select set_config('daydesk.mark', $1, true), set_config('daydesk.marked', $2, true)", [mark, customer]);
  await query("set local session_replication_role = replica");
  await query(`do $$
    declare one record;
    begin
      for one in select a.attrelid::regclass as "table", a.attname as "column" from pg_attribute a join pg_class c on c.oid = a.attrelid
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relname <> 'audit_log' and a.atttypid = 'text'::regtype and a.attnum > 0
          and a.attgenerated = '' and not a.attisdropped and a.attname !~ '(hash|fingerprint|path)$'
          and a.attname not in ('event', 'once', 'report', 'time_zone', 'type')
          and exists (select from pg_attribute e where e.attrelid = c.oid and e.attname = 'entity_id')
          -- Words from a fixed list stay, or the row would mean nothing.
          and not exists (select from pg_constraint f where f.conrelid = c.oid and f.contype = 'f' and a.attnum = any (f.conkey)) loop
        begin
          execute format('update %s set %I = current_setting(''daydesk.mark'') || '' '' || %2$I
            where entity_id = current_setting(''daydesk.marked'')::uuid and %2$I is not null', one."table", one."column");
        exception when check_violation or unique_violation or foreign_key_violation then null;
        end;
      end loop;
    end $$`);
  await query("set local session_replication_role = origin");
}
