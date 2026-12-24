-- Every PC gets a device ID of its own, which it keeps when it is connected again. One PC tells who had it and when, and the
-- Network page tells of every connection which PC it was, where it stands, who had it, from when to when and for how long.

---------------------------------------------------------------------------------------------------------- device IDs

-- The physical PC. Each time that DayDesk is installed on it, it joins as a new row of public.pcs, with a new PC number. Apart
-- from public, so that nobody can read what is kept of its parts.
create table app.machines (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  number text not null unique check (number ~ '^[1-9][0-9]{15}$'),
  parts text[] not null default '{null,null,null,null}' check (cardinality(parts) = 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id)
);
comment on table app.machines is 'One row for each physical PC of a customer, with its device ID.';
comment on column app.machines.number is 'The device ID: 16 random digits that say nothing about the PC.';
comment on column app.machines.parts is
  'Codes of its system UUID, main board, serial number and network card. Each is made from the code that the PC sent and from the customer, so two customers'' can''t be compared.';
create index machines_customer on app.machines (entity_id);
create index machines_parts on app.machines using gin (parts);
create trigger touch before update on app.machines for each row execute function app.touch();

alter table public.pcs add column machine_id uuid, add column maybe_machine_id uuid, add column not_machine_id uuid,
  add foreign key (entity_id, machine_id) references app.machines (entity_id, id),
  add foreign key (maybe_machine_id) references app.machines (id) on delete set null,
  add foreign key (not_machine_id) references app.machines (id) on delete set null;
comment on column public.pcs.machine_id is 'Which physical PC it is. A program before 0.1.12 can''t tell at the install, so then it is empty until the PC is set up.';
comment on column public.pcs.maybe_machine_id is 'The PC that it may be, as only some of its parts are the same. An Admin says whether it is.';
comment on column public.pcs.not_machine_id is 'The PC that it isn''t, as an Admin said.';
create index pcs_machine on public.pcs (entity_id, machine_id);
create index pcs_maybe_machine on public.pcs (maybe_machine_id) where maybe_machine_id is not null;
create index pcs_not_machine on public.pcs (not_machine_id) where not_machine_id is not null;

create function app.new_machine(customer uuid) returns app.machines
language plpgsql volatile set search_path = '' as $$
declare
  made text;
  machine app.machines;
begin
  loop
    -- 8 random bytes without their sign, cut to the numbers of 16 digits.
    made := (1000000000000000 + (('x' || encode(extensions.gen_random_bytes(8), 'hex'))::bit(64)::bigint & 9223372036854775807)
      % 9000000000000000)::text;
    exit when not exists (select from app.machines d where d.number = made);
  end loop;
  insert into app.machines (entity_id, number) values (customer, made) returning * into machine;
  return machine;
end $$;

