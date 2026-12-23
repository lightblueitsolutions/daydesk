-- M14: what a PC notes beside the activity: USB devices, scans, the clipboard, the network, where it is, failed Windows
-- sign-ins and Private time.

alter table public.entities add column clipboard_since timestamptz, add column location_since timestamptz;
comment on column public.entities.clipboard_since is 'Since when what is copied is logged. Empty while that is off, as it is at first.';
comment on column public.entities.location_since is 'Since when it is noted where PCs are. Empty while that is off, as it is at first.';

create table public.usb_events (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  -- The PC's own id for it, the same each time it is sent.
  sent_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  happened_at timestamptz not null,
  device text not null,
  is_plugged_in boolean not null,
  created_at timestamptz not null default now()
);
comment on table public.usb_events is 'One row each time that a USB device was plugged in or removed.';

create table public.scan_events (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  -- The PC's own id for it, the same each time it is sent.
  sent_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  happened_at timestamptz not null,
  scanner text not null,
  app_name text,
  file_name text,
  created_at timestamptz not null default now()
);
comment on table public.scan_events is 'One row for each scan. The scan itself is not kept.';

create table public.clipboard_events (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  -- The PC's own id for it, the same each time it is sent.
  sent_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  happened_at timestamptz not null,
  copied_text text check (char_length(copied_text) <= 1000),
  created_at timestamptz not null default now()
);
comment on table public.clipboard_events is 'What was copied while the company''s switch was on. A picture is only noted: its text is empty.';

create table public.network_events (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  -- The PC's own id for it, the same each time it is sent.
  sent_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  started_at timestamptz not null,
  kind text not null check (kind in ('wifi', 'cable', 'drop')),
  name text,
  ended_at timestamptz check (ended_at >= started_at),
  created_at timestamptz not null default now()
);
comment on table public.network_events is 'Each connection of a PC, and each time without internet (drop). No end: it still goes on.';

create table public.failed_signins (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  -- The PC's own id for it, the same each time it is sent.
  sent_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  happened_at timestamptz not null,
  account_name text,
  created_at timestamptz not null default now()
);
comment on table public.failed_signins is 'Each wrong Windows password. No account name: no account on that PC has the name that was typed.';

create table public.private_time (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  -- The PC's own id for it, the same each time it is sent.
  sent_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  started_at timestamptz not null,
  ended_at timestamptz check (ended_at >= started_at),
  created_at timestamptz not null default now()
);
comment on table public.private_time is 'When Private time began and ended, and nothing about what was done in it.';

create table public.location_snapshots (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  happened_at timestamptz not null,
  place text,
  created_at timestamptz not null default now()
);
comment on table public.location_snapshots is 'About where a PC was, from its network. No place: it wasn''t known.';

-- What these tables have in common: whose a row is, and who may read it.
do $$
declare
  log record;
