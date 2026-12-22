-- M2: who uses each PC, its Windows accounts, its hardware, and the record that the monitoring notice was read.
--
-- A PC is set up as Personal, Multi-user or Shared, and as the company's or the employee's own (01-prd.md section 5).
-- What it records is credited by the server: the program names the Windows account, never the person.

alter table public.entities
  add column idle_after_minutes int not null default 5 check (idle_after_minutes between 1 and 60);
comment on column public.entities.idle_after_minutes is 'Minutes without keyboard or mouse input before the person counts as idle.';

------------------------------------------------------------------------------------------------------------ tables

create table public.pc_accounts (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  name text not null check (char_length(trim(name)) between 1 and 120),
  fingerprint text check (fingerprint ~ '^[0-9a-f]{64}$'),
  is_work_account boolean not null default false,
  person_id uuid,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id)
);
comment on table public.pc_accounts is 'The Windows accounts of each PC. On an employee-owned PC only the chosen work accounts are ever here.';
comment on column public.pc_accounts.fingerprint is 'What the program calls the account. Empty for a work account that was typed in and hasn''t signed in yet.';
create index pc_accounts_pc on public.pc_accounts (entity_id, pc_id);
create unique index pc_accounts_known on public.pc_accounts (pc_id, fingerprint);
create unique index pc_accounts_typed on public.pc_accounts (pc_id, lower(name)) where fingerprint is null;
create unique index pc_accounts_person_once on public.pc_accounts (pc_id, person_id) where person_id is not null;
create index pc_accounts_person on public.pc_accounts (entity_id, person_id);
create trigger touch before update on public.pc_accounts for each row execute function app.touch();

alter table public.pcs
  add column signed_in_account_id uuid,
  add foreign key (entity_id, signed_in_account_id) references public.pc_accounts (entity_id, id)
    on delete set null (signed_in_account_id);
comment on column public.pcs.signed_in_account_id is 'The Windows account in use at the last check-in, as information only.';
create index pcs_signed_in_account on public.pcs (entity_id, signed_in_account_id);

-- Who a PC, or one Windows account on it, belonged to and when. Data that arrives late still goes to the right person.
create table public.pc_assignments (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  account_id uuid,
  pc_use text check (pc_use in ('personal', 'multi_user', 'shared')),
  ownership text check (ownership in ('company', 'employee')),
  person_id uuid,
  location_id uuid,
  area_id uuid,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (case when account_id is null then num_nulls(pc_use, ownership, location_id, area_id) = 0
    else person_id is not null and num_nonnulls(pc_use, ownership, location_id, area_id) = 0 end),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, account_id) references public.pc_accounts (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, location_id, area_id) references public.areas (entity_id, location_id, id)
);
comment on column public.pc_assignments.account_id is 'Empty for the PC as a whole. Filled for one Windows account of a Multi-user PC.';
create unique index pc_assignments_one_open on public.pc_assignments (pc_id, account_id) nulls not distinct where ends_at is null;
create index pc_assignments_pc on public.pc_assignments (entity_id, pc_id, account_id, starts_at);
create index pc_assignments_account on public.pc_assignments (entity_id, account_id);
create index pc_assignments_person on public.pc_assignments (entity_id, person_id);
create index pc_assignments_place on public.pc_assignments (entity_id, location_id, area_id);
create trigger touch before update on public.pc_assignments for each row execute function app.touch();

-- One row for each time the hardware changed. The newest one is what the PC has now.
create table public.pc_hardware (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  seen_from timestamptz not null default now(),
  windows text not null,
  make text,
  model text,
  processor text,
  memory_mb int,
  disks jsonb,
  graphics text,
  displays jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade
);
create index pc_hardware_newest on public.pc_hardware (entity_id, pc_id, seen_from desc);
create trigger touch before update on public.pc_hardware for each row execute function app.touch();

