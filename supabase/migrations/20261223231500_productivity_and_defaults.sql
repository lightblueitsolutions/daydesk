-- M10: productivity lists that people can change, and the company's choices about time (screens S59 and S63).

------------------------------------------------------------------------------------------------ which list decides

alter table public.productivity_groups add column updated_by uuid,
  add foreign key (entity_id, updated_by) references public.users (entity_id, id);
comment on column public.productivity_groups.updated_by is 'Who changed this list last. All three groups of a list say the same.';
create index productivity_groups_updated_by on public.productivity_groups (entity_id, updated_by);

-- A team's list is for those who see the team.
drop policy productivity_groups_read on public.productivity_groups;
create policy productivity_groups_read on public.productivity_groups for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('profiles.view'))
    and (team_id is null or team_id = any ((select app.my_team_ids())::uuid[])));
drop policy productivity_items_read on public.productivity_items;
create policy productivity_items_read on public.productivity_items for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('profiles.view'))
    and group_id in (select g.id from public.productivity_groups g));

create index productivity_items_name on public.productivity_items (entity_id, kind, lower(name));

create function app.without_www(site_host text) returns text
language sql immutable strict set search_path = '' as $$
  select regexp_replace(site_host, '^www\.(?=.*\.)', '');
$$;

-- What the company's list and the lists of these teams say about each name. A name is an app, or a website, which also
-- stands under the addresses above it: "a.b.example" under "b.example". The closest one counts. What a team's list says
-- beats the company's; if two teams disagree, the more allowing one wins; on no list means neutral.
create function app.judge_names(customer uuid, teams uuid[], kinds text[], names text[])
returns table (kind text, name text, verdict text)
language sql stable set search_path = '' as $$
  with asked as materialized (select distinct a.kind, a.name from unnest(kinds, names) a (kind, name)),
  above as (
    select a.kind, a.name, lower(a.name) as listed from asked a where a.kind = 'app'
    union all
    select a.kind, a.name, array_to_string(a.parts[n:], '.') from (
      select k.*, string_to_array(lower(k.name), '.') as parts from asked k where k.kind = 'site') a
    cross join lateral generate_series(1, cardinality(a.parts)) n
  ),
  said as (
    select distinct on (a.kind, a.name, g.team_id) a.kind, a.name, g.team_id, g.verdict
    from above a
    join public.productivity_items i on i.entity_id = customer and i.kind = a.kind and lower(i.name) = a.listed
    join public.productivity_groups g on g.entity_id = customer and g.id = i.group_id
      and (g.team_id is null or g.team_id = any (teams))
    order by a.kind, a.name, g.team_id, length(a.listed) desc,
      array_position(array['productive', 'neutral', 'unproductive'], g.verdict)
  ),
  best as (
    select distinct on (s.kind, s.name) s.kind, s.name, s.verdict from said s
    order by s.kind, s.name, s.team_id is null, array_position(array['productive', 'neutral', 'unproductive'], s.verdict)
  )
  select a.kind, a.name, coalesce(b.verdict, 'neutral') from asked a left join best b on b.kind = a.kind and b.name = a.name;
$$;

create function app.teams_of(customer uuid, person uuid) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select m.team_id from public.team_members m where m.entity_id = customer and m.user_id = person order by m.team_id);
$$;

create or replace function app.verdict_of(customer uuid, person uuid, app_name text, site_host text) returns text
language sql stable set search_path = '' as $$
  select j.verdict from app.judge_names(customer, app.teams_of(customer, person),
    array[case when site_host is null then 'app' else 'site' end], array[coalesce(site_host, app_name)]) j;
$$;

-- What was in front in each active minute, for how many seconds. As before, but the lists are asked later, once for all
-- names together, and a website goes without its "www.".
-- The pieces are cut into minutes first and then matched by hash. The planner can't know how many there are, and left to
-- itself it pairs every piece with every minute, which takes a minute on a day with 10,000 pieces.
drop function app.apps_of(uuid, uuid, uuid, tstzrange);
create function app.apps_of(customer uuid, person uuid, pc uuid, hours tstzrange)
returns table (minute_at timestamptz, kind text, name text, detail text, seconds numeric)
language sql stable set search_path = '' set enable_nestloop = off as $$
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
  cut as materialized (
    select p.*, g.at from pieces p
    cross join lateral generate_series(date_trunc('minute', p.started_at), p.ended_at, interval '1 minute') g (at)
    where p.ended_at > g.at
  ),
  mine as materialized (select * from app.minutes_of(customer, person, pc, hours) m where m.state = 'active')
  select m.minute_at, case when p.site_host is null then 'app' else 'site' end, coalesce(app.without_www(p.site_host), p.app_name),
    p.detail, extract(epoch from least(p.ended_at, m.minute_at + interval '1 minute') - greatest(p.started_at, m.minute_at))
  from cut p join mine m on m.minute_at = p.at and m.pc_id = p.pc_id;
$$;

--------------------------------------------------------------------------------------- the company's choices about time

