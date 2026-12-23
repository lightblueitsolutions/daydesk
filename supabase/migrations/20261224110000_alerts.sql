-- M16: what raises an alert, who sees it, what is decided about it, a dispute by the person it is about, and
-- "Silence alerts for today" (03-screens.md S04, S42, S72 and section 16).

-- 1. The rules ---------------------------------------------------------------------------------------------------------

alter table app.alert_types
  -- For the audit trail. The website has its own words for the screens.
  add column name text,
  -- What a company may set, and what it starts with. Empty: the limit has its own page, or there is none.
  add column first_limit int, add column lowest int, add column highest int,
  add column can_be_silenced boolean not null default false,
  add constraint alert_types_limits check (num_nulls(first_limit, lowest, highest) in (0, 3) and first_limit between lowest and highest);
insert into app.alert_types (type, place, send_to, delivery, name, first_limit, lowest, highest, can_be_silenced) values
  ('late_login', 1, '{manager}', 'digest', 'Late login', null, null, null, true),
  ('long_idle', 2, '{manager}', 'digest', 'Long idle', 30, 10, 240, true),
  ('unproductive_apps', 3, '{manager}', 'digest', 'Unproductive apps', 20, 5, 480, false),
  ('pc_silent', 6, '{admin}', 'instant', 'PC silent', 15, 5, 120, true);
update app.alert_types t set name = v.name, first_limit = v.first_limit, lowest = v.lowest, highest = v.highest
  from (values
    ('failed_signins', 'Failed PC sign-ins', 3, 2, 20), ('tamper', 'Tampering', null, null, null),
    ('unmatched_account', 'Unmatched Windows account', null, null, null), ('over_break', 'Over break', null, null, null),
    ('over_private', 'Private time over limit', null, null, null), ('uninstall', 'Uninstall attempt', null, null, null),
    ('over_estimate', 'Task over estimate', 10, 0, 100), ('over_budget', 'Over budget', 100, 50, 100),
    ('seat_waiting', 'Waiting for seat', null, null, null)) v (type, name, first_limit, lowest, highest)
  where v.type = t.type;
alter table app.alert_types alter column name set not null;

alter table public.alert_rules add column limit_value int check (limit_value >= 0);
comment on column public.alert_rules.limit_value is
  'Minutes, tries or percent. Empty: as app.alert_types says. The one for a task over its estimate is in entities.';

create or replace function app.alert_rule(customer uuid, type text) returns public.alert_rules
language plpgsql stable set search_path = '' as $$
declare
  rule public.alert_rules;
  start constant app.alert_types := (select t from app.alert_types t where t.type = alert_rule.type);
begin
  select r.* into rule from public.alert_rules r where r.entity_id = customer and r.type = alert_rule.type;
  if rule.id is null then
    rule.entity_id := customer;
    rule.type := start.type;
    rule.is_on := true;
    rule.send_to := start.send_to;
    rule.delivery := start.delivery;
  end if;
  rule.limit_value := case when alert_rule.type = 'over_estimate' then
    (select e.over_estimate_percent from public.entities e where e.id = customer) else coalesce(rule.limit_value, start.first_limit) end;
  return rule;
end $$;

-- 2. An alert, what was decided about it, and a dispute ----------------------------------------------------------------

alter table public.alerts drop constraint alerts_type_check, add constraint alerts_type_fkey foreign key (type) references app.alert_types (type),
  add column state text not null default 'new' check (state in ('new', 'disputed', 'resolved')),
  add column resolved_by uuid, add column resolved_at timestamptz,
  add column notes jsonb not null default '[]' check (jsonb_typeof(notes) = 'array'),
  -- Handed to the PC of an Interactive person, which shows it once.
  add column shown_at timestamptz,
  add constraint alerts_resolved check ((state = 'resolved') = (resolved_at is not null)),
  add constraint alerts_resolved_by_fkey foreign key (entity_id, resolved_by) references public.users (entity_id, id),
  add constraint alerts_entity_id_id_key unique (entity_id, id);
comment on column public.alerts.notes is 'What people wrote about it: by (a person), at and text, oldest first.';
create index alerts_type on public.alerts (type);
create index alerts_resolved_by on public.alerts (entity_id, resolved_by) where resolved_by is not null;
-- The person and the PC are in it so that counting the alerts that someone sees needs nothing else.
create index alerts_state on public.alerts (entity_id, state, fired_at desc) include (person_id, pc_id);

create table public.alert_disputes (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  sequence int not null,
  number text not null generated always as ('DS-' || lpad(sequence::text, greatest(3, length(sequence::text)), '0')) stored,
  alert_id uuid not null,
  comment text not null check (char_length(comment) between 1 and 500),
  state text not null default 'waiting' check (state in ('waiting', 'accepted', 'rejected')),
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, sequence),
  -- One for each alert.
  unique (entity_id, alert_id),
  foreign key (entity_id, alert_id) references public.alerts (entity_id, id) on delete cascade,
  foreign key (entity_id, decided_by) references public.users (entity_id, id),
  check ((state = 'waiting') = (decided_at is null))
);
create index alert_disputes_decided_by on public.alert_disputes (entity_id, decided_by);
create index alert_disputes_newest on public.alert_disputes (entity_id, created_at desc);
create trigger touch before update on public.alert_disputes for each row execute function app.touch();
alter table app.counters drop constraint counters_kind_check, add constraint counters_kind_check
  check (kind in ('pc', 'seat_request', 'project', 'task', 'recording', 'uninstall', 'template', 'client', 'dispute'));

create table public.alert_silences (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  location_id uuid not null,
  day date not null,
  silenced_by uuid not null,
  undone_by uuid,
  undone_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, location_id) references public.locations (entity_id, id) on delete cascade,
  foreign key (entity_id, silenced_by) references public.users (entity_id, id),
  foreign key (entity_id, undone_by) references public.users (entity_id, id),
  check ((undone_at is null) = (undone_by is null))
);
comment on table public.alert_silences is '"Silence alerts for today": late, missing and long idle at one place, until midnight there.';
create unique index alert_silences_one on public.alert_silences (entity_id, location_id, day) where undone_at is null;
create index alert_silences_by on public.alert_silences (entity_id, silenced_by);
create index alert_silences_undone_by on public.alert_silences (entity_id, undone_by);
create trigger touch before update on public.alert_silences for each row execute function app.touch();

