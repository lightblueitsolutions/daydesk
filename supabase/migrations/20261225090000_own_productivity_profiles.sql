-- Productivity profiles for chosen people, beside the company's list and those of teams, and lists that can be filled by
-- hand or from a template (D11, screen S59). Someone's own profile beats their teams' lists, and those beat the company's.
-- A company that uses none of it keeps every result it has.

----------------------------------------------------------------------------------------------------------- the profiles

create table public.productivity_profiles (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  name text not null check (name = trim(name) and char_length(name) between 2 and 60),
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id)
);
comment on table public.productivity_profiles is 'A productivity list for chosen people, in no team or across teams. Its groups are in productivity_groups.';
comment on column public.productivity_profiles.removed_at is 'It counts for nobody any more. The row and its groups stay, because they judge the days on which it did.';
create unique index productivity_profiles_name on public.productivity_profiles (entity_id, lower(name)) where removed_at is null;
create trigger touch before update on public.productivity_profiles for each row execute function app.touch();

create table public.productivity_profile_people (
  entity_id uuid not null references public.entities (id),
  user_id uuid not null,
  profile_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (entity_id, user_id),
  foreign key (entity_id, user_id) references public.users (entity_id, id) on delete cascade,
  foreign key (entity_id, profile_id) references public.productivity_profiles (entity_id, id) on delete cascade
);
comment on table public.productivity_profile_people is 'Whose profile it is. A person has one at most.';
create index productivity_profile_people_profile on public.productivity_profile_people (entity_id, profile_id);
-- The day that goes on is judged by the new lists. One that is over keeps those it had. Once for everyone in a statement,
-- because a profile can be given to thousands at a time.
create function app.own_profile_changed() returns trigger
language plpgsql set search_path = '' as $$
declare
  one record;
begin
  for one in select c.entity_id, array_agg(c.user_id) as people from changed c group by c.entity_id loop
    perform app.redo_today(one.entity_id, one.people);
  end loop;
  return null;
end $$;
create trigger redo_today_given after insert on public.productivity_profile_people referencing new table as changed
  for each statement execute function app.own_profile_changed();
create trigger redo_today_changed after update on public.productivity_profile_people referencing new table as changed
  for each statement execute function app.own_profile_changed();
create trigger redo_today_taken after delete on public.productivity_profile_people referencing old table as changed
  for each statement execute function app.own_profile_changed();

alter table public.productivity_groups
  add column profile_id uuid,
  add column list_id uuid generated always as (coalesce(profile_id, team_id)) stored,
  add foreign key (entity_id, profile_id) references public.productivity_profiles (entity_id, id) on delete cascade,
  add check (num_nonnulls(team_id, profile_id) < 2),
  drop constraint productivity_groups_entity_id_team_id_verdict_key,
  add constraint productivity_groups_once unique nulls not distinct (entity_id, list_id, verdict);
create index productivity_groups_team on public.productivity_groups (entity_id, team_id);
create index productivity_groups_profile on public.productivity_groups (entity_id, profile_id);
comment on column public.productivity_groups.list_id is 'The team or the profile whose list it is. Empty for the company''s own.';

-- What a changed list touches can be a profile now. Teams and profiles both stay, so nothing is left behind.
alter table app.recounts drop constraint recounts_team_id_fkey;
comment on column app.recounts.team_id is 'The team or the profile whose list changed. Empty for the company''s own, which touches everyone.';
comment on column public.daily_summaries.team_ids is 'The person''s teams on that day, and their own productivity profile. Their lists judge it.';

-- The profiles whose list I may read: those of the people I see. Who sees everyone also sees one that nobody has yet.
create function app.my_profile_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
begin
  if app.sees_everyone() then
    return array(select p.id from public.productivity_profiles p where p.entity_id = app.my_entity_id() and p.removed_at is null);
  end if;
  return array(
    select distinct m.profile_id from public.productivity_profile_people m
    where m.entity_id = (select app.my_entity_id()) and m.user_id = any ((select app.my_person_ids())::uuid[]));