alter table public.entities add column private_limit_minutes int not null default 60
  check (private_limit_minutes between 10 and 240);
comment on column public.entities.private_limit_minutes is 'Private time a day. More than this tells the manager, and never ends it.';

-- A choice holds for each day that wasn't over when it was made, and never for a day before. So each one is kept.
create table public.time_rules (
  id bigint generated always as identity primary key,
  entity_id uuid not null references public.entities (id),
  set_at timestamptz not null default clock_timestamp(),
  discard_idle boolean not null,
  rounding_minutes int not null check (rounding_minutes in (0, 5, 10, 15)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index time_rules_newest on public.time_rules (entity_id, set_at desc, id desc);
create trigger touch before update on public.time_rules for each row execute function app.touch();
alter table public.time_rules enable row level security;
create policy time_rules_read on public.time_rules for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('company.view')));
grant select on public.time_rules to authenticated;

create function app.time_rule(customer uuid, hours tstzrange) returns table (discard_idle boolean, rounding_minutes int)
language sql stable set search_path = '' as $$
  select coalesce(r.discard_idle, false), coalesce(r.rounding_minutes, 0)
  from (values (1)) one left join lateral (
    select * from public.time_rules t where t.entity_id = customer and t.set_at < upper(hours)
    order by t.set_at desc, t.id desc limit 1) r on true;
$$;

-- To the nearest step on the clock of that place. A time that would still be ahead stays as it is.
create function app.rounded(at timestamptz, step int, zone text) returns timestamptz
language sql stable set search_path = '' as $$
  select case when step = 0 or r.at > now() then rounded.at else r.at end
  from (select date_bin(greatest(step, 1) * interval '1 minute', (rounded.at at time zone zone) + step * interval '30 seconds',
    timestamp '2000-01-01 00:00') at time zone zone as at) r;
$$;

alter table public.daily_summaries add column idle_discarded boolean not null default false;
comment on column public.daily_summaries.idle_discarded is 'The company discards idle time on this day. It isn''t shown, but breaks are still found in it.';

create or replace function app.day_figures(d public.daily_summaries) returns jsonb
language sql immutable set search_path = '' as $$
  select case when d.id is not null then jsonb_build_object('state', d.state, 'first_at', d.first_at, 'last_at', d.last_at,
    'worked', d.worked_min, 'idle', case when not d.idle_discarded then d.idle_min end,
    'idle_discarded', d.idle_discarded, 'break', d.break_min, 'private', d.private_min,
    'productive', d.productive_min, 'unproductive', d.unproductive_min, 'keys', d.keys, 'typing_keys', d.typing_keys,
    'typing', d.typing_min, 'clicks', d.clicks, 'mouse', d.mouse_min) end;
$$;

------------------------------------------------------------------------------------------------ what a day was made of

-- What the PCs of a customer have used and what stands on its lists, without who, when or how long.
create table app.apps_seen (
  id int generated always as identity primary key,
  entity_id uuid not null references public.entities (id) on delete cascade,
  kind text not null check (kind in ('app', 'site')),
  name text not null,
  is_used boolean not null
);
comment on column app.apps_seen.is_used is 'A PC has used it. The others were only typed into a list.';
create unique index apps_seen_once on app.apps_seen (entity_id, kind, lower(name));

-- Each worked minute belongs to the app or website that was in front longest. With that kept for the day, a changed list
-- is a matter of adding up, without going back to the minutes.
alter table public.daily_summaries
  add column time_zone text,
  add column day_from timestamptz,
  add column day_to timestamptz,
  add column team_ids uuid[] not null default '{}',
  add column apps int[] not null default '{}',
  add column app_min int[] not null default '{}',
  add check (cardinality(apps) = cardinality(app_min));
comment on column public.daily_summaries.day_from is 'When this day began for this person, and day_to when it ended, by the clock of time_zone. A later move changes none of them.';
comment on column public.daily_summaries.team_ids is 'The person''s teams on that day, whose lists judge it.';
comment on column public.daily_summaries.apps is 'What was in front longest in some minute, as numbers of app.apps_seen, and in app_min for how many minutes.';

-- The verdict on names by their numbers.
create function app.judge_ids(customer uuid, teams uuid[], ids int[]) returns table (id int, verdict text)
language sql stable set search_path = '' as $$
  with known as materialized (select s.id, s.kind, s.name from app.apps_seen s where s.id = any (ids) and s.entity_id = customer)
  select k.id, j.verdict from known k
  join app.judge_names(customer, teams, (select array_agg(n.kind order by n.id) from known n),
    (select array_agg(n.name order by n.id) from known n)) j on j.kind = k.kind and j.name = k.name;
$$;

-- Writes names down that aren't yet. A copied key could send any number of made-up ones, so there is a limit for those that
-- PCs send. Past it a name counts as neutral.
create function app.note_names(customer uuid, kinds text[], names text[], used boolean) returns void
language plpgsql set search_path = '' as $$
declare
  most constant int := 20000;
