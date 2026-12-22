-- M0.6: the settings a company makes for itself: its details, places, teams, own words, roles and approvers.
--
-- Everything is written by the checked functions below. 'invalid: name' and 'duplicate: name' say which box is wrong.

---------------------------------------------------------------------------------------------------------- the columns

alter table public.entities
  add column gstin text check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');
update public.entities set gstin = '32ABCDE1234F1Z5' where is_demo;

-- Only the made-up offices of Demo Exports have a number so far.
update public.locations set phone = regexp_replace(phone, '[^0-9+]', '', 'g');
alter table public.locations
  drop constraint locations_short_name_check,
  add constraint locations_short_name_check check (char_length(trim(short_name)) between 1 and 15),
  add constraint locations_phone_check check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  add constraint locations_city_check check (char_length(city) <= 80),
  add constraint locations_address_check check (char_length(address) <= 300),
  -- The location's own ID, such as KOC-01. It can change. What other tables point at never does.
  add column code text check (code ~ '^[A-Z0-9.-]{1,15}$');

-- A deleted location stays for its old records, so its name can be used again.
drop index public.locations_name_key;
create unique index locations_name_key on public.locations (entity_id, lower(name)) where is_active;
create unique index locations_short_name_key on public.locations (entity_id, lower(short_name)) where is_active;

-- The first of name, name 2, name 3 and so on that no other location of the customer has.
create function app.free_location_name(customer uuid, wanted text, gap text, own uuid) returns text
language plpgsql stable set search_path = '' as $$
declare
  offer text := trim(left(wanted, 15));
  turn int := 1;
begin
  while exists (
    select from public.locations l
    where l.entity_id = customer and l.is_active and l.id is distinct from own
      and lower(case when gap = '' then l.code else l.short_name end) = lower(offer))
  loop
    turn := turn + 1;
    offer := trim(left(wanted, 15 - length(gap || turn))) || gap || turn;
  end loop;
  return offer;
end $$;

-- A location always has a short name and an ID. Whoever leaves them empty gets them from the name.
create function app.name_location() returns trigger
language plpgsql set search_path = '' as $$
begin
  if coalesce(trim(new.short_name), '') = '' then
    new.short_name := app.free_location_name(new.entity_id, trim(new.name), ' ', new.id);
  end if;
  if coalesce(new.code, '') = '' then
    new.code := app.free_location_name(new.entity_id,
      coalesce(nullif(regexp_replace(upper(new.name), '[^A-Z0-9.-]', '', 'g'), ''), 'LOC'), '', new.id);
  end if;
  return new;
end $$;
create trigger name_it before insert or update of short_name, code on public.locations
  for each row execute function app.name_location();
do $$
declare
  place uuid;
begin
  for place in select id from public.locations order by created_at, name loop
    update public.locations set code = null where id = place;
  end loop;
end $$;
-- Demo Exports has the short names of the prototype, and they read well as IDs too.
update public.locations l set code = upper(l.short_name) from public.entities e where e.id = l.entity_id and e.is_demo;
-- Locations are listed in the order they were added, and these four were all added at once.
update public.locations l set created_at = l.created_at + make_interval(secs => o.turn) from public.entities e,
    unnest(array['Head Office', 'Port Office', 'Warehouse', 'Mumbai Branch']) with ordinality o (name, turn)
  where e.id = l.entity_id and e.is_demo and l.name = o.name;
-- The same for its roles, and the day it became a customer.
update public.roles r set created_at = r.created_at + interval '1 second' from public.entities e
  where e.id = r.entity_id and e.org_id = '4820193756' and r.name = 'Branch Manager';
update public.entities set created_at = '2026-11-02 10:00+05:30' where org_id = '4820193756';
alter table public.locations alter column code set not null;
create unique index locations_code_key on public.locations (entity_id, code) where is_active;

