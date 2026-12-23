-- M12: yesterday's summary (S01), working now (S02), one location (S15) and My Day (S41). They read what is there.

------------------------------------------------------------------------------------------------ a person's timeline

-- Each minute of a person's day with what it was: how the app or website in front longest is judged, or idle, a break,
-- Private time or locked. A break can pass with the PC off, so not all of it has minutes of its own.
create function app.timed_minutes(customer uuid, person uuid, day date, hours tstzrange, zone text, teams uuid[])
returns table (minute_at timestamptz, keys int, clicks int, pc_id uuid, hour int, slot int, kind text)
language plpgsql stable set search_path = '' as $$
begin
  return query with pieces as materialized (select * from app.apps_of(customer, person, null, hours)),
    names as (select distinct p.kind, p.name from pieces p),
    verdicts as materialized (
      select j.* from app.judge_names(customer, teams, (select array_agg(n.kind order by n.kind, n.name) from names n),
        (select array_agg(n.name order by n.kind, n.name) from names n)) j
    ),
    -- As in app.sum_day.
    front as (
      select distinct on (t.minute_at) t.minute_at, t.kind, t.name from (
        select p.minute_at, p.kind, lower(p.name) as same, min(p.name) as name, sum(p.seconds) as seconds
        from pieces p group by p.minute_at, p.kind, lower(p.name)) t
      order by t.minute_at, t.seconds desc, t.same
    ),
    judged as (select f.minute_at, v.verdict from front f join verdicts v on v.kind = f.kind and v.name = f.name),
    recorded as materialized (select m.* from app.minutes_of(customer, person, null, hours) m),
    rests as (select d.breaks from public.daily_summaries d
      where d.entity_id = customer and d.person_id = person and d.day = timed_minutes.day),
    minutes as (
      select m.minute_at, case when m.minute_at <@ (select r.breaks from rests r) then 'break' else m.state end as state,
        m.keys, m.clicks, m.pc_id
      from recorded m
      union all
      select g.at, 'break', 0, 0, null from rests r cross join unnest(r.breaks) b
        cross join generate_series(lower(b), upper(b) - interval '1 minute', interval '1 minute') g (at)
        where not exists (select from recorded m where m.minute_at = g.at)
    )
    select m.minute_at, m.keys, m.clicks, m.pc_id, extract(hour from m.minute_at at time zone zone)::int,
      extract(hour from m.minute_at at time zone zone)::int * 60
        + extract(minute from m.minute_at at time zone zone)::int / 10 * 10,
      case when m.state = 'active' then coalesce(j.verdict, 'neutral') else m.state end
    from minutes m left join judged j on j.minute_at = m.minute_at;
end $$;

-- A day in 144 letters, one for each 10 minutes from midnight on: the first letter of what most of it was, "x" for Private
-- time, and a dot for nothing.
create function app.day_marks(customer uuid, person uuid, day date) returns text
language plpgsql stable set search_path = '' as $$
declare
  frame constant record := app.frame_of(customer, person, null, day);
begin
  return (
    with timed as materialized (select t.slot, t.kind from app.timed_minutes(customer, person, day, frame.hours, frame.zone, frame.teams) t),
    slots as (
      select distinct on (k.slot) k.slot, k.kind from (
        select t.slot, t.kind, count(*) as minutes from timed t group by t.slot, t.kind) k
      order by k.slot, k.minutes desc,
        array_position(array['productive', 'neutral', 'unproductive', 'private', 'break', 'idle', 'locked'], k.kind)
    )
    select string_agg(coalesce(case s.kind when 'private' then 'x' else left(s.kind, 1) end, '.'), '' order by n.slot)
    from generate_series(0, 1430, 10) n (slot) left join slots s on s.slot = n.slot);
end $$;

-- The letters of a day that is over are kept with its figures. Fifty of them on a page would else take too long. A day that
-- is summed again gets a new row, and with it new letters.
alter table public.daily_summaries add column marks text check (marks ~ '^[pnuiblx.]{144}$');

create function app.keep_marks() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.daily_summaries d set marks = app.day_marks(new.entity_id, new.person_id, new.day) where d.id = new.id;
  return null;
