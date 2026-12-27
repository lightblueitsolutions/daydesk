-- Productivity profiles by counter (docs/03-screens.md S59, S82, S83): the page asks for each counter, team or person what is work
-- there, beginning with what those computers really used. Everything here reads, but for profiles_set_up, which saves in the ways
-- that were there already. No stored row is touched by this file.

set local lock_timeout = '20s';

-- 1. Which profiles count for many people and devices at once.

/**
 * What app.lists_over says for one person at one device, for many of them together. `own` is a profile that someone is changing, or a new
 * one: it counts by the picks in `picked`, not by those that are saved.
 */
create function app.lists_of_units(customer uuid, persons uuid[], machines uuid[], own uuid default null, picked public.scope_items[] default null)
returns table (unit int, list uuid, level smallint)
language sql stable set search_path = '' set enable_nestloop = off as $$
  with units as materialized (
    select n.unit::int, n.person, n.machine, a.id as area, a.location_id as location, lower(a.name) as called
    from unnest(persons, machines) with ordinality n (person, machine, unit)
    left join public.users u on u.entity_id = customer and u.id = n.person
    left join public.devices d on d.entity_id = customer and d.id = n.machine
    left join public.areas a on a.entity_id = customer and a.id = coalesce(u.area_id, d.area_id)
  ),
  items as materialized (
    select p.id as list, i.side, i.kind, i.target_id, i.location_ids
    from public.productivity_profiles p join public.scope_items i on i.entity_id = customer and i.scope_set_id = p.scope_set_id
    where p.entity_id = customer and p.removed_at is null and p.id is distinct from own
    union all select own, i.side, i.kind, i.target_id, i.location_ids from unnest(picked) i where own is not null
  ),
  hits as (
    select u.unit, i.list, i.side, 1 as level from items i join units u on u.person = i.target_id where i.kind = 'person'
    union all select u.unit, i.list, i.side, 2 from items i join units u on u.machine = i.target_id where i.kind = 'device'
    union all select u.unit, i.list, i.side, 3 from items i join public.team_members m on m.entity_id = customer and m.team_id = i.target_id
      join units u on u.person = m.user_id where i.kind = 'team'
    union all select u.unit, i.list, i.side, 4 from items i join units u on u.area = i.target_id where i.kind = 'area'
    union all select u.unit, i.list, i.side, 4 from items i join public.areas n on n.entity_id = customer and n.id = i.target_id
      join units u on u.called = lower(n.name) and u.location = any (i.location_ids) where i.kind = 'same_area'
    union all select u.unit, i.list, i.side, 5 from items i join units u on u.location = i.target_id where i.kind = 'location'
    union all select u.unit, i.list, i.side, 6 from items i cross join units u where i.kind = 'all'
  )
  select h.unit, h.list, min(h.level)::smallint from hits h group by h.unit, h.list having bool_and(h.side = 'include');
$$;

/**
 * What was used in the last 30 days by those whom the reader sees, put together for all for whom the same lists count: `lists` with their
 * `levels`, the company's own (which has no id, so it is all zeros here) last. `own` and `picked` as above. Few such groups are left of
 * thousands of people, so each app is judged a few times and not once for everyone.
 */
create function app.used_lately(me public.users, own uuid default null, picked public.scope_items[] default null)
returns table (basis int, lists uuid[], levels smallint[], app int, minutes int)
language plpgsql stable set search_path = '' set enable_nestloop = off as $$
declare
  mine constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
begin
  return query
    with used as materialized (
      select dense_rank() over (order by x.person, x.machine)::int as unit, x.* from (
        select d.person_id as person, coalesce(d.devices[coalesce(a.k, 1)], d.device_id) as machine, a.id, sum(a.minutes)::int as minutes
        from public.daily_summaries d cross join lateral unnest(d.apps, d.app_min, d.app_device) a (id, minutes, k)
        where d.entity_id = me.entity_id and d.day > (now() at time zone 'UTC')::date - 30
          and case when d.person_id is null then d.area_id = any (places) else d.person_id = any (mine) end
        group by 1, 2, 3) x),
    units as materialized (select distinct u.unit, u.person, u.machine from used u),
    counts as materialized (
      select l.unit, array_agg(l.list order by l.level, l.list) as lists, array_agg(l.level order by l.level, l.list) as levels
      from app.lists_of_units(me.entity_id, (select array_agg(u.person order by u.unit) from units u), (select array_agg(u.machine order by u.unit) from units u),
        own, picked) l group by l.unit),
    alike as materialized (
      select u.unit, dense_rank() over (order by c.lists, c.levels)::int as basis,
        coalesce(c.lists, '{}') || '00000000-0000-0000-0000-000000000000'::uuid as lists, coalesce(c.levels, '{}') || 7::smallint as levels
      from units u left join counts c on c.unit = u.unit)
    select a.basis, a.lists, a.levels, u.id, sum(u.minutes)::int from used u join alike a on a.unit = u.unit group by 1, 2, 3, 4;
