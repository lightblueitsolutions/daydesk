-- M0.3: customers, their people and places, who may see what, and the audit trail.
--
-- Every read passes the same checks (04-architecture.md section 5.1). Policies call the app.* helpers inside
-- "(select ...)", so each is worked out once per request. Nobody writes to a table directly: later changes add
-- checked functions.

-- The server key passes every read rule, so from here on it reaches nothing either, except the functions a later change
-- opens to it by name. A stolen key then can't read or empty a table.
alter default privileges for role postgres in schema public revoke all on tables from service_role;
alter default privileges for role postgres in schema public revoke all on sequences from service_role;
alter default privileges for role postgres in schema public revoke all on functions from service_role;

---------------------------------------------------------------------------------------------------- numbers and dates

create function app.touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Four of the same digit in a row, a run of four up or down, or the same read backwards.
create function app.looks_chosen(number text) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  return number ~ '(\d)\1{3}'
    or number = reverse(number)
    or exists (
      select from generate_series(1, length(number) - 3) as place
      where position(substr(number, place, 4) in '0123456789') > 0
         or position(substr(number, place, 4) in '9876543210') > 0);
end $$;

-- An unpredictable number of this many digits that doesn't start with 0.
create function app.random_number(digits int) returns text
language plpgsql volatile set search_path = '' as $$
declare
  smallest constant numeric := 10::numeric ^ (digits - 1);
  drawn numeric;
begin
  -- 60 random bits. Taking the remainder favours a number by less than one part in a hundred million.
  drawn := ('x' || lpad(encode(extensions.gen_random_bytes(8), 'hex'), 16, '0'))::bit(64)::bigint & 1152921504606846975;
  return (smallest + mod(drawn, 9 * smallest))::bigint::text;
end $$;

create table public.retired_org_ids (
  org_id text primary key,
  retired_at timestamptz not null default now()
);
create table public.retired_user_numbers (
  user_number text primary key,
  retired_at timestamptz not null default now()
);
alter table public.retired_org_ids enable row level security;
alter table public.retired_user_numbers enable row level security;
comment on table public.retired_org_ids is 'Product-wide. Organisation IDs never to be used again.';
comment on table public.retired_user_numbers is 'Product-wide. User IDs never to be used again.';

--------------------------------------------------------------------------------------------------------- the customer

create table public.entities (
  id uuid primary key default gen_random_uuid(),
  org_id text not null unique check (org_id ~ '^[1-9][0-9]{9}$'),
  name text not null check (char_length(trim(name)) between 2 and 120),
  short_name text not null check (char_length(trim(short_name)) between 2 and 40),
  is_demo boolean not null default false,
  status text not null default 'active' check (status in ('active', 'locked', 'cancelled')),
  support_name text not null check (char_length(trim(support_name)) between 2 and 120),
  support_email text not null check (support_email = lower(support_email) and support_email like '%_@_%'),
  support_phone text not null check (support_phone ~ '^\+[1-9][0-9]{6,14}$'),
  country text not null default 'IN' check (country ~ '^[A-Z]{2}$'),
  region text,
  phone_code text not null default '+91' check (phone_code ~ '^\+[1-9][0-9]{0,3}$'),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  time_zone text not null default 'Asia/Kolkata',
  time_format text not null default '24h' check (time_format in ('12h', '24h')),
  date_format text not null default 'DD MMM YYYY',
  financial_year_start int not null default 4 check (financial_year_start between 1 and 12),
  reporting_chain text not null default 'whole' check (reporting_chain in ('whole', 'direct')),
  monitoring_basis_confirmed_on date,
  monitoring_basis_confirmed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((monitoring_basis_confirmed_on is null) = (monitoring_basis_confirmed_by is null))
);
comment on column public.entities.monitoring_basis_confirmed_on is
  'When the customer confirmed in writing that it may lawfully monitor its people, and who confirmed it.';

create function app.new_org_id() returns text
language plpgsql volatile set search_path = '' as $$
declare
  drawn text;
begin
  loop
    drawn := app.random_number(10);
    exit when not app.looks_chosen(drawn)
      and not exists (select from public.entities where org_id = drawn)
      and not exists (select from public.retired_org_ids where org_id = drawn);
  end loop;
  return drawn;
