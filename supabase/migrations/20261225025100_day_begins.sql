-- A person's day doesn't begin at midnight but in their free time, so what they do after midnight belongs to the evening
-- before. Three pages now hear at which minute the day began, and can show those hours at its end instead of its beginning.
-- Nothing else in these functions changes, except that a day of screenshots opens at its own first hour.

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
      'begins', app.minute_of((lower(hours) at time zone zone)::time), 'from_at', lower(hours), 'to_at', upper(hours),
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
      -- What they said they were doing while the PC was idle.
      'answers', (select coalesce(jsonb_agg(jsonb_build_object('from', i.started_at, 'to', i.ended_at, 'answer', i.answer, 'note', i.note)
          order by i.started_at, i.id), '[]')
        from public.idle_answers i where i.entity_id = customer and i.person_id = person.id and i.started_at >= lower(hours)
          and i.started_at < upper(hours)),
      -- As on the page of alerts: for those who read alerts, and nobody reads those about themselves.
      'alerts', case when app.can('alerts.view') and person.id <> app.my_user_id() then (
        -- Some alerts say themselves which day they are about. One about work until midnight is raised at 00:00 of the next.
        select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'type', a.type, 'rule', a.detail ->> 'rule') order by a.at, a.id), '[]')
        from (select x.*, greatest(least(x.fired_at, upper(hours) - interval '1 minute'), lower(hours)) as at
          from public.alerts x where x.entity_id = customer and x.person_id = person.id
            and case when x.day is null then x.fired_at >= lower(hours) and x.fired_at < upper(hours) else x.day = on_day end
          order by x.fired_at, x.id limit 200) a) end,
      'week', (select jsonb_agg(jsonb_build_object('day', g.day, 'worked', d.worked_min, 'productive', d.productive_min)
          order by g.day)
        from (select today.day - n as day from (select app.day_of(person.id, null, now()) as day) today,
          generate_series(1, 7) n) g
        left join public.daily_summaries d on d.entity_id = customer and d.person_id = person.id and d.day = g.day
          and d.state <> 'no_data')));
end $$;

create or replace function public.summary_day(on_day date, in_team uuid default null, page int default 1) returns jsonb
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
          'begins', coalesce(app.minute_of(((s.figures).day_from at time zone coalesce((s.figures).time_zone, s.time_zone))::time), 0),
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