begin
  for log in select * from (values
    ('usb_events', 'happened_at', 'monitoring.view'),
    ('scan_events', 'happened_at', 'screen_text.view'),
    ('clipboard_events', 'happened_at', 'screen_text.view'),
    ('network_events', 'started_at', 'monitoring.view'),
    ('failed_signins', 'happened_at', 'monitoring.view'),
    ('private_time', 'started_at', 'monitoring.view'),
    ('location_snapshots', 'happened_at', 'monitoring.view')) as v (name, moment, needs)
  loop
    execute format('alter table public.%I
      add foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
      add foreign key (entity_id, person_id) references public.users (entity_id, id),
      add foreign key (entity_id, location_id, area_id) references public.areas (entity_id, location_id, id)', log.name);
    execute format('create index %I on public.%I (entity_id, %I desc)', log.name || '_time', log.name, log.moment);
    execute format('create index %I on public.%I (entity_id, pc_id, %I desc)', log.name || '_pc', log.name, log.moment);
    execute format('create index %I on public.%I (entity_id, person_id, %I desc)', log.name || '_person', log.name, log.moment);
    execute format('create index %I on public.%I (entity_id, location_id, area_id)', log.name || '_place', log.name);
    execute format('alter table public.%I enable row level security', log.name);
    execute format('create policy %I on public.%I for select to authenticated
      using (entity_id = (select app.my_entity_id()) and (select app.can(''monitoring.view'')) and (select app.can(%L))
        and case when person_id is null then area_id = any ((select app.my_scope_area_ids())::uuid[])
          else person_id = any ((select app.my_person_ids())::uuid[]) end)', log.name || '_read', log.name, log.needs);
    execute format('grant select on public.%I to authenticated', log.name);
    if log.name <> 'location_snapshots' then
      execute format('alter table public.%I add unique (entity_id, pc_id, sent_id)', log.name);
    end if;
  end loop;
end $$;
-- For what goes on today, however long ago it began.
create index network_events_end on public.network_events (entity_id, (coalesce(ended_at, 'infinity')));

alter table public.alerts drop constraint alerts_type_check;
alter table public.alerts add constraint alerts_type_check check (type in ('tamper', 'unmatched_account', 'seat_waiting',
  'uninstall', 'over_break', 'over_estimate', 'failed_signins', 'over_private'));

create or replace function app.kept_from(kind text) returns timestamptz
language sql stable set search_path = '' as $$
  select now() - case kind when 'screenshot' then interval '3 years' when 'recording' then interval '6 months'
    when 'log' then interval '3 years' when 'clipboard' then interval '3 years' when 'page' then interval '1 year' end;
$$;

------------------------------------------------------------------------------------------------- what a PC sends

-- As before, and between when Private time began and ended, should its minutes never come. While it goes on, only they tell.
create or replace function app.is_private(pc uuid, customer uuid, at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from public.activity_minutes m where m.entity_id = customer and m.pc_id = pc
      and m.minute_at = date_trunc('minute', at) and m.state = 'private')
    or exists (select from app.refused_minutes m where m.pc_id = pc and m.minute_at = date_trunc('minute', at) and m.is_private)
    or exists (select from public.private_time t where t.entity_id = customer and t.pc_id = pc and t.started_at <= at and t.ended_at > at);
$$;

-- The moment that a PC may tell for one in Private time: when that began, by the minutes that are known.
create function app.outside_private(pc public.pcs, at timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select case when app.is_private(pc.id, pc.entity_id, at) then coalesce(
      (select max(m.minute_at) + interval '1 minute' from public.activity_minutes m
        where m.entity_id = pc.entity_id and m.pc_id = pc.id and m.minute_at < at and m.minute_at > at - interval '1 day'
          and m.state <> 'private'),
      date_trunc('minute', at)) else at end;
$$;

-- When something ended, by a clock that can be a moment ahead. Nothing while it still goes on.
create function app.end_of(value jsonb) returns timestamptz
language sql stable set search_path = '' as $$
  select least(t.until, now()) from (select app.moment(value, 'to') as until) t where t.until is not null;
$$;

-- The end of what was still going on: a connection, or Private time.
create function app.save_ends(pc public.pcs, logs jsonb) returns void
language sql volatile set search_path = '' as $$
  update public.network_events e set ended_at = greatest(e.started_at, app.outside_private(pc, t.until))
    from jsonb_array_elements(coalesce(nullif(logs -> 'network', 'null'), '[]')) n
    cross join lateral (select app.end_of(n) as until) t
    where e.entity_id = pc.entity_id and e.pc_id = pc.id and e.sent_id = (n ->> 'id')::uuid and e.ended_at is null
      and t.until >= e.started_at;
  update public.private_time e set ended_at = t.until
    from jsonb_array_elements(coalesce(nullif(logs -> 'privateTimes', 'null'), '[]')) n
    cross join lateral (select app.end_of(n) as until) t
    where e.entity_id = pc.entity_id and e.pc_id = pc.id and e.sent_id = (n ->> 'id')::uuid and e.ended_at is null
      and t.until >= e.started_at;
$$;

-- 3 wrong passwords on one PC in 10 minutes are an alert, at the third. What lies within 10 minutes of it counts in the same
-- one. Counted from what is there, so it comes to the same in whatever order they come.
create function app.note_failed_signin(pc public.pcs, at timestamptz) returns void
language plpgsql set search_path = '' as $$
begin
  update public.alerts a set count = (select count(*) from public.failed_signins f where f.entity_id = pc.entity_id and f.pc_id = pc.id
      and f.happened_at between a.fired_at - interval '10 minutes' and a.fired_at + interval '10 minutes')
    where a.entity_id = pc.entity_id and a.pc_id = pc.id and a.type = 'failed_signins'
      and a.fired_at between at - interval '10 minutes' and at + interval '10 minutes';
  if found then
    return;
  end if;
  insert into public.alerts (entity_id, pc_id, person_id, type, fired_at, count)
    select pc.entity_id, pc.id, f.person_id, 'failed_signins', f.happened_at, t.together
    from public.failed_signins f
    cross join lateral (select count(*) as together from public.failed_signins e where e.entity_id = pc.entity_id and e.pc_id = pc.id
      and e.happened_at between f.happened_at - interval '10 minutes' and f.happened_at) t
    where f.entity_id = pc.entity_id and f.pc_id = pc.id and f.happened_at between at and at + interval '10 minutes' and t.together >= 3
    order by f.happened_at, f.id limit 1;
end $$;

-- What was noted between these moments goes, because it was Private time: also from the alerts that count it. A connection that
-- ended in it ended when it began.
create function app.drop_private_between(pc public.pcs, times tstzmultirange) returns void
language plpgsql volatile set search_path = '' as $$
declare
  since constant timestamptz := lower(times);
  until constant timestamptz := upper(times);
  log record;
  tries timestamptz[];
begin
  if times is null or isempty(times) then
    return;
  end if;
  for log in select * from (values ('print_jobs', 'printed_at'), ('usb_events', 'happened_at'), ('scan_events', 'happened_at'),
      ('clipboard_events', 'happened_at'), ('network_events', 'started_at')) v (name, moment) loop
    execute format('delete from public.%1$I e where e.entity_id = $1 and e.pc_id = $2 and e.%2$I >= $3 and e.%2$I < $4 and e.%2$I <@ $5',
      log.name, log.moment) using pc.entity_id, pc.id, since, until, times;
  end loop;
  update public.network_events e set ended_at = greatest(e.started_at, app.outside_private(pc, e.ended_at))
    where e.entity_id = pc.entity_id and e.pc_id = pc.id and e.ended_at >= since and e.ended_at < until and e.ended_at <@ times;

  with gone as (
    delete from public.failed_signins e where e.entity_id = pc.entity_id and e.pc_id = pc.id
      and e.happened_at >= since and e.happened_at < until and e.happened_at <@ times returning e.happened_at)
  select array_agg(g.happened_at) into tries from gone g;
  if tries is not null then
    delete from public.alerts a where a.entity_id = pc.entity_id and a.pc_id = pc.id and a.type = 'failed_signins'
      and (a.fired_at <@ times or (select count(*) from public.failed_signins f where f.entity_id = pc.entity_id and f.pc_id = pc.id
          and f.happened_at between a.fired_at - interval '10 minutes' and a.fired_at) < 3)
      and exists (select from unnest(tries) t where a.fired_at between t - interval '10 minutes' and t + interval '10 minutes');
    perform app.note_failed_signin(pc, f.happened_at) from (
      select distinct e.happened_at from public.failed_signins e
      where e.entity_id = pc.entity_id and e.pc_id = pc.id
        and exists (select from unnest(tries) t where e.happened_at between t - interval '20 minutes' and t + interval '10 minutes')
      order by e.happened_at) f;
  end if;
end $$;

-- Whose each thing is, and whether it may be kept: never what belongs to the whole of an employee's own PC (AD-13), never
-- anything from Private time but when it was, nothing copied while that switch was off, and no sign-ins on a Shared PC.
create function app.save_logs(pc public.pcs, logs jsonb) returns uuid[]
language plpgsql set search_path = '' as $$
declare
  kinds constant text[] := '{usb,scans,clipboard,network,signIns,privateTimes}';
  clipboard_since constant timestamptz := (select e.clipboard_since from public.entities e where e.id = pc.entity_id);
  kind text;
  refused uuid[];
  others uuid[];
  tries timestamptz[];
  at timestamptz;
begin
  foreach kind in array kinds loop
    perform app.check_list(coalesce(nullif(logs -> kind, 'null'), '[]'), 500, true);
  end loop;
  if not exists (select from unnest(kinds) k where jsonb_array_length(coalesce(nullif(logs -> k, 'null'), '[]')) > 0) then
    return '{}';
  end if;
  -- A copied key can't fill the database. A PC keeps them and tries again later.
  if (select count(*) >= 2000 from (
      select e.created_at, e.happened_at as moment, e.entity_id, e.pc_id from public.usb_events e
      union all select e.created_at, e.happened_at, e.entity_id, e.pc_id from public.scan_events e
      union all select e.created_at, e.happened_at, e.entity_id, e.pc_id from public.clipboard_events e
      union all select e.created_at, e.started_at, e.entity_id, e.pc_id from public.network_events e
      union all select e.created_at, e.happened_at, e.entity_id, e.pc_id from public.failed_signins e
      union all select e.created_at, e.started_at, e.entity_id, e.pc_id from public.private_time e) s
    where s.entity_id = pc.entity_id and s.pc_id = pc.id and s.moment > now() - interval '11 days'
      and s.created_at > now() - interval '1 hour')
  then
    raise exception 'limit_reached';
  end if;
  perform app.save_ends(pc, logs);
  -- Private time first: it says what else may stay.
  with began as (
    insert into public.private_time (entity_id, pc_id, sent_id, person_id, location_id, area_id, started_at, ended_at)
      select distinct on (v.id) pc.entity_id, pc.id, v.id, c.person_id, c.location_id, c.area_id, v.at, v.until
      from jsonb_array_elements(coalesce(nullif(logs -> 'privateTimes', 'null'), '[]')) i (item)
      cross join lateral (select (i.item ->> 'id')::uuid as id, app.moment(i.item, 'from') as at, app.end_of(i.item) as until) v
      join lateral app.credit(pc.id, i.item ->> 'account', v.at) c on c.location_id is not null
      where v.at <= now() and v.at > now() - interval '10 days' and coalesce(v.until >= v.at, true)
      order by v.id, v.until on conflict do nothing returning sent_id)
  select array_agg((n ->> 'id')::uuid) into refused
    from jsonb_array_elements(coalesce(nullif(logs -> 'privateTimes', 'null'), '[]')) n
    where not exists (select from began b where b.sent_id = (n ->> 'id')::uuid)
      and not exists (select from public.private_time e where e.entity_id = pc.entity_id and e.pc_id = pc.id
        and e.sent_id = (n ->> 'id')::uuid);
  perform app.drop_private_between(pc, (select range_agg(tstzrange(t.started_at, t.ended_at)) from public.private_time t
    where t.entity_id = pc.entity_id and t.pc_id = pc.id and t.ended_at > t.started_at
      and t.sent_id in (select (n ->> 'id')::uuid from jsonb_array_elements(coalesce(nullif(logs -> 'privateTimes', 'null'), '[]')) n)));

  with sent as materialized (
    select distinct on (k.kind, v.id) k.kind, v.*, c.*
    from unnest(array_remove(kinds, 'privateTimes')) k (kind)
    cross join lateral jsonb_array_elements(coalesce(nullif(logs -> k.kind, 'null'), '[]')) i (item)
    cross join lateral (select (i.item ->> 'id')::uuid as id, i.item,
      app.moment(i.item, case when k.kind = 'network' then 'from' else 'at' end) as at,
      app.end_of(i.item) as until, coalesce(i.item -> 'image' = 'true', false) as is_image,
      app.short_text(i.item, 'name') as name) v
    left join public.pc_assignments w on w.pc_id = pc.id and w.account_id is null and w.starts_at <= v.at
      and coalesce(w.ends_at > v.at, true)
    left join lateral app.credit(pc.id, i.item ->> 'account', v.at) c on v.at <= now() and v.at > now() - interval '10 days'
      and (k.kind = 'clipboard' or w.ownership = 'company') and not app.is_private(pc.id, pc.entity_id, v.at)
      and coalesce(v.until >= v.at, true)
      and case k.kind
        when 'usb' then app.short_text(i.item, 'device') is not null and i.item ->> 'event' in ('plugged_in', 'removed')
        when 'scans' then app.short_text(i.item, 'scanner') is not null
        when 'clipboard' then v.at >= clipboard_since and (v.is_image or i.item ->> 'text' ~ '\S')
        when 'network' then case i.item ->> 'kind' when 'drop' then v.until is not null
          when 'wifi' then v.name is not null when 'cable' then v.name is not null end
        when 'signIns' then w.pc_use <> 'shared'
        else true end
    order by k.kind, v.id, v.until
  ),
  fits as (select s.*, pc.entity_id as customer from sent s where s.location_id is not null),
  usb as (
    insert into public.usb_events (entity_id, pc_id, sent_id, person_id, location_id, area_id, happened_at, device, is_plugged_in)
      select f.customer, pc.id, f.id, f.person_id, f.location_id, f.area_id, f.at, app.short_text(f.item, 'device'),
        f.item ->> 'event' = 'plugged_in'
      from fits f where f.kind = 'usb' on conflict do nothing),
  scans as (
    insert into public.scan_events (entity_id, pc_id, sent_id, person_id, location_id, area_id, happened_at, scanner, app_name, file_name)
      select f.customer, pc.id, f.id, f.person_id, f.location_id, f.area_id, f.at, app.short_text(f.item, 'scanner'),
        app.short_text(f.item, 'app'), nullif(left(trim(f.item ->> 'file'), 300), '')
      from fits f where f.kind = 'scans' on conflict do nothing),
  copies as (
    insert into public.clipboard_events (entity_id, pc_id, sent_id, person_id, location_id, area_id, happened_at, copied_text)
      select f.customer, pc.id, f.id, f.person_id, f.location_id, f.area_id, f.at,
        case when not f.is_image then left(f.item ->> 'text', 1000) end
      from fits f where f.kind = 'clipboard' on conflict do nothing),
  connections as (
    insert into public.network_events (entity_id, pc_id, sent_id, person_id, location_id, area_id, started_at, kind, name, ended_at)
      select f.customer, pc.id, f.id, f.person_id, f.location_id, f.area_id, f.at, f.item ->> 'kind',
        case when f.item ->> 'kind' <> 'drop' then f.name end, case when f.until is not null then greatest(f.at, app.outside_private(pc, f.until)) end
      from fits f where f.kind = 'network' on conflict do nothing),
  wrong as (
    insert into public.failed_signins (entity_id, pc_id, sent_id, person_id, location_id, area_id, happened_at, account_name)
      select f.customer, pc.id, f.id, f.person_id, f.location_id, f.area_id, f.at,
        -- An employee's own PC has private accounts too, and they are never named.
        case when pc.ownership = 'company' then f.name end
      from fits f where f.kind = 'signIns' on conflict do nothing returning happened_at)
  select (select array_agg(s.id) from sent s where s.location_id is null
      -- One that began too long ago to be new, and whose end has just been saved.
      and not exists (select from public.network_events e where s.kind = 'network' and e.entity_id = pc.entity_id
        and e.pc_id = pc.id and e.sent_id = s.id)),
    (select array_agg(distinct w.happened_at) from wrong w)
    into others, tries;
  foreach at in array coalesce(tries, '{}') loop
    perform app.note_failed_signin(pc, at);
  end loop;
  return coalesce(refused, '{}') || coalesce(others, '{}');
end $$;

-- About where a PC is, by the network that it sends from: at the first activity of a day and every 4 hours after it, until
-- midnight. Someone at two PCs is noted once. What comes late was sent from who knows where, so its place isn't known.
create function app.note_places(pc public.pcs, minutes jsonb, place text) returns void
language plpgsql set search_path = '' as $$
declare
  since constant timestamptz := (select e.location_since from public.entities e where e.id = pc.entity_id);
  first_at timestamptz;
  last_at timestamptz;
begin
  if since is null then
    return;
  end if;
  select min(app.moment(m, 'at')), max(app.moment(m, 'at')) into first_at, last_at from jsonb_array_elements(minutes) m;
  -- Two PCs of one person that send at the same moment wait for each other.
  perform pg_advisory_xact_lock(hashtextextended('place ' || w.person_id, 0)) from (
    select distinct m.person_id from public.activity_minutes m where m.entity_id = pc.entity_id and m.pc_id = pc.id
      and m.minute_at >= date_trunc('minute', first_at) and m.minute_at <= last_at and m.person_id is not null order by 1) w;
  loop
    insert into public.location_snapshots (entity_id, pc_id, person_id, location_id, area_id, happened_at, place)
      select m.entity_id, m.pc_id, m.person_id, m.location_id, m.area_id, m.minute_at,
        case when m.minute_at > now() - interval '15 minutes' then nullif(left(trim(place), 120), '') end
      from public.activity_minutes m cross join lateral (select app.zone_of(m.person_id, m.pc_id) as zone) z
      where m.entity_id = pc.entity_id and m.pc_id = pc.id and m.state = 'active' and m.minute_at >= since
        and m.minute_at >= date_trunc('minute', first_at) and m.minute_at <= last_at and m.minute_at > now() - interval '10 days'
        and exists (select from public.pc_assignments w where w.pc_id = pc.id and w.account_id is null and w.ownership = 'company'
          and w.starts_at <= m.minute_at and coalesce(w.ends_at > m.minute_at, true))
        and not exists (select from public.location_snapshots s where s.entity_id = pc.entity_id
          and s.person_id is not distinct from m.person_id and (m.person_id is not null or s.pc_id = pc.id)
          and s.happened_at > m.minute_at - interval '4 hours' and s.happened_at < m.minute_at + interval '4 hours'
          and (s.happened_at at time zone z.zone)::date = (m.minute_at at time zone z.zone)::date)
      order by m.minute_at limit 1;
    exit when not found;
  end loop;
end $$;

-- As before, and with the other logs.
create or replace function app.drop_private_logs(pc public.pcs, private_at timestamptz[]) returns void
language sql volatile set search_path = '' as $$
  select app.drop_private_between(pc, (select range_agg(tstzrange(p.at, p.at + interval '1 minute')) from unnest(private_at) p (at)));
$$;

-- As before, and with the other logs.
create or replace function public.device_upload_batch(
  device_key text, batch_id uuid, events jsonb, minutes jsonb default '[]', apps jsonb default '[]',
  hardware jsonb default null, notices jsonb default '[]', logs jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  refused uuid[];
  refused_minutes jsonb := '[]';
begin
  if batch_id is null then
    raise exception 'invalid';
  end if;
  perform app.check_list(events, 500, true);
  perform app.check_list(coalesce(minutes, '[]'), 1500, false);
  perform app.check_list(coalesce(apps, '[]'), 1000, true);
  perform app.check_list(coalesce(notices, '[]'), 50, true);
  perform app.check_list(coalesce(nullif(logs -> 'prints', 'null'), '[]'), 500, true);
  -- One batch every 5 minutes is usual. After a week offline about 20 come at once.
  if (app.hit('upload ' || pc.id, 120, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;

  refused := app.save_events(pc, events);
  if jsonb_typeof(hardware) = 'object' and app.may_record(pc) then
    perform app.save_hardware(pc, hardware);
  end if;
  if jsonb_array_length(coalesce(notices, '[]')) > 0 then
    refused := refused || app.save_notices(pc, notices);
  end if;
  if jsonb_array_length(coalesce(minutes, '[]')) > 0 then
    refused_minutes := app.save_minutes(pc, minutes);
    perform app.drop_spoiled(pc, minutes);
    perform app.note_places(pc, minutes, logs ->> 'place');
  end if;
  if jsonb_array_length(coalesce(apps, '[]')) > 0 then
    refused := refused || app.save_apps(pc, apps);
  end if;
  -- After the minutes, which say when it was Private time.
  if jsonb_typeof(logs -> 'prints') = 'array' then
    refused := refused || app.save_prints(pc, logs -> 'prints');
  end if;
  refused := refused || app.save_logs(pc, logs);
  return jsonb_build_object('refused', refused, 'refused_minutes', refused_minutes);
end $$;

-- More Private time in a day than the company allows tells the manager. It never ends it.
create function app.note_over_private() returns trigger
language plpgsql set search_path = '' as $$
declare
  most constant int := (select e.private_limit_minutes from public.entities e where e.id = new.entity_id);
begin
  if new.private_min > most then
    insert into public.alerts (entity_id, person_id, type, day, fired_at, detail, delivery)
      select new.entity_id, new.person_id, 'over_private', new.day, m.minute_at + interval '1 minute',
        jsonb_build_object('minutes', new.private_min, 'limit', most), 'digest'
      from app.minutes_of(new.entity_id, new.person_id, null, tstzrange(new.day_from, new.day_to)) m
      where m.state = 'private' order by m.minute_at offset most limit 1
      on conflict (entity_id, person_id, day, type) where day is not null
      do update set detail = excluded.detail where alerts.detail is distinct from excluded.detail;
  end if;
  return null;
end $$;
create trigger over_private after insert on public.daily_summaries for each row
  when (new.person_id is not null and new.private_min > 0) execute function app.note_over_private();

---------------------------------------------------------------------------------------------- what people see of it

-- The newest rows of each log that is asked for, of these people and of what is nobody's in these places. The two are looked up
-- apart, so that someone who sees few people doesn't wait for everyone else's. Wrong passwords for one account within 10 minutes
-- of each other are one row, at the time of the last.
create function app.logged(kinds text[], customer uuid, people uuid[], places uuid[], most int, one_pc uuid default null)
returns table (kind text, id uuid, at timestamptz, pc_id uuid, person_id uuid, facts jsonb)
language plpgsql stable set search_path = '' as $$
declare
  log record;
  rows text;
begin
  for log in select * from (values
    ('usb', 'usb_events', 'happened_at', 1,
      'jsonb_build_object(''device'', e.device, ''event'', case when e.is_plugged_in then ''plugged_in'' else ''removed'' end)'),
    ('scans', 'scan_events', 'happened_at', 1, 'jsonb_build_object(''scanner'', e.scanner, ''app'', e.app_name, ''file'', e.file_name)'),
    ('clipboard', 'clipboard_events', 'happened_at', 1, 'jsonb_build_object(''text'', e.copied_text, ''image'', e.copied_text is null)'),
    ('location', 'location_snapshots', 'happened_at', 1, 'jsonb_build_object(''place'', e.place)'),
    ('print', 'print_jobs', 'printed_at', 1, 'jsonb_build_object(''document'', e.document)'),
    ('sign_ins', 'failed_signins', 'happened_at', 20, null)) v (kind, name, moment, times, facts)
    where v.kind = any (kinds)
  loop
    rows := format('((select * from public.%1$I e where e.entity_id = $1 and e.person_id = any ($2) and e.%2$I > $6
          and ($5 is null or e.pc_id = $5) order by e.%2$I desc, e.id limit $4 * %3$s)
        union all (select * from public.%1$I e where e.entity_id = $1 and e.person_id is null and e.area_id = any ($3) and e.%2$I > $6
          and ($5 is null or e.pc_id = $5) order by e.%2$I desc, e.id limit $4 * %3$s))', log.name, log.moment, log.times);
    return query execute case when log.kind <> 'sign_ins' then
      format('select %L, e.id, e.%2$I, e.pc_id, e.person_id, %3$s from %4$s e order by e.%2$I desc, e.id limit $4',
        log.kind, log.moment, log.facts, rows)
    else format($q$
      select 'sign_ins', (array_agg(b.id order by b.happened_at desc))[1], max(b.happened_at), b.pc_id,
        (array_agg(b.person_id order by b.happened_at desc))[1], jsonb_build_object('account', b.account_name, 'attempts', count(*))
      from (
        select a.*, count(*) filter (where a.is_first) over (partition by a.pc_id, a.account_name order by a.happened_at, a.id) as burst
        from (
          select f.*, coalesce(f.happened_at - lag(f.happened_at) over (partition by f.pc_id, f.account_name order by f.happened_at, f.id)
            > interval '10 minutes', true) as is_first
          from %s f) a) b
      group by b.pc_id, b.account_name, b.burst order by 3 desc, 2 limit $4$q$, rows) end
    using customer, people, places, most, one_pc, app.kept_from(case log.kind when 'clipboard' then 'clipboard' else 'log' end);
  end loop;
end $$;

-- The newest 1,000 of one log, 50 at a time, for those who may see how people work.
create function app.log_page(kind text, page int) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  most constant int := 1000;
  customer constant uuid := app.my_entity_id();
begin
  return (
    with mine as materialized (
      select l.*, row_number() over (order by l.at desc, l.id) as place
      from app.logged(array[kind], customer, app.my_person_ids(), app.my_scope_area_ids(), most + 1) l)
    select jsonb_build_object('found', least((select count(*) from mine), most), 'more', (select count(*) from mine) > most,
      'rows', (select coalesce(jsonb_agg(m.facts || jsonb_build_object('id', m.id, 'at', m.at,
          'time_zone', coalesce(app.zone_of(m.person_id, m.pc_id), 'Asia/Kolkata'), 'pc', p.number, 'use', p.pc_use,
          'person', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = m.person_id)) order by m.place), '[]')
        from mine m join public.pcs p on p.id = m.pc_id
        where m.place <= most and m.place > (greatest(page, 1)::bigint - 1) * 50 and m.place <= greatest(page, 1)::bigint * 50)));
end $$;

-- USB devices, scans or the clipboard. Without the right to screen text the last two say only that they are locked.
create function public.devices_log(show text default 'usb', page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  most constant int := 1000;
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  opens constant boolean := app.can('screen_text.view');
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  elsif show is null or show not in ('usb', 'scans', 'clipboard') then
    raise exception 'invalid';
  end if;
  return case when show = 'usb' or opens then app.log_page(show, page) else '{"found": 0, "more": false, "rows": null}' end
    || jsonb_build_object(
      'clipboard_on', (select e.clipboard_since is not null from public.entities e where e.id = customer),
      'counts', (select jsonb_object_agg(k.kind, case when k.kind = 'usb' or opens
          then (select count(*) from app.logged(array[k.kind], customer, people, places, most)) end)
        from unnest('{usb,scans,clipboard}'::text[]) k (kind)));
end $$;

create function public.location_log(page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return app.log_page('location', page)
    || jsonb_build_object('on', (select e.location_since is not null from public.entities e where e.id = app.my_entity_id()));
end $$;

create function public.sign_in_log(page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return app.log_page('sign_ins', page);
end $$;

-- Each connection and each time without internet that touches today, by the clock of the place where the PC is. One without
-- an end counts only when its PC has been in contact today, and is over once that PC has a later one of its kind (the power
-- can go before the PC could tell). Room for every PC of a big company. Planned anew each time: a plan from when
-- the log was short reads all of it for each PC.
create function public.network_log(page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  most constant int := 10000;
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return (
    -- First the few that can be from today, then each one's PC. Joined at once, a big company's PCs were all tried for each.
    with recent as materialized (
      select n.id, n.pc_id, n.kind, n.name, n.started_at, n.ended_at
      from public.network_events n
      where n.entity_id = customer and coalesce(n.ended_at, 'infinity') > now() - interval '1 day'
        and case when n.person_id is null then n.area_id = any (places) else n.person_id = any (people) end
        and (n.ended_at is not null or (select l.id from public.network_events l where l.entity_id = customer and l.pc_id = n.pc_id
          and l.kind = n.kind and l.started_at > n.started_at order by l.started_at desc limit 1) is null)),
    mine as materialized (
      select r.*, p.number, p.zone, row_number() over (order by p.sequence, r.started_at desc, r.id) as place
      from recent r cross join lateral (
        select c.number, c.sequence, c.last_seen_at, coalesce(app.zone_of(null, c.id), 'Asia/Kolkata') as zone
        from public.pcs c where c.id = r.pc_id limit 1) p
      where coalesce(r.ended_at, p.last_seen_at) >= date_trunc('day', now(), p.zone)
      limit most + 1)
    select jsonb_build_object('found', least((select count(*) from mine), most), 'more', (select count(*) from mine) > most,
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'pc', m.number, 'kind', m.kind, 'name', m.name,
          'at', m.started_at, 'to', m.ended_at, 'time_zone', m.zone) order by m.place), '[]')
        from mine m where m.place <= most and m.place > (greatest(page, 1)::bigint - 1) * 50 and m.place <= greatest(page, 1)::bigint * 50)));
end $$;

-- For the page of one PC: its latest connections, and what it noted last.
create function public.pc_logs(pc_number text) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  mine constant uuid[] := app.my_pc_ids();
  pc uuid;
begin
  if not (app.can('monitoring.view') and app.can('pcs.view')) then
    raise exception 'forbidden';
  end if;
  select p.id into pc from public.pcs p where p.entity_id = customer and p.number = pc_number and p.id = any (mine);
  if pc is null then
    return null;
  end if;
  return jsonb_build_object(
    'network', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'name', n.name, 'at', n.started_at,
        'to', n.ended_at) order by n.started_at desc, n.id), '[]')
      from (select * from public.network_events e where e.entity_id = customer and e.pc_id = pc and e.started_at > app.kept_from('log')
          and case when e.person_id is null then e.area_id = any (places) else e.person_id = any (people) end
        order by e.started_at desc, e.id limit 10) n),
    'recent', (select coalesce(jsonb_agg(l.facts || jsonb_build_object('kind', l.kind, 'id', l.id, 'at', l.at) order by l.at desc, l.id), '[]')
      from (select * from app.logged('{usb,print,sign_ins}', customer, people, places, 10, pc) n order by n.at desc, n.id limit 10) l));
