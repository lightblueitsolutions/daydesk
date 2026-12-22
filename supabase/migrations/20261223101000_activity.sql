-- M3: worked and idle minutes, apps and sites, and the daily summaries that every screen and report reads.
--
-- The program sends plain facts: for each minute the key presses, clicks and whether the mouse moved, and which app was
-- in front. The person, the place, idle time and productivity are worked out here, so a PC can't get them wrong.

----------------------------------------------------------------------------------------------------- monthly slices

create table public.activity_minutes (
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  minute_at timestamptz not null check (minute_at = date_trunc('minute', minute_at)),
  state text not null check (state in ('active', 'idle', 'private', 'locked')),
  keys int not null default 0 check (keys >= 0),
  clicks int not null default 0 check (clicks >= 0),
  mouse_active boolean not null default false,
  created_at timestamptz not null default now(),
  check (state in ('active', 'idle') or (keys = 0 and clicks = 0 and not mouse_active)),
  unique nulls not distinct (entity_id, pc_id, minute_at, person_id),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, location_id, area_id) references public.areas (entity_id, location_id, id)
) partition by range (minute_at);
comment on table public.activity_minutes is 'One row for each minute of a PC. Counts only: which keys were pressed is never sent or kept.';
comment on column public.activity_minutes.person_id is 'Empty on a Shared PC, and for a Windows account that isn''t matched yet.';
create index activity_minutes_person on public.activity_minutes (entity_id, person_id, minute_at);
create index activity_minutes_place on public.activity_minutes (entity_id, location_id, area_id);

create table public.app_usage (
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  started_at timestamptz not null,
  ended_at timestamptz not null check (ended_at > started_at and ended_at <= started_at + interval '1 hour'),
  app_name text not null check (char_length(app_name) between 1 and 120),
  window_title text check (char_length(window_title) <= 300),
  site_host text check (char_length(site_host) <= 253),
  site_address text check (char_length(site_address) <= 2000),
  is_private_window boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (entity_id, pc_id, id, started_at),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, location_id, area_id) references public.areas (entity_id, location_id, id)
) partition by range (started_at);
create index app_usage_person on public.app_usage (entity_id, person_id, started_at);
create index app_usage_pc on public.app_usage (entity_id, pc_id, started_at);
create index app_usage_place on public.app_usage (entity_id, location_id, area_id);

-- One drawer a month for all customers together. They stand outside `public`, so nobody can reach one around the rules.
create function app.make_slices(first_month date, last_month date) returns void
language plpgsql set search_path = '' as $$
declare
  whole text;
  month date;
begin
  foreach whole in array array['activity_minutes', 'app_usage'] loop
    for month in select generate_series(date_trunc('month', first_month), date_trunc('month', last_month), '1 month')::date loop
      if to_regclass(format('app.%I', whole || to_char(month, '_YYYY_MM'))) is null then
        execute format('create table app.%I partition of public.%I for values from (%L) to (%L)',
          whole || to_char(month, '_YYYY_MM'), whole, month || ' 00:00+00', (month + interval '1 month')::date || ' 00:00+00');
      end if;
    end loop;
  end loop;
end $$;
select app.make_slices(least(date '2026-12-01', current_date), (current_date + interval '2 months')::date);

------------------------------------------------------------------------------------------------------- productivity