end $$;

/** What each of the lists says about what was used. Where nothing is said there is no row. */
create function app.told_lately(customer uuid, apps int[]) returns table (app int, list uuid, verdict text, entry_kind text)
language sql stable set search_path = '' set enable_nestloop = off as $$
  with names as materialized (select s.id, s.kind, s.name from app.apps_seen s where s.entity_id = customer and s.id = any (apps))
  select n.id, coalesce(t.list, '00000000-0000-0000-0000-000000000000'), t.verdict, t.entry_kind
  from app.said(customer, (now() at time zone 'UTC')::date + 1,
    array(select p.id from public.productivity_profiles p where p.entity_id = customer and p.removed_at is null),
    (select array_agg(n.kind order by n.id) from names n), (select array_agg(n.name order by n.id) from names n)) t
  join names n on n.kind = t.kind and n.name = t.name;
$$;

-- 2. The page.

/**
 * What can have a profile of its own: each area with shared devices, and each team, as far as the reader sees them. A shared device has
 * nobody's name, so a team never covers it.
 */
create function app.places_of_work(me public.users) returns table (kind text, id uuid, name text, location text, devices uuid[], people uuid[])
language plpgsql stable set search_path = '' as $$
declare
  mine constant uuid[] := app.my_person_ids();
  machines constant uuid[] := app.my_device_ids();
  teams constant uuid[] := app.my_team_ids();
begin
  return query
    select 'area', a.id, a.name, l.name, array_agg(d.id), '{}'::uuid[]
    from public.devices d join public.areas a on a.id = d.area_id join public.locations l on l.id = a.location_id
    where d.entity_id = me.entity_id and d.id = any (machines) and d.device_use = 'shared' and d.seat_state = 'ok' and d.removed_at is null
    group by a.id, a.name, l.name
    union all
    select 'team', t.id, t.name, null, '{}'::uuid[], array(
      select m.user_id from public.team_members m join public.users u on u.id = m.user_id
      where m.entity_id = me.entity_id and m.team_id = t.id and u.id = any (mine) and u.is_monitored and u.status <> 'deactivated')
    from public.teams t where t.entity_id = me.entity_id and t.id = any (teams);
end $$;

create or replace function public.profiles_page() returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  me constant public.users := app.need_right('profiles.view');
  mine constant uuid[] := app.my_profile_ids();
  seen constant uuid[] := app.my_person_ids();
  devices constant uuid[] := app.my_device_ids();
  shared constant uuid[] := array(select p.id from public.devices p where p.entity_id = me.entity_id and p.id = any (devices)
    and p.device_use = 'shared' and p.seat_state = 'ok' and p.removed_at is null);
  -- Stands for the company's list, which has no id (app.used_lately).
  company constant uuid := '00000000-0000-0000-0000-000000000000';
  covered uuid[];
  with_one uuid[];
  profiles jsonb;
  lately jsonb;
