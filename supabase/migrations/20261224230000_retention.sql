-- M28: how long each kind of data is kept, and the night's deletion (01-prd.md section 9, 04-architecture.md section 10).
-- The file goes first, then its row. The audit trail and Work data stay; a customer that left goes after 90 days.

-- ---------- The periods ----------
create table public.retention_settings (
  entity_id uuid not null references public.entities (id) on delete cascade,
  kind text not null,
  months int not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (entity_id, kind)
);
create trigger touch before update on public.retention_settings for each row execute function app.touch();
alter table public.retention_settings enable row level security;
create policy retention_settings_read on public.retention_settings for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('retention.view')));
grant select on public.retention_settings to authenticated;

-- What a customer can choose, and what it starts with.
create function app.retention_kinds() returns table (kind text, name text, shortest int, longest int, usual int)
language sql immutable set search_path = '' as $$
  values ('screenshot', 'Screenshots and their screen text', 12, 60, 36), ('recording', 'Recordings', 6, 12, 6),
    ('activity', 'Activity', 12, 60, 60), ('page', 'Printed-page images and scans', 12, 60, 12),
    ('clipboard', 'Clipboard log', 12, 60, 36),
    ('log', 'USB, network history, failed sign-ins, location snapshots, print and scan logs', 12, 60, 36);
$$;

create function app.may_keep(kind text, months int) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce((select may_keep.months between k.shortest and k.longest and may_keep.months % k.shortest = 0
    from app.retention_kinds() k where k.kind = may_keep.kind), false);
$$;
alter table public.retention_settings add check (app.may_keep(kind, months));

create function app.months_kept(customer uuid, kind text) returns int
language sql stable set search_path = '' as $$
  select coalesce((select s.months from public.retention_settings s where s.entity_id = customer and s.kind = months_kept.kind),
    (select k.usual from app.retention_kinds() k where k.kind = months_kept.kind));
$$;

-- What is older than this isn't shown any more, also before the night deletes it.
drop function app.kept_from(text);
create function app.kept_from(kind text, customer uuid default app.my_entity_id()) returns timestamptz
language sql stable set search_path = '' as $$
  select now() - make_interval(months => app.months_kept(customer, kind));
$$;

-- The period was fixed until now and is looked up from here on: once for each question, not once for each row. Only that changes
-- in these functions, so they are rewritten from what they are.
do $$
declare
  f record;
  text_now text;
begin
  for f in
    select p.oid, p.proname as name from pg_proc p where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace) and p.prokind = 'f'
      and p.prosrc like '%app.kept_from(''%' and p.proname <> 'kept_from'
  loop
    text_now := pg_get_functiondef(f.oid);
    text_now := regexp_replace(text_now, '(?<!select )app\.kept_from\((''[a-z]+'')\)', '(select app.kept_from(\1))', 'g');
    if f.name = 'prints_page' then
      -- When a longer period is chosen, pictures that went under the shorter one don't come any more. The shortest is a year.
      assert position(' else ''coming'' end' in text_now) > 0;
      text_now := replace(text_now, ' else ''coming'' end', ' when j.printed_at <= now() - interval ''1 year'' then ''deleted'' else ''coming'' end');
    end if;
    execute text_now;
  end loop;
end $$;

create function public.retention_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('retention.view');
begin
  return jsonb_build_object('may_change', app.can('retention.manage'),
    'months', (select jsonb_object_agg(k.kind, app.months_kept(me.entity_id, k.kind)) from app.retention_kinds() k));
end $$;

-- For the words on the pages that show captured data, such as "older than 3 years".
create function public.kept_for(kind text) returns int
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('monitoring.view');
begin
  return app.months_kept(me.entity_id, kind);
end $$;