-- M10 adds the screen and the functions that change these. The figures need the lists from the start.
create table public.productivity_groups (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  team_id uuid,
  verdict text not null check (verdict in ('productive', 'neutral', 'unproductive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  unique nulls not distinct (entity_id, team_id, verdict),
  foreign key (entity_id, team_id) references public.teams (entity_id, id) on delete cascade
);
comment on column public.productivity_groups.team_id is 'Empty for the company''s own list. A team''s list wins for its people.';
create trigger touch before update on public.productivity_groups for each row execute function app.touch();

create table public.productivity_items (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  group_id uuid not null,
  kind text not null check (kind in ('app', 'site')),
  name text not null check (name = trim(name) and char_length(name) between 1 and 253),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind = 'app' or name = lower(name)),
  foreign key (entity_id, group_id) references public.productivity_groups (entity_id, id) on delete cascade
);
create unique index productivity_items_once on public.productivity_items (entity_id, group_id, kind, lower(name));
create trigger touch before update on public.productivity_items for each row execute function app.touch();

-- Which list an app or site is on, for one person. A website is judged by its own address, never by its browser.
-- A team's list beats the company's; if two teams disagree, the more allowing one wins; on no list means neutral.
create function app.verdict_of(customer uuid, person uuid, app_name text, site_host text) returns text
language sql stable set search_path = '' as $$
  select coalesce((
    select best.verdict from (
      select distinct on (g.team_id) g.team_id, g.verdict
      from public.productivity_items i
      join public.productivity_groups g on g.entity_id = i.entity_id and g.id = i.group_id
      where i.entity_id = customer
        and (g.team_id is null or g.team_id in (
          select m.team_id from public.team_members m where m.entity_id = customer and m.user_id = person))
        and case when site_host is null then i.kind = 'app' and lower(i.name) = lower(verdict_of.app_name)
          else i.kind = 'site' and (site_host = i.name or right(site_host, length(i.name) + 1) = '.' || i.name) end
      order by g.team_id, length(i.name) desc, array_position(array['productive', 'neutral', 'unproductive'], g.verdict)
    ) best
    order by best.team_id is null, array_position(array['productive', 'neutral', 'unproductive'], best.verdict)
    limit 1), 'neutral');
$$;

--------------------------------------------------------------------------------------------------------- summaries

create table public.daily_summaries (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  day date not null,
  person_id uuid,
  pc_id uuid,
  area_id uuid,
  state text not null check (state in ('complete', 'partial', 'no_data')),
  first_at timestamptz,
  last_at timestamptz,
  worked_min int not null default 0,
  idle_min int not null default 0,
  break_min int not null default 0,
  private_min int not null default 0,
  productive_min int not null default 0,
  neutral_min int not null default 0,
  unproductive_min int not null default 0,
  keys int not null default 0,
  typing_keys int not null default 0,
  typing_min int not null default 0,
  clicks int not null default 0,
  mouse_min int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(person_id, pc_id) = 1),
  check ((pc_id is null) = (area_id is null)),
  check (productive_min + neutral_min + unproductive_min = worked_min),
  check (break_min <= idle_min),
  unique (entity_id, person_id, day),
  unique (entity_id, pc_id, day),
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, area_id) references public.areas (entity_id, id)
);
comment on column public.daily_summaries.area_id is 'Where the PC stood, which decides who sees a day that belongs to nobody.';
comment on table public.daily_summaries is 'One row for each person and day, or for a PC when nobody is credited. Screens read this, not the minutes.';
comment on column public.daily_summaries.typing_keys is 'Key presses in typing minutes, which have at least 10. The typing speed is worked out from these.';
create index daily_summaries_area on public.daily_summaries (entity_id, area_id);
create index daily_summaries_day on public.daily_summaries (entity_id, day);
create trigger touch before update on public.daily_summaries for each row execute function app.touch();

-- The days whose summary is out of date. Uploads only add rows, and the summaries job takes away the ones it has seen, so
-- neither waits for the other and nothing that arrives in between is missed.
create table app.days_to_sum (
  id bigint generated always as identity primary key,
  entity_id uuid not null references public.entities (id) on delete cascade,
  person_id uuid references public.users (id) on delete cascade,
  pc_id uuid references public.pcs (id) on delete cascade,
  day date not null,
  due_at timestamptz not null default now(),
  tries int not null default 0,
  check (num_nonnulls(person_id, pc_id) = 1)
);
create index days_to_sum_due on app.days_to_sum (due_at, id);
create index days_to_sum_person on app.days_to_sum (person_id, day);
create index days_to_sum_pc on app.days_to_sum (pc_id, day);

create table app.closed_days (
  location_id uuid primary key references public.locations (id) on delete cascade,
  day date not null
);
comment on table app.closed_days is 'The last day that was closed for each location, at 02:00 the next morning.';

-- The time zone a person's or a PC's day follows.
create function app.zone_of(person uuid, pc uuid) returns text
language sql stable set search_path = '' as $$
  select l.time_zone from public.locations l
  where l.id = coalesce((select u.home_location_id from public.users u where u.id = person),
    (select p.location_id from public.pcs p where p.id = pc));
$$;

-- The day a moment counts for, and the hours of a day. Without shifts a day runs from midnight to midnight. M11 brings
-- shifts, and changes these two functions so that overnight work counts on the day it started.
create function app.day_of(person uuid, pc uuid, at timestamptz) returns date
language sql stable set search_path = '' as $$
  select (at at time zone coalesce(app.zone_of(person, pc), 'Asia/Kolkata'))::date;
$$;
create function app.hours_of(person uuid, pc uuid, day date) returns tstzrange
language sql stable set search_path = '' as $$
  select tstzrange(day::timestamp at time zone z.name, (day + 1)::timestamp at time zone z.name)
  from (select coalesce(app.zone_of(person, pc), 'Asia/Kolkata') as name) z;
$$;

-- Each minute of a person's day, once. On two PCs at the same time it counts on the one with more input.
-- The two halves are apart so that each uses its own index.
create function app.minutes_of(customer uuid, person uuid, pc uuid, hours tstzrange)
returns table (minute_at timestamptz, state text, keys int, clicks int, mouse_active boolean, pc_id uuid, area_id uuid)
language sql stable set search_path = '' as $$
  select distinct on (m.minute_at) m.minute_at, m.state, m.keys, m.clicks, m.mouse_active, m.pc_id, m.area_id
  from (
    select * from public.activity_minutes a
    where person is not null and a.entity_id = customer and a.person_id = person
      and a.minute_at >= lower(hours) and a.minute_at < upper(hours)
    union all
    select * from public.activity_minutes a
    where person is null and a.entity_id = customer and a.pc_id = pc and a.person_id is null
      and a.minute_at >= lower(hours) and a.minute_at < upper(hours)
  ) m
  order by m.minute_at, m.keys + m.clicks + m.mouse_active::int desc,
    array_position(array['private', 'active', 'idle', 'locked'], m.state), m.pc_id;
