-- Two kinds of device seats, each with its own price: one for a monitored device (used by one person or by several people)
-- and one for a shared device (docs/decision-log.md, 25 December 2026).
--
-- `device_seats` and `device_price` go on as the seats and the price for monitored devices. Such a seat fits a shared device
-- too, so every plan of before keeps its seats, its price and its devices as they are.

set local lock_timeout = '20s';

-- The site and the devices go on meanwhile. These tables are taken in one moment, or none, so that nobody waits in a circle.
do $$
begin
  for turn in 1..600 loop
    begin
      lock table public.platform_settings, public.subscriptions, public.seat_requests, public.devices in access exclusive mode nowait;
      return;
    exception when lock_not_available then
      perform pg_sleep(0.1);
    end;
  end loop;
  raise exception 'The tables were busy for a minute';
end $$;

alter table public.platform_settings
  -- Empty: a shared device costs as much as any other.
  add column shared_list_price numeric(12, 2) check (shared_list_price >= 0),
  add column shared_lowest_price numeric(12, 2) check (shared_lowest_price >= 0);

alter table public.subscriptions
  add column shared_seats int not null default 0 check (shared_seats between 0 and 100000),
  -- Empty in the plans from before there were two prices: read it with app.shared_price().
  add column shared_price numeric(12, 2) check (shared_price >= 0),
  drop constraint subscriptions_check1,
  add constraint subscriptions_check1 check ((plan = 'work') = (device_seats + shared_seats = 0));

alter table public.seat_requests
  add column shared_seats int not null default 0 check (shared_seats between 0 and 10000),
  drop constraint seat_requests_check,
  add constraint seat_requests_check check (device_seats + shared_seats + work_seats > 0);

comment on column public.subscriptions.device_seats is 'Seats for monitored devices. A shared device can use one too.';
comment on column public.subscriptions.shared_seats is 'Seats that only a shared device can use.';

create function app.shared_price(term public.subscriptions)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select coalesce(term.shared_price, term.device_price);
$function$;
revoke all on function app.shared_price(public.subscriptions) from public, anon, authenticated, service_role;

-- Those that wait count also while the plan is without Monitoring: they wait for it.
create function app.seats_in_use(customer uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'devices_used', count(*) filter (where p.seat_state = 'ok'),
    'shared_used', count(*) filter (where p.seat_state = 'ok' and p.device_use = 'shared'),
    'devices_waiting', count(*) filter (where p.seat_state = 'waiting'),
    'shared_waiting', count(*) filter (where p.seat_state = 'waiting' and p.device_use = 'shared'))
  from public.devices p where p.entity_id = customer;
$function$;
revoke all on function app.seats_in_use(uuid) from public, anon, authenticated, service_role;

