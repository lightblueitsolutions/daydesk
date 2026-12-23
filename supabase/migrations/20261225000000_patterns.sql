-- M19: patterns and risk (S07). Input that is too regular, someone else at a person's PC, and what is unusual about a day. Each is a
-- flag for a person to look at. Nothing here changes anyone's hours or pay.

------------------------------------------------------------------------------------------------------------- 1. the tables

create table public.anomaly_flags (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  person_id uuid not null,
  pc_id uuid,
  kind text not null check (kind in ('steady_input', 'other_user', 'productivity', 'off_hours', 'new_app')),
  day date not null,
  mark text not null default '',
  started_at timestamptz not null,
  ended_at timestamptz,
  app text check (char_length(app) between 1 and 300),
  detail jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  unique (entity_id, person_id, day, kind, mark),
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade
);
comment on column public.anomaly_flags.mark is 'What tells two flags of one kind on one day apart: the ID that the PC gave it, or the app.';
comment on column public.anomaly_flags.app is 'The app that it is about. A steady input of an allowed app is not shown and does not count.';
create index anomaly_flags_day on public.anomaly_flags (entity_id, day);
create index anomaly_flags_pc on public.anomaly_flags (entity_id, pc_id, started_at) where pc_id is not null;
create trigger touch before update on public.anomaly_flags for each row execute function app.touch();

create table public.risk_scores (
  entity_id uuid not null references public.entities (id),
  person_id uuid not null,
  score int not null default 0 check (score between 0 and 100),
  reasons text[] not null default '{}',
  changes_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (entity_id, person_id),
  foreign key (entity_id, person_id) references public.users (entity_id, id)
);
comment on column public.risk_scores.changes_on is 'The day on which the first of its reasons is 7 days old.';
create index risk_scores_highest on public.risk_scores (entity_id, score desc);
create index risk_scores_changes on public.risk_scores (changes_on) where changes_on is not null;
create trigger touch before update on public.risk_scores for each row execute function app.touch();

create table public.allowed_input_apps (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  name text not null check (char_length(name) between 1 and 300),
  allowed_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, allowed_by) references public.users (entity_id, id)
);
comment on table public.allowed_input_apps is 'Accessibility tools that move or click by themselves. Their steady input is no flag.';
create unique index allowed_input_apps_once on public.allowed_input_apps (entity_id, lower(name));
create index allowed_input_apps_by on public.allowed_input_apps (entity_id, allowed_by);
create trigger touch before update on public.allowed_input_apps for each row execute function app.touch();

alter table public.anomaly_flags enable row level security;
alter table public.risk_scores enable row level security;
alter table public.allowed_input_apps enable row level security;
-- Nobody reads what was noticed about themselves.
create policy anomaly_flags_read on public.anomaly_flags for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('monitoring.view'))
    and person_id = any ((select app.my_person_ids())::uuid[]) and person_id <> (select app.my_user_id()));
create policy risk_scores_read on public.risk_scores for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('monitoring.view'))
    and person_id = any ((select app.my_person_ids())::uuid[]) and person_id <> (select app.my_user_id()));
create policy allowed_input_apps_read on public.allowed_input_apps for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('monitoring.view')));
grant select on public.anomaly_flags, public.risk_scores, public.allowed_input_apps to authenticated;

insert into app.alert_types (type, place, send_to, delivery, name, can_be_silenced)
  values ('possible_other_user', 8, '{manager,admin}', 'instant', 'Possible other user', false);

------------------------------------------------------------------------------------------------------------ 2. the risk score

create function app.is_allowed_input(flag public.anomaly_flags) returns boolean
language sql stable set search_path = '' as $$
  select flag.kind = 'steady_input' and exists (select from public.allowed_input_apps a
    where a.entity_id = flag.entity_id and lower(a.name) = lower(flag.app));
$$;

/* Each kind counts once, however often it was noticed in the last 7 days. */
create function app.count_risk(people uuid[]) returns void
language plpgsql set search_path = '' as $$
begin
  -- Two flags at the same moment: the second waits here, and then counts the first one too.
  insert into public.risk_scores (person_id, entity_id) select u.id, u.entity_id from public.users u where u.id = any (people) order by u.id
    on conflict do nothing;
  perform from public.risk_scores r where r.person_id = any (people) order by r.person_id for no key update;
  update public.risk_scores r set score = n.score, reasons = n.reasons, changes_on = n.changes_on from (
    select u.id, u.entity_id, coalesce(sum(k.weight), 0) as score, coalesce(array_agg(k.kind order by k.place) filter (where k.kind is not null), '{}') as reasons,
      min(k.last_day) + 7 as changes_on
    from public.users u
    left join lateral (
      select w.kind, w.weight, w.place, max(f.day) as last_day
      from (values ('steady_input', 35, 1), ('other_user', 30, 2), ('productivity', 15, 3), ('off_hours', 10, 4), ('new_app', 10, 5)) w (kind, weight, place)
      join public.anomaly_flags f on f.entity_id = u.entity_id and f.person_id = u.id and f.kind = w.kind
        and f.day > (now() at time zone coalesce(app.zone_of(u.id, null), 'Asia/Kolkata'))::date - 7
      where not app.is_allowed_input(f)
      group by w.kind, w.weight, w.place) k on true
    where u.id = any (people) group by u.id, u.entity_id) n
    where r.entity_id = n.entity_id and r.person_id = n.id
      and (r.score, r.reasons, r.changes_on) is distinct from (n.score::int, n.reasons, n.changes_on);