-- ---------- What is deleted ----------
-- Each table with captured data, the kind it belongs to and the moment that counts.
create function app.captured_tables() returns table (kind text, name text, moment text, has_files boolean)
language sql immutable set search_path = '' as $$
  values ('screenshot', 'screenshots', 'taken_at', true), ('recording', 'recordings', 'asked_at', true),
    ('page', 'print_pages', null, true),
    ('activity', 'activity_minutes', 'minute_at', false), ('activity', 'app_usage', 'started_at', false),
    ('activity', 'daily_summaries', 'day', false), ('activity', 'idle_answers', 'started_at', false),
    ('activity', 'private_time', 'started_at', false), ('activity', 'pc_events', 'happened_at', false),
    ('activity', 'alerts', 'fired_at', false), ('activity', 'rule_fires', 'fired_at', false),
    ('clipboard', 'clipboard_events', 'happened_at', false),
    ('log', 'usb_events', 'happened_at', false), ('log', 'scan_events', 'happened_at', false),
    ('log', 'network_events', 'started_at', false), ('log', 'failed_signins', 'happened_at', false),
    ('log', 'location_snapshots', 'happened_at', false), ('log', 'print_jobs', 'printed_at', false);
$$;

-- The oldest that a customer has of one kind, before a moment.
create function app.oldest_of(customer uuid, kind text, before timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  one record;
  found_at timestamptz;
  oldest timestamptz;
begin
  for one in select t.name, t.moment from app.captured_tables() t where t.kind = oldest_of.kind loop
    if one.name = 'print_pages' then
      select min(j.printed_at) into found_at from public.print_jobs j where j.entity_id = customer and j.printed_at < before
        and exists (select from public.print_pages g where g.entity_id = customer and g.print_job_id = j.id);
    elsif one.name in ('daily_summaries', 'alerts') then
      execute format('select min(t.%I) from public.%I t where t.entity_id = $1 and t.%1$I < $2', one.moment, one.name)
        into found_at using customer, before;
    else
      -- PC by PC, because that is how they are found quickly.
      execute format('select min(o.at) from public.pcs p cross join lateral (select t.%1$I as at from public.%2$I t
          where t.entity_id = p.entity_id and t.pc_id = p.id and t.%1$I < $2 order by t.%1$I limit 1) o where p.entity_id = $1',
        one.moment, one.name) into found_at using customer, before;
    end if;
    oldest := least(oldest, found_at);
  end loop;
  return oldest;
end $$;

-- How much would go tonight with this period: whole months, or days when it is less than one.
create function public.retention_effect(kind text, months int) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '55s' as $$
declare
  me constant public.users := app.need_right('retention.manage');
  before constant timestamptz := now() - make_interval(months => retention_effect.months);
  oldest timestamptz;
  gap interval;
  whole int;
begin
  if not app.may_keep(kind, months) then
    raise exception 'invalid: months';
  end if;
  oldest := app.oldest_of(me.entity_id, kind, before);
  gap := age(before, coalesce(oldest, before));
  whole := extract(year from gap) * 12 + extract(month from gap);
  return jsonb_build_object('months', whole, 'days', case when whole > 0 or oldest is null then 0
    else ceil(extract(epoch from before - oldest) / 86400) end);
end $$;

