-- What an Admin says of a device in their own words: its number, such as DEV-031, a description, and desktop or laptop
-- (docs/03-screens.md S14). And what kind of device it is.
--
-- Only computers with Windows can join today. The other types and systems stand here so that nothing has to move once there
-- is a program for them. No page offers them before that.

alter table public.devices
  add column type text not null default 'computer' check (type in ('computer', 'mobile_phone')),
  add column system text not null default 'windows' check (system in ('windows', 'mac', 'android', 'ios')),
  -- An Admin's own word, which goes before what the program tells of it. A new message of the program never touches it.
  add column form text check (form in ('desktop', 'laptop')),
  add column description text check (char_length(description) between 1 and 120),
  add constraint devices_system_of_type check ((type = 'computer') = (system in ('windows', 'mac'))),
  add constraint devices_form_of_computers check (form is null or type = 'computer');

-- A company may number its devices itself. The number that each one was given stays until someone changes it, and `sequence`
-- goes on saying in which order they joined. What tells for good which device a record is about is the row and the device ID.
alter table public.devices alter column number drop expression;
alter table public.devices
  -- Given by DayDesk, chosen by a person, or lost: the device has ended, and another one got its number.
  add column number_is text not null default 'given' check (number_is in ('given', 'chosen', 'lost')),
  add constraint devices_lost_number_check check (number_is <> 'lost' or removed_at is not null),
  add constraint devices_number_check check (number ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' and number ~ '[A-Z]'
    -- One that was lost carries "-OLD" after a number of up to 12.
    and char_length(number) <= case when number_is = 'lost' then 20 else 12 end),
  add constraint devices_entity_id_number_key unique (entity_id, number);

create table app.former_device_numbers (
  id bigint generated always as identity primary key,
  entity_id uuid not null references public.entities (id) on delete cascade,
  device_id uuid not null,
  number text not null,
  until_at timestamptz not null default clock_timestamp(),
  foreign key (entity_id, device_id) references public.devices (entity_id, id) on delete cascade
);
comment on table app.former_device_numbers is 'Numbers that a device had before, so that an old link still finds it.';
create index former_device_numbers_of on app.former_device_numbers (entity_id, number, until_at desc);
create index former_device_numbers_device on app.former_device_numbers (device_id);

-- One after the highest that a device has, also one that has ended.
create function app.next_device_number(customer uuid) returns text
language plpgsql stable set search_path = '' as $$
declare
  digits int := coalesce((select max(substr(p.number, 5)::int) from public.devices p
    where p.entity_id = customer and p.number ~ '^DEV-[0-9]{1,6}$'), 0);
  made text;
begin
  loop
    digits := digits + 1;
    made := 'DEV-' || app.padded(digits, 3);
    exit when not exists (select from public.devices p where p.entity_id = customer and p.number = made);
  end loop;
  return made;
end $$;
revoke all on function app.next_device_number(uuid) from public, anon, authenticated, service_role;

-- A number belongs to the device in use. One that has ended gives it up, and goes on as DEV-002-OLD, so that a link to it,
-- a report or its history never shows another device's.
create function app.free_device_number(customer uuid, wanted text) returns void
language plpgsql set search_path = '' as $$
declare
  holder constant uuid := (select p.id from public.devices p where p.entity_id = customer and p.number = wanted and p.removed_at is not null);
  made text := wanted || '-OLD';
  turn int := 1;
begin
  if holder is null then
    return;
  end if;
  while exists (select from public.devices p where p.entity_id = customer and p.number = made) loop
    turn := turn + 1;
    made := wanted || '-OLD' || turn;
  end loop;
  update public.devices p set number = made, number_is = 'lost' where p.id = holder;
end $$;
revoke all on function app.free_device_number(uuid, text) from public, anon, authenticated, service_role;

-- Which number a device had at a time. An export takes hours, and all its folders keep the numbers it began with.
create function app.number_at(device public.devices, at timestamptz) returns text
language sql stable set search_path = '' as $$
  select coalesce((select n.number from app.former_device_numbers n where n.device_id = device.id and n.until_at > at
    order by n.until_at, n.id limit 1), device.number)
$$;
revoke all on function app.number_at(public.devices, timestamptz) from public, anon, authenticated, service_role;

-- Whoever gives a device a number holds this, as a device that joins does. The seats come after it, and never before it.
create function app.hold_numbers(customer uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('join ' || customer, 0));
$$;
revoke all on function app.hold_numbers(uuid) from public, anon, authenticated, service_role;

create function app.number_device() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.number := coalesce(new.number, 'DEV-' || app.padded(new.sequence, 3));
    return new;
  end if;
  insert into app.former_device_numbers (entity_id, device_id, number) values (old.entity_id, old.id, old.number);
  perform app.write_audit(new.entity_id, app.my_user_id(), 'Device name changed', 'device', new.id,
    jsonb_build_object('device_name', old.number), jsonb_build_object('device_name', new.number), old.number || ' → ' || new.number,
    case when app.my_user_id() is null then 'system' else 'screen' end);
  return null;
end $$;
revoke all on function app.number_device() from public, anon, authenticated, service_role;
create trigger number before insert on public.devices for each row execute function app.number_device();
create trigger number_changed after update of number on public.devices for each row
  when (old.number <> new.number) execute function app.number_device();

-- The device that someone means by a number: the one that has it, or else the one that had it last. PC-031 is from before
-- 25 December 2026, when the number was always the turn in which the device joined.
create function app.device_numbered(customer uuid, typed text) returns uuid
language sql stable set search_path = '' as $$
  select f.id from (
    select p.id, 1 as turn, null::timestamptz as until_at from public.devices p where p.entity_id = customer and p.number = upper(trim(typed))
    union all
    select n.device_id, 2, n.until_at from app.former_device_numbers n where n.entity_id = customer and n.number = upper(trim(typed))
    union all
    select p.id, 3, null from public.devices p where p.entity_id = customer
      and p.sequence = (regexp_match(upper(trim(typed)), '^PC-([0-9]{3,9})$'))[1]::int) f
  order by f.turn, f.until_at desc limit 1
$$;
revoke all on function app.device_numbered(uuid, text) from public, anon, authenticated, service_role;

-- DEV-9 before DEV-10.
create collation app.numbered (provider = icu, locale = 'und-u-kn-true');

create function app.device_details(device public.devices) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('description', device.description, 'desktop_or_laptop', device.form)
$$;

create function public.device_describe(device_id uuid, device_number text, description text, form text) returns text
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  device public.devices;
  was jsonb;