end $$;

create function app.guard_entity() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    insert into public.retired_org_ids (org_id) values (old.org_id);
    return old;
  end if;
  if tg_op = 'UPDATE' and new.org_id <> old.org_id then
    raise exception 'invalid' using detail = 'An Organisation ID never changes';
  end if;
  if tg_op = 'UPDATE' and new.is_demo <> old.is_demo then
    raise exception 'invalid' using detail = 'The demo mark never changes';
  end if;
  if tg_op = 'INSERT' and exists (select from public.retired_org_ids where org_id = new.org_id) then
    raise exception 'invalid' using detail = 'This Organisation ID was used before';
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.entities
  for each row execute function app.guard_entity();
create trigger touch before update on public.entities for each row execute function app.touch();

-- The customers that usage totals count. Every total starts here, so the demo company is never in one.
create function app.counted_customers() returns setof uuid
language sql stable set search_path = '' as $$
  select id from public.entities where not is_demo;
$$;

-------------------------------------------------------------------------------------------------------------- places

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  name text not null check (char_length(trim(name)) between 2 and 120),
  short_name text not null check (char_length(trim(short_name)) between 1 and 12),
  city text,
  address text,
  phone text,
  time_zone text not null default 'Asia/Kolkata',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id)
);
create unique index locations_name_key on public.locations (entity_id, lower(name));
create trigger touch before update on public.locations for each row execute function app.touch();

create table public.areas (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  location_id uuid not null,
  name text not null check (char_length(trim(name)) between 2 and 120),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  unique (entity_id, location_id, id),
  foreign key (entity_id, location_id) references public.locations (entity_id, id)
);
create unique index areas_name_key on public.areas (entity_id, location_id, lower(name));
create trigger touch before update on public.areas for each row execute function app.touch();

--------------------------------------------------------------------------------------------------------------- roles

-- Every right a role can have. `may_have` lists the kinds of role that can ever hold it, `starts_with` those that get
-- it at the start. A right that can be held but isn't given at the start is a sensitive one (01-prd.md section 3.2).
-- A Super Admin has every right without a row.
create table app.permissions (
  key text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  may_have text[] not null,
  starts_with text[] not null,
  check (starts_with <@ may_have and may_have <@ array['admin', 'manager', 'employee', 'view_only'])
);
insert into app.permissions (key, may_have, starts_with) values
  ('monitoring.view', '{admin,manager,view_only}', '{admin,manager,view_only}'),
  ('monitoring.export', '{admin,manager,view_only}', '{admin,manager,view_only}'),
  ('screenshots.view', '{admin,manager}', '{}'),
  ('live.start', '{admin,manager}', '{}'),
  ('recordings.view', '{admin,manager}', '{}'),
  ('screen_text.view', '{admin,manager}', '{}'),
  ('media.export', '{admin,manager}', '{}'),
  ('alerts.view', '{admin,manager,view_only}', '{admin,manager,view_only}'),
  ('alerts.decide', '{admin,manager}', '{admin,manager}'),
  ('checks.view', '{admin,manager,view_only}', '{admin,manager,view_only}'),
  ('checks.decide', '{admin,manager}', '{admin,manager}'),
  ('checks.switch', '{admin}', '{admin}'),
  ('pcs.view', '{admin,manager,view_only}', '{admin,manager,view_only}'),
  ('pcs.manage', '{admin}', '{admin}'),
  ('program.download', '{admin}', '{admin}'),
  ('uninstall.approve', '{admin}', '{}'),
  ('rules.view', '{admin,manager,view_only}', '{admin,manager,view_only}'),
  ('rules.manage', '{admin}', '{admin}'),
  ('profiles.view', '{admin,manager,view_only}', '{admin,manager,view_only}'),
  ('profiles.manage', '{admin}', '{admin}'),
  ('capture.view', '{admin,manager}', '{admin,manager}'),
  ('capture.manage', '{admin}', '{admin}'),
  ('retention.view', '{admin}', '{}'),
  ('retention.manage', '{}', '{}'),
  ('company.view', '{admin}', '{admin}'),
  ('company.manage', '{admin}', '{admin}'),
  ('masters.view', '{admin,manager,view_only}', '{admin,manager,view_only}'),
  ('masters.manage', '{admin}', '{admin}'),
  ('roles.view', '{admin}', '{admin}'),
  ('roles.manage', '{admin}', '{admin}'),
  ('subscription.view', '{}', '{}'),
  ('subscription.manage', '{}', '{}'),
  ('audit.view', '{admin}', '{admin}'),
  ('audit.export', '{admin}', '{admin}'),
  ('reports.view', '{admin,manager,view_only}', '{admin,manager,view_only}'),
  ('reports.schedule', '{admin,manager}', '{admin,manager}'),
  ('company.export', '{}', '{}'),
  ('work.view', '{admin,manager,employee,view_only}', '{admin,manager,employee,view_only}'),
  ('work.manage', '{admin,manager}', '{admin,manager}'),
  ('templates.manage', '{admin,manager}', '{admin,manager}'),
  ('timesheets.decide', '{admin,manager}', '{admin,manager}'),
  ('clients.view', '{admin,view_only}', '{admin,view_only}'),
  ('clients.manage', '{admin}', '{admin}'),
  ('budgets.view', '{admin,manager,view_only}', '{admin,manager,view_only}'),
  ('budgets.manage', '{admin}', '{admin}');

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  name text not null check (char_length(trim(name)) between 2 and 120),
  base text not null check (base in ('super_admin', 'admin', 'manager', 'employee', 'view_only')),
  default_mode text not null check (default_mode in ('background', 'interactive')),
  two_factor text not null check (two_factor in ('off', 'optional', 'mandatory')),
  remember_days int not null default 0 check (remember_days between 0 and 30),
  ai_allowed boolean not null default false,
  is_locked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id)
);
comment on column public.roles.default_mode is
  'Background shows no prompts (Quiet mode). In both modes the program stays listed and the person is told once.';