end $$;
create trigger keep_marks after insert on public.daily_summaries
  for each row when (new.person_id is not null and new.state = 'complete' and new.day_from is not null)
  execute function app.keep_marks();

-- As before, but the minutes come from the function above.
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

------------------------------------------------------------------------------------------------ what people do now

-- What each of these people is doing now, as app.now_of says it.
create function app.states_of(customer uuid, people uuid[]) returns table (person_id uuid, state text)
language sql stable set search_path = '' as $$
  with used as materialized (
    select a.person_id as id, count(distinct p.id) as pcs,
      count(distinct p.id) filter (where p.last_seen_at > now() - interval '2 minutes') as online,
      count(distinct p.id) filter (where p.last_seen_at > now() - interval '2 minutes'
        and (p.ownership = 'company' or p.signed_in_account_id is not null)) as in_account
    from public.pc_assignments a join public.pcs p on p.id = a.pc_id
    where a.entity_id = customer and a.person_id = any (people) and a.ends_at is null group by a.person_id
  ),
  latest as materialized (
    select l.person_id as id, min(array_position(array['private', 'active', 'idle', 'locked'], l.state)) as place from (
      select distinct on (m.person_id, m.pc_id) m.person_id, m.state from public.activity_minutes m
      where m.entity_id = customer and m.person_id = any (people)
        and m.minute_at >= now() - interval '15 minutes' and m.minute_at <= now()
      order by m.person_id, m.pc_id, m.minute_at desc) l
    group by l.person_id
  )
  select e.id, case
    when u.id is null then 'no_pc'
    when u.online = 0 then 'offline'
    when u.in_account = 0 then 'not_in_account'
    when l.place = 1 then 'private'
    when l.place = 2 then 'working'
    when l.place is not null then 'idle'
    when exists (select from public.activity_minutes m where m.entity_id = customer and m.person_id = e.id
      and m.minute_at >= lower(app.hours_of(e.id, null, app.day_of(e.id, null, now()))) and m.minute_at <= now())
      then 'offline'
    else 'not_started' end
  from unnest(people) e (id) left join used u on u.id = e.id left join latest l on l.id = e.id;
$$;

-- One rule for one person and for many.
create or replace function app.now_of(person uuid) returns text
language sql stable set search_path = '' as $$
  select s.state from app.states_of((select u.entity_id from public.users u where u.id = person), array[person]) s;
$$;

------------------------------------------------------------------------------------------------ yesterday's summary