end $$;

create function app.risk_changed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    perform app.count_risk(array[new.person_id]);
  elsif tg_op = 'DELETE' then
    perform app.count_risk(array(select distinct g.person_id from gone g));
  else
    perform app.count_risk(array(select distinct m.person_id from made m));
  end if;
  return null;
end $$;
create trigger risk_made after insert on public.anomaly_flags referencing new table as made
  for each statement execute function app.risk_changed();
create trigger risk_gone after delete on public.anomaly_flags referencing old table as gone
  for each statement execute function app.risk_changed();

-- An app that was allowed can turn out to be another one.
create trigger risk_other after update of app on public.anomaly_flags for each row
  when (old.app is distinct from new.app) execute function app.risk_changed();

/* A flag that is 7 days old no longer counts. */
create function app.job_patterns() returns text
language sql set search_path = '' as $$
  -- No place is more than a day ahead of the database's clock.
  with soon as materialized (select r.person_id, r.changes_on from public.risk_scores r where r.changes_on <= current_date + 1)
  select app.count_risk(array(select s.person_id from soon s
    where s.changes_on <= (now() at time zone coalesce(app.zone_of(s.person_id, null), 'Asia/Kolkata'))::date order by s.changes_on limit 2000));
  select null::text;
$$;
insert into app.jobs (name) values ('patterns');

------------------------------------------------------------------------------------------------------- 3. input that is too regular

/* Parts of the names of programs that move the mouse or click by themselves. The program on the PC has the same list. */
create function app.input_tools() returns text[]
language sql immutable set search_path = '' as $$
  select '{auto click,auto mouse,autoclick,caffeine,dwell click,jiggle,mouse mover,mousemover,move mouse,stay awake,wiggle}'::text[];
$$;

/* What a PC says of input that came at the same pace for 30 minutes or more. The answer names what can't be true. */
create function app.save_steady(pc public.pcs, logs jsonb) returns uuid[]
language plpgsql set search_path = '' as $$
declare
  list constant jsonb := coalesce(nullif(logs -> 'steadyInput', 'null'), '[]');
  refused uuid[] := '{}';
  item jsonb;
  since timestamptz;
  until timestamptz;
  gap numeric;
  what text;
  whose uuid;
begin
  perform app.check_list(list, 50, true);
  for item in select e from jsonb_array_elements(list) e loop
    since := app.moment(item, 'from');
    until := app.end_of(item);
    gap := case when jsonb_typeof(item -> 'gap') = 'number' then (item ->> 'gap')::numeric end;
    what := coalesce(app.short_text(item, 'tool'), app.short_text(item, 'app'));
    whose := null;
    if until - since between interval '30 minutes' and interval '1 day' and since > now() - interval '10 days'
      -- Moves less than a second apart are one move, as a hand makes them.
      and gap <= 600 and gap >= (case item ->> 'input' when 'moves' then 1 when 'clicks' then 0.1 end)
    then
      select c.person_id into whose from app.credit(pc.id, item ->> 'account', since) c
        where c.person_id is not null and c.location_id is not null
          and not app.is_private(pc.id, pc.entity_id, since)
          and not exists (select from public.private_time t where t.entity_id = pc.entity_id and t.pc_id = pc.id
            and t.started_at < until and coalesce(t.ended_at > since, true))
          and not exists (select from public.activity_minutes m where m.entity_id = pc.entity_id and m.pc_id = pc.id
            and m.minute_at >= since and m.minute_at < until and (m.keys > 0 or m.state = 'private') and m.minute_at + interval '1 minute' <= until)
          -- A PC has one mouse.
          and not exists (select from public.anomaly_flags f where f.entity_id = pc.entity_id and f.pc_id = pc.id and f.kind = 'steady_input'
            and f.mark <> ((item ->> 'id')::uuid)::text and f.started_at < until and f.ended_at > since);
    end if;
    if whose is null then
      refused := refused || (item ->> 'id')::uuid;
      continue;
    end if;
    insert into public.anomaly_flags as f (entity_id, person_id, pc_id, kind, day, mark, started_at, ended_at, app, detail)
      values (pc.entity_id, whose, pc.id, 'steady_input',
        (since at time zone coalesce(app.zone_of(whose, pc.id), 'Asia/Kolkata'))::date, (item ->> 'id')::uuid::text, since, until, what,
        jsonb_strip_nulls(jsonb_build_object('gap', round(gap, 1), 'minutes', floor(extract(epoch from until - since) / 60),
          'input', item ->> 'input', 'app', app.short_text(item, 'app'), 'tool', app.short_text(item, 'tool'))))
      on conflict (entity_id, person_id, day, kind, mark) do update set ended_at = excluded.ended_at, app = excluded.app, detail = excluded.detail
        where excluded.ended_at > f.ended_at;
    -- What a program does says nothing about who works there, so the day is looked at once more.
    perform app.note_days(pc, whose, since, until);
  end loop;
  return refused;
