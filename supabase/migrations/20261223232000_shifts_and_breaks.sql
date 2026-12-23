-- M11: shifts of teams and the company's break policy (screen S73), and what both do to a person's day.

------------------------------------------------------------------------------------------------------------ the tables

create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  team_id uuid not null,
  name text not null check (name = trim(name) and char_length(name) between 2 and 40),
  starts time not null check (extract(second from starts) = 0),
  ends time not null check (extract(second from ends) = 0),
  grace_minutes int not null default 15 check (grace_minutes between 0 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts <> ends),
  unique (entity_id, id),
  unique (entity_id, team_id, starts),
  foreign key (entity_id, team_id) references public.teams (entity_id, id) on delete cascade
);
comment on column public.shifts.ends is 'Earlier than the start means on the next day.';
create trigger touch before update on public.shifts for each row execute function app.touch();

-- Like the choices about time, a policy holds for each day that wasn't over when it was made. So each one is kept.
create table public.break_policies (
  id bigint generated always as identity primary key,
  entity_id uuid not null references public.entities (id),
  set_at timestamptz not null default clock_timestamp(),
  lunch_minutes int not null default 45 check (lunch_minutes between 15 and 120),
  short_breaks int not null default 3 check (short_breaks between 0 and 10),
  short_break_minutes int not null default 10 check (short_break_minutes between 5 and 19),
  total_minutes int not null default 60 check (total_minutes between 15 and 240),
  grace_minutes int not null default 15 check (grace_minutes between 0 and 60),
  alert_on boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index break_policies_newest on public.break_policies (entity_id, set_at desc, id desc);
create trigger touch before update on public.break_policies for each row execute function app.touch();

create table public.lunch_windows (
  entity_id uuid not null references public.entities (id),
  location_id uuid not null,
  from_minute int not null check (from_minute between 0 and 1439),
  to_minute int not null check (to_minute between 1 and 1440 and to_minute > from_minute),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (entity_id, location_id),
  foreign key (entity_id, location_id) references public.locations (entity_id, id) on delete cascade
);
comment on table public.lunch_windows is 'When people at a location are usually at lunch, by its clock, learned from the last 30 days.';
create trigger touch before update on public.lunch_windows for each row execute function app.touch();

alter table public.shifts enable row level security;
alter table public.break_policies enable row level security;
alter table public.lunch_windows enable row level security;
create policy shifts_read on public.shifts for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('rules.view'))
    and team_id = any ((select app.my_team_ids())::uuid[]));
create policy break_policies_read on public.break_policies for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('rules.view')));
create policy lunch_windows_read on public.lunch_windows for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('rules.view'))
    and location_id = any ((select app.my_location_ids())::uuid[]));
grant select on public.shifts, public.break_policies, public.lunch_windows to authenticated;

alter table public.daily_summaries
  add column shifts jsonb not null default '[]',
  add column shift_from timestamptz,
  add column shift_to timestamptz,
  add column late_after timestamptz,
  add column is_late boolean,
  add column extra_min int not null default 0 check (extra_min between 0 and worked_min),
  add column away tstzmultirange not null default '{}',
  add column breaks tstzmultirange not null default '{}',
  -- A lunch break with the PC locked or off is a break too, and no idle time.
  drop constraint daily_summaries_check3;
comment on column public.daily_summaries.shifts is
  'The shifts that were permitted on that day. Changing or removing one later changes no day that is over.';
comment on column public.daily_summaries.extra_min is 'The part of the worked time that lies outside the shift.';
comment on column public.daily_summaries.away is 'Each time away of 20 to 120 minutes. The usual lunch window is learned from these.';

alter table public.alerts add column day date, add column detail jsonb,
  add column delivery text not null default 'instant' check (delivery in ('instant', 'digest'));
comment on column public.alerts.delivery is 'Whether its email goes at once or with the others of the day.';
alter table public.alerts drop constraint alerts_type_check;
alter table public.alerts add constraint alerts_type_check
  check (type in ('tamper', 'unmatched_account', 'seat_waiting', 'uninstall', 'over_break'));
create unique index alerts_once_a_day on public.alerts (entity_id, person_id, day, type) where day is not null;

------------------------------------------------------------------------------------------------- when a day begins

create function app.minute_of(clock time) returns int
language sql immutable strict set search_path = '' as $$
  select extract(hour from clock)::int * 60 + extract(minute from clock)::int;
$$;