end $$;

-- As before, and with the company's limit.
create or replace function public.person_day(who text, on_day date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  mine constant uuid[] := app.my_person_ids();
  my_pcs constant uuid[] := case when app.can('pcs.view') then app.my_pc_ids() end;
  person public.users;
  frame record;
  zone text;
  hours tstzrange;
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  select * into person from public.users u
    where u.entity_id = customer and u.user_number = who and u.id = any (mine) and u.is_monitored;
  if person.id is null then
    return null;
  end if;
  frame := app.frame_of(customer, person.id, null, on_day);
  zone := frame.zone;
  hours := frame.hours;

  return (
    with pieces as materialized (select * from app.apps_of(customer, person.id, null, hours)),
    names as (select distinct p.kind, p.name from pieces p),
    verdicts as materialized (
      select j.* from app.judge_names(customer, frame.teams, (select array_agg(n.kind order by n.kind, n.name) from names n),
        (select array_agg(n.name order by n.kind, n.name) from names n)) j
    ),
    timed as materialized (select * from app.timed_minutes(customer, person.id, on_day, hours, zone, frame.teams)),
    slots as (
      select distinct on (k.slot) k.slot, k.kind from (
        select t.slot, t.kind, count(*) as minutes from timed t group by t.slot, t.kind) k
      order by k.slot, k.minutes desc,
        array_position(array['productive', 'neutral', 'unproductive', 'private', 'break', 'idle', 'locked'], k.kind)
    ),
    slot_pcs as (
      select distinct on (k.slot) k.slot, case when p.id = any (my_pcs) then p.number end as number from (
        select t.slot, t.pc_id, count(*) as minutes from timed t group by t.slot, t.pc_id) k
      join public.pcs p on p.id = k.pc_id
      order by k.slot, k.minutes desc, p.sequence
    ),
    places as (
      select p.name, p.kind = 'site' as site, v.verdict, p.detail, sum(p.seconds) as seconds
      from pieces p join verdicts v on v.kind = p.kind and v.name = p.name group by 1, 2, 3, 4
    ),
    apps as (
      select p.name, p.site, p.verdict, round(sum(p.seconds))::int as seconds,
        (array_agg(p.detail order by p.seconds desc, p.detail) filter (where p.detail is not null))[1] as detail
      from places p group by p.name, p.site, p.verdict
    ),
    listed as (select a.*, row_number() over (order by a.seconds desc, a.name) as place from apps a)
    select jsonb_build_object(
      'number', person.user_number, 'name', trim(person.first_name || ' ' || person.last_name), 'title', person.title,
      'mode', app.mode_of(person.id), 'own_mode', person.mode_override is not null,
      'location', (select l.name from public.locations l where l.id = person.home_location_id),
      'area', (select a.name from public.areas a where a.id = person.area_id),
      'teams', (select coalesce(jsonb_agg(t.name order by t.name), '[]') from public.team_members m
        join public.teams t on t.id = m.team_id where m.entity_id = customer and m.user_id = person.id),
      'time_zone', zone,
      'private_limit', (select e.private_limit_minutes from public.entities e where e.id = customer),
      'day', (select app.day_figures(d) from public.daily_summaries d
        where d.entity_id = customer and d.person_id = person.id and d.day = on_day),
      'slots', (select coalesce(jsonb_agg(jsonb_build_object('minute', s.slot, 'kind', s.kind, 'pc', p.number)
        order by s.slot), '[]') from slots s left join slot_pcs p on p.slot = s.slot),
      'hours', (select coalesce(jsonb_agg(to_jsonb(h) order by h.hour), '[]') from (
        select t.hour, sum(t.keys) as keys, sum(t.clicks) as clicks from timed t
        group by t.hour having sum(t.keys + t.clicks) > 0) h),
      'apps', (select coalesce(jsonb_agg(to_jsonb(a) - 'place' order by a.place), '[]') from listed a where a.place <= 200),
      'more_apps', (select case when count(*) > 0 then jsonb_build_object('count', count(*), 'seconds', sum(a.seconds)) end
        from listed a where a.place > 200),
      'pcs', case when my_pcs is not null then (select coalesce(jsonb_agg(jsonb_build_object('number', p.number, 'windows_name', p.windows_name,
          'pc_use', p.pc_use, 'ownership', p.ownership, 'seat_state', p.seat_state, 'last_seen_at', p.last_seen_at)
        order by p.sequence), '[]') from app.pcs_of(person.id) p where p.id = any (my_pcs)) end,
      'week', (select jsonb_agg(jsonb_build_object('day', g.day, 'worked', d.worked_min, 'productive', d.productive_min)
          order by g.day)
        from (select today.day - n as day from (select app.day_of(person.id, null, now()) as day) today,
          generate_series(1, 7) n) g
        left join public.daily_summaries d on d.entity_id = customer and d.person_id = person.id and d.day = g.day
          and d.state <> 'no_data')));
end $$;

------------------------------------------------------------------------------------------------------ the switches

create or replace function public.capture_switches() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can('capture.view') then
    raise exception 'forbidden';
  end if;
  return (select jsonb_build_object('live_sound', e.live_sound, 'clipboard', e.clipboard_since is not null,
    'location', e.location_since is not null) from public.entities e where e.id = app.my_entity_id());
end $$;

create function public.log_switch_save(log text, is_on boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('capture.manage');
  called constant text := case log when 'clipboard' then 'Clipboard logging' when 'location' then 'Location snapshots' end;
begin
  if called is null or is_on is null then
    raise exception 'invalid';
  end if;
  update public.entities e set
      clipboard_since = case when log = 'clipboard' then case when is_on then now() end else e.clipboard_since end,
      location_since = case when log = 'location' then case when is_on then now() end else e.location_since end
    where e.id = me.entity_id and (case log when 'clipboard' then e.clipboard_since else e.location_since end is not null) <> is_on;
  if found then
    perform app.write_audit(me.entity_id, me.id, 'Setting changed', 'company', me.entity_id,
      jsonb_build_object(called, case when is_on then 'Off' else 'On' end),
      jsonb_build_object(called, case when is_on then 'On' else 'Off' end), called);
  end if;
end $$;

-- As before, and whether to log what is copied.
create or replace function app.pc_settings(pc public.pcs) returns jsonb
language sql stable set search_path = '' as $$
  select case when not app.may_record(pc) then jsonb_build_object('record', false)
    else jsonb_build_object(
      'record', true,
      'idleAfterMinutes', e.idle_after_minutes,
      'company', e.name,
      'noticeVersion', 1,
      'wholePcSignals', pc.ownership = 'company',
      'clipboard', e.clipboard_since is not null,
      'accounts', coalesce((
        select jsonb_agg(jsonb_build_object('name', a.name, 'fingerprint', a.fingerprint)
            || case when pc.pc_use = 'multi_user' and a.person_id is null then '{"record": false}'
              else app.account_settings(pc, coalesce(pc.person_id, a.person_id)) end
          order by app.account_name(a.name), a.id)
        from public.pc_accounts a
        where a.pc_id = pc.id and (a.is_work_account or (pc.pc_use = 'multi_user' and a.person_id is not null))), '[]'),
      'otherAccounts', case when pc.ownership = 'employee' then jsonb_build_object('record', false)
        else app.account_settings(pc, pc.person_id) end) end
  from public.entities e where e.id = pc.entity_id;
$$;

grant execute on function public.devices_log(text, int), public.location_log(int), public.sign_in_log(int), public.network_log(int),
  public.pc_logs(text), public.log_switch_save(text, boolean) to authenticated;

-- As before, but the two kinds of rows are looked up apart, as in app.logged.
create or replace function public.prints_page(page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  most constant int := 1000;
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  opens constant boolean := app.can('screen_text.view');
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return (
    with mine as materialized (
      select j.*, row_number() over (order by j.printed_at desc, j.id) as place from (
        select a.* from (
          (select * from public.print_jobs b where b.entity_id = customer and b.printed_at > app.kept_from('log') and b.person_id = any (people)
            order by b.printed_at desc, b.id limit most + 1)
          union all (select * from public.print_jobs b where b.entity_id = customer and b.printed_at > app.kept_from('log')
              and b.person_id is null and b.area_id = any (places)
            order by b.printed_at desc, b.id limit most + 1)) a
        order by a.printed_at desc, a.id limit most + 1) j)
    select jsonb_build_object('found', least((select count(*) from mine), most), 'more', (select count(*) from mine) > most,
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'at', j.printed_at,
          'time_zone', coalesce(app.zone_of(j.person_id, j.pc_id), 'Asia/Kolkata'), 'pc', p.number, 'use', p.pc_use,
          'person', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = j.person_id),
          'document', j.document, 'printer', j.printer, 'pages', j.pages, 'copies', j.copies, 'colour', j.is_colour, 'app', j.app_name,
          'images', case when not opens then null when not j.has_images then 'not_available' when j.printed_at <= app.kept_from('page') then 'deleted'
            when exists (select from public.print_pages g where g.entity_id = customer and g.print_job_id = j.id) then 'here' else 'coming' end)
        order by j.place), '[]')
        from mine j join public.pcs p on p.id = j.pc_id
        where j.place <= most and j.place > (greatest(page, 1)::bigint - 1) * 50 and j.place <= greatest(page, 1)::bigint * 50)));