end $$;
grant execute on function app.my_profile_ids() to authenticated;

alter table public.productivity_profiles enable row level security;
create policy productivity_profiles_read on public.productivity_profiles for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('profiles.view'))
    and id = any ((select app.my_profile_ids())::uuid[]));
alter table public.productivity_profile_people enable row level security;
create policy productivity_profile_people_read on public.productivity_profile_people for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('profiles.view'))
    and user_id = any ((select app.my_person_ids())::uuid[]));
grant select on public.productivity_profiles, public.productivity_profile_people to authenticated;
alter policy productivity_groups_read on public.productivity_groups
  using (entity_id = (select app.my_entity_id()) and (select app.can('profiles.view'))
    and (list_id is null or team_id = any ((select app.my_team_ids())::uuid[])
      or profile_id = any ((select app.my_profile_ids())::uuid[])));

------------------------------------------------------------------------------------------------------ which list decides

-- Whose lists judge a person: their teams, and their own profile if they have one. Shifts look here too, and no shift
-- belongs to a profile.
create or replace function app.teams_of(customer uuid, person uuid) returns uuid[]
language sql stable set search_path = '' as $$
  select array(
    select l.id from (
      select m.team_id as id from public.team_members m where m.entity_id = customer and m.user_id = person
      union all
      select o.profile_id from public.productivity_profile_people o where o.entity_id = customer and o.user_id = person) l
    order by l.id);
$$;

-- What the lists say about each name. A name is an app, or a website, which also stands under the addresses above it:
-- "a.b.example" under "b.example". The closest one counts. A person's own profile beats the teams' lists, and those beat
-- the company's; if two teams disagree, the more allowing one wins; on no list means neutral.
create or replace function app.judge_names(customer uuid, teams uuid[], kinds text[], names text[])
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
    select distinct on (a.kind, a.name, g.list_id) a.kind, a.name, g.verdict,
      case when g.profile_id is not null then 1 when g.team_id is not null then 2 else 3 end as place
    from above a
    join public.productivity_items i on i.entity_id = customer and i.kind = a.kind and lower(i.name) = a.listed
    join public.productivity_groups g on g.entity_id = customer and g.id = i.group_id
      and (g.list_id is null or g.list_id = any (teams))
    order by a.kind, a.name, g.list_id, length(a.listed) desc,
      array_position(array['productive', 'neutral', 'unproductive'], g.verdict)
  ),
  best as (
    select distinct on (s.kind, s.name) s.kind, s.name, s.verdict from said s
    order by s.kind, s.name, s.place, array_position(array['productive', 'neutral', 'unproductive'], s.verdict)
  )
  select a.kind, a.name, coalesce(b.verdict, 'neutral') from asked a left join best b on b.kind = a.kind and b.name = a.name;
$$;

-- Whether the company's list, or one that counts for this person, names this app or website, whatever it says about it.
create or replace function app.is_listed(customer uuid, person uuid, kind text, name text) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select from public.productivity_items i
    join public.productivity_groups g on g.entity_id = customer and g.id = i.group_id
      and (g.list_id is null or g.list_id = any (app.teams_of(customer, person)))
    where i.entity_id = customer and i.kind = is_listed.kind and lower(i.name) = any (
      case when is_listed.kind = 'app' then array[lower(is_listed.name)] else (
        select array_agg(array_to_string(p.parts[n:], '.'))
        from (select string_to_array(lower(is_listed.name), '.') as parts) p,
          generate_series(1, cardinality(p.parts)) n) end));
$$;

-------------------------------------------------------------------------------------------------------- changing a list
-- From here on `team` means whose list it is: a team or a profile, and empty for the company's own. It keeps its name, so
-- that the website of before still works.