create function app.minutes_in(times tstzmultirange) returns int
language sql stable set search_path = '' as $$
  select coalesce(round(sum(extract(epoch from upper(t) - lower(t))) / 60), 0)::int from unnest(times) t;
$$;

-- How many minutes after midnight a person's day begins; before midnight it is less than 0. Every shift counts on the date
-- it starts, so a day begins in the free time before the earliest start: in the middle between the end of the last shift
-- of the day before and that start, so that work a little before or after a shift stays with it. Where there is no free
-- time, because shifts follow each other around the clock, it begins with the earliest start. Without shifts it is midnight.
create function app.day_starts(customer uuid, teams uuid[]) returns int
language sql stable set search_path = '' as $$
  with mine as (
    select app.minute_of(s.starts) as starts,
      app.minute_of(s.ends) + case when s.ends < s.starts then 0 else -1440 end as ends_before
    from public.shifts s where s.entity_id = customer and s.team_id = any (teams)
  )
  select coalesce(floor((least(max(m.ends_before), min(m.starts)) + min(m.starts)) / 2.0)::int, 0) from mine m;
$$;

-- A day as it was worked out last. Nothing for one that nobody has worked out.
create function app.day_known(customer uuid, person uuid, pc uuid, day date) returns public.daily_summaries
language sql stable set search_path = '' as $$
  select d from public.daily_summaries d
  where person is not null and d.entity_id = customer and d.person_id = person and d.day = day_known.day and d.day_from is not null
  union all
  select d from public.daily_summaries d
  where person is null and d.entity_id = customer and d.pc_id = pc and d.day = day_known.day and d.day_from is not null;
$$;

-- The same for a day that has ended. Nothing for one that goes on.
create function app.day_over(customer uuid, person uuid, pc uuid, day date) returns public.daily_summaries
language sql stable set search_path = '' as $$
  select k from app.day_known(customer, person, pc, day) k where k.day_to <= now();
$$;

-- The hours of a day. One that is over keeps those it had, and the days beside it begin and end there. One that goes on
-- keeps its start and doesn't get a shorter end. So after a move or a change of shifts no minute counts twice or gets lost.
create or replace function app.hours_of(person uuid, pc uuid, day date) returns tstzrange
language plpgsql stable set search_path = '' as $$
declare
  customer constant uuid := coalesce((select u.entity_id from public.users u where u.id = person),
    (select p.entity_id from public.pcs p where p.id = pc));
  zone constant text := coalesce(app.zone_of(person, pc), 'Asia/Kolkata');
  known public.daily_summaries := app.day_known(customer, person, pc, day);
  beside public.daily_summaries;
  starts interval;
  from_at timestamptz;
  to_at timestamptz;
begin
  if known.day_to <= now() then
    return tstzrange(known.day_from, known.day_to);
  end if;
  starts := app.day_starts(customer, app.teams_of(customer, person)) * interval '1 minute';
  from_at := (day + starts) at time zone zone;
  to_at := (day + 1 + starts) at time zone zone;
  if known.day_from is not null then
    from_at := known.day_from;
    to_at := greatest(to_at, known.day_to);
  else
    beside := app.day_known(customer, person, pc, day - 1);
    if beside.day_to > now() then
      beside.day_to := greatest(beside.day_to, from_at);
    end if;
    if beside.day_to < to_at then
      from_at := beside.day_to;
    end if;
  end if;
  beside := app.day_known(customer, person, pc, day + 1);
  if beside.day_from > from_at then
    to_at := beside.day_from;
  end if;
  return tstzrange(from_at, to_at);
end $$;

-- The day a moment counts for. Overnight work counts on the day it started.
create or replace function app.day_of(person uuid, pc uuid, at timestamptz) returns date
language plpgsql stable set search_path = '' as $$
declare
  by_clock constant date := (at at time zone coalesce(app.zone_of(person, pc), 'Asia/Kolkata'))::date;
begin
  if at <@ app.hours_of(person, pc, by_clock) then
    return by_clock;
  elsif at <@ app.hours_of(person, pc, by_clock - 1) then
    return by_clock - 1;
  elsif at <@ app.hours_of(person, pc, by_clock + 1) then
    return by_clock + 1;
  end if;
  return by_clock;
end $$;

-- As before, but the hours come from one place.
create or replace function app.frame_of(customer uuid, person uuid, pc uuid, day date, out hours tstzrange, out zone text, out teams uuid[])
language plpgsql stable set search_path = '' as $$
begin
  select d.time_zone, d.team_ids into zone, teams from app.day_over(customer, person, pc, day) d;
  hours := app.hours_of(person, pc, day);
  if zone is null then
    zone := coalesce(app.zone_of(person, pc), 'Asia/Kolkata');
    teams := app.teams_of(customer, person);
  end if;