$$;

-- What was in front in each active minute, for how many seconds.
create function app.apps_of(customer uuid, person uuid, pc uuid, hours tstzrange)
returns table (minute_at timestamptz, app_name text, site_host text, detail text, seconds numeric, verdict text)
language sql stable set search_path = '' as $$
  with pieces as materialized (
    select a.pc_id, a.started_at, a.ended_at, a.app_name, a.site_host, coalesce(a.site_address, a.window_title) as detail
    from public.app_usage a
    where person is not null and a.entity_id = customer and a.person_id = person
      and a.started_at > lower(hours) - interval '1 hour' and a.started_at < upper(hours)
    union all
    select a.pc_id, a.started_at, a.ended_at, a.app_name, a.site_host, coalesce(a.site_address, a.window_title)
    from public.app_usage a
    where person is null and a.entity_id = customer and a.pc_id = pc and a.person_id is null
      and a.started_at > lower(hours) - interval '1 hour' and a.started_at < upper(hours)
  ),
  mine as materialized (select * from app.minutes_of(customer, person, pc, hours) m where m.state = 'active'),
  verdicts as materialized (
    select d.app_name, d.site_host, app.verdict_of(customer, person, d.app_name, d.site_host) as verdict
    from (select distinct p.app_name, p.site_host from pieces p) d
  )
  select m.minute_at, p.app_name, p.site_host, p.detail,
    extract(epoch from least(p.ended_at, m.minute_at + interval '1 minute') - greatest(p.started_at, m.minute_at)),
    v.verdict
  from pieces p
  join verdicts v on v.app_name = p.app_name and v.site_host is not distinct from p.site_host
  cross join lateral generate_series(date_trunc('minute', p.started_at), p.ended_at, interval '1 minute') g (at)
  join mine m on m.minute_at = g.at and m.pc_id = p.pc_id
  where p.ended_at > g.at;
$$;

-- Works out one day again from its minutes. The result replaces what was there, so doing it twice changes nothing.
create function app.sum_day(customer uuid, person uuid, pc uuid, day date) returns void
language plpgsql set search_path = '' as $$
declare
  hours constant tstzrange := app.hours_of(person, pc, day);
  day_state text := case when now() < upper(hours) then 'partial' else 'complete' end;
  s record;
begin
  with mine as materialized (select * from app.minutes_of(customer, person, pc, hours)),
  judged as (
    select distinct on (t.minute_at) t.minute_at, t.verdict from (
      select a.minute_at, a.verdict, sum(a.seconds) as seconds
      from app.apps_of(customer, person, pc, hours) a group by a.minute_at, a.verdict) t
    order by t.minute_at, t.seconds desc, array_position(array['productive', 'neutral', 'unproductive'], t.verdict)
  )
  select count(*) as minutes,
    min(m.minute_at) filter (where m.state = 'active') as first_at,
    max(m.minute_at) filter (where m.state = 'active') + interval '1 minute' as last_at,
    count(*) filter (where m.state = 'active') as worked,
    count(*) filter (where m.state = 'idle') as idle,
    count(*) filter (where m.state = 'private') as private,
    count(*) filter (where m.state = 'active' and j.verdict = 'productive') as productive,
    count(*) filter (where m.state = 'active' and j.verdict = 'unproductive') as unproductive,
    coalesce(sum(m.keys), 0) as keys,
    coalesce(sum(m.keys) filter (where m.keys >= 10), 0) as typing_keys,
    count(*) filter (where m.keys >= 10) as typing,
    coalesce(sum(m.clicks), 0) as clicks,
    count(*) filter (where m.mouse_active) as mouse,
    (array_agg(m.area_id order by m.minute_at desc))[1] as area_id
  into s from mine m left join judged j on j.minute_at = m.minute_at;

  if s.minutes = 0 then
    -- Not zero: nobody knows. A PC that was in contact after the day had simply nothing to tell.
    if day_state = 'partial' or not exists (
        select from public.pc_assignments a join public.pcs p on p.id = a.pc_id
        where a.entity_id = customer and a.starts_at < upper(hours) and coalesce(a.ends_at > lower(hours), true)
          and case when person is not null then a.person_id = person else a.pc_id = pc end)
      or exists (
        select from public.pc_assignments a join public.pcs p on p.id = a.pc_id
        where a.entity_id = customer and a.starts_at < upper(hours) and coalesce(a.ends_at > lower(hours), true)
          and case when person is not null then a.person_id = person else a.pc_id = pc end
          and p.last_seen_at >= upper(hours))
    then
      delete from public.daily_summaries d where d.entity_id = customer and d.day = sum_day.day
        and d.person_id is not distinct from person and d.pc_id is not distinct from pc;
      return;
    end if;
    day_state := 'no_data';
  end if;

  delete from public.daily_summaries d where d.entity_id = customer and d.day = sum_day.day
    and d.person_id is not distinct from person and d.pc_id is not distinct from pc;
  insert into public.daily_summaries (entity_id, day, person_id, pc_id, area_id, state, first_at, last_at, worked_min, idle_min,
      private_min, productive_min, neutral_min, unproductive_min, keys, typing_keys, typing_min, clicks, mouse_min)
    values (customer, sum_day.day, person, pc,
      case when pc is not null then coalesce(s.area_id, (select p.area_id from public.pcs p where p.id = pc)) end, day_state, s.first_at, s.last_at, s.worked, s.idle, s.private,
      s.productive, s.worked - s.productive - s.unproductive, s.unproductive, s.keys, s.typing_keys, s.typing, s.clicks,
      s.mouse);