-- As before, and a profile can be meant too.
create or replace function app.list_editor(team uuid) returns public.users
language plpgsql volatile set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.manage');
begin
  if team is not null and not team = any (app.my_team_ids() || app.my_profile_ids()) then
    raise exception 'not_found';
  end if;
  if (app.hit('lists ' || me.id, 200, interval '10 minutes', interval '1 minute')).wait_seconds > 0 then
    raise exception 'too_many_tries';
  end if;
  perform from public.entities e where e.id = me.entity_id for no key update;
  return me;
end $$;

-- The same for something that only a profile has. It is looked at again once the company is held.
create function app.profile_editor(profile uuid) returns public.users
language plpgsql volatile set search_path = '' as $$
declare
  me constant public.users := app.list_editor(profile);
begin
  if not exists (select from public.productivity_profiles p where p.entity_id = me.entity_id and p.id = profile and p.removed_at is null) then
    raise exception 'not_found';
  end if;
  return me;
end $$;

create or replace function app.list_name(team uuid) returns text
language sql stable set search_path = '' as $$
  select coalesce((select t.name || ' team list' from public.teams t where t.id = team),
    (select p.name || ' profile' from public.productivity_profiles p where p.id = team), 'Company list');
$$;

create or replace function app.touch_list(me public.users, team uuid) returns void
language sql set search_path = '' as $$
  insert into public.productivity_groups (entity_id, team_id, profile_id, verdict, updated_by)
    select me.entity_id, case when p.id is null then team end, p.id, v, me.id
    from unnest(array['productive', 'neutral', 'unproductive']) v
    left join public.productivity_profiles p on p.entity_id = me.entity_id and p.id = team
    on conflict (entity_id, list_id, verdict) do update set updated_by = excluded.updated_by;
$$;

create or replace function app.put_on_list(customer uuid, team uuid, kinds text[], names text[], verdicts text[]) returns void
language plpgsql volatile set search_path = '' as $$
begin
  perform app.note_names(customer, kinds, names, false);
  delete from public.productivity_items i
    using public.productivity_groups g, unnest(kinds, names) n (kind, name)
    where g.entity_id = customer and g.list_id is not distinct from team
      and i.entity_id = customer and i.group_id = g.id and i.kind = n.kind and lower(i.name) = lower(n.name);
  insert into public.productivity_items (entity_id, group_id, kind, name)
    select customer, g.id, n.kind, n.name from (
      select distinct on (u.kind, lower(u.name)) u.* from unnest(kinds, names, verdicts) with ordinality u (kind, name, verdict, place)
      order by u.kind, lower(u.name), u.place desc) n
    join public.productivity_groups g on g.entity_id = customer and g.list_id is not distinct from team and g.verdict = n.verdict;
  if (select count(*) > 10000 from public.productivity_groups g
    join public.productivity_items i on i.entity_id = customer and i.group_id = g.id
    where g.entity_id = customer and g.list_id is not distinct from team)
  then
    raise exception 'limit_reached';
  end if;
end $$;

