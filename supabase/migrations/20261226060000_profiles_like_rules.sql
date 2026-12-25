-- Productivity profiles that say what is in them and who they apply to, as rules do (docs/03-screens.md S59; the owner's
-- wish of 25 December 2026). Until now a list was the company's, a team's, or that of chosen people. A shared device could only
-- follow the company's.
--
-- 1. Who: every list but the company's is a profile with a scope: whole company, location, area, team, device, person. The
--    closest one that names an app decides: person, device, team, area, location, whole company, then the company's list.
-- 2. When: an entry counts from a day on, and a day keeps the lists that it was judged by. So a change touches only the days
--    that the person who makes it asks for, and nothing that is worked out later judges an old day anew.
-- 3. What: apps, websites, kinds of websites, parts of names, and everything else.
--
-- No row that is there is rewritten or removed. Team lists and the profiles of chosen people get a scope that says the same.

set local lock_timeout = '20s';

-- The site and the devices go on meanwhile. These tables are taken in one moment, or none, so that nobody waits in a circle.
do $$
begin
  for turn in 1..600 loop
    begin
      lock table public.scope_sets, public.scope_items, public.productivity_profiles, public.productivity_groups, public.productivity_items,
        public.productivity_profile_people, public.daily_summaries, app.recounts in access exclusive mode nowait;
      return;
    exception when lock_not_available then
      perform pg_sleep(0.1);
    end;
  end loop;
  raise exception 'The tables were busy for a minute';
end $$;

-- 1. What the tables hold.

alter table public.scope_items
  drop constraint scope_items_kind_check,
  add constraint scope_items_kind_check check (kind in ('all', 'location', 'area', 'same_area', 'team', 'person', 'device')),
  drop constraint scope_items_check2,
  add constraint scope_items_check2 check (side = 'include' or kind in ('location', 'area', 'team', 'person', 'device'));
create index scope_items_target on public.scope_items (entity_id, target_id) where target_id is not null;

alter table public.productivity_profiles
  add column scope_set_id uuid,
  -- Days from before this change don't say by which lists they were judged, only which teams and profiles there were.
  add column was_team_list boolean not null default false,
  add foreign key (entity_id, scope_set_id) references public.scope_sets (entity_id, id);
create index productivity_profiles_scope on public.productivity_profiles (entity_id, scope_set_id);

alter table public.productivity_items
  add column from_day date,
  add column to_day date,
  drop constraint productivity_items_kind_check,
  add constraint productivity_items_kind_check check (kind in ('app', 'site', 'category', 'word', 'rest')),
  drop constraint productivity_items_check,
  add constraint productivity_items_check check (kind not in ('site', 'word') or name = lower(name)),
  add constraint productivity_items_rest check ((kind = 'rest') = (name = '*')),
  add constraint productivity_items_days check (from_day is null or to_day is null or from_day < to_day);
comment on column public.productivity_items.from_day is 'The first day on which it counts. Empty: always.';
comment on column public.productivity_items.to_day is 'The first day on which it no longer counts. Empty: it stands on the list now.';
drop index public.productivity_items_once;
create unique index productivity_items_once on public.productivity_items (entity_id, group_id, kind, lower(name), from_day)
  nulls not distinct;

alter table public.daily_summaries
  add column lists uuid[],
  add column list_levels smallint[],
  add column on_device smallint[],
  add column devices uuid[],
  add column app_device smallint[],
  add column placed_in uuid,
  add constraint daily_summaries_basis check (num_nonnulls(lists, list_levels, on_device, devices) in (0, 4)
    and coalesce(cardinality(lists) = cardinality(list_levels) and cardinality(lists) = cardinality(on_device), true)),
  add constraint daily_summaries_app_device check (cardinality(app_device) = cardinality(apps));
comment on column public.daily_summaries.lists is
  'The profiles that judged this day, beside the company''s list. Empty on days from before 26 December 2026: see app.basis_in.';
comment on column public.daily_summaries.list_levels is 'How close each of `lists` was: see app.lists_over.';
comment on column public.daily_summaries.on_device is 'On which of `devices` each of `lists` counted. 0: on all of them.';
comment on column public.daily_summaries.app_device is 'On which of `devices` each of `apps` was used. Empty: there was one device.';
comment on column public.daily_summaries.placed_in is 'The area of the person on that day.';

-- A profile's id in the same place as a team's. Now each is a list.
alter table app.recounts rename column team_id to list_id;
alter table app.recounts
  add column from_day date,
  add column is_scoped boolean not null default false,
  add column is_done boolean not null default false,
  add column has_missed boolean not null default false;
comment on column app.recounts.from_day is 'The first day to judge again. Empty: every day.';
comment on column app.recounts.is_scoped is 'Whom the profile is for changed too.';
comment on column app.recounts.is_done is 'Every day was judged again once. What is left is a second look.';
comment on column app.recounts.has_missed is 'An earlier day was just being worked out, and was passed over. So all of them are judged again.';

-- The lists of teams and the profiles of people as they are, said in the new way.
do $$
declare
  one record;
  scope uuid;
begin
  for one in
    select g.entity_id, g.team_id, t.name || case when count(*) over (partition by g.entity_id, lower(t.name)) > 1
        then ' ' || row_number() over (partition by g.entity_id, lower(t.name) order by t.created_at, t.id) else '' end as team
    from (select distinct x.entity_id, x.team_id from public.productivity_groups x where x.team_id is not null) g
    join public.teams t on t.id = g.team_id
  loop
    insert into public.scope_sets (entity_id) values (one.entity_id) returning id into scope;
    insert into public.productivity_profiles (id, entity_id, name, scope_set_id, was_team_list)
      select one.team_id, one.entity_id, n.name, scope, true
      from (values (1, trim(left(one.team, 60))), (2, trim(left(one.team, 50)) || ' team'), (3, 'Team list ' || left(one.team_id::text, 8))) n (place, name)
      where char_length(n.name) >= 2 and not exists (
        select from public.productivity_profiles p where p.entity_id = one.entity_id and p.removed_at is null and lower(p.name) = lower(n.name))
      order by n.place limit 1;
    insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id)
      values (one.entity_id, scope, 'include', 'team', one.team_id);
  end loop;
  for one in select p.id, p.entity_id from public.productivity_profiles p where p.scope_set_id is null loop
    insert into public.scope_sets (entity_id) values (one.entity_id) returning id into scope;
    update public.productivity_profiles p set scope_set_id = scope where p.id = one.id;
    insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id, created_at)
      select m.entity_id, scope, 'include', 'person', m.user_id, m.created_at
      from public.productivity_profile_people m where m.entity_id = one.entity_id and m.profile_id = one.id;
  end loop;
end $$;
-- From here on the scope says whose profile it is. The table stays as it was on this day.
drop trigger redo_today_given on public.productivity_profile_people;
drop trigger redo_today_changed on public.productivity_profile_people;
drop trigger redo_today_taken on public.productivity_profile_people;
drop function app.own_profile_changed();
comment on table public.productivity_profile_people is
  'Whose profile it was until 26 December 2026. Nothing reads it any more: the scope of a profile says it.';

/** A profile without one gets it here, so that none is there that nobody can give to anyone. */
create function app.scope_of_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.scope_set_id is null then
    insert into public.scope_sets (entity_id) values (new.entity_id) returning id into new.scope_set_id;
  end if;
  return new;
end $$;
create trigger has_scope before insert on public.productivity_profiles
  for each row execute function app.scope_of_profile();
alter table public.productivity_profiles alter column scope_set_id set not null;

-- 2. One app under several names. Windows gives a program's own description of itself, which isn't always what people call it.

create table app.app_aliases (
  said text primary key check (said = lower(said)),
  app text not null check (app = lower(app))
);
comment on table app.app_aliases is 'Names of the same app: what people type, and what Windows calls it.';
create index app_aliases_app on app.app_aliases (app);
insert into app.app_aliases (said, app) select distinct s, app from (values
  ('google chrome', '{chrome,"google chrome"}'),
  ('microsoft edge', '{edge,msedge,"ms edge","microsoft edge"}'),
  ('firefox', '{firefox,"mozilla firefox"}'),
  ('microsoft excel', '{excel,"ms excel","microsoft excel","microsoft office excel"}'),
  ('microsoft word', '{word,winword,"ms word","microsoft word","microsoft office word"}'),
  ('microsoft powerpoint', '{powerpoint,powerpnt,"ms powerpoint","microsoft powerpoint","microsoft office powerpoint"}'),
  ('microsoft outlook', '{outlook,olk,"ms outlook","microsoft outlook","microsoft office outlook","outlook for windows"}'),
  ('microsoft access', '{msaccess,"ms access","microsoft access","microsoft office access"}'),
  ('microsoft onenote', '{onenote,"ms onenote","microsoft onenote"}'),
  ('microsoft teams', '{teams,"ms teams",ms-teams,msteams,"microsoft teams","microsoft teams (work or school)"}'),
  ('windows explorer', '{explorer,"file explorer","windows explorer"}'),
  ('paint', '{paint,mspaint,"ms paint","microsoft paint"}'),
  ('calculator', '{calculator,calc,calculatorapp,"windows calculator"}'),
  ('snipping tool', '{"snipping tool",snippingtool}'),
  ('windows command processor', '{cmd,"command prompt","windows command processor"}'),
  ('windows media player', '{wmplayer,"windows media player"}'),
  ('tallyprime', '{tallyprime,"tally prime"}'),
  ('tally.erp 9', '{"tally erp 9","tally.erp 9","tally.erp9"}'),
  ('whatsapp', '{whatsapp,"whatsapp desktop","whatsapp beta","whatsapp for windows"}'),
  ('telegram desktop', '{telegram,"telegram desktop"}'),
  ('vlc media player', '{vlc,"vlc player","vlc media player"}'),
  ('adobe acrobat', '{acrobat,acrord32,"adobe acrobat","adobe acrobat dc","adobe acrobat reader","adobe acrobat reader dc","adobe reader"}'),
  ('zoom workplace', '{zoom,"zoom meetings","zoom workplace"}'),
  ('visual studio code', '{code,"vs code",vscode,"visual studio code"}'),
  ('google drive', '{googledrivefs,"google drive","google drive for desktop"}')
) a (app, names) cross join lateral unnest(a.names::text[]) s;

create function app.tidy_app(name text) returns text
language sql immutable strict set search_path = '' as $$
  select coalesce(nullif(trim(regexp_replace(regexp_replace(lower(trim(name)), '\s*\((32|64)[ -]?bit\)$', ''), '\.(exe|root)$', '')), ''), lower(trim(name)));
$$;

/** The other names, in small letters, under which an app may stand on a list. */
create function app.also_called(name text) returns setof text
language sql stable strict set search_path = '' as $$
  with tidy as (select app.tidy_app(name) as said),
  app as (select coalesce((select a.app from app.app_aliases a where a.said = t.said), t.said) as name, t.said from tidy t),
  names as (
    select x.said from app x
    union select x.name from app x
    union select a.said from app x join app.app_aliases a on a.app = x.name)
  select n.said || e.ending from names n cross join (values (''), ('.exe'), ('.root')) e (ending)
    where n.said || e.ending <> lower(also_called.name);
$$;

-- 3. Which lists count for whom, and what they say.

/** The levels: 1 person, 2 device, 3 team, 4 area, 5 location, 6 whole company, and 7 for the company's own list. */
create function app.lists_over(customer uuid, person uuid, area uuid, teams uuid[], device uuid, only_list uuid default null)
returns table (list uuid, level smallint)
language sql stable set search_path = '' as $$
  with place as (select a.id, a.location_id, lower(a.name) as name from public.areas a where a.entity_id = customer and a.id = area)
  select p.id, min(case i.kind when 'person' then 1 when 'device' then 2 when 'team' then 3 when 'area' then 4 when 'same_area' then 4
      when 'location' then 5 else 6 end)::smallint
  from public.productivity_profiles p
  join public.scope_items i on i.entity_id = customer and i.scope_set_id = p.scope_set_id
  left join place on true
  where p.entity_id = customer and p.removed_at is null and (only_list is null or p.id = only_list)
    and case i.kind
      when 'all' then true
      when 'location' then i.target_id = place.location_id
      when 'area' then i.target_id = place.id
      when 'same_area' then place.location_id = any (i.location_ids) and exists (
        select from public.areas n where n.entity_id = customer and n.id = i.target_id and lower(n.name) = place.name)
      when 'team' then i.target_id = any (teams)
      when 'person' then i.target_id = person
      when 'device' then i.target_id = device end
  group by p.id having bool_and(i.side = 'include');
$$;

/** By what a day is judged: `lists` with their levels, and on which of the devices each of them counts. 0: on all. */
create type app.basis as (devices uuid[], lists uuid[], levels smallint[], on_device smallint[], exact boolean);
comment on column app.basis.exact is 'A day from before 26 December 2026: an app counts under its own name only, as it did then.';

/** One line for each list and each device on which it counts. */
create function app.spread(b app.basis) returns table (list uuid, level smallint, k smallint)
language sql immutable set search_path = '' as $$
  select l.list, l.level, g::smallint
  from unnest(b.lists, b.levels, b.on_device) l (list, level, k)
  cross join lateral generate_series(case l.k when 0 then 1 else l.k end,
    case l.k when 0 then greatest(cardinality(b.devices), 1) else l.k end) g;
$$;