-- How a day went for everyone whom the person asking may see, or for those of them in one team: the figures at the top,
-- 50 people at a time with their timeline, those who worked most first, and who was late or missing. Without anyone who
-- worked it was a holiday, and there is no list.
create function public.summary_day(on_day date, in_team uuid default null, page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  me constant uuid := app.my_user_id();
  my_base constant text := (app.role_of(me)).base;
  mine constant uuid[] := app.my_person_ids();
  my_teams constant uuid[] := app.my_team_ids();
  -- What the task-vs-activity check left open that day. Nothing for someone who can't open that page.
  worker constant public.users := app.work_person(me);
  flags jsonb;
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  if worker.id is not null and app.can('checks.view') then
    with open_ones as materialized (
      select f.*, row_number() over (order by f.started_at, f.who, f.person_id, f.name) as place from app.found_on(worker, on_day) f
      where f.is_open and (in_team is null or (in_team = any (my_teams)
        and exists (select from public.team_members m where m.entity_id = customer and m.team_id = in_team and m.user_id = f.person_id)))
    )
    select jsonb_build_object('found', count(*), 'lines', coalesce(jsonb_agg(jsonb_build_object('id', o.line -> 'id', 'who', o.who, 'code', o.code,
        'app', o.name, 'minutes', o.line -> 'minutes', 'tier', o.line -> 'tier',
        'limit', case when o.line ->> 'tier' = 'not_allowed' then w.short_minutes else w.long_minutes end) order by o.place)
        filter (where o.place <= 20), '[]'))
      into flags from open_ones o
      left join lateral (select l.* from public.users u, public.tasks t, app.limits_for(u, t) l
        where o.place <= 20 and u.id = o.person_id and t.id = o.task_id) w on true;
  end if;
  return (
    with everyone as materialized (
      select u.id, trim(u.first_name || ' ' || u.last_name) as name, u.user_number, l.time_zone, d as figures,
        case
          when d.first_at is not null and d.is_late then 'late'
          when d.first_at is not null then case when d.is_late is null then 'worked' else 'on_time' end
          when d.private_min > 0 then 'private'
          when d.state = 'no_data' then 'no_data'
          when exists (select from public.pc_assignments a where a.entity_id = customer and a.person_id = u.id
            and a.starts_at < (on_day + 1)::timestamp at time zone l.time_zone
            and coalesce(a.ends_at > on_day::timestamp at time zone l.time_zone, true)) then 'missing'
          else 'no_pc' end as status,
        in_team is null or (in_team = any (my_teams)
          and exists (select from public.team_members m where m.entity_id = customer and m.team_id = in_team and m.user_id = u.id)) as is_asked
      from public.users u
      join public.locations l on l.id = u.home_location_id
      left join public.daily_summaries d on d.entity_id = customer and d.person_id = u.id and d.day = on_day
      where u.entity_id = customer and u.id = any (mine) and u.is_monitored and (u.status <> 'deactivated' or d.first_at is not null)
    ),
    seen as (select * from everyone e where e.is_asked),
    -- A day on which nobody at all had any time, such as a holiday. Nobody is called missing then.
    quiet as materialized (select not exists (select from everyone e where e.status in ('late', 'on_time', 'worked', 'private')) as is_quiet),
    totals as materialized (
      select count(*) as people, count(*) filter (where s.status in ('late', 'on_time', 'worked')) as worked,
        round(avg((s.figures).worked_min) filter (where s.status in ('late', 'on_time', 'worked'))) as average,
        round(avg(100.0 * (s.figures).productive_min / (s.figures).worked_min) filter (where (s.figures).worked_min > 0)) as productive,
        count(*) filter (where s.status = 'late') as late,
        count(*) filter (where s.status in ('late', 'missing', 'no_data')) as noted,
        count(*) filter (where s.status = 'no_data') as silent
      from seen s
    ),
    listed as (
      select s.*, row_number() over (order by (s.figures).worked_min desc nulls last, lower(s.name), s.user_number) as place from seen s
    ),
    noted as (
      select s.*, row_number() over (order by array_position(array['late', 'missing', 'no_data'], s.status), lower(s.name), s.user_number) as place
      from seen s where s.status in ('late', 'missing', 'no_data')
    )
    select jsonb_build_object(
      'teams', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name)), '[]')
        from public.teams t where t.entity_id = customer and t.id = any (my_teams)),
      'manages_no_team', my_base in ('manager', 'view_only')
        and not exists (select from public.teams t where t.entity_id = customer and t.manager_id = me),
      'people', t.people, 'worked', t.worked, 'average', t.average, 'productive', t.productive, 'late', t.late, 'noted', t.noted,
      'quiet', q.is_quiet, 'silent', t.silent, 'flags', flags,
      'rows', case when q.is_quiet then '[]' else (select coalesce(jsonb_agg(jsonb_build_object(
          'number', s.user_number, 'name', s.name, 'title', u.title, 'area', a.name, 'time_zone', s.time_zone,
          'status', s.status, 'day', app.day_figures(s.figures),
          'marks', case when (s.figures).day is not null then coalesce((s.figures).marks, app.day_marks(customer, s.id, on_day)) end) order by s.place), '[]')
        from listed s join public.users u on u.id = s.id join public.areas a on a.id = u.area_id
        where s.place > (greatest(page, 1)::bigint - 1) * 50 and s.place <= greatest(page, 1)::bigint * 50) end,
      'late_or_missing', case when q.is_quiet then '[]' else (select coalesce(jsonb_agg(jsonb_build_object(
          'number', s.user_number, 'name', s.name, 'time_zone', s.time_zone, 'status', s.status, 'first_at', (s.figures).first_at,
          'shift_from', (s.figures).shift_from, 'shift_to', (s.figures).shift_to,
          'last_seen_at', case when s.status = 'no_data' then (select max(p.last_seen_at) from app.pcs_of(s.id) p) end) order by s.place), '[]')
        from noted s where s.place <= 20) end)
    from totals t cross join quiet q);