create unique index roles_name_key on public.roles (entity_id, lower(name));
create unique index roles_one_super_admin on public.roles (entity_id) where base = 'super_admin';
create trigger touch before update on public.roles for each row execute function app.touch();

-- The kind decides which rights a role may ever have, so it stays as it was made.
create function app.guard_role() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.base <> old.base then
    raise exception 'invalid' using detail = 'The kind of a role never changes';
  end if;
  return new;
end $$;
create trigger guard before update on public.roles for each row execute function app.guard_role();

create table public.role_permissions (
  entity_id uuid not null references public.entities (id),
  role_id uuid not null,
  permission text not null references app.permissions (key),
  created_at timestamptz not null default now(),
  primary key (entity_id, role_id, permission),
  foreign key (entity_id, role_id) references public.roles (entity_id, id) on delete cascade
);
create index role_permissions_permission on public.role_permissions (permission);

create function app.guard_role_permission() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (
    select from public.roles r join app.permissions p on p.key = new.permission
    where r.id = new.role_id and r.base = any (p.may_have))
  then
    raise exception 'invalid' using detail = 'This kind of role can never have this right';
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.role_permissions
  for each row execute function app.guard_role_permission();

-- The five roles every customer starts with.
create function app.create_default_roles(customer uuid) returns void
language plpgsql set search_path = '' as $$
begin
  insert into public.roles (entity_id, name, base, default_mode, two_factor, is_locked) values
    (customer, 'Super Admin', 'super_admin', 'background', 'mandatory', true),
    (customer, 'Admin', 'admin', 'interactive', 'mandatory', false),
    (customer, 'Manager', 'manager', 'interactive', 'mandatory', false),
    (customer, 'Employee', 'employee', 'interactive', 'off', false),
    (customer, 'View Only', 'view_only', 'background', 'off', false);
  insert into public.role_permissions (entity_id, role_id, permission)
    select customer, r.id, p.key from public.roles r join app.permissions p on r.base = any (p.starts_with)
    where r.entity_id = customer;
end $$;

------------------------------------------------------------------------------------------------- the shared scope picker

create table public.scope_sets (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id)
);
create trigger touch before update on public.scope_sets for each row execute function app.touch();

