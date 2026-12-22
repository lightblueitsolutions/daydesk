-- M1: PCs join, check in each minute and report when the program was stopped.
--
-- The Windows program has no sign-in. It calls three functions as a visitor: device_enrol, device_check_in and
-- device_upload_batch. Each one first checks the company's code or the PC's own key, which are kept only as
-- fingerprints, and takes the customer and the PC from it, never from what the program says about itself.

------------------------------------------------------------------------------------------------------------- numbers

create table app.counters (
  entity_id uuid not null references public.entities (id) on delete cascade,
  kind text not null check (kind in ('pc')),
  last int not null check (last > 0),
  primary key (entity_id, kind)
);
comment on table app.counters is 'The last number given out, for each customer. Changed only by app.next_number.';

-- The row stays locked until the save is finished, so two people can't get the same number.
create function app.next_number(customer uuid, kind text) returns int
language sql volatile set search_path = '' as $$
  insert into app.counters as c (entity_id, kind, last) values (customer, next_number.kind, 1)
  on conflict (entity_id, kind) do update set last = c.last + 1
  returning last;
$$;

create function app.fingerprint(secret text) returns text
language sql immutable strict set search_path = '' as $$
  select encode(sha256(convert_to(secret, 'UTF8')), 'hex');
$$;

------------------------------------------------------------------------------------------------------------------ PCs

create table public.pcs (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  sequence int not null check (sequence > 0),
  number text not null generated always as (
    'PC-' || lpad(sequence::text, greatest(3, length(sequence::text)), '0')) stored,
  windows_name text not null check (char_length(trim(windows_name)) between 1 and 120),
  windows_version text not null check (char_length(trim(windows_version)) between 1 and 40),
  program_version text not null check (char_length(trim(program_version)) between 1 and 40),
  seat_state text not null default 'unassigned' check (seat_state in ('ok', 'waiting', 'unassigned')),
  pc_use text check (pc_use in ('personal', 'multi_user', 'shared')),
  ownership text check (ownership in ('company', 'employee')),
  person_id uuid,
  location_id uuid,
  area_id uuid,
  last_seen_at timestamptz,
  clock_offset_seconds int not null default 0,
  settings jsonb,
  settings_version int not null default 0,
  enrol_request_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  unique (entity_id, sequence),
  unique (entity_id, enrol_request_id),
  check ((location_id is null) = (area_id is null)),
  check (person_id is null or coalesce(pc_use = 'personal', false)),
  check (seat_state <> 'ok' or (
    pc_use is not null and ownership is not null and area_id is not null and (pc_use = 'personal') = (person_id is not null))),
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, location_id, area_id) references public.areas (entity_id, location_id, id)
);
comment on column public.pcs.clock_offset_seconds is 'How far ahead the PC''s own clock is. Every time we keep is server time.';
comment on column public.pcs.settings is 'What the PC was last told, worked out here. The version goes up when it changes.';
create index pcs_person on public.pcs (entity_id, person_id);
create index pcs_place on public.pcs (entity_id, location_id, area_id);
create trigger touch before update on public.pcs for each row execute function app.touch();

create table public.enrolment_codes (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  code_hash text not null unique,
  issued_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, issued_by) references public.users (entity_id, id),
  foreign key (entity_id, cancelled_by) references public.users (entity_id, id)
);
create unique index enrolment_codes_one_working on public.enrolment_codes (entity_id) where cancelled_at is null;
create index enrolment_codes_issued_by on public.enrolment_codes (entity_id, issued_by);
create index enrolment_codes_cancelled_by on public.enrolment_codes (entity_id, cancelled_by);
create trigger touch before update on public.enrolment_codes for each row execute function app.touch();

create table public.device_keys (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  key_hash text not null unique,
  issued_at timestamptz not null default now(),
  last_used_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, cancelled_by) references public.users (entity_id, id)
);
create index device_keys_pc on public.device_keys (entity_id, pc_id);
create unique index device_keys_one_working on public.device_keys (pc_id) where cancelled_at is null;
create index device_keys_cancelled_by on public.device_keys (entity_id, cancelled_by);
create trigger touch before update on public.device_keys for each row execute function app.touch();