-- Nobody can be placed, or come back, in a location that was deleted. The lock makes a deletion and a move wait for each
-- other.
create function app.need_open_location(customer uuid, place uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform from public.locations l where l.entity_id = customer and l.id = place and l.is_active for share;
  if not found then
    raise exception 'invalid: place';
  end if;
end $$;
create function app.guard_user_place() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status <> 'deactivated' then
    perform app.need_open_location(new.entity_id, new.home_location_id);
  end if;
  return new;
end $$;
create trigger guard_place before insert or update of home_location_id, area_id, status on public.users
  for each row execute function app.guard_user_place();
create function app.guard_pc_place() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.location_id is not null then
    perform app.need_open_location(new.entity_id, new.location_id);
  end if;
  return new;
end $$;
create trigger guard_place before insert or update of location_id, area_id on public.pcs
  for each row execute function app.guard_pc_place();

----------------------------------------------------------------------------------------------------------- the tables

create table public.terminology (
  entity_id uuid not null references public.entities (id),
  word text not null check (word in ('location', 'area', 'team', 'project', 'task')),
  singular text not null check (singular = trim(singular) and char_length(singular) between 1 and 30),
  plural text not null check (plural = trim(plural) and char_length(plural) between 1 and 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (entity_id, word)
);
comment on table public.terminology is 'The customer''s own words. No row means DayDesk''s word.';
create trigger touch before update on public.terminology for each row execute function app.touch();

create table public.approver_settings (
  entity_id uuid not null references public.entities (id),
  role_id uuid not null,
  kind text not null check (kind in ('reporting_manager', 'super_admin', 'admin', 'manager', 'person')),
  person_id uuid,
  -- The role that person had when they were chosen. When they can't approve any more, anyone in it can act.
  person_role_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (entity_id, role_id),
  check ((kind = 'person') = (person_id is not null) and (person_id is not null or person_role_id is null)),
  foreign key (entity_id, role_id) references public.roles (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, person_role_id) references public.roles (entity_id, id) on delete set null (person_role_id)
);
comment on table public.approver_settings is 'Who approves for the people of a role. No row means that nobody does.';
create index approver_settings_person on public.approver_settings (entity_id, person_id);
create index approver_settings_person_role on public.approver_settings (entity_id, person_role_id);
create trigger touch before update on public.approver_settings for each row execute function app.touch();

alter table public.terminology enable row level security;
alter table public.approver_settings enable row level security;
-- Every screen says these words, so everyone in the company reads them.
create policy terminology_read on public.terminology for select to authenticated
  using (entity_id = (select app.my_entity_id()));
create policy approver_settings_read on public.approver_settings for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('roles.view')));
grant select on public.terminology, public.approver_settings to authenticated;

create function app.create_default_approvers(customer uuid) returns void
language sql set search_path = '' as $$
  insert into public.approver_settings (entity_id, role_id, kind)
    select customer, r.id, case when r.base in ('super_admin', 'admin') then 'super_admin' else 'reporting_manager' end
    from public.roles r where r.entity_id = customer and r.base <> 'view_only';
$$;
do $$
begin
  perform app.create_default_approvers(id) from public.entities;
end $$;

create or replace function app.create_default_roles(customer uuid) returns void
language plpgsql set search_path = '' as $$
begin
  insert into public.roles (entity_id, name, base, default_mode, two_factor, two_factor_email, remember_days, is_locked) values
    (customer, 'Super Admin', 'super_admin', 'background', 'mandatory', false, 0, true),
    (customer, 'Admin', 'admin', 'interactive', 'mandatory', true, 0, false),
    (customer, 'Manager', 'manager', 'interactive', 'mandatory', true, 7, false),
    (customer, 'Employee', 'employee', 'interactive', 'off', true, 7, false),
    (customer, 'View Only', 'view_only', 'background', 'off', true, 7, false);
  insert into public.role_permissions (entity_id, role_id, permission)
    select customer, r.id, p.key from public.roles r join app.permissions p on r.base = any (p.starts_with)
    where r.entity_id = customer;
  perform app.create_default_approvers(customer);