begin
  if used then
    update app.apps_seen s set is_used = true from unnest(kinds, names) n (kind, name)
      where s.entity_id = customer and s.kind = n.kind and lower(s.name) = lower(n.name) and not s.is_used;
  end if;
  if exists (select from unnest(kinds, names) n (kind, name) where not exists (
      select from app.apps_seen s where s.entity_id = customer and s.kind = n.kind and lower(s.name) = lower(n.name)))
    and not (used and (select count(*) >= most from app.apps_seen s where s.entity_id = customer and s.is_used))
  then
    insert into app.apps_seen (entity_id, kind, name, is_used)
      select distinct on (n.kind, lower(n.name)) customer, n.kind, n.name, used from unnest(kinds, names) n (kind, name)
      order by n.kind, lower(n.name), n.name
      on conflict do nothing;
  end if;
end $$;

-- Whose clock and which teams' lists a day goes by: those it had when it ended, or today's while it goes on.
create function app.frame_of(customer uuid, person uuid, pc uuid, day date, out hours tstzrange, out zone text, out teams uuid[])
language plpgsql stable set search_path = '' as $$
begin
  select tstzrange(d.day_from, d.day_to), d.time_zone, d.team_ids into hours, zone, teams from public.daily_summaries d
    where d.entity_id = customer and d.day = frame_of.day and d.day_to <= now()
      and d.person_id is not distinct from person and d.pc_id is not distinct from pc;
  if zone is null then
    hours := app.hours_of(person, pc, day);
    zone := coalesce(app.zone_of(person, pc), 'Asia/Kolkata');
    teams := app.teams_of(customer, person);
  end if;
end $$;

-- As before, with the company's choices about time, and with what the day was made of.
create or replace function app.sum_day(customer uuid, person uuid, pc uuid, day date) returns void
language plpgsql set search_path = '' as $$
declare
  frame constant record := app.frame_of(customer, person, pc, day);
  hours constant tstzrange := frame.hours;
  teams constant uuid[] := frame.teams;
  zone constant text := frame.zone;
  day_state text := case when now() < upper(hours) then 'partial' else 'complete' end;
  rule record;
  s record;
  used record;
  split record;
begin
  select * into rule from app.time_rule(customer, hours);
  select count(*) as minutes,
    min(m.minute_at) filter (where m.state = 'active') as first_at,
    max(m.minute_at) filter (where m.state = 'active') + interval '1 minute' as last_at,
    count(*) filter (where m.state = 'active') as worked,
    count(*) filter (where m.state = 'idle') as idle,
    count(*) filter (where m.state = 'private') as private,
    coalesce(sum(m.keys), 0) as keys,
    coalesce(sum(m.keys) filter (where m.keys >= 10), 0) as typing_keys,
    count(*) filter (where m.keys >= 10) as typing,
    coalesce(sum(m.clicks), 0) as clicks,
    count(*) filter (where m.mouse_active) as mouse,
    (array_agg(m.area_id order by m.minute_at desc))[1] as area_id
  into s from app.minutes_of(customer, person, pc, hours) m;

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

  with front as (
    select distinct on (t.minute_at) t.kind, t.name from (
      select a.minute_at, a.kind, lower(a.name) as same, min(a.name) as name, sum(a.seconds) as seconds
      from app.apps_of(customer, person, pc, hours) a group by a.minute_at, a.kind, lower(a.name)) t
    order by t.minute_at, t.seconds desc, t.same
  ),
  minutes as (select f.kind, min(f.name) as name, count(*)::int as minutes from front f group by f.kind, lower(f.name))
  select coalesce(array_agg(m.kind order by m.kind, m.name), '{}') as kinds, coalesce(array_agg(m.name order by m.kind, m.name), '{}') as names,
      coalesce(array_agg(m.minutes order by m.kind, m.name), '{}') as minutes
    into used from minutes m;
  perform app.note_names(customer, used.kinds, used.names, true);
  with mine as (
    select a.id, u.minutes from unnest(used.kinds, used.names, used.minutes) u (kind, name, minutes)
    join app.apps_seen a on a.entity_id = customer and a.kind = u.kind and lower(a.name) = lower(u.name)
  )
  select coalesce(array_agg(m.id order by m.id), '{}') as apps, coalesce(array_agg(m.minutes order by m.id), '{}') as minutes,
      coalesce(sum(m.minutes) filter (where j.verdict = 'productive'), 0) as productive,
      coalesce(sum(m.minutes) filter (where j.verdict = 'unproductive'), 0) as unproductive
    into split from mine m
    join app.judge_ids(customer, teams, (select array_agg(n.id) from mine n)) j on j.id = m.id;

  delete from public.daily_summaries d where d.entity_id = customer and d.day = sum_day.day
    and d.person_id is not distinct from person and d.pc_id is not distinct from pc;
  insert into public.daily_summaries (entity_id, day, person_id, pc_id, area_id, state, first_at, last_at, worked_min, idle_min,
      private_min, productive_min, neutral_min, unproductive_min, keys, typing_keys, typing_min, clicks, mouse_min, idle_discarded,
      time_zone, day_from, day_to, team_ids, apps, app_min)
    values (customer, sum_day.day, person, pc,
      case when pc is not null then coalesce(s.area_id, (select p.area_id from public.pcs p where p.id = pc)) end, day_state,
      app.rounded(s.first_at, rule.rounding_minutes, zone), app.rounded(s.last_at, rule.rounding_minutes, zone), s.worked, s.idle, s.private,
      split.productive, s.worked - split.productive - split.unproductive, split.unproductive, s.keys, s.typing_keys, s.typing, s.clicks,
      s.mouse, rule.discard_idle, zone, lower(hours), upper(hours), teams, split.apps, split.minutes);