-- Puts one app or website into a group, whether or not it stands on the list yet. Without a kind, a name with a dot is a
-- website, as in an import. Answers whether every day that people see is judged again already.
create or replace function public.profile_save(team uuid, kind text, name text, verdict text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor(team);
  is_profile constant boolean := coalesce(team = any (app.my_profile_ids()), false);
  listed record;
  was text;
  judged text;
begin
  if kind not in ('app', 'site') then
    raise exception 'invalid: kind';
  end if;
  if coalesce(verdict, '') not in ('productive', 'neutral', 'unproductive') then
    raise exception 'invalid: verdict';
  end if;
  select l.kind, l.name into listed from app.listed_names(me.entity_id, array[kind], array[name]) l;
  if listed.name is null then
    raise exception 'invalid: name';
  end if;
  select g.verdict into was from public.productivity_groups g
    join public.productivity_items i on i.entity_id = me.entity_id and i.group_id = g.id
    where g.entity_id = me.entity_id and g.list_id is not distinct from team and i.kind = listed.kind and lower(i.name) = lower(listed.name);
  -- What counted before it stood here. For a profile that differs from person to person.
  if was is null and not is_profile then
    select j.verdict into judged
      from app.judge_names(me.entity_id, array_remove(array[team], null), array[listed.kind], array[listed.name]) j;
  end if;
  perform app.touch_list(me, team);
  perform app.put_on_list(me.entity_id, team, array[listed.kind], array[listed.name], array[verdict]);
  if was is distinct from verdict then
    perform app.write_audit(me.entity_id, me.id, 'Productivity list changed', 'productivity_list', team,
      jsonb_build_object(listed.name, coalesce(was, nullif(judged, verdict))), jsonb_build_object(listed.name, verdict), app.list_name(team));
  end if;
  return app.list_changed(me.entity_id, team);
end $$;

-- Takes a name off this list. What the lists behind it say counts from then on, on the days shown already too. The answer
-- says what that is, but not for a profile, whose people can be in different teams.
create function public.profile_remove(team uuid, kind text, name text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor(team);
  is_profile constant boolean := coalesce(team = any (app.my_profile_ids()), false);
  gone record;
begin
  delete from public.productivity_items i using public.productivity_groups g
    where g.entity_id = me.entity_id and g.list_id is not distinct from team
      and i.entity_id = me.entity_id and i.group_id = g.id and i.kind = profile_remove.kind and lower(i.name) = lower(profile_remove.name)
    returning i.name, g.verdict into gone;
  if gone.name is null then
    raise exception 'not_found';
  end if;
  perform app.touch_list(me, team);
  perform app.write_audit(me.entity_id, me.id, 'Productivity list changed', 'productivity_list', team,
    jsonb_build_object(gone.name, gone.verdict), jsonb_build_object(gone.name, null), app.list_name(team));
  return jsonb_build_object(
    'verdict', (select j.verdict from app.judge_names(me.entity_id, array_remove(array[team], null), array[kind], array[gone.name]) j
      where not is_profile),
    'recounted', app.list_changed(me.entity_id, team));
end $$;

-- As before, but only a team starts one here. A profile is made with its name.
create or replace function public.profile_start(team uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor(team);
begin
  if not exists (select from public.teams t where t.entity_id = me.entity_id and t.id = team) then
    raise exception 'not_found';
  end if;
  if exists (select from public.productivity_groups g where g.entity_id = me.entity_id and g.team_id = team) then
    return;
  end if;
  perform app.touch_list(me, team);
  perform app.write_audit(me.entity_id, me.id, 'Productivity list added', 'productivity_list', team, null, null,
    app.list_name(team));
end $$;

-- Takes rows into a list, each {row, name, group} and perhaps {kind}. A row that can't be read is named in the answer, and
-- the others are saved. With `only_new`, what stands on this list already stays as it is, and `kept` counts it.
create function app.take_rows(me public.users, team uuid, rows jsonb, only_new boolean) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  good record;
begin
  if jsonb_typeof(rows) is distinct from 'array' then
    raise exception 'invalid';
  end if;
  if jsonb_array_length(rows) > 5000 then
    raise exception 'limit_reached';
  end if;
  with sent as materialized (
    select e.place, e.r -> 'row' as row, coalesce(e.r ->> 'name', '') as name, lower(trim(e.r ->> 'group')) as verdict,
      case when e.r ->> 'kind' in ('app', 'site') then e.r ->> 'kind' end as kind
    from jsonb_array_elements(rows) with ordinality e (r, place)
  ),
  read as materialized (
    select s.place, s.row, s.verdict, l.kind, l.name, case when l.name is null then 'name'
      when s.verdict in ('productive', 'neutral', 'unproductive') then null else 'group' end as why
    from sent s join app.listed_names(me.entity_id, (select array_agg(n.kind order by n.place) from sent n),
      (select array_agg(n.name order by n.place) from sent n)) l on l.place = s.place
  ),
  here as materialized (
    select i.kind, lower(i.name) as name from public.productivity_groups g
    join public.productivity_items i on i.entity_id = me.entity_id and i.group_id = g.id
    where only_new and g.entity_id = me.entity_id and g.list_id is not distinct from team
  ),
  sorted as (
    select r.*, r.why is null and h.name is not null as is_kept
    from read r left join here h on h.kind = r.kind and h.name = lower(r.name)
  )
  select coalesce(jsonb_agg(jsonb_build_object('row', r.row, 'why', r.why) order by r.place) filter (where r.why is not null), '[]') as problems,
      count(*) filter (where r.is_kept)::int as kept,
      count(*) filter (where r.why is null and not r.is_kept)::int as saved,
      array_agg(r.kind order by r.place) filter (where r.why is null and not r.is_kept) as kinds,
      array_agg(r.name order by r.place) filter (where r.why is null and not r.is_kept) as names,
      array_agg(r.verdict order by r.place) filter (where r.why is null and not r.is_kept) as verdicts
    into good from sorted r;
  if good.saved > 0 then
    perform app.touch_list(me, team);
    perform app.put_on_list(me.entity_id, team, good.kinds, good.names, good.verdicts);
  end if;
  return jsonb_build_object('saved', good.saved, 'kept', good.kept, 'problems', good.problems);
end $$;

drop function public.profile_import(uuid, jsonb);
create function public.profile_import(team uuid, rows jsonb, only_new boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor(team);
  taken constant jsonb := app.take_rows(me, team, rows, coalesce(only_new, false));
begin
  if (taken ->> 'saved')::int = 0 then
    return taken || '{"recounted": true}';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Productivity list imported', 'productivity_list', team, null,
    jsonb_build_object('rows', taken -> 'saved'), app.list_name(team));
  return taken || jsonb_build_object('recounted', app.list_changed(me.entity_id, team));
end $$;

---------------------------------------------------------------------------------------------- profiles for chosen people

create function app.profile_name(typed text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  called constant text := trim(regexp_replace(typed, '\s+', ' ', 'g'));
begin
  if coalesce(char_length(called), 0) not between 2 and 60 then
    raise exception 'invalid: name';
  end if;
  return called;
end $$;

-- Makes a profile, which says what the lists behind it say until something is put on it. It can begin as a copy of a list
-- that a team or a profile has, and with rows of a template.
create function public.profile_create(called text, copy_of uuid default null, rows jsonb default '[]') returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor(copy_of);
  made uuid;
begin
  if (select count(*) >= 100 from public.productivity_profiles p where p.entity_id = me.entity_id and p.removed_at is null) then
    raise exception 'limit_reached';
  end if;
  insert into public.productivity_profiles (entity_id, name) values (me.entity_id, app.profile_name(called)) returning id into made;
  perform app.touch_list(me, made);
  if copy_of is not null then
    insert into public.productivity_items (entity_id, group_id, kind, name)
      select me.entity_id, own.id, i.kind, i.name
      from public.productivity_groups g
      join public.productivity_items i on i.entity_id = me.entity_id and i.group_id = g.id
      join public.productivity_groups own on own.entity_id = me.entity_id and own.profile_id = made and own.verdict = g.verdict
      where g.entity_id = me.entity_id and g.list_id = copy_of;
  end if;
  perform app.take_rows(me, made, rows, true);
  perform app.write_audit(me.entity_id, me.id, 'Productivity profile added', 'productivity_list', made, null, null, app.list_name(made));
  return made;
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

create function public.profile_rename(profile uuid, called text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.profile_editor(profile);
  was constant text := (select p.name from public.productivity_profiles p where p.id = profile);
  is_now constant text := app.profile_name(called);
begin
  if is_now <> was then
    update public.productivity_profiles p set name = is_now where p.id = profile;
    perform app.write_audit(me.entity_id, me.id, 'Productivity profile renamed', 'productivity_list', profile,
      jsonb_build_object('name', was), jsonb_build_object('name', is_now), app.list_name(profile));
  end if;
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

-- For what changes whose profile it is. The seats come first, as in everything that changes people.
create function app.profile_giver(profile uuid) returns public.users
language plpgsql set search_path = '' as $$
begin
  perform app.need_right('profiles.manage');
  perform app.hold_seats(app.my_entity_id());
  return app.profile_editor(profile);
end $$;

-- Its people follow their teams' lists and the company's again, from the day that goes on. The days before stay.
create function public.profile_end(profile uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.profile_giver(profile);
begin
  -- First this, so that nobody gets it any more while its people are taken off.
  update public.productivity_profiles p set removed_at = now() where p.id = profile;
  delete from public.productivity_profile_people m where m.entity_id = me.entity_id and m.profile_id = profile;
  perform app.write_audit(me.entity_id, me.id, 'Productivity profile removed', 'productivity_list', profile, null, null, app.list_name(profile));
end $$;

-- Everyone whom a profile can be given to, with the one that each has.
create function public.profile_people(profile uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.manage');
begin
  if not coalesce(profile = any (app.my_profile_ids()), false) then
    raise exception 'not_found';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'user_number', u.user_number, 'name', app.full_name(u),
        'location', l.name, 'area', a.name, 'profile', p.name, 'here', p.id is not distinct from profile)
      order by lower(app.full_name(u)), u.user_number), '[]')
    from public.users u
    join public.locations l on l.id = u.home_location_id
    join public.areas a on a.id = u.area_id
    left join public.productivity_profile_people m on m.entity_id = u.entity_id and m.user_id = u.id
    left join public.productivity_profiles p on p.id = m.profile_id
    where u.entity_id = me.entity_id and u.id = any ((select app.my_person_ids())::uuid[]) and u.status <> 'deactivated' and (u.is_monitored or p.id = profile));
end $$;

-- Gives this profile to some people and takes it from others. Someone with another one changes over. Whoever isn't named
-- stays as they are, so that two who change it at once don't undo each other's work.
create function public.profile_people_save(profile uuid, given uuid[], taken uuid[]) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.profile_giver(profile);
  wanted constant uuid[] := array(select distinct one from unnest(given) one);
  given_to text[];
  taken_from text[];
begin
  if exists (select from unnest(wanted) one where not exists (
    select from public.users u where u.entity_id = me.entity_id and u.id = one and u.status <> 'deactivated'))
  then
    raise exception 'invalid: people';
  end if;
  with gone as (
    delete from public.productivity_profile_people m using public.users u
      where m.entity_id = me.entity_id and m.profile_id = profile and m.user_id = any (taken) and m.user_id <> all (wanted)
        and u.id = m.user_id
      returning app.full_name(u) as name)
  select array_agg(g.name order by g.name) into taken_from from gone g;
  -- With the one that each had before.
  select array_agg(app.full_name(u) || coalesce(' (had ' || p.name || ')', '') order by app.full_name(u)) into given_to
    from unnest(wanted) one
    join public.users u on u.id = one
    left join public.productivity_profile_people m on m.entity_id = me.entity_id and m.user_id = one
    left join public.productivity_profiles p on p.id = m.profile_id
    where m.profile_id is distinct from profile;
  insert into public.productivity_profile_people as m (entity_id, user_id, profile_id)
    select me.entity_id, one, profile from unnest(wanted) one
    on conflict (entity_id, user_id) do update set profile_id = excluded.profile_id where m.profile_id <> excluded.profile_id;
  if given_to is not null or taken_from is not null then
    perform app.write_audit(me.entity_id, me.id, 'Productivity profile people changed', 'productivity_list', profile,
      jsonb_strip_nulls(jsonb_build_object('taken_from', taken_from)), jsonb_strip_nulls(jsonb_build_object('given_to', given_to)),
      app.list_name(profile));
  end if;
end $$;

-- As before, with the profiles too: whose this one is among the people the caller sees, how many names stand on the list
-- itself, and for each row whether it does.
create or replace function public.profile_page(team uuid default null, page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.view');
  mine constant uuid[] := app.my_team_ids();
  my_profiles constant uuid[] := app.my_profile_ids();
  may_change constant boolean := app.can('profiles.manage');
  is_profile constant boolean := coalesce(team = any (my_profiles), false);
begin
  if team is not null and not is_profile and not (team = any (mine) and exists (
    select from public.productivity_groups g where g.entity_id = me.entity_id and g.team_id = team))
  then
    return null;
  end if;
  return (
    with listed as materialized (
      select i.kind, (array_agg(i.name order by g.list_id nulls first))[1] as name, bool_or(g.list_id is not distinct from team) as is_own
      from public.productivity_groups g
      join public.productivity_items i on i.entity_id = g.entity_id and i.group_id = g.id
      where g.entity_id = me.entity_id and (g.list_id is null or g.list_id = team)
      group by i.kind, lower(i.name)
    ),
    names as (
      select l.kind, l.name, true as is_listed, l.is_own from listed l
      union all
      -- What a list covers already, also by a website above it, isn't missing.
      select a.kind, a.name, false, false from app.apps_seen a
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
      where g.entity_id = me.entity_id and g.list_id is not distinct from team and g.updated_by is not null
      order by g.updated_at desc limit 1
    )
    select jsonb_build_object(
      'lists', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name)), '[]')
        from teams t where t.has_list),
      'teams', case when may_change then (
        select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name)), '[]')
        from teams t where not t.has_list) end,
      'profiles', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by lower(p.name)), '[]')
        from public.productivity_profiles p where p.id = any (my_profiles)),
      'people', case when is_profile then (
        select coalesce(jsonb_agg(jsonb_build_object('user_number', u.user_number, 'name', app.full_name(u), 'title', u.title,
            'location', l.name, 'area', a.name) order by lower(app.full_name(u)), u.user_number), '[]')
        from public.productivity_profile_people m join public.users u on u.id = m.user_id
        join public.locations l on l.id = u.home_location_id join public.areas a on a.id = u.area_id
        where m.entity_id = me.entity_id and m.profile_id = team and u.status <> 'deactivated' and m.user_id = any ((select app.my_person_ids())::uuid[])) end,
      'may_change', may_change,
      'updated_at', (select n.updated_at from newest n),
      'by', (select trim(u.first_name || ' ' || u.last_name) from newest n join public.users u on u.id = n.updated_by),
      'found', (select count(*) from placed),
      'listed', (select count(*) from listed l where l.is_own),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('kind', p.kind, 'name', p.name, 'verdict', h.verdict,
          'differs', h.verdict <> c.verdict, 'own', p.is_own) order by p.place), '[]')
        from shown p join here h on h.kind = p.kind and h.name = p.name join company c on c.kind = p.kind and c.name = p.name)));