end $$;

------------------------------------------------------------------------------------------------------------- helpers

-- The caller, once they hold the right. Everything below starts here.
create function app.need_right(permission text) returns public.users
language plpgsql stable set search_path = '' as $$
declare
  me public.users;
begin
  if not app.can(permission) then
    raise exception 'forbidden';
  end if;
  select * into me from public.users where id = app.my_user_id();
  return me;
end $$;

-- What was typed, trimmed. Too short or too long is refused by the name of its box.
create function app.typed(box text, words text, shortest int, longest int) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if char_length(coalesce(trim(words), '')) not between shortest and longest then
    raise exception 'invalid: %', box;
  end if;
  return nullif(trim(words), '');
end $$;

-- A role of the caller's company that may be edited, held until the change is made.
create function app.role_to_edit(customer uuid, role uuid) returns public.roles
language plpgsql volatile set search_path = '' as $$
declare
  found_one public.roles;
begin
  select r.* into found_one from public.roles r where r.id = role and r.entity_id = customer for update;
  if found_one.id is null then
    raise exception 'not_found';
  end if;
  if found_one.base = 'super_admin' then
    raise exception 'invalid: super_admin';
  end if;
  return found_one;
end $$;

------------------------------------------------------------------------------------------------- the company's details

create function public.company_update(legal_name text, short text, tax_number text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('company.manage');
  was public.entities;
  now_is public.entities;
begin
  select * into was from public.entities where id = me.entity_id for update;
  now_is := was;
  now_is.name := app.typed('name', legal_name, 2, 120);
  now_is.short_name := app.typed('short', short, 2, 40);
  now_is.gstin := upper(app.typed('gstin', tax_number, 0, 15));
  if now_is.gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    raise exception 'invalid: gstin';
  end if;
  update public.entities set name = now_is.name, short_name = now_is.short_name, gstin = now_is.gstin where id = was.id;
  perform app.write_audit(was.id, me.id, 'Organisation Profile changed', 'entity', was.id,
    jsonb_build_object('name', was.name, 'short_name', was.short_name, 'gstin', was.gstin),
    jsonb_build_object('name', now_is.name, 'short_name', now_is.short_name, 'gstin', now_is.gstin));
end $$;

-- What every page of everyone in the company needs. The rest of the company's row stays with those who may see it.
create function public.my_company() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', e.name, 'reporting_chain', e.reporting_chain, 'words', coalesce((
    select jsonb_agg(jsonb_build_object('word', t.word, 'singular', t.singular, 'plural', t.plural))
    from public.terminology t where t.entity_id = e.id), '[]'))
  from public.entities e where e.id = app.my_entity_id();
$$;

-------------------------------------------------------------------------------------------------------------- places

-- The locations the caller sees, each with its areas, and how many PCs and people they see there.
create function public.places_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.view');
  areas_seen constant uuid[] := app.my_area_ids();
  people_seen constant uuid[] := app.my_person_ids();
  pcs_seen constant uuid[] := app.my_pc_ids();
begin
  return (
    with here as (
      select a.id, a.location_id, a.name,
        (select count(*) from public.pcs p where p.entity_id = me.entity_id and p.location_id = a.location_id
          and p.area_id = a.id and p.id = any (pcs_seen)) as pcs,
        (select count(*) from public.users u where u.entity_id = me.entity_id and u.home_location_id = a.location_id
          and u.area_id = a.id and u.status <> 'deactivated' and u.id = any (people_seen)) as people
      from public.areas a where a.entity_id = me.entity_id and a.id = any (areas_seen)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id, 'name', l.name, 'short_name', l.short_name, 'code', l.code, 'city', l.city, 'address', l.address,
      'phone', l.phone, 'time_zone', l.time_zone, 'pcs', inside.pcs, 'people', inside.people, 'areas', inside.areas)
      order by l.created_at, l.name), '[]')
    from public.locations l
    cross join lateral (
      select sum(h.pcs) as pcs, sum(h.people) as people, jsonb_agg(
        jsonb_build_object('id', h.id, 'name', h.name, 'pcs', h.pcs, 'people', h.people) order by lower(h.name)) as areas
      from here h where h.location_id = l.id) inside
    where l.entity_id = me.entity_id and l.is_active and inside.areas is not null);