end $$;

-- One person's day: its figures, its timeline in pieces of 10 minutes, its apps and websites, and the 7 days before
-- today. Nothing when the person asking may not see them. Its PCs are empty for a
-- role that doesn't open PCs, and a PC that they may not see has no number. As before, but it goes by the clock and the
-- lists that count for that day.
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
    -- What was in front longest in each minute, as in app.sum_day.
    front as (
      select distinct on (t.minute_at) t.minute_at, t.kind, t.name from (
        select p.minute_at, p.kind, lower(p.name) as same, min(p.name) as name, sum(p.seconds) as seconds
        from pieces p group by p.minute_at, p.kind, lower(p.name)) t
      order by t.minute_at, t.seconds desc, t.same
    ),
    judged as (select f.minute_at, v.verdict from front f join verdicts v on v.kind = f.kind and v.name = f.name),
    timed as materialized (
      select m.*, extract(hour from m.minute_at at time zone zone)::int as hour,
        extract(hour from m.minute_at at time zone zone)::int * 60
          + extract(minute from m.minute_at at time zone zone)::int / 10 * 10 as slot,
        case when m.state = 'active' then coalesce(j.verdict, 'neutral') else m.state end as kind
      from app.minutes_of(customer, person.id, null, hours) m left join judged j on j.minute_at = m.minute_at
    ),
    slots as (
      select distinct on (k.slot) k.slot, k.kind from (
        select t.slot, t.kind, count(*) as minutes from timed t group by t.slot, t.kind) k
      order by k.slot, k.minutes desc,
        array_position(array['productive', 'neutral', 'unproductive', 'private', 'idle', 'locked'], k.kind)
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
      'day', (select app.day_figures(d) from public.daily_summaries d
        where d.entity_id = customer and d.person_id = person.id and d.day = on_day),
      'slots', (select coalesce(jsonb_agg(jsonb_build_object('minute', s.slot, 'kind', s.kind, 'pc', p.number)
        order by s.slot), '[]') from slots s join slot_pcs p on p.slot = s.slot),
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

------------------------------------------------------------------------------------------- when a list has changed

-- Every day that a list touches is judged again, the newest first. A row stays until all of it is done.
create table app.recounts (
  id bigint generated always as identity primary key,
  entity_id uuid not null references public.entities (id) on delete cascade,
  team_id uuid references public.teams (id) on delete cascade,
  day date,
  after_id uuid,
  turn_at timestamptz not null default clock_timestamp()
);
comment on table app.recounts is 'Changed lists whose days are being judged again. day and after_id say how far it is.';
comment on column app.recounts.team_id is 'Empty when the company''s own list changed, which touches everyone.';
create index recounts_turn on app.recounts (turn_at, id);

create type app.recount_step as (done int, day date, after_id uuid);

-- Judges some days of a customer again, from the newest on or from where the last step stopped. Only the split of the
-- worked time changes. A day that is being worked out at this moment is left to whoever holds it.
create function app.judge_days(customer uuid, team uuid, from_day date, from_id uuid, most int) returns app.recount_step
language plpgsql set search_path = '' as $$
declare
  step app.recount_step;
begin
  with batch as materialized (
    select d.id, d.day, d.team_ids, d.apps, d.app_min from public.daily_summaries d
    where d.entity_id = customer and (team is null or team = any (d.team_ids))
      and (from_day is null or d.day < from_day or (d.day = from_day and d.id > from_id))
    order by d.day desc, d.id limit most for no key update skip locked
  ),
  used as (select b.team_ids, array_agg(distinct a) as ids from batch b cross join unnest(b.apps) a group by b.team_ids),
  verdicts as materialized (
    select u.team_ids, j.id, j.verdict from used u cross join lateral app.judge_ids(customer, u.team_ids, u.ids) j
  ),
  split as (
    select b.id, coalesce(sum(a.minutes) filter (where v.verdict = 'productive'), 0) as productive,
      coalesce(sum(a.minutes) filter (where v.verdict = 'unproductive'), 0) as unproductive
    from batch b cross join lateral unnest(b.apps, b.app_min) a (app, minutes)
    join verdicts v on v.team_ids = b.team_ids and v.id = a.app
    group by b.id
  ),
  judged as (
    update public.daily_summaries d set productive_min = s.productive, unproductive_min = s.unproductive,
        neutral_min = d.worked_min - s.productive - s.unproductive
      from split s where d.id = s.id and (d.productive_min, d.unproductive_min) is distinct from (s.productive, s.unproductive)
  )
  select (select count(*) from batch), last.day, last.id into step
    from (values (1)) one left join (select b.day, b.id from batch b order by b.day, b.id desc limit 1) last on true;
  return step;
end $$;

-- Goes on until a moment, with the customers in turns. The scheduler alone runs this.
create function app.recount_days(until timestamptz, batch int default 1000) returns void
language plpgsql set search_path = '' as $$
declare
  todo app.recounts;
  step app.recount_step;
begin
  loop
    select * into todo from app.recounts r order by r.turn_at, r.id limit 1;
    exit when todo.id is null;
    -- A later change starts again from the newest day, so it covers this one.
    if exists (select from app.recounts r where r.entity_id = todo.entity_id and r.id > todo.id
      and (r.team_id is null or r.team_id = todo.team_id))
    then
      delete from app.recounts r where r.id = todo.id;
      continue;
    end if;
    step := app.judge_days(todo.entity_id, todo.team_id, todo.day, todo.after_id, batch);
    if step.done < batch then
      delete from app.recounts r where r.id = todo.id;
    else
      update app.recounts r set day = step.day, after_id = step.after_id, turn_at = clock_timestamp() where r.id = todo.id;
    end if;
    exit when clock_timestamp() >= until;
  end loop;
end $$;

-- After 'summaries' by name, so that fresh data comes first.
create function app.job_verdicts() returns text
language sql set search_path = '' as $$
  select app.recount_days(statement_timestamp() + interval '5 seconds');
  select null::text;
$$;
insert into app.jobs (name) values ('verdicts');

-- A list has changed. What fits into a second is judged again before the answer. The job then goes over all of it once
-- more, because a day can be worked out by the old list at this very moment. Answers whether every day was reached.
create function app.list_changed(customer uuid, team uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  batch constant int := 500;
  until constant timestamptz := clock_timestamp() + interval '1 second';
  step app.recount_step;
begin
  insert into app.recounts (entity_id, team_id) values (customer, team);
  loop
    step := app.judge_days(customer, team, step.day, step.after_id, batch);
    if step.done < batch then
      return true;
    end if;
    exit when clock_timestamp() >= until;
  end loop;
  return false;
end $$;

------------------------------------------------------------------------------------------------ changing a list

-- The person who may change this list, with the company held until the change is made. Only an Admin or a Super Admin can
-- have the right, and they see everyone.
create function app.list_editor(team uuid) returns public.users
language plpgsql set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.manage');
begin
  if not coalesce(team = any (app.my_team_ids()), true) then
    raise exception 'not_found';
  end if;
  if (app.hit('lists ' || me.id, 200, interval '10 minutes', interval '1 minute')).wait_seconds > 0 then
    raise exception 'too_many_tries';
  end if;
  perform from public.entities e where e.id = me.entity_id for no key update;
  return me;
end $$;

create function app.list_name(team uuid) returns text
language sql stable set search_path = '' as $$
  select coalesce((select t.name || ' team list' from public.teams t where t.id = team), 'Company list');
$$;

-- Makes the three groups of a list where they are missing, and writes down who changed the list.
create function app.touch_list(me public.users, team uuid) returns void
language sql set search_path = '' as $$
  insert into public.productivity_groups (entity_id, team_id, verdict, updated_by)
    select me.entity_id, team, v, me.id from unnest(array['productive', 'neutral', 'unproductive']) v
    on conflict (entity_id, team_id, verdict) do update set updated_by = excluded.updated_by;
$$;

-- Typed names as a list keeps them: a site by its address without "www.", an app by the name it is known by. A name that is
-- neither is empty. `kinds` says what each is; where it doesn't, a name with a dot is a site, unless a PC has used an app of
-- that name.
create function app.listed_names(customer uuid, kinds text[], names text[]) returns table (place bigint, kind text, name text)
language sql stable set search_path = '' as $$
  select t.place, sort.kind, case sort.kind when 'site' then t.site
    else case when char_length(t.name) between 1 and 120 then coalesce(known.name, t.name) end end
  from (
    select n.place, n.kind, trim(n.name) as name, app.without_www(app.site_of(trim(n.name))) as site
    from unnest(kinds, names) with ordinality n (kind, name, place)) t
  left join app.apps_seen known on known.entity_id = customer and known.kind = 'app' and lower(known.name) = lower(t.name)
  cross join lateral (select coalesce(t.kind, case when t.site is null or known.is_used then 'app' else 'site' end) as kind) sort;
$$;

-- Puts names into groups of a list that exists. When a name comes twice, the last one counts.
create function app.put_on_list(customer uuid, team uuid, kinds text[], names text[], verdicts text[]) returns void
language plpgsql set search_path = '' as $$
begin
  perform app.note_names(customer, kinds, names, false);
  delete from public.productivity_items i
    using public.productivity_groups g, unnest(kinds, names) n (kind, name)
    where g.entity_id = customer and g.team_id is not distinct from team
      and i.entity_id = customer and i.group_id = g.id and i.kind = n.kind and lower(i.name) = lower(n.name);
  insert into public.productivity_items (entity_id, group_id, kind, name)
    select customer, g.id, n.kind, n.name from (
      select distinct on (u.kind, lower(u.name)) u.* from unnest(kinds, names, verdicts) with ordinality u (kind, name, verdict, place)
      order by u.kind, lower(u.name), u.place desc) n
    join public.productivity_groups g on g.entity_id = customer and g.team_id is not distinct from team and g.verdict = n.verdict;
  if (select count(*) > 10000 from public.productivity_groups g
    join public.productivity_items i on i.entity_id = customer and i.group_id = g.id
    where g.entity_id = customer and g.team_id is not distinct from team)
  then
    raise exception 'limit_reached';
  end if;
end $$;

-- Changes the group of one app or site. Answers whether every day that people see is judged again already.
create function public.profile_save(team uuid, kind text, name text, verdict text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor(team);
  listed text;
  was text;
begin
  if coalesce(kind, '') not in ('app', 'site') then
    raise exception 'invalid: kind';
  end if;
  if coalesce(verdict, '') not in ('productive', 'neutral', 'unproductive') then
    raise exception 'invalid: verdict';
  end if;
  listed := (select l.name from app.listed_names(me.entity_id, array[kind], array[name]) l);
  if listed is null then
    raise exception 'invalid: name';
  end if;
  was := (select j.verdict from app.judge_names(me.entity_id, array_remove(array[team], null), array[kind], array[listed]) j);
  perform app.touch_list(me, team);
  perform app.put_on_list(me.entity_id, team, array[kind], array[listed], array[verdict]);
  if was <> verdict then
    perform app.write_audit(me.entity_id, me.id, 'Productivity list changed', 'productivity_list', team,
      jsonb_build_object(listed, was), jsonb_build_object(listed, verdict), app.list_name(team));
  end if;
  return app.list_changed(me.entity_id, team);
end $$;

-- Gives a team a list of its own. It says the same as the company's until something in it is changed.
create function public.profile_start(team uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor(team);
begin
  if team is null then
    raise exception 'not_found';
  end if;
  if exists (select from public.productivity_groups g where g.entity_id = me.entity_id and g.team_id = team) then
    return;
  end if;
  perform app.touch_list(me, team);
  perform app.write_audit(me.entity_id, me.id, 'Productivity list added', 'productivity_list', team, null, null,
    app.list_name(team));
end $$;

-- Takes in the rows of a spreadsheet, each {row, name, group}. A row that can't be read is named in the answer, and the
-- others are saved.
create function public.profile_import(team uuid, rows jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor(team);
  good record;
begin
  if jsonb_typeof(rows) is distinct from 'array' then
    raise exception 'invalid';
  end if;
  if jsonb_array_length(rows) > 5000 then
    raise exception 'limit_reached';
  end if;
  with sent as materialized (
    select e.place, e.r -> 'row' as row, coalesce(e.r ->> 'name', '') as name, lower(trim(e.r ->> 'group')) as verdict
    from jsonb_array_elements(rows) with ordinality e (r, place)
  ),
  read as materialized (
    select s.place, s.row, s.verdict, l.kind, l.name, case when l.name is null then 'name'
      when s.verdict in ('productive', 'neutral', 'unproductive') then null else 'group' end as why
    from sent s join app.listed_names(me.entity_id, (select array_agg(null::text) from sent),
      (select array_agg(n.name order by n.place) from sent n)) l on l.place = s.place
  )
  select (select coalesce(jsonb_agg(jsonb_build_object('row', r.row, 'why', r.why) order by r.place), '[]') from read r where r.why is not null) as problems,
      count(*)::int as saved, array_agg(r.kind order by r.place) as kinds, array_agg(r.name order by r.place) as names,
      array_agg(r.verdict order by r.place) as verdicts
    into good from read r where r.why is null;
  if good.saved = 0 then
    return jsonb_build_object('saved', 0, 'problems', good.problems, 'recounted', true);
  end if;
  perform app.touch_list(me, team);
  perform app.put_on_list(me.entity_id, team, good.kinds, good.names, good.verdicts);
  perform app.write_audit(me.entity_id, me.id, 'Productivity list imported', 'productivity_list', team, null,
    jsonb_build_object('rows', good.saved), app.list_name(team));
  return jsonb_build_object('saved', good.saved, 'problems', good.problems, 'recounted', app.list_changed(me.entity_id, team));
end $$;

-- One list, 50 names at a time, with the lists that the caller may open. Nothing when the team has no list or isn't the
-- caller's to see. What is in use but in no group is shown to those who may put it into one. They see everyone anyway.
create function public.profile_page(team uuid default null, page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.view');
  mine constant uuid[] := app.my_team_ids();
  may_change constant boolean := app.can('profiles.manage');
begin
  if team is not null and not (team = any (mine) and exists (
    select from public.productivity_groups g where g.entity_id = me.entity_id and g.team_id = team))
  then
    return null;
  end if;
  return (
    with listed as materialized (
      select distinct on (i.kind, lower(i.name)) i.kind, i.name
      from public.productivity_groups g
      join public.productivity_items i on i.entity_id = g.entity_id and i.group_id = g.id
      where g.entity_id = me.entity_id and (g.team_id is null or g.team_id = team)
      order by i.kind, lower(i.name)
    ),
    names as (
      select l.kind, l.name, true as is_listed from listed l
      union all
      -- What a list covers already, also by a website above it, isn't missing.
      select a.kind, a.name, false from app.apps_seen a
      where a.entity_id = me.entity_id and a.is_used and may_change and a.id not in (
        select s.id from app.apps_seen s join listed l on l.kind = 'app' and lower(l.name) = lower(s.name)
          where s.entity_id = me.entity_id and s.kind = 'app'
        union all
        select s.id from app.apps_seen s
          cross join lateral (select string_to_array(lower(s.name), '.') as parts) p
          cross join lateral generate_series(1, cardinality(p.parts)) n
          join listed l on l.kind = 'site' and l.name = array_to_string(p.parts[n:], '.')
          where s.entity_id = me.entity_id and s.kind = 'site')
    ),
    placed as materialized (
      select n.*, row_number() over (order by n.is_listed desc, n.kind, lower(n.name)) as place from names n
    ),
    shown as materialized (
      select * from placed p
      where p.place > (greatest(page, 1)::bigint - 1) * 50 and p.place <= greatest(page, 1)::bigint * 50
    ),
    here as materialized (select j.* from app.judge_names(me.entity_id, array_remove(array[team], null),
      (select array_agg(p.kind order by p.place) from shown p), (select array_agg(p.name order by p.place) from shown p)) j),
    company as materialized (select j.* from app.judge_names(me.entity_id, '{}',
      (select array_agg(p.kind order by p.place) from shown p), (select array_agg(p.name order by p.place) from shown p)) j),
    teams as (
      select t.id, t.name, exists (
        select from public.productivity_groups g where g.entity_id = me.entity_id and g.team_id = t.id) as has_list
      from public.teams t where t.entity_id = me.entity_id and t.id = any (mine)
    ),
    newest as (
      select g.updated_at, g.updated_by from public.productivity_groups g
      where g.entity_id = me.entity_id and g.team_id is not distinct from team and g.updated_by is not null
      order by g.updated_at desc limit 1
    )
    select jsonb_build_object(
      'lists', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name)), '[]')
        from teams t where t.has_list),
      'teams', case when may_change then (
        select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name)), '[]')
        from teams t where not t.has_list) end,
      'may_change', may_change,
      'updated_at', (select n.updated_at from newest n),
      'by', (select trim(u.first_name || ' ' || u.last_name) from newest n join public.users u on u.id = n.updated_by),
      'found', (select count(*) from placed),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('kind', p.kind, 'name', p.name, 'verdict', h.verdict,
          'differs', h.verdict <> c.verdict) order by p.place), '[]')
        from shown p join here h on h.kind = p.kind and h.name = p.name join company c on c.kind = p.kind and c.name = p.name)));