-- The one-time monitoring notice (06-build-plan.md DC-3): who was told, on which PC, and when they confirmed it.
create table public.notice_confirmations (
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  id uuid not null,
  person_id uuid,
  account_name text not null check (char_length(account_name) between 1 and 120),
  notice_version int not null check (notice_version > 0),
  confirmed_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (entity_id, pc_id, id),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id)
);
create index notice_confirmations_person on public.notice_confirmations (entity_id, person_id);

alter table public.alerts drop constraint alerts_type_check,
  add constraint alerts_type_check check (type in ('tamper', 'unmatched_account'));

---------------------------------------------------------------------------------------------------------- read rules

-- As before, and also the Multi-user PCs on which someone I see has a Windows account.
create or replace function app.my_pc_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  people uuid[];
  places uuid[];
begin
  if app.sees_everyone() then
    return array(select id from public.pcs where entity_id = customer);
  end if;
  people := app.my_person_ids();
  places := app.my_scope_area_ids();
  return array(
    select id from public.pcs where entity_id = customer and person_id = any (people)
    union
    select id from public.pcs where entity_id = customer and person_id is null and area_id = any (places)
    union
    select pc_id from public.pc_accounts where entity_id = customer and person_id = any (people));
end $$;

alter table public.pc_accounts enable row level security;
alter table public.pc_assignments enable row level security;
alter table public.pc_hardware enable row level security;
alter table public.notice_confirmations enable row level security;

create policy pc_accounts_read on public.pc_accounts for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('pcs.view'))
    and pc_id = any ((select app.my_pc_ids())::uuid[])
    and (person_id is null or person_id = any ((select app.my_person_ids())::uuid[])));
create policy pc_assignments_read on public.pc_assignments for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('pcs.view'))
    and pc_id = any ((select app.my_pc_ids())::uuid[])
    and (person_id is null or person_id = any ((select app.my_person_ids())::uuid[])));
create policy pc_hardware_read on public.pc_hardware for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('pcs.view'))
    and pc_id = any ((select app.my_pc_ids())::uuid[]));
create policy notice_confirmations_read on public.notice_confirmations for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('pcs.view'))
    and case when person_id is null then pc_id = any ((select app.my_pc_ids())::uuid[])
      else person_id = any ((select app.my_person_ids())::uuid[]) end);

grant select on public.pc_accounts, public.pc_assignments, public.pc_hardware, public.notice_confirmations
  to authenticated;
grant select (signed_in_account_id) on public.pcs to authenticated;
-- What a PC is told now names its Windows accounts, so people read it from the tables, where each sees their own part.
revoke select (settings) on public.pcs from authenticated;

----------------------------------------------------------------------------------------------- keeping the history

-- Closes the open row and starts the next one. A row that would have lasted no time at all goes.
create function app.end_assignment(pc uuid, account uuid) returns void
language plpgsql set search_path = '' as $$
begin
  delete from public.pc_assignments a
    where a.pc_id = pc and a.account_id is not distinct from account and a.ends_at is null and a.starts_at >= now();
  update public.pc_assignments a set ends_at = now()
    where a.pc_id = pc and a.account_id is not distinct from account and a.ends_at is null;
end $$;

-- Whoever changes a PC, its history follows. Only a PC that may record has a row, so nothing else can be credited.
create function app.pc_changed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if (old.seat_state = 'ok', old.pc_use, old.ownership, old.person_id, old.area_id)
      is not distinct from (new.seat_state = 'ok', new.pc_use, new.ownership, new.person_id, new.area_id)
    then
      return null;
    end if;
    perform app.end_assignment(new.id, null);
  end if;
  if new.seat_state = 'ok' then
    insert into public.pc_assignments (entity_id, pc_id, pc_use, ownership, person_id, location_id, area_id)
      values (new.entity_id, new.id, new.pc_use, new.ownership, new.person_id, new.location_id, new.area_id);
  end if;
  return null;
end $$;
create trigger history after insert or update on public.pcs for each row execute function app.pc_changed();