/** The same said in one way only, so that days that are alike look alike. */
create function app.as_basis(devices uuid[], lists uuid[], levels smallint[], on_device smallint[]) returns app.basis
language sql immutable set search_path = '' as $$
  with folded as (
    select s.list, s.level, case when count(*) = greatest(cardinality(devices), 1) then array[0]::smallint[] else array_agg(s.k) end as ks
    from app.spread(row(devices, lists, levels, on_device, false)::app.basis) s group by s.list, s.level
  )
  select row(coalesce(devices, '{}'), coalesce(array_agg(f.list order by f.level, f.list, k), '{}'),
    coalesce(array_agg(f.level order by f.level, f.list, k), '{}'),
    coalesce(array_agg(k order by f.level, f.list, k), '{}'), false)::app.basis
  from folded f cross join lateral unnest(f.ks) k;
$$;

create function app.basis_over(customer uuid, person uuid, area uuid, teams uuid[], devices uuid[], only_list uuid default null) returns app.basis
language sql stable set search_path = '' as $$
  select app.as_basis(basis_over.devices, array_agg(l.list), array_agg(l.level), array_agg(d.k::smallint))
  from unnest(case when cardinality(basis_over.devices) > 0 then basis_over.devices else array[null]::uuid[] end) with ordinality d (id, k)
  cross join lateral app.lists_over(customer, person, area, teams, d.id, only_list) l;
$$;

/** What a day that is written down was judged by. Before 26 December 2026 its teams and its person's profile stood together. */
create function app.basis_in(d public.daily_summaries) returns app.basis
language sql stable set search_path = '' as $$
  select case when d.lists is not null then row(d.devices, d.lists, d.list_levels, d.on_device, false)::app.basis
    else (select row((x.b).devices, (x.b).lists, (x.b).levels, (x.b).on_device, true)::app.basis from (
      select app.as_basis(array_remove(array[d.device_id], null), array_agg(p.id),
        array_agg(case when p.was_team_list then 3 else 1 end::smallint), array_agg(0::smallint)) as b
      from public.productivity_profiles p where p.entity_id = d.entity_id and p.id = any (d.team_ids)) x) end;
$$;

/**
 * By what a day is judged now. A day before today keeps what it was judged by, also when it still goes on for someone who works at
 * night. Only a device that wasn't heard of then is looked at as it is today.
 */
create function app.basis_of(customer uuid, person uuid, device uuid, day date, teams uuid[], area uuid, devices uuid[])
returns app.basis
language plpgsql stable set search_path = '' as $$
declare
  was constant public.daily_summaries := app.day_known(customer, person, device, day);
  known app.basis;
  more app.basis;
  others uuid[];
begin
  if was.id is null or (was.day_to > now() and day >= app.first_day(customer, 'today')) then
    return app.basis_over(customer, person, area, teams, devices);
  end if;
  known := app.basis_in(was);
  others := array(select d from unnest(devices) d where d <> all (known.devices) order by d);
  if known.exact then
    known.devices := known.devices || others;
    return known;
  elsif cardinality(others) = 0 then
    return known;
  end if;
  more := app.basis_over(customer, person, coalesce(was.placed_in, area), teams, others);
  -- No device had told anything about that day. What is for the person was known, and what is for these devices comes to it.
  if cardinality(known.devices) = 0 then
    return (select app.as_basis(others, array_agg(l.list), array_agg(l.level), array_agg(l.k)) from (
      select s.list, s.level, o.k::smallint as k from app.spread(known) s cross join unnest(others) with ordinality o (id, k)
        where not exists (select from public.productivity_profiles p
          join public.scope_items i on i.entity_id = customer and i.scope_set_id = p.scope_set_id
          where p.id = s.list and i.side = 'exclude' and i.kind = 'device' and i.target_id = o.id)
      union select m.list, m.level, m.k from app.spread(more) m where m.level = 2) l);
  end if;
  return (select app.as_basis(known.devices || others, array_agg(l.list), array_agg(l.level), array_agg(l.k))
    from (select * from app.spread(known)
      union all select m.list, m.level, (m.k + cardinality(known.devices))::smallint from app.spread(more) m) l);
end $$;

/**
 * What each list says on a day about each name: the entry that is nearest to the name. For an app that is its own name, then another
 * name of the same app. For a website it is the closest address above it, then its kind. Then the longest part of the name, and
 * last "everything else". The company's list has no id. `exact`: an app only under its own name.
 */
create function app.said(customer uuid, day date, lists uuid[], kinds text[], names text[], exact boolean default false)
returns table (kind text, name text, list uuid, verdict text, entry_kind text, entry text)
language sql stable set search_path = '' as $$
  with asked as materialized (select distinct a.kind, a.name from unnest(kinds, names) a (kind, name)),
  looked as materialized (
    select a.kind, a.name, 'app' as entry_kind, n.said, n.place, 0 as long from asked a
      cross join lateral (select lower(a.name) as said, 1 as place union all select o, 2 from app.also_called(a.name) o where not coalesce(exact, false)) n
      where a.kind = 'app'
    union all
    select a.kind, a.name, l.entry_kind, l.said, l.place, length(a.above) from (
      select k.kind, k.name, array_to_string(p.parts[n:], '.') as above from asked k
      cross join lateral (select string_to_array(lower(k.name), '.') as parts) p
      cross join lateral generate_series(1, cardinality(p.parts)) n where k.kind = 'site') a
    cross join lateral (select 'site' as entry_kind, a.above as said, 1 as place
      union all select 'category', lower(c.name), 3 from app.site_categories c where a.above = any (c.sites)) l
  ),
  live as materialized (
    select g.id, g.list_id, g.verdict from public.productivity_groups g
    where g.entity_id = customer and (g.list_id is null or g.list_id = any (lists))
  ),
  wide as materialized (
    select l.list_id, l.verdict, i.kind, i.name from public.productivity_items i join live l on l.id = i.group_id
    where i.entity_id = customer and i.kind in ('word', 'rest')
      and coalesce(i.from_day <= said.day, true) and coalesce(i.to_day > said.day, true)
  ),
  hits as (
    select k.kind, k.name, l.list_id, l.verdict, i.kind as entry_kind, i.name as entry, k.place, k.long
    from looked k
    join public.productivity_items i on i.entity_id = customer and i.kind = k.entry_kind and lower(i.name) = k.said
      and coalesce(i.from_day <= said.day, true) and coalesce(i.to_day > said.day, true)
    join live l on l.id = i.group_id
    union all
    select a.kind, a.name, w.list_id, w.verdict, w.kind, w.name, case w.kind when 'word' then 4 else 5 end, length(w.name)
    from asked a join wide w on w.kind = 'rest' or strpos(lower(a.name), w.name) > 0
  )
  select distinct on (h.kind, h.name, h.list_id) h.kind, h.name, h.list_id, h.verdict, h.entry_kind, h.entry from hits h
  order by h.kind, h.name, h.list_id, h.place, h.long desc, array_position(array['productive', 'neutral', 'unproductive'], h.verdict);
$$;

/**
 * Which list decides: the closest one that says something. Of two that are equally close, one that names it goes before one
 * that says "everything else", and then the more allowing one wins. `on_devices` says for each name on which of the day's devices it
 * was used. Without a `level` nothing was said.
 */
create function app.judge(customer uuid, day date, lists uuid[], levels smallint[], on_device smallint[], on_devices smallint[],
  kinds text[], names text[], exact boolean default false)
returns table (k smallint, kind text, name text, verdict text, list uuid, level smallint, entry_kind text, entry text)
language sql stable set search_path = '' as $$
  with asked as materialized (select distinct a.k, a.kind, a.name from unnest(on_devices, kinds, names) a (k, kind, name)),
  told as materialized (select * from app.said(customer, judge.day, lists, kinds, names, judge.exact)),
  close as (select * from unnest(lists, levels, on_device) l (list, level, k) union all select null, 7::smallint, 0::smallint),
  best as (
    select distinct on (a.k, a.kind, a.name) a.k, a.kind, a.name, t.verdict, t.list, c.level, t.entry_kind, t.entry
    from asked a join told t on t.kind = a.kind and t.name = a.name
    join close c on c.list is not distinct from t.list and c.k in (0, a.k)
    order by a.k, a.kind, a.name, c.level, t.entry_kind = 'rest', array_position(array['productive', 'neutral', 'unproductive'], t.verdict), t.list
  )
  select a.k, a.kind, a.name, coalesce(b.verdict, 'neutral'), b.list, b.level, b.entry_kind, b.entry
  from asked a left join best b on b.k = a.k and b.kind = a.kind and b.name = a.name;
$$;

/** What an app or a website counts as for someone now. */
create or replace function app.verdict_of(customer uuid, person uuid, app_name text, site_host text) returns text
language sql stable set search_path = '' as $$
  select j.verdict from app.basis_over(customer, person, (select u.area_id from public.users u where u.id = person), app.teams_of(customer, person), '{}') b
  cross join lateral app.judge(customer, (now() at time zone 'UTC')::date + 1, b.lists, b.levels, b.on_device, '{1}',
    array[case when site_host is null then 'app' else 'site' end], array[coalesce(site_host, app_name)]) j;
$$;

/** The apps of a day that is written down, with what they counted as. */
create function app.day_apps(d public.daily_summaries) returns table (id int, minutes int, verdict text)
language sql stable set search_path = '' as $$
  with used as materialized (
    select a.id, a.minutes, coalesce(a.k, 1::smallint) as k, s.kind, s.name
    from unnest(d.apps, d.app_min, d.app_device) a (id, minutes, k) join app.apps_seen s on s.entity_id = d.entity_id and s.id = a.id
  )
  select u.id, sum(u.minutes)::int, j.verdict from app.basis_in(d) b
  cross join lateral app.judge(d.entity_id, d.day, b.lists, b.levels, b.on_device, (select array_agg(o.k order by o.id, o.k) from used o),
    (select array_agg(o.kind order by o.id, o.k) from used o), (select array_agg(o.name order by o.id, o.k) from used o), b.exact) j
  join used u on u.k = j.k and u.kind = j.kind and u.name = j.name
  group by u.id, j.verdict;
$$;

-- 4. Working out a day.

create or replace function app.teams_of(customer uuid, person uuid) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select m.team_id from public.team_members m where m.entity_id = customer and m.user_id = person order by m.team_id);
$$;

-- Each app with the device that it was used on.
drop function app.apps_of(uuid, uuid, uuid, tstzrange);
create function app.apps_of(customer uuid, person uuid, device uuid, hours tstzrange)
returns table (minute_at timestamp with time zone, kind text, name text, detail text, seconds numeric, device_id uuid)
language sql stable set search_path = '' set enable_nestloop = off as $$
  with pieces as materialized (
    select a.device_id, a.started_at, a.ended_at, a.app_name, a.site_host, coalesce(a.site_address, a.window_title) as detail
    from public.app_usage a
    where person is not null and a.entity_id = customer and a.person_id = person
      and a.started_at > lower(hours) - interval '1 hour' and a.started_at < upper(hours)
    union all
    select a.device_id, a.started_at, a.ended_at, a.app_name, a.site_host, coalesce(a.site_address, a.window_title)
    from public.app_usage a
    where person is null and a.entity_id = customer and a.device_id = device and a.person_id is null
      and a.started_at > lower(hours) - interval '1 hour' and a.started_at < upper(hours)
  ),
  cut as materialized (
    select p.*, g.at from pieces p
    cross join lateral generate_series(date_trunc('minute', p.started_at), p.ended_at, interval '1 minute') g (at)
    where p.ended_at > g.at
  ),
  mine as materialized (select * from app.minutes_of(customer, person, device, hours) m where m.state = 'active')
  select m.minute_at, case when p.site_host is null then 'app' else 'site' end, coalesce(app.without_www(p.site_host), p.app_name),
    p.detail, extract(epoch from least(p.ended_at, m.minute_at + interval '1 minute') - greatest(p.started_at, m.minute_at)), m.device_id
  from cut p join mine m on m.minute_at = p.at and m.device_id = p.device_id;
$$;