end $$;

----------------------------------------------------------------------------------------------- the shift and the breaks

-- The shifts that a person's teams permit, as a day keeps them.
create function app.permitted_shifts(customer uuid, teams uuid[]) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(distinct jsonb_build_object('starts', s.starts, 'ends', s.ends, 'grace', s.grace_minutes)), '[]')
  from public.shifts s where s.entity_id = customer and s.team_id = any (teams);
$$;

-- Of these, the one whose start is nearest to the first activity.
create function app.nearest_shift(shifts jsonb, zone text, hours tstzrange, day date, first_at timestamptz)
returns table (from_at timestamptz, to_at timestamptz, late_after timestamptz)
language sql stable set search_path = '' as $$
  select w.from_at, (o.day + s.starts + case when s.ends > s.starts then s.ends - s.starts
      else s.ends - s.starts + interval '1 day' end) at time zone zone, w.from_at + s.grace * interval '1 minute'
  from jsonb_to_recordset(shifts) s (starts time, ends time, grace int)
  cross join (values (nearest_shift.day - 1), (nearest_shift.day), (nearest_shift.day + 1)) o (day)
  cross join lateral (select (o.day + s.starts) at time zone zone as from_at) w
  where first_at is not null and w.from_at <@ hours
  order by abs(extract(epoch from w.from_at - first_at)), w.from_at, s.ends, s.grace desc limit 1;
$$;

create function app.break_rule(customer uuid, hours tstzrange) returns public.break_policies
language plpgsql stable set search_path = '' as $$
declare
  rule public.break_policies;
begin
  select * into rule from public.break_policies p where p.entity_id = customer and p.set_at < upper(hours)
    order by p.set_at desc, p.id desc limit 1;
  if rule.id is null then
    rule.lunch_minutes := 45;
    rule.short_breaks := 3;
    rule.short_break_minutes := 10;
    rule.total_minutes := 60;
    rule.grace_minutes := 15;
    rule.alert_on := true;
  end if;
  return rule;
end $$;

-- Which times away were breaks. `gone` is everything between the first and the last activity without any, Private time
-- left out. Lunch is a time away of 20 to 120 minutes in the window that is usual at that location, once there is one. A
-- short break is longer than the policy gives each, and under 20 minutes. Any other time away stays idle time only.
create function app.breaks_of(customer uuid, person uuid, pc uuid, zone text, day date, rule public.break_policies,
  gone tstzmultirange, out away tstzmultirange, out breaks tstzmultirange, out lunch tstzrange)
language plpgsql stable set search_path = '' as $$
begin
  select coalesce(range_agg(g) filter (where upper(g) - lower(g) between interval '20 minutes' and interval '2 hours'), '{}'),
      coalesce(range_agg(g) filter (where upper(g) - lower(g) < interval '20 minutes'
        and upper(g) - lower(g) > rule.short_break_minutes * interval '1 minute'), '{}')
    into away, breaks from unnest(gone) g;
  select a into lunch from unnest(away) a
    join public.lunch_windows w on w.entity_id = customer and w.location_id = coalesce(
      (select u.home_location_id from public.users u where u.id = person), (select p.location_id from public.pcs p where p.id = pc))
    cross join (values (breaks_of.day - 1), (breaks_of.day), (breaks_of.day + 1)) o (day)
    cross join lateral (select a * tstzrange((o.day + w.from_minute * interval '1 minute') at time zone zone,
      (o.day + w.to_minute * interval '1 minute') at time zone zone) as shared) s
    where not isempty(s.shared) order by upper(s.shared) - lower(s.shared) desc, lower(a) limit 1;
  if lunch is not null then
    breaks := breaks + tstzmultirange(lunch);
  end if;
end $$;

-- The alert that a person's breaks went over the policy, for the email of that day. It goes when a later upload shows that
-- they didn't. A Shared PC has no breaks of its own.
create function app.note_over_break(customer uuid, person uuid, on_day date, rule public.break_policies, lunch tstzrange,
  breaks tstzmultirange) returns void
language plpgsql set search_path = '' as $$
declare
  lunch_took constant int := coalesce(extract(epoch from upper(lunch) - lower(lunch)) / 60, 0);
  short_ones constant int := (select count(*) from unnest(breaks) b) - (lunch is not null)::int;
  together constant int := app.minutes_in(breaks);
  over jsonb;