end $$;

-- Adds a location, with one area so that it can be used at once, or changes one.
create function public.location_save(
  location_id uuid, called text, short text, own_code text, in_city text, at_address text, phone_number text, zone text
) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  was public.locations;
  now_is public.locations;
  clash text;
begin
  if location_save.location_id is not null then
    select l.* into was from public.locations l
      where l.id = location_save.location_id and l.entity_id = me.entity_id and l.is_active for update;
    if was.id is null then
      raise exception 'not_found';
    end if;
  end if;
  now_is := was;
  now_is.name := app.typed('name', called, 2, 120);
  now_is.short_name := app.typed('short', short, 0, 15);
  now_is.code := upper(app.typed('code', own_code, 0, 15));
  now_is.city := app.typed('city', in_city, 0, 80);
  now_is.address := app.typed('address', at_address, 0, 300);
  now_is.phone := app.typed('phone', phone_number, 0, 16);
  now_is.time_zone := zone;
  if now_is.code !~ '^[A-Z0-9.-]+$' then
    raise exception 'invalid: code';
  end if;
  if now_is.phone !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'invalid: phone';
  end if;
  if not exists (select from pg_catalog.pg_timezone_names z where z.name = zone) then
    raise exception 'invalid: zone';
  end if;
  begin
    if was.id is null then
      insert into public.locations (entity_id, name, short_name, code, city, address, phone, time_zone)
        values (me.entity_id, now_is.name, coalesce(now_is.short_name, ''), now_is.code, now_is.city, now_is.address,
          now_is.phone, now_is.time_zone)
        returning * into now_is;
      insert into public.areas (entity_id, location_id, name) values (me.entity_id, now_is.id, 'General');
    else
      update public.locations l set name = now_is.name, short_name = coalesce(now_is.short_name, ''), code = now_is.code,
        city = now_is.city, address = now_is.address, phone = now_is.phone, time_zone = now_is.time_zone
        where l.id = was.id returning l.* into now_is;
    end if;
  exception when unique_violation then
    get stacked diagnostics clash = constraint_name;
    raise exception 'duplicate: %',
      case clash when 'locations_name_key' then 'name' when 'locations_short_name_key' then 'short' else 'code' end;
  end;
  perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Location added' else 'Location changed' end,
    'location', now_is.id, case when was.id is not null then app.location_details(was) end,
    app.location_details(now_is), now_is.name);
  return now_is.id;
end $$;

create function app.location_details(place public.locations) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('name', place.name, 'short_name', place.short_name, 'code', place.code, 'city', place.city,
    'address', place.address, 'phone', place.phone, 'time_zone', place.time_zone);
$$;