create or replace function app.sum_day(customer uuid, person uuid, device uuid, day date)
returns void
language plpgsql set search_path = '' as $$
declare
  frame constant record := app.frame_of(customer, person, device, day);
  hours constant tstzrange := frame.hours;
  teams constant uuid[] := frame.teams;
  zone constant text := frame.zone;
  -- A day that is over keeps the shifts that it had.
  was constant public.daily_summaries := app.day_over(customer, person, device, day);
  shifts constant jsonb := case when was.id is null then app.permitted_shifts(customer, teams) else was.shifts end;
  breaks_allowed constant public.break_policies := app.break_rule(customer, hours);
  day_state text := case when now() < upper(hours) then 'partial' else 'complete' end;
  rule record;
  s record;
  used record;
  split record;
  basis app.basis;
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
    (array_agg(m.area_id order by m.minute_at desc))[1] as area_id,
    coalesce(array_agg(distinct m.device_id), '{}') as devices
  into s from app.minutes_of(customer, person, device, hours) m;
  -- The day is over by the clock but goes on for this person, who works at night. The job that closes days came too early,
  -- so it is closed 2 hours after it ends.
  if day_state = 'partial' and now() > (day + 1)::timestamp at time zone zone and not exists (
      select from app.days_to_sum w where w.entity_id = customer and w.day = sum_day.day and w.due_at > now()
        and w.person_id is not distinct from person and w.device_id is not distinct from device)
  then
    insert into app.days_to_sum (entity_id, person_id, device_id, day, due_at)
      values (customer, person, device, day, upper(hours) + interval '2 hours');
  end if;

  if s.minutes = 0 then
    -- Not zero: nobody knows. A device that was in contact after the day had simply nothing to tell.
    if day_state = 'partial' or not exists (
        select from public.device_assignments a join public.devices p on p.id = a.device_id
        where a.entity_id = customer and a.starts_at < upper(hours) and coalesce(a.ends_at > lower(hours), true)
          and case when person is not null then a.person_id = person else a.device_id = device end)
      or exists (
        select from public.device_assignments a join public.devices p on p.id = a.device_id
        where a.entity_id = customer and a.starts_at < upper(hours) and coalesce(a.ends_at > lower(hours), true)
          and case when person is not null then a.person_id = person else a.device_id = device end
          and p.last_seen_at >= upper(hours))
    then
      delete from public.daily_summaries d where d.entity_id = customer and d.day = sum_day.day
        and d.person_id is not distinct from person and d.device_id is not distinct from device;
      delete from public.alerts a where a.entity_id = customer and a.person_id = person and a.day = sum_day.day and a.type = 'over_break';
      return;
    end if;
    day_state := 'no_data';
  end if;

  basis := app.basis_of(customer, person, device, day, teams, case when person is not null then
      (select u.area_id from public.users u where u.id = person)
    else coalesce(s.area_id, (select p.area_id from public.devices p where p.id = device)) end,
    -- A device's day has that device, also when it told nothing.
    case when device is not null then array[device] else s.devices end);
  -- A minute has one device, so each app of a minute has one too.
  with front as (
    select distinct on (t.minute_at) t.kind, t.name, t.device_id from (
      select a.minute_at, a.device_id, a.kind, lower(a.name) as same, min(a.name) as name, sum(a.seconds) as seconds
      from app.apps_of(customer, person, device, hours) a group by a.minute_at, a.device_id, a.kind, lower(a.name)) t
    order by t.minute_at, t.seconds desc, t.same
  ),
  minutes as (
    select f.kind, min(f.name) as name, array_position(basis.devices, f.device_id)::smallint as k, count(*)::int as minutes
    from front f group by f.kind, lower(f.name), f.device_id)
  select coalesce(array_agg(m.kind order by m.kind, m.name, m.k), '{}') as kinds, coalesce(array_agg(m.name order by m.kind, m.name, m.k), '{}') as names,
      coalesce(array_agg(m.minutes order by m.kind, m.name, m.k), '{}') as minutes, coalesce(array_agg(m.k order by m.kind, m.name, m.k), '{}') as ks
    into used from minutes m;
  perform app.note_names(customer, used.kinds, used.names, true);
  with mine as (
    select a.id, a.kind, a.name, u.minutes, u.k from unnest(used.kinds, used.names, used.minutes, used.ks) u (kind, name, minutes, k)
    join app.apps_seen a on a.entity_id = customer and a.kind = u.kind and lower(a.name) = lower(u.name)
  )
  select coalesce(array_agg(m.id order by m.id, m.k), '{}') as apps, coalesce(array_agg(m.minutes order by m.id, m.k), '{}') as minutes,
      case when cardinality(basis.devices) > 1 and not basis.exact then coalesce(array_agg(m.k order by m.id, m.k), '{}') end as ks,
      coalesce(sum(m.minutes) filter (where j.verdict = 'productive'), 0) as productive,
      coalesce(sum(m.minutes) filter (where j.verdict = 'unproductive'), 0) as unproductive
    into split from mine m
    join app.judge(customer, day, basis.lists, basis.levels, basis.on_device, (select array_agg(n.k order by n.id, n.k) from mine n),
      (select array_agg(n.kind order by n.id, n.k) from mine n), (select array_agg(n.name order by n.id, n.k) from mine n), basis.exact) j
      on j.k = m.k and j.kind = m.kind and j.name = m.name;

  select * into shift from app.nearest_shift(shifts, zone, hours, day, s.first_at);
  select * into rests from app.breaks_of(customer, person, device, zone, day, breaks_allowed,
    tstzmultirange(tstzrange(s.first_at, s.last_at)) - coalesce(s.at_work, '{}') - coalesce(s.private_time, '{}'));

  delete from public.daily_summaries d where d.entity_id = customer and d.day = sum_day.day
    and d.person_id is not distinct from person and d.device_id is not distinct from device;
  insert into public.daily_summaries (entity_id, day, person_id, device_id, area_id, state, first_at, last_at, worked_min, idle_min,
      private_min, productive_min, neutral_min, unproductive_min, keys, typing_keys, typing_min, clicks, mouse_min, idle_discarded,
      time_zone, day_from, day_to, team_ids, apps, app_min, shifts, shift_from, shift_to, late_after, is_late, extra_min,
      away, breaks, break_min, devices, lists, list_levels, on_device, app_device, placed_in)
    values (customer, sum_day.day, person, device,
      case when device is not null then coalesce(s.area_id, (select p.area_id from public.devices p where p.id = device)) end, day_state,
      app.rounded(s.first_at, rule.rounding_minutes, zone), app.rounded(s.last_at, rule.rounding_minutes, zone), s.worked, s.idle, s.private,
      split.productive, s.worked - split.productive - split.unproductive, split.unproductive, s.keys, s.typing_keys, s.typing, s.clicks,
      s.mouse, rule.discard_idle, zone, lower(hours), upper(hours), teams, split.apps, split.minutes,
      shifts, shift.from_at, shift.to_at, shift.late_after,
      -- Late by the real time and by the rounded one, so rounding never makes someone late.
      least(s.first_at, app.rounded(s.first_at, rule.rounding_minutes, zone)) > shift.late_after,
      case when shift.from_at is null then 0
        else app.minutes_in(s.at_work - tstzmultirange(tstzrange(shift.from_at, shift.to_at))) end,
      rests.away, rests.breaks, app.minutes_in(rests.breaks),
      -- A day from before 26 December 2026 stays one, until someone has it counted again.
      case when not basis.exact then basis.devices end, case when not basis.exact then basis.lists end,
      case when not basis.exact then basis.levels end, case when not basis.exact then basis.on_device end, split.ks,
      case when person is not null then coalesce(was.placed_in, (select u.area_id from public.users u where u.id = person)) end);
  perform app.note_over_break(customer, person, day, breaks_allowed, rests.lunch, rests.breaks);
end $$;

create or replace function app.timed_minutes(customer uuid, person uuid, day date, hours tstzrange, zone text, teams uuid[])
returns table (minute_at timestamp with time zone, keys integer, clicks integer, device_id uuid, hour integer, slot integer, kind text)
language plpgsql stable set search_path = '' as $$
declare
  basis app.basis;
begin
  basis := app.basis_of(customer, person, null, day, teams, (select u.area_id from public.users u where u.id = person),
    array(select distinct m.device_id from app.minutes_of(customer, person, null, hours) m));
  return query with pieces as materialized (select * from app.apps_of(customer, person, null, hours)),
    names as (select distinct array_position(basis.devices, p.device_id)::smallint as k, p.kind, p.name from pieces p),
    verdicts as materialized (
      select j.* from app.judge(customer, timed_minutes.day, basis.lists, basis.levels, basis.on_device, (select array_agg(n.k order by n.kind, n.name, n.k) from names n),
        (select array_agg(n.kind order by n.kind, n.name, n.k) from names n), (select array_agg(n.name order by n.kind, n.name, n.k) from names n), basis.exact) j
    ),
    -- As in app.sum_day.
    front as (
      select distinct on (t.minute_at) t.minute_at, t.kind, t.name, array_position(basis.devices, t.device_id)::smallint as k from (
        select p.minute_at, p.device_id, p.kind, lower(p.name) as same, min(p.name) as name, sum(p.seconds) as seconds
        from pieces p group by p.minute_at, p.device_id, p.kind, lower(p.name)) t
      order by t.minute_at, t.seconds desc, t.same
    ),
    judged as (select f.minute_at, v.verdict from front f join verdicts v on v.k = f.k and v.kind = f.kind and v.name = f.name),
    recorded as materialized (select m.* from app.minutes_of(customer, person, null, hours) m),
    rests as (select d.breaks from public.daily_summaries d
      where d.entity_id = customer and d.person_id = person and d.day = timed_minutes.day),
    minutes as (
      select m.minute_at, case when m.minute_at <@ (select r.breaks from rests r) then 'break' else m.state end as state,
        m.keys, m.clicks, m.device_id
      from recorded m
      union all
      select g.at, 'break', 0, 0, null from rests r cross join unnest(r.breaks) b
        cross join generate_series(lower(b), upper(b) - interval '1 minute', interval '1 minute') g (at)
        where not exists (select from recorded m where m.minute_at = g.at)
    )
    select m.minute_at, m.keys, m.clicks, m.device_id, extract(hour from m.minute_at at time zone zone)::int,
      extract(hour from m.minute_at at time zone zone)::int * 60
        + extract(minute from m.minute_at at time zone zone)::int / 10 * 10,
      case when m.state = 'active' then coalesce(j.verdict, 'neutral') else m.state end
    from minutes m left join judged j on j.minute_at = m.minute_at;
end $$;

create or replace function public.person_day(who text, on_day date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  mine constant uuid[] := app.my_person_ids();
  my_devices constant uuid[] := case when app.can('devices.view') then app.my_device_ids() end;
  person public.users;
  frame record;
  zone text;
  hours tstzrange;
  basis app.basis;
  my_lists constant uuid[] := case when app.can('profiles.view') then app.my_profile_ids() end;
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
  basis := app.basis_of(customer, person.id, null, on_day, frame.teams, person.area_id,
    array(select distinct m.device_id from app.minutes_of(customer, person.id, null, hours) m));

  return (
    with pieces as materialized (select * from app.apps_of(customer, person.id, null, hours)),
    names as (select distinct array_position(basis.devices, p.device_id)::smallint as k, p.kind, p.name from pieces p),
    verdicts as materialized (
      select j.* from app.judge(customer, on_day, basis.lists, basis.levels, basis.on_device, (select array_agg(n.k order by n.kind, n.name, n.k) from names n),
        (select array_agg(n.kind order by n.kind, n.name, n.k) from names n), (select array_agg(n.name order by n.kind, n.name, n.k) from names n), basis.exact) j
    ),
    timed as materialized (select * from app.timed_minutes(customer, person.id, on_day, hours, zone, frame.teams)),
    slots as (
      select distinct on (k.slot) k.slot, k.kind from (
        select t.slot, t.kind, count(*) as minutes from timed t group by t.slot, t.kind) k
      order by k.slot, k.minutes desc,
        array_position(array['productive', 'neutral', 'unproductive', 'private', 'break', 'idle', 'locked'], k.kind)
    ),
    slot_devices as (
      select distinct on (k.slot) k.slot, case when p.id = any (my_devices) then p.number end as number from (
        select t.slot, t.device_id, count(*) as minutes from timed t group by t.slot, t.device_id) k
      join public.devices p on p.id = k.device_id
      order by k.slot, k.minutes desc, p.sequence
    ),
    places as (
      select p.name, p.kind = 'site' as site, v.verdict, v.list, v.level, v.entry_kind, v.entry, p.detail, sum(p.seconds) as seconds
      from pieces p join verdicts v on v.k = array_position(basis.devices, p.device_id) and v.kind = p.kind and v.name = p.name
      group by 1, 2, 3, 4, 5, 6, 7, 8
    ),
    apps as (
      select p.name, p.site, p.verdict, round(sum(p.seconds))::int as seconds,
        (array_agg(p.detail order by p.seconds desc, p.detail) filter (where p.detail is not null))[1] as detail,
        -- Which list decided. Its name is for those who may see it.
        (array_agg(jsonb_build_object('list', l.name, 'level', p.level, 'kind', p.entry_kind, 'entry', p.entry) order by p.seconds desc)
          filter (where p.level is not null and my_lists is not null and (p.list is null or p.list = any (my_lists))))[1] as by
      from places p left join public.productivity_profiles l on l.id = p.list group by p.name, p.site, p.verdict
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
      'slots', (select coalesce(jsonb_agg(jsonb_build_object('minute', s.slot, 'kind', s.kind, 'device', p.number)
        order by s.slot), '[]') from slots s left join slot_devices p on p.slot = s.slot),
      'hours', (select coalesce(jsonb_agg(to_jsonb(h) order by h.hour), '[]') from (
        select t.hour, sum(t.keys) as keys, sum(t.clicks) as clicks from timed t
        group by t.hour having sum(t.keys + t.clicks) > 0) h),
      'apps', (select coalesce(jsonb_agg(to_jsonb(a) - 'place' order by a.place), '[]') from listed a where a.place <= 200),
      'more_apps', (select case when count(*) > 0 then jsonb_build_object('count', count(*), 'seconds', sum(a.seconds)) end
        from listed a where a.place > 200),
      'devices', case when my_devices is not null then (select coalesce(jsonb_agg(jsonb_build_object('number', p.number, 'windows_name', p.windows_name,
          'device_use', p.device_use, 'ownership', p.ownership, 'seat_state', p.seat_state, 'last_seen_at', p.last_seen_at)
        order by p.sequence), '[]') from app.devices_of(person.id) p where p.id = any (my_devices)) end,
      -- What they said they were doing while the device was idle.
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
            and x.type <> all ((select app.gone_alert_types(customer))::text[])
            and case when x.day is null then x.fired_at >= lower(hours) and x.fired_at < upper(hours) else x.day = on_day end
          order by x.fired_at, x.id limit 200) a) end,
      'week', (select jsonb_agg(jsonb_build_object('day', g.day, 'worked', d.worked_min, 'productive', d.productive_min)
          order by g.day)
        from (select today.day - n as day from (select app.day_of(person.id, null, now()) as day) today,
          generate_series(1, 7) n) g
        left join public.daily_summaries d on d.entity_id = customer and d.person_id = person.id and d.day = g.day
          and d.state <> 'no_data')));
end $$;