create function app.pc_account_changed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.person_id is not distinct from new.person_id then
      return null;
    end if;
    perform app.end_assignment(new.pc_id, new.id);
  end if;
  if new.person_id is not null then
    insert into public.pc_assignments (entity_id, pc_id, account_id, person_id)
      values (new.entity_id, new.pc_id, new.id, new.person_id);
  end if;
  return null;
end $$;
create trigger history after insert or update on public.pc_accounts for each row execute function app.pc_account_changed();

-- A Personal PC follows its person: to a new Area, or back to Unassigned when they leave.
create function app.pcs_follow_person() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  pc record;
begin
  if new.status = 'deactivated' and old.status <> 'deactivated' then
    update public.pc_accounts a set person_id = null where a.entity_id = new.entity_id and a.person_id = new.id;
    for pc in
      update public.pcs p set seat_state = 'unassigned', pc_use = null, ownership = null, person_id = null
        where p.entity_id = new.entity_id and p.person_id = new.id returning p.id, p.number
    loop
      perform app.write_audit(new.entity_id, app.my_user_id(), 'PC unassigned', 'pc', pc.id, null, null,
        pc.number || ': its person left', 'system');
    end loop;
  elsif new.area_id is distinct from old.area_id then
    update public.pcs p set location_id = new.home_location_id, area_id = new.area_id
      where p.entity_id = new.entity_id and p.person_id = new.id;
  end if;
  return null;
end $$;
create trigger pcs_follow after update of status, area_id, home_location_id on public.users
  for each row execute function app.pcs_follow_person();

-- The PCs that are already in use.
insert into public.pc_assignments (entity_id, pc_id, pc_use, ownership, person_id, location_id, area_id, starts_at)
  select entity_id, id, pc_use, ownership, person_id, location_id, area_id, created_at
  from public.pcs where seat_state = 'ok';

------------------------------------------------------------------------------------------------ setting up a PC

-- Whether a PC that is being set up gets a seat. Seats are counted from M9 on, which replaces this one function.
create function app.seat_for(pc public.pcs) returns text
language sql stable set search_path = '' as $$
  select case when pc.seat_state = 'waiting' then 'waiting' else 'ok' end;
$$;

create function app.account_name(name text) returns text
language sql immutable strict set search_path = '' as $$
  select lower(trim(regexp_replace(name, '^.*\\', '')));
$$;

-- "HOME\asha" is that account only. "asha" alone is the account of that name, wherever it belongs.
create function app.is_account(known text, typed text) returns boolean
language sql immutable strict set search_path = '' as $$
  select case when typed like '%\\%' then lower(trim(known)) = lower(trim(typed))
    else app.account_name(known) = app.account_name(typed) end;
$$;

create function app.mode_of(person uuid) returns text
language sql stable set search_path = '' as $$
  select coalesce(u.mode_override, r.default_mode)
  from public.users u join public.roles r on r.entity_id = u.entity_id and r.id = u.role_id where u.id = person;
$$;

-- One PC that the person asking may manage, held until the end of the call.
create function app.pc_to_manage(pc uuid) returns public.pcs
language plpgsql set search_path = '' as $$
declare
  mine constant uuid[] := app.my_pc_ids();
  found_pc public.pcs;
begin
  if not app.can('pcs.manage') then
    raise exception 'forbidden';
  end if;
  select * into found_pc from public.pcs p
    where p.id = pc_to_manage.pc and p.entity_id = app.my_entity_id() and p.id = any (mine) for update;
  if found_pc.id is null then
    raise exception 'not_found';
  end if;
  return found_pc;
end $$;

create function app.person_to_assign(person uuid) returns public.users
language plpgsql stable set search_path = '' as $$
declare
  mine constant uuid[] := app.my_person_ids();
  found_person public.users;
begin
  select * into found_person from public.users u
    where u.id = person and u.entity_id = app.my_entity_id() and u.id = any (mine) and u.status <> 'deactivated';
  if found_person.id is null then
    raise exception 'not_found' using detail = 'person';
  end if;
  return found_person;
end $$;