-- `monitored`: seats that a one-person or multi-user device could take, if there is any seat at all. `of_all`: any seat.
create function app.free_seats(customer uuid, OUT monitored integer, OUT of_all integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(t.device_seats, 0) - u.monitored, coalesce(t.device_seats + t.shared_seats, 0) - u.of_all
  from app.current_term(customer) t, (
    select (count(*) filter (where p.device_use <> 'shared'))::int as monitored, count(*)::int as of_all
    from public.devices p where p.entity_id = customer and p.seat_state = 'ok') u;
$function$;
revoke all on function app.free_seats(uuid) from public, anon, authenticated, service_role;

drop function app.seat_for(public.devices);
-- The seat that a device gets when it is used like this from now on.
create function app.seat_for(device public.devices, new_use text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  has_one constant boolean := device.seat_state = 'ok';
  free record;
begin
  if has_one and (new_use = 'shared' or device.device_use <> 'shared') then
    return 'ok';
  end if;
  perform app.hold_seats(device.entity_id);
  select * into free from app.free_seats(device.entity_id);
  return case when (new_use = 'shared' or free.monitored > 0) and (has_one or free.of_all > 0) then 'ok' else 'waiting' end;
end $function$;
revoke all on function app.seat_for(public.devices, text) from public, anon, authenticated, service_role;

-- The earlier one, in contact again after all.
create or replace function app.came_back(device devices)
 RETURNS devices
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  had public.device_assignments;
  place public.areas;
  earlier text;
  later public.devices;
  free record;
  fits boolean;
begin
  perform app.hold_seats(device.entity_id);
  -- Its number, if that went to another device. The later one of the two that were taken for the same gives it back.
  if device.number_is = 'lost' then
    earlier := (select n.number from app.former_device_numbers n where n.device_id = device.id order by n.until_at desc, n.id desc limit 1);
    perform app.free_device_number(device.entity_id, earlier);
    select * into later from public.devices p where p.entity_id = device.entity_id and p.machine_id = device.machine_id
      and p.sequence > device.sequence and p.number = earlier;
    update public.devices p set number = app.next_device_number(device.entity_id), number_is = 'given' where p.id = later.id;
    if exists (select from public.devices o where o.entity_id = device.entity_id and o.number = earlier) then
      earlier := app.next_device_number(device.entity_id);
    end if;
    update public.devices p set number = earlier, number_is = coalesce(later.number_is, 'given') where p.id = device.id returning * into device;
  end if;
  select * into had from public.device_assignments a where a.entity_id = device.entity_id and a.device_id = device.id and a.account_id is null
    order by a.starts_at desc limit 1;
  -- A one-person device stands where its person does, also when they have moved since.
  select a.* into place from public.areas a join public.locations l on l.entity_id = a.entity_id and l.id = a.location_id and l.is_active
    where a.entity_id = device.entity_id and a.is_active and a.id = case when had.person_id is null then had.area_id
      else (select u.area_id from public.users u where u.entity_id = device.entity_id and u.id = had.person_id and u.status <> 'deactivated') end;
  -- Someone may have taken it off everybody before, and then nobody gets it back.
  if place.id is null or had.ends_at not in (device.last_seen_at, device.removed_at) then
    update public.devices p set removed_at = null where p.id = device.id;
    update public.devices p set machine_id = null, not_machine_id = device.machine_id
      where p.entity_id = device.entity_id and p.machine_id = device.machine_id and p.sequence > device.sequence;
  else
    -- It had a seat, and gets one back before the later one, which waits if there is none for both. It waits itself when only
    -- a seat of the other kind is left, or none, so that no third device has to stop.
    select f.monitored + count(p.id) filter (where p.device_use <> 'shared') as monitored, f.of_all + count(p.id) as of_all into free
      from app.free_seats(device.entity_id) f left join public.devices p on p.entity_id = device.entity_id
        and p.machine_id = device.machine_id and p.sequence > device.sequence and p.seat_state = 'ok'
      group by f.monitored, f.of_all;
    fits := (had.device_use = 'shared' or free.monitored > 0) and free.of_all > 0;
    update public.devices p set
        seat_state = case when p.id = device.id then case when fits then 'ok' else 'waiting' end
          when p.seat_state = 'ok' and fits then 'waiting' else p.seat_state end,
        removed_at = case when p.id <> device.id then p.removed_at end,
        machine_id = case when p.id = device.id then p.machine_id end,
        not_machine_id = case when p.id = device.id then p.not_machine_id else device.machine_id end,
        device_use = case when p.id = device.id then had.device_use else p.device_use end,
        ownership = case when p.id = device.id then had.ownership else p.ownership end,
        person_id = case when p.id = device.id then had.person_id else p.person_id end,
        location_id = case when p.id = device.id then place.location_id else p.location_id end,
        area_id = case when p.id = device.id then place.id else p.area_id end
      where p.entity_id = device.entity_id and p.machine_id = device.machine_id and p.sequence >= device.sequence;
    update public.device_accounts c set person_id = a.person_id from public.device_assignments a join public.users u on u.id = a.person_id
      where c.device_id = device.id and a.entity_id = device.entity_id and a.device_id = device.id and a.account_id = c.id
        and a.ends_at in (device.last_seen_at, device.removed_at) and u.status <> 'deactivated';
    -- What it kept while it was out of contact goes to whoever had it.
    update public.device_assignments a set starts_at = greatest(had.ends_at, (select max(e.ends_at) from public.device_assignments e
        where e.entity_id = a.entity_id and e.device_id = a.device_id and e.account_id is not distinct from a.account_id))
      where a.entity_id = device.entity_id and a.device_id = device.id and a.ends_at is null;
  end if;
  select * into device from public.devices p where p.id = device.id;
  perform app.write_audit(device.entity_id, null, 'Device is another one', 'device', device.id, null, null,
    device.number || ' is in contact again, so it goes on as it was', 'system');
  return device;
end $function$;

-- A device that keeps its seat but needs the other kind from now on makes room for one that waits.
create trigger seat_kind_changed after update of device_use on public.devices for each row
  when (old.seat_state = 'ok' and new.seat_state = 'ok' and (old.device_use = 'shared') <> (new.device_use = 'shared'))
  execute function app.seat_changed();

drop trigger paid_seats_changed on public.subscriptions;
create trigger paid_seats_changed after insert or delete or update of device_seats, shared_seats, term_start, term_end, status
  on public.subscriptions for each row execute function app.paid_seats_changed();

drop function public.seats_request(uuid, integer, integer);

create or replace function app.below_lowest(plan subscriptions)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select plan.price = 'custom' and (
    coalesce(plan.device_seats > 0 and plan.device_price < s.device_lowest_price, false)
    or coalesce(plan.shared_seats > 0 and app.shared_price(plan) < s.shared_lowest_price, false)
    or coalesce(plan.work_seats > 0 and plan.work_price < s.work_lowest_price, false))
  from public.platform_settings s;
$function$;

create or replace function app.plan_from(typed jsonb, yearly boolean)
 RETURNS subscriptions
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  plan public.subscriptions;
  set_up constant public.platform_settings := (select s from public.platform_settings s);
begin
  plan.plan := typed ->> 'plan';
  perform app.need(plan.plan in ('monitoring', 'work', 'both'), 'plan');
  perform app.need(typed ->> 'device_seats' ~ '^[0-9]{1,6}$', 'device_seats');
  perform app.need(typed ->> 'shared_seats' ~ '^[0-9]{1,6}$', 'shared_seats');
  perform app.need(typed ->> 'work_seats' ~ '^[0-9]{1,6}$', 'work_seats');
  plan.device_seats := typed ->> 'device_seats';
  plan.shared_seats := typed ->> 'shared_seats';
  plan.work_seats := typed ->> 'work_seats';
  perform app.need(plan.shared_seats <= 100000 and (plan.shared_seats = 0 or plan.plan <> 'work'), 'shared_seats');
  perform app.need(plan.device_seats <= 100000 and (plan.device_seats + plan.shared_seats = 0) = (plan.plan = 'work'), 'device_seats');
  perform app.need(plan.work_seats <= 100000 and (plan.work_seats = 0) = (plan.plan = 'monitoring'), 'work_seats');
  plan.price := typed ->> 'price';
  plan.currency := set_up.currency;
  if plan.price = 'list' then
    if (plan.plan <> 'work' and set_up.device_list_price is null) or (plan.work_seats > 0 and set_up.work_list_price is null) then
      raise exception 'no_list_price';
    end if;
    plan.device_price := case when plan.plan = 'work' then 0 else set_up.device_list_price end;
    plan.shared_price := case when plan.plan = 'work' then 0 else coalesce(set_up.shared_list_price, set_up.device_list_price) end;
    plan.work_price := coalesce(set_up.work_list_price, 0);
    plan.discount_percent := case when yearly then set_up.yearly_discount_percent else 0 end;
  else
    perform app.need(plan.price = 'custom', 'price');
    perform app.need(plan.plan = 'work' or typed ->> 'device_price' ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$', 'device_price');
    perform app.need(plan.plan = 'work' or coalesce(nullif(typed ->> 'shared_price', ''), '0') ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$', 'shared_price');
    perform app.need(plan.work_seats = 0 or typed ->> 'work_price' ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$', 'work_price');
    -- Both, also without seats of that kind: it is what one costs that the customer asks for.
    plan.device_price := case when plan.plan = 'work' then 0 else (typed ->> 'device_price')::numeric end;
    plan.shared_price := case when plan.plan = 'work' then 0
      else coalesce(nullif(typed ->> 'shared_price', ''), typed ->> 'device_price')::numeric end;
    plan.work_price := case when plan.work_seats > 0 then (typed ->> 'work_price')::numeric else 0 end;
    plan.discount_percent := 0;
  end if;
  return plan;
end $function$;

create or replace function app.term_details(term subscriptions)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('plan', term.plan, 'device_seats', term.device_seats, 'shared_seats', term.shared_seats,
    'work_seats', term.work_seats, 'price', term.price, 'device_price', term.device_price, 'shared_price', app.shared_price(term),
    'work_price', term.work_price,
    'discount_percent', term.discount_percent, 'term_start', term.term_start, 'term_end', term.term_end);
$function$;

create or replace function app.request_words(asked seat_requests)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select format('%s: %s monitored device seats, %s shared device seats, %s Work seats', asked.number, asked.device_seats,
    asked.shared_seats, asked.work_seats);
$function$;

create or replace function app.settle_seats(customer uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  term public.subscriptions;
begin
  perform app.hold_seats(customer);
  term := app.current_term(customer);
  perform set_config('app.settling_seats', 'on', true);
  update public.devices p set seat_state = ranked.seat
  from (
    -- First come, first served, twice: for the seats that a one-person or multi-user device can have, then for all of them.
    select f.id, case when f.fits and row_number() over (partition by f.fits order by f.seat_state = 'ok' desc, f.sequence)
      <= coalesce(term.device_seats + term.shared_seats, 0) then 'ok' else 'waiting' end as seat
    from (
      select q.id, q.seat_state, q.sequence, q.device_use = 'shared'
        or row_number() over (partition by q.device_use = 'shared' order by q.seat_state = 'ok' desc, q.sequence)
          <= coalesce(term.device_seats, 0) as fits
      from public.devices q where q.entity_id = customer and q.seat_state <> 'unassigned') f
  ) ranked
  where p.id = ranked.id and p.seat_state <> ranked.seat;
  perform set_config('app.settling_seats', '', true);
end $function$;

create or replace function public.device_choices()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
begin
  if not app.can('devices.manage') then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    -- Only whether there is one. How many the company pays for is for those who may see the plan.
    'seatFree', (select jsonb_build_object('monitored', f.monitored > 0, 'any', f.of_all > 0) from app.free_seats(customer) f),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'number', u.user_number,
          'name', trim(u.first_name || ' ' || coalesce(u.last_name, '')), 'monitored', u.is_monitored,
          'mode', app.mode_of(u.id))
        order by lower(u.first_name), lower(u.last_name), u.user_number), '[]')
      from public.users u where u.entity_id = customer and u.id = any (people) and u.status <> 'deactivated'),
    'areas', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', l.name || ' › ' || a.name)
        order by lower(l.name), l.id, lower(a.name)), '[]')
      from public.areas a join public.locations l on l.id = a.location_id
      where a.entity_id = customer and a.is_active and l.is_active));