end $$;

-- As before, and private accounts are forgotten in the failed sign-ins too.
create or replace function public.pc_assign(
  pc_id uuid, pc_use text, ownership text, person_id uuid, area_id uuid, work_accounts text[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc public.pcs := app.pc_to_manage(pc_id);
  was constant jsonb := app.pc_set_up(pc);
  person public.users;
  place public.areas;
  names text[] := '{}';
begin
  if pc_use is null or pc_use not in ('personal', 'multi_user', 'shared') then
    raise exception 'invalid' using detail = 'pc_use';
  end if;
  if ownership is null or ownership not in ('company', 'employee') then
    raise exception 'invalid' using detail = 'ownership';
  end if;
  if pc_use = 'personal' then
    if person_id is null then
      raise exception 'invalid' using detail = 'person';
    end if;
    person := app.person_to_assign(person_id);
    select * into place from public.areas a where a.entity_id = pc.entity_id and a.id = person.area_id;
  else
    select a.* into place from public.areas a
      join public.locations l on l.entity_id = a.entity_id and l.id = a.location_id and l.is_active
      where a.entity_id = pc.entity_id and a.id = pc_assign.area_id and a.is_active;
    if place.id is null then
      raise exception 'invalid' using detail = 'area';
    end if;
  end if;
  if ownership = 'employee' then
    select coalesce(array_agg(distinct lower(trim(typed))), '{}') into names
      from unnest(work_accounts) typed where app.account_name(typed) <> '';
    -- "home\work" and "work" typed together are one account.
    names := array(select n from unnest(names) n where n like '%\\%'
      or not exists (select from unnest(names) longer where longer like '%\\%' and app.account_name(longer) = n));
    if cardinality(names) not between 1 and 20 or exists (select from unnest(names) n where char_length(n) > 120)
      -- Two accounts can have the same short name. Only the Admin knows which one is for work.
      or exists (select from unnest(names) n
        where (select count(*) from public.pc_accounts a where a.pc_id = pc.id and app.is_account(a.name, n)) > 1)
    then
      raise exception 'invalid' using detail = 'work_accounts';
    end if;
  end if;

  update public.pcs p set pc_use = pc_assign.pc_use, ownership = pc_assign.ownership, person_id = person.id,
      location_id = place.location_id, area_id = place.id, seat_state = app.seat_for(pc)
    where p.id = pc.id returning * into pc;
  if ownership = 'employee' then
    -- Every other account on this PC is private. It is forgotten, name and all.
    delete from public.pc_accounts a where a.pc_id = pc.id
      and not exists (select from unnest(names) n where app.is_account(a.name, n));
    insert into public.pc_accounts (entity_id, pc_id, name)
      select pc.entity_id, pc.id, n from unnest(names) n
      where not exists (select from public.pc_accounts a where a.pc_id = pc.id and app.is_account(a.name, n));
    -- That a notice was read stays on record, without the name of a private account.
    update public.notice_confirmations c set account_name = 'Private account' where c.pc_id = pc.id
      and not exists (select from unnest(names) n where app.is_account(c.account_name, n));
    -- Nor does a failed sign-in keep one.
    update public.failed_signins f set account_name = null where f.entity_id = pc.entity_id and f.pc_id = pc.id
      and not exists (select from unnest(names) n where app.is_account(f.account_name, n));
    -- So is its hardware, except the Windows version (01-prd.md section 5).
    delete from public.pc_hardware h where h.pc_id = pc.id
      and h.id <> (select n.id from public.pc_hardware n where n.pc_id = pc.id order by n.seen_from desc, n.id limit 1);
    update public.pc_hardware h set make = null, model = null, processor = null, memory_mb = null, disks = null,
      graphics = null, displays = null where h.pc_id = pc.id;
  else
    delete from public.pc_accounts a where a.pc_id = pc.id and a.fingerprint is null and a.person_id is null;
  end if;
  update public.pc_accounts a set is_work_account = (pc.ownership = 'employee'),
      person_id = case when pc.pc_use = 'multi_user' then a.person_id end
    where a.pc_id = pc.id
      and (a.is_work_account <> (pc.ownership = 'employee') or (a.person_id is not null and pc.pc_use <> 'multi_user'));

  if was is distinct from app.pc_set_up(pc) then
    perform app.write_audit(pc.entity_id, app.my_user_id(), 'PC set up', 'pc', pc.id, was, app.pc_set_up(pc), pc.number);
  end if;
  return jsonb_build_object('warning', case when not person.is_monitored then 'not_monitored' end);
end $$;

-- As before, but who asks is worked out once: with a short list of people the database worked it out again for each of them.
create or replace function app.my_entity_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select entity_id from public.users where id = (select app.my_user_id()));
end $$;

create or replace function app.my_role_base() returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select r.base from public.users u join public.roles r on r.id = u.role_id
    where u.id = (select app.my_user_id()));
end $$;

create or replace function app.my_scope_area_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.users;
begin
  select * into me from public.users where id = (select app.my_user_id());
  if app.sees_everyone() then
    return array(select id from public.areas where entity_id = me.entity_id);
  end if;
  if me.id is null or app.my_role_base() = 'employee' then
    return '{}';
  end if;
  return app.scope_area_ids(me.entity_id, me.scope_set_id);
end $$;

create or replace function app.can(permission text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select from app.permissions p where p.key = can.permission) then
    raise exception 'invalid' using detail = format('No such right: %s', can.permission);
  end if;
  return coalesce(app.my_role_base() = 'super_admin', false) or exists (
    select from public.users u
    join public.role_permissions r on r.entity_id = u.entity_id and r.role_id = u.role_id
    where u.id = (select app.my_user_id()) and r.permission = can.permission);
end $$;

create or replace function app.need_right(permission text) returns public.users
language plpgsql stable set search_path = '' as $$
declare
  me public.users;
begin
  if not app.can(permission) then
    raise exception 'forbidden';
  end if;
  select * into me from public.users where id = (select app.my_user_id());
  return me;
end $$;