begin
  with lines as materialized (
    select p.id, p.name, app.items_of_profile(p.id) as items from public.productivity_profiles p where p.id = any (mine)
  ),
  counted as materialized (
    select l.*, app.scope_people(me.entity_id, l.items, true) as people,
      array(select d.id from app.devices_picked(me.entity_id, l.items) d where d.id = any (devices)) as devices
    from lines l
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'scope', app.items_shown(c.items),
        'people', (select count(*) from unnest(c.people) u (id) where u.id = any (seen)),
        'devices', cardinality(c.devices)) || app.list_line(me.entity_id, c.id) order by lower(c.name)), '[]'),
      array(select distinct d from counted x cross join lateral unnest(x.devices) d where d = any (shared)),
      array(select distinct u from counted x cross join lateral unnest(x.people) u)
    into profiles, covered, with_one from counted c;
  profiles := jsonb_build_array(jsonb_build_object('id', null, 'name', null, 'scope', '[]'::jsonb,
      'people', (select count(*) from public.users u where u.id = any (seen) and u.is_monitored and u.status <> 'deactivated'),
      'devices', cardinality(shared)) || app.list_line(me.entity_id, null)) || profiles;

  -- The last 30 days as the lists of now would judge them, for each list that counts there.
  with used as materialized (select * from app.used_lately(me)),
  told as materialized (select * from app.told_lately(me.entity_id, array(select distinct u.app from used u))),
  counts as materialized (select distinct u.basis, l.list, l.level from used u cross join lateral unnest(u.lists, u.levels) l (list, level)),
  said_there as materialized (
    select distinct on (c.basis, t.app) c.basis, t.app, t.verdict from counts c join told t on t.list = c.list
    order by c.basis, t.app, c.level, t.entry_kind = 'rest', array_position(array['productive', 'neutral', 'unproductive'], t.verdict)
  ),
  judged as materialized (select u.basis, u.app, u.minutes, s.verdict from used u left join said_there s on s.basis = u.basis and s.app = u.app),
  sums as (
    select c.list, jsonb_build_object('minutes', jsonb_build_object('productive', coalesce(sum(j.minutes) filter (where j.verdict = 'productive'), 0),
        'neutral', coalesce(sum(j.minutes) filter (where j.verdict = 'neutral'), 0),
        'unproductive', coalesce(sum(j.minutes) filter (where j.verdict = 'unproductive'), 0),
        'open', coalesce(sum(j.minutes) filter (where j.verdict is null), 0)),
      'open', count(distinct j.app) filter (where j.verdict is null)) as facts
    from counts c join judged j on j.basis = c.basis where c.list = company or c.list = any (mine) group by c.list
  )
  select jsonb_build_object('sums', coalesce((select jsonb_object_agg(s.list, s.facts) from sums s), '{}'),
      'unlisted', (select count(distinct u.app) from used u where not exists (select from told t where t.app = u.app and t.entry_kind <> 'rest')))
    into lately;

  return jsonb_build_object('may_change', app.can('profiles.manage'),
    'profiles', (select jsonb_agg(p || coalesce(lately -> 'sums' -> coalesce(p ->> 'id', company::text),
        '{"minutes": {"productive": 0, "neutral": 0, "unproductive": 0, "open": 0}, "open": 0}') order by n)
      from jsonb_array_elements(profiles) with ordinality x (p, n)),
    'places', (select coalesce(jsonb_agg(jsonb_build_object('kind', w.kind, 'id', w.id, 'name', w.name, 'location', w.location,
        'devices', cardinality(w.devices), 'people', cardinality(w.people),
        'has_profile', w.devices <@ covered and w.people <@ with_one and cardinality(w.devices) + cardinality(w.people) > 0)
        order by w.kind, lower(w.name), lower(w.location)), '[]') from app.places_of_work(me) w),
    'figures', jsonb_strip_nulls(jsonb_build_object('profiles', jsonb_array_length(profiles) - 1,
      'entries', (select sum((c.value)::int) from jsonb_array_elements(profiles) p cross join lateral jsonb_each_text(p -> 'counts') c),
      'unlisted', case when app.can('profiles.manage') then (lately ->> 'unlisted')::int end,
      'shared_devices', cardinality(shared), 'shared_covered', cardinality(covered))));
end $$;

-- 3. One profile, and what the computers that it is for really used.

create or replace function public.profile_read(which text default 'new') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.view');
  mine constant uuid[] := app.my_profile_ids();
  list uuid;