-- Deletes a location that nobody and nothing is in. Otherwise answers how many have to move first. Its row stays for the
-- records of the past.
create function public.location_deactivate(location_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  place public.locations;
  pcs int;
  people int;
begin
  select l.* into place from public.locations l
    where l.id = location_deactivate.location_id and l.entity_id = me.entity_id and l.is_active for update;
  if place.id is null then
    raise exception 'not_found';
  end if;
  pcs := (select count(*) from public.pcs p where p.entity_id = me.entity_id and p.location_id = place.id);
  people := (select count(*) from public.users u
    where u.entity_id = me.entity_id and u.home_location_id = place.id and u.status <> 'deactivated');
  if pcs + people > 0 then
    return jsonb_build_object('pcs', pcs, 'people', people);
  end if;
  update public.locations l set is_active = false where l.id = place.id;
  update public.areas a set is_active = false where a.entity_id = me.entity_id and a.location_id = place.id;
  perform app.write_audit(me.entity_id, me.id, 'Location deleted', 'location', place.id, app.location_details(place), null,
    place.name);
  return null;
end $$;

create function public.area_save(area_id uuid, location_id uuid, called text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  new_name constant text := app.typed('name', called, 2, 120);
  place constant text := (select l.name from public.locations l
    where l.id = area_save.location_id and l.entity_id = me.entity_id and l.is_active);
  was public.areas;
  made uuid := area_save.area_id;
begin
  if made is not null then
    select a.* into was from public.areas a
      where a.id = made and a.entity_id = me.entity_id and a.location_id = area_save.location_id for update;
  end if;
  if place is null or (made is not null and was.id is null) then
    raise exception 'not_found';
  end if;
  if made is null then
    insert into public.areas (entity_id, location_id, name) values (me.entity_id, area_save.location_id, new_name)
      returning id into made;
  else
    update public.areas a set name = new_name where a.id = made;
  end if;
  perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Area added' else 'Area renamed' end, 'area',
    made, case when was.id is not null then jsonb_build_object('name', was.name) end,
    jsonb_build_object('name', new_name), place || ' › ' || new_name);
  return made;
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

--------------------------------------------------------------------------------------------------------------- teams

-- The teams the caller sees, with the members and locations they see in each.
create function public.teams_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.view');
  teams_seen constant uuid[] := app.my_team_ids();
  people_seen constant uuid[] := app.my_person_ids();
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'about', t.about, 'manager_id', t.manager_id,
      'manager', trim(m.first_name || ' ' || m.last_name), 'members', inside.members, 'locations', inside.locations)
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

-- Who can run a team or approve: active people whose role is Super Admin, Admin or a kind of Manager.
create function app.leaders(customer uuid) returns table (person_id uuid, role_id uuid, base text)
language sql stable set search_path = '' as $$
  select u.id, r.id, r.base from public.users u join public.roles r on r.id = u.role_id
  where u.entity_id = customer and u.status = 'active' and r.base in ('super_admin', 'admin', 'manager');
$$;

create function public.leaders_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.users;
begin
  if not (app.can('masters.manage') or app.can('roles.manage')) then
    raise exception 'forbidden';
  end if;
  select * into me from public.users where id = app.my_user_id();
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', trim(u.first_name || ' ' || u.last_name),
      'role', r.name) order by u.first_name, u.last_name), '[]')
    from app.leaders(me.entity_id) one
    join public.users u on u.id = one.person_id join public.roles r on r.id = one.role_id
    where u.id = any (app.my_person_ids()));
end $$;

create function public.team_save(team_id uuid, called text, about_it text, manager uuid) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  was public.teams;
  now_is public.teams;
begin
  if team_save.team_id is not null then
    select t.* into was from public.teams t where t.id = team_save.team_id and t.entity_id = me.entity_id for update;
    if was.id is null then
      raise exception 'not_found';
    end if;
  end if;
  now_is := was;
  now_is.name := app.typed('name', called, 2, 120);
  now_is.about := app.typed('about', about_it, 0, 200);
  if manager is distinct from was.manager_id or was.id is null then
    if not exists (select from app.leaders(me.entity_id) one where one.person_id = manager) then
      raise exception 'invalid: manager';
    end if;
  end if;
  if was.id is null then
    insert into public.teams (entity_id, name, about, manager_id)
      values (me.entity_id, now_is.name, now_is.about, manager) returning * into now_is;
  else
    update public.teams t set name = now_is.name, about = now_is.about, manager_id = manager where t.id = was.id
      returning t.* into now_is;
  end if;
  perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Team added' else 'Team changed' end, 'team',
    now_is.id, case when was.id is not null then app.team_details(was) end, app.team_details(now_is), now_is.name);
  return now_is.id;
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

create function app.team_details(team public.teams) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('name', team.name, 'about', team.about,
    'manager', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = team.manager_id));