begin
  if person is null then
    return;
  end if;
  if rule.alert_on then
    over := case
      when lunch_took > rule.lunch_minutes + rule.grace_minutes
        then jsonb_build_object('over', 'lunch', 'took', lunch_took, 'policy', rule.lunch_minutes)
      when together > rule.total_minutes + rule.grace_minutes
        then jsonb_build_object('over', 'total', 'took', together, 'policy', rule.total_minutes)
      when short_ones > rule.short_breaks
        then jsonb_build_object('over', 'short', 'took', short_ones, 'policy', rule.short_breaks) end;
  end if;
  if over is null then
    delete from public.alerts a where a.entity_id = customer and a.person_id = person and a.day = on_day and a.type = 'over_break';
  else
    insert into public.alerts (entity_id, person_id, type, day, fired_at, detail, delivery)
      values (customer, person, 'over_break', on_day, upper(breaks), over, 'digest')
      on conflict (entity_id, person_id, day, type) where day is not null
      do update set fired_at = excluded.fired_at, detail = excluded.detail
      where (alerts.fired_at, alerts.detail) is distinct from (excluded.fired_at, excluded.detail);
  end if;
end $$;

-- When people at a location are usually at lunch: the minute of the day in which most of them were away for 20 to 120
-- minutes, and from there the usual start and end. It takes 10 different days with such a time away, of the last 30.
-- Until then nothing is known, and what is known stays until there is something newer.
create function app.learn_lunch(location uuid) returns void
language sql set search_path = '' as $$
  with place as (select l.entity_id, l.id, l.time_zone from public.locations l where l.id = location),
  gone as materialized (
    select d.day, app.minute_of((lower(a) at time zone p.time_zone)::time) as starts,
      app.minute_of((lower(a) at time zone p.time_zone)::time) + (extract(epoch from upper(a) - lower(a)) / 60)::int as ends
    from place p
    join public.users u on u.entity_id = p.entity_id and u.home_location_id = p.id
    join public.daily_summaries d on d.entity_id = p.entity_id and d.person_id = u.id and d.day >= current_date - 30
    cross join lateral unnest(d.away) a
  ),
  -- Each time away, cut into the slots of 5 minutes that begin in it.
  slots as (
    select t.minute, g.day, count(*) as people
    from gone g cross join lateral generate_series((g.starts + 4) / 5 * 5, least(g.ends - 1, 1435), 5) t (minute)
    group by t.minute, g.day
  ),
  busiest as (
    select s.minute from slots s group by s.minute having count(*) >= 10 order by sum(s.people) desc, s.minute limit 1
  ),
  usual as (
    select (round(percentile_cont(0.5) within group (order by g.starts) / 5) * 5)::int as starts,
      least(round(percentile_cont(0.5) within group (order by g.ends) / 5) * 5, 1440)::int as ends
    from busiest b join gone g on b.minute >= g.starts and b.minute < g.ends having count(*) > 0
  )
  insert into public.lunch_windows (entity_id, location_id, from_minute, to_minute)
    select p.entity_id, p.id, u.starts, u.ends from place p, usual u
    on conflict (entity_id, location_id) do update set from_minute = excluded.from_minute, to_minute = excluded.to_minute;
$$;

create or replace function app.day_figures(d public.daily_summaries) returns jsonb
language sql immutable set search_path = '' as $$
  select case when d.id is not null then jsonb_build_object('state', d.state, 'first_at', d.first_at, 'last_at', d.last_at,
    'worked', d.worked_min, 'idle', case when not d.idle_discarded then d.idle_min end,
    'idle_discarded', d.idle_discarded, 'break', d.break_min, 'private', d.private_min,
    'productive', d.productive_min, 'unproductive', d.unproductive_min, 'keys', d.keys, 'typing_keys', d.typing_keys,
    'typing', d.typing_min, 'clicks', d.clicks, 'mouse', d.mouse_min, 'extra', d.extra_min, 'late', d.is_late,
    'shift_from', d.shift_from, 'shift_to', d.shift_to) end;
$$;