-- What is kept of the parts that the PC sent. Nothing for anything but such a code.
create function app.machine_parts(customer uuid, sent jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select array_agg(case when jsonb_typeof(sent) = 'object' and sent ->> p.part ~ '^[0-9a-f]{64}$'
    then app.fingerprint(customer || '|' || p.part || '|' || (sent ->> p.part)) end order by p.place)
  from unnest('{system,board,serial,network}'::text[]) with ordinality p (part, place);
$$;

-- How many parts are the same, and how many are others. What either doesn't know counts for neither.
create function app.parts_like(kept text[], told text[], out alike int, out other int)
language sql immutable set search_path = '' as $$
  select count(*) filter (where p.kept = p.told), count(*) filter (where p.kept <> p.told) from unnest(kept, told) p (kept, told);
$$;

-- What is kept, with what the PC told now. When only one part can be compared and it differs, Windows may have read it wrongly, or
-- a card is new: then what is kept stays, or the PC would lose its device ID by it.
create function app.merged_parts(kept text[], told text[]) returns text[]
language sql immutable set search_path = '' as $$
  select array_agg(case when l.alike = 0 and l.other = 1 then coalesce(p.kept, p.told) else coalesce(p.told, p.kept) end order by p.place)
  from app.parts_like(kept, told) l, unnest(kept, told) with ordinality p (kept, told, place);
$$;

-- Which PC that is known has these parts. It is sure when two or more are the same and none is another one: some makers give many
-- PCs one serial number, and one person's history on another's PC would be worse than a new device ID. With less it is only a
-- `maybe`, for an Admin to say. Never a PC that has been in contact since, because then it is another one beside this.
create function app.find_machine(customer uuid, told text[], but_not uuid[], since timestamptz, out sure uuid, out maybe uuid, out found int)
language sql stable set search_path = '' as $$
  with alike as (
    select d.id, l.alike >= 2 and l.other = 0 as is_sure, exists (select from public.pcs o where o.entity_id = customer
      and o.machine_id = d.id and o.removed_at is null and o.last_seen_at > since) as is_on
    from app.machines d cross join lateral app.parts_like(d.parts, told) l
    where d.entity_id = customer and d.parts && array_remove(told, null) and d.id <> all (array_remove(but_not, null)))
  select case when count(*) filter (where a.is_sure) = 1 and not bool_or(a.is_on) filter (where a.is_sure)
      then min(a.id::text) filter (where a.is_sure) end::uuid,
    case when count(*) = 1 and not bool_or(a.is_on) then min(a.id::text) end::uuid, count(*)
  from alike a;
$$;

-- Nothing is kept of the parts of an employee's own PC, not even from when it was the company's.
create function app.forget_machine(machine uuid) returns void
language plpgsql set search_path = '' as $$
begin
  update app.machines d set parts = default where d.id = machine and cardinality(array_remove(d.parts, null)) > 0;
  update public.pc_hardware h set form = null, uuid = null from public.pcs p
    where p.machine_id = machine and h.entity_id = p.entity_id and h.pc_id = p.id and num_nonnulls(h.form, h.uuid) > 0;
end $$;

-- This row is a PC that was known: it gets that device ID, and what it was before ends. The row that ends keeps its key. If it is
-- in contact again after all, there are two PCs, and `app.came_back` gives it back what it had.
create function app.is_machine(pc public.pcs, machine uuid, actor uuid) returns void
language plpgsql volatile set search_path = '' as $$
declare
  was constant text := (select string_agg(o.number, ', ' order by o.sequence) from public.pcs o where o.entity_id = pc.entity_id
    and o.machine_id = machine and o.id <> pc.id);
  old public.pcs;
begin
  -- An Admin has said that it is the same PC, so its new parts count, whatever they were.
  update app.machines d set parts = array(select coalesce(p.told, p.kept) from unnest(n.parts, d.parts) with ordinality p (told, kept, place)
      order by p.place)
    from app.machines n where n.id = pc.machine_id and d.id = is_machine.machine;
  update public.pcs p set machine_id = is_machine.machine, maybe_machine_id = null where p.id = pc.id;
  if pc.ownership = 'employee' then
    perform app.forget_machine(is_machine.machine);
  end if;
  -- The device ID that it had for a while was nobody else's, and its parts would be found twice.
  delete from app.machines d where d.id = pc.machine_id and d.id <> is_machine.machine
    and not exists (select from public.pcs o where o.machine_id = d.id);
  for old in select * from public.pcs o where o.entity_id = pc.entity_id and o.machine_id = is_machine.machine and o.id <> pc.id
    and o.removed_at is null order by o.id
  loop
    -- It will never hear that a removal was approved, so nobody may think that one ran.
    update public.uninstall_requests r set state = 'refused', reason = 'offline', approved_at = null
      where r.entity_id = old.entity_id and r.pc_id = old.id and r.state in ('waiting', 'approved');
    perform app.retire_pc(old);
    -- Nobody had it after it was last in contact, when DayDesk was still the earlier one.
    update public.pc_assignments a set ends_at = old.last_seen_at
      where a.entity_id = old.entity_id and a.pc_id = old.id and a.ends_at = now() and a.starts_at < old.last_seen_at;
  end loop;
  if was is not null then
    perform app.write_audit(pc.entity_id, actor, 'PC recognised', 'pc', pc.id, null, null, pc.number || ' is the PC that was ' || was,
      case when actor is null then 'system' else 'screen' end);
  end if;
end $$;

-- An earlier row of a PC is in contact, so the later one is another PC with the same serial numbers. The earlier one goes on as it was.
create function app.came_back(pc public.pcs) returns public.pcs
language plpgsql volatile set search_path = '' as $$
declare
  had public.pc_assignments;
  place public.areas;
begin
  perform app.hold_seats(pc.entity_id);
  select * into had from public.pc_assignments a where a.entity_id = pc.entity_id and a.pc_id = pc.id and a.account_id is null
    order by a.starts_at desc limit 1;
  -- A Personal PC stands where its person does, also when they have moved since.
  select a.* into place from public.areas a join public.locations l on l.entity_id = a.entity_id and l.id = a.location_id and l.is_active
    where a.entity_id = pc.entity_id and a.is_active and a.id = case when had.person_id is null then had.area_id
      else (select u.area_id from public.users u where u.entity_id = pc.entity_id and u.id = had.person_id and u.status <> 'deactivated') end;
  -- Someone may have taken it off everybody before, and then nobody gets it back.
  if place.id is null or had.ends_at not in (pc.last_seen_at, pc.removed_at) then
    update public.pcs p set removed_at = null where p.id = pc.id;
    update public.pcs p set machine_id = null, not_machine_id = pc.machine_id
      where p.entity_id = pc.entity_id and p.machine_id = pc.machine_id and p.sequence > pc.sequence;
  else
    -- It had a seat, and gets it back before the later one, which waits if there is none for both.
    update public.pcs p set seat_state = case when p.id = pc.id then 'ok' when p.seat_state = 'ok' then 'waiting' else p.seat_state end,
        removed_at = case when p.id <> pc.id then p.removed_at end,
        machine_id = case when p.id = pc.id then p.machine_id end,
        not_machine_id = case when p.id = pc.id then p.not_machine_id else pc.machine_id end,
        pc_use = case when p.id = pc.id then had.pc_use else p.pc_use end,
        ownership = case when p.id = pc.id then had.ownership else p.ownership end,
        person_id = case when p.id = pc.id then had.person_id else p.person_id end,
        location_id = case when p.id = pc.id then place.location_id else p.location_id end,
        area_id = case when p.id = pc.id then place.id else p.area_id end
      where p.entity_id = pc.entity_id and p.machine_id = pc.machine_id and p.sequence >= pc.sequence;
    update public.pc_accounts c set person_id = a.person_id from public.pc_assignments a join public.users u on u.id = a.person_id
      where c.pc_id = pc.id and a.entity_id = pc.entity_id and a.pc_id = pc.id and a.account_id = c.id
        and a.ends_at in (pc.last_seen_at, pc.removed_at) and u.status <> 'deactivated';
    -- What it kept while it was out of contact goes to whoever had it.
    update public.pc_assignments a set starts_at = greatest(had.ends_at, (select max(e.ends_at) from public.pc_assignments e
        where e.entity_id = a.entity_id and e.pc_id = a.pc_id and e.account_id is not distinct from a.account_id))
      where a.entity_id = pc.entity_id and a.pc_id = pc.id and a.ends_at is null;
  end if;
  select * into pc from public.pcs p where p.id = pc.id;
  perform app.write_audit(pc.entity_id, null, 'PC is another one', 'pc', pc.id, null, null,
    pc.number || ' is in contact again, so it goes on as it was', 'system');
  return pc;
end $$;

-- As before. An earlier row of a PC that was known again still has its key, and says with it that it is another PC.
create or replace function app.pc_of_key(device_key text) returns public.pcs
language plpgsql set search_path = '' as $$
declare
  found_pc public.pcs;
begin
  -- The seats are held before the PC, as everywhere.
  perform app.hold_seats(k.entity_id) from public.device_keys k join public.pcs p on p.id = k.pc_id
    where k.key_hash = app.fingerprint(device_key) and k.cancelled_at is null and p.removed_at is not null;
  select p.* into found_pc
  from public.device_keys k
  join public.pcs p on p.id = k.pc_id
  join public.entities e on e.id = p.entity_id
  where k.key_hash = app.fingerprint(device_key) and k.cancelled_at is null and e.status <> 'cancelled'
  for no key update of p;
  if found_pc.id is null then
    raise exception 'forbidden';
  end if;
  return case when found_pc.removed_at is null then found_pc else app.came_back(found_pc) end;
end $$;

-- The number that a PC had before, when it may be an earlier one that hasn't been in contact since it joined.
create function app.maybe_number(pc public.pcs) returns text
language sql stable set search_path = '' as $$
  select o.number from public.pcs o where o.entity_id = pc.entity_id and o.machine_id = pc.maybe_machine_id and o.id <> pc.id
    and not exists (select from public.pcs l where l.entity_id = pc.entity_id and l.machine_id = pc.maybe_machine_id
      and l.removed_at is null and l.last_seen_at > pc.created_at)
  order by o.sequence desc limit 1;
$$;

-- Finds out which physical PC this is, whenever it sends its hardware.
create function app.know_machine(pc public.pcs, identity jsonb) returns void
language plpgsql volatile set search_path = '' as $$
declare
  -- On an employee's own PC nothing beyond its name and Windows is known (AD-13).
  told constant text[] := case when pc.ownership = 'company' then app.machine_parts(pc.entity_id, identity) end;
  is_told constant boolean := coalesce(cardinality(array_remove(told, null)) > 0, false);
  likeness record;
  like_it record;
  machine app.machines;
  maybe uuid := pc.maybe_machine_id;
begin
  select d.* into machine from public.pcs p join app.machines d on d.id = p.machine_id where p.id = pc.id;
  if machine.id is not null and app.merged_parts(machine.parts, told) is not distinct from machine.parts then
    return;
  end if;
  -- One PC of a customer at a time, so that two that join at once can't both be new. `hold_for_machine` has done it already.
  perform app.hold_seats(pc.entity_id);
  likeness := app.parts_like(machine.parts, told);
  -- Its disk, with DayDesk on it, was put into another PC. A single part that differs doesn't say so.
  if likeness.alike = 0 and likeness.other > 1 then
    machine := null;
  end if;
  if is_told and coalesce(likeness.alike, 0) = 0 and coalesce(likeness.other, 0) <> 1 then
    like_it := app.find_machine(pc.entity_id, told, array[pc.machine_id, pc.not_machine_id], pc.created_at);
    if like_it.sure is not null then
      -- What it was told to be until now can be another PC's, which keeps it.
      if machine.id is null then
        update public.pcs p set machine_id = null where p.id = pc.id;
        pc.machine_id := null;
      end if;
      perform app.is_machine(pc, like_it.sure, null);
      machine.id := like_it.sure;
    end if;
    maybe := case when like_it.sure is null then coalesce(like_it.maybe, maybe) end;
  end if;
  if machine.id is null then
    machine := app.new_machine(pc.entity_id);
  end if;
  update app.machines d set parts = app.merged_parts(d.parts, told) where d.id = machine.id and is_told;
  update public.pcs p set machine_id = machine.id, maybe_machine_id = maybe
    where p.id = pc.id and (p.machine_id, p.maybe_machine_id) is distinct from (machine.id, maybe);
end $$;

-- The seats are held before the PC, as everywhere, whenever its hardware may say that it is another PC than we thought.
create function app.hold_for_machine(device_key text, hardware jsonb) returns void
language sql volatile set search_path = '' as $$
  select app.hold_seats(p.entity_id) from public.device_keys k join public.pcs p on p.id = k.pc_id
    left join app.machines d on d.id = p.machine_id
  where k.key_hash = app.fingerprint(device_key) and k.cancelled_at is null and jsonb_typeof(hardware) = 'object'
    and (d.id is null or p.ownership = 'company'
      and app.merged_parts(d.parts, app.machine_parts(p.entity_id, hardware -> 'identity')) is distinct from d.parts);
$$;

-- From when a PC is an employee's own, nothing is kept of its parts. Its device ID stays.
create function app.forget_parts() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.forget_machine(new.machine_id);
  return null;
end $$;
create trigger forget_parts after update of ownership on public.pcs for each row
  when (new.ownership = 'employee') execute function app.forget_parts();

-- The PCs that are set up, or were, get theirs now. Any other gets it once it has been set up.
do $$
declare
  pc record;
  made uuid;
begin
  for pc in
    select p.id, p.entity_id from public.pcs p where p.machine_id is null and (p.seat_state = 'ok'
      or exists (select from public.pc_assignments w where w.entity_id = p.entity_id and w.pc_id = p.id)
      or exists (select from public.pc_hardware h where h.entity_id = p.entity_id and h.pc_id = p.id))
    order by p.entity_id, p.sequence
  loop
    made := (app.new_machine(pc.entity_id)).id;
    update public.pcs p set machine_id = made where p.id = pc.id;
  end loop;
end $$;

-- As before, and a PC that was here earlier is known again at once, before anyone sets it up.
drop function public.device_enrol(uuid, text, text, text, text);
create function public.device_enrol(
  request_id uuid, enrolment_code text, pc_name text, windows_version text, program_version text,
  identity jsonb default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  customer uuid;
  pc public.pcs;
  told text[];
  like_it record;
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
    -- Whether it is the company's own PC isn't known yet, so its parts are only compared here, and not kept.
    told := app.machine_parts(customer, identity);
    if cardinality(array_remove(told, null)) > 0 then
      perform app.hold_seats(customer);
      -- Putting Windows on it afresh takes longer than this.
      like_it := app.find_machine(customer, told, '{}', now() - interval '10 minutes');
      if like_it.sure is not null then
        perform app.is_machine(pc, like_it.sure, null);
      else
        update public.pcs p set maybe_machine_id = like_it.maybe,
            machine_id = case when like_it.found = 0 or like_it.maybe is not null then (app.new_machine(customer)).id end
          where p.id = pc.id;
      end if;
    end if;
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
grant execute on function public.device_enrol(uuid, text, text, text, text, jsonb) to anon;

-- An Admin says whether a PC is the earlier one that it may be.
create function public.pc_is_same(pc_id uuid, is_same boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_to_manage(pc_id);
begin
  if is_same is null then
    raise exception 'invalid';
  end if;
  -- Someone else answered, or the earlier PC is in contact again.
  if pc.maybe_machine_id is null or is_same and app.maybe_number(pc) is null then
    raise exception 'not_found';
  end if;
  if is_same then
    perform app.is_machine(pc, pc.maybe_machine_id, app.my_user_id());
  else
    update public.pcs p set maybe_machine_id = null, not_machine_id = p.maybe_machine_id where p.id = pc.id;
    perform app.write_audit(pc.entity_id, app.my_user_id(), 'PC is another one', 'pc', pc.id, null, null, pc.number);
  end if;
end $$;
grant execute on function public.pc_is_same(uuid, boolean) to authenticated;

---------------------------------------------------------------------------------------------------- what the PC tells

alter table public.pc_hardware add column form text
  check (form in ('desktop', 'mini', 'all_in_one', 'laptop', 'tablet', 'server', 'virtual'));
alter table public.pc_hardware add column uuid text check (uuid ~ '^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$');
comment on column public.pc_hardware.uuid is 'The system UUID that its maker gave it. Empty when it has none.';
comment on column public.pc_hardware.form is 'What kind of PC it is. Empty when the PC doesn''t say.';

-- As before, and with what kind of PC it is, and which.
create or replace function app.save_hardware(pc public.pcs, sent jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  newest public.pc_hardware;
  now_is public.pc_hardware;
begin
  if app.short_text(sent, 'windows') is null or pc.seat_state <> 'ok' then
    return;
  end if;
  now_is.windows := app.short_text(sent, 'windows');
  if pc.ownership = 'company' then
    now_is.form := (select f from unnest('{desktop,mini,all_in_one,laptop,tablet,server,virtual}'::text[]) f where f = sent ->> 'form');
    now_is.uuid := (select u from upper(sent ->> 'uuid') u where u ~ '^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$'
      -- A maker that gave it none fills in one digit all over.
      and u !~ '^([0-9A-F])(\1|-)*$');
    now_is.make := app.short_text(sent, 'make');
    now_is.model := app.short_text(sent, 'model');
    now_is.processor := app.short_text(sent, 'processor');
    now_is.memory_mb := app.whole_number(sent, 'memoryMb');
    now_is.graphics := app.short_text(sent, 'graphics');
    now_is.disks := (select jsonb_agg(jsonb_build_object('gb', app.whole_number(d, 'gb'), 'kind', app.short_text(d, 'kind')))
      from jsonb_path_query(sent, 'lax $.disks[0 to 15]') d where jsonb_typeof(d) = 'object');
    now_is.displays := (select jsonb_agg(jsonb_build_object('inches', app.whole_number(d, 'inches'),
        'width', app.whole_number(d, 'width'), 'height', app.whole_number(d, 'height')))
      from jsonb_path_query(sent, 'lax $.displays[0 to 15]') d where jsonb_typeof(d) = 'object');
  end if;
  select * into newest from public.pc_hardware h where h.entity_id = pc.entity_id and h.pc_id = pc.id
    order by h.seen_from desc, h.id limit 1;
  -- A program that has learned to tell more of a PC hasn't seen a change of the PC.
  if newest.id is not null and newest.make is not distinct from now_is.make and newest.model is not distinct from now_is.model then
    -- Nor is it one when it once can't tell what it told before.
    now_is.form := coalesce(now_is.form, newest.form);
    now_is.uuid := coalesce(now_is.uuid, newest.uuid);
    newest.form := coalesce(newest.form, now_is.form);
    newest.uuid := coalesce(newest.uuid, now_is.uuid);
    update public.pc_hardware h set form = newest.form, uuid = newest.uuid
      where h.id = newest.id and (h.form, h.uuid) is distinct from (newest.form, newest.uuid);
  end if;
  if (newest.windows, newest.form, newest.uuid, newest.make, newest.model, newest.processor, newest.memory_mb, newest.graphics, newest.disks, newest.displays)
    is distinct from (now_is.windows, now_is.form, now_is.uuid, now_is.make, now_is.model, now_is.processor, now_is.memory_mb, now_is.graphics, now_is.disks,
      now_is.displays)
    -- A copied key can't fill the table.
    and (select count(*) < 20 from public.pc_hardware h where h.entity_id = pc.entity_id and h.pc_id = pc.id
      and h.created_at > now() - interval '1 day')
  then
    insert into public.pc_hardware (entity_id, pc_id, seen_from, windows, form, uuid, make, model, processor, memory_mb, disks, graphics, displays)
      values (pc.entity_id, pc.id, clock_timestamp(), now_is.windows, now_is.form, now_is.uuid, now_is.make, now_is.model, now_is.processor,
        now_is.memory_mb, now_is.disks, now_is.graphics, now_is.displays);
  end if;
  perform app.know_machine(pc, sent -> 'identity');
end $$;

-- As before, and the seats are held first when the hardware may change which PC it is.
create or replace function public.device_upload_batch(
  device_key text, batch_id uuid, events jsonb, minutes jsonb default '[]', apps jsonb default '[]',
  hardware jsonb default null, notices jsonb default '[]', logs jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc public.pcs;
  refused uuid[];
  refused_minutes jsonb := '[]';
begin
  perform app.hold_for_machine(device_key, hardware);
  pc := app.pc_of_key(device_key);
  if batch_id is null then
    raise exception 'invalid';
  end if;
  perform app.check_list(events, 500, true);
  perform app.check_list(coalesce(minutes, '[]'), 1500, false);
  perform app.check_list(coalesce(apps, '[]'), 1000, true);
  perform app.check_list(coalesce(notices, '[]'), 50, true);
  perform app.check_list(coalesce(nullif(logs -> 'prints', 'null'), '[]'), 500, true);
  -- One batch every 5 minutes is usual. After a week offline about 20 come at once.
  if (app.hit('upload ' || pc.id, 120, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;

  refused := app.save_events(pc, events);
  if jsonb_typeof(hardware) = 'object' and app.may_record(pc) then
    perform app.save_hardware(pc, hardware);
  end if;
  if jsonb_array_length(coalesce(notices, '[]')) > 0 then
    refused := refused || app.save_notices(pc, notices);
  end if;
  if jsonb_array_length(coalesce(minutes, '[]')) > 0 then
    refused_minutes := app.save_minutes(pc, minutes);
    perform app.drop_spoiled(pc, minutes);
    perform app.note_places(pc, minutes, logs ->> 'place');
  end if;
  if jsonb_array_length(coalesce(apps, '[]')) > 0 then
    refused := refused || app.save_apps(pc, apps);
  end if;
  -- After the minutes, which say when it was Private time.
  if jsonb_typeof(logs -> 'prints') = 'array' then
    refused := refused || app.save_prints(pc, logs -> 'prints');
  end if;
  refused := refused || app.save_logs(pc, logs) || app.save_said(pc, logs) || app.save_fires(pc, logs)
    || app.save_steady(pc, logs);
  return jsonb_build_object('refused', refused, 'refused_minutes', refused_minutes);
end $$;

-- The number of the notice that a PC shows.
create function app.notice_of(pc public.pcs) returns int
language sql stable set search_path = '' as $$
  select case when app.version_parts(pc.program_version) >= '{0,1,12}' then 2 else 1 end;
$$;

-- As before. A program from 0.1.12 on also sends a code of the serial numbers, which its notice names, so everyone reads it again.
create or replace function app.pc_settings(pc public.pcs) returns jsonb
language sql stable set search_path = '' as $$
  select case when not app.may_record(pc) then jsonb_build_object('record', false)
    else jsonb_build_object(
      'record', true,
      'idleAfterMinutes', case when not (pc.pc_use = 'personal' and pc.ownership = 'company' and (
          select count(*) from public.pc_accounts o where o.pc_id = pc.id and o.last_used_at > now() - interval '7 days') > 1)
        then e.idle_after_minutes end,
      'company', e.name,
      'noticeVersion', app.notice_of(pc),
      'wholePcSignals', pc.ownership = 'company',
      'clipboard', e.clipboard_since is not null,
      'privateMinutes', e.private_limit_minutes,
      'accounts', coalesce((
        select jsonb_agg(jsonb_build_object('name', a.name, 'fingerprint', a.fingerprint)
            || case when pc.pc_use = 'multi_user' and a.person_id is null then '{"record": false}'
              else app.account_settings(pc, coalesce(pc.person_id, a.person_id)) end
          order by app.account_name(a.name), a.id)
        from public.pc_accounts a
        where a.pc_id = pc.id and (a.is_work_account or (pc.pc_use = 'multi_user' and a.person_id is not null))), '[]'),
      'otherAccounts', case when pc.ownership = 'employee' then jsonb_build_object('record', false)
        else app.account_settings(pc, pc.person_id) end) end
  from public.entities e where e.id = pc.entity_id;
$$;

------------------------------------------------------------------------------------------------- the pages of the PCs

-- As before, and the settings are those for the program that asks, not for the one it was a minute ago. So a program that has
-- just updated itself hears of the new notice before it goes on.
create or replace function public.device_check_in(
  device_key text, settings_version int, program_version text, pc_clock timestamptz, account jsonb default null,
  unsent_since timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc public.pcs := app.pc_of_key(device_key);
  account_now uuid;
  settings_now jsonb;
  commands jsonb;
  timer jsonb := '{}';
begin
  if pc_clock is null or coalesce(char_length(trim(program_version)), 0) not between 1 and 40 then
    raise exception 'invalid';
  end if;
  account_now := app.account_in_use(pc, case when app.may_record(pc) then account end);
  pc.program_version := trim(device_check_in.program_version);
  settings_now := app.pc_settings(pc);
  update public.pcs p set
    last_seen_at = now(),
    program_version = trim(device_check_in.program_version),
    -- A clock can be thousands of years wrong. Ten years either way says enough.
    clock_offset_seconds = greatest(-315360000, least(315360000, extract(epoch from pc_clock - clock_timestamp())))::int,
    unsent_since = case when device_check_in.unsent_since is not null then
      greatest(least(device_check_in.unsent_since, now()), now() - interval '30 days') end,
    signed_in_account_id = account_now,
    settings = settings_now,
    settings_version = p.settings_version + (settings_now is distinct from p.settings)::int
    where p.id = pc.id
    returning * into pc;
  -- Once an hour is enough to tell which keys are in use.
  update public.device_keys k set last_used_at = now()
    where k.pc_id = pc.id and k.cancelled_at is null and coalesce(k.last_used_at < now() - interval '1 hour', true);
  commands := app.commands_for(pc);
  if jsonb_path_exists(settings_now, '$.**.noTimer') then
    timer := jsonb_build_object('timer_running', app.timer_runs(coalesce(pc.person_id,
      (select a.person_id from public.pc_accounts a where a.id = account_now))));
  end if;
  return jsonb_build_object(
    'server_time', clock_timestamp(),
    'wake_channel', app.wake_channel(pc.id),
    'settings', case when device_check_in.settings_version is distinct from pc.settings_version then
      jsonb_build_object('version', pc.settings_version) || settings_now end)
    || case when commands = '[]' then '{}' else jsonb_build_object('commands', commands) end || timer;
end $$;

-- As before, and with its device ID, its kind, when it joined, and which PC it was or is now.
create or replace function public.pc_page(pc_number text, today timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  mine constant uuid[] := app.my_pc_ids();
  people constant uuid[] := app.my_person_ids();
  pc public.pcs;
begin
  if not (app.can('monitoring.view') and app.can('pcs.view')) then
    raise exception 'forbidden';
  end if;
  select * into pc from public.pcs p
    where p.entity_id = app.my_entity_id() and p.number = pc_number and p.id = any (mine);
  if pc.id is null then
    return null;
  end if;
  return app.pc_card(pc, people) || jsonb_build_object(
    'deviceNumber', (select d.number from app.machines d where d.id = pc.machine_id), 'joinedAt', pc.created_at, 'removedAt', pc.removed_at,
    'keyCancelled', pc.removed_at is not null and not exists (select from public.uninstall_requests r
      where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'removed')
      and exists (select from public.device_keys k where k.pc_id = pc.id and k.cancelled_by is not null),
    -- It joined again, so it goes on under another number, if the reader sees that.
    'isNow', case when pc.removed_at is not null then (select o.number from public.pcs o where o.entity_id = pc.entity_id
      and o.machine_id = pc.machine_id and o.sequence > pc.sequence and o.id = any (mine) order by o.sequence desc limit 1) end,
    'installedAgain', pc.removed_at is not null and exists (select from public.device_keys k where k.pc_id = pc.id
      and k.cancelled_at is null),
    'maybe', case when pc.maybe_machine_id is not null and app.can('pcs.manage') then app.maybe_number(pc) end,
    'unsentSince', pc.unsent_since, 'areaId', pc.area_id, 'personId', pc.person_id,
    'personNumber', (select u.user_number from public.users u where u.id = pc.person_id),
    'mode', app.mode_of(pc.person_id),
    'personMonitored', (select u.is_monitored from public.users u where u.id = pc.person_id),
    'signedIn', (select a.name from public.pc_accounts a where a.id = pc.signed_in_account_id
      and (a.person_id is null or a.person_id = any (people))),
    'stopsToday', (select count(*) from public.pc_events e where e.entity_id = pc.entity_id and e.pc_id = pc.id
      and e.kind = 'tamper' and e.happened_at >= today),
    'noticeAt', (select max(n.confirmed_at) from public.notice_confirmations n where n.entity_id = pc.entity_id
      and n.pc_id = pc.id and n.person_id = pc.person_id and n.notice_version >= app.notice_of(pc)),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'work', a.is_work_account,
          'personId', u.id, 'person', trim(u.first_name || ' ' || coalesce(u.last_name, '')), 'mode', app.mode_of(u.id),
          'ownMode', u.mode_override is not null, 'monitored', u.is_monitored, 'inUse', a.id is not distinct from pc.signed_in_account_id,
          -- Confirmed by whoever has the account now, or by its user before it was matched.
          'noticeAt', (select max(n.confirmed_at) from public.notice_confirmations n
            where n.entity_id = pc.entity_id and n.account_id = a.id and n.notice_version >= app.notice_of(pc)
              and (n.person_id is null or a.person_id is null or n.person_id = a.person_id)))
        order by a.created_at, app.account_name(a.name), a.id), '[]')
      from public.pc_accounts a left join public.users u on u.id = a.person_id
      where a.pc_id = pc.id and (a.person_id is null or a.person_id = any (people))),
    -- On a Multi-user PC a person's own setting or role's can come first for their account.
    'screenshots', (select jsonb_build_object('level', s.level, 'minutes', s.shot_minutes, 'blur', s.blur, 'off', s.shots_off)
      from app.capture_for(pc, pc.person_id) s where pc.pc_use is not null and app.can('capture.view')
        and (pc.person_id is null or exists (select from public.users u where u.id = pc.person_id and u.is_monitored))),
    'hardware', (select jsonb_build_object('windows', h.windows, 'form', h.form, 'uuid', h.uuid, 'make', h.make, 'model', h.model,
        'processor', h.processor, 'memoryMb', h.memory_mb, 'disks', h.disks, 'graphics', h.graphics,
        'displays', h.displays,
        -- A row with only the Windows version is from when the PC was an employee's own. The rest wasn't sent then.
        'changedAt', case when exists (select from public.pc_hardware o where o.pc_id = pc.id and o.id <> h.id
          and num_nonnulls(o.make, o.model, o.processor, o.memory_mb, o.disks, o.graphics, o.displays) > 0)
          then h.seen_from end)
      from public.pc_hardware h where h.pc_id = pc.id order by h.seen_from desc, h.id limit 1));
end $$;

-- As before, and a PC is found by its device ID too.
create or replace function public.search_all(words text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.users;
  asked constant text := lower(trim(left(words, 100)));
  digits constant text := replace(asked, ' ', '');
  worker constant boolean := (app.work_person(app.my_user_id())).id is not null;
  is_employee boolean;
  people constant uuid[] := app.my_person_ids();
  -- Who may read usernames in User Master may also find a person by one.
  knows_usernames constant boolean := app.can('masters.view');
  pcs uuid[];
begin
  select u.* into me from public.users u where u.id = app.my_user_id();
  if me.id is null then
    raise exception 'forbidden';
  end if;
  is_employee := (select r.base = 'employee' from public.roles r where r.id = me.role_id);
  if app.can('monitoring.view') and app.can('pcs.view') then
    pcs := app.my_pc_ids();
  end if;
  return jsonb_build_object(
    'people', case when not is_employee then (
      select jsonb_build_object('found', count(*), 'listed', coalesce(jsonb_agg(jsonb_build_object('name', f.name,
        'number', f.user_number, 'title', f.title, 'is_monitored', f.is_monitored) order by f.turn) filter (where f.turn <= 12), '[]'))
      from (
        select app.full_name(u) as name, u.user_number, u.title, u.is_monitored,
          row_number() over (order by lower(app.full_name(u)), u.id) as turn
        from public.users u left join public.user_logins l on l.entity_id = u.entity_id and l.user_id = u.id
        where u.entity_id = me.entity_id and u.id = any (people) and u.status <> 'deactivated' and asked <> ''
          and strpos(lower(concat_ws(' ', app.full_name(u), case when knows_usernames then l.username end, u.user_number, u.title)), asked) > 0) f) end,
    'pcs', case when pcs is not null and not is_employee then (
      select jsonb_build_object('found', count(*), 'listed', coalesce(jsonb_agg(jsonb_build_object('number', f.number,
        'name', f.windows_name, 'place', f.place) order by f.turn) filter (where f.turn <= 12), '[]'))
      from (
        select p.number, p.windows_name, app.area_words(p.area_id) as place, row_number() over (order by p.number) as turn
        from public.pcs p
        where p.entity_id = me.entity_id and p.id = any (pcs) and asked <> ''
          and (strpos(lower(concat_ws(' ', p.number, p.windows_name)), asked) > 0
            -- A device ID, or its last digits, with or without its spaces.
            or (digits ~ '^[0-9]{6,16}$' and right((select d.number from app.machines d where d.entity_id = p.entity_id and d.id = p.machine_id), length(digits)) = digits))) f) end,
    'tasks', case when worker then (
      select jsonb_build_object('found', count(*), 'listed', coalesce(jsonb_agg(jsonb_build_object('code', f.code,
        'title', f.title) order by f.turn) filter (where f.turn <= 12), '[]'))
      from (
        select t.code, t.title, row_number() over (order by lower(t.code) <> asked, t.status = 'done', t.code) as turn
        from app.my_live_tasks(me) t
        where asked <> '' and strpos(lower(t.code || ' ' || t.title), asked) > 0) f) end);
end $$;

-- As before, and with the device ID and the kind of PC.
create or replace function app.report_pcs(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with found as materialized (
      select p.id, row_number() over (order by p.sequence) as place from public.pcs p
      where p.entity_id = me.entity_id and p.removed_at is null
        and case when p.person_id is not null then p.person_id = any (f.anywhere)
          else p.area_id = any (f.places) or (p.area_id is null and not f.narrowed and app.sees_all(me))
            or exists (select from public.pc_accounts a where a.entity_id = me.entity_id and a.pc_id = p.id and a.person_id = any (f.anywhere)) end
        and (f.location_id is null or p.location_id = f.location_id) and (f.area_id is null or p.area_id = f.area_id)
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('pc', p.number, 'windows_name', p.windows_name,
        'form', h.form, 'use', p.pc_use, 'person', app.full_name(u),
        'location', l.name, 'area', a.name, 'seat', p.seat_state, 'version', p.program_version, 'last_seen_at', p.last_seen_at,
        'zone', coalesce(l.time_zone, f.zone), 'windows', coalesce(h.windows, p.windows_version), 'make', h.make, 'model', h.model,
        'processor', h.processor, 'memory_mb', h.memory_mb, 'disks', h.disks) order by o.place), '[]')
      from found o join public.pcs p on p.id = o.id left join public.users u on u.id = p.person_id
      left join public.locations l on l.id = p.location_id left join public.areas a on a.id = p.area_id
      left join lateral (select h.* from public.pc_hardware h where h.entity_id = me.entity_id and h.pc_id = p.id order by h.seen_from desc, h.id limit 1) h on true
      where o.place > skip and o.place <= skip + most)));
end $$;

-- For the page of one PC: each time that this physical PC joined, and who had it, from when to when. Newest first. `active` is
-- counted in minutes, from the first minute that is still kept (`counted_from`).
create function public.pc_history(pc_number text) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  most constant int := 50;
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  mine constant uuid[] := app.my_pc_ids();
  pc public.pcs;
  same uuid[];
begin
  if not (app.can('monitoring.view') and app.can('pcs.view')) then
    raise exception 'forbidden';
  end if;
  select * into pc from public.pcs p where p.entity_id = customer and p.number = pc_number and p.id = any (mine);
  if pc.id is null then
    return null;
  end if;
  -- Also those that the reader doesn't see any more, as a PC that was removed stands nowhere. Only people whom they see are named.
  same := array(select p.id from public.pcs p where p.entity_id = customer and (p.id = pc.id or p.machine_id = pc.machine_id));
  return (
    with had as (
      select w.id, w.pc_id, w.account_id, w.person_id, w.starts_at, w.ends_at,
        lag(w.ends_at) over (partition by w.pc_id, w.account_id, w.person_id, w.pc_use = 'shared' order by w.starts_at) as before
      from public.pc_assignments w
      where w.entity_id = customer and w.pc_id = any (same) and case when w.person_id is not null then w.person_id = any (people)
        else w.pc_use = 'shared' and w.area_id = any (places) end),
    -- Another Area or owner makes no new line: only another person does, or a time without them.
    grouped as (
      select h.*, count(*) filter (where h.before is distinct from h.starts_at)
        over (partition by h.pc_id, h.account_id, h.person_id order by h.starts_at) as spell from had h),
    spells as materialized (
      select g.pc_id, g.account_id, g.person_id, min(g.starts_at) as since, nullif(max(coalesce(g.ends_at, 'infinity')), 'infinity') as until,
        row_number() over (order by min(g.starts_at) desc, g.pc_id, g.account_id) as place
      from grouped g group by g.pc_id, g.account_id, g.person_id, g.spell)
    select jsonb_build_object(
      'joins', (select jsonb_agg(jsonb_build_object('pc', p.number, 'name', p.windows_name, 'joined_at', p.created_at,
          'removed_at', p.removed_at, 'last_seen_at', p.last_seen_at) order by p.sequence desc)
        from public.pcs p where p.id = any (same) and p.id = any (mine)),
      'since', (select least(min(p.created_at), (select min(s.since) from spells s)) from public.pcs p where p.id = any (same)),
      'counted_from', (select min(m.minute_at) from unnest(same) o (id) cross join lateral (
        select m.minute_at from public.activity_minutes m where m.entity_id = customer and m.pc_id = o.id
        order by m.minute_at limit 1) m),
      'more', (select count(*) from spells) > most,
      'people', (select coalesce(jsonb_agg(jsonb_build_object('id', s.place, 'pc', case when p.id = any (mine) then p.number end,
            'kind', case when s.account_id is not null then 'account' when s.person_id is not null then 'person' else 'shared' end,
            'account', a.name, 'person', app.full_name(u), 'number', case when u.is_monitored then u.user_number end,
            'from', s.since, 'to', s.until, 'active', m.active, 'last', m.last_at) order by s.place), '[]')
        from spells s join public.pcs p on p.id = s.pc_id left join public.users u on u.id = s.person_id
        left join public.pc_accounts a on a.id = s.account_id
        cross join lateral (select count(*) as active, max(m.minute_at) as last_at from public.activity_minutes m
          where m.entity_id = customer and m.pc_id = s.pc_id and m.minute_at >= s.since and m.minute_at < coalesce(s.until, 'infinity')
            and m.person_id is not distinct from s.person_id and m.state = 'active') m
        where s.place <= most)));
end $$;

---------------------------------------------------------------------------------------------------------- the network

create index network_events_kind on public.network_events (entity_id, kind, started_at desc);

-- How a connection stands: it ended; it is on; the PC hasn't been in contact since (`offline`); or nobody knows when it ended,
-- because the PC has a later one of its kind (`lost`).
create function app.connection_state(n public.network_events, seen timestamptz, removed timestamptz) returns text
language sql stable set search_path = '' as $$
  select case when n.ended_at is not null then 'ended'
    when exists (select from public.network_events l where l.entity_id = n.entity_id and l.pc_id = n.pc_id and l.kind = n.kind
      and l.started_at > n.started_at) then 'lost'
    when removed is null and seen > now() - interval '2 minutes' then 'on' else 'offline' end;
$$;

-- These connections in full, for a page that has already looked who may read them.
create function app.connections(customer uuid, ids uuid[]) returns table (id uuid, facts jsonb)
language sql stable set search_path = '' as $$
  select n.id, jsonb_build_object('id', n.id, 'pc', p.number, 'pc_name', p.windows_name, 'use', w.pc_use, 'ownership', w.ownership,
    'form', h.form, 'make', h.make, 'model', h.model, 'location', l.name, 'area', a.name, 'person', app.full_name(u),
    'kind', n.kind, 'name', n.name, 'at', n.started_at, 'to', n.ended_at, 'state', s.state,
    -- Until when it is counted while it has no end.
    'until', case s.state when 'ended' then n.ended_at when 'on' then now() when 'offline' then greatest(n.started_at, p.last_seen_at) end,
    'time_zone', l.time_zone)
  from public.network_events n join public.pcs p on p.id = n.pc_id join public.locations l on l.id = n.location_id
  join public.areas a on a.id = n.area_id left join public.users u on u.id = n.person_id
  cross join lateral (select app.connection_state(n, p.last_seen_at, p.removed_at) as state) s
  -- What the PC was used as then.
  left join lateral (select w.pc_use, w.ownership from public.pc_assignments w where w.pc_id = p.id and w.entity_id = customer
    and w.account_id is null and w.starts_at <= n.started_at and coalesce(w.ends_at > n.started_at, true) limit 1) w on true
  left join lateral (select h.form, h.make, h.model from public.pc_hardware h where h.entity_id = customer and h.pc_id = p.id
    order by h.seen_from desc, h.id limit 1) h on true
  where n.entity_id = customer and n.id = any (ids);
$$;

-- Every connection and drop that is kept, newest first: of a period, of one kind (`now`: those that are on), of one PC. The
-- figures are of today, wherever the PC stands. A visitor of the page before this one still gets what that page needs.
drop function public.network_log(int);
create function public.network_log(page int default 1, show text default 'all', from_day date default null, to_day date default null,
  pc_number text default null) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  most constant int := 10000;
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  kinds constant text[] := case show when 'wifi' then '{wifi}' when 'cable' then '{cable}' when 'drop' then '{drop}'
    else '{wifi,cable,drop}' end;
  kept_from constant timestamptz := app.kept_from('log');
  one constant uuid := (select p.id from public.pcs p where p.entity_id = customer and p.number = pc_number);
  -- A day begins at another moment in each place, and nowhere more than a day apart.
  ends_after constant timestamptz := case when show = 'now' then now() else coalesce(from_day::timestamp at time zone 'UTC' - interval '1 day', '-infinity') end;
  starts_before constant timestamptz := coalesce(to_day::timestamp at time zone 'UTC' + interval '2 days', 'infinity');
  ids uuid[];
  found int;
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  if show is null or show not in ('all', 'now', 'wifi', 'cable', 'drop') then
    raise exception 'invalid';
  end if;
  with recent as materialized (
      select r.* from (
        (select n.* from public.network_events n where n.entity_id = customer and n.person_id = any (people) and n.kind = any (kinds)
          and n.started_at > kept_from and n.started_at < starts_before and coalesce(n.ended_at, 'infinity') > ends_after
          and (pc_number is null or n.pc_id = one) order by n.started_at desc, n.id limit most + 1)
        union all
        (select n.* from public.network_events n where n.entity_id = customer and n.person_id is null and n.area_id = any (places)
          and n.kind = any (kinds) and n.started_at > kept_from and n.started_at < starts_before
          and coalesce(n.ended_at, 'infinity') > ends_after
          and (pc_number is null or n.pc_id = one) order by n.started_at desc, n.id limit most + 1)) r),
    placed as materialized (
      select r.id, r.started_at from recent r join public.pcs p on p.id = r.pc_id join public.locations l on l.id = r.location_id
      -- Only where the answer depends on it: it is looked up for each.
      cross join lateral (select case when show = 'now' or (from_day is not null and r.ended_at is null)
        then app.connection_state(r, p.last_seen_at, p.removed_at) end as state) s
      where (show <> 'now' or s.state = 'on')
        and (to_day is null or r.started_at < (to_day + 1)::timestamp at time zone l.time_zone)
        and (from_day is null or from_day::timestamp at time zone l.time_zone < case when r.ended_at is not null then r.ended_at
          when s.state = 'on' then now() when s.state = 'offline' then greatest(r.started_at, p.last_seen_at)
          else (select min(e.started_at) from public.network_events e where e.entity_id = customer and e.pc_id = r.pc_id
            and e.kind = r.kind and e.started_at > r.started_at) end
          or r.started_at >= from_day::timestamp at time zone l.time_zone)
      order by r.started_at desc, r.id limit most + 1)
    select count(*), array(select o.id from placed o order by o.started_at desc, o.id
        offset (greatest(page, 1)::bigint - 1) * 50 limit least(50, greatest(0, most - (greatest(page, 1)::bigint - 1) * 50)))
      into found, ids from placed;
  return jsonb_build_object('found', least(found, most), 'more', found > most,
    'rows', (select coalesce(jsonb_agg(c.facts order by array_position(ids, c.id)), '[]') from app.connections(customer, ids) c),
    'today', (
      with recent as materialized (
          select n.* from public.network_events n where n.entity_id = customer and coalesce(n.ended_at, 'infinity') > now() - interval '1 day'
            and case when n.person_id is null then n.area_id = any (places) else n.person_id = any (people) end
            and (pc_number is null or n.pc_id = one)),
        standing as materialized (
          select r.*, date_trunc('day', now(), l.time_zone) as midnight, app.connection_state(r, p.last_seen_at, p.removed_at) as state
          from recent r join public.pcs p on p.id = r.pc_id join public.locations l on l.id = r.location_id),
        pcs_on as (select s.pc_id, bool_or(s.kind = 'cable') as by_cable from standing s where s.state = 'on' and s.kind <> 'drop' group by 1)
      select jsonb_build_object(
        'cable', (select count(*) from pcs_on o where o.by_cable), 'wifi', (select count(*) from pcs_on o where not o.by_cable),
        'drops', count(*) filter (where s.kind = 'drop'), 'drop_pcs', count(distinct s.pc_id) filter (where s.kind = 'drop'),
        'drop_seconds', coalesce(sum(extract(epoch from s.ended_at - greatest(s.started_at, s.midnight))) filter (where s.kind = 'drop'), 0)::int,
        'networks', count(distinct s.name) filter (where s.kind <> 'drop'))
      from standing s where s.state = 'on' or s.ended_at > s.midnight or s.started_at >= s.midnight));
end $$;

-- As before, and its connections with who had the PC, how they stand and for how long.
create or replace function public.pc_logs(pc_number text) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  mine constant uuid[] := app.my_pc_ids();
  pc uuid;
  ids uuid[];
begin
  if not (app.can('monitoring.view') and app.can('pcs.view')) then
    raise exception 'forbidden';
  end if;
  select p.id into pc from public.pcs p where p.entity_id = customer and p.number = pc_number and p.id = any (mine);
  if pc is null then
    return null;
  end if;
  ids := array(select e.id from public.network_events e where e.entity_id = customer and e.pc_id = pc and e.started_at > app.kept_from('log')
      and case when e.person_id is null then e.area_id = any (places) else e.person_id = any (people) end
    order by e.started_at desc, e.id limit 10);
  return jsonb_build_object(
    'network', (select coalesce(jsonb_agg(c.facts order by array_position(ids, c.id)), '[]') from app.connections(customer, ids) c),
    'recent', (select coalesce(jsonb_agg(l.facts || jsonb_build_object('kind', l.kind, 'id', l.id, 'at', l.at) order by l.at desc, l.id), '[]')
      from (select * from app.logged('{usb,print,sign_ins}', customer, people, places, 10, pc) n order by n.at desc, n.id limit 10) l));
end $$;

grant execute on function public.pc_history(text), public.network_log(int, text, date, date, text) to authenticated;