create or replace function app.check_timer(entry timer_entries)
returns void
language plpgsql set search_path = '' as $$
declare
  person constant public.users := (select u from public.users u where u.id = entry.person_id);
  task constant public.tasks := (select t from public.tasks t where t.id = entry.task_id);
  begins constant timestamptz := greatest(entry.started_at, person.task_check_from,
    (select e.task_check_from from public.entities e where e.id = entry.entity_id));
  hours constant tstzrange := tstzrange(begins, greatest(begins, coalesce(entry.ended_at, app.clock())));
  names constant text[] := app.expected_on(task);
  limits record;
  on_times tstzmultirange;
  with_private tstzmultirange;
  found_now jsonb;
  on_day date;
  basis app.basis;
begin
  -- Without an expected list there is nothing to compare with.
  if not app.is_checked(person) or names = '{}' or isempty(hours) then
    return;
  end if;
  limits := app.limits_for(person, task);
  select coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, upper(hours)))) filter (where s.kind = 'work'), '{}')
        * tstzmultirange(hours),
      coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, upper(hours)))), '{}') * tstzmultirange(hours)
    into on_times, with_private from public.timer_segments s
    where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind in ('work', 'private');

  on_day := app.day_of(entry.person_id, null, entry.started_at);
  basis := app.basis_of(entry.entity_id, entry.person_id, null, on_day, app.teams_of(entry.entity_id, entry.person_id), person.area_id,
    array(select distinct m.device_id from app.minutes_of(entry.entity_id, entry.person_id, null,
      tstzrange(date_trunc('minute', lower(hours)), upper(hours))) m));
  with whole as (
    select tstzrange(date_trunc('minute', lower(hours)), upper(hours)) as hours
  ),
  minutes as materialized (
    -- The part of each minute in which the timer ran. For Private time also that in which it waited because of it.
    select m.minute_at, m.state, m.device_id, (
      select coalesce(sum(extract(epoch from upper(r) - lower(r))), 0) / 60
      from unnest(case m.state when 'private' then with_private else on_times end * tstzmultirange(tstzrange(m.minute_at, m.minute_at + interval '1 minute'))) r) as share
    from whole w, app.minutes_of(entry.entity_id, entry.person_id, null, w.hours) m
  ),
  used as (
    select a.kind, a.name, array_position(basis.devices, m.device_id)::smallint as k, sum(a.seconds * m.share) as seconds, bool_or(coalesce(w.ownership = 'employee', false)) as is_work_account
    from whole, app.apps_of(entry.entity_id, entry.person_id, null, whole.hours) a
    join minutes m on m.minute_at = a.minute_at and m.share > 0
    left join lateral (
      select s.ownership from public.device_assignments s
      where s.entity_id = entry.entity_id and s.device_id = m.device_id and s.account_id is null and s.starts_at <= a.minute_at
      order by s.starts_at desc limit 1) w on true
    group by a.kind, a.name, m.device_id
  ),
  judged as (
    select u.*, case when app.is_expected(names, u.kind, u.name) then 'expected'
      when j.verdict = 'unproductive' then 'not_allowed'
      -- Neutral is also the word for what is on no list at all.
      when j.verdict = 'neutral' and coalesce(j.entry_kind = 'rest', true) then 'not_allowed'
      else 'allowed_not_expected' end as tier
    from used u
    join app.judge(entry.entity_id, on_day, basis.lists, basis.levels, basis.on_device, (select array_agg(o.k order by o.kind, o.name, o.k) from used o),
      (select array_agg(o.kind order by o.kind, o.name, o.k) from used o), (select array_agg(o.name order by o.kind, o.name, o.k) from used o), basis.exact) j
      on j.k = u.k and j.kind = u.kind and j.name = u.name
  ),
  results as (
    select j.name, j.tier, max(j.seconds) as seconds, bool_or(j.is_work_account) as is_work_account from (
      select u.kind, u.name, u.tier, sum(u.seconds) as seconds, bool_or(u.is_work_account) as is_work_account
      from judged u group by u.kind, u.name, u.tier) j
    where j.seconds > 60 * case j.tier when 'not_allowed' then limits.short_minutes else limits.long_minutes end
    group by j.name, j.tier
    union all
    select 'Private time', 'private', sum(m.share) * 60, false from minutes m where m.state = 'private' having round(sum(m.share) * 60) > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'tier', r.tier, 'minutes', ceil(round(r.seconds) / 60),
    'is_work_account', r.is_work_account)), '[]') into found_now from results r;

  -- What was found before the check was switched off and on again stays. This look doesn't reach that far back.
  delete from public.task_checks c
    where c.entity_id = entry.entity_id and c.timer_entry_id = entry.id and c.state in ('open', 'fine') and begins = entry.started_at
      and not exists (select from jsonb_to_recordset(found_now) f (name text, tier text)
        where f.name = c.app_or_site and f.tier = c.tier);
  insert into public.task_checks (entity_id, timer_entry_id, task_id, person_id, day, app_or_site, minutes, tier, state, is_work_account)
    select entry.entity_id, entry.id, entry.task_id, entry.person_id, on_day, f.name,
      f.minutes, f.tier, case when f.tier in ('expected', 'private') then 'fine' else 'open' end, f.is_work_account
    from jsonb_to_recordset(found_now) f (name text, tier text, minutes int, is_work_account boolean)
    where not exists (select from public.task_checks c
      where c.entity_id = entry.entity_id and c.timer_entry_id = entry.id and c.app_or_site = f.name
        and c.state in ('accepted_once', 'added_to_list'))
    on conflict (entity_id, timer_entry_id, tier, app_or_site) do update
      set minutes = case when begins = entry.started_at then excluded.minutes else greatest(task_checks.minutes, excluded.minutes) end,
        is_work_account = excluded.is_work_account
      where task_checks.state in ('open', 'fine');
end $$;

create or replace function app.note_apps(d daily_summaries)
returns void
language plpgsql set search_path = '' as $$
declare
  one record;
  still text[] := '{}';
begin
  if (select count(*) from (select from public.daily_summaries e where e.entity_id = d.entity_id and e.person_id = d.person_id
      and e.day < d.day and e.worked_min > 0 limit 5) known) = 5
  then
    for one in
      select s.id, s.name from app.day_apps(d) a
      join app.apps_seen s on s.id = a.id
      where a.verdict = 'unproductive' and a.minutes >= 5 and not exists (select from public.daily_summaries e where e.entity_id = d.entity_id and e.person_id = d.person_id
        and e.day < d.day and e.apps @> array[a.id])
      order by a.minutes desc, s.id limit 10
    loop
      still := still || one.id::text;
      perform app.flag(d, 'new_app', one.id::text, null, d.first_at, one.name, jsonb_build_object('app', one.name));
      -- A device that was offline can tell later that an earlier day was the first.
      delete from public.anomaly_flags f where f.entity_id = d.entity_id and f.person_id = d.person_id and f.kind = 'new_app'
        and f.mark = one.id::text and f.day > d.day;
    end loop;
  end if;
  perform app.unflag(d, 'new_app', still);
  still := '{}';
  for one in
    select s.id, s.name, sum(a.minutes)::int as minutes from unnest(d.apps, d.app_min) a (id, minutes) join app.apps_seen s on s.id = a.id
    where s.kind = 'app' and exists (select from unnest(app.input_tools()) t (part) where strpos(lower(s.name), t.part) > 0)
    group by s.id, s.name
  loop
    still := still || ('app ' || one.id);
    perform app.flag(d, 'steady_input', 'app ' || one.id, null, d.first_at, one.name, jsonb_build_object('app', one.name, 'minutes', one.minutes));
  end loop;
  delete from public.anomaly_flags f where f.entity_id = d.entity_id and f.person_id = d.person_id and f.day = d.day
    and f.kind = 'steady_input' and f.mark like 'app %' and f.mark <> all (still);
end $$;

create or replace function app.note_unproductive(d daily_summaries)
returns void
language plpgsql set search_path = '' as $$
declare
  most constant int := (app.alert_rule(d.entity_id, 'unproductive_apps')).limit_value;
begin
  if d.unproductive_min > most then
    insert into public.alerts (entity_id, person_id, type, day, fired_at, detail)
      select d.entity_id, d.person_id, 'unproductive_apps', d.day, least(d.last_at, now()),
        jsonb_strip_nulls(jsonb_build_object('minutes', d.unproductive_min, 'limit', most, 'name', (
          select s.name from app.day_apps(d) u join app.apps_seen s on s.id = u.id where u.verdict = 'unproductive'
          order by u.minutes desc, s.name limit 1)))
      on conflict (entity_id, person_id, day, type) where day is not null
      do update set detail = excluded.detail where alerts.detail is distinct from excluded.detail;
  else
    perform app.forget_alert(d.entity_id, d.person_id, d.day, 'unproductive_apps');
  end if;
end $$;

-- 5. Counting days again after a change.

drop function app.list_changed(uuid, uuid);
drop function app.judge_days(uuid, uuid, date, uuid, int);
drop function app.judge_ids(uuid, uuid[], int[]);
alter type app.recount_step add attribute missed boolean;

/** A day with this profile on it as it is for people now, seen from where the person stood on that day. */
create function app.rescoped(d public.daily_summaries, list uuid) returns app.basis
language plpgsql stable set search_path = '' as $$
declare
  was app.basis := app.basis_in(d);
  area constant uuid := coalesce(d.area_id, d.placed_in, (select u.area_id from public.users u where u.id = d.person_id));
begin
  -- A day from before 26 December 2026 doesn't say which device it was. Then it is the one that was used most.
  if d.person_id is not null and coalesce(cardinality(d.devices), 0) = 0 then
    was.devices := array(select m.device_id from public.activity_minutes m
      where m.entity_id = d.entity_id and m.person_id = d.person_id and m.minute_at >= d.day_from and m.minute_at < d.day_to
      group by m.device_id order by count(*) desc, m.device_id limit 1);
  end if;
  return (select app.as_basis(was.devices, array_agg(l.list), array_agg(l.level), array_agg(l.k)) from (
    select s.list, s.level, s.k from app.spread(was) s where s.list <> rescoped.list
    union all
    select s.list, s.level, s.k from app.spread(app.basis_over(d.entity_id, d.person_id, area, d.team_ids, was.devices, rescoped.list)) s) l);
end $$;

/**
 * Judges the days from `floor` on again, the newest first, `most` of them, from (from_day, from_id) on. Those that the list judged,
 * or all of them for the company's list. `scoped`: whom the list is for changed, so any day may have it now, or have lost it. Says
 * whether a day before today was passed over, because it was just being worked out. A day of today is worked out again anyway.
 */
create function app.judge_days(customer uuid, list uuid, floor date, scoped boolean, from_day date, from_id uuid, most int)
returns app.recount_step
language plpgsql set search_path = '' as $$
declare
  step app.recount_step;
  ids uuid[];
  -- Between two of these days nothing on a list changed, so the days between them are judged together.
  turns constant date[] := array(select distinct t from public.productivity_items i cross join lateral unnest(array[i.from_day, i.to_day]) t
    where i.entity_id = customer and t is not null);
begin
  select count(*), min(b.day), (array_agg(b.id order by b.day, b.id desc))[1], array_agg(b.id) into step.done, step.day, step.after_id, ids from (
    select d.id, d.day from public.daily_summaries d
    where d.entity_id = customer and (floor is null or d.day >= floor)
      and (scoped or list is null or list = any (coalesce(d.lists, d.team_ids)))
      and (from_day is null or d.day < from_day or (d.day = from_day and d.id > from_id))
    order by d.day desc, d.id limit most for no key update skip locked) b;
  -- The company's list is for everyone, so nobody comes to it or leaves it.
  if scoped and list is not null then
    step.missed := exists (select from public.daily_summaries d
      where d.entity_id = customer and (floor is null or d.day >= floor) and d.day < app.first_day(customer, 'today')
        and (from_day is null or d.day < from_day or (d.day = from_day and d.id > from_id))
        and (step.done < most or d.day > step.day or (d.day = step.day and d.id <= step.after_id)) and d.id <> all (coalesce(ids, '{}')));
    update public.daily_summaries d set devices = (n.b).devices, lists = (n.b).lists, list_levels = (n.b).levels, on_device = (n.b).on_device
      from (select o.id, app.rescoped(o, list) as b from public.daily_summaries o where o.id = any (ids) offset 0) n
      where d.id = n.id and row(d.devices, d.lists, d.list_levels, d.on_device, false)::app.basis is distinct from n.b;
  end if;
  -- Days that were judged by the same lists, with the same on them, are judged together.
  with days as materialized (
    select o.*, dense_rank() over (order by o.lists, o.list_levels, o.on_device, o.teams, o.turn) as no from (
      select d.id, d.lists, d.list_levels, d.on_device, case when d.lists is null then d.team_ids end as teams, d.apps, d.app_min, d.app_device,
        coalesce((select max(t) from unnest(turns) t where t <= d.day), '-infinity') as turn
      from public.daily_summaries d where d.id = any (ids) and cardinality(d.apps) > 0) o
  ),
  kinds_of_days as materialized (
    select k.no, k.turn, (k.b).lists, (k.b).levels, (k.b).on_device, (k.b).exact and not scoped as exact from (
      select one.no, one.turn, app.basis_in(d) as b
      from (select distinct on (x.no) x.no, x.turn, x.id from days x order by x.no) one
      join public.daily_summaries d on d.id = one.id offset 0) k
  ),
  used as materialized (
    select d.id, d.no, a.id as app, a.minutes, coalesce(a.k, 1::smallint) as k from days d
    cross join lateral unnest(d.apps, d.app_min, d.app_device) a (id, minutes, k)
  ),
  names as (
    select u.no, array_agg(u.k) as ks, array_agg(s.kind) as kinds, array_agg(s.name) as names
    from (select distinct x.no, x.k, x.app from used x) u join app.apps_seen s on s.id = u.app group by u.no
  ),
  verdicts as materialized (
    select n.no, j.k, s.id as app, j.verdict from names n join kinds_of_days k on k.no = n.no
    cross join lateral app.judge(customer, k.turn, k.lists, k.levels, k.on_device, n.ks, n.kinds, n.names, k.exact) j
    join app.apps_seen s on s.entity_id = customer and s.kind = j.kind and lower(s.name) = lower(j.name)
  ),
  split as (
    select u.id, u.no, coalesce(sum(u.minutes) filter (where v.verdict = 'productive'), 0) as productive,
      coalesce(sum(u.minutes) filter (where v.verdict = 'unproductive'), 0) as unproductive
    from used u join verdicts v on v.no = u.no and v.k = u.k and v.app = u.app group by u.id, u.no
  )
  update public.daily_summaries d set productive_min = s.productive, unproductive_min = s.unproductive,
      neutral_min = d.worked_min - s.productive - s.unproductive,
      -- Someone asked for it, so a day from before 26 December 2026 is written down as the later ones are.
      devices = case when scoped and d.lists is null then array_remove(array[d.device_id], null) else d.devices end,
      lists = case when scoped then coalesce(d.lists, k.lists) else d.lists end,
      list_levels = case when scoped then coalesce(d.list_levels, k.levels) else d.list_levels end,
      on_device = case when scoped then coalesce(d.on_device, k.on_device) else d.on_device end
    from split s join kinds_of_days k on k.no = s.no
    where d.id = s.id and ((d.productive_min, d.unproductive_min) is distinct from (s.productive, s.unproductive) or (scoped and d.lists is null));
  return step;