begin
  perform app.hold_numbers(app.my_entity_id());
  device := app.device_to_manage(device_id);
  was := app.device_details(device);
  -- Without one it keeps the number it has, which may be another one than when the pop-up was opened.
  device_number := coalesce(upper(trim(device_number)), device.number);
  description := nullif(trim(regexp_replace(coalesce(description, ''), '\s+', ' ', 'g')), '');
  form := nullif(form, '');
  if not coalesce(char_length(device_number) <= 12 and device_number ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' and device_number ~ '[A-Z]', false) then
    raise exception 'invalid' using detail = 'device_number';
  end if;
  if char_length(description) > 120 then
    raise exception 'invalid' using detail = 'description';
  end if;
  if form is not null and (form not in ('desktop', 'laptop') or device.type <> 'computer') then
    raise exception 'invalid' using detail = 'form';
  end if;
  if device_number <> device.number then
    if exists (select from public.devices d where d.entity_id = device.entity_id and d.number = device_number and d.removed_at is null) then
      raise exception 'duplicate' using detail = 'device_number';
    end if;
    perform app.free_device_number(device.entity_id, device_number);
  end if;
  update public.devices d set number = device_number, number_is = case when device_number <> d.number then 'chosen' else d.number_is end,
      description = device_describe.description, form = device_describe.form
    where d.id = device.id returning * into device;
  if was is distinct from app.device_details(device) then
    perform app.write_audit(device.entity_id, app.my_user_id(), 'Device details changed', 'device', device.id, was,
      app.device_details(device), device.number);
  end if;
  return device.number;
end $$;
revoke all on function public.device_describe(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.device_describe(uuid, text, text, text) to authenticated;

-- The list and the page of a device tell them.
create or replace function app.device_card(p public.devices, people uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', p.id, 'number', p.number, 'windowsName', p.windows_name,
    'programVersion', p.program_version, 'seat', p.seat_state, 'use', p.device_use, 'ownership', p.ownership,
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
      when p.ownership = 'employee' and p.signed_in_account_id is null then 'not_in_account'
      when (select case when (m.person_id is null or m.person_id = any (people))
          and (p.person_id is null or m.person_id = p.person_id) then m.state end
        from public.activity_minutes m where m.entity_id = p.entity_id and m.device_id = p.id
          and m.minute_at >= now() - interval '15 minutes' and m.minute_at <= now()
        order by m.minute_at desc, m.state limit 1) in ('idle', 'locked') then 'idle' end)
  from (select count(*) as all_of_them, count(*) filter (where a.person_id is null) as unmatched
    from public.device_accounts a where p.device_use = 'multi_user' and a.device_id = p.id
      and (a.person_id is null or a.person_id = any (people))) c;
$function$;

-- A device is also found by its description, and by a number that it had before.
create or replace function public.search_all(words text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me public.users;
  asked constant text := lower(trim(left(words, 100)));
  digits constant text := replace(asked, ' ', '');
  worker constant boolean := (app.work_person(app.my_user_id())).id is not null;
  is_employee boolean;
  people constant uuid[] := app.my_person_ids();
  -- Who may read usernames in User Master may also find a person by one.
  knows_usernames constant boolean := app.can('masters.view');
  devices uuid[];
  former uuid;
begin
  select u.* into me from public.users u where u.id = app.my_user_id();
  if me.id is null then
    raise exception 'forbidden';
  end if;
  is_employee := (select r.base = 'employee' from public.roles r where r.id = me.role_id);
  if app.can('monitoring.view') and app.can('devices.view') then
    devices := app.my_device_ids();
    former := app.device_numbered(me.entity_id, asked);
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
    'devices', case when devices is not null and not is_employee then (
      select jsonb_build_object('found', count(*), 'listed', coalesce(jsonb_agg(jsonb_build_object('number', f.number,
        'name', f.windows_name, 'place', f.place, 'description', f.description) order by f.turn) filter (where f.turn <= 12), '[]'))
      from (
        select p.number, p.windows_name, p.description, app.area_words(p.area_id) as place, row_number() over (order by p.number collate app.numbered) as turn
        from public.devices p
        where p.entity_id = me.entity_id and p.id = any (devices) and asked <> ''
          and (strpos(lower(concat_ws(' ', p.number, p.windows_name, p.description)), asked) > 0
            or p.id = former
            or (asked like 'pc-%' and strpos('pc-' || app.padded(p.sequence, 3), asked) > 0)
            -- A device ID, or its last digits, with or without its spaces.
            or (digits ~ '^[0-9]{6,16}$' and right((select d.number from app.machines d where d.entity_id = p.entity_id and d.id = p.machine_id), length(digits)) = digits))) f) end,
    'tasks', case when worker then (
      select jsonb_build_object('found', count(*), 'listed', coalesce(jsonb_agg(jsonb_build_object('code', f.code,
        'title', f.title) order by f.turn) filter (where f.turn <= 12), '[]'))
      from (
        select t.code, t.title, row_number() over (order by lower(t.code) <> asked, t.status = 'done', t.code) as turn
        from app.my_live_tasks(me) t
        where asked <> '' and strpos(lower(t.code || ' ' || t.title), asked) > 0) f) end);
end $function$;

-- An Admin's own word for a desktop or laptop goes before the program's, wherever that is told. The network page needs both:
-- nothing of the hardware shows for a time in which the device was an employee's own.
create or replace function app.connections(customer uuid, ids uuid[])
 RETURNS TABLE(id uuid, facts jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select n.id, jsonb_build_object('id', n.id, 'device', p.number, 'device_name', p.windows_name, 'use', w.device_use, 'ownership', w.ownership,
    'form', h.form, 'form_set', p.form, 'make', h.make, 'model', h.model, 'location', l.name, 'area', a.name, 'person', app.full_name(u),
    'kind', n.kind, 'name', n.name, 'at', n.started_at, 'to', n.ended_at, 'state', s.state,
    -- Until when it is counted while it has no end.
    'until', case s.state when 'ended' then n.ended_at when 'on' then now() when 'offline' then greatest(n.started_at, p.last_seen_at) end,
    'time_zone', l.time_zone)
  from public.network_events n join public.devices p on p.id = n.device_id join public.locations l on l.id = n.location_id
  join public.areas a on a.id = n.area_id left join public.users u on u.id = n.person_id
  cross join lateral (select app.connection_state(n, p.last_seen_at, p.removed_at) as state) s
  -- What the device was used as then.
  left join lateral (select w.device_use, w.ownership from public.device_assignments w where w.device_id = p.id and w.entity_id = customer
    and w.account_id is null and w.starts_at <= n.started_at and coalesce(w.ends_at > n.started_at, true) limit 1) w on true
  left join lateral (select h.form, h.make, h.model from public.device_hardware h where h.entity_id = customer and h.device_id = p.id
    order by h.seen_from desc, h.id limit 1) h on true
  where n.entity_id = customer and n.id = any (ids);
$function$;

create or replace function app.report_devices(me public.users, f app.report_filter, skip integer, most integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  return (
    with found as materialized (
      select p.id, row_number() over (order by p.number collate app.numbered) as place from public.devices p
      where p.entity_id = me.entity_id and p.removed_at is null
        and case when p.person_id is not null then p.person_id = any (f.anywhere)
          else p.area_id = any (f.places) or (p.area_id is null and not f.narrowed and app.sees_all(me))
            or exists (select from public.device_accounts a where a.entity_id = me.entity_id and a.device_id = p.id and a.person_id = any (f.anywhere)) end
        and (f.location_id is null or p.location_id = f.location_id) and (f.area_id is null or p.area_id = f.area_id)
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('device', p.number, 'windows_name', p.windows_name,
        'form', coalesce(p.form, h.form), 'use', p.device_use, 'person', app.full_name(u),
        'location', l.name, 'area', a.name, 'seat', p.seat_state, 'version', p.program_version, 'last_seen_at', p.last_seen_at,
        'zone', coalesce(l.time_zone, f.zone), 'windows', coalesce(h.windows, p.windows_version), 'make', h.make, 'model', h.model,
        'processor', h.processor, 'memory_mb', h.memory_mb, 'disks', h.disks, 'description', p.description) order by o.place), '[]')
      from found o join public.devices p on p.id = o.id left join public.users u on u.id = p.person_id
      left join public.locations l on l.id = p.location_id left join public.areas a on a.id = p.area_id
      left join lateral (select h.* from public.device_hardware h where h.entity_id = me.entity_id and h.device_id = p.id order by h.seen_from desc, h.id limit 1) h on true
      where o.place > skip and o.place <= skip + most)));
end $function$;

-- The functions below did the same with the number that the database made. Whoever asks by a number finds the device by
-- its earlier ones too.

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
    'unsentSince', device.unsent_since, 'areaId', device.area_id, 'personId', device.person_id,
    'personNumber', (select u.user_number from public.users u where u.id = device.person_id),
    'mode', app.mode_of(device.person_id),
    'personMonitored', (select u.is_monitored from public.users u where u.id = device.person_id),
    'signedIn', (select a.name from public.device_accounts a where a.id = device.signed_in_account_id
      and (a.person_id is null or a.person_id = any (people))),
    'stopsToday', (select count(*) from public.device_events e where e.entity_id = device.entity_id and e.device_id = device.id
      and e.kind = 'tamper' and e.happened_at >= today),
    'noticeAt', (select max(n.confirmed_at) from public.notice_confirmations n where n.entity_id = device.entity_id
      and n.device_id = device.id and n.person_id = device.person_id and n.notice_version >= app.notice_of(device)),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'work', a.is_work_account,
          'personId', u.id, 'person', trim(u.first_name || ' ' || coalesce(u.last_name, '')), 'mode', app.mode_of(u.id),
          'ownMode', u.mode_override is not null, 'monitored', u.is_monitored, 'inUse', a.id is not distinct from device.signed_in_account_id,
          -- Confirmed by whoever has the account now, or by its user before it was matched.
          'noticeAt', (select max(n.confirmed_at) from public.notice_confirmations n
            where n.entity_id = device.entity_id and n.account_id = a.id and n.notice_version >= app.notice_of(device)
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

create or replace function public.device_history(device_number text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  most constant int := 50;
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  mine constant uuid[] := app.my_device_ids();
  device public.devices;
  same uuid[];
begin
  if not (app.can('monitoring.view') and app.can('devices.view')) then
    raise exception 'forbidden';
  end if;
  select * into device from public.devices p where p.entity_id = customer and p.id = app.device_numbered(customer, device_number) and p.id = any (mine);
  if device.id is null then
    return null;
  end if;
  -- Also those that the reader doesn't see any more, as a device that was removed stands nowhere. Only people whom they see are named.
  same := array(select p.id from public.devices p where p.entity_id = customer and (p.id = device.id or p.machine_id = device.machine_id));
  return (
    with had as (
      select w.id, w.device_id, w.account_id, w.person_id, w.starts_at, w.ends_at,
        lag(w.ends_at) over (partition by w.device_id, w.account_id, w.person_id, w.device_use = 'shared' order by w.starts_at) as before
      from public.device_assignments w
      where w.entity_id = customer and w.device_id = any (same) and case when w.person_id is not null then w.person_id = any (people)
        else w.device_use = 'shared' and w.area_id = any (places) end),
    -- Another Area or owner makes no new line: only another person does, or a time without them.
    grouped as (
      select h.*, count(*) filter (where h.before is distinct from h.starts_at)
        over (partition by h.device_id, h.account_id, h.person_id order by h.starts_at) as spell from had h),
    spells as materialized (
      select g.device_id, g.account_id, g.person_id, min(g.starts_at) as since, nullif(max(coalesce(g.ends_at, 'infinity')), 'infinity') as until,
        row_number() over (order by min(g.starts_at) desc, g.device_id, g.account_id) as place
      from grouped g group by g.device_id, g.account_id, g.person_id, g.spell)
    select jsonb_build_object(
      'joins', (select jsonb_agg(jsonb_build_object('device', p.number, 'name', p.windows_name, 'joined_at', p.created_at,
          'removed_at', p.removed_at, 'last_seen_at', p.last_seen_at) order by p.sequence desc)
        from public.devices p where p.id = any (same) and p.id = any (mine)),
      'since', (select least(min(p.created_at), (select min(s.since) from spells s)) from public.devices p where p.id = any (same)),
      'counted_from', (select min(m.minute_at) from unnest(same) o (id) cross join lateral (
        select m.minute_at from public.activity_minutes m where m.entity_id = customer and m.device_id = o.id
        order by m.minute_at limit 1) m),
      'more', (select count(*) from spells) > most,
      'people', (select coalesce(jsonb_agg(jsonb_build_object('id', s.place, 'device', case when p.id = any (mine) then p.number end,
            'kind', case when s.account_id is not null then 'account' when s.person_id is not null then 'person' else 'shared' end,
            'account', a.name, 'person', app.full_name(u), 'number', case when u.is_monitored then u.user_number end,
            'from', s.since, 'to', s.until, 'active', m.active, 'last', m.last_at) order by s.place), '[]')
        from spells s join public.devices p on p.id = s.device_id left join public.users u on u.id = s.person_id
        left join public.device_accounts a on a.id = s.account_id
        cross join lateral (select count(*) as active, max(m.minute_at) as last_at from public.activity_minutes m
          where m.entity_id = customer and m.device_id = s.device_id and m.minute_at >= s.since and m.minute_at < coalesce(s.until, 'infinity')
            and m.person_id is not distinct from s.person_id and m.state = 'active') m
        where s.place <= most)));
end $function$;

create or replace function public.device_logs(device_number text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  mine constant uuid[] := app.my_device_ids();
  device uuid;
  ids uuid[];
begin
  if not (app.can('monitoring.view') and app.can('devices.view')) then
    raise exception 'forbidden';
  end if;
  select p.id into device from public.devices p where p.entity_id = customer and p.id = app.device_numbered(customer, device_number) and p.id = any (mine);
  if device is null then
    return null;
  end if;
  ids := array(select e.id from public.network_events e where e.entity_id = customer and e.device_id = device and e.started_at > app.kept_from('log')
      and case when e.person_id is null then e.area_id = any (places) else e.person_id = any (people) end
    order by e.started_at desc, e.id limit 10);
  return jsonb_build_object(
    'network', (select coalesce(jsonb_agg(c.facts order by array_position(ids, c.id)), '[]') from app.connections(customer, ids) c),
    'recent', (select coalesce(jsonb_agg(l.facts || jsonb_build_object('kind', l.kind, 'id', l.id, 'at', l.at) order by l.at desc, l.id), '[]')
      from (select * from app.logged('{usb,print,sign_ins}', customer, people, places, 10, device) n order by n.at desc, n.id limit 10) l));
end $function$;

create or replace function public.network_log(page integer DEFAULT 1, show text DEFAULT 'all'::text, from_day date DEFAULT NULL::date, to_day date DEFAULT NULL::date, device_number text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  most constant int := 10000;
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  kinds constant text[] := case show when 'wifi' then '{wifi}' when 'cable' then '{cable}' when 'drop' then '{drop}'
    else '{wifi,cable,drop}' end;
  kept_from constant timestamptz := app.kept_from('log');
  one constant uuid := app.device_numbered(customer, device_number);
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
          and (device_number is null or n.device_id = one) order by n.started_at desc, n.id limit most + 1)
        union all
        (select n.* from public.network_events n where n.entity_id = customer and n.person_id is null and n.area_id = any (places)
          and n.kind = any (kinds) and n.started_at > kept_from and n.started_at < starts_before
          and coalesce(n.ended_at, 'infinity') > ends_after
          and (device_number is null or n.device_id = one) order by n.started_at desc, n.id limit most + 1)) r),
    placed as materialized (
      select r.id, r.started_at from recent r join public.devices p on p.id = r.device_id join public.locations l on l.id = r.location_id
      -- Only where the answer depends on it: it is looked up for each.
      cross join lateral (select case when show = 'now' or (from_day is not null and r.ended_at is null)
        then app.connection_state(r, p.last_seen_at, p.removed_at) end as state) s
      where (show <> 'now' or s.state = 'on')
        and (to_day is null or r.started_at < (to_day + 1)::timestamp at time zone l.time_zone)
        and (from_day is null or from_day::timestamp at time zone l.time_zone < case when r.ended_at is not null then r.ended_at
          when s.state = 'on' then now() when s.state = 'offline' then greatest(r.started_at, p.last_seen_at)
          else (select min(e.started_at) from public.network_events e where e.entity_id = customer and e.device_id = r.device_id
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
            and (device_number is null or n.device_id = one)),
        standing as materialized (
          select r.*, date_trunc('day', now(), l.time_zone) as midnight, app.connection_state(r, p.last_seen_at, p.removed_at) as state
          from recent r join public.devices p on p.id = r.device_id join public.locations l on l.id = r.location_id),
        devices_on as (select s.device_id, bool_or(s.kind = 'cable') as by_cable from standing s where s.state = 'on' and s.kind <> 'drop' group by 1)
      select jsonb_build_object(
        'cable', (select count(*) from devices_on o where o.by_cable), 'wifi', (select count(*) from devices_on o where not o.by_cable),
        'drops', count(*) filter (where s.kind = 'drop'), 'drop_devices', count(distinct s.device_id) filter (where s.kind = 'drop'),
        'drop_seconds', coalesce(sum(extract(epoch from s.ended_at - greatest(s.started_at, s.midnight))) filter (where s.kind = 'drop'), 0)::int,
        'networks', count(distinct s.name) filter (where s.kind <> 'drop'))
      from standing s where s.state = 'on' or s.ended_at > s.midnight or s.started_at >= s.midnight));
end $function$;

create or replace function public.media_export(id uuid, who text, on_day date, hour integer, recordings boolean, format text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('media.export');
  person public.users;
  device public.devices;
  hours tstzrange;
  asked jsonb;
  shots int;
  clips int;
begin
  if not (app.can('monitoring.view') and app.can('screenshots.view') and (recordings is false or app.can('recordings.view'))) then
    raise exception 'forbidden';
  end if;
  perform app.need(media_export.id is not null, 'id');
  perform app.need(on_day is not null, 'on_day');
  perform app.need(coalesce(hour between 0 and 23, true), 'hour');
  perform app.need(coalesce(format in ('zip', 'pdf'), false), 'format');
  select u.* into person from public.users u where u.entity_id = me.entity_id and u.user_number = who and u.id = any (app.my_person_ids());
  if person.id is null then
    select p.* into device from public.devices p where p.entity_id = me.entity_id and p.id = app.device_numbered(me.entity_id, who);
    if device.id is null then
      raise exception 'not_found';
    end if;
  end if;
  hours := app.hours_of(person.id, device.id, on_day);
  asked := jsonb_build_object('person', person.id, 'device', device.id, 'places', case when device.id is not null then to_jsonb(app.my_scope_area_ids()) end,
    'from_at', lower(hours), 'to_at', upper(hours), 'day', on_day, 'hour', hour, 'clips', recordings,
    'zone', coalesce(app.zone_of(person.id, device.id), 'Asia/Kolkata'), 'name', coalesce(app.full_name(person), device.number || ' · ' || device.windows_name));
  perform pg_advisory_xact_lock(hashtextextended('export ' || me.id, 0));
  if exists (select from public.export_jobs j where j.id = media_export.id) then
    return;
  elsif (select count(*) from public.export_jobs j where j.entity_id = me.entity_id and j.asked_by = me.id and j.kind = 'media' and j.state = 'waiting') >= 3 then
    raise exception 'too_many';
  end if;
  shots := (select count(*) from app.media_shots(me.entity_id, asked));
  clips := (select count(*) from app.media_clips(me.entity_id, asked));
  if shots + clips = 0 then
    raise exception 'nothing';
  end if;
  insert into public.export_jobs (id, entity_id, asked_by, kind, report, format, row_count, filters)
    values (media_export.id, me.entity_id, me.id, 'media', 'screenshots', case when recordings then 'zip' else media_export.format end, shots,
      asked || jsonb_build_object('sheet', media_export.format = 'pdf'));
  perform app.write_audit(me.entity_id, me.id, 'Media export', case when device.id is null then 'user' else 'device' end, coalesce(person.id, device.id), null, null,
    format('Exported %s screenshot%s%s of %s (%s%s) as a %s', shots, case when shots <> 1 then 's' end,
      case when recordings then format(' and %s recording%s', clips, case when clips <> 1 then 's' end) end, asked ->> 'name', to_char(on_day, 'FMDD Mon YYYY'),
      case when hour is not null then format(', %s:00–%s:00', lpad(hour::text, 2, '0'), lpad((hour + 1)::text, 2, '0')) end,
      case media_export.format when 'pdf' then 'PDF contact sheet' else 'zip of images' end));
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
          or (p.seat_state = 'ok' and p.ownership = 'employee' and p.signed_in_account_id is null))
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
    -- An empty cell changes nothing: an employee's own device stays theirs, and its private accounts stay private.
    owned_by := coalesce(nullif(owned_by, ''), device.ownership, 'company');
    accounts := array(select trim(n) from regexp_split_to_table(coalesce(c ->> 'work_accounts', ''), '[;,]') n where trim(n) <> '');
    if cardinality(accounts) = 0 and owned_by = 'employee' then
      accounts := array(select a.name from public.device_accounts a where a.device_id = device.id and a.is_work_account);
    end if;
    perform public.device_assign(device.id, device_use, owned_by, person,
      case when device_use <> 'personal' then app.area_named(me.entity_id, coalesce(c ->> 'location', ''), coalesce(c ->> 'area', '')) end, accounts);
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
drop function app.number_now(text);

-- The next number follows the highest that is there, so a company's own order goes on.
create or replace function public.device_enrol(request_id uuid, enrolment_code text, device_name text, windows_version text, program_version text, identity jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer uuid;
  device public.devices;
  told text[];
  like_it record;
  new_key constant text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if request_id is null
    or coalesce(char_length(trim(device_name)), 0) not between 1 and 120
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

  -- One join at a time for each customer, so the same request sent twice at once can't make two devices.
  perform app.hold_numbers(customer);
  select * into device from public.devices p where p.entity_id = customer and p.enrol_request_id = request_id for update;
  if device.id is null then
    -- An installer that fell into the wrong hands can't fill the list without end. The program tries again later.
    if (select count(*) >= 500 from public.devices p
      where p.entity_id = customer and p.created_at > now() - interval '1 hour')
    then
      raise exception 'limit_reached';
    end if;
    insert into public.devices (entity_id, sequence, number, windows_name, windows_version, program_version, enrol_request_id)
      values (customer, app.next_number(customer, 'device'), app.next_device_number(customer), trim(device_name), trim(device_enrol.windows_version),
        trim(device_enrol.program_version), request_id)
      returning * into device;
    perform app.write_audit(customer, null, 'Device joined', 'device', device.id, null, null, device.number, 'system');
    -- Whether it is the company's own device isn't known yet, so its parts are only compared here, and not kept.
    told := app.machine_parts(customer, identity);
    if cardinality(array_remove(told, null)) > 0 then
      perform app.hold_seats(customer);
      -- Putting Windows on it afresh takes longer than this.
      like_it := app.find_machine(customer, told, '{}', now() - interval '10 minutes');
      if like_it.sure is not null then
        perform app.is_machine(device, like_it.sure, null);
      else
        update public.devices p set maybe_machine_id = like_it.maybe,
            machine_id = case when like_it.found = 0 or like_it.maybe is not null then (app.new_machine(customer)).id end
          where p.id = device.id;
      end if;
    end if;
  elsif device.last_seen_at is not null
    or exists (select from public.device_keys k where k.device_id = device.id and k.cancelled_by is not null)
  then
    -- The device already has its key, so this is someone else. Or an Admin cancelled it.
    raise exception 'expired';
  else
    -- The reply was lost. The key in it was never used, so it stops working.
    update public.device_keys k set cancelled_at = now() where k.device_id = device.id and k.cancelled_at is null;
  end if;
  insert into public.device_keys (entity_id, device_id, key_hash) values (customer, device.id, app.fingerprint(new_key));
  return jsonb_build_object('device_key', new_key);
end $function$;

-- The same device, installed again.
create or replace function app.is_machine(device devices, machine uuid, actor uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  was text;
  old public.devices;
begin
  -- An Admin has said that it is the same device, so its new parts count, whatever they were.
  update app.machines d set parts = array(select coalesce(p.told, p.kept) from unnest(n.parts, d.parts) with ordinality p (told, kept, place)
      order by p.place)
    from app.machines n where n.id = device.machine_id and d.id = is_machine.machine;
  update public.devices p set machine_id = is_machine.machine, maybe_machine_id = null where p.id = device.id;
  if device.ownership = 'employee' then
    perform app.forget_machine(is_machine.machine);
  end if;
  -- The device ID that it had for a while was nobody else's, and its parts would be found twice.
  delete from app.machines d where d.id = device.machine_id and d.id <> is_machine.machine
    and not exists (select from public.devices o where o.machine_id = d.id);
  for old in select * from public.devices o where o.entity_id = device.entity_id and o.machine_id = is_machine.machine and o.id <> device.id
    and o.removed_at is null order by o.id
  loop
    -- It will never hear that a removal was approved, so nobody may think that one ran.
    update public.uninstall_requests r set state = 'refused', reason = 'offline', approved_at = null
      where r.entity_id = old.entity_id and r.device_id = old.id and r.state in ('waiting', 'approved');
    perform app.retire_device(old);
    -- Nobody had it after it was last in contact, when DayDesk was still the earlier one.
    update public.device_assignments a set ends_at = old.last_seen_at
      where a.entity_id = old.entity_id and a.device_id = old.id and a.ends_at = now() and a.starts_at < old.last_seen_at;
  end loop;
  -- It gets its number back as well, unless someone chose one for it since, or its earlier one went to another device.
  select * into old from public.devices o where o.entity_id = device.entity_id and o.machine_id = is_machine.machine and o.id <> device.id
    order by o.sequence desc limit 1;
  if old.number_is <> 'lost' and (select p.number_is <> 'chosen' from public.devices p where p.id = device.id) then
    perform app.free_device_number(device.entity_id, old.number);
    update public.devices p set number = old.number, number_is = old.number_is where p.id = device.id returning * into device;
  end if;
  was := (select string_agg(o.number, ', ' order by o.sequence) from public.devices o where o.entity_id = device.entity_id
    and o.machine_id = is_machine.machine and o.id <> device.id);
  if was is not null then
    perform app.write_audit(device.entity_id, actor, 'Device recognised', 'device', device.id, null, null, device.number || ' is the device that was ' || was,
      case when actor is null then 'system' else 'screen' end);
  end if;
end $function$;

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
    -- It had a seat, and gets it back before the later one, which waits if there is none for both.
    update public.devices p set seat_state = case when p.id = device.id then 'ok' when p.seat_state = 'ok' then 'waiting' else p.seat_state end,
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

-- Whatever holds the seats for a device that comes back, or is recognised, holds the numbers before them.
create or replace function app.device_of_key(device_key text)
 RETURNS devices
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  found_device public.devices;
begin
  -- The seats are held before the device, as everywhere. One that comes back may need another number.
  perform app.hold_numbers(k.entity_id), app.hold_seats(k.entity_id) from public.device_keys k join public.devices p on p.id = k.device_id
    where k.key_hash = app.fingerprint(device_key) and k.cancelled_at is null and p.removed_at is not null;
  select p.* into found_device
  from public.device_keys k
  join public.devices p on p.id = k.device_id
  join public.entities e on e.id = p.entity_id
  where k.key_hash = app.fingerprint(device_key) and k.cancelled_at is null and e.status <> 'cancelled'
  for no key update of p;
  if found_device.id is null then
    raise exception 'forbidden';
  end if;
  return case when found_device.removed_at is null then found_device else app.came_back(found_device) end;
end $function$;

create or replace function app.hold_for_machine(device_key text, hardware jsonb)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select app.hold_numbers(p.entity_id), app.hold_seats(p.entity_id) from public.device_keys k join public.devices p on p.id = k.device_id
    left join app.machines d on d.id = p.machine_id
  where k.key_hash = app.fingerprint(device_key) and k.cancelled_at is null and jsonb_typeof(hardware) = 'object'
    and (d.id is null or p.ownership = 'company'
      and app.merged_parts(d.parts, app.machine_parts(p.entity_id, hardware -> 'identity')) is distinct from d.parts);
$function$;

create or replace function public.device_uninstall_done(device_key text, request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device public.devices;
begin
  -- The seats are held before the device, as everywhere.
  perform app.hold_numbers(k.entity_id), app.hold_seats(k.entity_id) from public.device_keys k where k.key_hash = app.fingerprint(device_key);
  device := app.device_of_key(device_key);
  perform app.finish_uninstall(device, request);
  return '{"done": true}';
end $function$;

-- Screenshots of a device open by its earlier numbers too.
create or replace function public.shots_day(who text, on_day date, hour integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  numbered constant uuid := app.device_numbered(customer, who);
  places constant uuid[] := app.my_scope_area_ids();
  choices jsonb;
  chosen jsonb;
  person uuid;
  device public.devices;
  zone text;
  hours tstzrange;
  setting public.capture_settings;
  expired boolean;
  chosen_hour int := shots_day.hour;
  answer jsonb;
begin
  if not (app.can('monitoring.view') and app.can('screenshots.view')) then
    raise exception 'forbidden';
  end if;
  select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'id', c.id) order by c.rank, lower(c.name), c.key) into choices
  from (
    select 1 as rank, u.user_number as key, trim(u.first_name || ' ' || u.last_name) as name, u.id from public.users u
      where u.entity_id = customer and u.id = any (people)
        -- Someone who left isn't in the list, but their own page still leads here.
        and ((u.is_monitored and u.status <> 'deactivated') or u.user_number = who)
    union all
    select 2, p.number, p.number || ' · ' || p.windows_name, p.id from public.devices p
      where p.entity_id = customer and ((p.person_id is null and p.device_use is not null and p.area_id = any (places))
        -- It may have had another use, or stood elsewhere, on that day.
        or exists (select from public.screenshots s where s.entity_id = customer and s.device_id = p.id and s.person_id is null
          and s.taken_at >= on_day - interval '1 day' and s.taken_at < on_day + interval '2 days'
          and s.area_id = any (places)))) c;
  if who is null then
    chosen := choices -> 0;
  else
    select c into chosen from jsonb_array_elements(choices) c where c ->> 'key' = who or (c ->> 'id')::uuid = numbered;
  end if;
  if chosen is null then
    -- Nobody to show, which is not the same as someone who can't be shown.
    return case when who is null then '{"choices": []}'::jsonb end;
  end if;

  select * into device from public.devices p where p.entity_id = customer and p.id = (chosen ->> 'id')::uuid;
  if device.id is null then
    person := (chosen ->> 'id')::uuid;
    -- The settings can differ between a person's devices. The one used last is the one that counts here.
    select * into device from app.devices_of(person) p order by p.last_seen_at desc nulls last, p.number limit 1;
  end if;
  zone := coalesce(app.zone_of(person, case when person is null then device.id end), 'Asia/Kolkata');
  hours := app.hours_of(person, case when person is null then device.id end, on_day);
  setting := app.capture_for(device, person);
  expired := upper(hours) <= (select app.kept_from('screenshot'));

  with shots as materialized (
    select s.*, extract(hour from s.taken_at at time zone zone)::int as hour from (
      select * from public.screenshots a where person is not null and a.entity_id = customer and a.person_id = person
        and a.taken_at >= lower(hours) and a.taken_at < upper(hours)
      union all
      select * from public.screenshots a where person is null and a.entity_id = customer and a.device_id = device.id and a.person_id is null
        and a.area_id = any (places) and a.taken_at >= lower(hours) and a.taken_at < upper(hours)) s
    where s.taken_at > (select app.kept_from('screenshot')) and not app.is_private(s.device_id, customer, s.taken_at)
  ),
  locked_minutes as (
    select m.device_id, m.minute_at, m.minute_at - row_number() over (partition by m.device_id order by m.minute_at) * interval '1 minute' as together
    from app.minutes_of(customer, person, case when person is null then device.id end, hours) m
    where m.state = 'locked' and not setting.shots_off and not expired and (person is not null or m.area_id = any (places))
  ),
  -- Each hour's part of a stretch in which at least one picture was due.
  locked as (
    select min(g.minute_at) as from_at, count(*) as minutes, g.device_id, g.hour
    from (select l.*, extract(hour from l.minute_at at time zone zone)::int as hour,
        count(*) over (partition by l.device_id, l.together) as whole from locked_minutes l) g
    where g.whole >= setting.shot_minutes
    group by g.device_id, g.hour, g.together
  ),
  at_hour as (
    select coalesce(chosen_hour, (select s.hour from shots s order by s.taken_at limit 1), (select l.hour from locked l order by l.from_at limit 1)) as hour
    -- A day without any has no hour, whichever was asked for.
    where exists (select from shots) or exists (select from locked)
  ),
  shown as (
    select s.* from shots s, at_hour h where s.hour = h.hour order by s.taken_at, s.screen_no, s.id limit 500
  )
  select jsonb_build_object(
    'begins', app.minute_of((lower(hours) at time zone zone)::time),
    'hour', (select h.hour from at_hour h),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('hour', c.hour, 'shots', c.shots) order by c.since), '[]')
      from (select coalesce(s.hour, l.hour) as hour, count(s.id) as shots, least(min(s.taken_at), min(l.since)) as since
        from shots s full join (select k.hour, min(k.from_at) as since from locked k group by k.hour) l on l.hour = s.hour group by 1) c),
    'screens', (select coalesce(jsonb_agg(jsonb_build_object('device', c.number, 'screen', c.screen_no) order by c.number, c.screen_no), '[]')
      from (select distinct p.number, s.screen_no from shots s join public.devices p on p.id = s.device_id) c),
    'shots', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'at', s.taken_at, 'device', p.number, 'screen', s.screen_no,
        'thumb_path', s.thumb_path, 'blurred', s.is_blurred,
        'idle', exists (select from public.activity_minutes m where m.entity_id = customer and m.device_id = s.device_id
          and m.minute_at = date_trunc('minute', s.taken_at) and m.state = 'idle'),
        'app', coalesce(f.site_host, f.app_name), 'title', f.window_title) order by s.taken_at, s.screen_no, s.id), '[]')
      from shown s join public.devices p on p.id = s.device_id
      left join lateral (select u.app_name, u.site_host, u.window_title from public.app_usage u
        where u.entity_id = customer and u.device_id = s.device_id and u.started_at <= s.taken_at
          and u.started_at > s.taken_at - interval '1 hour' and u.ended_at > s.taken_at and u.person_id is not distinct from s.person_id
        order by u.started_at desc limit 1) f on true),
    'locked', (select coalesce(jsonb_agg(jsonb_build_object('from', l.from_at, 'minutes', l.minutes, 'device', p.number)
        order by l.from_at, p.number), '[]')
      from locked l join at_hour h on h.hour = l.hour join public.devices p on p.id = l.device_id)) into answer;

  return answer || jsonb_build_object(
    'choices', (select jsonb_agg(c - 'id') from jsonb_array_elements(choices) c),
    'key', chosen ->> 'key', 'name', chosen ->> 'name', 'time_zone', zone, 'expired', expired,
    'off', setting.shots_off, 'blur', setting.blur,
    -- Where a setting comes from is told to those who may see the settings.
    'setting', case when app.can('capture.view') and device.id is not null then
      jsonb_build_object('level', setting.level, 'minutes', setting.shot_minutes, 'use', device.device_use,
        'location', (select l.name from public.locations l where l.id = device.location_id)) end);