-- As before, with the shift, the extra time and the breaks.
create or replace function app.sum_day(customer uuid, person uuid, pc uuid, day date) returns void
language plpgsql set search_path = '' as $$
declare
  frame constant record := app.frame_of(customer, person, pc, day);
  hours constant tstzrange := frame.hours;
  teams constant uuid[] := frame.teams;
  zone constant text := frame.zone;
  -- A day that is over keeps the shifts that it had.
  was constant public.daily_summaries := app.day_over(customer, person, pc, day);
  shifts constant jsonb := case when was.id is null then app.permitted_shifts(customer, teams) else was.shifts end;
  breaks_allowed constant public.break_policies := app.break_rule(customer, hours);
  day_state text := case when now() < upper(hours) then 'partial' else 'complete' end;
  rule record;
  s record;
  used record;
  split record;
  shift record;
  rests record;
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
    range_agg(tstzrange(m.minute_at, m.minute_at + interval '1 minute')) filter (where m.state = 'active') as at_work,
    range_agg(tstzrange(m.minute_at, m.minute_at + interval '1 minute')) filter (where m.state = 'private') as private_time,
    (array_agg(m.area_id order by m.minute_at desc))[1] as area_id
  into s from app.minutes_of(customer, person, pc, hours) m;
  -- The day is over by the clock but goes on for this person, who works at night. The job that closes days came too early,
  -- so it is closed 2 hours after it ends.
  if day_state = 'partial' and now() > (day + 1)::timestamp at time zone zone and not exists (
      select from app.days_to_sum w where w.entity_id = customer and w.day = sum_day.day and w.due_at > now()
        and w.person_id is not distinct from person and w.pc_id is not distinct from pc)
  then
    insert into app.days_to_sum (entity_id, person_id, pc_id, day, due_at)
      values (customer, person, pc, day, upper(hours) + interval '2 hours');
  end if;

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
      delete from public.alerts a where a.entity_id = customer and a.person_id = person and a.day = sum_day.day and a.type = 'over_break';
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

  select * into shift from app.nearest_shift(shifts, zone, hours, day, s.first_at);
  select * into rests from app.breaks_of(customer, person, pc, zone, day, breaks_allowed,
    tstzmultirange(tstzrange(s.first_at, s.last_at)) - coalesce(s.at_work, '{}') - coalesce(s.private_time, '{}'));

  delete from public.daily_summaries d where d.entity_id = customer and d.day = sum_day.day
    and d.person_id is not distinct from person and d.pc_id is not distinct from pc;
  insert into public.daily_summaries (entity_id, day, person_id, pc_id, area_id, state, first_at, last_at, worked_min, idle_min,
      private_min, productive_min, neutral_min, unproductive_min, keys, typing_keys, typing_min, clicks, mouse_min, idle_discarded,
      time_zone, day_from, day_to, team_ids, apps, app_min, shifts, shift_from, shift_to, late_after, is_late, extra_min,
      away, breaks, break_min)
    values (customer, sum_day.day, person, pc,
      case when pc is not null then coalesce(s.area_id, (select p.area_id from public.pcs p where p.id = pc)) end, day_state,
      app.rounded(s.first_at, rule.rounding_minutes, zone), app.rounded(s.last_at, rule.rounding_minutes, zone), s.worked, s.idle, s.private,
      split.productive, s.worked - split.productive - split.unproductive, split.unproductive, s.keys, s.typing_keys, s.typing, s.clicks,
      s.mouse, rule.discard_idle, zone, lower(hours), upper(hours), teams, split.apps, split.minutes,
      shifts, shift.from_at, shift.to_at, shift.late_after,
      -- Late by the real time and by the rounded one, so rounding never makes someone late.
      least(s.first_at, app.rounded(s.first_at, rule.rounding_minutes, zone)) > shift.late_after,
      case when shift.from_at is null then 0
        else app.minutes_in(s.at_work - tstzmultirange(tstzrange(shift.from_at, shift.to_at))) end,
      rests.away, rests.breaks, app.minutes_in(rests.breaks));
  perform app.note_over_break(customer, person, day, breaks_allowed, rests.lunch, rests.breaks);
end $$;

-- As before, with breaks on the timeline.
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
    rests as (select d.breaks from public.daily_summaries d
      where d.entity_id = customer and d.person_id = person.id and d.day = on_day),
    -- A break can pass with the PC off, so not all of it has minutes of its own.
    minutes as (
      select m.minute_at, case when m.minute_at <@ (select r.breaks from rests r) then 'break' else m.state end as state,
        m.keys, m.clicks, m.pc_id
      from app.minutes_of(customer, person.id, null, hours) m
      union all
      select g.at, 'break', 0, 0, null from rests r cross join unnest(r.breaks) b
        cross join generate_series(lower(b), upper(b) - interval '1 minute', interval '1 minute') g (at)
        where not exists (select from app.minutes_of(customer, person.id, null, hours) m where m.minute_at = g.at)
    ),
    timed as materialized (
      select m.*, extract(hour from m.minute_at at time zone zone)::int as hour,
        extract(hour from m.minute_at at time zone zone)::int * 60
          + extract(minute from m.minute_at at time zone zone)::int / 10 * 10 as slot,
        case when m.state = 'active' then coalesce(j.verdict, 'neutral') else m.state end as kind
      from minutes m left join judged j on j.minute_at = m.minute_at
    ),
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