end $$;

---------------------------------------------------------------------------------------------------------- read rules

alter table public.activity_minutes enable row level security;
alter table public.app_usage enable row level security;
alter table public.productivity_groups enable row level security;
alter table public.productivity_items enable row level security;
alter table public.daily_summaries enable row level security;

-- What belongs to nobody is seen by those who see the Area where it happened, whatever became of the PC since.
create policy activity_minutes_read on public.activity_minutes for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('monitoring.view'))
    and case when person_id is null then area_id = any ((select app.my_scope_area_ids())::uuid[])
      else person_id = any ((select app.my_person_ids())::uuid[]) end);
create policy app_usage_read on public.app_usage for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('monitoring.view'))
    and case when person_id is null then area_id = any ((select app.my_scope_area_ids())::uuid[])
      else person_id = any ((select app.my_person_ids())::uuid[]) end);
create policy daily_summaries_read on public.daily_summaries for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('monitoring.view'))
    and case when person_id is null then area_id = any ((select app.my_scope_area_ids())::uuid[])
      else person_id = any ((select app.my_person_ids())::uuid[]) end);
create policy productivity_groups_read on public.productivity_groups for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('profiles.view')));
create policy productivity_items_read on public.productivity_items for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('profiles.view')));

grant select on public.activity_minutes, public.app_usage, public.productivity_groups, public.productivity_items,
  public.daily_summaries to authenticated;

------------------------------------------------------------------------------------------------ what a PC sends

create function app.short_text(value jsonb, name text) returns text
language sql immutable set search_path = '' as $$
  select nullif(left(trim(value ->> name), 120), '');
$$;
create function app.whole_number(value jsonb, name text) returns int
language sql immutable set search_path = '' as $$
  select case when pg_input_is_valid(value ->> name, 'int') and (value ->> name)::int > 0 then (value ->> name)::int end;
$$;

create function app.moment(value jsonb, name text) returns timestamptz
language sql stable set search_path = '' as $$
  select case when pg_input_is_valid(value ->> name, 'timestamptz') then (value ->> name)::timestamptz end;
$$;

-- Who gets the credit for what happened in a Windows account at a moment, or no row when it must not be kept: the PC
-- wasn't set up then, the account is private on an employee's own PC, or its person isn't monitored.
create function app.credit(pc uuid, print text, at timestamptz)
returns table (person_id uuid, location_id uuid, area_id uuid)
language sql stable set search_path = '' as $$
  select who.person_id, w.location_id, w.area_id
  from public.pc_assignments w
  left join public.pc_accounts a on a.pc_id = pc and a.fingerprint = print
  left join public.pc_assignments m on m.pc_id = pc and m.account_id = a.id and w.pc_use = 'multi_user'
    and m.starts_at <= at and coalesce(m.ends_at > at, true)
  cross join lateral (select coalesce(w.person_id, m.person_id) as person_id) who
  left join public.users u on u.id = who.person_id
  where w.pc_id = pc and w.account_id is null and w.starts_at <= at and coalesce(w.ends_at > at, true)
    and (w.ownership = 'company'
      or (coalesce(a.is_work_account, false) and (w.pc_use <> 'multi_user' or m.person_id is not null)))
    and coalesce(u.is_monitored, true);
$$;

create function app.note_days(pc public.pcs, person uuid, first_at timestamptz, last_at timestamptz) returns void
language sql set search_path = '' as $$
  insert into app.days_to_sum (entity_id, person_id, pc_id, day)
    select pc.entity_id, person, case when person is null then pc.id end, d::date
    from generate_series(app.day_of(person, pc.id, first_at), app.day_of(person, pc.id, last_at), interval '1 day') d;
$$;