end $function$;

-- In the order of their numbers, as on All Devices.
create or replace function public.live_wall(place uuid DEFAULT NULL::uuid, page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  my_devices constant uuid[] := app.my_device_ids();
  may_shots constant boolean := app.can('screenshots.view');
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return (
    with mine as materialized (
      select p.id, p.location_id, p.number, coalesce(p.last_seen_at > now() - interval '2 minutes', false) as is_on
      from public.devices p where p.entity_id = me.entity_id and p.id = any (my_devices) and p.seat_state = 'ok'),
    found as (select m.* from mine m where place is null or m.location_id = place),
    shown as (
      select f.*, p as device, c.person_id as person_now, c.location_id is not null and p.signed_in_account_id is not null
          and case when c.person_id is null then c.area_id = any (places) else c.person_id = any (people) end as may_watch
      from (select * from found f order by f.is_on desc, f.number collate app.numbered limit 48 offset (greatest(1, least(page, 100000)) - 1) * 48) f
      join public.devices p on p.id = f.id
      left join lateral app.credit(p.id, app.account_in(p), now()) c on true)
    select jsonb_build_object(
      'open', (select count(*) from public.live_view_sessions s join app.live_links l on l.session_id = s.id
        where s.entity_id = me.entity_id and s.kind = 'video' and app.is_open(s, l)),
      'places', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by lower(l.name)), '[]')
        from public.locations l where l.entity_id = me.entity_id and l.id in (select m.location_id from mine m)),
      'mayOpenShots', may_shots,
      'all', (select count(*) from mine), 'found', (select count(*) from found),
      'devices', (select coalesce(jsonb_agg(app.device_card(s.device, people) || jsonb_build_object(
          'screens', app.screens_of(s.device),
          'who', (select trim(u.first_name || ' ' || coalesce(u.last_name, '')) from public.users u
            where u.id = coalesce((s.device).person_id, s.person_now) and u.id = any (people)),
          'mayWatch', coalesce(s.may_watch, false),
          'notMonitored', exists (select from public.users u where not u.is_monitored and u.id = any (people)
            and u.id = case when (s.device).device_use = 'personal' then (s.device).person_id else
              (select x.person_id from public.device_accounts x where x.id = (s.device).signed_in_account_id) end),
          'shotsOff', (app.capture_for(s.device, s.person_now)).shots_off,
          'shot', (select jsonb_build_object('at', c.taken_at, 'thumb_path', c.thumb_path, 'blurred', c.is_blurred,
              'app', (select jsonb_build_object('name', coalesce(u.site_host, u.app_name), 'title', u.window_title)
                from public.app_usage u where u.entity_id = c.entity_id and u.device_id = c.device_id and u.started_at <= c.taken_at
                  and u.started_at > c.taken_at - interval '1 hour' and u.ended_at > c.taken_at
                  and u.person_id is not distinct from c.person_id order by u.started_at desc limit 1))
            from public.screenshots c where may_shots and c.entity_id = me.entity_id and c.device_id = s.id
              and c.taken_at > app.kept_from('screenshot') and not app.is_private(c.device_id, c.entity_id, c.taken_at)
              and case when c.person_id is null then c.area_id = any (places) else c.person_id = any (people) end
            order by c.taken_at desc, c.screen_no limit 1)) order by s.is_on desc, s.number collate app.numbered), '[]')
        from shown s)));