-- What the program reports about itself. The PC gives each event its id, so one sent twice is kept once.
create table public.pc_events (
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  id uuid not null,
  kind text not null check (kind in ('tamper')),
  happened_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (entity_id, pc_id, id),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade
);
create index pc_events_newest on public.pc_events (entity_id, pc_id, happened_at desc);
create index pc_events_arrived on public.pc_events (entity_id, pc_id, created_at);

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  type text not null check (type in ('tamper')),
  pc_id uuid,
  person_id uuid,
  fired_at timestamptz not null,
  count int not null default 1 check (count > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id)
);
comment on column public.alerts.person_id is 'The person the PC belonged to when it reported this. Empty for a PC without one person.';
comment on column public.alerts.count is 'The same thing again within 10 minutes counts here instead of making another alert.';
create index alerts_newest on public.alerts (entity_id, fired_at desc);
create index alerts_pc on public.alerts (entity_id, pc_id, type, fired_at desc);
create index alerts_person on public.alerts (entity_id, person_id);
create trigger touch before update on public.alerts for each row execute function app.touch();

---------------------------------------------------------------------------------------------------------- read rules

-- The PCs I see: those of the people I see, and those without one person that stand in my viewing scope. One that has
-- just joined has no Area yet, so only Super Admins and Admins see it.
create function app.my_pc_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
begin
  if app.sees_everyone() then
    return array(select id from public.pcs where entity_id = customer);
  end if;
  return array(
    select id from public.pcs where entity_id = customer and person_id = any (app.my_person_ids())
    union
    select id from public.pcs where entity_id = customer and person_id is null and area_id = any (app.my_scope_area_ids()));
end $$;
grant execute on function app.my_pc_ids() to authenticated;

alter table public.pcs enable row level security;
alter table public.enrolment_codes enable row level security;
alter table public.device_keys enable row level security;
alter table public.pc_events enable row level security;
alter table public.alerts enable row level security;

create policy pcs_read on public.pcs for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('pcs.view'))
    and id = any ((select app.my_pc_ids())::uuid[]));
create policy enrolment_codes_read on public.enrolment_codes for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('pcs.manage')));
create policy device_keys_read on public.device_keys for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('pcs.manage')));
create policy pc_events_read on public.pc_events for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('pcs.view'))
    and pc_id = any ((select app.my_pc_ids())::uuid[]));
create policy alerts_read on public.alerts for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('alerts.view'))
    and case when person_id is null then pc_id = any ((select app.my_pc_ids())::uuid[])
      else person_id = any ((select app.my_person_ids())::uuid[]) end);

grant select on public.pc_events, public.alerts to authenticated;
-- Every column but the join request, which works like a secret until the PC has its key.
grant select (id, entity_id, sequence, number, windows_name, windows_version, program_version, seat_state, pc_use,
  ownership, person_id, location_id, area_id, last_seen_at, clock_offset_seconds, settings, settings_version, created_at,
  updated_at) on public.pcs to authenticated;
-- Every column but the fingerprint.
grant select (id, entity_id, issued_by, cancelled_at, cancelled_by, created_at, updated_at)
  on public.enrolment_codes to authenticated;
grant select (id, entity_id, pc_id, issued_at, last_used_at, cancelled_at, cancelled_by, created_at, updated_at)
  on public.device_keys to authenticated;

-------------------------------------------------------------------------------------------- what the program may call

-- The PC a key belongs to, held until the end of the call. A cancelled key, or a customer that has left, is refused.
create function app.pc_of_key(device_key text) returns public.pcs
language plpgsql volatile set search_path = '' as $$
declare
  found_pc public.pcs;
begin
  select p.* into found_pc
  from public.device_keys k
  join public.pcs p on p.id = k.pc_id
  join public.entities e on e.id = p.entity_id
  where k.key_hash = app.fingerprint(device_key) and k.cancelled_at is null and e.status <> 'cancelled'
  for update of p;
  if found_pc.id is null then
    raise exception 'forbidden';
  end if;
  return found_pc;