$$;

------------------------------------------------------------------------------------------------- the company's own words

-- Takes only the words that change. An empty word goes back to DayDesk's own.
create function public.terms_save(words jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  was jsonb;
  key text;
  one text;
  many text;
begin
  perform from public.entities e where e.id = me.entity_id for update;
  was := app.own_words(me.entity_id);
  for key in select jsonb_object_keys(words) loop
    one := trim(coalesce(words -> key ->> 'singular', ''));
    many := trim(coalesce(words -> key ->> 'plural', ''));
    if key not in ('location', 'area', 'team', 'project', 'task')
      or (one <> '' and (char_length(one) > 30 or char_length(many) not between 1 and 30))
    then
      raise exception 'invalid: %', key;
    end if;
    if one = '' then
      delete from public.terminology t where t.entity_id = me.entity_id and t.word = key;
    else
      insert into public.terminology as t (entity_id, word, singular, plural) values (me.entity_id, key, one, many)
        on conflict (entity_id, word) do update set singular = excluded.singular, plural = excluded.plural;
    end if;
  end loop;
  perform app.write_audit(me.entity_id, me.id, 'Words changed', 'terminology', null, was, app.own_words(me.entity_id));
end $$;

create function app.own_words(customer uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.word, t.singular || ' / ' || t.plural), '{}')
  from public.terminology t where t.entity_id = customer;
$$;

--------------------------------------------------------------------------------------------------------------- roles

-- Role Master: every role with its rights, the rights its kind can have, its approver and its people.
create function public.roles_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('roles.view');
begin
  return (
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'base', r.base, 'default_mode', r.default_mode, 'mine', r.id = me.role_id,
      'rights', case when r.base = 'super_admin' then (select jsonb_agg(p.key) from app.permissions p)
        else coalesce((select jsonb_agg(g.permission) from public.role_permissions g where g.role_id = r.id), '[]') end,
      'can_have', coalesce((select jsonb_agg(p.key) from app.permissions p where r.base = any (p.may_have)), '[]'),
      'approver', (
        select jsonb_build_object('kind', s.kind, 'person_id', s.person_id,
          'person', (select trim(u.first_name || ' ' || u.last_name) || ' (' || pr.name || ')'
            from public.users u join public.roles pr on pr.id = u.role_id where u.id = s.person_id))
        from public.approver_settings s where s.entity_id = r.entity_id and s.role_id = r.id),
      'people_count', (select count(*) from public.users u
        where u.entity_id = r.entity_id and u.role_id = r.id and u.status <> 'deactivated'),
      -- Enough to recognise the group. The full list is in User Master.
      'people', coalesce((select jsonb_agg(first_ones.name) from (
        select trim(u.first_name || ' ' || u.last_name) as name from public.users u
        where u.entity_id = r.entity_id and u.role_id = r.id and u.status <> 'deactivated'
          and u.id = any (app.my_person_ids())
        order by 1 limit 20) first_ones), '[]'))
      order by array_position(array['super_admin', 'admin', 'manager', 'employee', 'view_only'], r.base), r.created_at, r.name)
    from public.roles r where r.entity_id = me.entity_id);
end $$;