-- Answers with a warning when the person isn't monitored. The PC is saved and records for nobody until that changes.
create function public.pc_assign(
  pc_id uuid, pc_use text, ownership text, person_id uuid, area_id uuid, work_accounts text[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc public.pcs := app.pc_to_manage(pc_id);
  was constant jsonb := app.pc_set_up(pc);
  person public.users;
  place public.areas;
  names text[] := '{}';
begin
  if pc_use is null or pc_use not in ('personal', 'multi_user', 'shared') then
    raise exception 'invalid' using detail = 'pc_use';
  end if;
  if ownership is null or ownership not in ('company', 'employee') then
    raise exception 'invalid' using detail = 'ownership';
  end if;
  if pc_use = 'personal' then
    if person_id is null then
      raise exception 'invalid' using detail = 'person';
    end if;
    person := app.person_to_assign(person_id);
    select * into place from public.areas a where a.entity_id = pc.entity_id and a.id = person.area_id;
  else
    select a.* into place from public.areas a
      join public.locations l on l.entity_id = a.entity_id and l.id = a.location_id and l.is_active
      where a.entity_id = pc.entity_id and a.id = pc_assign.area_id and a.is_active;
    if place.id is null then
      raise exception 'invalid' using detail = 'area';
    end if;
  end if;
  if ownership = 'employee' then
    select coalesce(array_agg(distinct lower(trim(typed))), '{}') into names
      from unnest(work_accounts) typed where app.account_name(typed) <> '';
    -- "home\work" and "work" typed together are one account.
    names := array(select n from unnest(names) n where n like '%\\%'
      or not exists (select from unnest(names) longer where longer like '%\\%' and app.account_name(longer) = n));
    if cardinality(names) not between 1 and 20 or exists (select from unnest(names) n where char_length(n) > 120)
      -- Two accounts can have the same short name. Only the Admin knows which one is for work.
      or exists (select from unnest(names) n
        where (select count(*) from public.pc_accounts a where a.pc_id = pc.id and app.is_account(a.name, n)) > 1)
    then
      raise exception 'invalid' using detail = 'work_accounts';
    end if;
  end if;

  update public.pcs p set pc_use = pc_assign.pc_use, ownership = pc_assign.ownership, person_id = person.id,
      location_id = place.location_id, area_id = place.id, seat_state = app.seat_for(pc)
    where p.id = pc.id returning * into pc;
  if ownership = 'employee' then
    -- Every other account on this PC is private. It is forgotten, name and all.
    delete from public.pc_accounts a where a.pc_id = pc.id
      and not exists (select from unnest(names) n where app.is_account(a.name, n));
    insert into public.pc_accounts (entity_id, pc_id, name)
      select pc.entity_id, pc.id, n from unnest(names) n
      where not exists (select from public.pc_accounts a where a.pc_id = pc.id and app.is_account(a.name, n));
    -- That a notice was read stays on record, without the name of a private account.
    update public.notice_confirmations c set account_name = 'Private account' where c.pc_id = pc.id
      and not exists (select from unnest(names) n where app.is_account(c.account_name, n));
    -- So is its hardware, except the Windows version (01-prd.md section 5).
    delete from public.pc_hardware h where h.pc_id = pc.id
      and h.id <> (select n.id from public.pc_hardware n where n.pc_id = pc.id order by n.seen_from desc, n.id limit 1);
    update public.pc_hardware h set make = null, model = null, processor = null, memory_mb = null, disks = null,
      graphics = null, displays = null where h.pc_id = pc.id;
  else
    delete from public.pc_accounts a where a.pc_id = pc.id and a.fingerprint is null and a.person_id is null;
  end if;
  update public.pc_accounts a set is_work_account = (pc.ownership = 'employee'),
      person_id = case when pc.pc_use = 'multi_user' then a.person_id end
    where a.pc_id = pc.id
      and (a.is_work_account <> (pc.ownership = 'employee') or (a.person_id is not null and pc.pc_use <> 'multi_user'));

  if was is distinct from app.pc_set_up(pc) then
    perform app.write_audit(pc.entity_id, app.my_user_id(), 'PC set up', 'pc', pc.id, was, app.pc_set_up(pc), pc.number);
  end if;
  return jsonb_build_object('warning', case when not person.is_monitored then 'not_monitored' end);
end $$;

-- What the audit trail says about a PC's set-up. The names of private Windows accounts never get here.
create function app.pc_set_up(pc public.pcs) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('use', pc.pc_use, 'ownership', pc.ownership, 'person_id', pc.person_id, 'area_id', pc.area_id,
    'work_accounts', (select jsonb_agg(app.account_name(a.name) order by app.account_name(a.name))
      from public.pc_accounts a where a.pc_id = pc.id and a.is_work_account));
$$;

-- Ties one Windows account of a Multi-user PC to a person, or to nobody.
create function public.pc_account_match(account_id uuid, person_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc public.pcs := app.pc_to_manage((select a.pc_id from public.pc_accounts a where a.id = account_id));
  account public.pc_accounts;
  person public.users;
begin
  select * into account from public.pc_accounts a where a.id = account_id and a.pc_id = pc.id for update;
  if account.id is null then
    raise exception 'not_found';
  end if;
  if pc.pc_use is distinct from 'multi_user' then
    raise exception 'invalid';
  end if;
  if person_id is not null then
    person := app.person_to_assign(person_id);
    if exists (select from public.pc_accounts a where a.pc_id = pc.id and a.person_id = person.id and a.id <> account.id) then
      raise exception 'duplicate';
    end if;
  end if;
  if account.person_id is distinct from person.id then
    update public.pc_accounts a set person_id = person.id where a.id = account.id;
    perform app.write_audit(pc.entity_id, app.my_user_id(), 'Windows account matched', 'pc', pc.id,
      jsonb_build_object('person_id', account.person_id), jsonb_build_object('person_id', person.id),
      pc.number || ' · ' || account.name);
  end if;
  return jsonb_build_object('warning', case when not person.is_monitored then 'not_monitored' end);
end $$;

grant execute on function public.pc_assign(uuid, text, text, uuid, uuid, text[]), public.pc_account_match(uuid, uuid)
  to authenticated;

------------------------------------------------------------------------------------------------ what a PC is told

-- What to do in one Windows account. Without a person it runs quietly: on a Shared PC, or while it is unmatched.
create function app.account_settings(person uuid) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when person is null then jsonb_build_object('record', true, 'mode', 'background', 'privateTime', false)
    else (
      select case when u.is_monitored and u.status <> 'deactivated' then jsonb_build_object('record', true,
          'mode', app.mode_of(u.id), 'privateTime', app.mode_of(u.id) = 'interactive' and u.private_time_allowed)
        else jsonb_build_object('record', false) end
      from public.users u where u.id = person) end;
$$;

-- Already worked out (04-architecture.md section 19). docs/device-messages.md explains each part to the program.
create or replace function app.pc_settings(pc public.pcs) returns jsonb
language sql stable set search_path = '' as $$
  select case when pc.seat_state <> 'ok' then jsonb_build_object('record', false)
    else jsonb_build_object(
      'record', true,
      'idleAfterMinutes', e.idle_after_minutes,
      'company', e.name,
      'noticeVersion', 1,
      'wholePcSignals', pc.ownership = 'company',
      'accounts', coalesce((
        select jsonb_agg(jsonb_build_object('name', a.name, 'fingerprint', a.fingerprint)
            || case when pc.pc_use = 'multi_user' and a.person_id is null then '{"record": false}'
              else app.account_settings(coalesce(pc.person_id, a.person_id)) end
          order by app.account_name(a.name), a.id)
        from public.pc_accounts a
        where a.pc_id = pc.id and (a.is_work_account or (pc.pc_use = 'multi_user' and a.person_id is not null))), '[]'),
      'otherAccounts', case when pc.ownership = 'employee' then jsonb_build_object('record', false)
        else app.account_settings(pc.person_id) end) end
  from public.entities e where e.id = pc.entity_id;
$$;

-- The account the program names, or nothing when it is none of our business. A new one on a company PC is noted, and on
-- a Multi-user PC an Admin has to match it, so it raises an alert.
create function app.account_in_use(pc public.pcs, account jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare
  print constant text := account ->> 'fingerprint';
  called constant text := trim(account ->> 'name');
  found_account public.pc_accounts;
begin
  if account is null or jsonb_typeof(account) = 'null' or pc.seat_state <> 'ok' then
    return null;
  end if;
  if coalesce(print !~ '^[0-9a-f]{64}$', true) or coalesce(char_length(called), 0) not between 1 and 120 then
    raise exception 'invalid';
  end if;
  select * into found_account from public.pc_accounts a where a.pc_id = pc.id
    and (a.fingerprint = print or (a.fingerprint is null and app.is_account(called, a.name)))
    order by a.fingerprint is null limit 1;
  if found_account.id is null then
    if pc.ownership = 'employee' or (select count(*) >= 200 from public.pc_accounts a where a.pc_id = pc.id) then
      return null;
    end if;
    insert into public.pc_accounts (entity_id, pc_id, name, fingerprint, last_used_at)
      values (pc.entity_id, pc.id, called, print, now()) returning * into found_account;
    if pc.pc_use = 'multi_user' then
      perform app.raise_alert(pc, 'unmatched_account', now());
    end if;
  elsif found_account.fingerprint is null or found_account.name <> called
    or coalesce(found_account.last_used_at < now() - interval '1 hour', true)
  then
    update public.pc_accounts a set fingerprint = print, name = called, last_used_at = now() where a.id = found_account.id;
  end if;
  return found_account.id;
end $$;

-- As before, with the lighter lock: work that only points at the PC, such as the summaries job, doesn't have to wait.
create or replace function app.pc_of_key(device_key text) returns public.pcs
language plpgsql volatile set search_path = '' as $$
declare
  found_pc public.pcs;
begin
  select p.* into found_pc
  from public.device_keys k
  join public.pcs p on p.id = k.pc_id
  join public.entities e on e.id = p.entity_id
  where k.key_hash = app.fingerprint(device_key) and k.cancelled_at is null and e.status <> 'cancelled'
  for no key update of p;
  if found_pc.id is null then
    raise exception 'forbidden';
  end if;
  return found_pc;
end $$;

drop function public.device_check_in(text, int, text, timestamptz);
create function public.device_check_in(
  device_key text, settings_version int, program_version text, pc_clock timestamptz, account jsonb default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc public.pcs := app.pc_of_key(device_key);
  account_now uuid;
  settings_now jsonb;
begin
  if pc_clock is null or coalesce(char_length(trim(program_version)), 0) not between 1 and 40 then
    raise exception 'invalid';
  end if;
  account_now := app.account_in_use(pc, account);
  settings_now := app.pc_settings(pc);
  update public.pcs p set
    last_seen_at = now(),
    program_version = trim(device_check_in.program_version),
    -- A clock can be thousands of years wrong. Ten years either way says enough.
    clock_offset_seconds = greatest(-315360000, least(315360000, extract(epoch from pc_clock - clock_timestamp())))::int,
    signed_in_account_id = account_now,
    settings = settings_now,
    settings_version = p.settings_version + (settings_now is distinct from p.settings)::int
    where p.id = pc.id
    returning * into pc;
  -- Once an hour is enough to tell which keys are in use.
  update public.device_keys k set last_used_at = now()
    where k.pc_id = pc.id and k.cancelled_at is null and coalesce(k.last_used_at < now() - interval '1 hour', true);
  return jsonb_build_object(
    'server_time', clock_timestamp(),
    'settings', case when device_check_in.settings_version is distinct from pc.settings_version then
      jsonb_build_object('version', pc.settings_version) || settings_now end);
end $$;
grant execute on function public.device_check_in(text, int, text, timestamptz, jsonb) to anon;