end $$;

-- What a PC should do, already worked out (04-architecture.md section 19). Without a seat or a set-up it records nothing.
create function app.pc_settings(pc public.pcs) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('record', pc.seat_state = 'ok');
$$;

create function public.device_enrol(
  request_id uuid, enrolment_code text, pc_name text, windows_version text, program_version text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  customer uuid;
  pc public.pcs;
  new_key constant text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if request_id is null
    or coalesce(char_length(trim(pc_name)), 0) not between 1 and 120
    or coalesce(char_length(trim(windows_version)), 0) not between 1 and 40
    or coalesce(char_length(trim(program_version)), 0) not between 1 and 40
  then
    raise exception 'invalid';
  end if;
  select c.entity_id into customer
  from public.enrolment_codes c join public.entities e on e.id = c.entity_id
  where c.code_hash = app.fingerprint(enrolment_code) and c.cancelled_at is null and e.status <> 'cancelled';
  if customer is null then
    raise exception 'expired';
  end if;

  -- One join at a time for each customer, so the same request sent twice at once can't make two PCs.
  perform pg_advisory_xact_lock(hashtextextended('join ' || customer, 0));
  select * into pc from public.pcs p where p.entity_id = customer and p.enrol_request_id = request_id for update;
  if pc.id is null then
    -- An installer that fell into the wrong hands can't fill the list without end. The program tries again later.
    if (select count(*) >= 500 from public.pcs p
      where p.entity_id = customer and p.created_at > now() - interval '1 hour')
    then
      raise exception 'limit_reached';
    end if;
    insert into public.pcs (entity_id, sequence, windows_name, windows_version, program_version, enrol_request_id)
      values (customer, app.next_number(customer, 'pc'), trim(pc_name), trim(device_enrol.windows_version),
        trim(device_enrol.program_version), request_id)
      returning * into pc;
    perform app.write_audit(customer, null, 'PC joined', 'pc', pc.id, null, null, pc.number, 'system');
  elsif pc.last_seen_at is not null
    or exists (select from public.device_keys k where k.pc_id = pc.id and k.cancelled_by is not null)
  then
    -- The PC already has its key, so this is someone else. Or an Admin cancelled it.
    raise exception 'expired';
  else
    -- The reply was lost. The key in it was never used, so it stops working.
    update public.device_keys k set cancelled_at = now() where k.pc_id = pc.id and k.cancelled_at is null;
  end if;
  insert into public.device_keys (entity_id, pc_id, key_hash) values (customer, pc.id, app.fingerprint(new_key));
  return jsonb_build_object('device_key', new_key);
end $$;

create function public.device_check_in(device_key text, settings_version int, program_version text, pc_clock timestamptz)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc public.pcs := app.pc_of_key(device_key);
  settings_now jsonb;
begin
  if pc_clock is null or coalesce(char_length(trim(program_version)), 0) not between 1 and 40 then
    raise exception 'invalid';
  end if;
  settings_now := app.pc_settings(pc);
  update public.pcs p set
    last_seen_at = now(),
    program_version = trim(device_check_in.program_version),
    -- A clock can be thousands of years wrong. Ten years either way says enough.
    clock_offset_seconds = greatest(-315360000, least(315360000, extract(epoch from pc_clock - clock_timestamp())))::int,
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

-- Saves what can be saved and answers with the ids of the rest.
create function public.device_upload_batch(device_key text, batch_id uuid, events jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  event record;
  is_new boolean;
  refused uuid[] := '{}';
begin
  if batch_id is null or jsonb_typeof(events) is distinct from 'array' or jsonb_array_length(events) > 500
    or exists (select from jsonb_array_elements(events) e where not coalesce(pg_input_is_valid(e ->> 'id', 'uuid'), false))
  then
    raise exception 'invalid';
  end if;
  -- A copied key can't fill the database. A PC keeps its events and tries again later.
  if (select count(*) >= 1000 from public.pc_events e
    where e.entity_id = pc.entity_id and e.pc_id = pc.id and e.created_at > now() - interval '1 hour')
  then
    raise exception 'limit_reached';
  end if;
  for event in
    select (e ->> 'id')::uuid as id, e ->> 'kind' as kind,
      case when pg_input_is_valid(e ->> 'at', 'timestamptz') then least((e ->> 'at')::timestamptz, now()) end as at
    from jsonb_array_elements(events) e order by at
  loop
    if event.kind is distinct from 'tamper' or event.at is null then
      refused := refused || event.id;
      continue;
    end if;
    -- A PC doesn't hold a stop for this long, so its clock was wrong. The stop still happened.
    if event.at < now() - interval '30 days' then
      event.at := now();
    end if;
    insert into public.pc_events (entity_id, pc_id, id, kind, happened_at)
      values (pc.entity_id, pc.id, event.id, event.kind, event.at) on conflict do nothing
      returning true into is_new;
    if is_new then
      perform app.raise_alert(pc, 'tamper', event.at);
    end if;
  end loop;
  return jsonb_build_object('refused', refused);
end $$;

-- One alert for the same thing on the same PC in 10 minutes. The PC's row is held, so two uploads can't both start one.
create function app.raise_alert(pc public.pcs, type text, at timestamptz) returns void
language plpgsql set search_path = '' as $$
begin
  update public.alerts a set count = a.count + 1
    where a.id = (
      select b.id from public.alerts b
      where b.entity_id = pc.entity_id and b.pc_id = pc.id and b.type = raise_alert.type
        and b.fired_at > at - interval '10 minutes' and b.fired_at < at + interval '10 minutes'
      order by b.fired_at desc limit 1);
  if not found then
    insert into public.alerts (entity_id, pc_id, person_id, type, fired_at)
      values (pc.entity_id, pc.id, pc.person_id, raise_alert.type, at);
  end if;
end $$;

grant execute on function public.device_enrol(uuid, text, text, text, text),
  public.device_check_in(text, int, text, timestamptz), public.device_upload_batch(text, uuid, jsonb) to anon;

------------------------------------------------------------------------------------------------- what an Admin may do

create function public.pc_key_cancel(pc_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  pc public.pcs;
begin
  if not app.can('pcs.manage') then
    raise exception 'forbidden';
  end if;
  select * into pc from public.pcs p
    where p.id = pc_key_cancel.pc_id and p.entity_id = app.my_entity_id() and p.id = any (app.my_pc_ids())
    -- Held, so a PC that is joining again at this moment can't come away with a new key.
    for update;
  if pc.id is null then
    raise exception 'not_found';
  end if;
  update public.device_keys k set cancelled_at = now(), cancelled_by = me
    where k.pc_id = pc.id and k.cancelled_at is null;
  if found then
    perform app.write_audit(pc.entity_id, me, 'PC key cancelled', 'pc', pc.id, null, null, pc.number);
  end if;
end $$;

-- The new code is shown only in this answer. It travels in the installer's file name, so it holds letters and digits.
create function public.enrolment_code_renew() returns text
language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  customer constant uuid := app.my_entity_id();
  new_code constant text := encode(extensions.gen_random_bytes(16), 'hex');
  made uuid;
begin
  if not app.can('pcs.manage') then
    raise exception 'forbidden';
  end if;
  -- One renewal at a time.
  perform from public.entities e where e.id = customer for no key update;
  update public.enrolment_codes c set cancelled_at = now(), cancelled_by = me
    where c.entity_id = customer and c.cancelled_at is null;
  insert into public.enrolment_codes (entity_id, code_hash, issued_by)
    values (customer, app.fingerprint(new_code), me) returning id into made;
  perform app.write_audit(customer, me, 'Installer code renewed', 'enrolment_code', made, null, null);
  return new_code;
end $$;

grant execute on function public.pc_key_cancel(uuid), public.enrolment_code_renew() to authenticated;
