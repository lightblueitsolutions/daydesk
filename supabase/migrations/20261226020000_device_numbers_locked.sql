-- The device ID and the number of a device, such as DEV-031, are locked like the Organisation ID, the User ID and the Product ID:
-- they never change, and one that was deleted is never given again.
--
-- A device that is installed again still gets its device ID back, because its row then points at the same physical device
-- (`devices.machine_id`). That may change; what is locked is the ID itself.

create table app.retired_device_ids (
  number text primary key,
  retired_at timestamptz not null default now()
);
comment on table app.retired_device_ids is 'Product-wide. Device IDs never to be used again.';

create table app.retired_device_numbers (
  entity_id uuid not null references public.entities (id) on delete cascade,
  sequence int not null,
  retired_at timestamptz not null default now(),
  primary key (entity_id, sequence)
);
comment on table app.retired_device_numbers is 'Numbers of a customer''s deleted devices, never to be used again.';

create function app.guard_machine() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    insert into app.retired_device_ids (number) values (old.number);
    return old;
  end if;
  if tg_op = 'UPDATE' and (new.number, new.entity_id) is distinct from (old.number, old.entity_id) then
    raise exception 'invalid' using detail = 'A device ID never changes';
  end if;
  if tg_op = 'INSERT' and exists (select from app.retired_device_ids r where r.number = new.number) then
    raise exception 'invalid' using detail = 'This device ID was used before';
  end if;
  return new;
end $$;
create trigger guard before insert or update of number, entity_id or delete on app.machines
  for each row execute function app.guard_machine();

create function app.guard_device() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    insert into app.retired_device_numbers (entity_id, sequence) values (old.entity_id, old.sequence);
    return old;
  end if;
  if tg_op = 'UPDATE' and (new.sequence, new.entity_id) is distinct from (old.sequence, old.entity_id) then
    raise exception 'invalid' using detail = 'The number of a device never changes';
  end if;
  if tg_op = 'INSERT' and exists (select from app.retired_device_numbers r
      where r.entity_id = new.entity_id and r.sequence = new.sequence) then
    raise exception 'invalid' using detail = 'This device number was used before';
  end if;
  return new;
end $$;
create trigger guard before insert or update of sequence, entity_id or delete on public.devices
  for each row execute function app.guard_device();

-- As before, and never one of a device that was deleted.
create or replace function app.new_machine(customer uuid) returns app.machines
language plpgsql volatile set search_path = '' as $$
declare
  made text;
  machine app.machines;
begin
  loop
    -- 8 random bytes without their sign, cut to the numbers of 16 digits.
    made := (1000000000000000 + (('x' || encode(extensions.gen_random_bytes(8), 'hex'))::bit(64)::bigint & 9223372036854775807)
      % 9000000000000000)::text;
    exit when not exists (select from app.machines d where d.number = made)
      and not exists (select from app.retired_device_ids r where r.number = made);
  end loop;
  insert into app.machines (entity_id, number) values (customer, made) returning * into machine;
  return machine;
end $$;