------------------------------------------------------------------------------------------------------------- the jobs

-- As before, but a day that is put down for later stays when an upload has it worked out before.
create or replace function app.job_summaries() returns text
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
      delete from app.days_to_sum d where d.day = due.day and d.due_at <= now()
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

-- Learns the usual lunch window of each location, once a night. They wait in a list and are learned one by one, so that
-- one that fails or a long list stops nothing else. It runs after the summaries, in what they leave of the time.
create table app.lunches_to_learn (location_id uuid primary key references public.locations (id) on delete cascade);
create function app.job_usual_lunch() returns text
language plpgsql set search_path = '' as $$
declare
  place uuid;
  problem text;
begin
  if (select j.last_done_at is null or j.last_done_at < app.last_time('04:00', now()) from app.jobs j where j.name = 'usual_lunch') then
    insert into app.lunches_to_learn (location_id)
      select l.id from public.locations l join public.entities e on e.id = l.entity_id where l.is_active and e.status <> 'cancelled'
      on conflict do nothing;
  end if;
  while clock_timestamp() < statement_timestamp() + interval '4 seconds' loop
    delete from app.lunches_to_learn t where t.location_id = (select n.location_id from app.lunches_to_learn n limit 1)
      returning t.location_id into place;
    exit when place is null;
    begin
      perform app.learn_lunch(place);
    exception when query_canceled or others then
      problem := sqlstate;
      -- The time that the site allows is over.
      exit when sqlstate = '57014';
    end;
  end loop;
  return problem;
end $$;
insert into app.jobs (name) values ('usual_lunch');
create or replace function app.job_is_due(job text, last_done timestamptz, at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select case job
    when 'subscription' then last_done < app.last_time('06:00', at)
    when 'usage' then last_done < app.last_time('03:00', at)
    when 'usual_lunch' then last_done < app.last_time('04:00', at) or exists (select from app.lunches_to_learn)
    when 'slices' then last_done <= at - interval '1 day'
    when 'notifications' then last_done <= at - interval '1 day'
    when 'rollout' then last_done <= at - interval '15 minutes'
    when 'day_close' then last_done <= at - interval '5 minutes'
    else last_done <= at end;
$$;

------------------------------------------------------------------------------------------------- Shifts and Breaks

-- A team's shifts as the pages show them.
create function app.shifts_of(team uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'starts', to_char(s.starts, 'HH24:MI'),
    'ends', to_char(s.ends, 'HH24:MI'), 'grace', s.grace_minutes) order by s.starts), '[]')
  from public.shifts s where s.team_id = team;
$$;

create function app.break_words(p public.break_policies) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('lunch', p.lunch_minutes, 'short_breaks', p.short_breaks, 'short_minutes', p.short_break_minutes,
    'total', p.total_minutes, 'grace', p.grace_minutes, 'alert', p.alert_on);
$$;

create function public.shifts_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.view');
  teams_seen constant uuid[] := app.my_team_ids();
  places_seen constant uuid[] := app.my_location_ids();
begin
  return jsonb_build_object(
    'teams', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'shifts', app.shifts_of(t.id))
        order by lower(t.name)), '[]') from public.teams t where t.entity_id = me.entity_id and t.id = any (teams_seen)),
    'policy', app.break_words(app.break_rule(me.entity_id, tstzrange(null, 'infinity'))),
    'windows', (select coalesce(jsonb_agg(jsonb_build_object('location', l.name, 'from', w.from_minute, 'to', w.to_minute)
        order by l.created_at, l.name), '[]') from public.lunch_windows w join public.locations l on l.id = w.location_id
      where w.entity_id = me.entity_id and l.is_active and l.id = any (places_seen)),
    'may_change', app.can('rules.manage'));
end $$;