end $$;

/** Counts again from a day on. As much as fits before `until` at once, or in a second, and the rest in the next minutes. */
create function app.list_changed(customer uuid, list uuid, floor date, scoped boolean, until timestamptz default null) returns boolean
language plpgsql set search_path = '' as $$
declare
  batch constant int := 500;
  step app.recount_step;
  todo bigint;
  missed boolean := false;
begin
  insert into app.recounts (entity_id, list_id, from_day, is_scoped) values (customer, list, floor, scoped) returning id into todo;
  until := coalesce(until, clock_timestamp() + interval '1 second');
  while clock_timestamp() < until loop
    step := app.judge_days(customer, list, floor, scoped, step.day, step.after_id, batch);
    missed := missed or coalesce(step.missed, false);
    if step.done < batch then
      -- The job looks once more, for the days that something else was working on just now.
      update app.recounts r set is_done = not missed where r.id = todo;
      return not missed;
    end if;
  end loop;
  -- The job goes on from here, and looks at all of them once more after that.
  if scoped then
    update app.recounts r set day = step.day, after_id = step.after_id, has_missed = missed where r.id = todo;
  end if;
  return false;
end $$;

create or replace function app.recount_days(until timestamptz, batch int default 1000) returns void
language plpgsql set search_path = '' as $$
declare
  todo app.recounts;
  step app.recount_step;
begin
  loop
    -- Held, so that a change of whom the list is for can't come in between: see app.let_earlier_finish.
    select * into todo from app.recounts r where r.turn_at <= clock_timestamp() order by r.turn_at, r.id limit 1 for update skip locked;
    exit when todo.id is null;
    -- A later change starts again from the newest day. So it covers this one, if it goes back as far and does as much.
    if exists (select from app.recounts r where r.entity_id = todo.entity_id and r.id > todo.id
      and (r.list_id is not distinct from todo.list_id or (r.list_id is null and not todo.is_scoped))
      and (r.is_scoped or not todo.is_scoped) and (r.from_day is null or r.from_day <= todo.from_day))
    then
      delete from app.recounts r where r.id = todo.id;
      continue;
    end if;
    step := app.judge_days(todo.entity_id, todo.list_id, todo.from_day, todo.is_scoped, todo.day, todo.after_id, batch);
    todo.has_missed := todo.has_missed or coalesce(step.missed, false);
    if step.done >= batch then
      update app.recounts r set day = step.day, after_id = step.after_id, has_missed = todo.has_missed, turn_at = clock_timestamp()
        where r.id = todo.id;
    elsif todo.is_scoped and (todo.has_missed or not todo.is_done) then
      -- From the newest day again, a moment later.
      update app.recounts r set day = null, after_id = null, has_missed = false, is_done = not todo.has_missed,
          turn_at = clock_timestamp() + interval '30 seconds'
        where r.id = todo.id;
    else
      delete from app.recounts r where r.id = todo.id;
    end if;
    exit when clock_timestamp() >= until;
  end loop;
end $$;

-- 6. Reading and changing profiles.

drop function public.profile_page(uuid, int), public.profile_save(uuid, text, text, text), public.profile_remove(uuid, text, text),
  public.profile_start(uuid), public.profile_import(uuid, jsonb, boolean), public.profile_create(text, uuid, jsonb),
  public.profile_rename(uuid, text), public.profile_end(uuid), public.profile_people(uuid), public.profile_people_save(uuid, uuid[], uuid[]);
drop function app.list_editor(uuid), app.profile_editor(uuid), app.profile_giver(uuid), app.put_on_list(uuid, uuid, text[], text[], text[]),
  app.take_rows(public.users, uuid, jsonb, boolean), app.listed_names(uuid, text[], text[]),
  app.list_name(uuid), app.touch_list(public.users, uuid),
  app.is_listed(uuid, uuid, text, text), app.judge_names(uuid, uuid[], text[], text[]);

/** The profiles that touch what the reader sees. An Admin sees all. */
create or replace function app.my_profile_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  people uuid[];
  teams uuid[];
  areas uuid[];
  places uuid[];
  devices uuid[];
begin
  if app.sees_everyone() then
    return array(select p.id from public.productivity_profiles p where p.entity_id = customer and p.removed_at is null);
  end if;
  people := app.my_person_ids();
  teams := app.my_team_ids();
  areas := app.my_area_ids();
  places := app.my_location_ids();
  devices := app.my_device_ids();
  return array(
    select p.id from public.productivity_profiles p
    where p.entity_id = customer and p.removed_at is null and exists (
      select from public.scope_items i where i.entity_id = customer and i.scope_set_id = p.scope_set_id and i.side = 'include'
        and case i.kind when 'all' then cardinality(people) > 0 when 'location' then i.target_id = any (places) when 'area' then i.target_id = any (areas)
          when 'same_area' then i.location_ids && places when 'team' then i.target_id = any (teams)
          when 'person' then i.target_id = any (people) when 'device' then i.target_id = any (devices) end));
end $$;

drop policy productivity_groups_read on public.productivity_groups;
create policy productivity_groups_read on public.productivity_groups for select to authenticated using (
  entity_id = (select app.my_entity_id()) and (select app.can('profiles.view'))
    and (list_id is null or list_id = any ((select app.my_profile_ids())::uuid[])));

create or replace function app.item_words(item public.scope_items) returns text
language sql stable set search_path = '' as $$
  select case item.kind
    when 'location' then (select l.name from public.locations l where l.id = item.target_id)
    when 'area' then app.area_words(item.target_id)
    when 'same_area' then (select a.name from public.areas a where a.id = item.target_id)
    when 'team' then (select t.name from public.teams t where t.id = item.target_id)
    when 'device' then (select p.number from public.devices p where p.id = item.target_id)
    when 'person' then (select app.full_name(u) from public.users u where u.id = item.target_id) end;
$$;

drop function app.typed_scope(uuid, jsonb);
/** `with_devices`: a profile can be for one device. Rules and what a manager sees can't. */
create function app.typed_scope(customer uuid, items jsonb, with_devices boolean default false)
returns scope_items[]
language plpgsql stable set search_path = '' as $$
declare
  answer public.scope_items[];
begin
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) > 500 then
    raise exception 'invalid: scope';
  end if;
  begin
    select coalesce(array_agg(jsonb_populate_record(null::public.scope_items, jsonb_build_object(
        'id', gen_random_uuid(), 'entity_id', customer, 'side', one ->> 'side', 'kind', one ->> 'kind',
        'target_id', one ->> 'target_id', 'location_ids', nullif(one -> 'location_ids', 'null'),
        -- Keeps the order in which they were picked.
        'created_at', now() + place * interval '1 microsecond', 'updated_at', now())) order by place), '{}')
      into answer from jsonb_array_elements(items) with ordinality item (one, place);
  exception when others then
    raise exception 'invalid: scope';
  end;
  if exists (
    select from unnest(answer) i
    where (case i.kind
      when 'all' then i.side = 'include' and i.target_id is null and i.location_ids is null
      when 'same_area' then i.side = 'include' and cardinality(i.location_ids) > 0
        and exists (select from public.areas a where a.entity_id = customer and a.id = i.target_id)
        and not exists (
          select from unnest(i.location_ids) place where not exists (
            select from public.locations l where l.entity_id = customer and l.id = place))
      else i.side in ('include', 'exclude') and i.location_ids is null and case i.kind
        when 'location' then exists (select from public.locations l where l.entity_id = customer and l.id = i.target_id)
        when 'area' then exists (select from public.areas a where a.entity_id = customer and a.id = i.target_id)
        when 'team' then exists (select from public.teams t where t.entity_id = customer and t.id = i.target_id)
        when 'person' then exists (select from public.users u where u.entity_id = customer and u.id = i.target_id)
        when 'device' then with_devices and exists (select from public.devices p where p.entity_id = customer and p.id = i.target_id)
        else false end
      end) is not true)
  then
    raise exception 'invalid: scope';
  end if;
  return answer;
end $$;

create function app.items_of_profile(profile uuid) returns public.scope_items[]
language sql stable set search_path = '' as $$
  select array(select i from public.productivity_profiles p join public.scope_items i on i.entity_id = p.entity_id and i.scope_set_id = p.scope_set_id
    where p.id = profile order by i.created_at, i.id);
$$;

/** What was picked, for the page. What the reader doesn't see has no name. */
create function app.items_shown(items public.scope_items[]) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('side', i.side, 'kind', i.kind, 'target_id', i.target_id, 'location_ids', i.location_ids,
      'places', case when seen then app.item_places(i) end, 'label', case when seen then app.item_words(i) end) order by i.created_at, i.id), '[]')
  from unnest(items) i, lateral (select case i.kind
      when 'location' then i.target_id = any ((select app.my_location_ids())::uuid[])
      when 'team' then i.target_id = any ((select app.my_team_ids())::uuid[])
      when 'person' then i.target_id = any ((select app.my_person_ids())::uuid[])
      when 'area' then i.target_id = any ((select app.my_area_ids())::uuid[])
      when 'device' then i.target_id = any ((select app.my_device_ids())::uuid[])
      when 'same_area' then i.location_ids <@ (select app.my_location_ids())::uuid[] end) one (seen);
$$;

/** The same for the audit trail. */
create function app.items_said(items public.scope_items[]) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_agg(concat_ws(' ', i.side, i.kind, app.item_words(i),
      case when i.kind = 'same_area' then '(' || (select string_agg(p.name, ', ') from jsonb_array_elements_text(app.item_places(i)) p (name)) || ')' end)
    order by i.side desc, i.created_at, i.id) from unnest(items) i;
$$;

/** The devices that a profile is for by themselves: those that were picked, and the shared ones in the places that were. */
create function app.devices_picked(customer uuid, picked public.scope_items[]) returns setof public.devices
language sql stable set search_path = '' as $$
  with places as materialized (select i.side, a.area from (values ('include'), ('exclude')) i (side)
    cross join lateral app.items_areas(array(select x from unnest(picked) x where x.side = i.side)) a (area))
  select p.* from public.devices p
  where p.entity_id = customer and p.seat_state = 'ok' and p.removed_at is null
    and (p.id in (select i.target_id from unnest(picked) i where i.side = 'include' and i.kind = 'device')
      or (p.device_use = 'shared' and p.area_id in (select a.area from places a where a.side = 'include')))
    and p.id not in (select i.target_id from unnest(picked) i where i.side = 'exclude' and i.kind = 'device')
    and not (p.device_use = 'shared' and p.area_id in (select a.area from places a where a.side = 'exclude'));
$$;

create function app.name_of_profile(profile uuid) returns text
language sql stable set search_path = '' as $$
  select p.name from public.productivity_profiles p where p.id = profile;
$$;

create function app.list_name(list uuid) returns text
language sql stable set search_path = '' as $$
  select coalesce((select p.name || ' profile' from public.productivity_profiles p where p.id = list), 'Company list');
$$;

/** Whoever changes a list. One at a time in a company, so that nobody's change gets lost. */
create function app.list_editor() returns public.users
language plpgsql set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.manage');
begin
  if (app.hit('lists ' || me.id, 200, interval '10 minutes', interval '1 minute')).wait_seconds > 0 then
    raise exception 'too_many_tries';
  end if;
  perform from public.entities e where e.id = me.entity_id for no key update;
  return me;
end $$;

/** The first day on which a change counts. Empty: always. */
create function app.first_day(customer uuid, since text) returns date
language plpgsql stable set search_path = '' as $$
declare
  today constant date := (select (now() at time zone e.time_zone)::date from public.entities e where e.id = customer);
begin
  perform app.need(since in ('today', 'month', 'last_month', 'all'), 'since');
  return case since when 'today' then today when 'month' then date_trunc('month', today)::date
    when 'last_month' then (date_trunc('month', today) - interval '1 month')::date end;
end $$;

/** What to write in the audit trail about it. Today is the rule, so that needs no words. */
create function app.since_said(since text, floor date) returns jsonb
language sql immutable set search_path = '' as $$
  select case since when 'today' then '{}' when 'all' then '{"counts_from": "all reports"}' else jsonb_build_object('counts_from', floor) end;
$$;