end $$;

------------------------------------------------------------------------------------------------------- 4. what a day tells

create function app.flag(d public.daily_summaries, kind text, mark text, pc uuid, since timestamptz, app text, facts jsonb) returns void
language sql set search_path = '' as $$
  insert into public.anomaly_flags as f (entity_id, person_id, pc_id, kind, day, mark, started_at, app, detail)
    values (d.entity_id, d.person_id, pc, flag.kind, d.day, flag.mark, since, flag.app, facts)
    on conflict (entity_id, person_id, day, kind, mark) do update
      set pc_id = excluded.pc_id, started_at = excluded.started_at, detail = excluded.detail
      where (f.pc_id, f.started_at, f.detail) is distinct from (excluded.pc_id, excluded.started_at, excluded.detail);
$$;
/* The flags of a kind on a day that turned out not to be so. */
create function app.unflag(d public.daily_summaries, kind text, still text[] default '{}') returns void
language sql set search_path = '' as $$
  delete from public.anomaly_flags f where f.entity_id = d.entity_id and f.person_id = d.person_id and f.day = d.day
    and f.kind = unflag.kind and f.mark <> all (still);
$$;

/* What is usual for someone, from the 30 days before. Nothing for whoever started less than 30 days ago or was rarely there. */
create type app.usual as (typing numeric, clicks numeric, from_minute int, to_minute int);
create function app.usual_of(d public.daily_summaries) returns app.usual
language plpgsql stable set search_path = '' as $$
declare
  usual app.usual;
begin
  if exists (select from public.daily_summaries e where e.entity_id = d.entity_id and e.person_id = d.person_id
    and e.day <= d.day - 30 and e.worked_min > 0)
  then
    select case when sum(e.typing_min) >= 60 then sum(e.typing_keys) / 5.0 / sum(e.typing_min) end,
        case when sum(e.mouse_min) >= 60 then sum(e.clicks)::numeric / sum(e.mouse_min) end,
        percentile_disc(0.1) within group (order by m.starts), percentile_disc(0.9) within group (order by m.ends)
      into usual
      from public.daily_summaries e
      cross join lateral (select (extract(epoch from (e.first_at at time zone d.time_zone) - e.day) / 60)::int as starts,
        (extract(epoch from (e.last_at at time zone d.time_zone) - e.day) / 60)::int as ends) m
      where e.entity_id = d.entity_id and e.person_id = d.person_id and e.day between d.day - 30 and d.day - 1 and e.worked_min > 0
      having count(*) >= 10;
  end if;
  return usual;
end $$;

/* The first time on a day that someone typed or clicked quite unlike themselves for so many minutes: over 1.75 times what is usual, or
   under half of it, in each third of them, so that one short burst is not enough. Too little counts only when they were at it nearly
   all the time: who reads clicks little. What a program clicks by itself is left out. */
create function app.first_unlike(d public.daily_summaries, usual app.usual, most int) returns table (until timestamptz, pc_id uuid, facts jsonb)
language plpgsql stable set search_path = '' as $$
declare
  third constant interval := (most / 3) * interval '1 minute';
  whole constant interval := (most - 1) * interval '1 minute';
  enough constant int := ceil(most / 9.0);
  nearly_all constant int := ceil(most / 3 * 0.8);
  typing constant numeric := usual.typing * 5;
  clicks constant numeric := usual.clicks;