-- What is still going on is worked out again, for some people or for everyone and every PC of a customer. A day that is
-- over keeps what it had, so one too many does no harm. What waits may belong to the day before or after by now.
create function app.redo_today(customer uuid, people uuid[] default null) returns void
language sql set search_path = '' as $$
  insert into app.days_to_sum (entity_id, person_id, pc_id, day)
    select d.entity_id, d.person_id, d.pc_id, d.day from public.daily_summaries d
    where d.entity_id = customer and d.day >= (now() at time zone 'UTC')::date - 1 and (people is null or d.person_id = any (people))
    union
    select w.entity_id, w.person_id, w.pc_id, w.day + n from app.days_to_sum w cross join generate_series(-1, 1) n
    where w.entity_id = customer and w.day >= (now() at time zone 'UTC')::date - 1 and (people is null or w.person_id = any (people));
$$;

create function app.redo_team(customer uuid, team uuid) returns void
language sql set search_path = '' as $$
  select app.redo_today(customer, array(select m.user_id from public.team_members m where m.entity_id = customer and m.team_id = team));
$$;

-- Another team or place can mean another shift, today already.
create function app.member_changed() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.redo_today(coalesce(new.entity_id, old.entity_id), array[coalesce(new.user_id, old.user_id)]);
  return null;
end $$;
create trigger redo_today after insert or delete on public.team_members for each row execute function app.member_changed();
create function app.place_changed() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.redo_today(new.entity_id, array[new.id]);
  return null;
end $$;
create trigger redo_today after update of home_location_id on public.users for each row
  when (old.home_location_id is distinct from new.home_location_id) execute function app.place_changed();

create function app.shift_words(s public.shifts) returns text
language sql immutable set search_path = '' as $$
  select s.name || ' ' || to_char(s.starts, 'HH24:MI') || '–' || to_char(s.ends, 'HH24:MI') || ', grace ' || s.grace_minutes || ' min';
$$;

create function app.typed_time(box text, typed text) returns time
language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(typed, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'invalid: %', box;
  end if;
  return typed::time;
end $$;

-- Adds a shift to a team, or changes one, which stays with its team.
create function public.shift_save(shift_id uuid, team uuid, called text, starts text, ends text, grace int) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.manage');
  was public.shifts;
  now_is public.shifts;
begin
  perform from public.entities e where e.id = me.entity_id for no key update;
  if shift_id is not null then
    select s.* into was from public.shifts s where s.id = shift_id and s.entity_id = me.entity_id;
  end if;
  now_is := was;
  now_is.team_id := coalesce(was.team_id, team);
  if (shift_id is not null and was.id is null)
    or not exists (select from public.teams t where t.id = now_is.team_id and t.entity_id = me.entity_id)
  then
    raise exception 'not_found';
  end if;
  now_is.name := app.typed('name', called, 2, 40);
  now_is.starts := app.typed_time('starts', shift_save.starts);
  now_is.ends := app.typed_time('ends', shift_save.ends);
  now_is.grace_minutes := grace;
  if now_is.starts = now_is.ends then
    raise exception 'invalid: ends';
  end if;
  if grace is null or grace not between 0 and 120 then
    raise exception 'invalid: grace';
  end if;
  if was.id is null then
    if (select count(*) >= 10 from public.shifts s where s.team_id = now_is.team_id) then
      raise exception 'limit_reached';
    end if;
    insert into public.shifts (entity_id, team_id, name, starts, ends, grace_minutes)
      values (me.entity_id, now_is.team_id, now_is.name, now_is.starts, now_is.ends, grace) returning * into now_is;
  elsif now_is = was then
    return;
  else
    update public.shifts s set name = now_is.name, starts = now_is.starts, ends = now_is.ends, grace_minutes = grace
      where s.id = was.id;
  end if;
  perform app.redo_team(me.entity_id, now_is.team_id);
  perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Shift added' else 'Shift changed' end, 'shift',
    now_is.id, case when was.id is not null then jsonb_build_object('shift', app.shift_words(was)) end,
    jsonb_build_object('shift', app.shift_words(now_is)), (select t.name from public.teams t where t.id = now_is.team_id));
exception when unique_violation then
  raise exception 'duplicate: starts';
end $$;