create function app.touch_list(me public.users, list uuid) returns void
language sql set search_path = '' as $$
  insert into public.productivity_groups (entity_id, profile_id, verdict, updated_by)
    select me.entity_id, list, v, me.id from unnest(array['productive', 'neutral', 'unproductive']) v
    on conflict (entity_id, list_id, verdict) do update set updated_by = excluded.updated_by;
$$;

/**
 * Reads entries as people type them: "https://www.youtube.com/x" is the website youtube.com. Without a kind it finds out by itself:
 * a name that devices have used as an app is one, also with a dot in it. No name: it can't be read.
 */
create function app.read_entries(customer uuid, kinds text[], names text[])
returns table (place bigint, kind text, name text)
language sql stable set search_path = '' as $$
  select t.place, sort.kind, case sort.kind
    when 'site' then t.site
    when 'category' then (select c.name from app.site_categories c where lower(c.name) = lower(t.name))
    when 'word' then case when char_length(t.name) between 3 and 120 then lower(t.name) end
    when 'rest' then case when t.name = '*' then '*' end
    when 'app' then case when char_length(t.name) between 1 and 120 and t.name <> '*' then coalesce(known.name, (
        select i.name from public.productivity_items i where i.entity_id = customer and i.kind = 'app' and lower(i.name) = lower(t.name) limit 1), t.name) end end
  from (
    select n.place, n.kind, trim(regexp_replace(n.name, '\s+', ' ', 'g')) as name, app.without_www(app.site_of(trim(n.name))) as site
    from unnest(kinds, names) with ordinality n (kind, name, place)) t
  left join app.apps_seen known on known.entity_id = customer and known.kind = 'app' and lower(known.name) = lower(t.name)
  cross join lateral (select coalesce(t.kind, case when t.site is null or known.is_used or t.name ~* '\.(exe|root)$'
    or exists (select from app.app_aliases a where a.said = lower(t.name)) then 'app' else 'site' end) as kind) sort;
$$;

/**
 * Puts entries on a list from a day on, and takes off those without a verdict. What the list said before that day stays written down.
 * Answers with what changed: each name with what it was and what it is.
 */
create function app.put_entries(me public.users, list uuid, floor date, kinds text[], names text[], verdicts text[])
returns table (name text, was text, is_now text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare
  wanted jsonb;
begin
  select jsonb_agg(jsonb_build_object('kind', n.kind, 'name', n.name, 'verdict', n.verdict, 'was', w.verdict)) into wanted from (
      select distinct on (u.kind, lower(u.name)) u.* from unnest(kinds, names, verdicts) with ordinality u (kind, name, verdict, place)
      order by u.kind, lower(u.name), u.place desc) n
    left join lateral (
      select g.verdict from public.productivity_groups g join public.productivity_items i on i.entity_id = me.entity_id and i.group_id = g.id
      where g.entity_id = me.entity_id and g.list_id is not distinct from list and i.kind = n.kind and lower(i.name) = lower(n.name)
        and i.to_day is null) w on true
    where w.verdict is distinct from n.verdict;
  if wanted is null then
    return;
  end if;
  perform app.touch_list(me, list);
  perform app.note_names(me.entity_id, array(select x.kind from jsonb_to_recordset(wanted) x (kind text, name text) where x.kind in ('app', 'site')),
    array(select x.name from jsonb_to_recordset(wanted) x (kind text, name text) where x.kind in ('app', 'site')), false);
  delete from public.productivity_items i using public.productivity_groups g, jsonb_to_recordset(wanted) x (kind text, name text)
    where g.entity_id = me.entity_id and g.list_id is not distinct from list and i.entity_id = me.entity_id and i.group_id = g.id
      and i.kind = x.kind and lower(i.name) = lower(x.name) and (floor is null or i.from_day >= floor);
  update public.productivity_items i set to_day = floor
    from public.productivity_groups g, jsonb_to_recordset(wanted) x (kind text, name text)
    where g.entity_id = me.entity_id and g.list_id is not distinct from list and i.entity_id = me.entity_id and i.group_id = g.id
      and i.kind = x.kind and lower(i.name) = lower(x.name) and coalesce(i.to_day > floor, true);
  insert into public.productivity_items (entity_id, group_id, kind, name, from_day)
    select me.entity_id, g.id, x.kind, x.name, floor from jsonb_to_recordset(wanted) x (kind text, name text, verdict text)
    join public.productivity_groups g on g.entity_id = me.entity_id and g.list_id is not distinct from list and g.verdict = x.verdict;
  if (select count(*) > 10000 from public.productivity_groups g
    join public.productivity_items i on i.entity_id = me.entity_id and i.group_id = g.id and i.to_day is null
    where g.entity_id = me.entity_id and g.list_id is not distinct from list)
  then
    raise exception 'limit_reached';
  end if;
  return query select case x.name when '*' then 'Everything else' else x.name end, x.was, x.verdict
    from jsonb_to_recordset(wanted) x (name text, was text, verdict text) order by lower(x.name);
end $$;

/** From this day on a list says what it says now, whatever it said in between. */
create function app.count_from(customer uuid, list uuid, floor date) returns void
language plpgsql set search_path = '' as $$
begin
  delete from public.productivity_items i using public.productivity_groups g
    where g.entity_id = customer and g.list_id is not distinct from list and i.entity_id = customer and i.group_id = g.id
      and i.to_day is not null and (floor is null or i.from_day >= floor);
  update public.productivity_items i set to_day = floor from public.productivity_groups g
    where g.entity_id = customer and g.list_id is not distinct from list and i.entity_id = customer and i.group_id = g.id and i.to_day > floor;
  update public.productivity_items i set from_day = floor from public.productivity_groups g
    where g.entity_id = customer and g.list_id is not distinct from list and i.entity_id = customer and i.group_id = g.id
      and i.to_day is null and i.from_day is not null and (floor is null or i.from_day > floor);
end $$;

/**
 * Whom a list is for changes from a day on, and an earlier change goes back further. That one must have been counted, because the days
 * in between keep whom it was for then.
 */
create function app.let_earlier_finish(customer uuid, list uuid, floor date) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select from app.recounts r where r.entity_id = customer and r.list_id = list and r.is_scoped and not r.is_done
    and floor is not null and (r.from_day is null or r.from_day < floor))
  then
    raise exception 'still_counting';
  end if;
  -- Waits while the job is at it.
  delete from app.recounts r where r.entity_id = customer and r.list_id = list and r.is_scoped and r.is_done
    and floor is not null and (r.from_day is null or r.from_day < floor);
end $$;

create function app.save_scope(profile uuid, picked public.scope_items[]) returns void
language sql set search_path = '' as $$
  delete from public.scope_items i using public.productivity_profiles p
    where p.id = profile and i.entity_id = p.entity_id and i.scope_set_id = p.scope_set_id;
  insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id, location_ids, created_at)
    select p.entity_id, p.scope_set_id, i.side, i.kind, i.target_id, i.location_ids, i.created_at
    from public.productivity_profiles p cross join unnest(picked) i where p.id = profile;
$$;

/** What changed on a list, for the audit trail. Of very many names only how many they were. */
create function app.entries_said(names text[], verdicts text[]) returns jsonb
language sql immutable set search_path = '' as $$
  select case when cardinality(names) > 100 then to_jsonb(cardinality(names) || ' names')
    else (select jsonb_object_agg(n.name, n.verdict) from unnest(names, verdicts) n (name, verdict)) end;
$$;

/**
 * One change of a list, whichever way it was asked for. `which`: the company's list has no id, a new profile has one that nobody knows
 * yet. Answers whether the reports are counted again already.
 */
create function app.change_list(me public.users, list uuid, is_new boolean, called text, picked public.scope_items[],
  kinds text[], names text[], verdicts text[], since text, until timestamptz default null)
returns jsonb
language plpgsql set search_path = '' as $$
declare
  floor constant date := app.first_day(me.entity_id, since);
  name_was constant text := (select p.name from public.productivity_profiles p where p.id = list);
  scope_was constant jsonb := app.items_said(app.items_of_profile(list));
  scope_now jsonb;
  moved boolean := false;
  before jsonb := '{}';
  after jsonb := '{}';
  done record;
begin
  if called <> name_was then
    update public.productivity_profiles p set name = called where p.id = list;
    before := before || jsonb_build_object('name', name_was);
    after := after || jsonb_build_object('name', called);
  end if;
  if picked is not null then
    perform app.save_scope(list, picked);
    scope_now := app.items_said(app.items_of_profile(list));
    moved := scope_now is distinct from scope_was;
    if moved then
      before := before || jsonb_build_object('applies_to', scope_was);
      after := after || jsonb_build_object('applies_to', scope_now);
    end if;
  end if;
  select count(*)::int as many, app.entries_said(array_agg(e.name), array_agg(e.was)) as was, app.entries_said(array_agg(e.name), array_agg(e.is_now)) as is_now
    into done from app.put_entries(me, list, floor, kinds, names, verdicts) e;
  if done.many > 0 then
    before := before || jsonb_build_object('entries', done.was);
    after := after || jsonb_build_object('entries', done.is_now);
  end if;
  if is_new then
    before := null;
    after := jsonb_strip_nulls(after);
  elsif after = '{}' and since = 'today' then
    return jsonb_build_object('saved', 0, 'recounted', true);
  end if;
  perform app.touch_list(me, list);
  -- An earlier day takes the list as it is now, whole.
  if since <> 'today' then
    perform app.count_from(me.entity_id, list, floor);
    moved := true;
  end if;
  if moved then
    perform app.let_earlier_finish(me.entity_id, list, floor);
  end if;
  perform app.write_audit(me.entity_id, me.id, case when is_new then 'Productivity profile added'
      when list is null then 'Productivity list changed' else 'Productivity profile changed' end, 'productivity_list', list,
    before, after || app.since_said(since, floor), app.list_name(list));
  return jsonb_build_object('saved', done.many, 'recounted', app.list_changed(me.entity_id, list, floor, moved, until));
end $$;

create function app.new_profile(me public.users, called text) returns uuid
language plpgsql set search_path = '' as $$
declare
  made uuid;
begin
  if (select count(*) >= 200 from public.productivity_profiles p where p.entity_id = me.entity_id and p.removed_at is null) then
    raise exception 'limit_reached';
  end if;
  insert into public.productivity_profiles (entity_id, name) values (me.entity_id, called) returning id into made;
  return made;
end $$;

/**
 * Saves a profile ("new" or its id) or the company's list ("company"). `typed` has only what is to change: `name`, `scope`, and `changes`,
 * each with a kind, a name and a verdict, or no verdict for what comes off. So two people don't undo each other's work.
 */
create function public.profile_put(which text, typed jsonb, since text default 'today') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor();
  list uuid;
  called text;
  picked public.scope_items[];
  sent record;
  said jsonb;
begin
  perform app.need(which is not null, 'which');
  if which not in ('new', 'company') then
    begin
      list := which::uuid;
    exception when others then
      raise exception 'not_found';
    end;
    if not coalesce(list = any (app.my_profile_ids()), false) then
      raise exception 'not_found';
    end if;
  end if;
  if which <> 'company' then
    if which = 'new' or typed ? 'name' then
      called := app.profile_name(typed ->> 'name');
    end if;
    if typed ? 'scope' then
      picked := app.typed_scope(me.entity_id, typed -> 'scope', true);
    end if;
  end if;
  perform app.need(jsonb_typeof(coalesce(typed -> 'changes', '[]')) = 'array', 'changes');
  if jsonb_array_length(coalesce(typed -> 'changes', '[]')) > 5000 then
    raise exception 'limit_reached';
  end if;
  select coalesce(array_agg(e ->> 'kind' order by n), '{}') as kinds, coalesce(array_agg(coalesce(e ->> 'name', '') order by n), '{}') as names,
      coalesce(array_agg(e ->> 'verdict' order by n), '{}') as verdicts
    into sent from jsonb_array_elements(coalesce(typed -> 'changes', '[]')) with ordinality c (e, n);
  perform app.need(not exists (select from unnest(sent.kinds) k where k not in ('app', 'site', 'category', 'word', 'rest')), 'kind');
  perform app.need(not exists (select from unnest(sent.verdicts) v where v not in ('productive', 'neutral', 'unproductive')), 'verdict');
  select coalesce(array_agg(r.kind order by r.place), '{}') as kinds, coalesce(array_agg(r.name order by r.place), '{}') as names, sent.verdicts
    into sent from app.read_entries(me.entity_id, sent.kinds, sent.names) r;
  perform app.need(array_position(sent.names, null) is null, 'name');
  if which = 'new' then
    list := app.new_profile(me, called);
  end if;
  said := app.change_list(me, list, which = 'new', called, picked, sent.kinds, sent.names, sent.verdicts, since);
  return said || jsonb_build_object('id', list);
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

/** Takes a profile away. Its people and devices follow the others again, from the chosen day on. What it judged before stays. */
create function public.profile_end(profile uuid, since text default 'today') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor();
  floor constant date := app.first_day(me.entity_id, since);
begin
  if not coalesce(profile = any (app.my_profile_ids()), false) then
    raise exception 'not_found';
  end if;
  update public.productivity_profiles p set removed_at = now() where p.id = profile;
  perform app.let_earlier_finish(me.entity_id, profile, floor);
  perform app.write_audit(me.entity_id, me.id, 'Productivity profile removed', 'productivity_list', profile, null,
    nullif(app.since_said(since, floor), '{}'), app.list_name(profile));
  return jsonb_build_object('recounted', app.list_changed(me.entity_id, profile, floor, true));
end $$;

/**
 * Reads who a profile is for as people write it in a sheet: "Location: Kochi", "DEV-003", "Team: Billing; Asha Nair". Each part has what
 * it names, or `why` it can't be read. An area that several locations have means all of them.
 */