end $$;

create or replace function public.checklist() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
begin
  return (
    select jsonb_object_agg(step, done or step = any (e.checklist_ticked))
    from public.entities e, lateral (values
      ('locations', exists (select from public.locations l where l.entity_id = e.id and l.is_active)),
      ('areas', exists (select from public.locations l where l.entity_id = e.id and l.is_active) and not exists (
        select from public.locations l where l.entity_id = e.id and l.is_active and not exists (
          select from public.areas a where a.location_id = l.id))),
      ('teams', exists (select from public.teams t where t.entity_id = e.id)),
      -- The first person is the Super Admin, who came with the company.
      ('users', (select count(*) > 1 from public.users u where u.entity_id = e.id and u.status <> 'deactivated')),
      ('profile', exists (select from public.productivity_items i where i.entity_id = e.id)),
      ('program', exists (select from public.pcs p where p.entity_id = e.id))) steps (step, done)
    where e.id = me.entity_id);
end $$;

------------------------------------------------------------------------------------------------- Company Defaults

create function public.company_defaults() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('company.view');
begin
  return (
    select jsonb_build_object('idle_after', e.idle_after_minutes, 'discard_idle', r.discard_idle,
      'rounding', r.rounding_minutes, 'reporting_chain', e.reporting_chain, 'private_limit', e.private_limit_minutes)
    from public.entities e, app.time_rule(e.id, tstzrange(null, 'infinity')) r where e.id = me.entity_id);