begin
  if usual.typing is null and usual.clicks is null then
    return;
  end if;
  return query
    with m as (
      select a.pc_id, a.minute_at, case when a.keys >= 10 then a.keys end as keys, case when a.mouse_active then a.clicks end as clicks
      from public.activity_minutes a where a.entity_id = d.entity_id and a.person_id = d.person_id
        and a.minute_at >= d.day_from and a.minute_at < d.day_to and a.state = 'active'
        and not exists (select from public.anomaly_flags f where f.entity_id = a.entity_id and f.pc_id = a.pc_id and f.kind = 'steady_input'
          and f.started_at < a.minute_at + interval '1 minute' and f.ended_at > a.minute_at)
    ),
    w as (
      select m.pc_id, m.minute_at, min(m.minute_at) over every as since,
        sum(m.keys) over early as k1, count(m.keys) over early as n1, sum(m.keys) over middle as k2, count(m.keys) over middle as n2,
        sum(m.keys) over late as k3, count(m.keys) over late as n3,
        sum(m.clicks) over early as c1, count(m.clicks) over early as p1, sum(m.clicks) over middle as c2, count(m.clicks) over middle as p2,
        sum(m.clicks) over late as c3, count(m.clicks) over late as p3
      from m window every as (partition by m.pc_id order by m.minute_at range between whole preceding and current row),
        early as (partition by m.pc_id order by m.minute_at range between whole preceding and 2 * third preceding),
        middle as (partition by m.pc_id order by m.minute_at range between 2 * third - interval '1 minute' preceding and third preceding),
        late as (partition by m.pc_id order by m.minute_at range between third - interval '1 minute' preceding and current row)
    ),
    seen as (
      select w.*,
        least(w.n1, w.n2, w.n3) >= enough and w.k1 > 1.75 * typing * w.n1 and w.k2 > 1.75 * typing * w.n2 and w.k3 > 1.75 * typing * w.n3
          or least(w.n1, w.n2, w.n3) >= nearly_all and w.k1 < 0.5 * typing * w.n1 and w.k2 < 0.5 * typing * w.n2 and w.k3 < 0.5 * typing * w.n3
          as types,
        least(w.p1, w.p2, w.p3) >= enough and w.c1 > 1.75 * clicks * w.p1 and w.c2 > 1.75 * clicks * w.p2 and w.c3 > 1.75 * clicks * w.p3
          or least(w.p1, w.p2, w.p3) >= nearly_all and least(w.c1, w.c2, w.c3) > 0
            and w.c1 < 0.5 * clicks * w.p1 and w.c2 < 0.5 * clicks * w.p2 and w.c3 < 0.5 * clicks * w.p3 as clicked
      from w where w.since = w.minute_at - whole
    )
    select s.minute_at + interval '1 minute', s.pc_id, jsonb_strip_nulls(jsonb_build_object(
        'typing', case when s.types then round((s.k1 + s.k2 + s.k3) / 5.0 / (s.n1 + s.n2 + s.n3)) end,
        'usual_typing', case when s.types then round(usual.typing) end,
        'clicks', case when s.clicked then round((s.c1 + s.c2 + s.c3)::numeric / (s.p1 + s.p2 + s.p3)) end,
        'usual_clicks', case when s.clicked then round(usual.clicks) end))
      from seen s where s.types or s.clicked order by s.minute_at limit 1;
end $$;

/* Over 2 hours of work outside the hours in which someone usually works, and outside their shift. */
create function app.odd_hours(d public.daily_summaries, usual app.usual) returns table (until timestamptz, pc_id uuid, facts jsonb)
language sql stable set search_path = '' as $$
  with odd as (
    select m.minute_at, m.pc_id, row_number() over (order by m.minute_at) as place
    from app.minutes_of(d.entity_id, d.person_id, null, tstzrange(d.day_from, d.day_to)) m
    where m.state = 'active' and not coalesce(m.minute_at >= d.shift_from and m.minute_at < d.shift_to, false)
      and not extract(epoch from (m.minute_at at time zone d.time_zone) - d.day) / 60 between usual.from_minute and usual.to_minute - 1
  )
  select max(o.minute_at) filter (where o.place = 121) + interval '1 minute', (array_agg(o.pc_id) filter (where o.place = 121))[1],
    jsonb_build_object('minutes', count(*), 'from', min(o.minute_at), 'to', max(o.minute_at) + interval '1 minute',
      'usual_from', to_char(time '00:00' + usual.from_minute * interval '1 minute', 'HH24:MI'),
      'usual_to', to_char(time '00:00' + usual.to_minute * interval '1 minute', 'HH24:MI'))
  from odd o having count(*) > 120;
$$;

/* Only on a PC where one knows who works: what a Shared PC sends has no person. */
create function app.note_other_user(d public.daily_summaries) returns void
language plpgsql set search_path = '' as $$
declare
  usual constant app.usual := app.usual_of(d);
  input record;
  hours record;
  facts jsonb;
  since timestamptz;
  pc uuid;
  rule public.rules;
  theirs record;
begin
  if usual.from_minute is not null then
    select * into input from app.first_unlike(d, usual, 30);
    select * into hours from app.odd_hours(d, usual);
  else
    select null::timestamptz as until, null::uuid as pc_id, null::jsonb as facts into input;
    hours := input;
  end if;
  since := least(input.until, hours.until);
  if since is null then
    perform app.unflag(d, 'other_user');
    perform app.forget_alert(d.entity_id, d.person_id, d.day, 'possible_other_user');
  else
    facts := coalesce(input.facts, '{}') || coalesce(hours.facts, '{}');
    pc := case when input.until = since then input.pc_id else hours.pc_id end;
    perform app.flag(d, 'other_user', '', pc, since, null, facts);
    insert into public.alerts (entity_id, pc_id, person_id, type, day, fired_at, detail)
      values (d.entity_id, pc, d.person_id, 'possible_other_user', d.day, since, facts)
      on conflict (entity_id, person_id, day, type) where day is not null
      do update set detail = excluded.detail where alerts.detail is distinct from excluded.detail;
  end if;
  for rule in select r.* from public.rules r where r.entity_id = d.entity_id and r.type = 'pattern' and r.deleted_at is null
      and app.rule_state(r) = 'active' order by r.sequence loop
    theirs := null;
    if usual.from_minute is not null then
      -- In less than 10 minutes nobody's pace can be told.
      select * into theirs from app.first_unlike(d, usual, greatest((rule.trigger ->> 'minutes')::int, 10));
    end if;
    if theirs.until is null then
      perform app.forget_fires(array(select f.id from public.rule_fires f where f.rule_id = rule.id
        and f.once = concat_ws(' ', 'pattern', d.person_id, d.day)));
    else
      perform app.fire_day(rule, d, 'pattern', theirs.until, '{}');
    end if;
  end loop;