-- `target_id` has no foreign key, because it names a location, an Area, a team or a person. A target of another
-- customer matches nothing: every lookup below also asks for the set's own customer.
create table public.scope_items (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  scope_set_id uuid not null,
  side text not null check (side in ('include', 'exclude')),
  kind text not null check (kind in ('all', 'location', 'area', 'same_area', 'team', 'person')),
  target_id uuid,
  location_ids uuid[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((target_id is null) = (kind = 'all')),
  check ((location_ids is not null) = (kind = 'same_area')),
  check (side = 'include' or kind in ('location', 'area', 'team', 'person')),
  foreign key (entity_id, scope_set_id) references public.scope_sets (entity_id, id) on delete cascade
);
create index scope_items_set on public.scope_items (entity_id, scope_set_id);
create trigger touch before update on public.scope_items for each row execute function app.touch();

-------------------------------------------------------------------------------------------------------------- people

create table public.users (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  user_number text not null unique check (user_number ~ '^[1-9][0-9]{7}$'),
  first_name text not null check (char_length(trim(first_name)) between 1 and 50),
  last_name text not null default '' check (char_length(last_name) <= 50),
  preferred_name text check (char_length(trim(preferred_name)) between 1 and 50),
  employee_id text check (char_length(trim(employee_id)) between 1 and 50),
  title text check (char_length(title) <= 120),
  mobile text check (mobile ~ '^\+[1-9][0-9]{6,14}$'),
  reporting_manager_id uuid check (reporting_manager_id <> id),
  role_id uuid not null,
  home_location_id uuid not null,
  area_id uuid not null,
  mode_override text check (mode_override in ('background', 'interactive')),
  is_monitored boolean not null default true,
  has_work_login boolean not null default false,
  task_check_on boolean not null default true,
  private_time_allowed boolean not null default true,
  scope_set_id uuid,
  status text not null default 'invited' check (status in ('invited', 'active', 'suspended', 'deactivated')),
  last_active_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  foreign key (entity_id, reporting_manager_id) references public.users (entity_id, id),
  foreign key (entity_id, role_id) references public.roles (entity_id, id),
  foreign key (entity_id, home_location_id) references public.locations (entity_id, id),
  foreign key (entity_id, home_location_id, area_id) references public.areas (entity_id, location_id, id),
  foreign key (entity_id, scope_set_id) references public.scope_sets (entity_id, id)
);
create index users_reporting_manager on public.users (entity_id, reporting_manager_id);
create index users_role on public.users (entity_id, role_id);
create index users_place on public.users (entity_id, home_location_id, area_id);
create index users_scope_set on public.users (entity_id, scope_set_id);
create unique index users_employee_id_key on public.users (entity_id, lower(employee_id));

create function app.new_user_number() returns text
language plpgsql volatile set search_path = '' as $$
declare
  drawn text;
begin
  loop
    drawn := app.random_number(8);
    exit when not app.looks_chosen(drawn)
      and not exists (select from public.users where user_number = drawn)
      and not exists (select from public.retired_user_numbers where user_number = drawn);
  end loop;
  return drawn;
end $$;

create function app.guard_user() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    insert into public.retired_user_numbers (user_number) values (old.user_number);
    return old;
  end if;
  if tg_op = 'UPDATE' and new.user_number <> old.user_number then
    raise exception 'invalid' using detail = 'A User ID never changes';
  end if;
  if tg_op = 'INSERT' and exists (select from public.retired_user_numbers where user_number = new.user_number) then
    raise exception 'invalid' using detail = 'This User ID was used before';
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.users
  for each row execute function app.guard_user();
create trigger touch before update on public.users for each row execute function app.touch();

-- Only for people who sign in. Username and email are unique in the whole product.
create table public.user_logins (
  user_id uuid primary key,
  entity_id uuid not null references public.entities (id),
  auth_user_id uuid unique references auth.users (id) on delete set null,
  username text not null unique check (username ~ '^[a-z0-9]([a-z0-9._-]{1,28})[a-z0-9]$'),
  email text not null unique check (email = lower(email) and email like '%_@_%'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, user_id) references public.users (entity_id, id) on delete cascade
);
create index user_logins_user on public.user_logins (entity_id, user_id);
create trigger touch before update on public.user_logins for each row execute function app.touch();

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  name text not null check (char_length(trim(name)) between 2 and 120),
  about text check (char_length(about) <= 200),
  manager_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  foreign key (entity_id, manager_id) references public.users (entity_id, id)
);
create unique index teams_name_key on public.teams (entity_id, lower(name));
create index teams_manager on public.teams (entity_id, manager_id);
create trigger touch before update on public.teams for each row execute function app.touch();

