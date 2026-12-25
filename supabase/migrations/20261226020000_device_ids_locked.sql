-- The device ID, with its 16 digits, is locked like the Organisation ID, the User ID and the Product ID: it never changes, and one
-- that was deleted is never given again. The short number, such as DEV-031, is not: a company may want its own.
--
-- A device that is installed again still gets its device ID back, because its row then points at the same physical device
-- (`devices.machine_id`). That may change; what is locked is the ID itself.

create table app.retired_device_ids (
  number text primary key,
  retired_at timestamptz not null default now()
);
comment on table app.retired_device_ids is 'Product-wide. Device IDs never to be used again.';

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