end $$;

/* 15 points under the average of 4 weeks, on each of the last 3 days on which someone worked for an hour or more. */
create function app.note_productivity(d public.daily_summaries) returns void
language plpgsql set search_path = '' as $$
declare
  days public.daily_summaries[];
  usual numeric;
  highest numeric;
  now_is numeric;
begin
  if d.worked_min >= 60 then
    days := array(select e from public.daily_summaries e where e.entity_id = d.entity_id and e.person_id = d.person_id and e.day <= d.day
      and e.day > d.day - 14 and e.worked_min >= 60 order by e.day desc limit 3);
    if cardinality(days) = 3 then
      select case when count(*) >= 10 then 100.0 * sum(e.productive_min) / sum(e.worked_min) end into usual from public.daily_summaries e
        where e.entity_id = d.entity_id and e.person_id = d.person_id and e.day < days[3].day and e.day >= days[3].day - 28 and e.worked_min >= 60;
      select max(100.0 * e.productive_min / e.worked_min), 100.0 * sum(e.productive_min) / sum(e.worked_min) into highest, now_is from unnest(days) e;
    end if;
  end if;
  if highest <= usual - 15 then
    perform app.flag(d, 'productivity', '', null, d.first_at, null, jsonb_build_object('points', round(usual - now_is), 'usual', round(usual)));
  else
    perform app.unflag(d, 'productivity');
  end if;
end $$;

/* Half an hour or more, over an hour before or after someone's working hours or on a day off. Staying a little longer is no news. */
create function app.note_off_hours(d public.daily_summaries) returns void
language plpgsql set search_path = '' as $$
declare
  hours tstzmultirange;
  odd record;
begin
  select range_agg(tstzrange((o.day + t.starts) at time zone d.time_zone - interval '1 hour',
      (o.day + t.ends + case when t.ends <= t.starts then interval '1 day' else '0' end) at time zone d.time_zone + interval '1 hour')) into hours
    from jsonb_array_elements(app.working_hours(d.person_id)) h
    cross join lateral (select (h ->> 'from')::time as starts, (h ->> 'to')::time as ends) t
    cross join (values (d.day - 1), (d.day), (d.day + 1)) o (day)
    where h -> 'days' @> to_jsonb(extract(isodow from o.day)::int);
  select min(m.minute_at) as since, count(*) as minutes, (array_agg(m.pc_id order by m.minute_at))[1] as pc_id into odd
    from app.minutes_of(d.entity_id, d.person_id, null, tstzrange(d.day_from, d.day_to)) m
    where m.state = 'active' and not coalesce(m.minute_at <@ hours, false)
      and not coalesce(m.minute_at >= d.shift_from - interval '1 hour' and m.minute_at < d.shift_to + interval '1 hour', false);
  if odd.minutes >= 30 then
    perform app.flag(d, 'off_hours', '', odd.pc_id, odd.since, null, jsonb_build_object('at', odd.since, 'minutes', odd.minutes));
  else
    perform app.unflag(d, 'off_hours');
  end if;
end $$;

/* What a list calls unproductive and someone never used before. In the first days everything is new. */
create function app.note_apps(d public.daily_summaries) returns void
language plpgsql set search_path = '' as $$
declare
  one record;
  still text[] := '{}';
begin
  if (select count(*) from (select from public.daily_summaries e where e.entity_id = d.entity_id and e.person_id = d.person_id
      and e.day < d.day and e.worked_min > 0 limit 5) known) = 5
  then
    for one in
      select s.id, s.name from unnest(d.apps, d.app_min) a (id, minutes)
      join app.apps_seen s on s.id = a.id
      join app.judge_ids(d.entity_id, d.team_ids, d.apps) j on j.id = a.id and j.verdict = 'unproductive'
      where a.minutes >= 5 and not exists (select from public.daily_summaries e where e.entity_id = d.entity_id and e.person_id = d.person_id
        and e.day < d.day and e.apps @> array[a.id])
      order by a.minutes desc, s.id limit 10
    loop
      still := still || one.id::text;
      perform app.flag(d, 'new_app', one.id::text, null, d.first_at, one.name, jsonb_build_object('app', one.name));
      -- A PC that was offline can tell later that an earlier day was the first.
      delete from public.anomaly_flags f where f.entity_id = d.entity_id and f.person_id = d.person_id and f.kind = 'new_app'
        and f.mark = one.id::text and f.day > d.day;
    end loop;
  end if;
  perform app.unflag(d, 'new_app', still);
  still := '{}';
  for one in
    select s.id, s.name, a.minutes from unnest(d.apps, d.app_min) a (id, minutes) join app.apps_seen s on s.id = a.id
    where s.kind = 'app' and exists (select from unnest(app.input_tools()) t (part) where strpos(lower(s.name), t.part) > 0)
  loop
    still := still || ('app ' || one.id);
    perform app.flag(d, 'steady_input', 'app ' || one.id, null, d.first_at, one.name, jsonb_build_object('app', one.name, 'minutes', one.minutes));
  end loop;
  delete from public.anomaly_flags f where f.entity_id = d.entity_id and f.person_id = d.person_id and f.day = d.day
    and f.kind = 'steady_input' and f.mark like 'app %' and f.mark <> all (still);