begin
  perform app.need(which is not null, 'which');
  if which not in ('new', 'company') then
    begin
      list := which::uuid;
    exception when others then
      return null;
    end;
    if not coalesce(list = any (mine), false) then
      return null;
    end if;
  end if;
  return jsonb_build_object(
    'may_change', app.can('profiles.manage'),
    'categories', (select jsonb_agg(jsonb_build_object('name', c.name, 'sites', c.sites) order by c.place) from app.site_categories c),
    'devices', case when app.can('profiles.manage') then app.devices_to_pick(me) end,
    'places', case when app.can('profiles.manage') then (
      select coalesce(jsonb_agg(jsonb_build_object('kind', w.kind, 'id', w.id, 'name', w.name, 'location', w.location, 'devices', cardinality(w.devices),
        'people', cardinality(w.people)) order by w.kind, lower(w.name), lower(w.location)), '[]') from app.places_of_work(me) w) end,
    'others', case when app.can('profiles.manage') then (
      select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'scope', app.items_shown(app.items_of_profile(p.id))) order by lower(p.name)), '[]')
      from public.productivity_profiles p where p.id = any (mine) and p.id is distinct from list) end,
    -- Those that name it, and those for whichever profile counts there, when both are for the same place, team, person or device.
    'rules', case when app.can('rules.view') and which <> 'new' then (
      select coalesce(jsonb_agg(jsonb_build_object('number', r.number, 'name', r.name, 'state', app.rule_state(r)) order by r.sequence), '[]')
      from public.rules r where r.entity_id = me.entity_id and r.deleted_at is null and r.type = 'profile'
        and (r.trigger ->> 'profile' = coalesce(list::text, 'company') or (r.trigger ->> 'profile' = 'own' and exists (
          select from public.scope_items i where i.entity_id = me.entity_id and i.scope_set_id = r.scope_set_id and i.side = 'include'
            and case when list is null then i.kind = 'all' else exists (select from unnest(app.items_of_profile(list)) x
              where x.side = 'include' and x.kind = i.kind and x.target_id is not distinct from i.target_id) end)))) else '[]' end,
    'profile', case when which <> 'new' then jsonb_build_object('id', list, 'name', app.name_of_profile(list),
        'scope', app.items_shown(app.items_of_profile(list)),
        'entries', (select coalesce(jsonb_agg(jsonb_build_object('kind', i.kind, 'name', i.name, 'verdict', g.verdict, 'from_day', i.from_day)
            order by lower(i.name), i.kind), '[]')
          from public.productivity_groups g join public.productivity_items i on i.entity_id = me.entity_id and i.group_id = g.id and i.to_day is null
          where g.entity_id = me.entity_id and g.list_id is not distinct from list)) || app.list_line(me.entity_id, list) end);
end $$;

/**
 * What was used in the last 30 days where a profile counts, the longest first, with what every other list says about it: `closer` ones go
 * before this profile, and `wider` ones count where it says nothing. `items`: whom it would be for, while someone changes that.
 * `kinds`: what the wider ones say about a whole kind of website, also about only one website of that kind.
 */
create function public.profile_used(which text, items jsonb default null) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  me constant public.users := app.need_right('profiles.view');
  mine constant uuid[] := app.my_profile_ids();
  company constant uuid := '00000000-0000-0000-0000-000000000000';
  own uuid := company;
  picked public.scope_items[];
begin
  perform app.need(which is not null, 'which');
  if which = 'new' or items is not null then
    perform app.need_right('profiles.manage');
  end if;
  if which = 'new' then
    -- Nobody has this id. It stands for the profile that isn't there yet.
    own := 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  elsif which <> 'company' then
    begin
      own := which::uuid;
    exception when others then
      raise exception 'not_found';
    end;
    if not coalesce(own = any (mine), false) then
      raise exception 'not_found';
    end if;
  end if;
  if which <> 'company' then
    picked := case when items is null then app.items_of_profile(own) else app.typed_scope(me.entity_id, items, true) end;
  end if;
  return (
    with used as materialized (select u.*, u.levels[array_position(u.lists, own)] as level
      from app.used_lately(me, case when which <> 'company' then own end, picked) u where own = any (u.lists)),
    counts as materialized (select distinct u.basis, l.list, l.level, u.level as here from used u cross join lateral unnest(u.lists, u.levels) l (list, level)
      where l.list <> own),
    told as materialized (select * from app.told_lately(me.entity_id, array(select distinct u.app from used u))),
    said_there as materialized (
      select distinct on (c.basis, t.app, c.level < c.here) c.basis, t.app, c.level < c.here as is_closer, t.verdict, t.list
      from counts c join told t on t.list = c.list
      order by c.basis, t.app, c.level < c.here, c.level, t.entry_kind = 'rest', array_position(array['productive', 'neutral', 'unproductive'], t.verdict), t.list
    ),
    parts as (
      select u.app, sum(u.minutes)::int as minutes, c.verdict as closer, c.list as closer_list, w.verdict as wider, w.list as wider_list
      from used u left join said_there c on c.basis = u.basis and c.app = u.app and c.is_closer
      left join said_there w on w.basis = u.basis and w.app = u.app and not w.is_closer
      group by u.app, c.verdict, c.list, w.verdict, w.list
    ),
    rows as (
      select n.id, n.kind, n.name, sum(p.minutes)::int as minutes, jsonb_agg(jsonb_strip_nulls(jsonb_build_object('minutes', p.minutes, 'closer', p.closer,
          'closer_by', case when p.closer_list = any (mine) then app.name_of_profile(p.closer_list) end, 'wider', p.wider,
          'wider_by', case when p.wider_list = any (mine) then app.name_of_profile(p.wider_list) end, 'by_company', nullif(p.wider_list = company, false)))
        order by p.minutes desc, p.closer, p.wider) as parts
      from parts p join app.apps_seen n on n.entity_id = me.entity_id and n.id = p.app group by n.id, n.kind, n.name
    ),
    shown as (select r.* from rows r order by r.minutes desc, lower(r.name), r.kind limit 1000),
    wider as (select c.list, min(c.level) as level from counts c where c.level >= c.here group by c.list),
    whole as (
      select k.name, k.place, x.verdict, x.level, i.kind from app.site_categories k
      join public.productivity_items i on i.entity_id = me.entity_id and i.to_day is null
        and ((i.kind = 'category' and lower(i.name) = lower(k.name)) or (i.kind = 'site' and exists (
          select from unnest(k.sites) s (site) where lower(i.name) = s.site or lower(i.name) like '%.' || s.site)))
      join lateral (select g.verdict, w.level from public.productivity_groups g join wider w on w.list = coalesce(g.list_id, company)
        where g.entity_id = me.entity_id and g.id = i.group_id) x on true
    )
    select jsonb_build_object('found', (select count(*) from rows), 'rows', (
        select coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'name', s.name, 'minutes', s.minutes, 'parts', s.parts, 'is_part_of_windows',
            app.is_everywhere(s.kind, s.name), 'also', case when s.kind = 'app' then array(select distinct app.tidy_app(o) from app.also_called(s.name) o order by 1) else '{}' end)
          order by s.minutes desc, lower(s.name), s.kind), '[]') from shown s),
      'kinds', (select coalesce(jsonb_agg(jsonb_build_object('name', k.name, 'verdict', k.verdict) order by k.place), '[]') from (
        select distinct on (w.name) w.name, w.place, case when w.kind = 'category' then w.verdict end as verdict from whole w
        order by w.name, w.kind <> 'category', w.level) k)));