create table public.team_members (
  entity_id uuid not null references public.entities (id),
  team_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (entity_id, team_id, user_id),
  foreign key (entity_id, team_id) references public.teams (entity_id, id) on delete cascade,
  foreign key (entity_id, user_id) references public.users (entity_id, id) on delete cascade
);
create index team_members_user on public.team_members (entity_id, user_id);

------------------------------------------------------------------------------------------------------ who is asking

-- The one place that turns a sign-in into a person. Everything below asks here, so whatever stops a person here
-- (leaving, suspension and, later, an ended session or a missing second step) closes every table at once.
create function app.my_user_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select u.id
    from public.user_logins l
    join public.users u on u.id = l.user_id
    join public.entities e on e.id = u.entity_id
    where l.auth_user_id = auth.uid() and u.status = 'active' and e.status <> 'cancelled');
end $$;

create function app.my_entity_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select entity_id from public.users where id = app.my_user_id());
end $$;

create function app.my_role_base() returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select r.base from public.users u join public.roles r on r.id = u.role_id
    where u.id = app.my_user_id());
end $$;

create function app.can(permission text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select from app.permissions p where p.key = can.permission) then
    raise exception 'invalid' using detail = format('No such right: %s', can.permission);
  end if;
  return coalesce(app.my_role_base() = 'super_admin', false) or exists (
    select from public.users u
    join public.role_permissions r on r.entity_id = u.entity_id and r.role_id = u.role_id
    where u.id = app.my_user_id() and r.permission = can.permission);
end $$;

-- Super Admins and Admins see the whole company, so their lists of people are never worked out.
create function app.sees_everyone() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce(app.my_role_base() in ('super_admin', 'admin'), false);
end $$;

-------------------------------------------------------------------------------------------------------- what a scope covers

-- The Areas one side of a scope names, directly or through their location.
create function app.scope_side_areas(customer uuid, scope uuid, chosen_side text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a.id
  from public.scope_items i
  join public.areas a on a.entity_id = i.entity_id and (
    i.kind = 'all'
    or (i.kind = 'location' and a.location_id = i.target_id)
    or (i.kind = 'area' and a.id = i.target_id)
    or (i.kind = 'same_area' and a.location_id = any (i.location_ids) and lower(a.name) = (
      select lower(named.name) from public.areas named where named.entity_id = i.entity_id and named.id = i.target_id)))
  where i.entity_id = customer and i.scope_set_id = scope and i.side = chosen_side;
$$;

create function app.scope_side_people(customer uuid, scope uuid, chosen_side text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select u.id from public.users u
  where u.entity_id = customer and u.area_id in (select app.scope_side_areas(customer, scope, chosen_side))
  union
  select u.id
  from public.scope_items i
  join public.users u on u.entity_id = i.entity_id and (
    (i.kind = 'person' and u.id = i.target_id)
    or (i.kind = 'team' and exists (
      select from public.team_members m
      where m.entity_id = i.entity_id and m.team_id = i.target_id and m.user_id = u.id)))
  where i.entity_id = customer and i.scope_set_id = scope and i.side = chosen_side;
$$;

-- The Areas a scope covers: included and not excluded. PCs without a person are seen through these.
create function app.scope_area_ids(customer uuid, scope uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id), '{}') from (
    select app.scope_side_areas(customer, scope, 'include') as id
    except select app.scope_side_areas(customer, scope, 'exclude')) covered;
$$;

-- The people a scope covers. Used for viewing scopes and, later, for rules.
create function app.scope_person_ids(customer uuid, scope uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id), '{}') from (
    select app.scope_side_people(customer, scope, 'include') as id
    except select app.scope_side_people(customer, scope, 'exclude')) covered;
$$;

------------------------------------------------------------------------------------------------------ what I may see

-- Themselves; for a Manager or View Only person also their teams (and the teams below, unless the company chose direct
-- reportees only) and their viewing scope. An exception in the viewing scope wins over both.
create function app.my_person_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.users;
  whole_chain boolean;