-- Nobody reads here what is said about themselves: they have "My alerts", in Interactive mode only.
-- Someone who may not see money never learns that a budget of money is used up.
drop policy alerts_read on public.alerts;
create policy alerts_read on public.alerts for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('alerts.view'))
    and person_id is distinct from (select app.my_user_id())
    and case when person_id is not null then person_id = any ((select app.my_person_ids())::uuid[])
      when pc_id is not null then pc_id = any ((select app.my_pc_ids())::uuid[])
      else (detail ->> 'project_id')::uuid = any ((select app.my_budget_project_ids())::uuid[])
        and (detail ->> 'by' = 'hours' or (select app.can('clients.view'))) end);
alter table public.alert_disputes enable row level security;
alter table public.alert_silences enable row level security;
create policy alert_disputes_read on public.alert_disputes for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('alerts.view')) and alert_id in (select a.id from public.alerts a));
create policy alert_silences_read on public.alert_silences for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('alerts.view'))
    and location_id = any ((select app.my_location_ids())::uuid[]));
grant select on public.alert_disputes, public.alert_silences to authenticated;

-- The same as the policy above, for the functions, which pass it by. In three parts and not in a function, so that each part can
-- use its own index: this is counted on every page.
create view app.alerts_i_see as
  select a.* from public.alerts a where a.entity_id = (select app.my_entity_id()) and (select app.can('alerts.view'))
    and a.person_id = any ((select app.my_person_ids())::uuid[]) and a.person_id <> (select app.my_user_id())
  union all
  select a.* from public.alerts a where a.entity_id = (select app.my_entity_id()) and (select app.can('alerts.view'))
    and a.person_id is null and a.pc_id = any ((select app.my_pc_ids())::uuid[])
  union all
  select a.* from public.alerts a where a.entity_id = (select app.my_entity_id()) and (select app.can('alerts.view'))
    and a.person_id is null and a.pc_id is null
    and (a.detail ->> 'project_id')::uuid = any ((select app.my_budget_project_ids())::uuid[])
    and (a.detail ->> 'by' = 'hours' or (select app.can('clients.view')));

-- 3. Silence for today -------------------------------------------------------------------------------------------------

/* Where an alert belongs: a PC that is silent at the PC's place, everything else at the person's. */
create function app.alert_location(alert public.alerts) returns uuid
language sql stable set search_path = '' as $$
  select case when alert.person_id is null or alert.type = 'pc_silent' then
      (select p.location_id from public.pcs p where p.id = alert.pc_id)
    else (select u.home_location_id from public.users u where u.id = alert.person_id) end;
$$;

create function app.today_at(location uuid, at timestamptz default now()) returns date
language sql stable set search_path = '' as $$
  select (at at time zone l.time_zone)::date from public.locations l where l.id = location;
$$;

create function app.is_silenced(alert public.alerts) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from app.alert_types t where t.type = alert.type and t.can_be_silenced)
    and exists (select from public.alert_silences s where s.entity_id = alert.entity_id and s.undone_at is null
      and s.location_id = app.alert_location(alert) and s.day = coalesce(alert.day, app.today_at(s.location_id, alert.fired_at)));
$$;

create or replace function app.follow_alert_rule() returns trigger
language plpgsql set search_path = '' as $$
declare
  rule constant public.alert_rules := app.alert_rule(new.entity_id, new.type);
begin
  if not rule.is_on or app.is_silenced(new) then
    return null;
  end if;
  new.delivery := rule.delivery;
  return new;
end $$;

/* The place whose alerts someone may silence: the one they belong to, or another that they see. */
create function app.place_to_silence(me public.users, location uuid) returns public.locations
language plpgsql stable set search_path = '' as $$
declare
  place public.locations;
begin
  select l.* into place from public.locations l where l.id = location and l.entity_id = me.entity_id
    and (l.id = me.home_location_id or l.id = any (app.my_location_ids()));
  if place.id is null then
    raise exception 'not_found';
  end if;
  return place;
end $$;