create or replace function public.shots_day(who text, on_day date, hour int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  choices jsonb;
  chosen jsonb;
  person uuid;
  pc public.pcs;
  zone text;
  hours tstzrange;
  setting public.capture_settings;
  expired boolean;
  chosen_hour int := shots_day.hour;
  answer jsonb;
begin
  if not (app.can('monitoring.view') and app.can('screenshots.view')) then
    raise exception 'forbidden';
  end if;
  select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'id', c.id) order by c.rank, lower(c.name), c.key) into choices
  from (
    select 1 as rank, u.user_number as key, trim(u.first_name || ' ' || u.last_name) as name, u.id from public.users u
      where u.entity_id = customer and u.id = any (people)
        -- Someone who left isn't in the list, but their own page still leads here.
        and ((u.is_monitored and u.status <> 'deactivated') or u.user_number = who)
    union all
    select 2, p.number, p.number || ' · ' || p.windows_name, p.id from public.pcs p
      where p.entity_id = customer and ((p.person_id is null and p.pc_use is not null and p.area_id = any (places))
        -- It may have had another use, or stood elsewhere, on that day.
        or exists (select from public.screenshots s where s.entity_id = customer and s.pc_id = p.id and s.person_id is null
          and s.taken_at >= on_day - interval '1 day' and s.taken_at < on_day + interval '2 days'
          and s.area_id = any (places)))) c;
  if who is null then
    chosen := choices -> 0;
  else
    select c into chosen from jsonb_array_elements(choices) c where c ->> 'key' = who;
  end if;
  if chosen is null then
    -- Nobody to show, which is not the same as someone who can't be shown.
    return case when who is null then '{"choices": []}'::jsonb end;
  end if;

  select * into pc from public.pcs p where p.entity_id = customer and p.id = (chosen ->> 'id')::uuid;
  if pc.id is null then
    person := (chosen ->> 'id')::uuid;
    -- The settings can differ between a person's PCs. The one used last is the one that counts here.
    select * into pc from app.pcs_of(person) p order by p.last_seen_at desc nulls last, p.number limit 1;
  end if;
  zone := coalesce(app.zone_of(person, case when person is null then pc.id end), 'Asia/Kolkata');
  hours := app.hours_of(person, case when person is null then pc.id end, on_day);
  setting := app.capture_for(pc, person);
  expired := upper(hours) <= (select app.kept_from('screenshot'));

  with shots as materialized (
    select s.*, extract(hour from s.taken_at at time zone zone)::int as hour from (
      select * from public.screenshots a where person is not null and a.entity_id = customer and a.person_id = person
        and a.taken_at >= lower(hours) and a.taken_at < upper(hours)
      union all
      select * from public.screenshots a where person is null and a.entity_id = customer and a.pc_id = pc.id and a.person_id is null
        and a.area_id = any (places) and a.taken_at >= lower(hours) and a.taken_at < upper(hours)) s
    where s.taken_at > (select app.kept_from('screenshot')) and not app.is_private(s.pc_id, customer, s.taken_at)
  ),
  locked_minutes as (
    select m.pc_id, m.minute_at, m.minute_at - row_number() over (partition by m.pc_id order by m.minute_at) * interval '1 minute' as together
    from app.minutes_of(customer, person, case when person is null then pc.id end, hours) m
    where m.state = 'locked' and not setting.shots_off and not expired and (person is not null or m.area_id = any (places))
  ),
  -- Each hour's part of a stretch in which at least one picture was due.
  locked as (
    select min(g.minute_at) as from_at, count(*) as minutes, g.pc_id, g.hour
    from (select l.*, extract(hour from l.minute_at at time zone zone)::int as hour,
        count(*) over (partition by l.pc_id, l.together) as whole from locked_minutes l) g
    where g.whole >= setting.shot_minutes
    group by g.pc_id, g.hour, g.together
  ),
  at_hour as (
    select coalesce(chosen_hour, (select s.hour from shots s order by s.taken_at limit 1), (select l.hour from locked l order by l.from_at limit 1)) as hour
    -- A day without any has no hour, whichever was asked for.
    where exists (select from shots) or exists (select from locked)
  ),
  shown as (
    select s.* from shots s, at_hour h where s.hour = h.hour order by s.taken_at, s.screen_no, s.id limit 500
  )
  select jsonb_build_object(
    'begins', app.minute_of((lower(hours) at time zone zone)::time),
    'hour', (select h.hour from at_hour h),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('hour', c.hour, 'shots', c.shots) order by c.since), '[]')
      from (select coalesce(s.hour, l.hour) as hour, count(s.id) as shots, least(min(s.taken_at), min(l.since)) as since
        from shots s full join (select k.hour, min(k.from_at) as since from locked k group by k.hour) l on l.hour = s.hour group by 1) c),
    'screens', (select coalesce(jsonb_agg(jsonb_build_object('pc', c.number, 'screen', c.screen_no) order by c.number, c.screen_no), '[]')
      from (select distinct p.number, s.screen_no from shots s join public.pcs p on p.id = s.pc_id) c),
    'shots', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'at', s.taken_at, 'pc', p.number, 'screen', s.screen_no,
        'thumb_path', s.thumb_path, 'blurred', s.is_blurred,
        'idle', exists (select from public.activity_minutes m where m.entity_id = customer and m.pc_id = s.pc_id
          and m.minute_at = date_trunc('minute', s.taken_at) and m.state = 'idle'),
        'app', coalesce(f.site_host, f.app_name), 'title', f.window_title) order by s.taken_at, s.screen_no, s.id), '[]')
      from shown s join public.pcs p on p.id = s.pc_id
      left join lateral (select u.app_name, u.site_host, u.window_title from public.app_usage u
        where u.entity_id = customer and u.pc_id = s.pc_id and u.started_at <= s.taken_at
          and u.started_at > s.taken_at - interval '1 hour' and u.ended_at > s.taken_at and u.person_id is not distinct from s.person_id
        order by u.started_at desc limit 1) f on true),
    'locked', (select coalesce(jsonb_agg(jsonb_build_object('from', l.from_at, 'minutes', l.minutes, 'pc', p.number)
        order by l.from_at, p.number), '[]')
      from locked l join at_hour h on h.hour = l.hour join public.pcs p on p.id = l.pc_id)) into answer;

  return answer || jsonb_build_object(
    'choices', (select jsonb_agg(c - 'id') from jsonb_array_elements(choices) c),
    'key', chosen ->> 'key', 'name', chosen ->> 'name', 'time_zone', zone, 'expired', expired,
    'off', setting.shots_off, 'blur', setting.blur,
    -- Where a setting comes from is told to those who may see the settings.
    'setting', case when app.can('capture.view') and pc.id is not null then
      jsonb_build_object('level', setting.level, 'minutes', setting.shot_minutes, 'use', pc.pc_use,
        'location', (select l.name from public.locations l where l.id = pc.location_id)) end);
end $$;