end $function$;

create or replace function public.place_page(in_location uuid, in_area uuid DEFAULT NULL::uuid, page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  areas_seen constant uuid[] := app.my_area_ids();
  devices_seen uuid[];
  place public.locations;
begin
  if not (app.can('monitoring.view') and app.can('devices.view')) then
    raise exception 'forbidden';
  end if;
  devices_seen := app.my_device_ids();
  select l.* into place from public.locations l where l.entity_id = customer
    and l.id = coalesce(in_location, (select a.location_id from public.areas a where a.entity_id = customer and a.id = in_area));
  return (
    with devices as materialized (
      select p.id, p.area_id, p.number from public.devices p
      where p.entity_id = customer and p.location_id = place.id and p.id = any (devices_seen) and p.removed_at is null
        and (in_area is null or p.area_id = in_area)
    ),
    areas as materialized (
      select a.id, a.name, row_number() over (order by a.created_at, a.name) as turn from public.areas a
      where a.entity_id = customer and a.location_id = place.id and (in_area is null or a.id = in_area)
        and ((a.is_active and a.id = any (areas_seen)) or exists (select from devices p where p.area_id = a.id))
    ),
    listed as (
      select p.id, p.area_id, row_number() over (order by a.turn, p.number collate app.numbered) as place from devices p join areas a on a.id = p.area_id
    ),
    shown as (
      select * from listed f where f.place > (greatest(page, 1)::bigint - 1) * 50 and f.place <= greatest(page, 1)::bigint * 50
    )
    select jsonb_build_object('id', place.id, 'name', place.name, 'city', place.city, 'address', place.address,
      'area', case when in_area is not null then (select a.name from areas a) end,
      'time_zone', place.time_zone, 'found', (select count(*) from devices),
      'areas', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name,
          'count', (select count(*) from devices p where p.area_id = a.id),
          'devices', (select coalesce(jsonb_agg(app.device_card(p, people) order by s.place), '[]')
            from shown s join public.devices p on p.id = s.id where s.area_id = a.id)) order by a.turn), '[]')
        from areas a
        -- An area without devices stands on the first page.
        where exists (select from shown s where s.area_id = a.id)
          or (greatest(page, 1) = 1 and not exists (select from devices p where p.area_id = a.id))))
    where exists (select from areas));