end $$;

-- A whole number between two others, or a refusal by the name of its box.
create function app.number_between(changes jsonb, box text, least_one int, most int) returns int
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(changes -> box) is distinct from 'number' or not pg_input_is_valid(changes ->> box, 'int') then
    raise exception 'invalid: %', box;
  end if;
  if (changes ->> box)::int not between least_one and most then
    raise exception 'invalid: %', box;
  end if;
  return (changes ->> box)::int;
end $$;

-- Takes only the choices that change. Later milestones add their own here.
create function public.defaults_save(changes jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('company.manage');
  e public.entities;
  rule record;
  box text;
  was jsonb;
  now_is jsonb;
begin
  if jsonb_typeof(changes) is distinct from 'object' then
    raise exception 'invalid';
  end if;
  perform from public.entities c where c.id = me.entity_id for no key update;
  was := public.company_defaults();
  now_is := was || changes;
  for box in select jsonb_object_keys(changes) loop
    if not was ? box then
      raise exception 'invalid: %', box;
    end if;
  end loop;
  perform app.number_between(now_is, 'idle_after', 1, 60);
  perform app.number_between(now_is, 'private_limit', 10, 240);
  if app.number_between(now_is, 'rounding', 0, 15) not in (0, 5, 10, 15) then
    raise exception 'invalid: rounding';
  end if;
  if jsonb_typeof(now_is -> 'discard_idle') <> 'boolean' then
    raise exception 'invalid: discard_idle';
  end if;
  if coalesce(now_is ->> 'reporting_chain', '') not in ('whole', 'direct') then
    raise exception 'invalid: reporting_chain';
  end if;
  if now_is = was then
    return;
  end if;

  update public.entities c set idle_after_minutes = (now_is ->> 'idle_after')::int,
    private_limit_minutes = (now_is ->> 'private_limit')::int, reporting_chain = now_is ->> 'reporting_chain'
    where c.id = me.entity_id;
  if (now_is -> 'discard_idle', now_is -> 'rounding') is distinct from (was -> 'discard_idle', was -> 'rounding') then
    insert into public.time_rules (entity_id, discard_idle, rounding_minutes)
      values (me.entity_id, (now_is ->> 'discard_idle')::boolean, (now_is ->> 'rounding')::int);
    -- Today is worked out again. A day that was over keeps the rule it had, so one too many does no harm.
    insert into app.days_to_sum (entity_id, person_id, pc_id, day)
      select d.entity_id, d.person_id, d.pc_id, d.day from public.daily_summaries d
      where d.entity_id = me.entity_id and d.day >= (now() at time zone 'UTC')::date - 1;
  end if;
  for box in select jsonb_object_keys(changes) loop
    if was -> box <> now_is -> box then
      perform app.write_audit(me.entity_id, me.id, 'Setting changed', 'company', me.entity_id,
        app.default_in_words(box, was ->> box), app.default_in_words(box, now_is ->> box));
    end if;
  end loop;
end $$;

-- A choice as the audit trail says it.
create function app.default_in_words(box text, value text) returns jsonb
language sql immutable set search_path = '' as $$
  select case box
    when 'idle_after' then jsonb_build_object('Idle after', value || ' min')
    when 'discard_idle' then jsonb_build_object('Discard idle time', case value when 'true' then 'On' else 'Off' end)
    when 'rounding' then jsonb_build_object('Time-clock rounding', case value when '0' then 'Off' else value || ' min' end)
    when 'reporting_chain' then jsonb_build_object('Manager sees', case value when 'whole' then 'Whole chain' else 'Direct reportees' end)
    when 'private_limit' then jsonb_build_object('Private time daily limit', value || ' min')
  end;
$$;

grant execute on function public.profile_page(uuid, int), public.profile_save(uuid, text, text, text),
  public.profile_start(uuid), public.profile_import(uuid, jsonb), public.company_defaults(), public.defaults_save(jsonb)
  to authenticated;

---------------------------------------------------------------------------------------------- what is there already

-- Only Demo Exports has days so far. They are worked out again, so that each knows what it was made of.
select app.note_names(i.entity_id, array_agg(i.kind), array_agg(i.name), false) from public.productivity_items i group by i.entity_id;
select app.sum_day(d.entity_id, d.person_id, d.pc_id, d.day) from (
  select * from public.daily_summaries s where s.worked_min > 0 offset 0) d;

-- Demo Exports: who changed its lists, as in the prototype.
alter table public.productivity_groups disable trigger touch;
update public.productivity_groups g set updated_by = u.id, updated_at = d.at
  from (values (null, 'Divya', timestamptz '2026-12-18 12:00+05:30'), ('Creative', 'Divya', '2026-12-18 12:00+05:30'),
      ('Accounts', 'Thomas', '2026-12-19 12:00+05:30')) d (team, who, at)
    join public.entities e on e.org_id = '4820193756'
    join public.users u on u.entity_id = e.id and u.first_name = d.who
    left join public.teams t on t.entity_id = e.id and t.name = d.team
  where g.entity_id = e.id and g.team_id is not distinct from t.id;
alter table public.productivity_groups enable trigger touch;