end $$;

---------------------------------------------------------------------------------------------------------- working now

-- Who works, is idle or is away, one panel for each location, with its first 50 people. For more than 5,000 people, or when
-- one is asked for, it is one location at a time, 50 people a page.
create function public.now_board(in_location uuid default null, page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  mine constant uuid[] := app.my_person_ids();
  everyone uuid[];
  by_place boolean;
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  everyone := array(select u.id from public.users u
    where u.entity_id = customer and u.id = any (mine) and u.is_monitored and u.status <> 'deactivated');
  -- A location where the reader sees nobody is as if none was asked for.
  by_place := cardinality(everyone) > 5000
    or exists (select from public.users u where u.id = any (everyone) and u.home_location_id = in_location);
  return (
    with now_is as materialized (select * from app.states_of(customer, everyone)),
    people as materialized (
      select u.id, u.home_location_id as location_id, n.state,
        row_number() over (partition by u.home_location_id order by lower(u.first_name || ' ' || u.last_name), u.user_number) as place
      from public.users u join now_is n on n.person_id = u.id where u.id = any (everyone)
    ),
    places as materialized (
      select l.id, l.name, l.city, count(*) as total, count(*) filter (where p.state = 'working') as working,
        row_number() over (order by l.created_at, l.name) as turn
      from people p join public.locations l on l.id = p.location_id group by l.id
    ),
    shown as (
      select l.* from places l
      where not by_place or l.id = coalesce((select o.id from places o where o.id = in_location), (select o.id from places o where o.turn = 1))
    )
    select jsonb_build_object(
      'people', cardinality(everyone), 'by_place', by_place,
      'working', (select count(*) from now_is n where n.state = 'working'),
      'idle', (select count(*) from now_is n where n.state = 'idle'),
      'started', exists (select from now_is n where n.state in ('working', 'idle', 'private'))
        or exists (select from public.daily_summaries d where d.entity_id = customer and d.person_id = any (everyone)
          and d.day >= (now() at time zone 'UTC')::date - 1 and d.day_to > now() and d.first_at is not null),
      'choices', case when by_place then (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.turn), '[]')
        from places l) else '[]' end,
      'places', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'city', l.city, 'total', l.total,
          'working', l.working, 'people', (
            select coalesce(jsonb_agg(jsonb_build_object('number', u.user_number, 'name', trim(u.first_name || ' ' || u.last_name),
              'area', a.name, 'state', p.state, 'time_zone', z.time_zone, 'day', t.day, 'since', d.first_at, 'worked', d.worked_min) order by p.place), '[]')
            from people p cross join lateral (select app.day_of(p.id, null, now()) as day) t join public.users u on u.id = p.id join public.areas a on a.id = u.area_id
            join public.locations z on z.id = u.home_location_id
            left join public.daily_summaries d on d.entity_id = customer and d.person_id = p.id
              and d.day = t.day and d.first_at is not null
            where p.location_id = l.id and p.place > (case when by_place then greatest(page, 1)::bigint - 1 else 0 end) * 50
              and p.place <= (case when by_place then greatest(page, 1)::bigint else 1 end) * 50)) order by l.turn), '[]')
        from shown l)));
end $$;

-------------------------------------------------------------------------------------------------------- one location