begin
  select * into me from public.users where id = app.my_user_id();
  if me.id is null then
    return '{}';
  end if;
  if app.sees_everyone() then
    return array(select id from public.users where entity_id = me.entity_id);
  end if;
  if app.my_role_base() = 'employee' then
    return array[me.id];
  end if;
  whole_chain := (select reporting_chain = 'whole' from public.entities where id = me.entity_id);
  return array(
    with recursive reports (manager_id, person_id) as (
      -- Teams only. A reporting manager gets notices and approvals, which open nothing (03-screens.md section 18, P7).
      select t.manager_id, m.user_id
      from public.teams t join public.team_members m on m.entity_id = t.entity_id and m.team_id = t.id
      where t.entity_id = me.entity_id
    ),
    below (id) as (
      select r.person_id from reports r where r.manager_id = me.id
      union
      select r.person_id from below b join reports r on r.manager_id = b.id where whole_chain
    )
    select me.id
    union
    ((select id from below union select app.scope_side_people(me.entity_id, me.scope_set_id, 'include'))
      except select app.scope_side_people(me.entity_id, me.scope_set_id, 'exclude')));
end $$;

-- The Areas in my own viewing scope. My teams' people don't open their Areas' other PCs.
create function app.my_scope_area_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.users;
begin
  select * into me from public.users where id = app.my_user_id();
  if app.sees_everyone() then
    return array(select id from public.areas where entity_id = me.entity_id);
  end if;
  if me.id is null or app.my_role_base() = 'employee' then
    return '{}';
  end if;
  return app.scope_area_ids(me.entity_id, me.scope_set_id);
end $$;

-- The Areas whose names I may read: those in my scope, and the home Areas of the people I see.
create function app.my_area_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
begin
  return array(
    select unnest(app.my_scope_area_ids())
    union
    select area_id from public.users where id = any (app.my_person_ids()));
end $$;

create function app.my_location_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
begin
  return array(select distinct location_id from public.areas where id = any (app.my_area_ids()));
end $$;

-- The teams I run, and the teams of the people I see.
create function app.my_team_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  people constant uuid[] := app.my_person_ids();
begin
  return array(
    select t.id from public.teams t where t.manager_id = any (people)
    union
    select m.team_id from public.team_members m where m.user_id = any (people));
end $$;

------------------------------------------------------------------------------------------------------- the audit trail

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default now(),
  actor_id uuid,
  actor_name text not null,
  action text not null check (char_length(action) between 1 and 80),
  target_kind text not null check (char_length(target_kind) between 1 and 40),
  target_id uuid,
  detail text,
  before_after jsonb,
  ip inet,
  device text,
  via text not null default 'screen' check (via in ('screen', 'ai', 'console', 'system'))
);
comment on table public.audit_log is 'Add only. Kept at least 5 years.';
comment on column public.audit_log.actor_id is
  'No foreign key, so the row outlives the person. actor_name keeps the name as it was.';
create index audit_log_newest on public.audit_log (entity_id, created_at desc);
create index audit_log_by_person on public.audit_log (entity_id, actor_id, created_at desc);

create function app.refuse_audit_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'forbidden: the audit trail can only be added to';
end $$;
create trigger add_only before update or delete on public.audit_log
  for each row execute function app.refuse_audit_change();
create trigger never_emptied before truncate on public.audit_log
  for each statement execute function app.refuse_audit_change();
-- "Always", so a session that skips ordinary triggers is still refused.
alter table public.audit_log enable always trigger add_only;
alter table public.audit_log enable always trigger never_emptied;

