-- Who owns a device and which of its Windows accounts are monitored are two questions now (docs/decision-log.md,
-- 25 December 2026). Until today "Employee-owned" answered both.
--
-- `private_accounts` says that a company's device has private accounts too, and `only_selected` follows from that and from the
-- owner. So an employee's own device can never have all its accounts monitored, whatever writes to the table. Nothing that is
-- stored changes: a company's device goes on with all its accounts, and an employee's with the selected ones.

set local lock_timeout = '20s';

-- The site and the devices go on meanwhile. These tables are taken in one moment, or none, so that nobody waits in a circle.
do $$
begin
  for turn in 1..600 loop
    begin
      lock table public.devices, public.device_assignments in access exclusive mode nowait;
      return;
    exception when lock_not_available then
      perform pg_sleep(0.1);
    end;
  end loop;
  raise exception 'The tables were busy for a minute';
end $$;

alter table public.devices
  add column private_accounts boolean not null default false,
  add constraint devices_private_accounts_check
    check (not private_accounts or coalesce(ownership = 'company' and device_use <> 'shared', false)),
  add column only_selected boolean not null generated always as (private_accounts or coalesce(ownership = 'employee', false)) stored,
  add column tells_owner boolean not null default false;
comment on column public.devices.tells_owner is 'The program said at its last check-in that its notice can tell whose device it is.';
comment on column public.devices.private_accounts is 'An Admin said that this company''s device may be used privately, so only its selected Windows accounts are monitored.';
comment on column public.devices.only_selected is 'Only the selected Windows accounts are monitored. Every other one is private: nothing of it is recorded, not even its name, and nothing of the device as a whole.';

-- The same for each time in its history, because what arrives late is judged by the set-up of its own moment.
alter table public.device_assignments
  add column private_accounts boolean not null default false,
  add constraint device_assignments_private_accounts_check
    check (not private_accounts or coalesce(ownership = 'company' and device_use <> 'shared', false)),
  add column only_selected boolean not null generated always as (private_accounts or coalesce(ownership = 'employee', false)) stored;

comment on column public.device_accounts.is_work_account is 'One of the selected accounts of a device on which only those are monitored.';

-- Programs before this one know a device with private accounts only as an employee's own, and their notice would say so of a
-- company's. Newer ones say themselves, at each check-in, that their notice tells the owner. The number of the version is no
-- sign: it counts attempts to release too, so nobody knows beforehand which one a change gets.
create function app.waits_for_update(device public.devices) returns boolean
language sql immutable set search_path = '' as $$
  select device.private_accounts and not device.tells_owner;
$$;

-- Each kind of set-up has a notice of its own, so one that was read before the last change of kind says nothing about this one.
create function app.notices_since(device public.devices) returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce(max(a.ends_at), '-infinity') from public.device_assignments a
    where a.entity_id = device.entity_id and a.device_id = device.id and a.account_id is null and a.ends_at is not null
      and (a.ownership, a.only_selected) is distinct from (device.ownership, device.only_selected);
$$;

drop function public.device_assign(uuid, text, text, uuid, uuid, text[]);