-- The areas of a location that the person asking may see, or one of them, with 50 of its PCs at a time. Nothing for a place
-- that they don't see, and for one that doesn't exist.
create function public.place_page(in_location uuid, in_area uuid default null, page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  areas_seen constant uuid[] := app.my_area_ids();
  pcs_seen uuid[];
  place public.locations;
begin
  if not (app.can('monitoring.view') and app.can('pcs.view')) then
    raise exception 'forbidden';
  end if;
  pcs_seen := app.my_pc_ids();
  select l.* into place from public.locations l where l.entity_id = customer
    and l.id = coalesce(in_location, (select a.location_id from public.areas a where a.entity_id = customer and a.id = in_area));
  return (
    with pcs as materialized (
      select p.id, p.area_id, p.sequence from public.pcs p
      where p.entity_id = customer and p.location_id = place.id and p.id = any (pcs_seen) and p.removed_at is null
        and (in_area is null or p.area_id = in_area)
    ),
    areas as materialized (
      select a.id, a.name, row_number() over (order by a.created_at, a.name) as turn from public.areas a
      where a.entity_id = customer and a.location_id = place.id and (in_area is null or a.id = in_area)
        and ((a.is_active and a.id = any (areas_seen)) or exists (select from pcs p where p.area_id = a.id))
    ),
    listed as (
      select p.id, p.area_id, row_number() over (order by a.turn, p.sequence) as place from pcs p join areas a on a.id = p.area_id
    ),
    shown as (
      select * from listed f where f.place > (greatest(page, 1)::bigint - 1) * 50 and f.place <= greatest(page, 1)::bigint * 50
    )
    select jsonb_build_object('id', place.id, 'name', place.name, 'city', place.city, 'address', place.address,
      'area', case when in_area is not null then (select a.name from areas a) end,
      'time_zone', place.time_zone, 'found', (select count(*) from pcs),
      'areas', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name,
          'count', (select count(*) from pcs p where p.area_id = a.id),
          'pcs', (select coalesce(jsonb_agg(app.pc_card(p, people) order by s.place), '[]')
            from shown s join public.pcs p on p.id = s.id where s.area_id = a.id)) order by a.turn), '[]')
        from areas a
        -- An area without PCs stands on the first page.
        where exists (select from shown s where s.area_id = a.id)
          or (greatest(page, 1) = 1 and not exists (select from pcs p where p.area_id = a.id))))
    where exists (select from areas));
end $$;

-- The locations and areas for the menu, with how many PCs each has, and whether one of them is out of contact.
create function public.places_menu() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  areas_seen constant uuid[] := app.my_area_ids();
  pcs_seen uuid[];
begin
  if not (app.can('monitoring.view') and app.can('pcs.view')) then
    raise exception 'forbidden';
  end if;
  pcs_seen := app.my_pc_ids();
  return (
    with counted as materialized (
      select p.area_id, count(*) as pcs, bool_or(p.seat_state <> 'ok' or coalesce(p.last_seen_at < now() - interval '2 minutes', true)
          or (p.ownership = 'employee' and p.signed_in_account_id is null)) as some_off
      from public.pcs p where p.entity_id = customer and p.id = any (pcs_seen) and p.removed_at is null and p.area_id is not null
      group by p.area_id
    ),
    areas as (
      select a.id, a.location_id, a.name, a.created_at, coalesce(c.pcs, 0) as pcs, coalesce(c.some_off, false) as some_off
      from public.areas a left join counted c on c.area_id = a.id
      where a.entity_id = customer and ((a.is_active and a.id = any (areas_seen)) or c.pcs > 0)
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'pcs', a.pcs, 'areas', a.areas) order by l.created_at, l.name), '[]')
    from public.locations l
    join (select a.location_id, sum(a.pcs) as pcs, jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'pcs', a.pcs,
        'some_off', a.some_off) order by a.created_at, a.name) as areas from areas a group by a.location_id) a on a.location_id = l.id
    where l.entity_id = customer and l.is_active);
end $$;

------------------------------------------------------------------------------------------------------------- My Day

-- My Day is for people in Interactive mode who are monitored. The mode is chosen for a role, and can differ for a person.
create function app.has_my_day(person uuid) returns boolean
language sql stable set search_path = '' as $$
  select u.is_monitored and app.mode_of(u.id) = 'interactive' from public.users u where u.id = person;
$$;