end $function$;

create or replace function public.export_files(job uuid, kind text, after jsonb, most integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '60s'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  asked constant public.export_jobs := app.need_export(job);
  customer constant uuid := asked.entity_id;
  nobody constant uuid := '00000000-0000-0000-0000-000000000000';
  in_group constant uuid := coalesce((after ->> 'group')::uuid, nobody);
  since constant timestamptz := coalesce((after ->> 'at')::timestamptz, '-infinity');
  last_id constant uuid := coalesce((after ->> 'id')::uuid, nobody);
  kept constant timestamptz := app.kept_from('screenshot', asked.entity_id);
begin
  if kind = 'screenshots' then
    return (select coalesce(jsonb_agg(jsonb_build_object('path', s.file_path, 'bytes', s.bytes, 'text', s.screen_text,
        'name', format('Screenshots/%s/%s/%s screen %s', to_char(s.taken_at at time zone l.time_zone, 'YYYY-MM-DD'), app.number_at(p, asked.created_at),
          to_char(s.taken_at at time zone l.time_zone, 'HH24-MI-SS'), s.screen_no),
        'key', jsonb_build_object('group', s.device_id, 'at', s.taken_at, 'id', s.id)) order by s.device_id, s.taken_at, s.id), '[]')
      -- One device at a time: over all of them at once each page would sort everything that is still to come.
      from (select c.* from (select g.id from public.devices g where g.entity_id = customer and g.id >= in_group order by g.id) g
        cross join lateral (select * from public.screenshots o where o.entity_id = customer and o.device_id = g.id
            and (g.id > in_group or (o.taken_at, o.id) > (since, last_id))
            and o.taken_at >= case when g.id = in_group then since else '-infinity' end
            and o.taken_at > kept and o.created_at <= asked.created_at and not app.is_private(o.device_id, customer, o.taken_at)
          order by o.taken_at, o.id limit most) c
        order by g.id, c.taken_at, c.id limit most) s
      join public.devices p on p.id = s.device_id join public.locations l on l.id = s.location_id);
  elsif kind = 'recordings' then
    return (select coalesce(jsonb_agg(jsonb_build_object('path', r.file_path, 'bytes', r.bytes, 'text', r.screen_text, 'name', 'Recordings/' || r.number,
        'key', jsonb_build_object('at', r.asked_at, 'id', r.id)) order by r.asked_at, r.id), '[]')
      from (select * from public.recordings c where c.entity_id = customer and (c.asked_at, c.id) > (since, last_id) and c.file_path is not null
          and c.state = 'saved' and c.asked_at > app.kept_from('recording', customer) and c.created_at <= asked.created_at
        order by c.asked_at, c.id limit most) r);
  elsif kind = 'pages' then
    return (select coalesce(jsonb_agg(jsonb_build_object('path', g.file_path, 'bytes', g.bytes,
        'name', format('Printed pages/%s/%s/%s page %s', to_char(g.printed_at at time zone l.time_zone, 'YYYY-MM-DD'), app.number_at(p, asked.created_at),
          to_char(g.printed_at at time zone l.time_zone, 'HH24-MI-SS'), g.page_no),
        'key', jsonb_build_object('at', g.printed_at, 'id', g.id, 'page', g.page_no)) order by g.printed_at, g.id, g.page_no), '[]')
      from (select j.id, j.printed_at, j.device_id, j.location_id, c.page_no, c.file_path, c.bytes
          from public.print_jobs j join public.print_pages c on c.entity_id = j.entity_id and c.print_job_id = j.id
          where j.entity_id = customer and (j.printed_at, j.id, c.page_no) > (since, last_id, coalesce((after ->> 'page')::int, 0))
            and j.printed_at > app.kept_from('page', customer) and c.created_at <= asked.created_at
          order by j.printed_at, j.id, c.page_no limit most) g
      join public.devices p on p.id = g.device_id join public.locations l on l.id = g.location_id);
  elsif kind = 'attachments' then
    return (select coalesce(jsonb_agg(jsonb_build_object('path', f.path, 'bytes', f.bytes, 'name', format('Work data/Files/%s/', t.code), 'file', f.name,
        'nth', (select count(*) from public.task_files o where o.task_id = f.task_id and lower(o.name) = lower(f.name) and o.ready_at is not null
          and (o.created_at, o.id) < (f.created_at, f.id)),
        'key', jsonb_build_object('at', f.created_at, 'id', f.id)) order by f.created_at, f.id), '[]')
      from (select * from public.task_files c where c.entity_id = customer and (c.created_at, c.id) > (since, last_id) and c.ready_at is not null
          and c.created_at <= asked.created_at order by c.created_at, c.id limit most) f
      join public.tasks t on t.id = f.task_id);
  end if;
  raise exception 'invalid: kind';
end $function$;