-- `monitored_accounts` is all or selected. Whoever doesn't know what it is now doesn't send it, and then private accounts
-- stay private.
-- `known_accounts` are those that an Admin ticked, and `work_accounts` are names that were typed.
create function public.device_assign(device_id uuid, device_use text, ownership text, person_id uuid, area_id uuid,
  work_accounts text[], monitored_accounts text default null, known_accounts uuid[] default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  device public.devices := app.device_to_manage(device_id);
  was constant jsonb := app.device_set_up(device);
  person public.users;
  place public.areas;
  names text[] := '{}';
  ticked uuid[] := '{}';
  only_these boolean;
begin
  if device_use is null or device_use not in ('personal', 'multi_user', 'shared') then
    raise exception 'invalid' using detail = 'device_use';
  end if;
  if ownership is null or ownership not in ('company', 'employee') then
    raise exception 'invalid' using detail = 'ownership';
  end if;
  only_these := coalesce(monitored_accounts = 'selected', ownership = 'employee' or device.only_selected);
  if monitored_accounts not in ('all', 'selected') or (ownership = 'employee' and not only_these)
    -- A shared device of the company's own is for work alone.
    or (ownership = 'company' and device_use = 'shared' and only_these)
  then
    raise exception 'invalid' using detail = 'monitored_accounts';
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
  if only_these then
    select coalesce(array_agg(distinct lower(trim(typed))), '{}') into names
      from unnest(work_accounts) typed where app.account_name(typed) <> '';
    -- "home\work" and "work" typed together are one account.
    names := array(select n from unnest(names) n where n like '%\\%'
      or not exists (select from unnest(names) longer where longer like '%\\%' and app.account_name(longer) = n));
    ticked := array(select a.id from public.device_accounts a where a.device_id = device.id and case
      when monitored_accounts is null and ownership = 'company' then a.is_work_account else a.id = any (known_accounts) end);
    if cardinality(names) + cardinality(ticked) not between 1 and 20 or exists (select from unnest(names) n where char_length(n) > 120)
      or exists (select from unnest(known_accounts) k where k is null or k <> all (ticked))
      -- Two accounts can have the same short name. Only the Admin knows which one is for work.
      or exists (select from unnest(names) n
        where (select count(*) from public.device_accounts a where a.device_id = device.id and app.is_account(a.name, n)) > 1)
    then
      raise exception 'invalid' using detail = 'work_accounts';
    end if;
  end if;

  update public.devices p set device_use = device_assign.device_use, ownership = device_assign.ownership,
      private_accounts = (device_assign.ownership = 'company' and only_these), person_id = person.id,
      location_id = place.location_id, area_id = place.id, seat_state = app.seat_for(device, device_assign.device_use)
    where p.id = device.id returning * into device;
  if only_these then
    -- Every other account on this device is private. It is forgotten, name and all.
    delete from public.device_accounts a where a.device_id = device.id and a.id <> all (ticked)
      and not exists (select from unnest(names) n where app.is_account(a.name, n));
    insert into public.device_accounts (entity_id, device_id, name)
      select device.entity_id, device.id, n from unnest(names) n
      where not exists (select from public.device_accounts a where a.device_id = device.id and app.is_account(a.name, n));
    names := names || array(select a.name from public.device_accounts a where a.id = any (ticked));
    -- That a notice was read stays on record, without the name of a private account.
    update public.notice_confirmations c set account_name = 'Private account' where c.device_id = device.id and c.account_id is null
      and not exists (select from unnest(names) n where app.is_account(c.account_name, n));
    if was ->> 'monitored_accounts' is distinct from 'selected' then
      -- What was going on by the earlier set-up ends: who watches it, and a rule that waits to hear where the device is.
      perform app.end_live(s.id, 'person') from public.live_view_sessions s
        where s.entity_id = device.entity_id and s.device_id = device.id and s.ended_at is null;
      update public.rule_fires f set place_wanted = false where f.entity_id = device.entity_id and f.device_id = device.id and f.place_wanted;
    end if;
    -- Nor does a failed sign-in keep one.
    update public.failed_signins f set account_name = null where f.entity_id = device.entity_id and f.device_id = device.id
      and not exists (select from unnest(names) n where app.is_account(f.account_name, n));
  else
    delete from public.device_accounts a where a.device_id = device.id and a.fingerprint is null and a.person_id is null;
  end if;
  if ownership = 'employee' then
    -- So is its hardware, except the Windows version (01-prd.md section 5). A company knows what its own device is made of.
    delete from public.device_hardware h where h.device_id = device.id
      and h.id <> (select n.id from public.device_hardware n where n.device_id = device.id order by n.seen_from desc, n.id limit 1);
    update public.device_hardware h set make = null, model = null, processor = null, memory_mb = null, disks = null,
      graphics = null, displays = null where h.device_id = device.id;
  end if;
  update public.device_accounts a set is_work_account = only_these,
      person_id = case when device.device_use = 'multi_user' then a.person_id end
    where a.device_id = device.id
      and (a.is_work_account <> only_these or (a.person_id is not null and device.device_use <> 'multi_user'));

  if was is distinct from app.device_set_up(device) then
    perform app.write_audit(device.entity_id, app.my_user_id(), 'Device set up', 'device', device.id, was, app.device_set_up(device), device.number);
  end if;
  return jsonb_build_object('warning', case when not person.is_monitored then 'not_monitored' end);
end $$;
revoke all on function public.device_assign(uuid, text, text, uuid, uuid, text[], text, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.device_assign(uuid, text, text, uuid, uuid, text[], text, uuid[]) to authenticated;

-- As before, but by the selected accounts and no longer by the owner.

-- As before. A program that can't say in its notice whose computer it is records nothing on one that needs that.
create or replace function app.may_record(device devices)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select device.seat_state = 'ok' and not app.waits_for_update(device) and app.has_bought(device.entity_id, 'monitoring') and not exists (
    select from public.entities e where e.id = device.entity_id and e.locked_at <= now() - interval '15 days');
$function$;

create or replace function app.account_in_use(device devices, account jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  print constant text := account ->> 'fingerprint';
  called constant text := trim(account ->> 'name');
  found_account public.device_accounts;
begin
  if account is null or jsonb_typeof(account) = 'null' or device.seat_state <> 'ok' then
    return null;
  end if;
  if coalesce(print !~ '^[0-9a-f]{64}$', true) or coalesce(char_length(called), 0) not between 1 and 120 then
    raise exception 'invalid';
  end if;
  select * into found_account from public.device_accounts a where a.device_id = device.id
    and (a.fingerprint = print or (a.fingerprint is null and app.is_account(called, a.name)))
    order by a.fingerprint is null limit 1;
  if found_account.id is null then
    if device.only_selected or (select count(*) >= 200 from public.device_accounts a where a.device_id = device.id) then
      return null;
    end if;
    insert into public.device_accounts (entity_id, device_id, name, fingerprint, last_used_at)
      values (device.entity_id, device.id, called, print, now()) returning * into found_account;
    if device.device_use = 'multi_user' then
      perform app.raise_alert(device, 'unmatched_account', now());
    end if;
  elsif found_account.fingerprint is null or found_account.name <> called
    or coalesce(found_account.last_used_at < now() - interval '1 hour', true)
  then
    update public.device_accounts a set fingerprint = print, name = called, last_used_at = now() where a.id = found_account.id;
  end if;
  return found_account.id;
end $function$;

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
        private_accounts = case when p.id = device.id then had.private_accounts else p.private_accounts end,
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
    select a.kind, a.name, array_position(basis.devices, m.device_id)::smallint as k, sum(a.seconds * m.share) as seconds, bool_or(coalesce(w.only_selected, false)) as is_work_account
    from whole, app.apps_of(entry.entity_id, entry.person_id, null, whole.hours) a
    join minutes m on m.minute_at = a.minute_at and m.share > 0
    left join lateral (
      select s.only_selected from public.device_assignments s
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

create or replace function app.credit(device uuid, print text, at timestamp with time zone)
 RETURNS TABLE(person_id uuid, location_id uuid, area_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select who.person_id, w.location_id, w.area_id
  from public.device_assignments w
  left join public.device_accounts a on a.device_id = device and a.fingerprint = print
  left join public.device_assignments m on m.device_id = device and m.account_id = a.id and w.device_use = 'multi_user'
    and m.starts_at <= at and coalesce(m.ends_at > at, true)
  cross join lateral (select coalesce(w.person_id, m.person_id) as person_id) who
  left join public.users u on u.id = who.person_id
  where w.device_id = device and w.account_id is null and w.starts_at <= at and coalesce(w.ends_at > at, true)
    and (not w.only_selected
      or (coalesce(a.is_work_account, false) and (w.device_use <> 'multi_user' or m.person_id is not null)))
    and coalesce(u.is_monitored, true)
    and not exists (select from public.entities e where e.id = w.entity_id and e.locked_at + interval '15 days' <= at);
$function$;

create or replace function app.device_card(p devices, people uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', p.id, 'number', p.number, 'windowsName', p.windows_name,
    'programVersion', p.program_version, 'seat', p.seat_state, 'use', p.device_use, 'ownership', p.ownership, 'onlySelected', p.only_selected,
    'lastSeenAt', p.last_seen_at, 'clockOffsetSeconds', p.clock_offset_seconds,
    'person', (select trim(u.first_name || ' ' || coalesce(u.last_name, '')) from public.users u where u.id = p.person_id),
    'location', (select l.name from public.locations l where l.id = p.location_id),
    'area', (select a.name from public.areas a where a.id = p.area_id),
    'type', p.type, 'system', p.system, 'formSet', p.form,
    -- The wall of live pictures uses this too, and its reader may not have the right to devices.
    'description', case when app.can('devices.view') then p.description end,
    'accountCount', c.all_of_them, 'unmatched', c.unmatched,
    -- Minutes arrive every 5 minutes, so what the last one says holds for 15. It says nothing about someone the reader
    -- doesn't see, or who had the device before.
    'doing', case when p.seat_state <> 'ok' then null
      -- One that waits for its program names no account at all, so that says nothing.
      when p.only_selected and p.signed_in_account_id is null and not app.waits_for_update(p) then 'not_in_account'
      when (select case when (m.person_id is null or m.person_id = any (people))
          and (p.person_id is null or m.person_id = p.person_id) then m.state end
        from public.activity_minutes m where m.entity_id = p.entity_id and m.device_id = p.id
          and m.minute_at >= now() - interval '15 minutes' and m.minute_at <= now()
        order by m.minute_at desc, m.state limit 1) in ('idle', 'locked') then 'idle' end)
  from (select count(*) as all_of_them, count(*) filter (where a.person_id is null) as unmatched
    from public.device_accounts a where p.device_use = 'multi_user' and a.device_id = p.id
      and (a.person_id is null or a.person_id = any (people))) c;
$function$;

create or replace function app.device_changed()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE' then
    if (old.seat_state = 'ok', old.device_use, old.ownership, old.private_accounts, old.person_id, old.area_id)
      is not distinct from (new.seat_state = 'ok', new.device_use, new.ownership, new.private_accounts, new.person_id, new.area_id)
    then
      return null;
    end if;
    perform app.end_assignment(new.id, null);
  end if;
  if new.seat_state = 'ok' then
    insert into public.device_assignments (entity_id, device_id, device_use, ownership, private_accounts, person_id, location_id, area_id)
      values (new.entity_id, new.id, new.device_use, new.ownership, new.private_accounts, new.person_id, new.location_id, new.area_id);
  end if;
  return null;
end $function$;

create or replace function app.device_set_up(device devices)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('use', device.device_use, 'ownership', device.ownership,
    'monitored_accounts', case when device.ownership is not null then case when device.only_selected then 'selected' else 'all' end end, 'person_id', device.person_id, 'area_id', device.area_id,
    'work_accounts', (select jsonb_agg(app.account_name(a.name) order by app.account_name(a.name))
      from public.device_accounts a where a.device_id = device.id and a.is_work_account));
$function$;

create or replace function app.device_settings(device devices)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when not app.may_record(device) then jsonb_build_object('record', false)
    else jsonb_build_object(
      'record', true,
      'idleAfterMinutes', case when not (device.device_use = 'personal' and not device.only_selected and (
          select count(*) from public.device_accounts o where o.device_id = device.id and o.last_used_at > now() - interval '7 days') > 1)
        then e.idle_after_minutes end,
      'company', e.name,
      'noticeVersion', app.notice_of(device),
      'wholePcSignals', not device.only_selected,
      'clipboard', e.clipboard_since is not null,
      'privateMinutes', e.private_limit_minutes,
      'accounts', coalesce((
        select jsonb_agg(jsonb_build_object('name', a.name, 'fingerprint', a.fingerprint)
            || case when device.device_use = 'multi_user' and a.person_id is null then '{"record": false}'
              else app.account_settings(device, coalesce(device.person_id, a.person_id)) end
          order by app.account_name(a.name), a.id)
        from public.device_accounts a
        where a.device_id = device.id and (a.is_work_account or (device.device_use = 'multi_user' and a.person_id is not null))), '[]'),
      'otherAccounts', case when device.only_selected then jsonb_build_object('record', false)
        else app.account_settings(device, device.person_id) end)
      -- Left out where the program knows it by itself, so that nothing changes for those devices.
      || case when device.private_accounts then '{"owner": "company"}' else '{}' end::jsonb end
  from public.entities e where e.id = device.entity_id;
$function$;

create or replace function app.devices_follow_person()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device record;
begin
  if new.status = 'deactivated' and old.status <> 'deactivated' then
    perform app.hold_seats(new.entity_id);
    update public.device_accounts a set person_id = null where a.entity_id = new.entity_id and a.person_id = new.id;
    for device in
      update public.devices p set seat_state = 'unassigned', device_use = null, ownership = null, private_accounts = false, person_id = null
        where p.entity_id = new.entity_id and p.person_id = new.id returning p.id, p.number
    loop
      perform app.write_audit(new.entity_id, app.my_user_id(), 'Device unassigned', 'device', device.id, null, null,
        device.number || ': its person left', 'system');
    end loop;
  elsif new.area_id is distinct from old.area_id then
    update public.devices p set location_id = new.home_location_id, area_id = new.area_id
      where p.entity_id = new.entity_id and p.person_id = new.id;
  end if;
  return null;
end $function$;

create or replace function app.fire_rule(rule rules, device devices, person uuid, at timestamp with time zone, facts jsonb, once text DEFAULT NULL::text, sent uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  fire public.rule_fires;
  alert uuid;
  is_new boolean := false;
  open constant text := app.not_blocked(facts);
begin
  fire.id := gen_random_uuid();
  insert into public.rule_fires (id, entity_id, rule_id, device_id, sent_id, person_id, location_id, area_id, fired_at, for_device, once, what, place_wanted)
    select fire.id, rule.entity_id, rule.id, device.id, coalesce(sent, fire.id), person, device.location_id, device.area_id, at, sent is null, fire_rule.once, facts ->> 'what',
      rule.actions ? 'loc' and not device.only_selected and coalesce(e.location_since <= at, false)
    from public.entities e where e.id = rule.entity_id on conflict do nothing returning * into fire;
  if fire.id is null then
    return;
  end if;
  update public.alerts a set count = a.count + 1 where a.id = (
      select b.id from public.alerts b where b.entity_id = rule.entity_id and b.rule_id = rule.id and b.device_id = device.id
        and b.person_id is not distinct from person and b.state <> 'resolved'
        -- A site that opened after all is news, also right after one that didn't.
        and app.not_blocked(b.detail) is not distinct from open
        and b.fired_at > at - interval '10 minutes' and b.fired_at < at + interval '10 minutes' order by b.fired_at desc limit 1)
    returning a.id into alert;
  if alert is null then
    is_new := true;
    -- What a rule watches for can be a private word, so only its name is said. A site can be named: it is no secret to whoever was on it.
    insert into public.alerts (entity_id, device_id, person_id, type, rule_id, fired_at, detail)
      values (rule.entity_id, device.id, person, 'rule', rule.id, at, jsonb_build_object('rule', rule.name, 'number', rule.number, 'rule_type', rule.type)
        || (rule.trigger - '{what,apps,kinds}'::text[]) || jsonb_strip_nulls(facts))
      returning id into alert;
  end if;
  if alert is null then
    -- Silenced for today.
    delete from public.rule_fires f where f.id = fire.id;
    return;
  end if;
  update public.rule_fires f set alert_id = alert, is_told = is_new
      and (open is not null or app.names_someone(rule) or rule.actions ?| '{push_employee,sms_manager}') where f.id = fire.id;
end $function$;

create or replace function app.fire_rules(device devices, type text, at timestamp with time zone, facts jsonb DEFAULT '{}'::jsonb, kind text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  rule public.rules;
  who record;
begin
  select * into who from app.credit(device.id, app.account_in(device), at);
  -- Nobody is signed in to a selected account, and it is still that person's device.
  if who.location_id is null and device.only_selected then
    who.person_id := device.person_id;
  elsif who.location_id is null then
    return;
  end if;
  for rule in select r.* from app.rules_over(device, who.person_id) r where r.type = fire_rules.type and r.active_since <= at
      and (kind is null or r.trigger -> 'kinds' ? kind) and app.rule_holds(r, device.id, who.person_id, at) loop
    perform app.fire_rule(rule, device, who.person_id, at, jsonb_build_object('part', kind) || facts);
  end loop;
end $function$;

create or replace function app.is_for_device(rule rules, device devices)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case rule.type when 'web' then true when 'word' then true when 'idle' then true when 'hours' then true
    -- As with those logs: nothing about the whole of a device that has private accounts.
    when 'usb' then not device.only_selected
    when 'signin' then not device.only_selected and device.device_use <> 'shared'
    when 'clip' then (select e.clipboard_since is not null from public.entities e where e.id = rule.entity_id)
    else false end;
$function$;

create or replace function app.log_credit(device devices, account text, at timestamp with time zone)
 RETURNS TABLE(person_id uuid, location_id uuid, area_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select c.* from app.credit(device.id, account, at) c
  where at <= now() and at > now() - interval '10 days' and not app.is_private(device.id, device.entity_id, at)
    and exists (select from public.device_assignments w where w.device_id = device.id and w.account_id is null and not w.only_selected
      and w.starts_at <= at and coalesce(w.ends_at > at, true));
$function$;

create or replace function app.note_places(device devices, minutes jsonb, place text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  since constant timestamptz := (select e.location_since from public.entities e where e.id = device.entity_id);
  first_at timestamptz;
  last_at timestamptz;
begin
  if since is null then
    return;
  end if;
  select min(app.moment(m, 'at')), max(app.moment(m, 'at')) into first_at, last_at from jsonb_array_elements(minutes) m;
  -- Two devices of one person that send at the same moment wait for each other.
  perform pg_advisory_xact_lock(hashtextextended('place ' || w.person_id, 0)) from (
    select distinct m.person_id from public.activity_minutes m where m.entity_id = device.entity_id and m.device_id = device.id
      and m.minute_at >= date_trunc('minute', first_at) and m.minute_at <= last_at and m.person_id is not null order by 1) w;
  loop
    insert into public.location_snapshots (entity_id, device_id, person_id, location_id, area_id, happened_at, place)
      select m.entity_id, m.device_id, m.person_id, m.location_id, m.area_id, m.minute_at,
        case when m.minute_at > now() - interval '15 minutes' then nullif(left(trim(place), 120), '') end
      from public.activity_minutes m cross join lateral (select app.zone_of(m.person_id, m.device_id) as zone) z
      where m.entity_id = device.entity_id and m.device_id = device.id and m.state = 'active' and m.minute_at >= since
        and m.minute_at >= date_trunc('minute', first_at) and m.minute_at <= last_at and m.minute_at > now() - interval '10 days'
        and exists (select from public.device_assignments w where w.device_id = device.id and w.account_id is null and not w.only_selected
          and w.starts_at <= m.minute_at and coalesce(w.ends_at > m.minute_at, true))
        and not exists (select from public.location_snapshots s where s.entity_id = device.entity_id
          and s.person_id is not distinct from m.person_id and (m.person_id is not null or s.device_id = device.id)
          and s.happened_at > m.minute_at - interval '4 hours' and s.happened_at < m.minute_at + interval '4 hours'
          and (s.happened_at at time zone z.zone)::date = (m.minute_at at time zone z.zone)::date)
      order by m.minute_at limit 1;
    exit when not found;
  end loop;
end $function$;

create or replace function app.retire_device(device devices)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  update public.device_accounts a set person_id = null where a.device_id = device.id and a.person_id is not null;
  update public.devices p set seat_state = 'unassigned', device_use = null, ownership = null, private_accounts = false, person_id = null, location_id = null,
      area_id = null, signed_in_account_id = null, unsent_since = null, removed_at = coalesce(p.removed_at, now())
    where p.id = device.id;
  -- Or an update would count it as a device that went silent.
  delete from app.rollout_devices c where c.device_id = device.id;
end $function$;

create or replace function app.save_logs(device devices, logs jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  kinds constant text[] := '{usb,scans,clipboard,network,signIns,privateTimes}';
  clipboard_since constant timestamptz := (select e.clipboard_since from public.entities e where e.id = device.entity_id);
  kind text;
  refused uuid[];
  others uuid[];
  tries timestamptz[];
  at timestamptz;
begin
  foreach kind in array kinds loop
    perform app.check_list(coalesce(nullif(logs -> kind, 'null'), '[]'), 500, true);
  end loop;
  if not exists (select from unnest(kinds) k where jsonb_array_length(coalesce(nullif(logs -> k, 'null'), '[]')) > 0) then
    return '{}';
  end if;
  -- A copied key can't fill the database. A device keeps them and tries again later.
  if (select count(*) >= 2000 from (
      select e.created_at, e.happened_at as moment, e.entity_id, e.device_id from public.usb_events e
      union all select e.created_at, e.happened_at, e.entity_id, e.device_id from public.scan_events e
      union all select e.created_at, e.happened_at, e.entity_id, e.device_id from public.clipboard_events e
      union all select e.created_at, e.started_at, e.entity_id, e.device_id from public.network_events e
      union all select e.created_at, e.happened_at, e.entity_id, e.device_id from public.failed_signins e
      union all select e.created_at, e.started_at, e.entity_id, e.device_id from public.private_time e) s
    where s.entity_id = device.entity_id and s.device_id = device.id and s.moment > now() - interval '11 days'
      and s.created_at > now() - interval '1 hour')
  then
    raise exception 'limit_reached';
  end if;
  perform app.save_ends(device, logs);
  -- Private time first: it says what else may stay.
  with began as (
    insert into public.private_time (entity_id, device_id, sent_id, person_id, location_id, area_id, started_at, ended_at)
      select distinct on (v.id) device.entity_id, device.id, v.id, c.person_id, c.location_id, c.area_id, v.at, v.until
      from jsonb_array_elements(coalesce(nullif(logs -> 'privateTimes', 'null'), '[]')) i (item)
      cross join lateral (select (i.item ->> 'id')::uuid as id, app.moment(i.item, 'from') as at, app.end_of(i.item) as until) v
      join lateral app.credit(device.id, i.item ->> 'account', v.at) c on c.location_id is not null
      where v.at <= now() and v.at > now() - interval '10 days' and coalesce(v.until >= v.at, true)
      order by v.id, v.until on conflict do nothing returning sent_id)
  select array_agg((n ->> 'id')::uuid) into refused
    from jsonb_array_elements(coalesce(nullif(logs -> 'privateTimes', 'null'), '[]')) n
    where not exists (select from began b where b.sent_id = (n ->> 'id')::uuid)
      and not exists (select from public.private_time e where e.entity_id = device.entity_id and e.device_id = device.id
        and e.sent_id = (n ->> 'id')::uuid);
  perform app.drop_private_between(device, (select range_agg(tstzrange(t.started_at, t.ended_at)) from public.private_time t
    where t.entity_id = device.entity_id and t.device_id = device.id and t.ended_at > t.started_at
      and t.sent_id in (select (n ->> 'id')::uuid from jsonb_array_elements(coalesce(nullif(logs -> 'privateTimes', 'null'), '[]')) n)));

  with sent as materialized (
    select distinct on (k.kind, v.id) k.kind, v.*, c.*
    from unnest(array_remove(kinds, 'privateTimes')) k (kind)
    cross join lateral jsonb_array_elements(coalesce(nullif(logs -> k.kind, 'null'), '[]')) i (item)
    cross join lateral (select (i.item ->> 'id')::uuid as id, i.item,
      app.moment(i.item, case when k.kind = 'network' then 'from' else 'at' end) as at,
      app.end_of(i.item) as until, coalesce(i.item -> 'image' = 'true', false) as is_image,
      app.short_text(i.item, 'name') as name) v
    left join public.device_assignments w on w.device_id = device.id and w.account_id is null and w.starts_at <= v.at
      and coalesce(w.ends_at > v.at, true)
    left join lateral app.credit(device.id, i.item ->> 'account', v.at) c on v.at <= now() and v.at > now() - interval '10 days'
      and (k.kind = 'clipboard' or not w.only_selected) and not app.is_private(device.id, device.entity_id, v.at)
      and coalesce(v.until >= v.at, true)
      and case k.kind
        when 'usb' then app.short_text(i.item, 'device') is not null and i.item ->> 'event' in ('plugged_in', 'removed')
        when 'scans' then app.short_text(i.item, 'scanner') is not null
        when 'clipboard' then v.at >= clipboard_since and (v.is_image or i.item ->> 'text' ~ '\S')
        when 'network' then case i.item ->> 'kind' when 'drop' then v.until is not null
          when 'wifi' then v.name is not null when 'cable' then v.name is not null end
        when 'signIns' then w.device_use <> 'shared'
        else true end
    order by k.kind, v.id, v.until
  ),
  fits as (select s.*, device.entity_id as customer from sent s where s.location_id is not null),
  usb as (
    insert into public.usb_events (entity_id, device_id, sent_id, person_id, location_id, area_id, happened_at, usb_device, is_plugged_in)
      select f.customer, device.id, f.id, f.person_id, f.location_id, f.area_id, f.at, app.short_text(f.item, 'device'),
        f.item ->> 'event' = 'plugged_in'
      from fits f where f.kind = 'usb' on conflict do nothing),
  scans as (
    insert into public.scan_events (entity_id, device_id, sent_id, person_id, location_id, area_id, happened_at, scanner, app_name, file_name)
      select f.customer, device.id, f.id, f.person_id, f.location_id, f.area_id, f.at, app.short_text(f.item, 'scanner'),
        app.short_text(f.item, 'app'), nullif(left(trim(f.item ->> 'file'), 300), '')
      from fits f where f.kind = 'scans' on conflict do nothing),
  copies as (
    insert into public.clipboard_events (entity_id, device_id, sent_id, person_id, location_id, area_id, happened_at, copied_text)
      select f.customer, device.id, f.id, f.person_id, f.location_id, f.area_id, f.at,
        case when not f.is_image then left(f.item ->> 'text', 1000) end
      from fits f where f.kind = 'clipboard' on conflict do nothing),
  connections as (
    insert into public.network_events (entity_id, device_id, sent_id, person_id, location_id, area_id, started_at, kind, name, ended_at)
      select f.customer, device.id, f.id, f.person_id, f.location_id, f.area_id, f.at, f.item ->> 'kind',
        case when f.item ->> 'kind' <> 'drop' then f.name end, case when f.until is not null then greatest(f.at, app.outside_private(device, f.until)) end
      from fits f where f.kind = 'network' on conflict do nothing),
  wrong as (
    insert into public.failed_signins (entity_id, device_id, sent_id, person_id, location_id, area_id, happened_at, account_name)
      select f.customer, device.id, f.id, f.person_id, f.location_id, f.area_id, f.at,
        -- Private accounts are never named.
        case when not device.only_selected then f.name end
      from fits f where f.kind = 'signIns' on conflict do nothing returning happened_at)
  select (select array_agg(s.id) from sent s where s.location_id is null
      -- One that began too long ago to be new, and whose end has just been saved.
      and not exists (select from public.network_events e where s.kind = 'network' and e.entity_id = device.entity_id
        and e.device_id = device.id and e.sent_id = s.id)),
    (select array_agg(distinct w.happened_at) from wrong w)
    into others, tries;
  foreach at in array coalesce(tries, '{}') loop
    perform app.note_failed_signin(device, at);
  end loop;
  return coalesce(refused, '{}') || coalesce(others, '{}');
end $function$;

create or replace function app.shown_to(device devices, account text, at timestamp with time zone)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select c.person_id from app.credit(device.id, account, at) c where account is not null and c.location_id is not null
    and app.has_my_day(c.person_id) and not (device.device_use = 'personal' and not device.only_selected and exists (
      select from public.device_accounts o where o.device_id = device.id and o.fingerprint <> account and o.last_used_at > at - interval '7 days'));
$function$;

create or replace function app.states_of(customer uuid, people uuid[])
 RETURNS TABLE(person_id uuid, state text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with used as materialized (
    select a.person_id as id, count(distinct p.id) as devices,
      count(distinct p.id) filter (where p.last_seen_at > now() - interval '2 minutes') as online,
      count(distinct p.id) filter (where p.last_seen_at > now() - interval '2 minutes'
        and (not p.only_selected or p.signed_in_account_id is not null or app.waits_for_update(p))) as in_account
    from public.device_assignments a join public.devices p on p.id = a.device_id
    where a.entity_id = customer and a.person_id = any (people) and a.ends_at is null group by a.person_id
  ),
  latest as materialized (
    select l.person_id as id, min(array_position(array['private', 'active', 'idle', 'locked'], l.state)) as place from (
      select distinct on (m.person_id, m.device_id) m.person_id, m.state from public.activity_minutes m
      where m.entity_id = customer and m.person_id = any (people)
        and m.minute_at >= now() - interval '15 minutes' and m.minute_at <= now()
      order by m.person_id, m.device_id, m.minute_at desc) l
    group by l.person_id
  )
  select e.id, case
    when u.id is null then 'no_device'
    when u.online = 0 then 'offline'
    when u.in_account = 0 then 'not_in_account'
    when l.place = 1 then 'private'
    when l.place = 2 then 'working'
    when l.place is not null then 'idle'
    when exists (select from public.activity_minutes m where m.entity_id = customer and m.person_id = e.id
      and m.minute_at >= lower(app.hours_of(e.id, null, app.day_of(e.id, null, now()))) and m.minute_at <= now())
      then 'offline'
    else 'not_started' end
  from unnest(people) e (id) left join used u on u.id = e.id left join latest l on l.id = e.id;
$function$;

create or replace function app.import_row(me users, kind text, cells jsonb, link_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  c constant jsonb := (select coalesce(jsonb_object_agg(k, trim(v)), '{}') from jsonb_each_text(cells) e (k, v));
  name constant text := coalesce(c ->> 'name', '');
  mode constant text := lower(coalesce(c ->> 'mode', ''));
  device_use constant text := case translate(lower(coalesce(c ->> 'use', '')), '- ', '__') when 'one_person' then 'personal' when 'several_people' then 'multi_user'
    else translate(lower(coalesce(c ->> 'use', '')), '- ', '__') end;
  owned_by text := lower(coalesce(c ->> 'ownership', ''));
  accounts text[];
  only_these boolean;
  person uuid;
  numbered uuid;
  device public.devices;
begin
  if kind = 'users' then
    perform app.need(name <> '', 'name');
    return public.user_create(jsonb_build_object('first_name', split_part(name, ' ', 1), 'last_name', trim(substr(name, char_length(split_part(name, ' ', 1)) + 1)),
      'username', c ->> 'username', 'email', c ->> 'email', 'employee_id', c ->> 'employee_id', 'title', c ->> 'title', 'mobile', c ->> 'mobile',
      'mode', mode, 'has_work_login', app.yes_or_no('work_login', coalesce(c ->> 'work_login', '')),
      'role_id', app.only_one('role', array(select r.id from public.roles r where r.entity_id = me.entity_id and lower(r.name) = lower(c ->> 'role') limit 2)),
      'area_id', app.area_named(me.entity_id, coalesce(c ->> 'location', ''), coalesce(c ->> 'area', '')),
      'manager_id', case when coalesce(c ->> 'manager', '') <> '' then app.person_named(me.entity_id, 'manager', c ->> 'manager') end,
      'team_ids', (select coalesce(jsonb_agg(app.only_one('teams', array(select t.id from public.teams t where t.entity_id = me.entity_id
          and lower(t.name) = lower(trim(n)) limit 2))), '[]')
        from regexp_split_to_table(coalesce(c ->> 'teams', ''), '[;,]') n where trim(n) <> '')), link_hash);
  elsif kind = 'devices' then
    perform app.need(name <> '', 'name');
    perform app.need(device_use in ('personal', 'multi_user', 'shared'), 'use');
    perform app.need(owned_by in ('', 'company', 'employee'), 'ownership');
    if coalesce(c ->> 'person', '') <> '' then
      person := app.person_named(me.entity_id, 'person', c ->> 'person');
    end if;
    perform app.need(person is not null or device_use <> 'personal', 'person');
    numbered := app.device_numbered(me.entity_id, name);
    select p.* into device from public.devices p where p.id = app.only_one('name', array(select q.id from public.devices q
      where q.entity_id = me.entity_id and q.removed_at is null and (q.id = numbered or lower(q.windows_name) = lower(name)) limit 2));
    -- An empty cell changes nothing: an employee's own device stays theirs, and private accounts stay private.
    owned_by := coalesce(nullif(owned_by, ''), device.ownership, 'company');
    accounts := array(select trim(n) from regexp_split_to_table(coalesce(c ->> 'work_accounts', ''), '[;,]') n where trim(n) <> '');
    -- A shared device of the company has all of them monitored. A file says so neither by naming some, nor without a word of it.
    perform app.need(owned_by = 'employee' or device_use <> 'shared' or cardinality(accounts) = 0, 'work_accounts');
    perform app.need(owned_by = 'employee' or device_use <> 'shared' or not coalesce(device.only_selected, false), 'use');
    -- Who names accounts means only those. All of them again is said on the device's own page.
    only_these := owned_by = 'employee' or (device_use <> 'shared' and (cardinality(accounts) > 0 or device.only_selected));
    if cardinality(accounts) = 0 and only_these then
      accounts := array(select a.name from public.device_accounts a where a.device_id = device.id and a.is_work_account);
    end if;
    perform public.device_assign(device.id, device_use, owned_by, person,
      case when device_use <> 'personal' then app.area_named(me.entity_id, coalesce(c ->> 'location', ''), coalesce(c ->> 'area', '')) end, accounts,
      case when only_these then 'selected' else 'all' end);
    return null;
  end if;
  if coalesce(c ->> 'assignee', '') <> '' then
    person := app.person_named(me.entity_id, 'assignee', c ->> 'assignee');
  end if;
  perform app.need(coalesce(c ->> 'estimate', '') ~ '^([0-9]{1,5}([.][0-9]{1,2})?)?$', 'estimate');
  return jsonb_build_object('code', public.task_save(gen_random_uuid(), jsonb_build_object('title', c ->> 'title', 'assignee_id', person,
    'due_on', nullif(c ->> 'due', ''), 'estimate_min', round(nullif(c ->> 'estimate', '')::numeric * 60)::int::text,
    'project_id', app.only_one('project', array(select p.id from public.projects p where p.entity_id = me.entity_id and p.archived_at is null
      and lower(p.code) = lower(c ->> 'project') and p.id in (select app.project_ids_seen_by(me.id))))), true));
end $function$;

drop function public.device_check_in(text, integer, text, timestamp with time zone, jsonb, timestamp with time zone);
create function public.device_check_in(device_key text, settings_version integer, program_version text, device_clock timestamp with time zone, account jsonb DEFAULT NULL::jsonb, unsent_since timestamp with time zone DEFAULT NULL::timestamp with time zone, tells_owner boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device public.devices := app.device_of_key(device_key);
  account_now uuid;
  settings_now jsonb;
  commands jsonb;
  timer jsonb := '{}';
begin
  if device_clock is null or coalesce(char_length(trim(program_version)), 0) not between 1 and 40 then
    raise exception 'invalid';
  end if;
  -- What may be recorded can depend on the program, so on the one that asks now.
  device.program_version := trim(device_check_in.program_version);
  device.tells_owner := coalesce(device_check_in.tells_owner, false);
  account_now := app.account_in_use(device, case when app.may_record(device) then account end);
  settings_now := app.device_settings(device);
  update public.devices p set
    last_seen_at = now(),
    program_version = trim(device_check_in.program_version),
    tells_owner = coalesce(device_check_in.tells_owner, false),
    -- A clock can be thousands of years wrong. Ten years either way says enough.
    clock_offset_seconds = greatest(-315360000, least(315360000, extract(epoch from device_clock - clock_timestamp())))::int,
    unsent_since = case when device_check_in.unsent_since is not null then
      greatest(least(device_check_in.unsent_since, now()), now() - interval '30 days') end,
    signed_in_account_id = account_now,
    settings = settings_now,
    settings_version = p.settings_version + (settings_now is distinct from p.settings)::int
    where p.id = device.id
    returning * into device;
  -- Once an hour is enough to tell which keys are in use.
  update public.device_keys k set last_used_at = now()
    where k.device_id = device.id and k.cancelled_at is null and coalesce(k.last_used_at < now() - interval '1 hour', true);
  commands := app.commands_for(device);
  if jsonb_path_exists(settings_now, '$.**.noTimer') then
    timer := jsonb_build_object('timer_running', app.timer_runs(coalesce(device.person_id,
      (select a.person_id from public.device_accounts a where a.id = account_now))));
  end if;
  return jsonb_build_object(
    'server_time', clock_timestamp(),
    'wake_channel', app.wake_channel(device.id),
    'settings', case when device_check_in.settings_version is distinct from device.settings_version then
      jsonb_build_object('version', device.settings_version) || settings_now end)
    || case when commands = '[]' then '{}' else jsonb_build_object('commands', commands) end || timer;
end $function$;
revoke all on function public.device_check_in(text, integer, text, timestamp with time zone, jsonb, timestamp with time zone, boolean) from public, anon, authenticated, service_role;
grant execute on function public.device_check_in(text, integer, text, timestamp with time zone, jsonb, timestamp with time zone, boolean) to anon;

create or replace function public.device_page(device_number text, today timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  mine constant uuid[] := app.my_device_ids();
  people constant uuid[] := app.my_person_ids();
  device public.devices;
begin
  if not (app.can('monitoring.view') and app.can('devices.view')) then
    raise exception 'forbidden';
  end if;
  select * into device from public.devices p
    where p.entity_id = app.my_entity_id() and p.id = app.device_numbered(p.entity_id, device_number) and p.id = any (mine);
  if device.id is null then
    return null;
  end if;
  return app.device_card(device, people) || jsonb_build_object(
    'deviceNumber', (select d.number from app.machines d where d.id = device.machine_id), 'joinedAt', device.created_at, 'removedAt', device.removed_at,
    'keyCancelled', device.removed_at is not null and not exists (select from public.uninstall_requests r
      where r.entity_id = device.entity_id and r.device_id = device.id and r.state = 'removed')
      and exists (select from public.device_keys k where k.device_id = device.id and k.cancelled_by is not null),
    -- It joined again, so it goes on under another number, if the reader sees that.
    'isNow', case when device.removed_at is not null then (select o.number from public.devices o where o.entity_id = device.entity_id
      and o.machine_id = device.machine_id and o.sequence > device.sequence and o.id = any (mine) order by o.sequence desc limit 1) end,
    'installedAgain', device.removed_at is not null and exists (select from public.device_keys k where k.device_id = device.id
      and k.cancelled_at is null),
    'maybe', case when device.maybe_machine_id is not null and app.can('devices.manage') then app.maybe_number(device) end,
    'tellsOwner', device.tells_owner, 'unsentSince', device.unsent_since, 'areaId', device.area_id, 'personId', device.person_id,
    'personNumber', (select u.user_number from public.users u where u.id = device.person_id),
    'mode', app.mode_of(device.person_id),
    'personMonitored', (select u.is_monitored from public.users u where u.id = device.person_id),
    'signedIn', (select a.name from public.device_accounts a where a.id = device.signed_in_account_id
      and (a.person_id is null or a.person_id = any (people))),
    'stopsToday', (select count(*) from public.device_events e where e.entity_id = device.entity_id and e.device_id = device.id
      and e.kind = 'tamper' and e.happened_at >= today),
    'noticeAt', (select max(n.confirmed_at) from public.notice_confirmations n where n.entity_id = device.entity_id
      and n.device_id = device.id and n.person_id = device.person_id and n.notice_version >= app.notice_of(device)
      and n.confirmed_at >= app.notices_since(device)),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'work', a.is_work_account,
          'personId', u.id, 'person', trim(u.first_name || ' ' || coalesce(u.last_name, '')), 'mode', app.mode_of(u.id),
          'ownMode', u.mode_override is not null, 'monitored', u.is_monitored, 'inUse', a.id is not distinct from device.signed_in_account_id,
          -- Confirmed by whoever has the account now, or by its user before it was matched.
          'noticeAt', (select max(n.confirmed_at) from public.notice_confirmations n
            where n.entity_id = device.entity_id and n.account_id = a.id and n.notice_version >= app.notice_of(device)
              and n.confirmed_at >= app.notices_since(device)
              and (n.person_id is null or a.person_id is null or n.person_id = a.person_id)))
        order by a.created_at, app.account_name(a.name), a.id), '[]')
      from public.device_accounts a left join public.users u on u.id = a.person_id
      where a.device_id = device.id and (a.person_id is null or a.person_id = any (people))),
    -- On a multi-user device a person's own setting or role's can come first for their account.
    'screenshots', (select jsonb_build_object('level', s.level, 'minutes', s.shot_minutes, 'blur', s.blur, 'off', s.shots_off)
      from app.capture_for(device, device.person_id) s where device.device_use is not null and app.can('capture.view')
        and (device.person_id is null or exists (select from public.users u where u.id = device.person_id and u.is_monitored))),
    'hardware', (select jsonb_build_object('windows', h.windows, 'form', h.form, 'uuid', h.uuid, 'make', h.make, 'model', h.model,
        'processor', h.processor, 'memoryMb', h.memory_mb, 'disks', h.disks, 'graphics', h.graphics,
        'displays', h.displays,
        -- A row with only the Windows version is from when the device was an employee's own. The rest wasn't sent then.
        'changedAt', case when exists (select from public.device_hardware o where o.device_id = device.id and o.id <> h.id
          and num_nonnulls(o.make, o.model, o.processor, o.memory_mb, o.disks, o.graphics, o.displays) > 0)
          then h.seen_from end)
      from public.device_hardware h where h.device_id = device.id order by h.seen_from desc, h.id limit 1));
end $function$;

create or replace function public.devices_page(show text DEFAULT 'all'::text, page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  seen constant uuid[] := app.my_device_ids();
  mine constant uuid[] := array(
    select p.id from public.devices p where p.entity_id = customer and p.id = any (seen) and p.removed_at is null);
  people constant uuid[] := app.my_person_ids();
begin
  if not (app.can('monitoring.view') and app.can('devices.view')) then
    raise exception 'forbidden';
  end if;
  return (
    with found as materialized (
      select p.id, p.location_id, l.name as location,
        row_number() over (order by lower(l.name) nulls first, l.id, p.number collate app.numbered) as place
      from public.devices p left join public.locations l on l.id = p.location_id
      where p.entity_id = customer and p.id = any (mine) and case show
        when 'all' then true
        when 'waiting' then p.seat_state = 'waiting'
        when 'unassigned' then p.seat_state = 'unassigned'
        when 'offline' then p.seat_state <> 'waiting' and (coalesce(p.last_seen_at < now() - interval '2 minutes', true)
          or (p.seat_state = 'ok' and p.only_selected and p.signed_in_account_id is null and not app.waits_for_update(p)))
        else p.device_use = show end
    ),
    shown as (
      select * from found f
      where f.place > (greatest(page, 1)::bigint - 1) * 50 and f.place <= greatest(page, 1)::bigint * 50
    )
    select jsonb_build_object(
      'all', (select count(*) from public.devices p where p.entity_id = customer and p.id = any (mine)),
      'waiting', (select count(*) from public.devices p where p.entity_id = customer and p.id = any (mine)
        and p.seat_state = 'waiting'),
      'found', (select count(*) from found),
      'places', (select coalesce(jsonb_agg(jsonb_build_object('location', t.location, 'count',
            (select count(*) from found f where f.location_id is not distinct from t.location_id), 'devices', t.devices)
          order by t.first), '[]')
        from (select s.location_id, s.location, min(s.place) as first,
            jsonb_agg(app.device_card(p, people) order by s.place) as devices
          from shown s join public.devices p on p.id = s.id group by s.location_id, s.location) t)));
end $function$;

create or replace function public.live_start(devices uuid[], wall boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  company constant public.entities := (select e from public.entities e where e.id = me.entity_id);
  watched public.devices;
  who record;
  live public.live_view_sessions;
  problem text;
  started jsonb := '[]';
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  elsif not coalesce(cardinality(devices) between 1 and case when wall then 4 else 1 end, false) then
    raise exception 'invalid';
  end if;
  -- One start at a time for each customer, so the 26th can't slip in beside the 25th.
  perform pg_advisory_xact_lock(hashtextextended('live ' || me.entity_id, 0));
  for live in select s.* from public.live_view_sessions s
    where s.entity_id = me.entity_id and s.viewer_id = me.id and s.ended_at is null order by s.id
  loop
    perform app.end_live(live.id, 'replaced');
  end loop;
  if not wall then
    if (select count(*) >= 25 from public.live_view_sessions s join app.live_links l on l.session_id = s.id
      where s.entity_id = me.entity_id and s.kind = 'video' and app.is_open(s, l)) then
      raise exception 'limit_reached';
    end if;
  end if;
  for watched in
    select p.* from unnest(devices) with ordinality as asked (id, place)
      join public.devices p on p.entity_id = me.entity_id and p.id = asked.id order by asked.place
  loop
    -- Who is at the device now decides who may watch it.
    select * into who from app.credit(watched.id, app.account_in(watched), now());
    problem := case
      when app.account_in(watched) is null or who.location_id is null or not app.may_record(watched)
        or not (case when who.person_id is null then who.area_id = any (places) else who.person_id = any (people) end) then 'not_found'
      when coalesce(watched.last_seen_at < now() - interval '2 minutes', true) then 'offline'
      when wall and (app.capture_for(watched, who.person_id)).shots_off then 'off' end;
    if problem is not null then
      continue when wall;
      raise exception '%', problem;
    end if;
    insert into public.live_view_sessions (entity_id, device_id, person_id, location_id, area_id, viewer_id, kind, sound)
      values (me.entity_id, watched.id, who.person_id, who.location_id, who.area_id, me.id,
        case when wall then 'wall' else 'video' end,
        -- The sound could be of a private account.
        not wall and company.live_sound and not watched.only_selected)
      returning * into live;
    insert into app.live_links (session_id, is_video) values (live.id, not wall);
    perform app.write_audit(me.entity_id, me.id, 'Live view', 'device', watched.id, null, null,
      format('%s %s', case when wall then 'Watching screenshots of' else 'Started watching' end, watched.number));
    started := started || jsonb_build_object('id', live.id, 'deviceId', watched.id, 'sound', live.sound, 'screens', app.screens_of(watched));
  end loop;
  if started = '[]' then
    raise exception '%', case when wall then 'offline' else 'not_found' end;
  end if;
  return started;
end $function$;

create or replace function public.places_menu()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  areas_seen constant uuid[] := app.my_area_ids();
  devices_seen uuid[];
begin
  if not (app.can('monitoring.view') and app.can('devices.view')) then
    raise exception 'forbidden';
  end if;
  devices_seen := app.my_device_ids();
  return (
    with counted as materialized (
      select p.area_id, count(*) as devices, bool_or(p.seat_state <> 'ok' or coalesce(p.last_seen_at < now() - interval '2 minutes', true)
          or (p.only_selected and p.signed_in_account_id is null)) as some_off
      from public.devices p where p.entity_id = customer and p.id = any (devices_seen) and p.removed_at is null and p.area_id is not null
      group by p.area_id
    ),
    areas as (
      select a.id, a.location_id, a.name, a.created_at, coalesce(c.devices, 0) as devices, coalesce(c.some_off, false) as some_off
      from public.areas a left join counted c on c.area_id = a.id
      where a.entity_id = customer and ((a.is_active and a.id = any (areas_seen)) or c.devices > 0)
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'devices', a.devices, 'areas', a.areas) order by l.created_at, l.name), '[]')
    from public.locations l
    join (select a.location_id, sum(a.devices) as devices, jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'devices', a.devices,
        'some_off', a.some_off) order by a.created_at, a.name) as areas from areas a group by a.location_id) a on a.location_id = l.id
    where l.entity_id = customer and l.is_active);
end $function$;

create or replace function public.rule_preview(type text, trigger jsonb, items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('rules.manage');
  picked constant public.scope_items[] := app.typed_scope(me.entity_id, items);
  people constant uuid[] := app.scope_people(me.entity_id, picked, true);
  devices constant uuid[] := array(select p.id from app.scope_devices(me.entity_id, picked, people) p);
  offline text[];
  checked jsonb;
begin
  -- Half filled in, it has no number yet.
  begin
    checked := app.typed_trigger(rule_preview.type, rule_preview.trigger);
  exception when raise_exception then
    checked := null;
  end;
  offline := array(select p.number from public.devices p where p.id = any (devices) and coalesce(p.last_seen_at < now() - interval '2 minutes', true) order by p.sequence);
  return jsonb_build_object(
    'people', cardinality(people), 'devices', cardinality(devices),
    'background', (select count(*) from unnest(people) u where app.mode_of(u) = 'background'),
    'offline', to_jsonb(offline[1:3]), 'offline_count', cardinality(offline),
    'only_selected', (select count(*) from public.devices p where p.id = any (devices) and p.only_selected),
    'no_manager', (select count(*) from public.users u where u.id = any (people) and not exists (
      select from public.users m where m.id = u.reporting_manager_id and m.status = 'active')),
    'would_have_fired', case when checked is not null then app.would_have_fired(me.entity_id, people, devices, rule_preview.type, checked) end);
end $function$;