-- As before, and whether they have a page about their own day.
create or replace function public.me() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
begin
  if me is not null then
    perform app.session_used(app.my_session());
  end if;
  return (
    select jsonb_build_object(
      'id', u.id, 'user_number', u.user_number, 'name', trim(u.first_name || ' ' || u.last_name),
      'shown_as', coalesce(u.preferred_name, u.first_name), 'employee_id', u.employee_id,
      'username', l.username, 'email', l.email, 'mobile', u.mobile,
      'role', r.name, 'super_admin', r.base = 'super_admin', 'reports_to', trim(m.first_name || ' ' || m.last_name),
      'location', place.name, 'area', a.name, 'time_zone', place.time_zone,
      'company', e.short_name, 'org_id', e.org_id,
      -- The day two-factor starts, for someone who still has to set it up.
      'two_factor_by', case when r.two_factor = 'mandatory' and r.two_factor_from > now()
        and app.usable_method(u.id, r) is null then r.two_factor_from end,
      -- Their own code for a handover is still missing.
      'handover', exists (
        select from app.open_handover(u.id) h
        where (case when u.id = h.from_user_id then h.from_confirmed_at else h.to_confirmed_at end) is null
          and h.id is not null),
      'my_day', app.has_my_day(u.id),
      -- Nobody stands above a Super Admin who loses their phone.
      'no_backup_codes', r.base = 'super_admin' and app.method_of(u.id) is not null and not exists (
        select from public.backup_codes where user_id = u.id and used_at is null),
      'rights', case when r.base = 'super_admin'
        then (select jsonb_agg(p.key order by p.key) from app.permissions p)
        else (select coalesce(jsonb_agg(p.permission order by p.permission), '[]') from public.role_permissions p
          where p.entity_id = u.entity_id and p.role_id = r.id) end)
    from public.users u
    join public.user_logins l on l.user_id = u.id
    join public.entities e on e.id = u.entity_id
    join public.roles r on r.id = u.role_id
    join public.locations place on place.id = u.home_location_id
    join public.areas a on a.id = u.area_id
    left join public.users m on m.id = u.reporting_manager_id
    where u.id = me);
end $$;

-- The caller's own today and the 7 days before it. Six figures and nothing else: no screenshots, apps, websites, typing
-- speed or live view. Idle is what lies outside breaks, because both stand beside each other.
create function public.my_day() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  customer constant uuid := app.my_entity_id();
  today date;
begin
  if me is null then
    raise exception 'forbidden';
  end if;
  if not app.has_my_day(me) then
    return null;
  end if;
  today := app.day_of(me, null, now());
  return (
    with days as (
      select n.day::date as day, case when d.state <> 'no_data' then jsonb_build_object('first_at', d.first_at, 'last_at', d.last_at,
        'worked', d.worked_min, 'break', d.break_min, 'productive', d.productive_min,
        'idle', case when not d.idle_discarded then (select count(*) from app.minutes_of(customer, me, null, tstzrange(d.day_from, d.day_to)) m
          where m.state = 'idle' and not m.minute_at <@ d.breaks) end) end as figures
      from generate_series(today - 7, today, interval '1 day') n (day)
      left join public.daily_summaries d on d.entity_id = customer and d.person_id = me and d.day = n.day::date
    )
    select jsonb_build_object('time_zone', app.zone_of(me, null), 'date', today,
      'today', (select d.figures from days d where d.day = today),
      'week', (select jsonb_agg(jsonb_build_object('day', d.day, 'figures', d.figures) order by d.day) from days d where d.day < today)));
end $$;

-- Where a person starts: people who monitor on yesterday's summary, others with Work on My Work, and the rest on their profile.
create function public.starts_at() returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
begin
  return case
    when me is null then null
    when app.role_may(app.role_of(me), 'monitoring.view') then 'monitor'
    when (app.work_person(me)).id is not null then 'work'
    else 'profile' end;
end $$;
-- The website that is live while this arrives still asks the older one.
comment on function public.starts_in_work() is 'Not used any more: public.starts_at() took its place.';

grant execute on function public.starts_at(), public.summary_day(date, uuid, int), public.now_board(uuid, int), public.place_page(uuid, uuid, int),
  public.places_menu(), public.my_day() to authenticated;
