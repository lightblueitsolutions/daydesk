-- M3, the screens: the People list and one person's day. Both read the daily figures, and only the timeline of a single
-- day goes back to the minutes.

-- The PCs that a person uses now: their own, and those on which one of the Windows accounts is theirs.
create function app.pcs_of(person uuid) returns setof public.pcs
language sql stable set search_path = '' as $$
  select p.* from public.pcs p where p.id in (
    select a.pc_id from public.pc_assignments a join public.users u on u.entity_id = a.entity_id and u.id = a.person_id
    where a.person_id = pcs_of.person and a.ends_at is null);
$$;

-- What a person is doing now. A PC that hasn't been in contact for 2 minutes is offline. Minutes arrive every 5 minutes,
-- so someone without one for 15 minutes has signed out, or somebody else is on the PC. With several PCs, the one that is
-- in use counts, whichever sent its minutes last.
create function app.now_of(person uuid) returns text
language plpgsql stable set search_path = '' as $$
declare
  customer constant uuid := (select u.entity_id from public.users u where u.id = person);
  pcs int;
  online int;
  in_account int;
  latest text;
begin
  select count(*), count(*) filter (where p.last_seen_at > now() - interval '2 minutes'),
      count(*) filter (where p.last_seen_at > now() - interval '2 minutes'
        and (p.ownership = 'company' or p.signed_in_account_id is not null))
    into pcs, online, in_account from app.pcs_of(person) p;
  if pcs = 0 then
    return 'no_pc';
  elsif online = 0 then
    return 'offline';
  elsif in_account = 0 then
    return 'not_in_account';
  end if;
  select l.state into latest from (
      select distinct on (m.pc_id) m.state from public.activity_minutes m
      where m.entity_id = customer and m.person_id = person
        and m.minute_at >= now() - interval '15 minutes' and m.minute_at <= now()
      order by m.pc_id, m.minute_at desc) l
    order by array_position(array['private', 'active', 'idle', 'locked'], l.state) limit 1;
  return case
    when latest = 'private' then 'private'
    when latest = 'active' then 'working'
    when latest is not null then 'idle'
    when exists (select from public.activity_minutes m where m.entity_id = customer and m.person_id = person
      and m.minute_at >= lower(app.hours_of(person, null, app.day_of(person, null, now()))) and m.minute_at <= now())
      then 'offline'
    else 'not_started' end;
end $$;

-- A day's figures as the screens want them.
create function app.day_figures(d public.daily_summaries) returns jsonb
language sql immutable set search_path = '' as $$
  select case when d.id is not null then jsonb_build_object('state', d.state, 'first_at', d.first_at, 'last_at', d.last_at,
    'worked', d.worked_min, 'idle', d.idle_min, 'break', d.break_min, 'private', d.private_min,
    'productive', d.productive_min, 'unproductive', d.unproductive_min, 'keys', d.keys, 'typing_keys', d.typing_keys,
    'typing', d.typing_min, 'clicks', d.clicks, 'mouse', d.mouse_min) end;
$$;

-- Everyone who is monitored and whom the person asking may see, 50 at a time, with one day's figures and what they are
-- doing now. `find` is a part of a name.
create function public.people_day(on_day date, find text default null, page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  mine constant uuid[] := app.my_person_ids();
  wanted constant text := lower(trim(coalesce(find, '')));
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return (
    with seen as materialized (
      select u.id, u.is_monitored, trim(u.first_name || ' ' || u.last_name) as name, u.user_number, d as figures
      from public.users u
      left join public.daily_summaries d on d.entity_id = customer and d.person_id = u.id and d.day = on_day
      where u.entity_id = customer and u.id = any (mine) and (u.status <> 'deactivated' or d.id is not null)
    ),
    found as materialized (
      select s.*, row_number() over (order by lower(s.name), s.user_number) as place from seen s
      where s.is_monitored and position(wanted in lower(s.name)) > 0
    )
    select jsonb_build_object('hidden', (select count(*) from seen s where not s.is_monitored),
      'monitored', (select count(*) from seen s where s.is_monitored), 'found', (select count(*) from found),
      'people', (select coalesce(jsonb_agg(jsonb_build_object(
          'number', f.user_number, 'name', f.name, 'title', u.title,
          'mode', app.mode_of(u.id), 'own_mode', u.mode_override is not null, 'location', l.name, 'area', a.name,
          'pcs', (select count(*) from app.pcs_of(u.id)), 'day', app.day_figures(f.figures), 'now', app.now_of(u.id))
        order by f.place), '[]')
        from found f
        join public.users u on u.id = f.id
        join public.locations l on l.id = u.home_location_id
        join public.areas a on a.id = u.area_id
        where f.place > (greatest(page, 1)::bigint - 1) * 50 and f.place <= greatest(page, 1)::bigint * 50)));
end $$;

-- One person's day: its figures, its timeline in pieces of 10 minutes, its apps and websites, and the 7 days before
-- today. Nothing when the person asking may not see them. Its PCs are empty for a
-- role that doesn't open PCs, and a PC that they may not see has no number.
create function public.person_day(who text, on_day date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  mine constant uuid[] := app.my_person_ids();
  my_pcs constant uuid[] := case when app.can('pcs.view') then app.my_pc_ids() end;
  person public.users;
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
  zone := app.zone_of(person.id, null);
  hours := app.hours_of(person.id, null, on_day);

  return (
    with pieces as materialized (select * from app.apps_of(customer, person.id, null, hours)),
    judged as (
      select distinct on (t.minute_at) t.minute_at, t.verdict
      from (select p.minute_at, p.verdict, sum(p.seconds) as seconds from pieces p group by p.minute_at, p.verdict) t
      order by t.minute_at, t.seconds desc, array_position(array['productive', 'neutral', 'unproductive'], t.verdict)
    ),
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
      select coalesce(p.site_host, p.app_name) as name, p.site_host is not null as site, p.verdict, p.detail,
        sum(p.seconds) as seconds from pieces p group by 1, 2, 3, 4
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

grant execute on function public.people_day(date, text, int), public.person_day(text, date) to authenticated;