create function public.alerts_silence_today(location uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('alerts.decide');
  place constant public.locations := app.place_to_silence(me, location);
begin
  insert into public.alert_silences (entity_id, location_id, day, silenced_by)
    values (me.entity_id, place.id, app.today_at(place.id), me.id) on conflict do nothing;
  if found then
    perform app.write_audit(me.entity_id, me.id, 'Silence alerts', 'location', place.id, null, null,
      'Late, missing and long-idle alerts for ' || place.name || ' until midnight');
  end if;
end $$;

create function public.alerts_silence_undo(location uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('alerts.decide');
  place constant public.locations := app.place_to_silence(me, location);
begin
  update public.alert_silences s set undone_by = me.id, undone_at = now()
    where s.entity_id = me.entity_id and s.location_id = place.id and s.day = app.today_at(place.id) and s.undone_at is null;
  if found then
    perform app.write_audit(me.entity_id, me.id, 'Silence alerts', 'location', place.id, null, null, 'Undone for ' || place.name);
  end if;
end $$;

-- 4. What raises an alert ----------------------------------------------------------------------------------------------

-- The same thing again within 10 minutes counts on, unless somebody has already dealt with the alert.
create or replace function app.raise_alert(pc public.pcs, type text, at timestamptz) returns void
language plpgsql set search_path = '' as $$
begin
  update public.alerts a set count = a.count + 1
    where a.id = (
      select b.id from public.alerts b
      where b.entity_id = pc.entity_id and b.pc_id = pc.id and b.type = raise_alert.type and b.state <> 'resolved'
        and b.fired_at > at - interval '10 minutes' and b.fired_at < at + interval '10 minutes'
      order by b.fired_at desc limit 1);
  if not found then
    insert into public.alerts (entity_id, pc_id, person_id, type, fired_at)
      values (pc.entity_id, pc.id, pc.person_id, raise_alert.type, at);
  end if;
end $$;

/* An alert about a day that turned out to be wrong goes, unless someone has already done something with it. */
create function app.forget_alert(customer uuid, person uuid, on_day date, type text) returns void
language sql set search_path = '' as $$
  delete from public.alerts a where a.entity_id = customer and a.person_id = person and a.day = on_day
    and a.type = forget_alert.type and a.state = 'new' and a.notes = '[]';
$$;

create or replace function app.note_over_break(customer uuid, person uuid, on_day date, rule public.break_policies, lunch tstzrange,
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
    perform app.forget_alert(customer, person, on_day, 'over_break');
  else
    insert into public.alerts (entity_id, person_id, type, day, fired_at, detail, delivery)
      values (customer, person, 'over_break', on_day, upper(breaks), over, 'digest')
      on conflict (entity_id, person_id, day, type) where day is not null
      do update set fired_at = excluded.fired_at, detail = excluded.detail
      where (alerts.fired_at, alerts.detail) is distinct from (excluded.fired_at, excluded.detail);
  end if;
end $$;

/* A late start, from the shift and its grace. A later upload can show that there was an earlier one. */
create function app.note_late(d public.daily_summaries) returns void
language plpgsql set search_path = '' as $$
begin
  if d.is_late then
    insert into public.alerts (entity_id, person_id, type, day, fired_at, detail)
      values (d.entity_id, d.person_id, 'late_login', d.day, d.first_at, jsonb_build_object('first_at', d.first_at, 'shift_from', d.shift_from,
        'grace', (extract(epoch from d.late_after - d.shift_from) / 60)::int))
      on conflict (entity_id, person_id, day, type) where day is not null
      do update set fired_at = excluded.fired_at, detail = excluded.detail where alerts.detail is distinct from excluded.detail;
  else
    perform app.forget_alert(d.entity_id, d.person_id, d.day, 'late_login');
  end if;
end $$;

/* More than so many minutes in unproductive apps and websites in a day, with the one that took most of them. */
create function app.note_unproductive(d public.daily_summaries) returns void
language plpgsql set search_path = '' as $$
declare
  most constant int := (app.alert_rule(d.entity_id, 'unproductive_apps')).limit_value;
begin
  if d.unproductive_min > most then
    insert into public.alerts (entity_id, person_id, type, day, fired_at, detail)
      select d.entity_id, d.person_id, 'unproductive_apps', d.day, least(d.last_at, now()),
        jsonb_strip_nulls(jsonb_build_object('minutes', d.unproductive_min, 'limit', most, 'name', (
          select s.name from unnest(d.apps, d.app_min) u (id, minutes) join app.apps_seen s on s.entity_id = d.entity_id and s.id = u.id
          join app.judge_ids(d.entity_id, d.team_ids, d.apps) j on j.id = u.id and j.verdict = 'unproductive'
          order by u.minutes desc, s.name limit 1)))
      on conflict (entity_id, person_id, day, type) where day is not null
      do update set detail = excluded.detail where alerts.detail is distinct from excluded.detail;
  else
    perform app.forget_alert(d.entity_id, d.person_id, d.day, 'unproductive_apps');
  end if;
end $$;

/*
 * Times without a key, a click or the mouse that went on for too long. Between the first and the last activity, and in the
 * hours of the shift when there is one, so an evening with the PC left on is none. At the usual lunch time the policy for lunch counts.
 */
create function app.note_long_idle(d public.daily_summaries) returns void
language plpgsql set search_path = '' as $$
declare
  most constant int := (app.alert_rule(d.entity_id, 'long_idle')).limit_value;
  at_lunch constant public.break_policies := app.break_rule(d.entity_id, tstzrange(d.day_from, d.day_to));
  lunch tstzmultirange;
  one record;
  known uuid;
  still_true uuid[] := '{}';
begin
  if d.first_at is null then
    return;
  end if;
  select range_agg(tstzrange((o.day + w.from_minute * interval '1 minute') at time zone d.time_zone,
      (o.day + w.to_minute * interval '1 minute') at time zone d.time_zone)) into lunch
    from public.lunch_windows w cross join (values (d.day), (d.day + 1)) o (day)
    where w.entity_id = d.entity_id and w.location_id = (select u.home_location_id from public.users u where u.id = d.person_id);
  for one in
    with m as (select * from app.minutes_of(d.entity_id, d.person_id, null, tstzrange(d.day_from, d.day_to))),
    active as (select min(m.minute_at) as first_at, max(m.minute_at) as last_at from m where m.state = 'active'),
    still as (
      select m.minute_at, m.minute_at - row_number() over (order by m.minute_at) * interval '1 minute' as together
      from m, active a where m.state in ('idle', 'locked') and m.minute_at >= greatest(a.first_at, d.shift_from)
        and m.minute_at < coalesce(d.shift_to, a.last_at)
    ),
    times as (
      select min(s.minute_at) as from_at, max(s.minute_at) + interval '1 minute' as to_at, count(*)::int as minutes
      from still s group by s.together having count(*) > most
    )
    select t.*, t.from_at + l.allowed * interval '1 minute' as passed_at, l.allowed
    from times t cross join lateral (select case when lunch && tstzrange(t.from_at, t.to_at)
      then greatest(most, at_lunch.lunch_minutes + at_lunch.grace_minutes) else most end as allowed) l
    where t.minutes > l.allowed order by t.from_at
  loop
    select a.id into known from public.alerts a where a.entity_id = d.entity_id and a.person_id = d.person_id and a.type = 'long_idle'
      and a.fired_at > one.from_at and a.fired_at <= one.to_at order by a.fired_at limit 1;
    if known is null then
      insert into public.alerts (entity_id, person_id, type, fired_at, detail) values (d.entity_id, d.person_id, 'long_idle', one.passed_at,
        jsonb_build_object('minutes', one.minutes, 'limit', one.allowed)) returning id into known;
    else
      update public.alerts a set detail = jsonb_build_object('minutes', one.minutes, 'limit', one.allowed)
        where a.id = known and (a.detail ->> 'minutes')::int <> one.minutes;
    end if;
    -- None when the rule is off or the place is silenced.
    if known is not null then
      still_true := still_true || known;
    end if;
  end loop;
  -- Another PC of theirs can tell later that they were at work.
  delete from public.alerts a where a.entity_id = d.entity_id and a.person_id = d.person_id and a.type = 'long_idle'
    and a.fired_at >= d.day_from and a.fired_at < d.day_to and a.id <> all (still_true) and a.state = 'new' and a.notes = '[]';
end $$;

create function app.note_day() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- A list that changes judges old days again too. Nobody wants news about those.
  if new.day_to > now() - interval '1 day' or tg_op = 'INSERT' then
    perform app.note_unproductive(new);
  end if;
  if tg_op = 'INSERT' then
    perform app.note_late(new);
    perform app.note_long_idle(new);
  end if;
  return null;
end $$;
create trigger note_day after insert on public.daily_summaries for each row when (new.person_id is not null and new.day_from is not null)
  execute function app.note_day();
create trigger note_day_again after update of unproductive_min on public.daily_summaries for each row
  when (new.person_id is not null and new.day_from is not null and new.unproductive_min <> old.unproductive_min) execute function app.note_day();

/*
 * PCs that say nothing in the hours of a shift. Once for each time that a PC goes silent.
 * Someone who has already worked today: in the shift that they came for. Someone who hasn't: once the last shift that they
 * may follow has begun, and only where another PC at that place is on, so a closed Sunday raises nothing.
 * One person's other PC says enough: whoever works on a laptop isn't missing from their desk.
 * When a whole place goes silent, such as in a power cut, one PC speaks for all of them. The usual lunch time doesn't count.
 */
create function app.silent_pcs(at timestamptz) returns table (id uuid, entity_id uuid, person_id uuid, last_seen_at timestamptz, minutes int)
language sql stable set search_path = '' as $$
  with rules as materialized (
    select e.id as customer, r.limit_value * interval '1 minute' as most, r.limit_value as minutes
    from public.entities e cross join lateral app.alert_rule(e.id, 'pc_silent') r where e.status = 'active' and r.is_on
  ),
  silent as materialized (
    select p.id, p.entity_id, p.last_seen_at, p.location_id, r.most, r.minutes
    from rules r join public.pcs p on p.entity_id = r.customer join public.locations l on l.id = p.location_id
    where p.seat_state = 'ok' and p.removed_at is null and p.last_seen_at <= at - r.most
      and not exists (select from public.alert_silences s where s.entity_id = p.entity_id and s.location_id = p.location_id
        and s.undone_at is null and s.day = (at at time zone l.time_zone)::date)
      and not exists (select from public.lunch_windows w cross join lateral (select (at at time zone l.time_zone)::date as day) o
        where w.entity_id = p.entity_id and w.location_id = p.location_id
          and (o.day + w.from_minute * interval '1 minute') at time zone l.time_zone < at
          and (o.day + w.to_minute * interval '1 minute') at time zone l.time_zone > at - r.most)
  ),
  people as (
    select s.*, u.id as person_id, l.time_zone
    from silent s join public.pc_assignments a on a.entity_id = s.entity_id and a.pc_id = s.id and a.ends_at is null
    join public.users u on u.id = a.person_id and u.status = 'active' and u.is_monitored
    join public.locations l on l.id = u.home_location_id
    where not exists (select from public.pc_assignments o join public.pcs p on p.id = o.pc_id
      where o.entity_id = a.entity_id and o.person_id = a.person_id and o.ends_at is null and p.last_seen_at > at - s.most)
  ),
  -- The PC that each of them used last, whether it was reported or not.
  due as (
    select distinct on (w.person_id) w.*
    from people w
    left join lateral (select d.first_at, d.shift_from, d.shift_to from public.daily_summaries d where d.entity_id = w.entity_id
      and d.person_id = w.person_id and d.day between at::date - 2 and at::date + 1 and d.day_from <= at and d.day_to > at limit 1) today on true
    left join lateral (
      select max(t.from_at) as from_at from (
        select (o.day + s.starts) at time zone w.time_zone as from_at, (o.day + s.starts + case when s.ends > s.starts then s.ends - s.starts
          else s.ends - s.starts + interval '1 day' end) at time zone w.time_zone as to_at
        from public.team_members m join public.shifts s on s.entity_id = m.entity_id and s.team_id = m.team_id
        cross join generate_series((at at time zone w.time_zone)::date - 1, (at at time zone w.time_zone)::date + 1, interval '1 day') g
        cross join lateral (select g::date as day) o
        where m.entity_id = w.entity_id and m.user_id = w.person_id) t
      where t.from_at < at + interval '12 hours'
      having bool_or(t.from_at <= at and t.to_at > at) and max(t.from_at) <= at) theirs on true
    where case
      when today.first_at is not null then today.shift_from <= at - w.most and today.shift_to > at
      else theirs.from_at <= at - w.most and exists (select from public.pcs p where p.entity_id = w.entity_id
        and p.location_id = w.location_id and p.id <> w.id and p.last_seen_at >= theirs.from_at) end
    order by w.person_id, w.last_seen_at desc, w.id
  ),
  -- Whether that place is up: another PC there has been on for as long as this one is silent, so nobody is still starting again.
  unreported as (
    select d.*, exists (select from public.pcs p where p.entity_id = d.entity_id and p.location_id = d.location_id and p.id <> d.id
      and p.last_seen_at > at - interval '5 minutes' and exists (select from public.activity_minutes m where m.entity_id = p.entity_id
        and m.pc_id = p.id and m.minute_at > at - d.most - interval '5 minutes' and m.minute_at <= at - d.most)) as place_is_up
    from due d where not exists (select from public.alerts a where a.entity_id = d.entity_id and a.pc_id = d.id and a.type = 'pc_silent'
      and a.fired_at > d.last_seen_at)
  ),
  spoken as (
    select u.*, row_number() over (partition by u.location_id, u.place_is_up order by u.last_seen_at, u.id) as place
    from unreported u where u.place_is_up or not exists (select from public.alerts a join public.pcs p on p.id = a.pc_id
      where a.entity_id = u.entity_id and a.type = 'pc_silent' and a.fired_at > u.last_seen_at and p.location_id = u.location_id)
  )
  select distinct s.id, s.entity_id, p.person_id, s.last_seen_at, s.minutes from spoken s join public.pcs p on p.id = s.id
    where s.place_is_up or s.place = 1 order by s.last_seen_at limit 200;
$$;

create function app.raise_silent_pcs(at timestamptz) returns text
language plpgsql set search_path = '' as $$
declare
  one record;
  problem text;
begin
  for one in select * from app.silent_pcs(at) loop
    begin
      insert into public.alerts (entity_id, pc_id, person_id, type, fired_at, detail) values (one.entity_id, one.id, one.person_id, 'pc_silent',
        at, jsonb_build_object('since', one.last_seen_at, 'limit', one.minutes));
    exception when others then
      problem := sqlstate || ' ' || left(sqlerrm, 150);
    end;
  end loop;
  return problem;
end $$;
create function app.job_alerts() returns text language sql set search_path = '' as $$ select app.raise_silent_pcs(now()); $$;
insert into app.jobs (name) values ('alerts');

-- The number of failed sign-ins is the company's own now. Those after someone has dealt with the alert count for a new one.
create or replace function app.note_failed_signin(pc public.pcs, at timestamptz) returns void
language plpgsql set search_path = '' as $$
declare
  enough constant int := (app.alert_rule(pc.entity_id, 'failed_signins')).limit_value;
  dealt_with constant timestamptz := coalesce((select max(a.resolved_at) from public.alerts a where a.entity_id = pc.entity_id
    and a.pc_id = pc.id and a.type = 'failed_signins' and a.fired_at between at - interval '10 minutes' and at + interval '10 minutes'), '-infinity');
begin
  update public.alerts a set count = greatest(1, (select count(*) from public.failed_signins f where f.entity_id = pc.entity_id and f.pc_id = pc.id
      and f.happened_at between a.fired_at - interval '10 minutes' and a.fired_at + interval '10 minutes'
      and (f.happened_at <= dealt_with) = (at <= dealt_with)))
    where a.entity_id = pc.entity_id and a.pc_id = pc.id and a.type = 'failed_signins' and (a.state = 'resolved') = (at <= dealt_with)
      and a.fired_at between at - interval '10 minutes' and at + interval '10 minutes';
  if found then
    return;
  end if;
  insert into public.alerts (entity_id, pc_id, person_id, type, fired_at, count)
    select pc.entity_id, pc.id, f.person_id, 'failed_signins', f.happened_at, t.together
    from public.failed_signins f
    cross join lateral (select count(*) as together from public.failed_signins e where e.entity_id = pc.entity_id and e.pc_id = pc.id
      and e.happened_at between f.happened_at - interval '10 minutes' and f.happened_at and e.happened_at > dealt_with) t
    where f.entity_id = pc.entity_id and f.pc_id = pc.id and f.happened_at between at and at + interval '10 minutes'
      and f.happened_at > dealt_with and t.together >= enough
    order by f.happened_at, f.id limit 1;
end $$;

create or replace function app.drop_private_between(pc public.pcs, times tstzmultirange) returns void
language plpgsql set search_path = '' as $$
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
      and a.state = 'new' and a.notes = '[]' and (a.fired_at <@ times or (select count(*) from public.failed_signins f where f.entity_id = pc.entity_id and f.pc_id = pc.id
          and f.happened_at between a.fired_at - interval '10 minutes' and a.fired_at) < (app.alert_rule(pc.entity_id, 'failed_signins')).limit_value)
      and exists (select from unnest(tries) t where a.fired_at between t - interval '10 minutes' and t + interval '10 minutes');
    perform app.note_failed_signin(pc, f.happened_at) from (
      select distinct e.happened_at from public.failed_signins e
      where e.entity_id = pc.entity_id and e.pc_id = pc.id
        and exists (select from unnest(tries) t where e.happened_at between t - interval '20 minutes' and t + interval '10 minutes')
      order by e.happened_at) f;
  end if;
end $$;

-- 5. Who is told -------------------------------------------------------------------------------------------------------

create or replace function app.alert_facts(alert public.alerts) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('type', alert.type, 'at', alert.fired_at, 'count', alert.count, 'detail', alert.detail,
    'zone', coalesce(app.zone_of(alert.person_id, alert.pc_id), 'Asia/Kolkata'),
    'who', (select app.full_name(u) from public.users u where u.id = alert.person_id),
    'pc', (select p.number from public.pcs p where p.id = alert.pc_id),
    'project', (select p.code from public.projects p where p.entity_id = alert.entity_id and p.id = (alert.detail ->> 'project_id')::uuid),
    'task', (select t.code from public.tasks t where t.entity_id = alert.entity_id and t.id = (alert.detail ->> 'task_id')::uuid)));
$$;

-- The alert itself, for those who may open it. A reporting manager hears about it, and hearing opens nothing.
create or replace function app.alert_link(alert public.alerts, reader uuid) returns text
language sql stable set search_path = '' as $$
  select case
    when not app.role_may(app.role_of(reader), 'monitoring.view') then '/me-profile'
    when app.role_may(app.role_of(reader), 'alerts.view') and (alert.person_id = any (app.people_seen_by(reader))
        or (alert.person_id is null and (app.role_of(reader)).base in ('super_admin', 'admin')))
      then '/mon-alerts?alert=' || alert.id
    else '/mon-home' end;
$$;

create or replace function app.tell_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  own_event constant boolean := (select t.message <> 'alert.raised' from app.alert_types t where t.type = new.type);
  facts constant jsonb := app.alert_facts(new);
  one record;
begin
  -- A budget has its own readers.
  if new.type <> 'over_budget' then
    for one in select * from app.alert_people(new.entity_id, new.type, new.person_id) loop
      if new.delivery = 'digest' and not one.in_app_only then
        insert into app.digest_lines (user_id, alert_id) values (one.reader, new.id);
      end if;
      if not own_event then
        perform app.notify(one.reader, 'alert_raised', facts, app.alert_link(new, one.reader),
          one.in_app_only or new.delivery = 'digest');
      end if;
    end loop;
  end if;
  -- In Interactive mode people see their own alerts, and can say that one is wrong.
  if new.person_id is not null and app.has_my_day(new.person_id) then
    perform app.notify(new.person_id, 'my_alert', facts, '/me-alerts', true);
  end if;
  return null;
exception when others then
  -- The alert and what a PC sent with it stay. The database's log says what went wrong.
  raise warning 'Telling about alert % failed: % %', new.id, sqlstate, sqlerrm;
  return null;
end $$;

/*
 * A budget that is used up. "Manager" is whoever runs the project: its owner and the manager of its team.
 * Whoever may not see money hears only when the hours are gone, so there is one alert for the money and one for the hours.
 */
create or replace function app.tell_budget_readers(project public.projects) returns void
language plpgsql set search_path = '' as $$
declare
  budget public.budgets := app.budget_now(project.entity_id, project.id);
  rule constant public.alert_rules := app.alert_rule(project.entity_id, 'over_budget');
  used record;
  reader record;
  by_hours boolean;
  alert uuid;
begin
  if not rule.is_on or budget.id is null or budget.hours_told_at is not null or (budget.told_at is not null and budget.minutes is null) then
    return;
  end if;
  select * into used from app.used_by(project.entity_id, array[project.id]);
  by_hours := app.is_over(budget, used.minutes * 100.0 / rule.limit_value, null);
  if not by_hours and (budget.told_at is not null or not app.is_over(budget, null, used.amount * 100.0 / rule.limit_value)) then
    return;
  end if;
  update public.budgets b set told_at = coalesce(b.told_at, now()), hours_told_at = case when by_hours then now() end where b.id = budget.id;
  insert into public.alerts (entity_id, type, fired_at, detail) values (project.entity_id, 'over_budget', now(),
    jsonb_build_object('project_id', project.id, 'budget_id', budget.id, 'by', case when by_hours then 'hours' else 'money' end,
      'percent', rule.limit_value)) returning id into alert;
  for reader in
    -- Hearing about it opens nothing, so only those who can open the budget. A Super Admin steps in when no Admin can.
    with able as (
      select u as person, l.base, u.id = project.owner_id
        or u.id = coalesce((select t.manager_id from public.teams t where t.id = project.team_id), project.owner_id) as runs_it
      from public.users u left join app.leaders(project.entity_id) l on l.person_id = u.id
      where u.entity_id = project.entity_id and project.id = any (app.budget_project_ids(u))
    )
    select a.person, app.role_may(app.role_of((a.person).id), 'clients.view') as knows_rates from able a
    where (a.runs_it and 'manager' = any (rule.send_to)) or (a.base in ('admin', 'super_admin') and a.base = any (rule.send_to))
      or (a.base = 'super_admin' and 'admin' = any (rule.send_to) and not exists (select from able o where o.base = 'admin'))
  loop
    continue when case when reader.knows_rates then budget.told_at is not null else not by_hours end;
    if rule.delivery = 'digest' then
      insert into app.digest_lines (user_id, alert_id) values ((reader.person).id, alert);
    end if;
    perform app.notify((reader.person).id, 'over_budget', jsonb_build_object('code', project.code, 'name', project.name, 'budget_min', case when by_hours then budget.minutes end,
      'budget_amount', case when not by_hours then budget.amount end,
      'currency', (select e.currency from public.entities e where e.id = project.entity_id))
      || case when rule.limit_value < 100 then jsonb_build_object('percent', rule.limit_value) else '{}' end, '/project-' || project.code,
      rule.delivery = 'digest');
  end loop;
end $$;

-- Another percentage, or the alert switched on: every project may have news now.
create function app.look_at_budgets() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into app.budgets_to_look_at (project_id) select distinct b.project_id from public.budgets b where b.entity_id = new.entity_id;
  return null;
end $$;
create trigger look_at_budgets after insert or update of is_on, limit_value on public.alert_rules for each row
  when (new.type = 'over_budget' and new.is_on) execute function app.look_at_budgets();

-- 6. The pages ---------------------------------------------------------------------------------------------------------

create function app.alert_line(a public.alerts) returns jsonb
language sql stable set search_path = '' as $$
  select app.alert_facts(a) || jsonb_build_object('id', a.id, 'state', a.state, 'delivery', a.delivery, 'silenced', app.is_silenced(a));
$$;

/* Who decides about a dispute: the approver of the person's role, then the Super Admin. */
create function app.dispute_approvers(person uuid) returns uuid[]
language plpgsql stable set search_path = '' as $$
declare
  customer constant uuid := (select u.entity_id from public.users u where u.id = person);
  found_ones uuid[];
begin
  begin
    with able as (select a.* from app.approvers_for(person) a where app.role_may(app.role_of(a.approver_id), 'alerts.decide'))
    select array_agg(a.approver_id) into found_ones from able a where a.goes_to or not exists (select from able b where b.goes_to);
  exception when raise_exception then
    -- No approver is set for the role.
    null;
  end;
  return coalesce(found_ones, array(select l.person_id from app.leaders(customer) l where l.base = 'super_admin' and l.person_id <> person));
end $$;

/* Those of the people I see, and those that come to me as the approver. */
create function app.disputes_i_see(me public.users) returns setof public.alert_disputes
language sql stable set search_path = '' as $$
  select d.* from public.alert_disputes d join public.alerts a on a.id = d.alert_id
  where d.entity_id = me.entity_id and a.person_id <> me.id and app.can('alerts.view')
    and (a.person_id = any ((select app.my_person_ids())::uuid[]) or d.decided_by = me.id
      or (d.state = 'waiting' and app.can('alerts.decide') and me.id = any (app.dispute_approvers(a.person_id))));
$$;

create function public.alerts_page(tab text, page int, open_alert uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = force_custom_plan as $$
declare
  me constant public.users := app.need_right('alerts.view');
  on_a_page constant int := 50;
  skipped constant bigint := (greatest(coalesce(page, 1), 1)::bigint - 1) * on_a_page;
  opened public.alerts;
  -- Known before the lists are planned, because someone who sees everyone needs another plan than someone who sees ten people.
  people constant uuid[] := array_remove(app.my_person_ids(), me.id);
  pcs constant uuid[] := app.my_pc_ids();
  budgets constant uuid[] := app.my_budget_project_ids();
  sees_money constant boolean := app.can('clients.view');
begin
  select a.* into opened from app.alerts_i_see a where a.id = open_alert;
  return (
    -- The same three parts as app.alerts_i_see.
    with seen as not materialized (
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id = any (people)
      union all
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id is null and a.pc_id = any (pcs)
      union all
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id is null and a.pc_id is null
        and (a.detail ->> 'project_id')::uuid = any (budgets) and (a.detail ->> 'by' = 'hours' or sees_money)
    ),
    counted as materialized (select s.state, count(*) as many from seen s group by s.state),
    disputes as materialized (select d.* from app.disputes_i_see(me) d),
    shown as (select s.id, s.fired_at from seen s where tab = 'all' or s.state = tab order by s.fired_at desc, s.id limit on_a_page offset skipped)
    select jsonb_build_object(
      'counts', (select jsonb_build_object('new', coalesce(sum(c.many) filter (where c.state = 'new'), 0),
        'disputed', coalesce(sum(c.many) filter (where c.state = 'disputed'), 0), 'resolved', coalesce(sum(c.many) filter (where c.state = 'resolved'), 0),
        'all', coalesce(sum(c.many), 0), 'disputes', (select count(*) from disputes)) from counted c),
      'alerts', (select coalesce(jsonb_agg(app.alert_line(a) order by s.fired_at desc, s.id), '[]') from shown s join public.alerts a on a.id = s.id),
      'disputes', case when tab = 'disputes' then (
        select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'number', d.number, 'comment', d.comment, 'state', d.state,
            'who', app.full_name(u), 'type', a.type) order by d.state = 'waiting' desc, d.created_at desc, d.id), '[]')
          from (select x.* from disputes x order by x.state = 'waiting' desc, x.created_at desc, x.id limit on_a_page offset skipped) d
          join public.alerts a on a.id = d.alert_id join public.users u on u.id = a.person_id) else '[]' end,
      'open', case when opened.id is not null then app.alert_line(opened) || jsonb_build_object(
        'number', (select u.user_number from public.users u where u.id = opened.person_id),
        -- The day of a night shift is the one on which it began.
        'day', coalesce(opened.day, app.day_of(opened.person_id, opened.pc_id, opened.fired_at)),
        'mode', app.mode_of(opened.person_id),
        'own_mode', (select u.mode_override is not null from public.users u where u.id = opened.person_id),
        'place', (select l.name || ' › ' || r.name from public.pcs p join public.locations l on l.id = p.location_id
          join public.areas r on r.id = p.area_id where p.id = opened.pc_id),
        'may_open_pc', opened.pc_id = any (app.my_pc_ids()) and app.can('pcs.view'),
        'send_to', (app.alert_rule(me.entity_id, opened.type)).send_to,
        'resolved_by', (select app.full_name(u) from public.users u where u.id = opened.resolved_by),
        'notes', (select coalesce(jsonb_agg(jsonb_build_object('by', app.full_name(u), 'at', n.value ->> 'at', 'text', n.value ->> 'text')
          order by n.ordinality), '[]') from jsonb_array_elements(opened.notes) with ordinality n
          join public.users u on u.entity_id = opened.entity_id and u.id = (n.value ->> 'by')::uuid)) end,
      'silences', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name), '[]')
        from public.alert_silences s join public.locations l on l.id = s.location_id
        where s.entity_id = me.entity_id and s.undone_at is null and s.day = app.today_at(l.id)
          and (l.id = me.home_location_id or l.id = any ((select app.my_location_ids())::uuid[]))),
      'home', (select jsonb_build_object('id', l.id, 'name', l.name) from public.locations l where l.id = me.home_location_id),
      'may_decide', app.can('alerts.decide')));