create function public.role_duplicate(from_role uuid, called text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('roles.manage');
  new_name constant text := app.typed('name', called, 2, 120);
  origin public.roles;
  made uuid;
begin
  select r.* into origin from public.roles r where r.id = from_role and r.entity_id = me.entity_id for share;
  if origin.id is null then
    raise exception 'not_found';
  end if;
  if origin.base = 'super_admin' then
    raise exception 'invalid: from';
  end if;
  if exists (select from public.role_permissions g where g.role_id = origin.id and not app.can(g.permission)) then
    raise exception 'not_held';
  end if;
  insert into public.roles (entity_id, name, base, default_mode, two_factor, two_factor_app, two_factor_email,
      two_factor_from, two_factor_may_turn_off, remember_days, ai_allowed)
    values (origin.entity_id, new_name, origin.base, origin.default_mode, origin.two_factor, origin.two_factor_app,
      origin.two_factor_email, origin.two_factor_from, origin.two_factor_may_turn_off, origin.remember_days,
      origin.ai_allowed)
    returning id into made;
  insert into public.role_permissions (entity_id, role_id, permission)
    select g.entity_id, made, g.permission from public.role_permissions g where g.role_id = origin.id;
  insert into public.approver_settings (entity_id, role_id, kind, person_id, person_role_id)
    select s.entity_id, made, s.kind, s.person_id, s.person_role_id
    from public.approver_settings s where s.entity_id = origin.entity_id and s.role_id = origin.id;
  perform app.write_audit(me.entity_id, me.id, 'Role added', 'role', made, null, null,
    new_name || ', a copy of ' || origin.name);
  return made;
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

create function public.role_rename(role_id uuid, called text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('roles.manage');
  was constant public.roles := app.role_to_edit(me.entity_id, role_rename.role_id);
  new_name constant text := app.typed('name', called, 2, 120);
begin
  update public.roles r set name = new_name where r.id = was.id;
  perform app.write_audit(me.entity_id, me.id, 'Role renamed', 'role', was.id, jsonb_build_object('name', was.name),
    jsonb_build_object('name', new_name), new_name);
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

-- Deletes a role that nobody has or is about to get in a hand-over. Otherwise answers how many people have it, and how many of them are deactivated.
create function public.role_delete(role_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('roles.manage');
  was constant public.roles := app.role_to_edit(me.entity_id, role_delete.role_id);
  counted jsonb;
begin
  select jsonb_build_object('people', count(*), 'deactivated', count(*) filter (where u.status = 'deactivated'))
    into counted from public.users u where u.entity_id = me.entity_id and u.role_id = was.id;
  if (counted ->> 'people')::int > 0 then
    return counted;
  end if;
  if exists (select from public.handovers h where h.entity_id = me.entity_id and h.next_role_id = was.id
    and h.finished_at is null and h.cancelled_at is null and h.expires_at > now())
  then
    raise exception 'in_handover';
  end if;
  delete from public.roles r where r.id = was.id;
  perform app.write_audit(me.entity_id, me.id, 'Role deleted', 'role', was.id, jsonb_build_object('name', was.name), null,
    was.name);
  return null;
end $$;

-- Gives rights to a role or takes them away. Nobody hands out, or takes away, a right they don't hold themselves.
create function public.role_rights_save(role_id uuid, rights text[], given boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('roles.manage');
  role constant public.roles := app.role_to_edit(me.entity_id, role_rights_save.role_id);
  permission text;
  was jsonb;
begin
  if coalesce(cardinality(rights), 0) = 0 or given is null then
    raise exception 'invalid';
  end if;
  foreach permission in array rights loop
    if not app.can(permission) then
      raise exception 'not_held';
    end if;
  end loop;
  was := app.rights_held(role.id, rights);
  if given then
    insert into public.role_permissions (entity_id, role_id, permission)
      select role.entity_id, role.id, wanted from unnest(rights) wanted
      on conflict on constraint role_permissions_pkey do nothing;
  else
    delete from public.role_permissions g where g.role_id = role.id and g.permission = any (rights);
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Role changed', 'role', role.id, was, app.rights_held(role.id, rights),
    role.name);
end $$;

create function app.rights_held(role uuid, rights text[]) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_object_agg(one, exists (
    select from public.role_permissions g where g.role_id = role and g.permission = one)) from unnest(rights) one;
$$;

-- What people of this role get unless it is changed for them. Nobody changes their own monitoring settings, so an Admin
-- leaves their own role to a Super Admin.
create function public.role_mode_save(role_id uuid, mode text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('roles.manage');
  was constant public.roles := app.role_to_edit(me.entity_id, role_mode_save.role_id);
begin
  if coalesce(mode, '') not in ('background', 'interactive') then
    raise exception 'invalid: mode';
  end if;
  if me.role_id = was.id then
    raise exception 'own_role';
  end if;
  update public.roles r set default_mode = mode where r.id = was.id;
  perform app.write_audit(me.entity_id, me.id, 'Role changed', 'role', was.id,
    jsonb_build_object('default_mode', was.default_mode), jsonb_build_object('default_mode', mode), was.name);
end $$;

----------------------------------------------------------------------------------------------------------- approvers

create function public.approver_save(role_id uuid, approver text, person uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('roles.manage');
  role constant public.roles := app.role_to_edit(me.entity_id, approver_save.role_id);
  persons_role constant uuid := (select one.role_id from app.leaders(me.entity_id) one where one.person_id = person);
  was jsonb;
begin
  if coalesce(approver, '') not in ('reporting_manager', 'super_admin', 'admin', 'manager', 'person')
    or (approver = 'person') <> (person is not null) or (person is not null and persons_role is null)
  then
    raise exception 'invalid: approver';
  end if;
  was := app.approver_details(role.entity_id, role.id);
  insert into public.approver_settings as s (entity_id, role_id, kind, person_id, person_role_id)
    values (role.entity_id, role.id, approver, person, persons_role)
    on conflict on constraint approver_settings_pkey do update
      set kind = excluded.kind, person_id = excluded.person_id, person_role_id = excluded.person_role_id;
  perform app.write_audit(me.entity_id, me.id, 'Role changed', 'role', role.id, was,
    app.approver_details(role.entity_id, role.id), role.name);
end $$;

create function app.approver_details(customer uuid, role uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('approver', (
    select coalesce(trim(u.first_name || ' ' || u.last_name), s.kind)
    from public.approver_settings s left join public.users u on u.id = s.person_id
    where s.entity_id = customer and s.role_id = role));
$$;

-- Who may approve something of this person, and whom it goes to. Anyone in the approver's role can act, so nothing waits
-- for someone who is away, and when the approver has left it goes to all of them. Nobody approves their own.
create function app.approvers_for(person uuid) returns table (approver_id uuid, goes_to boolean)
language plpgsql stable set search_path = '' as $$
declare
  asks public.users;
  setting public.approver_settings;
  chosen uuid;
  chosen_role uuid;
begin
  select * into asks from public.users where id = person;
  select s.* into setting from public.approver_settings s
    where s.entity_id = asks.entity_id and s.role_id = asks.role_id;
  if setting.kind = 'reporting_manager' then
    chosen := asks.reporting_manager_id;
    chosen_role := (select role_id from public.users where id = chosen);
  elsif setting.kind = 'person' then
    chosen := setting.person_id;
    chosen_role := coalesce(
      (select one.role_id from app.leaders(asks.entity_id) one where one.person_id = chosen), setting.person_role_id);
  end if;
  return query
    with able as (
      select one.person_id from app.leaders(asks.entity_id) one
      where one.person_id <> asks.id and (one.role_id = chosen_role or one.base = setting.kind)
    )
    select able.person_id, able.person_id = chosen or not exists (select from able a where a.person_id = chosen)
      or chosen is null
    from able;
  if not found then
    raise exception 'no_approver';
  end if;
end $$;

-------------------------------------------------------------------------------------------------------- who may run what

grant execute on function
  public.company_update(text, text, text), public.my_company(), public.places_list(),
  public.location_save(uuid, text, text, text, text, text, text, text), public.location_deactivate(uuid),
  public.area_save(uuid, uuid, text), public.teams_list(), public.leaders_list(),
  public.team_save(uuid, text, text, uuid), public.terms_save(jsonb), public.roles_list(),
  public.role_duplicate(uuid, text), public.role_rename(uuid, text), public.role_delete(uuid),
  public.role_rights_save(uuid, text[], boolean), public.role_mode_save(uuid, text),
  public.approver_save(uuid, text, uuid)
  to authenticated;