-- Saves finished minutes and answers with the ones that can't be kept. A minute sent twice is saved once.
create function app.save_minutes(pc public.pcs, minutes jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  idle_after constant int := (select e.idle_after_minutes from public.entities e where e.id = pc.entity_id);
  refused jsonb;
  spans jsonb;
  span record;
begin
  with sent as materialized (
    select m ->> 'at' as said, m ->> 'state' as state, v.*, m -> 'mouse' = 'true' as mouse, c.*,
      c.location_id is not null and coalesce(m ->> 'state' in ('active', 'private', 'locked'), false) as fits
    from jsonb_array_elements(minutes) m
    cross join lateral (select app.moment(m, 'at') as sent_at) t
    cross join lateral (select date_trunc('minute', t.sent_at) as at,
      least(coalesce(app.whole_number(m, 'keys'), 0), 5000) as keys,
      least(coalesce(app.whole_number(m, 'clicks'), 0), 5000) as clicks) v
    left join lateral app.credit(pc.id, m ->> 'account', v.at) c on v.at <= now() and v.at > now() - interval '10 days'
  ),
  saved as (
    insert into public.activity_minutes
        (entity_id, pc_id, person_id, location_id, area_id, minute_at, state, keys, clicks, mouse_active)
      select pc.entity_id, pc.id, s.person_id, s.location_id, s.area_id, s.at, s.state,
        case when s.state = 'active' then s.keys else 0 end, case when s.state = 'active' then s.clicks else 0 end,
        s.state = 'active' and coalesce(s.mouse, false)
      from sent s where s.fits
      on conflict do nothing returning person_id, minute_at
  )
  select (select jsonb_agg(s.said) from sent s where not s.fits),
    (select jsonb_agg(g) from (select person_id, min(minute_at) as first_at, max(minute_at) as last_at
      from saved group by person_id) g)
    into refused, spans;

  for span in select * from jsonb_to_recordset(spans) as s (person_id uuid, first_at timestamptz, last_at timestamptz) loop
    perform app.mark_idle(pc, span.person_id, span.first_at, span.last_at, idle_after);
    -- The minutes just before and after can have become idle too, and they can belong to another day.
    perform app.note_days(pc, span.person_id, span.first_at - idle_after * interval '1 minute',
      least(now(), span.last_at + idle_after * interval '1 minute'));
  end loop;
  return coalesce(refused, '[]');
end $$;

-- Minutes in a row without any input become idle once there are enough of them, from the first one on. The row can
-- start in an earlier upload, so the minutes around the new ones are looked at too. Idle never turns back into active.
create function app.mark_idle(pc public.pcs, person uuid, first_at timestamptz, last_at timestamptz, idle_after int)
returns void
language sql set search_path = '' as $$
  with near as (
    select m.minute_at, m.keys = 0 and m.clicks = 0 and not m.mouse_active as still
    from public.activity_minutes m
    where m.entity_id = pc.entity_id and m.pc_id = pc.id and m.person_id is not distinct from person
      and m.state in ('active', 'idle')
      and m.minute_at between first_at - idle_after * interval '1 minute' and last_at + idle_after * interval '1 minute'
  ),
  gaps as (
    select min(g.minute_at) as from_at, max(g.minute_at) as to_at
    from (select n.minute_at, n.minute_at - row_number() over (order by n.minute_at) * interval '1 minute' as together
      from near n where n.still) g
    group by g.together having count(*) >= idle_after
  )
  update public.activity_minutes m set state = 'idle' from gaps
  where m.entity_id = pc.entity_id and m.pc_id = pc.id and m.person_id is not distinct from person
    and m.minute_at between gaps.from_at and gaps.to_at and m.state = 'active';
$$;

-- The website in an address, or nothing when it is a file, a browser's own page or half-typed words.
create function app.site_of(address text) returns text
language sql immutable strict set search_path = '' as $$
  select case when host ~ '^[[:alnum:]]([[:alnum:].-]*[[:alnum:]])?$' and host like '%_._%' and length(host) <= 253 then host end
  from (select lower(coalesce(
    substring(address from '^https?://(?:[^/?#@]*@)?([^/:?#]+)'),
    substring(address from '^([^/:?#@\s]+)(?::[0-9]+)?(?:[/?#]|$)'))) as host) h;
$$;

-- Saves which app was in front and when. Answers with the ids of the pieces that can't be kept.
create function app.save_apps(pc public.pcs, apps jsonb) returns uuid[]
language plpgsql set search_path = '' as $$
declare
  -- One change of app every 3 seconds for 8 hours. Without a limit, a copied key could keep the summaries job busy.
  most_a_day constant int := 10000;
  refused uuid[];
  spans jsonb;
  span record;
begin
  with fitting as (
    select (a ->> 'id')::uuid as id, v.*, c.*, coalesce(a -> 'privateWindow' = 'true', false) as private
    from jsonb_array_elements(apps) a
    cross join lateral (select app.moment(a, 'from') as started_at, app.moment(a, 'to') as ended_at,
      app.short_text(a, 'app') as app_name, left(trim(a ->> 'title'), 300) as title,
      trim(a ->> 'address') as address, app.site_of(trim(a ->> 'address')) as site) v
    left join lateral app.credit(pc.id, a ->> 'account', v.started_at) c
      on v.app_name is not null and v.started_at > now() - interval '10 days' and v.ended_at > v.started_at
        and v.ended_at <= v.started_at + interval '1 hour' and v.ended_at <= now()
  ),
  numbered as (
    select f.*, date_trunc('day', f.started_at) as day,
      row_number() over (partition by f.location_id is null, date_trunc('day', f.started_at) order by f.started_at, f.id) as place
    from fitting f
  ),
  before as materialized (
    select d.day, (select count(*) from public.app_usage u where u.entity_id = pc.entity_id and u.pc_id = pc.id
      and u.started_at >= d.day and u.started_at < d.day + interval '1 day') as pieces
    from (select distinct n.day from numbered n where n.location_id is not null) d
  ),
  sent as materialized (
    select n.*, coalesce(n.location_id is not null and n.place + b.pieces <= most_a_day, false) as fits
    from numbered n left join before b on b.day = n.day
  ),
  saved as (
    insert into public.app_usage (entity_id, pc_id, id, person_id, location_id, area_id, started_at, ended_at, app_name,
        window_title, site_host, site_address, is_private_window)
      select pc.entity_id, pc.id, s.id, s.person_id, s.location_id, s.area_id, s.started_at, s.ended_at, s.app_name,
        -- A private window is known by its app, and by its site if Windows tells (01-prd.md C2). Its title stays out.
        case when not s.private then nullif(s.title, '') end, s.site,
        -- A name and password written into an address never stay.
        case when s.site is not null then left(regexp_replace(s.address, '^(https?://)[^/?#]*@', '\1', 'i'), 2000) end,
        s.private
      from sent s where s.fits
      on conflict do nothing returning person_id, started_at, ended_at
  )
  select (select array_agg(s.id) from sent s where not s.fits),
    (select jsonb_agg(g) from (select person_id, min(started_at) as first_at, max(ended_at) as last_at
      from saved group by person_id) g)
    into refused, spans;

  for span in select * from jsonb_to_recordset(spans) as s (person_id uuid, first_at timestamptz, last_at timestamptz) loop
    perform app.note_days(pc, span.person_id, span.first_at, span.last_at);
  end loop;
  return coalesce(refused, '{}');
end $$;

-- Keeps a new row only when something changed. An employee's own PC gives its Windows version and nothing else.
create function app.save_hardware(pc public.pcs, sent jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  newest public.pc_hardware;
  now_is public.pc_hardware;
begin
  if app.short_text(sent, 'windows') is null or pc.seat_state <> 'ok' then
    return;
  end if;
  now_is.windows := app.short_text(sent, 'windows');
  if pc.ownership = 'company' then
    now_is.make := app.short_text(sent, 'make');
    now_is.model := app.short_text(sent, 'model');
    now_is.processor := app.short_text(sent, 'processor');
    now_is.memory_mb := app.whole_number(sent, 'memoryMb');
    now_is.graphics := app.short_text(sent, 'graphics');
    now_is.disks := (select jsonb_agg(jsonb_build_object('gb', app.whole_number(d, 'gb'), 'kind', app.short_text(d, 'kind')))
      from jsonb_path_query(sent, 'lax $.disks[0 to 15]') d where jsonb_typeof(d) = 'object');
    now_is.displays := (select jsonb_agg(jsonb_build_object('inches', app.whole_number(d, 'inches'),
        'width', app.whole_number(d, 'width'), 'height', app.whole_number(d, 'height')))
      from jsonb_path_query(sent, 'lax $.displays[0 to 15]') d where jsonb_typeof(d) = 'object');
  end if;
  select * into newest from public.pc_hardware h where h.entity_id = pc.entity_id and h.pc_id = pc.id
    order by h.seen_from desc, h.id limit 1;
  if (newest.windows, newest.make, newest.model, newest.processor, newest.memory_mb, newest.graphics, newest.disks, newest.displays)
    is distinct from (now_is.windows, now_is.make, now_is.model, now_is.processor, now_is.memory_mb, now_is.graphics, now_is.disks,
      now_is.displays)
    -- A copied key can't fill the table.
    and (select count(*) < 20 from public.pc_hardware h where h.entity_id = pc.entity_id and h.pc_id = pc.id
      and h.created_at > now() - interval '1 day')
  then
    insert into public.pc_hardware (entity_id, pc_id, seen_from, windows, make, model, processor, memory_mb, disks, graphics, displays)
      values (pc.entity_id, pc.id, clock_timestamp(), now_is.windows, now_is.make, now_is.model, now_is.processor,
        now_is.memory_mb, now_is.disks, now_is.graphics, now_is.displays);
  end if;
end $$;

create function app.save_notices(pc public.pcs, notices jsonb) returns uuid[]
language plpgsql set search_path = '' as $$
declare
  refused uuid[];
begin
  with sent as materialized (
    select (n ->> 'id')::uuid as id, app.whole_number(n, 'version') as version, v.at, a.name, c.person_id, c.location_id
    from jsonb_array_elements(notices) n
    -- A notice can't be read in the future.
    cross join lateral (select case when app.moment(n, 'at') > now() then now() else app.moment(n, 'at') end as at) v
    left join public.pc_accounts a on a.pc_id = pc.id and a.fingerprint = n ->> 'account'
    left join lateral app.credit(pc.id, a.fingerprint, v.at) c on true
  ),
  saved as (
    insert into public.notice_confirmations (entity_id, pc_id, id, person_id, account_name, notice_version, confirmed_at)
      select pc.entity_id, pc.id, s.id, s.person_id, s.name, s.version, s.at from sent s
      where s.name is not null and s.version is not null and s.location_id is not null
      on conflict do nothing
  )
  select array_agg(s.id) into refused from sent s
    where s.name is null or s.version is null or s.location_id is null;
  return coalesce(refused, '{}');
end $$;

-- The list is there, isn't too long, and each part has an id where it needs one.
create function app.check_list(list jsonb, most int, needs_id boolean) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(list) is distinct from 'array' or jsonb_array_length(list) > most
    or (needs_id and exists (select from jsonb_array_elements(list) e
      where not coalesce(pg_input_is_valid(e ->> 'id', 'uuid'), false)))
  then
    raise exception 'invalid';
  end if;
end $$;

-- As before, taking the events apart from the rest.
create function app.save_events(pc public.pcs, events jsonb) returns uuid[]
language plpgsql set search_path = '' as $$
declare
  event record;
  is_new boolean;
  refused uuid[] := '{}';
begin
  -- A copied key can't fill the database. A PC keeps its events and tries again later.
  if (select count(*) >= 1000 from public.pc_events e
    where e.entity_id = pc.entity_id and e.pc_id = pc.id and e.created_at > now() - interval '1 hour')
  then
    raise exception 'limit_reached';
  end if;
  for event in
    select (e ->> 'id')::uuid as id, e ->> 'kind' as kind,
      app.moment(e, 'at') as at
    from jsonb_array_elements(events) e order by at
  loop
    if event.kind is distinct from 'tamper' or event.at is null then
      refused := refused || event.id;
      continue;
    end if;
    event.at := least(event.at, now());
    -- A PC doesn't hold a stop for this long, so its clock was wrong. The stop still happened.
    if event.at < now() - interval '30 days' then
      event.at := now();
    end if;
    insert into public.pc_events (entity_id, pc_id, id, kind, happened_at)
      values (pc.entity_id, pc.id, event.id, event.kind, event.at) on conflict do nothing
      returning true into is_new;
    if is_new then
      perform app.raise_alert(pc, 'tamper', event.at);
    end if;
  end loop;
  return refused;
end $$;

-- Saves what can be saved and answers with the rest. docs/device-messages.md explains each part to the program.
drop function public.device_upload_batch(text, uuid, jsonb);
create function public.device_upload_batch(
  device_key text, batch_id uuid, events jsonb, minutes jsonb default '[]', apps jsonb default '[]',
  hardware jsonb default null, notices jsonb default '[]'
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
  -- One batch every 5 minutes is usual. After a week offline about 20 come at once.
  if (app.hit('upload ' || pc.id, 120, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;

  refused := app.save_events(pc, events);
  if jsonb_typeof(hardware) = 'object' then
    perform app.save_hardware(pc, hardware);
  end if;
  if jsonb_array_length(coalesce(notices, '[]')) > 0 then
    refused := refused || app.save_notices(pc, notices);
  end if;
  if jsonb_array_length(coalesce(minutes, '[]')) > 0 then
    refused_minutes := app.save_minutes(pc, minutes);
  end if;
  if jsonb_array_length(coalesce(apps, '[]')) > 0 then
    refused := refused || app.save_apps(pc, apps);
  end if;
  return jsonb_build_object('refused', refused, 'refused_minutes', refused_minutes);
end $$;
grant execute on function public.device_upload_batch(text, uuid, jsonb, jsonb, jsonb, jsonb, jsonb) to anon;

-- A PC that is in contact again after a day that was closed without data. Either its data follows, or there was none.
create function app.pc_returned() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into app.days_to_sum (entity_id, person_id, pc_id, day)
    select d.entity_id, d.person_id, d.pc_id, d.day from public.daily_summaries d
    where d.entity_id = new.entity_id and d.state = 'no_data' and d.day >= (old.last_seen_at - interval '1 day')::date
      and (d.pc_id = new.id or d.person_id in (
        select a.person_id from public.pc_assignments a where a.entity_id = new.entity_id and a.pc_id = new.id));
  return null;
end $$;
create trigger returned after update of last_seen_at on public.pcs for each row
  when (new.last_seen_at > old.last_seen_at + interval '1 hour') execute function app.pc_returned();

--------------------------------------------------------------------------------------------------------- the jobs

create table app.jobs (
  name text primary key,
  last_done_at timestamptz,
  failed_times int not null default 0,
  last_problem text
);
comment on table app.jobs is 'When each background job last finished, and how often it failed since.';
insert into app.jobs (name) values ('summaries'), ('day_close'), ('slices');

-- Each job answers with what went wrong inside it, or with nothing.

-- Works out the days that uploads touched, oldest first. It stops after 4 seconds, because the site may ask for 8 at
-- most, and the next minute goes on with the rest. A day that can't be worked out goes to the back, so the others go on.
create function app.job_summaries() returns text
language plpgsql set search_path = '' as $$
declare
  due app.days_to_sum;
  tried int;
  problem text;
begin
  while clock_timestamp() < statement_timestamp() + interval '4 seconds' loop
    select * into due from app.days_to_sum d where d.due_at <= now() order by d.due_at, d.id limit 1;
    exit when due.id is null;
    with done as (
      delete from app.days_to_sum d where d.day = due.day
        and ((due.person_id is not null and d.person_id = due.person_id) or (due.pc_id is not null and d.pc_id = due.pc_id))
      returning d.tries)
    select max(done.tries) + 1 into tried from done;
    begin
      perform app.sum_day(due.entity_id, due.person_id, due.pc_id, due.day);
    exception when query_canceled or others then
      insert into app.days_to_sum (entity_id, person_id, pc_id, day, due_at, tries)
        values (due.entity_id, due.person_id, due.pc_id, due.day, now() + interval '10 minutes', tried);
      if tried = 3 then
        problem := sqlstate;
      end if;
      -- The time that the site allows is over.
      exit when sqlstate = '57014';
    end;
  end loop;
  return problem;
end $$;

create function app.at_midnight(day date, location uuid) returns timestamptz
language sql stable set search_path = '' as $$
  select day::timestamp at time zone l.time_zone from public.locations l where l.id = location;
$$;

-- At 02:00 in each location, yesterday is worked out for everyone, also for those who sent nothing. When the scheduler
-- itself was down, the days it missed are closed too, 10 at most.
create function app.job_day_close() returns text
language plpgsql set search_path = '' as $$
declare
  place record;
begin
  for place in
    select l.entity_id, l.id, due.yesterday, d::date as day
    from public.locations l join public.entities e on e.id = l.entity_id and e.status <> 'cancelled'
    left join app.closed_days c on c.location_id = l.id
    cross join lateral (select ((now() at time zone l.time_zone) - interval '2 hours')::date - 1 as yesterday) due
    cross join generate_series(greatest(coalesce(c.day + 1, due.yesterday), due.yesterday - 9), due.yesterday, interval '1 day') d
    where l.is_active
  loop
    insert into app.days_to_sum (entity_id, person_id, pc_id, day)
      select distinct place.entity_id, u.id, case when u.id is null then a.pc_id end, place.day
      from public.pc_assignments a
      left join public.users u on u.id = a.person_id
      where a.entity_id = place.entity_id
        and a.starts_at < app.at_midnight(place.day + 1, place.id) and coalesce(a.ends_at > app.at_midnight(place.day, place.id), true)
        and case when a.person_id is null then a.pc_use = 'shared' and a.location_id = place.id
          else u.home_location_id = place.id and u.is_monitored end;
    insert into app.closed_days (location_id, day) values (place.id, place.yesterday)
      on conflict (location_id) do update set day = excluded.day;
  end loop;
  return null;
end $$;

create function app.job_slices() returns text
language sql set search_path = '' as $$
  select app.make_slices(current_date, (current_date + interval '2 months')::date);
  select null::text;
$$;

-- The scheduler calls this each minute. It runs what is due, and a job that fails doesn't stop the others. The answer
-- names the jobs that failed 3 times in a row, so that the server can report them.
create function public.jobs_run() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  job record;
  problem text;
  failing jsonb := '[]';
begin
  if not pg_try_advisory_xact_lock(hashtextextended('jobs_run', 0)) then
    return failing;
  end if;
  for job in
    select j.name, j.failed_times from app.jobs j
    where j.last_done_at is null or j.failed_times > 0 or j.last_done_at <= now() - case j.name
      when 'slices' then interval '1 day' when 'day_close' then interval '5 minutes' else interval '0' end
    order by j.name
  loop
    begin
      execute format('select app.%I()', 'job_' || job.name) into problem;
      if problem is not null then
        failing := failing || jsonb_build_object('job', job.name, 'problem', problem);
      end if;
      update app.jobs j set last_done_at = now(), failed_times = 0, last_problem = null where j.name = job.name;
    exception when query_canceled or others then
      update app.jobs j set failed_times = j.failed_times + 1, last_problem = sqlstate || ' ' || left(sqlerrm, 200)
        where j.name = job.name;
      if job.failed_times = 2 then
        failing := failing || jsonb_build_object('job', job.name, 'problem', sqlstate);
      end if;
      exit when sqlstate = '57014';
    end;
  end loop;
  return failing;
end $$;
grant execute on function public.jobs_run() to service_role;