end $$;

/** Which list decides about an app or a website for a person, at a device, in an area or a team, or anywhere (`everyone`). */
drop function public.profile_decides(uuid, uuid, text);
create function public.profile_decides(person uuid, device uuid, typed text, area uuid default null, team uuid default null, everyone boolean default false)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.manage');
  mine constant uuid[] := app.my_profile_ids();
  tomorrow constant date := (now() at time zone 'UTC')::date + 1;
  who public.users;
  machine public.devices;
  basis app.basis;
  asked record;
  decided record;
begin
  if device is not null then
    select p.* into machine from public.devices p where p.entity_id = me.entity_id and p.id = device and p.removed_at is null and p.id = any (app.my_device_ids());
    if machine.id is null then
      raise exception 'not_found';
    end if;
  end if;
  if not coalesce(area = any (app.my_area_ids()), true) or not coalesce(team = any (app.my_team_ids()), true) then
    raise exception 'not_found';
  end if;
  person := coalesce(person, machine.person_id);
  if person is not null then
    select u.* into who from public.users u where u.entity_id = me.entity_id and u.id = person and u.id = any (app.my_person_ids());
    if who.id is null then
      raise exception 'not_found';
    end if;
    -- Someone with one device sits at that one.
    if machine.id is null and (select count(*) = 1 from app.devices_of(who.id)) then
      select p.* into machine from app.devices_of(who.id) p;
    end if;
  end if;
  perform app.need(who.id is not null or machine.id is not null or area is not null or team is not null or everyone, 'who');
  select r.kind, r.name into asked from app.read_entries(me.entity_id, array[null]::text[], array[typed]) r;
  perform app.need(asked.name is not null, 'name');
  basis := app.basis_over(me.entity_id, who.id, coalesce(who.area_id, machine.area_id, area),
    app.teams_of(me.entity_id, who.id) || array_remove(array[team], null), array_remove(array[machine.id], null));
  select * into decided from app.judge(me.entity_id, tomorrow, basis.lists, basis.levels, basis.on_device, '{1}', array[asked.kind], array[asked.name]);
  return jsonb_build_object('kind', asked.kind, 'name', asked.name, 'verdict', decided.verdict, 'device', machine.number,
    'of_devices', case when machine.id is null then (select count(*) from app.devices_of(who.id)) else 1 end, 'chain', (
    select jsonb_agg(jsonb_build_object('list', case when c.list is null or c.list = any (mine) then app.name_of_profile(c.list) end,
        'level', c.level, 'verdict', t.verdict, 'kind', t.entry_kind, 'entry', t.entry,
        'decides', decided.level is not null and c.list is not distinct from decided.list)
        || case when c.list <> all (mine) then '{"is_hidden": true}' else '{}'::jsonb end
      order by c.level, lower(app.name_of_profile(c.list)))
    from (select * from unnest(basis.lists, basis.levels) l (list, level) union all select null, 7) c
    left join app.said(me.entity_id, tomorrow, basis.lists, array[asked.kind], array[asked.name]) t on t.list is not distinct from c.list));