end $function$;

create or replace function public.device_assign(device_id uuid, device_use text, ownership text, person_id uuid, area_id uuid, work_accounts text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device public.devices := app.device_to_manage(device_id);
  was constant jsonb := app.device_set_up(device);
  person public.users;
  place public.areas;
  names text[] := '{}';
begin
  if device_use is null or device_use not in ('personal', 'multi_user', 'shared') then
    raise exception 'invalid' using detail = 'device_use';
  end if;
  if ownership is null or ownership not in ('company', 'employee') then
    raise exception 'invalid' using detail = 'ownership';
  end if;
  if device_use = 'personal' then
    if person_id is null then
      raise exception 'invalid' using detail = 'person';
    end if;
    person := app.person_to_assign(person_id);
    select * into place from public.areas a where a.entity_id = device.entity_id and a.id = person.area_id;
  else
    select a.* into place from public.areas a
      join public.locations l on l.entity_id = a.entity_id and l.id = a.location_id and l.is_active
      where a.entity_id = device.entity_id and a.id = device_assign.area_id and a.is_active;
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
        where (select count(*) from public.device_accounts a where a.device_id = device.id and app.is_account(a.name, n)) > 1)
    then
      raise exception 'invalid' using detail = 'work_accounts';
    end if;
  end if;

  update public.devices p set device_use = device_assign.device_use, ownership = device_assign.ownership, person_id = person.id,
      location_id = place.location_id, area_id = place.id, seat_state = app.seat_for(device, device_assign.device_use)
    where p.id = device.id returning * into device;
  if ownership = 'employee' then
    -- Every other account on this device is private. It is forgotten, name and all.
    delete from public.device_accounts a where a.device_id = device.id
      and not exists (select from unnest(names) n where app.is_account(a.name, n));
    insert into public.device_accounts (entity_id, device_id, name)
      select device.entity_id, device.id, n from unnest(names) n
      where not exists (select from public.device_accounts a where a.device_id = device.id and app.is_account(a.name, n));
    -- That a notice was read stays on record, without the name of a private account.
    update public.notice_confirmations c set account_name = 'Private account' where c.device_id = device.id
      and not exists (select from unnest(names) n where app.is_account(c.account_name, n));
    -- Nor does a failed sign-in keep one.
    update public.failed_signins f set account_name = null where f.entity_id = device.entity_id and f.device_id = device.id
      and not exists (select from unnest(names) n where app.is_account(f.account_name, n));
    -- So is its hardware, except the Windows version (01-prd.md section 5).
    delete from public.device_hardware h where h.device_id = device.id
      and h.id <> (select n.id from public.device_hardware n where n.device_id = device.id order by n.seen_from desc, n.id limit 1);
    update public.device_hardware h set make = null, model = null, processor = null, memory_mb = null, disks = null,
      graphics = null, displays = null where h.device_id = device.id;
  else
    delete from public.device_accounts a where a.device_id = device.id and a.fingerprint is null and a.person_id is null;
  end if;
  update public.device_accounts a set is_work_account = (device.ownership = 'employee'),
      person_id = case when device.device_use = 'multi_user' then a.person_id end
    where a.device_id = device.id
      and (a.is_work_account <> (device.ownership = 'employee') or (a.person_id is not null and device.device_use <> 'multi_user'));

  if was is distinct from app.device_set_up(device) then
    perform app.write_audit(device.entity_id, app.my_user_id(), 'Device set up', 'device', device.id, was, app.device_set_up(device), device.number);
  end if;
  return jsonb_build_object('warning', case when not person.is_monitored then 'not_monitored' end);