create function app.covers_named(customer uuid, words text)
returns table (part text, kind text, target_id uuid, location_ids uuid[], why text, place bigint)
language sql stable set search_path = '' as $$
  with parts as (
    select trim(s.part) as part, s.place, substring(lower(s.part) from '^\s*(location|area|team|device|person)\s*:') as kind,
      lower(trim(regexp_replace(s.part, '^\s*(location|area|team|device|person)\s*:', '', 'i'))) as said
    from regexp_split_to_table(words, '[;\n]') with ordinality s (part, place) where trim(s.part) <> ''
  ),
  found as (
    select p.place, 'location' as kind, l.id, null::uuid as at from parts p join public.locations l on l.entity_id = customer and lower(l.name) = p.said
    union all
    select p.place, 'area', a.id, a.location_id from parts p join public.areas a on a.entity_id = customer
      join public.locations l on l.id = a.location_id
      where lower(a.name) = p.said or regexp_replace(p.said, '\s*[›>/]\s*', ' › ') = lower(l.name) || ' › ' || lower(a.name)
    union all
    select p.place, 'team', t.id, null from parts p join public.teams t on t.entity_id = customer and lower(t.name) = p.said
    union all
    select p.place, 'device', d.id, null from parts p join public.devices d on d.entity_id = customer and d.removed_at is null
      and (lower(d.number) = p.said or lower(d.windows_name) = p.said)
    union all
    select p.place, 'person', u.id, null from parts p join public.users u on u.entity_id = customer and u.status <> 'deactivated'
      and (lower(u.user_number) = p.said or lower(app.full_name(u)) = p.said)
  )
  select p.part, case when w.is_all then 'all' when f.many = 1 then f.kind when f.is_same_area then 'same_area' end,
    case when not w.is_all and (f.many = 1 or f.is_same_area) then f.one end,
    case when not w.is_all and f.many > 1 and f.is_same_area then f.places end,
    case when w.is_all or f.many = 1 or f.is_same_area then null when coalesce(f.many, 0) = 0 then 'covers'
      when f.are_people then 'covers_people' else 'covers_several' end, p.place
  from parts p
  cross join lateral (select p.kind is null and p.said in ('whole company', 'company', 'everyone', 'all') as is_all) w
  left join lateral (
    select count(*) as many, coalesce(bool_and(x.kind = 'area'), false) as is_same_area, coalesce(bool_and(x.kind = 'person'), false) as are_people,
      min(x.kind) as kind, (array_agg(x.id order by x.id))[1] as one,
      array_agg(x.at order by x.at) as places
    from found x where x.place = p.place and (p.kind is null or x.kind = p.kind)) f on true
  order by p.place;
$$;

/**
 * A whole sheet: rows of the company's list and of any number of profiles, which are made when they aren't there. It adds and changes, and
 * never takes anything off. Each row that can't be read is named with why, and the others are saved.
 */
create function public.profiles_upload(rows jsonb, since text default 'today') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor();
  mine constant uuid[] := app.my_profile_ids();
  problems jsonb := '[]';
  made jsonb := '[]';
  is_counted boolean := true;
  is_new boolean;
  one record;
  list uuid;
  picked public.scope_items[];
  added public.scope_items[];
  answer jsonb;
  -- For the whole sheet, however many profiles it has. What isn't counted by then is counted in the next minutes.
  until constant timestamptz := clock_timestamp() + interval '2 seconds';
begin
  perform app.need(jsonb_typeof(rows) = 'array', 'rows');
  if jsonb_array_length(rows) > 5000 then
    raise exception 'limit_reached';
  end if;
  for one in
    with typed as materialized (
      select e.place, e.r, trim(regexp_replace(coalesce(e.r ->> 'profile', ''), '\s+', ' ', 'g')) as profile
      from jsonb_array_elements(rows) with ordinality e (r, place)
    ),
    sent as materialized (
      select e.place, e.r -> 'row' as row, case when lower(e.profile) = 'company list' then '' else e.profile end as profile,
        -- Beside rows with a profile an empty one is more likely forgotten than meant for the whole company.
        e.profile = '' and exists (select from typed t where t.profile <> '') as is_blank,
        coalesce(e.r ->> 'covers', '') as covers, coalesce(e.r ->> 'name', '') as said, trim(coalesce(e.r ->> 'group', '')) as verdict,
        nullif(e.r ->> 'kind', '') as kind
      from typed e
    ),
    read as materialized (
      select s.*, l.kind as is_kind, l.name,
        case when s.is_blank then jsonb_build_object('why', 'profile_blank', 'what', s.said)
          when s.profile <> '' and char_length(s.profile) not between 2 and 60 then jsonb_build_object('why', 'profile', 'what', s.profile)
          when s.kind not in ('app', 'site', 'category', 'word', 'rest') then jsonb_build_object('why', 'kind', 'what', s.kind)
          when l.name is null then jsonb_build_object('why', 'name', 'what', s.said)
          when lower(s.verdict) not in ('productive', 'neutral', 'unproductive') then jsonb_build_object('why', 'group', 'what', s.verdict) end as problem
      from sent s join app.read_entries(me.entity_id, (select array_agg(n.kind order by n.place) from sent n),
        (select array_agg(n.said order by n.place) from sent n)) l on l.place = s.place
    )
    select lower(r.profile) as key, min(r.place) as place, (array_agg(r.profile order by r.place))[1] as called,
      count(*) filter (where r.problem is null)::int as good,
      array_agg(r.is_kind order by r.place) filter (where r.problem is null) as kinds,
      array_agg(r.name order by r.place) filter (where r.problem is null) as names,
      array_agg(lower(r.verdict) order by r.place) filter (where r.problem is null) as verdicts,
      jsonb_agg(jsonb_build_object('row', r.row, 'covers', r.covers) order by r.place) filter (where trim(r.covers) <> '' and coalesce(r.problem ->> 'why', '') not in ('profile', 'profile_blank')) as covers,
      coalesce(jsonb_agg(jsonb_build_object('row', r.row) || r.problem order by r.place) filter (where r.problem is not null), '[]') as problems
    from read r group by lower(r.profile) order by min(r.place)
  loop
    problems := problems || one.problems;
    list := null;
    is_new := false;
    picked := null;
    if one.key = '' then
      problems := problems || coalesce((select jsonb_agg(jsonb_build_object('row', c -> 'row', 'why', 'covers_company', 'what', c ->> 'covers'))
        from jsonb_array_elements(one.covers) c
        where exists (select from app.covers_named(me.entity_id, c ->> 'covers') n where n.kind is distinct from 'all')), '[]');
      continue when one.good = 0;
    else
      select p.id into list from public.productivity_profiles p where p.entity_id = me.entity_id and p.removed_at is null and lower(p.name) = one.key;
      if list is not null and not list = any (mine) then
        problems := problems || jsonb_build_object('row', rows -> (one.place::int - 1) -> 'row', 'why', 'profile_hidden', 'what', one.called);
        continue;
      end if;
      continue when one.good = 0 and (list is null or one.covers is null);
      select problems || coalesce(jsonb_agg(jsonb_build_object('row', c.r -> 'row', 'why', n.why, 'what', n.part) order by c.place, n.place)
          filter (where n.why is not null), '[]') into problems
        from jsonb_array_elements(one.covers) with ordinality c (r, place) cross join lateral app.covers_named(me.entity_id, c.r ->> 'covers') n;
      added := app.typed_scope(me.entity_id, (select coalesce(jsonb_agg(jsonb_build_object('side', 'include', 'kind', x.kind, 'target_id', x.target_id,
            'location_ids', x.location_ids) order by x.place), '[]')
          from (select n.kind, n.target_id, n.location_ids, min(array[c.place, n.place]) as place
            from jsonb_array_elements(one.covers) with ordinality c (r, place) cross join lateral app.covers_named(me.entity_id, c.r ->> 'covers') n
            where n.why is null group by 1, 2, 3) x
          where not exists (select from unnest(app.items_of_profile(list)) i where i.side = 'include' and i.kind = x.kind
            and i.target_id is not distinct from x.target_id)), true);
      if cardinality(added) > 0 then
        picked := app.items_of_profile(list) || added;
        if cardinality(picked) > 500 then
          raise exception 'limit_reached';
        end if;
      end if;
      if list is null then
        list := app.new_profile(me, one.called);
        is_new := true;
      end if;
    end if;
    answer := app.change_list(me, list, is_new, case when is_new then one.called end, case when list is not null then picked end,
      coalesce(one.kinds, '{}'), coalesce(one.names, '{}'), coalesce(one.verdicts, '{}'), since, until);
    is_counted := is_counted and (answer ->> 'recounted')::boolean;
    made := made || jsonb_build_object('name', app.name_of_profile(list), 'is_new', is_new, 'saved', one.good,
      'is_for_nobody', list is not null and not exists (select from unnest(app.items_of_profile(list)) i where i.side = 'include'));
  end loop;
  return jsonb_build_object('saved', (select coalesce(sum((m ->> 'saved')::int), 0) from jsonb_array_elements(made) m), 'recounted', is_counted,
    'profiles', made, 'problems', (select coalesce(jsonb_agg(p order by (p ->> 'row')::int, n), '[]') from jsonb_array_elements(problems) with ordinality x (p, n)));
end $$;

/** What is used but stands on no list by name: in the last 30 days, by those whom the reader sees. */
create function app.unlisted(me public.users) returns table (kind text, name text, minutes int, people int, devices int)
language plpgsql stable set search_path = '' as $$
declare
  mine constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  lists constant uuid[] := array(select p.id from public.productivity_profiles p where p.entity_id = me.entity_id and p.removed_at is null);
begin
  return query
    with used as materialized (
      select a.id, sum(a.minutes)::int as minutes, count(distinct d.person_id)::int as people, count(distinct d.device_id)::int as devices
      from public.daily_summaries d cross join lateral unnest(d.apps, d.app_min) a (id, minutes)
      where d.entity_id = me.entity_id and d.day > (now() at time zone 'UTC')::date - 30
        and case when d.person_id is null then d.area_id = any (places) else d.person_id = any (mine) end
      group by a.id
    ),
    known as materialized (select u.*, s.kind, s.name from used u join app.apps_seen s on s.id = u.id),
    told as materialized (
      select distinct t.kind, t.name from app.said(me.entity_id, (now() at time zone 'UTC')::date + 1, lists,
        (select array_agg(k.kind order by k.id) from known k), (select array_agg(k.name order by k.id) from known k)) t where t.entry_kind <> 'rest'
    )
    select k.kind, k.name, k.minutes, k.people, k.devices from known k
    where not exists (select from told t where t.kind = k.kind and t.name = k.name);
end $$;

create function public.profiles_unlisted(search text default '', page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.manage');
begin
  return (
    with found as materialized (select u.* from app.unlisted(me) u where strpos(lower(u.name), lower(trim(coalesce(search, '')))) > 0
      or trim(coalesce(search, '')) = ''),
    shown as (select f.* from found f order by f.minutes desc, lower(f.name), f.kind limit 50 offset (greatest(page, 1)::bigint - 1) * 50)
    select jsonb_build_object('found', (select count(*) from found),
      'rows', (select coalesce(jsonb_agg(to_jsonb(s) order by s.minutes desc, lower(s.name), s.kind), '[]') from shown s)));
end $$;

/** What stands on a list now, counted. And who changed it last. */
create function app.list_line(customer uuid, list uuid) returns jsonb
language sql stable set search_path = '' as $$
  with entries as (
    select g.verdict, i.kind from public.productivity_groups g
    join public.productivity_items i on i.entity_id = customer and i.group_id = g.id and i.to_day is null
    where g.entity_id = customer and g.list_id is not distinct from list
  ),
  newest as (
    select g.updated_at, g.updated_by from public.productivity_groups g
    where g.entity_id = customer and g.list_id is not distinct from list and g.updated_by is not null
    order by g.updated_at desc, g.id limit 1
  )
  select jsonb_build_object(
    'counts', (select jsonb_build_object('productive', count(*) filter (where e.verdict = 'productive'), 'neutral', count(*) filter (where e.verdict = 'neutral'),
      'unproductive', count(*) filter (where e.verdict = 'unproductive')) from entries e where e.kind <> 'rest'),
    'rest', (select e.verdict from entries e where e.kind = 'rest'),
    'updated_at', (select n.updated_at from newest n),
    'by', (select app.full_name(u) from newest n join public.users u on u.id = n.updated_by));
$$;

create function public.profiles_page() returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  me constant public.users := app.need_right('profiles.view');
  mine constant uuid[] := app.my_profile_ids();
  people constant uuid[] := app.my_person_ids();
  devices constant uuid[] := app.my_device_ids();
  shared constant uuid[] := array(select p.id from public.devices p where p.entity_id = me.entity_id and p.id = any (devices)
    and p.device_use = 'shared' and p.seat_state = 'ok' and p.removed_at is null);
  covered uuid[];
  profiles jsonb;
begin
  with lines as materialized (
    select p.id, p.name, app.items_of_profile(p.id) as items from public.productivity_profiles p where p.id = any (mine)
  ),
  counted as materialized (
    select l.*, (select count(*) from unnest(app.scope_people(me.entity_id, l.items, true)) u (id) where u.id = any (people)) as people,
      array(select d.id from app.devices_picked(me.entity_id, l.items) d where d.id = any (devices)) as devices
    from lines l
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'scope', app.items_shown(c.items), 'people', c.people,
        'devices', cardinality(c.devices)) || app.list_line(me.entity_id, c.id) order by lower(c.name)), '[]'),
      array(select distinct d from counted x cross join lateral unnest(x.devices) d where d = any (shared))
    into profiles, covered from counted c;
  profiles := jsonb_build_array(jsonb_build_object('id', null, 'name', null, 'scope', '[]'::jsonb,
      'people', (select count(*) from public.users u where u.id = any (people) and u.is_monitored and u.status <> 'deactivated'),
      'devices', cardinality(shared)) || app.list_line(me.entity_id, null)) || profiles;
  return jsonb_build_object('may_change', app.can('profiles.manage'), 'profiles', profiles,
    'figures', jsonb_strip_nulls(jsonb_build_object('profiles', jsonb_array_length(profiles) - 1,
      'entries', (select sum((c.value)::int) from jsonb_array_elements(profiles) p cross join lateral jsonb_each_text(p -> 'counts') c),
      'unlisted', case when app.can('profiles.manage') then (select count(*) from app.unlisted(me)) end,
      'shared_devices', cardinality(shared), 'shared_covered', cardinality(covered))));