end $$;

create function app.flag_day() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Minutes that came later can hold keys, and then it was no jiggler.
  delete from public.anomaly_flags f where f.entity_id = new.entity_id and f.person_id = new.person_id and f.kind = 'steady_input'
    and f.day between new.day - 1 and new.day + 1 and f.started_at >= new.day_from and f.started_at < new.day_to and f.ended_at is not null
    and exists (select from public.activity_minutes m where m.entity_id = f.entity_id and m.pc_id = f.pc_id and m.minute_at >= f.started_at
      and m.minute_at + interval '1 minute' <= f.ended_at and m.keys > 0);
  perform app.note_other_user(new);
  -- The rest is about a whole day, so it waits until the day is closed.
  if new.state <> 'partial' then
    perform app.note_productivity(new);
    perform app.note_off_hours(new);
    perform app.note_apps(new);
    -- An earlier day that comes late changes what was so on the days after it.
    perform app.note_productivity(e) from public.daily_summaries e where e.entity_id = new.entity_id and e.person_id = new.person_id
      and e.day > new.day and e.day > current_date - 9 and e.state <> 'partial';
  end if;
  return null;
end $$;
create trigger flag_day after insert on public.daily_summaries for each row
  when (new.person_id is not null and new.day_from is not null) execute function app.flag_day();

/* A list of productive apps changed, and the days were judged again. Flags that no longer count stay as they are. */
create function app.flag_day_again() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.day > current_date - 9 then
    perform app.note_productivity(new);
    perform app.note_apps(new);
  end if;
  return null;
end $$;
create trigger flag_day_again after update of productive_min, unproductive_min on public.daily_summaries for each row
  when (new.person_id is not null and new.day_from is not null and new.state <> 'partial'
    and (old.productive_min, old.unproductive_min) is distinct from (new.productive_min, new.unproductive_min))
  execute function app.flag_day_again();

------------------------------------------------------------------------------------------------------------- 5. the page

/* People who are no longer monitored are in no list of Monitor. */
create function app.my_flags(me public.users) returns setof public.anomaly_flags
language sql stable set search_path = '' as $$
  select f.* from public.anomaly_flags f join public.users u on u.id = f.person_id and u.is_monitored and u.status <> 'deactivated'
  where f.entity_id = me.entity_id and f.person_id = any ((select app.my_person_ids())::uuid[]) and f.person_id <> me.id
    and f.day > app.my_day(me) - 7;
$$;

create function public.insights_page(page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  me constant public.users := app.need_right('monitoring.view');
  mine constant uuid[] := app.my_person_ids();
  allows constant boolean := app.can('rules.manage');
begin
  return (
    with noticed as materialized (
      select f.*, case when f.kind in ('steady_input', 'other_user') then f.kind else 'other' end as panel,
        row_number() over (partition by f.kind, f.person_id, f.mark order by f.day desc) as again,
        count(*) over (partition by f.kind, f.person_id, f.mark) as days
      from app.my_flags(me) f where not app.is_allowed_input(f)
    ),
    -- The same thing on several days is one line.
    flags as materialized (
      select n.*, row_number() over (partition by n.panel order by n.day desc, n.started_at desc, n.id) as place from noticed n where n.again = 1
    ),
    people as materialized (
      select u.id, app.full_name(u) as name, u.user_number, u.title, coalesce(r.score, 0) as score, coalesce(r.reasons, '{}') as reasons,
        row_number() over (order by coalesce(r.score, 0) desc, lower(app.full_name(u)), u.user_number) as place
      from public.users u left join public.risk_scores r on r.entity_id = u.entity_id and r.person_id = u.id
      where u.entity_id = me.entity_id and u.id = any (mine) and u.id <> me.id and u.is_monitored and u.status <> 'deactivated'
    )
    select jsonb_build_object('may_allow', allows, 'totals', (select jsonb_object_agg(k.panel, (select count(*) from flags f where f.panel = k.panel))
        from unnest('{steady_input,other_user,other}'::text[]) k (panel)), 'found', (select count(*) from people),
      'flags', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'day', f.day, 'days', f.days, 'at', f.started_at, 'who', app.full_name(u),
          'number', u.user_number, 'pc', p.number, 'app', f.app, 'detail', f.detail,
          'zone', coalesce(app.zone_of(f.person_id, f.pc_id), 'Asia/Kolkata')) order by f.day desc, f.started_at desc, f.id), '[]')
        from flags f join public.users u on u.id = f.person_id left join public.pcs p on p.id = f.pc_id where f.place <= 20),
      'people', (select coalesce(jsonb_agg(jsonb_build_object('number', e.user_number, 'name', e.name, 'title', e.title, 'score', e.score,
          'reasons', e.reasons) order by e.place), '[]') from people e
        where e.place > (greatest(page, 1)::bigint - 1) * 50 and e.place <= greatest(page, 1)::bigint * 50),
      'allowed', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name) order by lower(a.name)), '[]')
        from public.allowed_input_apps a where allows and a.entity_id = me.entity_id)));