end $$;

-- 4. Saving.

/**
 * Saves any number of lists at once: all of it or nothing. Each job is what public.profile_put takes (`which` and `typed`), with
 * `moves`: what is picked now and wasn't before goes off the other profiles that named it, so that one place, team, person or device
 * follows one profile. Such a profile stays there with everything in it, also when nobody is left on it.
 * `rule`: a rule for what is unproductive where this profile counts (its name, its actions and after how many minutes).
 */
create function public.profiles_set_up(jobs jsonb, since text default 'today') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.manage');
  job jsonb;
  list uuid;
  was public.scope_items[];
  now_is public.scope_items[];
  saved jsonb;
  rule jsonb;
  other record;
  answer jsonb := '[]';
  is_counted boolean := true;
begin
  perform app.need(jsonb_typeof(jobs) = 'array', 'jobs');
  if jsonb_array_length(jobs) > 100 then
    raise exception 'limit_reached';
  end if;
  for job in select j from jsonb_array_elements(jobs) with ordinality x (j, n) order by n loop
    was := case when pg_input_is_valid(job ->> 'which', 'uuid') then app.items_of_profile((job ->> 'which')::uuid) else '{}' end;
    saved := public.profile_put(job ->> 'which', coalesce(job -> 'typed', '{}'), since);
    list := (saved ->> 'id')::uuid;
    now_is := app.items_of_profile(list);
    is_counted := is_counted and (saved ->> 'recounted')::boolean;
    if list is not null and (job ->> 'moves')::boolean then
      for other in
        select p.id, array(select i from unnest(app.items_of_profile(p.id)) i where not app.is_picked(i, now_is) or app.is_picked(i, was)) as stays
        from public.productivity_profiles p where p.id = any (app.my_profile_ids()) and p.id <> list
          and exists (select from unnest(app.items_of_profile(p.id)) i where app.is_picked(i, now_is) and not app.is_picked(i, was))
      loop
        is_counted := is_counted and (app.change_list(me, other.id, false, null, other.stays, '{}', '{}', '{}', since) ->> 'recounted')::boolean;
      end loop;
    end if;
    rule := null;
    if jsonb_typeof(job -> 'rule') = 'object' then
      rule := public.rule_save(null, (job -> 'rule') || jsonb_build_object('type', 'profile', 'valid_mode', 'always',
        'trigger', jsonb_build_object('profile', case when list is null then 'company' else 'own' end, 'part', 'unproductive', 'minutes', job -> 'rule' -> 'minutes'),
        'scope', case when list is null then '[{"side": "include", "kind": "all"}]' else (select coalesce(jsonb_agg(jsonb_build_object('side', i.side, 'kind', i.kind,
          'target_id', i.target_id, 'location_ids', i.location_ids) order by i.created_at, i.id), '[]') from unnest(now_is) i) end));
    end if;
    answer := answer || jsonb_build_object('id', list, 'name', app.name_of_profile(list), 'saved', saved -> 'saved', 'rule', rule ->> 'number');
  end loop;
  return jsonb_build_object('recounted', is_counted, 'lists', answer);
end $$;

/** Whether some picks have the same thing in them, meant and not left out. */
create function app.is_picked(item public.scope_items, picks public.scope_items[]) returns boolean
language sql immutable set search_path = '' as $$
  select item.side = 'include' and exists (select from unnest(picks) p where p.side = 'include' and p.kind = item.kind
    and p.target_id is not distinct from item.target_id and p.location_ids is not distinct from item.location_ids);
$$;

revoke all on function public.profile_used(text, jsonb), public.profile_decides(uuid, uuid, text, uuid, uuid, boolean), public.profiles_set_up(jsonb, text)
  from public, anon, authenticated, service_role;
grant execute on function public.profile_used(text, jsonb), public.profile_decides(uuid, uuid, text, uuid, uuid, boolean), public.profiles_set_up(jsonb, text)
  to authenticated;