end $$;

/** One list with everything on it: "company", or the id of a profile. Without one only what a new profile can choose from. */
create function public.profile_read(which text default 'new') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.view');
  list uuid;
begin
  perform app.need(which is not null, 'which');
  if which not in ('new', 'company') then
    begin
      list := which::uuid;
    exception when others then
      return null;
    end;
    if not coalesce(list = any (app.my_profile_ids()), false) then
      return null;
    end if;
  end if;
  return jsonb_build_object(
    'may_change', app.can('profiles.manage'),
    'categories', (select jsonb_agg(jsonb_build_object('name', c.name, 'sites', c.sites) order by c.place) from app.site_categories c),
    'devices', case when app.can('profiles.manage') then (
      select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'number', d.number, 'windows_name', d.windows_name, 'device_use', d.device_use,
          'area', app.area_words(d.area_id)) order by d.number collate app.numbered), '[]')
      from public.devices d where d.entity_id = me.entity_id and d.removed_at is null and d.id = any ((select app.my_device_ids())::uuid[])) end,
    'profile', case when which <> 'new' then jsonb_build_object('id', list, 'name', app.name_of_profile(list),
        'scope', app.items_shown(app.items_of_profile(list)),
        'entries', (select coalesce(jsonb_agg(jsonb_build_object('kind', i.kind, 'name', i.name, 'verdict', g.verdict, 'from_day', i.from_day)
            order by lower(i.name), i.kind), '[]')
          from public.productivity_groups g join public.productivity_items i on i.entity_id = me.entity_id and i.group_id = g.id and i.to_day is null
          where g.entity_id = me.entity_id and g.list_id is not distinct from list)) || app.list_line(me.entity_id, list) end);
end $$;

/** Whom a profile would be for, before it is saved. */
create function public.profile_preview(items jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.manage');
  picked constant public.scope_items[] := app.typed_scope(me.entity_id, items, true);
  people constant uuid[] := app.scope_people(me.entity_id, picked, true);
begin
  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u), 'location', l.name, 'mode', app.mode_of(u.id)) order by u.first_name, u.last_name)
      from public.users u join public.locations l on l.id = u.home_location_id where u.id = any (people)), '[]'),
    'devices', (select count(*) from app.devices_picked(me.entity_id, picked)));
end $$;

/** Which list decides about an app or a website for a person or a device now, and what each of the others would say. */
create function public.profile_decides(person uuid, device uuid, typed text) returns jsonb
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
  perform app.need(who.id is not null or machine.id is not null, 'who');
  select r.kind, r.name into asked from app.read_entries(me.entity_id, array[null]::text[], array[typed]) r;
  perform app.need(asked.name is not null, 'name');
  basis := app.basis_over(me.entity_id, who.id, coalesce(who.area_id, machine.area_id), app.teams_of(me.entity_id, who.id), array_remove(array[machine.id], null));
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

-- 7. The profile on the form of one person: the one that names them.

/** The profiles that name a person. The form gives one. Several can on the page of the profiles. */
create function app.own_profiles(customer uuid, person uuid) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select p.id from public.scope_items i
    join public.productivity_profiles p on p.entity_id = customer and p.scope_set_id = i.scope_set_id and p.removed_at is null
    where i.entity_id = customer and i.target_id = person and i.kind = 'person' and i.side = 'include' order by lower(p.name), p.id);
$$;

/** Gives a person this profile in place of all that name them, or none. The first of those that they have is what the form shows. */
create or replace function app.give_profile(me public.users, person uuid, profile uuid) returns void
language plpgsql set search_path = '' as $$
declare
  was constant uuid[] := app.own_profiles(me.entity_id, person);
  today constant date := app.first_day(me.entity_id, 'today');
  one uuid;
begin
  if profile is not distinct from was[1] then
    return;
  end if;
  if not app.can('profiles.manage') then
    raise exception 'not_held';
  end if;
  perform from public.entities e where e.id = me.entity_id for no key update;
  if profile is not null and not exists (
    select from public.productivity_profiles p where p.entity_id = me.entity_id and p.id = profile and p.removed_at is null)
  then
    raise exception 'invalid: profile';
  end if;
  delete from public.scope_items i using public.productivity_profiles p
    where (p.id = any (was) or p.id = profile) and i.entity_id = me.entity_id and i.scope_set_id = p.scope_set_id and i.kind = 'person'
      and i.target_id = person and (i.side = 'include' or p.id = profile);
  if profile is not null then
    if cardinality(app.items_of_profile(profile)) >= 500 then
      raise exception 'limit: profile';
    end if;
    insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id)
      select me.entity_id, p.scope_set_id, 'include', 'person', person from public.productivity_profiles p where p.id = profile;
  end if;
  for one in select distinct x from unnest(was || profile) x where x is not null loop
    perform app.let_earlier_finish(me.entity_id, one, today);
    perform app.list_changed(me.entity_id, one, today, true);
  end loop;
end $$;

create or replace function app.person_facts(person uuid)
returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('name', app.full_name(u), 'preferred_name', u.preferred_name, 'employee_id', u.employee_id,
    'title', u.title, 'mobile', u.mobile, 'email', l.email, 'username', l.username, 'role', r.name,
    'reports_to', (select app.full_name(m) from public.users m where m.id = u.reporting_manager_id),
    'area', app.area_words(u.area_id), 'mode', u.mode_override, 'is_monitored', u.is_monitored,
    'private_time_allowed', u.private_time_allowed, 'has_work_login', u.has_work_login,
    'two_factor_on', l.two_factor_on, 'two_factor_locked', l.two_factor_locked,
    'teams', (select coalesce(jsonb_agg(t.name order by t.name), '[]') from public.team_members m
      join public.teams t on t.id = m.team_id where m.user_id = u.id),
    'productivity_profile', (select string_agg(app.name_of_profile(x), ', ') from unnest(app.own_profiles(u.entity_id, u.id)) x),
    'scope', (select coalesce(jsonb_agg(concat_ws(' ', i.side, i.kind, app.item_words(i),
        'in ' || (select string_agg(place, ', ') from jsonb_array_elements_text(app.item_places(i)) place))
        order by i.created_at), '[]')
      from public.scope_items i where i.scope_set_id = u.scope_set_id))
  from public.users u join public.roles r on r.id = u.role_id left join public.user_logins l on l.user_id = u.id
  where u.id = person;
$$;

create or replace function public.user_details(person uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.view');
  shows_profiles constant boolean := app.can('profiles.view');
begin
  if not coalesce(person = any (app.my_person_ids()), false) then
    raise exception 'not_found';
  end if;
  return (
    select jsonb_build_object(
      'id', u.id, 'user_number', u.user_number, 'name', app.full_name(u), 'first_name', u.first_name,
      'last_name', u.last_name, 'preferred_name', u.preferred_name, 'employee_id', u.employee_id, 'title', u.title,
      'mobile', u.mobile, 'email', l.email, 'username', l.username, 'status', u.status,
      'role_id', u.role_id, 'role', r.name, 'role_mode', r.default_mode, 'is_super_admin', r.base = 'super_admin',
      'manager_id', u.reporting_manager_id,
      'manager', (select app.full_name(m) from public.users m where m.id = u.reporting_manager_id),
      'area_id', u.area_id, 'area', app.area_words(u.area_id),
      'team_ids', coalesce((
        select jsonb_agg(m.team_id) from public.team_members m
        where m.user_id = u.id and m.team_id = any (app.my_team_ids())), '[]'),
      'profile_id', case when shows_profiles then (app.own_profiles(u.entity_id, u.id))[1] end,
      'more_profiles', case when shows_profiles then (select coalesce(jsonb_agg(app.name_of_profile(x)), '[]')
        from unnest((app.own_profiles(u.entity_id, u.id))[2:]) x where x = any ((select app.my_profile_ids())::uuid[])) end,
      'profiles', case when shows_profiles then (
        select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by lower(p.name)), '[]')
        from public.productivity_profiles p where p.id = any ((select app.my_profile_ids())::uuid[])) end,
      'mode', u.mode_override, 'is_monitored', u.is_monitored, 'has_work_login', u.has_work_login,
      'task_check_on', u.task_check_on, 'private_time_allowed', u.private_time_allowed, 'is_me', u.id = me.id,
      'signs_in', coalesce(l.auth_user_id is not null, false),
      'invited_until', (
        select max(i.expires_at) from public.invitations i
        where i.user_id = u.id and i.used_at is null and i.cancelled_at is null),
      'two_factor_rule', r.two_factor, 'two_factor', app.method_of(u.id), 'two_factor_on', l.two_factor_on,
      'two_factor_locked', l.two_factor_locked,
      'scope', coalesce((
        select jsonb_agg(jsonb_build_object('side', i.side, 'kind', i.kind, 'target_id', i.target_id,
          'location_ids', i.location_ids, 'places', case when seen then app.item_places(i) end,
          'label', case when seen then app.item_words(i) end) order by i.created_at)
        from public.scope_items i, lateral (select case i.kind
            when 'location' then i.target_id = any (app.my_location_ids())
            when 'team' then i.target_id = any (app.my_team_ids())
            when 'person' then i.target_id = any (app.my_person_ids())
            when 'area' then i.target_id = any (app.my_area_ids())
            when 'same_area' then i.location_ids <@ app.my_location_ids() end) one (seen)
        where i.scope_set_id = u.scope_set_id), '[]'))
    from public.users u
    join public.roles r on r.id = u.role_id
    left join public.user_logins l on l.user_id = u.id
    where u.id = person);
end $$;

/** The import page takes in the company's list too. What it changes counts from today on. */
create or replace function app.import_rows(me public.users, kind text, rows jsonb, link_hashes text[], trial boolean)
returns jsonb
language plpgsql set search_path = '' as $$
declare
  one record;
  problems jsonb := '[]';
  made jsonb := '[]';
  saved int := 0;
  answer jsonb;
  why text;
  rule text;
  told record;
begin
  begin
    -- One note for each person at the end, however many tasks they got.
    perform set_config('app.one_note_later', 'on', true);
    if kind = 'apps' then
      answer := public.profiles_upload(rows);
      saved := (answer ->> 'saved')::int;
      problems := (select coalesce(jsonb_agg(jsonb_build_object('row', p -> 'row', 'why', 'invalid: ' || (p ->> 'why')) order by n), '[]')
        from jsonb_array_elements(answer -> 'problems') with ordinality x (p, n));
    else
      for one in select r, n from jsonb_array_elements(rows) with ordinality x (r, n) order by n loop
        begin
          answer := app.import_row(me, kind, one.r - 'row', link_hashes[one.n]);
          saved := saved + 1;
          if answer is not null then
            made := made || (answer || jsonb_build_object('at', one.n));
          end if;
        exception
          when unique_violation then
            get stacked diagnostics rule = constraint_name;
            problems := problems || jsonb_build_object('row', one.r -> 'row', 'why', app.taken_box(rule));
          when raise_exception then
            get stacked diagnostics why = message_text, rule = pg_exception_detail;
            if why = 'forbidden' then
              raise;
            end if;
            problems := problems || jsonb_build_object('row', one.r -> 'row', 'why', case when why = 'invalid' then 'invalid: ' || rule else why end);
        end;
      end loop;
    end if;
    perform set_config('app.one_note_later', '', true);
    if trial then
      raise exception 'only_a_trial';
    end if;
  exception when raise_exception then
    if sqlerrm <> 'only_a_trial' then
      raise;
    end if;
  end;
  if kind = 'tasks' and not trial then
    for told in
      select t.assignee_id as person, p.code, p.name, count(*) as tasks, min(t.code) as first_code, min(t.title) as title, min(t.due_on) as due_on
      from public.tasks t join public.projects p on p.id = t.project_id
      where t.entity_id = me.entity_id and t.code in (select m ->> 'code' from jsonb_array_elements(made) m) and t.assignee_id <> me.id group by 1, 2, 3
    loop
      perform app.notify(told.person, case when told.tasks = 1 then 'task_assigned' else 'tasks_assigned' end,
        case when told.tasks = 1 then jsonb_build_object('code', told.first_code, 'title', told.title, 'due_on', told.due_on, 'by', app.full_name(me))
          else jsonb_build_object('count', told.tasks, 'code', told.code, 'name', told.name, 'by', app.full_name(me)) end,
        case when told.tasks = 1 then '/task-' || told.first_code else '/project-' || told.code end);
    end loop;
  end if;
  return jsonb_build_object('good', saved, 'problems', problems, 'made', made);
end $$;

-- 8. Who may call what. Everything else is closed by itself.

grant execute on function public.profiles_page(), public.profile_read(text), public.profile_put(text, jsonb, text), public.profile_end(uuid, text),
    public.profiles_upload(jsonb, text), public.profiles_unlisted(text, int), public.profile_preview(jsonb), public.profile_decides(uuid, uuid, text)
  to authenticated;