create function public.retention_set(kind text, months int, confirmed boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('retention.manage');
  was int;
begin
  if not exists (select from app.retention_kinds() k where k.kind = retention_set.kind) then
    raise exception 'invalid: kind';
  elsif months is null or not app.may_keep(kind, months) then
    raise exception 'invalid: months';
  end if;
  perform from public.entities e where e.id = me.entity_id for no key update;
  was := app.months_kept(me.entity_id, kind);
  if months = was then
    return;
  elsif months < was and confirmed is not true then
    raise exception 'not_confirmed';
  end if;
  insert into public.retention_settings as s (entity_id, kind, months) values (me.entity_id, retention_set.kind, retention_set.months)
    on conflict on constraint retention_settings_pkey do update set months = excluded.months;
  -- What the night is still deleting: a longer period saves it at once, a shorter one waits for the next night.
  update app.retention_due d set before = least(d.before, app.kept_from(retention_set.kind, me.entity_id))
    where d.entity_id = me.entity_id and d.kind = retention_set.kind;
  perform app.write_audit(me.entity_id, me.id, 'Retention changed', 'company', me.entity_id, jsonb_build_object('months', was),
    jsonb_build_object('months', months), (select k.name from app.retention_kinds() k where k.kind = retention_set.kind));
end $$;

-- ---------- The night ----------
-- What the last night found to be too old. It is worked off in parts, minute by minute, and a shorter period that is
-- chosen during the day counts from the next night on. For a customer that left, everything is too old.
create table app.retention_due (
  entity_id uuid not null references public.entities (id) on delete cascade,
  kind text not null,
  before timestamptz not null,
  -- Up to when the site was given files to delete. Their rows go, also when a longer period was chosen meanwhile.
  given_before timestamptz,
  primary key (entity_id, kind)
);
alter table app.retention_due enable row level security;

alter table public.entities add cancelled_at timestamptz, add data_deleted_at timestamptz;
update public.entities set cancelled_at = now() where status = 'cancelled';
alter table public.entities add check ((status = 'cancelled') = (cancelled_at is not null));

create function app.note_cancelled() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.cancelled_at := case when new.status = 'cancelled' then now() end;
  new.data_deleted_at := null;
  return new;
end $$;
create trigger note_cancelled before insert or update of status on public.entities
  for each row execute function app.note_cancelled();

create function app.is_to_be_deleted(customer uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from public.entities e where e.id = customer and e.status = 'cancelled' and e.data_deleted_at is null
    and e.cancelled_at <= now() - interval '90 days');
$$;

-- A picture or a clip can come before the note that its moment was Private time. It goes at once: once the note is as old as the
-- company keeps activity, nothing would hide the picture any more.
create function app.drop_private_media() returns trigger
language plpgsql set search_path = '' as $$
begin
  with shots as (
    delete from public.screenshots s where s.entity_id = new.entity_id and s.pc_id = new.pc_id
      and s.taken_at >= new.started_at and s.taken_at < new.ended_at returning s.file_path, s.thumb_path),
  clips as (
    select r.id, r.file_path from public.recordings r where r.entity_id = new.entity_id and r.pc_id = new.pc_id and r.state = 'saved'
      and r.asked_at > new.started_at - interval '1 day' and r.started_at < new.ended_at
      and r.started_at + r.seconds * interval '1 second' > new.started_at for update),
  failed as (
    update public.recordings r set state = 'failed', file_path = null, started_at = null, seconds = null, bytes = null
      from clips c where r.id = c.id)
  insert into app.old_files (path, delete_after)
    select f.path, now() + interval '10 minutes' from (
      select unnest(array[s.file_path, s.thumb_path]) as path from shots s union all select c.file_path from clips c) f
    where f.path is not null on conflict do nothing;
  return null;
end $$;
create trigger drop_private_media after insert or update of ended_at on public.private_time
  for each row when (new.ended_at > new.started_at) execute function app.drop_private_media();
update public.private_time set ended_at = ended_at where ended_at is not null;

create function app.job_retention() returns text
language sql set search_path = '' as $$
  insert into app.retention_due as d (entity_id, kind, before)
    select e.id, k.kind, case when app.is_to_be_deleted(e.id) then 'infinity' else app.kept_from(k.kind, e.id) end
    from public.entities e cross join app.retention_kinds() k where e.data_deleted_at is null
    union all
    select e.id, 'everything', 'infinity' from public.entities e where app.is_to_be_deleted(e.id)
    on conflict (entity_id, kind) do update set before = excluded.before;
  select null::text;
$$;
insert into app.jobs (name) values ('retention');

create or replace function app.job_is_due(job text, last_done timestamptz, at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select case job
    when 'subscription' then last_done < app.last_time('06:00', at)
    when 'usage' then last_done < app.last_time('03:00', at)
    when 'retention' then last_done < app.last_time('01:00', at)
    when 'usual_lunch' then last_done < app.last_time('04:00', at) or exists (select from app.lunches_to_learn)
    when 'slices' then last_done <= at - interval '1 day'
    when 'notifications' then last_done <= at - interval '1 day'
    when 'rollout' then last_done <= at - interval '15 minutes'
    when 'day_close' then last_done <= at - interval '5 minutes'
    else last_done <= at end;
$$;

-- Everything of a customer that left, once its captured data has gone. The files of its tasks and exports wait for the clean-up.
create function app.delete_customer_data(customer uuid) returns void
language plpgsql set search_path = '' as $$
declare
  sign_ins constant uuid[] := array(select l.auth_user_id from public.user_logins l where l.entity_id = customer and l.auth_user_id is not null);
  one text;
  gone bigint;
  moved boolean := true;
  held text;
begin
  -- Nobody can bring it back while its data goes. One that came back just before keeps everything.
  perform from public.entities e where e.id = customer for update;
  if not app.is_to_be_deleted(customer) then
    return;
  end if;
  insert into app.old_files (path, delete_after)
    select f.path, now() from (
      select t.path from public.task_files t where t.entity_id = customer
      union select j.file_path from public.export_jobs j where j.entity_id = customer
      union select p.path from app.export_parts p join public.export_jobs j on j.id = p.job_id where j.entity_id = customer
      union select unnest(array[u.file_path, u.thumb_path]) from app.uploads u join public.pcs p on p.id = u.pc_id where p.entity_id = customer
      union select unnest(array[b.file_path, b.thumb_path]) from app.blurs b where b.entity_id = customer
      union select l.file_path from app.live_pictures l join public.live_view_sessions v on v.id = l.session_id where v.entity_id = customer) f
    where f.path is not null on conflict do nothing;
  -- Tables hold on to each other, so round after round, until a round finds nothing.
  while moved loop
    moved := false;
    held := null;
    for one in
      select a.attrelid::regclass::text from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid
      where a.attname = 'entity_id' and not a.attisdropped and c.relkind in ('r', 'p') and not c.relispartition
        and c.relnamespace in ('public'::regnamespace, 'app'::regnamespace)
        and c.oid not in ('public.audit_log'::regclass, 'public.platform_audit'::regclass, 'public.payments'::regclass,
          'public.subscriptions'::regclass, 'app.retention_due'::regclass)
      order by 1
    loop
      begin
        execute format('delete from %s where entity_id = $1', one) using customer;
        get diagnostics gone = row_count;
        moved := moved or gone > 0;
      exception when foreign_key_violation then
        held := one;
      end;
    end loop;
  end loop;
  if held is not null then
    raise exception 'Something still holds on to %', held;
  end if;
  delete from auth.users u where u.id = any (sign_ins);
  update public.entities e set data_deleted_at = now() where e.id = customer;
  perform app.write_system_audits('Customer data deleted', '90 days after the customer left', customer);
end $$;

-- The next part of the night's work: the captures whose files the site deletes now, or rows without a file that went here.
-- `more` is false when nothing is left. Without a file store, what has a file waits. `skip` has the rows whose files couldn't be
-- deleted just now, so that they hold up nothing else. `problem` says why a customer that left couldn't be deleted.
create function public.expired_take(with_files boolean, skip uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' set statement_timeout = '4min' as $$
declare
  due app.retention_due;
  one record;
  captures jsonb;
  gone bigint;
  waits boolean;
  problem text;
begin
  -- The pages before the notes of their print jobs, and the rest of the customers that left at the very end.
  for due in select * from app.retention_due d order by d.kind = 'everything', d.entity_id, d.kind <> 'page', d.kind
    for update skip locked loop
    if due.before = 'infinity' and not app.is_to_be_deleted(due.entity_id) then
      delete from app.retention_due d where d.entity_id = due.entity_id and d.kind = due.kind;
      continue;
    elsif due.kind = 'everything' then
      if not exists (select from app.retention_due d where d.entity_id = due.entity_id and d.kind <> 'everything') then
        begin
          perform app.delete_customer_data(due.entity_id);
          delete from app.retention_due d where d.entity_id = due.entity_id;
          return '{"more": true, "captures": []}';
        exception when others then
          problem := sqlerrm;
        end;
      end if;
      continue;
    elsif due.before <> 'infinity' then
      -- A longer period may have been chosen since the night began.
      due.before := least(due.before, app.kept_from(due.kind, due.entity_id));
    end if;

    waits := false;
    for one in select * from app.captured_tables() t where t.kind = due.kind loop
      if one.has_files then
        if due.kind = 'screenshot' then
          select jsonb_agg(jsonb_build_object('key', jsonb_build_object('id', s.id, 'at', s.taken_at),
            'paths', array_remove(array[s.file_path, s.thumb_path], null))) into captures
          from (select * from public.screenshots c where c.entity_id = due.entity_id and c.taken_at < due.before
            and c.id <> all (skip) limit 200) s;
        elsif due.kind = 'recording' then
          select jsonb_agg(jsonb_build_object('key', jsonb_build_object('id', r.id), 'paths', array_remove(array[r.file_path], null)))
          into captures
          from (select * from public.recordings c where c.entity_id = due.entity_id and c.asked_at < due.before
            and c.id <> all (skip) limit 200) r;
        else
          select jsonb_agg(jsonb_build_object('key', jsonb_build_object('id', g.print_job_id, 'page', g.page_no),
            'paths', array_remove(array[g.file_path], null))) into captures
          from (select c.* from public.print_jobs j join public.print_pages c on c.entity_id = j.entity_id and c.print_job_id = j.id
            where j.entity_id = due.entity_id and j.printed_at < due.before and j.id <> all (skip) limit 200) g;
        end if;
        if captures is not null and with_files then
          update app.retention_due d set given_before = due.before where d.entity_id = due.entity_id and d.kind = due.kind;
          return jsonb_build_object('more', true, 'captures', (select jsonb_agg(c || jsonb_build_object('kind', due.kind,
            'customer', due.entity_id)) from jsonb_array_elements(captures) c));
        end if;
        waits := captures is not null or cardinality(skip) > 0;
      else
        execute format('delete from public.%1$I t using (select c.tableoid, c.ctid from public.%1$I c
            where c.entity_id = $1 and c.%2$I < $2 %3$s limit 10000) o
          where t.%2$I < $2 and t.tableoid = o.tableoid and t.ctid = o.ctid', one.name, one.moment,
          -- The note of a print job is needed for as long as the pictures of its pages are there.
          case one.name when 'print_jobs' then
            'and not exists (select from public.print_pages g where g.entity_id = c.entity_id and g.print_job_id = c.id)' end)
          using due.entity_id, due.before;
        get diagnostics gone = row_count;
        if gone > 0 then
          return '{"more": true, "captures": []}';
        end if;
      end if;
    end loop;
    if not waits then
      delete from app.retention_due d where d.entity_id = due.entity_id and d.kind = due.kind;
    end if;
  end loop;
  return jsonb_build_object('more', false, 'captures', '[]'::jsonb, 'problem', problem);
end $$;

-- Their files are deleted, so the rows go. One that isn't due stays, whatever is asked.
create function public.expired_gone(captures jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.screenshots s using jsonb_array_elements(captures) c, app.retention_due d
    where c ->> 'kind' = 'screenshot' and d.entity_id = (c ->> 'customer')::uuid and d.kind = 'screenshot' and s.entity_id = d.entity_id
      and s.id = (c -> 'key' ->> 'id')::uuid and s.taken_at = (c -> 'key' ->> 'at')::timestamptz and s.taken_at < d.given_before;
  delete from public.recordings r using jsonb_array_elements(captures) c, app.retention_due d
    where c ->> 'kind' = 'recording' and d.entity_id = (c ->> 'customer')::uuid and d.kind = 'recording' and r.entity_id = d.entity_id
      and r.id = (c -> 'key' ->> 'id')::uuid and r.asked_at < d.given_before;
  delete from public.print_pages g using jsonb_array_elements(captures) c, app.retention_due d, public.print_jobs j
    where c ->> 'kind' = 'page' and d.entity_id = (c ->> 'customer')::uuid and d.kind = 'page' and g.entity_id = d.entity_id
      and g.print_job_id = (c -> 'key' ->> 'id')::uuid and g.page_no = (c -> 'key' ->> 'page')::int
      and j.entity_id = g.entity_id and j.id = g.print_job_id and j.printed_at < d.given_before;
  -- A page that goes asks for its file to be deleted, which was done already.
  delete from app.old_files o using jsonb_array_elements(captures) c
    where c ->> 'kind' = 'page' and o.path = c -> 'paths' ->> 0;
end $$;

grant execute on function public.kept_for(text), public.retention_page(), public.retention_effect(text, int), public.retention_set(text, int, boolean) to authenticated;
grant execute on function public.expired_take(boolean, uuid[]), public.expired_gone(jsonb) to service_role;