end $function$;

create or replace function public.customer_create(session_hash text, request_id uuid, typed jsonb, link_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  before constant jsonb := app.answered_before(request_id);
  new_email constant text := lower(trim(typed ->> 'email'));
  plan public.subscriptions;
  months int;
  starts_on date;
  confirmed_on date;
  customer uuid;
  place uuid;
  inside uuid;
  person uuid;
begin
  if before is not null then
    return before || '{"repeated": true}';
  end if;
  perform app.need(char_length(trim(typed ->> 'name')) between 2 and 120, 'name');
  perform app.need(char_length(trim(typed ->> 'short_name')) between 2 and 40, 'short_name');
  perform app.need(typed ->> 'months' ~ '^[0-9]{1,2}$' and (typed ->> 'months')::int between 1 and 60, 'months');
  perform app.need(pg_input_is_valid(typed ->> 'starts_on', 'date'), 'starts_on');
  perform app.need(char_length(trim(typed ->> 'first_name')) between 1 and 50, 'first_name');
  perform app.need(char_length(trim(coalesce(typed ->> 'last_name', ''))) <= 50, 'last_name');
  perform app.need(new_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(new_email) <= 254, 'email');
  perform app.need(typed ->> 'phone' ~ '^\+[1-9][0-9]{6,14}$', 'phone');
  perform app.need(char_length(trim(typed ->> 'location')) between 2 and 120, 'location');
  perform app.need(char_length(trim(typed ->> 'area')) between 2 and 120, 'area');
  -- Nobody is monitored before the customer has confirmed in writing that it may (06-build-plan.md DC-5).
  perform app.need(pg_input_is_valid(typed ->> 'basis_confirmed_on', 'date'), 'basis_confirmed_on');
  confirmed_on := typed ->> 'basis_confirmed_on';
  perform app.need(confirmed_on <= app.today(), 'basis_confirmed_on');
  perform app.need(char_length(trim(typed ->> 'basis_confirmed_by')) between 2 and 120, 'basis_confirmed_by');
  months := typed ->> 'months';
  starts_on := typed ->> 'starts_on';
  plan := app.plan_from(typed, months >= 12);
  if exists (select from public.user_logins where email = new_email) then
    raise exception 'duplicate: email';
  end if;

  insert into public.entities (org_id, name, short_name, support_name, support_email, support_phone,
      monitoring_basis_confirmed_on, monitoring_basis_confirmed_by)
    values (app.new_org_id(), trim(typed ->> 'name'), trim(typed ->> 'short_name'),
      trim(concat_ws(' ', trim(typed ->> 'first_name'), trim(typed ->> 'last_name'))), new_email, typed ->> 'phone',
      confirmed_on, trim(typed ->> 'basis_confirmed_by'))
    returning id into customer;
  perform app.create_default_roles(customer);
  insert into public.locations (entity_id, name, short_name)
    values (customer, trim(typed ->> 'location'), left(trim(typed ->> 'location'), 12)) returning id into place;
  insert into public.areas (entity_id, location_id, name)
    values (customer, place, trim(typed ->> 'area')) returning id into inside;
  insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id,
      is_monitored, has_work_login)
    select customer, app.new_user_number(), trim(typed ->> 'first_name'), trim(coalesce(typed ->> 'last_name', '')), r.id,
      place, inside, false, plan.plan <> 'monitoring'
    from public.roles r where r.entity_id = customer and r.base = 'super_admin'
    returning id into person;
  insert into public.user_logins (entity_id, user_id, username, email)
    values (customer, person, app.free_username(new_email), new_email);
  insert into public.subscriptions (entity_id, plan, device_seats, shared_seats, work_seats, price, device_price, shared_price,
      work_price, discount_percent, currency, term_start, term_end)
    values (customer, plan.plan, plan.device_seats, plan.shared_seats, plan.work_seats, plan.price, plan.device_price,
      plan.shared_price, plan.work_price, plan.discount_percent, plan.currency, starts_on,
      (starts_on + make_interval(months => months))::date - 1);
  perform app.create_invitation(person, link_hash, null);
  perform app.write_both_audits(session, customer, 'Customer created', null, null, app.term_details(app.current_term(customer)));
  return app.keep_answer(request_id, jsonb_build_object('id', customer, 'email', new_email,
    'first_name', trim(typed ->> 'first_name'), 'company', trim(typed ->> 'name'),
    'below_lowest', app.below_lowest(plan), 'repeated', false));