create function public.shift_remove(shift_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.manage');
  was public.shifts;
begin
  perform from public.entities e where e.id = me.entity_id for no key update;
  delete from public.shifts s where s.id = shift_id and s.entity_id = me.entity_id returning s.* into was;
  if was.id is null then
    raise exception 'not_found';
  end if;
  perform app.redo_team(me.entity_id, was.team_id);
  perform app.write_audit(me.entity_id, me.id, 'Shift removed', 'shift', was.id,
    jsonb_build_object('shift', app.shift_words(was)), null, (select t.name from public.teams t where t.id = was.team_id));
end $$;

-- Takes the whole policy, or the parts of it that change.
create function public.break_save(changes jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.manage');
  was jsonb;
  now_is jsonb;
  box text;
begin
  if jsonb_typeof(changes) is distinct from 'object' then
    raise exception 'invalid';
  end if;
  perform from public.entities e where e.id = me.entity_id for no key update;
  was := app.break_words(app.break_rule(me.entity_id, tstzrange(null, 'infinity')));
  now_is := was || changes;
  for box in select jsonb_object_keys(changes) loop
    if not was ? box then
      raise exception 'invalid: %', box;
    end if;
  end loop;
  perform app.number_between(now_is, 'lunch', 15, 120), app.number_between(now_is, 'short_breaks', 0, 10),
    app.number_between(now_is, 'short_minutes', 5, 19), app.number_between(now_is, 'total', 15, 240),
    app.number_between(now_is, 'grace', 0, 60);
  if jsonb_typeof(now_is -> 'alert') <> 'boolean' then
    raise exception 'invalid: alert';
  end if;
  if now_is = was then
    return;
  end if;
  insert into public.break_policies (entity_id, lunch_minutes, short_breaks, short_break_minutes, total_minutes, grace_minutes, alert_on)
    values (me.entity_id, (now_is ->> 'lunch')::int, (now_is ->> 'short_breaks')::int, (now_is ->> 'short_minutes')::int,
      (now_is ->> 'total')::int, (now_is ->> 'grace')::int, (now_is ->> 'alert')::boolean);
  perform app.redo_today(me.entity_id);
  perform app.write_audit(me.entity_id, me.id, 'Break policy changed', 'company', me.entity_id,
    (select jsonb_object_agg(e.key, e.value) from jsonb_each(was) e where e.value <> now_is -> e.key),
    (select jsonb_object_agg(e.key, e.value) from jsonb_each(now_is) e where e.value <> was -> e.key));
end $$;

-- As before, with the shifts for those who may see them.
create or replace function public.teams_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.view');
  teams_seen constant uuid[] := app.my_team_ids();
  people_seen constant uuid[] := app.my_person_ids();
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'about', t.about, 'manager_id', t.manager_id,
      'manager', trim(m.first_name || ' ' || m.last_name), 'members', inside.members, 'locations', inside.locations,
      'shifts', case when app.can('rules.view') then app.shifts_of(t.id) end)
      order by lower(t.name)), '[]')
    from public.teams t
    join public.users m on m.id = t.manager_id
    cross join lateral (
      select count(*) as members, coalesce(jsonb_agg(distinct l.name), '[]') as locations
      from public.team_members tm
      join public.users u on u.id = tm.user_id and u.status <> 'deactivated'
      join public.locations l on l.id = u.home_location_id
      where tm.entity_id = me.entity_id and tm.team_id = t.id and u.id = any (people_seen)) inside
    where t.entity_id = me.entity_id and t.id = any (teams_seen));
end $$;

grant execute on function public.shifts_page(), public.shift_save(uuid, uuid, text, text, text, int),
  public.shift_remove(uuid), public.break_save(jsonb) to authenticated;

------------------------------------------------------------------------------------------------------- Demo Exports

insert into public.shifts (entity_id, team_id, name, starts, ends)
  select t.entity_id, t.id, s.name, s.starts, s.ends
  from public.entities e join public.teams t on t.entity_id = e.id
  cross join lateral (values ('Early', time '08:00', time '17:00', 'Logistics'), ('Late', '14:00', '23:00', 'Logistics'),
    ('Mumbai', '10:00', '19:00', 'Mumbai'), ('General', '09:30', '18:30', null)) s (name, starts, ends, team)
  where e.org_id = '4820193756' and (s.team = t.name or (s.team is null and t.name not in ('Logistics', 'Mumbai')));
insert into public.lunch_windows (entity_id, location_id, from_minute, to_minute)
  select l.entity_id, l.id, 13 * 60 + 5, 13 * 60 + 50 from public.locations l join public.entities e on e.id = l.entity_id
  where e.org_id = '4820193756';
-- Its made-up days get their shifts and breaks as if these had always been there.
update public.daily_summaries d set day_from = null, day_to = null from public.entities e
  where e.id = d.entity_id and e.org_id = '4820193756';
select app.sum_day(d.entity_id, d.person_id, d.pc_id, d.day) from (
  select s.* from public.daily_summaries s join public.entities e on e.id = s.entity_id
  where e.org_id = '4820193756' and s.worked_min > 0 order by s.day offset 0) d;