end $$;

/* The numbers beside "Alerts" and "My alerts" in the menu. */
create function public.alert_counts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
begin
  return jsonb_build_object(
    'new', case when app.can('alerts.view') then (select count(*) from app.alerts_i_see a where a.state = 'new') end,
    'mine', case when app.has_my_day(me) then (select count(*) from public.alerts a
      where a.entity_id = app.my_entity_id() and a.person_id = me and a.state = 'new') end);
end $$;

/* Marks an alert as dealt with, or adds a note to it. */
create function public.alert_review(alert uuid, resolve boolean default false, note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('alerts.decide');
  was public.alerts;
  said constant text := case when not resolve then app.typed('note', note, 1, 500) end;
  about text;
begin
  select a.* into was from public.alerts a where a.id = alert and a.id in (select s.id from app.alerts_i_see s) for no key update;
  if was.id is null then
    raise exception 'not_found';
  end if;
  about := concat_ws(' · ', (select t.name from app.alert_types t where t.type = was.type),
    coalesce((select app.full_name(u) from public.users u where u.id = was.person_id), (select p.number from public.pcs p where p.id = was.pc_id)));
  if resolve then
    -- A dispute has its own answer. Someone else may have been first.
    if was.state <> 'new' then
      raise exception 'changed';
    end if;
    update public.alerts a set state = 'resolved', resolved_by = me.id, resolved_at = now() where a.id = was.id;
    perform app.write_audit(me.entity_id, me.id, 'Alert resolved', 'alert', was.id, null, null, about);
  else
    if jsonb_array_length(was.notes) >= 50 then
      raise exception 'limit_reached';
    end if;
    update public.alerts a set notes = a.notes || jsonb_build_object('by', me.id, 'at', now(), 'text', said) where a.id = was.id;
    perform app.write_audit(me.entity_id, me.id, 'Alert note added', 'alert', was.id, null, null, about);
  end if;
end $$;

create function public.my_alerts(page int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  on_a_page constant int := 50;
begin
  if not coalesce(app.has_my_day(me), false) then
    raise exception 'forbidden';
  end if;
  return (
    with mine as materialized (select a.* from public.alerts a where a.entity_id = app.my_entity_id() and a.person_id = me)
    select jsonb_build_object('found', (select count(*) from mine), 'alerts', (
      select coalesce(jsonb_agg((app.alert_facts(m) - 'who') || jsonb_build_object('id', m.id, 'state', m.state, 'dispute', (
          select jsonb_build_object('comment', d.comment, 'state', d.state) from public.alert_disputes d
          where d.entity_id = m.entity_id and d.alert_id = m.id)) order by m.fired_at desc, m.id), '[]')
      from (select * from mine order by fired_at desc, id limit on_a_page offset (greatest(coalesce(page, 1), 1)::bigint - 1) * on_a_page) m)));
end $$;

/* Someone says that an alert about them is wrong. Also from their PC. */
create function app.open_dispute(person public.users, alert uuid, comment text) returns void
language plpgsql set search_path = '' as $$
declare
  about public.alerts;
  said constant text := app.typed('comment', comment, 1, 500);
  approver uuid;
begin
  if not coalesce(app.has_my_day(person.id), false) then
    raise exception 'forbidden';
  end if;
  select a.* into about from public.alerts a where a.entity_id = person.entity_id and a.id = alert and a.person_id = person.id for no key update;
  if about.id is null then
    raise exception 'not_found';
  end if;
  insert into public.alert_disputes (entity_id, sequence, alert_id, comment)
    select person.entity_id, app.next_number(person.entity_id, 'dispute'), about.id, said
    where not exists (select from public.alert_disputes d where d.entity_id = person.entity_id and d.alert_id = about.id);
  if not found then
    raise exception 'already_added';
  end if;
  update public.alerts a set state = 'disputed', resolved_by = null, resolved_at = null where a.id = about.id;
  perform app.write_audit(person.entity_id, person.id, 'Alert disputed', 'alert', about.id, null, null,
    (select t.name from app.alert_types t where t.type = about.type));
  foreach approver in array app.dispute_approvers(person.id) loop
    perform app.notify(approver, 'dispute_opened', app.alert_facts(about) || jsonb_build_object('comment', said), '/mon-alerts?tab=disputes', true);
  end loop;
end $$;

create function public.dispute_open(alert uuid, comment text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.users;
begin
  select u.* into me from public.users u where u.id = app.my_user_id();
  if me.id is null then
    raise exception 'forbidden';
  end if;
  perform app.open_dispute(me, alert, comment);
end $$;

create function public.dispute_decide(dispute uuid, accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('alerts.decide');
  about public.alerts;
  asked public.alert_disputes;
begin
  perform app.need(accept is not null, 'accept');
  -- The alert first, as everywhere else.
  select a.* into about from public.alerts a where a.entity_id = me.entity_id
    and a.id = (select d.alert_id from app.disputes_i_see(me) d where d.id = dispute) for no key update;
  if about.id is null then
    raise exception 'not_found';
  end if;
  update public.alert_disputes d set state = case when accept then 'accepted' else 'rejected' end, decided_by = me.id, decided_at = now()
    where d.id = dispute and d.state = 'waiting' returning d.* into asked;
  if asked.id is null then
    raise exception 'changed';
  end if;
  update public.alerts a set state = 'resolved', resolved_by = me.id, resolved_at = now() where a.id = about.id;
  perform app.notify(about.person_id, 'dispute_decided', app.alert_facts(about) || jsonb_build_object('state', asked.state), '/me-alerts');
  perform app.write_audit(me.entity_id, me.id, case when accept then 'Dispute accepted' else 'Dispute rejected' end, 'alert', about.id, null, null,
    concat_ws(' · ', asked.number, (select app.full_name(u) from public.users u where u.id = about.person_id)));
end $$;

-- 7. Alert Rules -------------------------------------------------------------------------------------------------------

create function public.alert_rules_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.view');
begin
  return jsonb_build_object('may_change', app.can('rules.manage'),
    'private_limit', (select e.private_limit_minutes from public.entities e where e.id = me.entity_id),
    'rules', (select jsonb_agg(jsonb_build_object('type', r.type, 'is_on', r.is_on, 'send_to', r.send_to, 'delivery', r.delivery,
        'limit', r.limit_value, 'lowest', t.lowest, 'highest', t.highest) order by t.place)
      from app.alert_types t, lateral app.alert_rule(me.entity_id, t.type) r where t.place is not null));
end $$;

create function public.alert_rule_save(type text, changes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me constant public.users := app.need_right('rules.manage');
  start constant app.alert_types := (select t from app.alert_types t where t.type = type and t.place is not null);
  rule public.alert_rules;
  was jsonb;
  now_is jsonb;
  box text;
begin
  if start.type is null then
    raise exception 'not_found';
  end if;
  if jsonb_typeof(changes) is distinct from 'object' then
    raise exception 'invalid';
  end if;
  perform from public.entities e where e.id = me.entity_id for no key update;
  rule := app.alert_rule(me.entity_id, type);
  was := jsonb_strip_nulls(jsonb_build_object('limit', rule.limit_value, 'send_to', rule.send_to, 'delivery', rule.delivery));
  now_is := was || changes;
  for box in select jsonb_object_keys(changes) loop
    perform app.need(was ? box, box);
  end loop;
  if start.lowest is not null then
    perform app.number_between(now_is, 'limit', start.lowest, start.highest);
  end if;
  perform app.need(jsonb_typeof(now_is -> 'send_to') = 'array' and now_is -> 'send_to' <> '[]'
    and now_is -> 'send_to' <@ '["manager", "admin", "super_admin"]', 'send_to');
  perform app.need(now_is ->> 'delivery' in ('instant', 'digest'), 'delivery');
  now_is := now_is || jsonb_build_object('send_to', (select jsonb_agg(r order by n) from unnest('{manager,admin,super_admin}'::text[]) with ordinality v (r, n)
    where now_is -> 'send_to' ? r));
  if now_is = was || jsonb_build_object('send_to', (select jsonb_agg(r order by n) from unnest('{manager,admin,super_admin}'::text[])
    with ordinality v (r, n) where was -> 'send_to' ? r)) then
    return;
  end if;
  if type = 'over_estimate' then
    update public.entities e set over_estimate_percent = (now_is ->> 'limit')::int where e.id = me.entity_id;
  end if;
  insert into public.alert_rules as r (entity_id, type, is_on, send_to, delivery, limit_value)
    values (me.entity_id, type, rule.is_on, array(select jsonb_array_elements_text(now_is -> 'send_to')), now_is ->> 'delivery',
      case when type <> 'over_estimate' then (now_is ->> 'limit')::int end)
    on conflict on constraint alert_rules_entity_id_type_key do update
      set send_to = excluded.send_to, delivery = excluded.delivery, limit_value = excluded.limit_value;
  perform app.write_audit(me.entity_id, me.id, 'Alert rule changed', 'alert_rule', null,
    (select jsonb_object_agg(e.key, e.value) from jsonb_each(was) e where e.value <> now_is -> e.key),
    (select jsonb_object_agg(e.key, e.value) from jsonb_each(now_is) e where e.value <> was -> e.key), start.name);
end $$;

-- "Over break" has a second switch on Shifts and Breaks. They always say the same.
create function app.break_alert_follows() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'alert_rules' then
    if new.is_on <> (app.break_rule(new.entity_id, tstzrange(null, 'infinity'))).alert_on then
      insert into public.break_policies (entity_id, lunch_minutes, short_breaks, short_break_minutes, total_minutes, grace_minutes, alert_on)
        select new.entity_id, b.lunch_minutes, b.short_breaks, b.short_break_minutes, b.total_minutes, b.grace_minutes, new.is_on
        from app.break_rule(new.entity_id, tstzrange(null, 'infinity')) b;
      perform app.redo_today(new.entity_id);
    end if;
  elsif new.alert_on <> (app.alert_rule(new.entity_id, 'over_break')).is_on then
    insert into public.alert_rules as r (entity_id, type, is_on, send_to, delivery)
      select new.entity_id, 'over_break', new.alert_on, a.send_to, a.delivery from app.alert_rule(new.entity_id, 'over_break') a
      on conflict on constraint alert_rules_entity_id_type_key do update set is_on = excluded.is_on;
  end if;
  return null;
end $$;
create trigger break_alert_follows after insert or update of is_on on public.alert_rules for each row when (new.type = 'over_break')
  execute function app.break_alert_follows();
create trigger break_alert_follows after insert on public.break_policies for each row execute function app.break_alert_follows();
-- What was already switched off on one of the two pages.
insert into public.alert_rules as r (entity_id, type, is_on, send_to, delivery)
  select e.id, 'over_break', false, a.send_to, a.delivery from public.entities e cross join lateral app.alert_rule(e.id, 'over_break') a
  where not (app.break_rule(e.id, tstzrange(null, 'infinity'))).alert_on and a.is_on
  on conflict on constraint alert_rules_entity_id_type_key do update set is_on = false;
insert into public.break_policies (entity_id, lunch_minutes, short_breaks, short_break_minutes, total_minutes, grace_minutes, alert_on)
  select e.id, b.lunch_minutes, b.short_breaks, b.short_break_minutes, b.total_minutes, b.grace_minutes, false
  from public.entities e cross join lateral app.break_rule(e.id, tstzrange(null, 'infinity')) b
  where b.alert_on and not (app.alert_rule(e.id, 'over_break')).is_on;

revoke execute on function public.alerts_silence_today(uuid), public.alerts_silence_undo(uuid), public.alerts_page(text, int, uuid),
  public.alert_counts(), public.alert_review(uuid, boolean, text), public.my_alerts(int), public.dispute_open(uuid, text),
  public.dispute_decide(uuid, boolean), public.alert_rules_page(), public.alert_rule_save(text, jsonb) from public, anon;
grant execute on function public.alerts_silence_today(uuid), public.alerts_silence_undo(uuid), public.alerts_page(text, int, uuid),
  public.alert_counts(), public.alert_review(uuid, boolean, text), public.my_alerts(int), public.dispute_open(uuid, text),
  public.dispute_decide(uuid, boolean), public.alert_rules_page(), public.alert_rule_save(text, jsonb) to authenticated;