exception
  when unique_violation then
    -- The same email or username, saved by someone else at this very moment.
    raise exception 'duplicate: email';
end $function$;

create or replace function public.customer_update_plan(session_hash text, request_id uuid, customer uuid, typed jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  before constant jsonb := app.answered_before(request_id);
  company constant public.entities := app.held_customer(customer);
  now_or_next constant public.subscriptions := app.current_term(company.id);
  was public.subscriptions;
  changed public.subscriptions;
  plan public.subscriptions;
begin
  if before is not null then
    return before;
  end if;
  if now_or_next.id is null then
    raise exception 'not_found';
  end if;
  -- A term that was renewed early changes too, or the old plan would come back with it.
  for was in
    select * from public.subscriptions where entity_id = company.id and status = 'active'
      and term_start >= now_or_next.term_start order by term_start
  loop
    plan := app.plan_from(typed, app.is_yearly(was.term_start, was.term_end));
    update public.subscriptions set plan = plan.plan, device_seats = plan.device_seats, shared_seats = plan.shared_seats,
      work_seats = plan.work_seats, price = plan.price, device_price = plan.device_price, shared_price = plan.shared_price,
      work_price = plan.work_price,
      discount_percent = plan.discount_percent
      where id = was.id returning * into changed;
    perform app.write_both_audits(
      session, company.id, 'Plan changed', null, app.term_details(was), app.term_details(changed));
  end loop;
  return app.keep_answer(request_id, jsonb_build_object('below_lowest', app.below_lowest(plan)));
end $function$;

create or replace function public.customer_renew(session_hash text, request_id uuid, customer uuid, months integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  before constant jsonb := app.answered_before(request_id);
  company constant public.entities := app.held_customer(customer);
  last_one public.subscriptions;
  next_one public.subscriptions;
  discount numeric;
begin
  if before is not null then
    return before;
  end if;
  perform app.need(months between 1 and 60, 'months');
  select * into last_one from public.subscriptions where entity_id = company.id and status = 'active'
    order by term_start desc limit 1;
  if last_one.id is null then
    raise exception 'not_found';
  end if;
  -- The prices stay as they were agreed. The yearly discount follows the length of the new term.
  discount := case
    when last_one.price = 'custom' or months < 12 then 0
    when app.is_yearly(last_one.term_start, last_one.term_end) then last_one.discount_percent
    else (select yearly_discount_percent from public.platform_settings) end;
  insert into public.subscriptions (entity_id, plan, device_seats, shared_seats, work_seats, price, device_price, shared_price,
      work_price, discount_percent, currency, term_start, term_end)
    values (company.id, last_one.plan, last_one.device_seats, last_one.shared_seats, last_one.work_seats, last_one.price,
      last_one.device_price, last_one.shared_price, last_one.work_price, discount, last_one.currency, last_one.term_end + 1,
      (last_one.term_end + 1 + make_interval(months => months))::date - 1)
    returning * into next_one;
  perform app.write_both_audits(session, company.id, 'Subscription renewed', null, null, app.term_details(next_one));
  return app.keep_answer(request_id, jsonb_build_object('term_end', next_one.term_end));
end $function$;

create or replace function public.prices_save(session_hash text, typed jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  was constant public.platform_settings := (select s from public.platform_settings s for update);
  field text;
begin
  foreach field in array array['device_list_price', 'shared_list_price', 'work_list_price', 'device_lowest_price', 'shared_lowest_price',
    'work_lowest_price']
  loop
    -- Empty is an answer. Not sent is a page from before that price, which must not empty it.
    perform app.need(typed ? field and coalesce(typed ->> field, '0') ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$', field);
  end loop;
  perform app.need(typed ->> 'yearly_discount_percent' ~ '^[0-9]{1,3}(\.[0-9]{1,2})?$'
    and (typed ->> 'yearly_discount_percent')::numeric <= 100, 'yearly_discount_percent');
  perform app.need(char_length(trim(typed ->> 'support_name')) between 2 and 120, 'support_name');
  perform app.need(trim(typed ->> 'support_email') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$', 'support_email');
  update public.platform_settings set
    device_list_price = (typed ->> 'device_list_price')::numeric, shared_list_price = (typed ->> 'shared_list_price')::numeric,
    work_list_price = (typed ->> 'work_list_price')::numeric,
    device_lowest_price = (typed ->> 'device_lowest_price')::numeric, shared_lowest_price = (typed ->> 'shared_lowest_price')::numeric,
    work_lowest_price = (typed ->> 'work_lowest_price')::numeric,
    yearly_discount_percent = (typed ->> 'yearly_discount_percent')::numeric,
    support_name = trim(typed ->> 'support_name'), support_email = lower(trim(typed ->> 'support_email'))
  where only_row;
  perform app.write_platform_audit(session.admin_id, 'Prices and support contact changed', null, null,
    to_jsonb(was) - '{only_row,updated_at}'::text[],
    (select to_jsonb(s) - '{only_row,updated_at}'::text[] from public.platform_settings s), host(session.ip), session.device);
end $function$;

create or replace function public.console_customer(session_hash text, customer uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  return (
    select jsonb_build_object('id', e.id, 'name', e.name, 'org_id', e.org_id, 'status', e.status, 'is_demo', e.is_demo,
      'locked_at', e.locked_at, 'basis_confirmed_on', e.monitoring_basis_confirmed_on,
      'owner_joined', not exists (
        select from public.users u join public.roles r on r.id = u.role_id
        where u.entity_id = e.id and r.base = 'super_admin' and u.status = 'invited'),
      'term', (select to_jsonb(t) - '{entity_id,created_at,updated_at}'::text[] || jsonb_build_object('shared_price', app.shared_price(t))
        from app.current_term(e.id) t),
      'in_use', app.seats_in_use(e.id),
      'terms', (
        select coalesce(jsonb_agg(app.term_details(s) || jsonb_build_object('currency', s.currency) order by s.term_start desc), '[]')
        from public.subscriptions s where s.entity_id = e.id),
      'payments', (
        select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'number', p.invoice_number, 'amount', p.amount,
          'currency', p.currency, 'due_on', p.due_on, 'covers_until', p.covers_until, 'paid_on', p.paid_on, 'reference', p.reference,
          'status', p.status, 'overdue', p.status = 'due' and p.due_on < app.today(), 'plan', s.plan)
          order by p.due_on desc, p.created_at desc), '[]')
        from public.payments p join public.subscriptions s on s.id = p.subscription_id where p.entity_id = e.id))
    from public.entities e where e.id = customer);
end $function$;

create or replace function public.console_usage(session_hash text, page integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  return (
    with counted as (
      select e.id, e.name, coalesce(term.device_seats, 0) as device_seats, coalesce(term.shared_seats, 0) as shared_seats,
        coalesce(term.work_seats, 0) as work_seats,
        (select count(*) from public.users u
          where u.entity_id = e.id and u.has_work_login and u.status in ('invited', 'active')) as work_used,
        (select count(*) from public.devices p where p.entity_id = e.id and p.seat_state = 'ok') as devices_used,
        (select least(count(*), coalesce(term.shared_seats, 0)) from public.devices p
          where p.entity_id = e.id and p.seat_state = 'ok' and p.device_use = 'shared') as shared_seats_used,
        (select count(*) from public.devices p where p.entity_id = e.id and p.seat_state = 'ok'
          and p.last_seen_at > now() - interval '1 day') as devices_reporting,
        (select coalesce(jsonb_agg(jsonb_build_object('version', v.program_version, 'devices', v.devices)
            order by v.program_version), '[]')
          from (select p.program_version, count(*) as devices from public.devices p
            where p.entity_id = e.id and p.seat_state = 'ok' group by p.program_version) v) as versions,
        (select u.storage_bytes from public.usage_events u where u.entity_id = e.id order by u.day desc limit 1)
          as storage_bytes,
        (select sum(m.live_view_minutes) from public.usage_events m
          where m.entity_id = e.id and m.day >= date_trunc('month', app.today())) as live_view_minutes
      from public.entities e
      left join lateral app.current_term(e.id) term on true
      where e.id in (select app.counted_customers()) and e.status <> 'cancelled'
    ), one_page as (
      select * from counted order by name, id limit 50 offset (greatest(page, 1) - 1) * 50
    )
    select jsonb_build_object(
      'total', (select count(*) from counted),
      'totals', (
        select jsonb_build_object('customers', count(*), 'device_seats', coalesce(sum(device_seats), 0),
          'shared_seats', coalesce(sum(shared_seats), 0), 'devices_used', coalesce(sum(devices_used), 0),
          'shared_seats_used', coalesce(sum(shared_seats_used), 0), 'work_seats', coalesce(sum(work_seats), 0), 'work_used', coalesce(sum(work_used), 0),
          'devices_reporting', coalesce(sum(devices_reporting), 0), 'storage_bytes', sum(storage_bytes),
          'live_view_minutes', sum(live_view_minutes)) from counted),
      'rows', (select coalesce(jsonb_agg(to_jsonb(p) - 'id' order by p.name, p.id), '[]') from one_page p)));
end $function$;

create or replace function public.console_seat_requests(session_hash text, page integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  return jsonb_build_object('total', (select count(*) from public.seat_requests), 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'customer_id', e.id, 'customer', e.name,
      'device_seats', r.device_seats, 'shared_seats', r.shared_seats, 'work_seats', r.work_seats,
      'paid_device_seats', term.device_seats, 'paid_shared_seats', term.shared_seats, 'paid_work_seats', term.work_seats,
      'state', r.state, 'asked_at', r.created_at, 'decided_at', r.decided_at)
      order by r.state = 'waiting' desc, r.created_at desc, r.id), '[]')
    from (select * from public.seat_requests order by state = 'waiting' desc, created_at desc, id
      limit 50 offset (greatest(page, 1) - 1) * 50) r
    join public.entities e on e.id = r.entity_id
    left join lateral app.current_term(e.id) term on true));
end $function$;

create or replace function public.seats_decide(session_hash text, request uuid, approve boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  company constant public.entities := app.held_customer((select entity_id from public.seat_requests where id = request));
  asked public.seat_requests;
begin
  perform app.need(approve is not null, 'approve');
  update public.seat_requests set state = case when approve then 'approved' else 'declined' end, decided_at = now()
    where id = request and state = 'waiting' returning * into asked;
  if asked.id is null then
    if (select r.state = case when approve then 'approved' else 'declined' end from public.seat_requests r where r.id = request) then
      return;
    end if;
    raise exception 'in_use';
  end if;
  if approve then
    -- A plan that lost a part since the request gets no seats for it.
    update public.subscriptions s set
      device_seats = case when s.plan <> 'work' then least(s.device_seats + asked.device_seats, 100000) else 0 end,
      shared_seats = case when s.plan <> 'work' then least(s.shared_seats + asked.shared_seats, 100000) else 0 end,
      work_seats = case when s.plan <> 'monitoring' then least(s.work_seats + asked.work_seats, 100000) else 0 end
      where s.entity_id = company.id and s.status = 'active'
        and s.term_start >= (app.current_term(company.id)).term_start;
  end if;
  perform app.write_both_audits(session, company.id, case when approve then 'Seats approved' else 'Seats declined' end,
    app.request_words(asked));
  perform app.email_super_admins(company.id, case when approve then 'seats_approved' else 'seats_declined' end,
    jsonb_build_object('number', asked.number, 'device_seats', asked.device_seats, 'shared_seats', asked.shared_seats,
      'work_seats', asked.work_seats));
end $function$;

create or replace function public.subscription()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  term public.subscriptions;
begin
  if customer is null or not app.can('subscription.view') then
    raise exception 'forbidden';
  end if;
  term := app.current_term(customer);
  if term.id is null then
    return null;
  end if;
  return jsonb_build_object('plan', term.plan, 'currency', term.currency, 'discount_percent', term.discount_percent,
    'device_seats', term.device_seats, 'device_price', term.device_price, 'shared_seats', term.shared_seats,
    'shared_price', app.shared_price(term), 'work_seats', term.work_seats, 'work_price', term.work_price,
    'monthly_total', round((term.device_seats * term.device_price + term.shared_seats * app.shared_price(term)
      + term.work_seats * term.work_price) * (100 - term.discount_percent) / 100, 2),
    'work_used', app.work_seats_used(customer),
    'paid_until', (select max(p.covers_until) from public.payments p where p.entity_id = customer and p.status = 'paid'),
    'overdue', (app.late_invoice_of(customer)).id is not null,
    'requests', (
      select coalesce(jsonb_agg(jsonb_build_object('number', r.number, 'at', r.created_at,
        'by', concat_ws(' ', u.first_name, u.last_name), 'device_seats', r.device_seats, 'shared_seats', r.shared_seats,
        'work_seats', r.work_seats, 'state', r.state) order by r.sequence desc), '[]')
      from (select * from public.seat_requests where entity_id = customer order by sequence desc limit 50) r
      join public.users u on u.id = r.requested_by)) || app.seats_in_use(customer)
    || case when term.plan = 'work' then '{"devices_waiting": 0, "shared_waiting": 0}' else '{}'::jsonb end;
end $function$;

create function public.seats_request(request_id uuid, device_seats integer, work_seats integer, shared_seats integer DEFAULT 0)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  term public.subscriptions;
  asked public.seat_requests;
begin
  if customer is null or not app.can('subscription.manage') then
    raise exception 'forbidden';
  end if;
  perform app.need(request_id is not null, 'request');
  perform app.hold_seats(customer);
  select * into asked from public.seat_requests r
    where r.entity_id = customer and r.id = request_id;
  if asked.id is not null then
    return asked.number;
  end if;
  term := app.current_term(customer);
  perform app.need(term.id is not null and device_seats between 0 and 10000 and (device_seats = 0 or term.plan <> 'work'),
    'device_seats');
  perform app.need(shared_seats between 0 and 10000 and (shared_seats = 0 or term.plan <> 'work'), 'shared_seats');
  perform app.need(work_seats between 0 and 10000 and (work_seats = 0 or term.plan <> 'monitoring'), 'work_seats');
  perform app.need(device_seats + shared_seats + work_seats > 0, 'device_seats');
  if (select count(*) >= 5 from public.seat_requests r where r.entity_id = customer and r.state = 'waiting') then
    raise exception 'limit_reached';
  end if;
  insert into public.seat_requests (id, entity_id, sequence, requested_by, device_seats, shared_seats, work_seats)
    values (request_id, customer, app.next_number(customer, 'seat_request'), app.my_user_id(),
      seats_request.device_seats, seats_request.shared_seats, seats_request.work_seats)
    returning * into asked;
  perform app.write_audit(customer, app.my_user_id(), 'Seats requested', 'seat_request', asked.id, null, null,
    app.request_words(asked));
  perform app.email_product_admins('seats_requested', jsonb_build_object('number', asked.number,
    'company', (select name from public.entities where id = customer), 'device_seats', asked.device_seats,
    'shared_seats', asked.shared_seats, 'work_seats', asked.work_seats));
  return asked.number;
end $function$;

revoke all on function public.seats_request(uuid, integer, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.seats_request(uuid, integer, integer, integer) to authenticated;