end $$;

/* An accessibility tool: what it does by itself is no flag from now on, nor what it did. */
create function public.input_app_allow(flag uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.manage');
  it public.anomaly_flags;
  made public.allowed_input_apps;
begin
  perform app.need_right('monitoring.view');
  select f.* into it from app.my_flags(me) f where f.id = flag and f.kind = 'steady_input' and f.app is not null;
  if it.id is null then
    raise exception 'not_found';
  end if;
  insert into public.allowed_input_apps (entity_id, name, allowed_by) values (me.entity_id, it.app, me.id)
    on conflict (entity_id, lower(name)) do nothing returning * into made;
  if made.id is null then
    select a.* into made from public.allowed_input_apps a where a.entity_id = me.entity_id and lower(a.name) = lower(it.app);
  else
    perform app.input_app_changed(me, made, 'App allowed');
  end if;
  return jsonb_build_object('id', made.id, 'name', made.name);
end $$;

create function public.input_app_disallow(id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.manage');
  gone public.allowed_input_apps;
begin
  delete from public.allowed_input_apps a where a.id = input_app_disallow.id and a.entity_id = me.entity_id returning * into gone;
  if gone.id is not null then
    perform app.input_app_changed(me, gone, 'App no longer allowed');
  end if;
end $$;

create function app.input_app_changed(me public.users, tool public.allowed_input_apps, what text) returns void
language plpgsql set search_path = '' as $$
begin
  perform app.write_audit(me.entity_id, me.id, what, 'app', null, null, null, tool.name);
  perform app.count_risk(array(select distinct f.person_id from public.anomaly_flags f where f.entity_id = me.entity_id
    and f.kind = 'steady_input' and lower(f.app) = lower(tool.name) and f.day > current_date - 9));
end $$;

revoke execute on function public.insights_page(int), public.input_app_allow(uuid), public.input_app_disallow(uuid) from public, anon;
grant execute on function public.insights_page(int), public.input_app_allow(uuid), public.input_app_disallow(uuid) to authenticated;

--------------------------------------------------------------------------------------- 6. where the rest of the site hears of it

/* Whoever is taken for somebody else isn't told so: it says how they usually type, and somebody else may be reading it. */
create function app.is_told(type text) returns boolean
language sql immutable set search_path = '' as $$
  select is_told.type <> 'possible_other_user';
$$;

create or replace function app.tell_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  own_event constant boolean := (select t.message <> 'alert.raised' from app.alert_types t where t.type = new.type);
  facts constant jsonb := app.alert_facts(new);
  one record;
begin
  if new.type = 'rule' then
    perform app.tell_rule(new);
    return null;
  end if;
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
  if new.person_id is not null and app.is_told(new.type) and app.has_my_day(new.person_id) then
    perform app.notify(new.person_id, 'my_alert', facts, '/me-alerts', true);
  end if;
  return null;
exception when others then
  -- The alert and what a PC sent with it stay. The database's log says what went wrong.
  raise warning 'Telling about alert % failed: % %', new.id, sqlstate, sqlerrm;
  return null;
end $$;

create or replace function public.my_alerts(page int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  on_a_page constant int := 50;
begin
  if not coalesce(app.has_my_day(me), false) then
    raise exception 'forbidden';
  end if;
  return (
    with mine as materialized (select a.* from public.alerts a where a.entity_id = app.my_entity_id() and a.person_id = me
      and app.is_told(a.type))
    select jsonb_build_object('found', (select count(*) from mine), 'alerts', (
      select coalesce(jsonb_agg((app.alert_facts(m) - 'who') || jsonb_build_object('id', m.id, 'state', m.state, 'dispute', (
          select jsonb_build_object('comment', d.comment, 'state', d.state) from public.alert_disputes d
          where d.entity_id = m.entity_id and d.alert_id = m.id)) order by m.fired_at desc, m.id), '[]')
      from (select * from mine order by fired_at desc, id limit on_a_page offset (greatest(coalesce(page, 1), 1)::bigint - 1) * on_a_page) m)));
end $$;

create or replace function public.alert_counts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
begin
  return jsonb_build_object(
    'new', case when app.can('alerts.view') then (select count(*) from app.alerts_i_see a where a.state = 'new') end,
    'mine', case when app.has_my_day(me) then (select count(*) from public.alerts a
      where a.entity_id = app.my_entity_id() and a.person_id = me and a.state = 'new' and app.is_told(a.type)) end);
end $$;

create or replace function app.alert_commands(pc public.pcs) returns jsonb
language plpgsql set search_path = '' as $$
declare
  reader constant uuid := case when app.may_record(pc) then app.shown_to(pc, app.account_in(pc), now()) end;
begin
  if reader is null then
    return '[]';
  end if;
  -- An array, because a list of rows could be worked out more than once, with five others each time.
  update public.alerts a set shown_at = now() where a.id = any (array(
    select n.id from public.alerts n where n.entity_id = pc.entity_id and n.person_id = reader and n.state = 'new'
      -- The window of a removal says itself that it was reported, and a rule says itself whether the person is told.
      and n.type not in ('uninstall', 'rule') and app.is_told(n.type) and n.created_at > now() - interval '1 day' and n.shown_at is null
      and not exists (select from public.alerts s where s.entity_id = pc.entity_id and s.person_id = reader and s.state = 'new'
        and s.created_at > now() - interval '1 day' and s.shown_at > now() - interval '10 minutes')
    order by n.fired_at desc, n.id limit 5 for no key update skip locked));
  return (select coalesce(jsonb_agg(app.alert_facts(a) || jsonb_build_object('name', 'alert', 'id', a.id, 'words', app.words_of(a.entity_id))
      order by a.fired_at, a.id), '[]')
    from public.alerts a where a.entity_id = pc.entity_id and a.person_id = reader and a.state = 'new'
      and a.created_at > now() - interval '1 day' and a.shown_at > now() - interval '10 minutes');
end $$;

create or replace function app.open_dispute(person public.users, alert uuid, comment text) returns void
language plpgsql set search_path = '' as $$
declare
  about public.alerts;
  said constant text := app.typed('comment', comment, 1, 500);
  approver uuid;
begin
  if not coalesce(app.has_my_day(person.id), false) then
    raise exception 'forbidden';
  end if;
  select a.* into about from public.alerts a where a.entity_id = person.entity_id and a.id = alert and a.person_id = person.id and app.is_told(a.type)
    for no key update;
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
  refused := refused || app.save_logs(pc, logs) || app.save_said(pc, logs) || app.save_fires(pc, logs)
    || app.save_steady(pc, logs);
  return jsonb_build_object('refused', refused, 'refused_minutes', refused_minutes);
end $$;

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
    when 'patterns' then last_done <= at - interval '1 hour'
    when 'day_close' then last_done <= at - interval '5 minutes'
    else last_done <= at end;
$$;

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
      ('clipboard_events', 'happened_at'), ('network_events', 'started_at'), ('idle_answers', 'started_at')) v (name, moment) loop
    execute format('delete from public.%1$I e where e.entity_id = $1 and e.pc_id = $2 and e.%2$I >= $3 and e.%2$I < $4 and e.%2$I <@ $5',
      log.name, log.moment) using pc.entity_id, pc.id, since, until, times;
  end loop;
  delete from public.anomaly_flags f where f.entity_id = pc.entity_id and f.pc_id = pc.id and f.kind = 'steady_input'
    and f.started_at < until and f.ended_at > since and tstzrange(f.started_at, f.ended_at) && times;
  -- That someone was in Private time for long is itself no secret, and says nothing of what they did.
  perform app.forget_fires(array(select f.id from public.rule_fires f join public.rules r on r.id = f.rule_id
    where f.entity_id = pc.entity_id and f.pc_id = pc.id and f.fired_at >= since and f.fired_at < until and f.fired_at <@ times
      and r.type in ('web', 'word', 'idle', 'hours', 'usb', 'signin', 'clip')));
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

/* Flags are kept as long as the activity that they are about. */
create or replace function app.captured_tables() returns table (kind text, name text, moment text, has_files boolean)
language sql immutable set search_path = '' as $$
  values ('screenshot', 'screenshots', 'taken_at', true), ('recording', 'recordings', 'asked_at', true),
    ('page', 'print_pages', null, true),
    ('activity', 'activity_minutes', 'minute_at', false), ('activity', 'app_usage', 'started_at', false),
    ('activity', 'daily_summaries', 'day', false), ('activity', 'idle_answers', 'started_at', false),
    ('activity', 'private_time', 'started_at', false), ('activity', 'pc_events', 'happened_at', false),
    ('activity', 'alerts', 'fired_at', false), ('activity', 'rule_fires', 'fired_at', false),
    ('activity', 'anomaly_flags', 'day', false),
    ('clipboard', 'clipboard_events', 'happened_at', false),
    ('log', 'usb_events', 'happened_at', false), ('log', 'scan_events', 'happened_at', false),
    ('log', 'network_events', 'started_at', false), ('log', 'failed_signins', 'happened_at', false),
    ('log', 'location_snapshots', 'happened_at', false), ('log', 'print_jobs', 'printed_at', false);
$$;