end $$;

------------------------------------------------------------------------------------------------ on the form of one person

create or replace function app.person_facts(person uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('name', app.full_name(u), 'preferred_name', u.preferred_name, 'employee_id', u.employee_id,
    'title', u.title, 'mobile', u.mobile, 'email', l.email, 'username', l.username, 'role', r.name,
    'reports_to', (select app.full_name(m) from public.users m where m.id = u.reporting_manager_id),
    'area', app.area_words(u.area_id), 'mode', u.mode_override, 'is_monitored', u.is_monitored,
    'private_time_allowed', u.private_time_allowed, 'has_work_login', u.has_work_login,
    'two_factor_on', l.two_factor_on, 'two_factor_locked', l.two_factor_locked,
    'teams', (select coalesce(jsonb_agg(t.name order by t.name), '[]') from public.team_members m
      join public.teams t on t.id = m.team_id where m.user_id = u.id),
    'productivity_profile', (select p.name from public.productivity_profile_people m
      join public.productivity_profiles p on p.id = m.profile_id where m.entity_id = u.entity_id and m.user_id = u.id),
    'scope', (select coalesce(jsonb_agg(concat_ws(' ', i.side, i.kind, app.item_words(i),
        'in ' || (select string_agg(place, ', ') from jsonb_array_elements_text(app.item_places(i)) place))
        order by i.created_at), '[]')
      from public.scope_items i where i.scope_set_id = u.scope_set_id))
  from public.users u join public.roles r on r.id = u.role_id left join public.user_logins l on l.user_id = u.id
  where u.id = person;
$$;

-- Gives a person this profile, or none. Whoever changes it needs the right to change the lists.
create function app.give_profile(me public.users, person uuid, profile uuid) returns void
language plpgsql volatile set search_path = '' as $$
begin
  if profile is not distinct from (
    select m.profile_id from public.productivity_profile_people m where m.entity_id = me.entity_id and m.user_id = person)
  then
    return;
  end if;
  if not app.can('profiles.manage') then
    raise exception 'not_held';
  end if;
  if profile is null then
    delete from public.productivity_profile_people m where m.entity_id = me.entity_id and m.user_id = person;
    return;
  end if;
  perform from public.productivity_profiles p where p.entity_id = me.entity_id and p.id = profile and p.removed_at is null for share;
  if not found then
    raise exception 'invalid: profile';
  end if;
  insert into public.productivity_profile_people (entity_id, user_id, profile_id) values (me.entity_id, person, profile)
    on conflict (entity_id, user_id) do update set profile_id = excluded.profile_id;
end $$;

-- As before, with the profile and what there is to choose from.
create or replace function public.user_details(person uuid) returns jsonb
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
      'profile_id', case when shows_profiles then (select m.profile_id from public.productivity_profile_people m
        where m.entity_id = u.entity_id and m.user_id = u.id) end,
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

-- As before, and `typed` can name a profile, or none.
create or replace function public.user_update(person uuid, typed jsonb, link_hash text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  was constant public.users := app.person_to_edit(me, person);
  before constant jsonb := app.person_facts(person);
  after jsonb;
  checked boolean;
  had_email constant text := (select l.email from public.user_logins l where l.user_id = person);
  login public.user_logins;
  rule text;
begin
  perform app.save_person(me, was, typed);
  if typed ? 'profile_id' then
    perform app.give_profile(me, person, app.typed_id('profile', typed ->> 'profile_id'));
  end if;
  after := app.person_facts(person);
  if after <> before then
    perform app.write_audit(me.entity_id, me.id, 'User changed', 'user', person, app.only_changes(before, after),
      app.only_changes(after, before), after ->> 'name');
  end if;
  select u.task_check_on into checked from public.users u where u.id = person;
  if checked <> was.task_check_on then
    perform app.write_audit(me.entity_id, me.id, 'Task check switched', 'user', person,
      jsonb_build_object('task_check_on', was.task_check_on), jsonb_build_object('task_check_on', checked),
      after ->> 'name');
  end if;
  select l.* into login from public.user_logins l where l.user_id = person;
  if login.auth_user_id is not null or login.email is not distinct from had_email then
    return null;
  end if;
  perform app.need(link_hash is not null, 'link');
  perform app.create_invitation(person, link_hash, me.id);
  perform app.write_audit(me.entity_id, me.id, 'Invitation sent', 'user', person, null, null, after ->> 'name');
  return jsonb_build_object('email', login.email, 'first_name', typed ->> 'first_name',
    'company', (select e.name from public.entities e where e.id = me.entity_id));
exception when unique_violation then
  get stacked diagnostics rule = constraint_name;
  raise exception '%', app.taken_box(rule);
end $$;

grant execute on function public.profile_remove(uuid, text, text), public.profile_import(uuid, jsonb, boolean),
    public.profile_create(text, uuid, jsonb), public.profile_rename(uuid, text), public.profile_end(uuid),
    public.profile_people(uuid), public.profile_people_save(uuid, uuid[], uuid[])
  to authenticated;