-- A contact detail that differs from the other side becomes the word "changed". One that is the same on both sides is
-- left out. Works at any depth.
create function app.without_contact_details(details jsonb, other_side jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
begin
  return case jsonb_typeof(details)
    when 'object' then (
      select coalesce(jsonb_object_agg(key, case
        when key ~* '(email|mobile|phone|address)' and value <> 'null' then '"changed"'::jsonb
        else app.without_contact_details(value, other_side -> key) end), '{}')
      from jsonb_each(details)
      where key !~* '(email|mobile|phone|address)' or value is distinct from other_side -> key)
    when 'array' then (
      select coalesce(jsonb_agg(app.without_contact_details(value, other_side -> (place - 1)::int) order by place), '[]')
      from jsonb_array_elements(details) with ordinality as item (value, place))
    else details end;
end $$;

-- Called by the checked functions, in the same transaction as the change itself. Nobody can call it from outside.
create function app.write_audit(
  customer uuid, actor uuid, action text, target_kind text, target_id uuid, was jsonb, now_is jsonb,
  detail text default null, via text default 'screen', ip inet default null, device text default null
) returns void
language plpgsql set search_path = '' as $$
begin
  insert into public.audit_log
    (entity_id, actor_id, actor_name, action, target_kind, target_id, before_after, detail, via, ip, device)
  values (
    customer, actor,
    coalesce((select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = actor), 'DayDesk'),
    write_audit.action, write_audit.target_kind, write_audit.target_id,
    case when was is not null or now_is is not null then
      jsonb_build_object('before', app.without_contact_details(was, now_is), 'after', app.without_contact_details(now_is, was)) end,
    -- What a person types into a note can hold an address or a number too.
    regexp_replace(regexp_replace(write_audit.detail, '[^\s@]+@[^\s@]+\.[[:alnum:]-]+', '[email]', 'g'),
      '\+[0-9][0-9 -]{6,}[0-9]', '[phone]', 'g'),
    write_audit.via, write_audit.ip, write_audit.device);
end $$;

---------------------------------------------------------------------------------------------------------- read rules

alter table public.entities enable row level security;
alter table public.locations enable row level security;
alter table public.areas enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.scope_sets enable row level security;
alter table public.scope_items enable row level security;
alter table public.users enable row level security;
alter table public.user_logins enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.audit_log enable row level security;

create policy entities_read on public.entities for select to authenticated
  using (id = (select app.my_entity_id()) and (select app.can('company.view')));
create policy locations_read on public.locations for select to authenticated
  using (entity_id = (select app.my_entity_id()) and id = any ((select app.my_location_ids())::uuid[]));
create policy areas_read on public.areas for select to authenticated
  using (entity_id = (select app.my_entity_id()) and id = any ((select app.my_area_ids())::uuid[]));
create policy roles_read on public.roles for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('roles.view')));
create policy role_permissions_read on public.role_permissions for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('roles.view')));
create policy users_read on public.users for select to authenticated
  using (entity_id = (select app.my_entity_id()) and id = any ((select app.my_person_ids())::uuid[]));
-- A username and an email address are contact details, so they also need the right to open User Master.
create policy user_logins_read on public.user_logins for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (user_id = (select app.my_user_id())
    or ((select app.can('masters.view')) and user_id = any ((select app.my_person_ids())::uuid[]))));
create policy teams_read on public.teams for select to authenticated
  using (entity_id = (select app.my_entity_id()) and id = any ((select app.my_team_ids())::uuid[]));
create policy team_members_read on public.team_members for select to authenticated
  using (entity_id = (select app.my_entity_id()) and user_id = any ((select app.my_person_ids())::uuid[]));
-- A viewing scope shows with the person it belongs to, to those who may open User Master.
create policy scope_sets_read on public.scope_sets for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('masters.view'))
    and id in (select u.scope_set_id from public.users u));
create policy scope_items_read on public.scope_items for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('masters.view'))
    and scope_set_id in (select u.scope_set_id from public.users u));
create policy audit_log_read on public.audit_log for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('audit.view')));

grant select on public.entities, public.locations, public.areas, public.roles, public.role_permissions,
  public.scope_sets, public.scope_items, public.user_logins, public.teams, public.team_members, public.audit_log
  to authenticated;
-- Every column but `mobile`. A checked function gives that one, because a read rule can't hide a single column.
grant select (id, entity_id, user_number, first_name, last_name, preferred_name, employee_id, title,
  reporting_manager_id, role_id, home_location_id, area_id, mode_override, is_monitored, has_work_login, task_check_on,
  private_time_allowed, scope_set_id, status, last_active_at, created_at, updated_at) on public.users to authenticated;

-- What the rules above call. The rest of the schema stays closed.
grant execute on function app.my_user_id(), app.my_entity_id(), app.can(text), app.sees_everyone(),
  app.my_person_ids(), app.my_scope_area_ids(), app.my_area_ids(), app.my_location_ids(), app.my_team_ids()
  to authenticated;
