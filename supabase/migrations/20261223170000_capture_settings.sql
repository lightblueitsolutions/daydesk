-- M5: how often a PC takes screenshots, and whether they are blurred or off. A setting for a person or a PC wins over one
-- for a role, that over one for a location, and that over the company's own for the kind of PC.

create table public.capture_settings (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  level text not null check (level in ('company', 'location', 'role', 'person', 'pc')),
  pc_use text check (pc_use in ('personal', 'multi_user', 'shared')),
  location_id uuid,
  role_id uuid,
  person_id uuid,
  pc_id uuid,
  shot_minutes int not null check (shot_minutes in (1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 150, 180, 210, 240)),
  blur boolean not null default false,
  shots_off boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(pc_use, location_id, role_id, person_id, pc_id) = 1),
  check (case level when 'company' then pc_use is not null when 'location' then location_id is not null
    when 'role' then role_id is not null when 'person' then person_id is not null else pc_id is not null end),
  unique (entity_id, pc_use),
  unique (entity_id, location_id),
  unique (entity_id, role_id),
  unique (entity_id, person_id),
  unique (entity_id, pc_id),
  foreign key (entity_id, location_id) references public.locations (entity_id, id) on delete cascade,
  foreign key (entity_id, role_id) references public.roles (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id) on delete cascade,
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade
);
comment on table public.capture_settings is 'One row for each setting that someone made. Without a row for the kind of PC, app.capture_default holds.';
create trigger touch before update on public.capture_settings for each row execute function app.touch();

alter table public.capture_settings enable row level security;
create policy capture_settings_read on public.capture_settings for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('capture.view'))
    and (level in ('company', 'role') or location_id = any ((select app.my_location_ids())::uuid[])
      or person_id = any ((select app.my_person_ids())::uuid[]) or pc_id = any ((select app.my_pc_ids())::uuid[])));
grant select on public.capture_settings to authenticated;

-- 04-architecture.md section 21.
create function app.capture_default(pc_use text) returns int
language sql immutable set search_path = '' as $$
  select case when pc_use = 'shared' then 15 else 5 end;
$$;

-- The setting that holds on a PC while that person uses it. A person's own comes before the PC's.
create function app.capture_for(pc public.pcs, person uuid) returns public.capture_settings
language sql stable set search_path = '' as $$
  select s.* from (
    select c.* from public.capture_settings c where c.entity_id = pc.entity_id and (
      c.person_id = person or c.pc_id = pc.id or c.location_id = pc.location_id or c.pc_use = pc.pc_use
      or c.role_id = (select u.role_id from public.users u where u.id = person))
    union all
    select (jsonb_populate_record(null::public.capture_settings, jsonb_build_object('level', 'default',
      'shot_minutes', app.capture_default(pc.pc_use), 'blur', false, 'shots_off', false))).*) s
  order by array_position(array['person', 'pc', 'role', 'location', 'company', 'default'], s.level) limit 1;
$$;

-- As before, and how to take screenshots in that account: empty when they are off.
create function app.account_settings(pc public.pcs, person uuid) returns jsonb
language sql stable set search_path = '' as $$
  select case when s.account ->> 'record' = 'true' then s.account || jsonb_build_object('screenshots', (
      select case when not c.shots_off then jsonb_build_object('everyMinutes', c.shot_minutes, 'blur', c.blur) end
      from app.capture_for(pc, person) c))
    else s.account end
  -- Worked out once, not at each mention.
  from (select app.account_settings(person) as account offset 0) s;
$$;

create or replace function app.pc_settings(pc public.pcs) returns jsonb
language sql stable set search_path = '' as $$
  select case when not app.may_record(pc) then jsonb_build_object('record', false)
    else jsonb_build_object(
      'record', true,
      'idleAfterMinutes', e.idle_after_minutes,
      'company', e.name,
      'noticeVersion', 1,
      'wholePcSignals', pc.ownership = 'company',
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
    'areaId', pc.area_id, 'personId', pc.person_id,
    'personNumber', (select u.user_number from public.users u where u.id = pc.person_id),
    'mode', app.mode_of(pc.person_id),
    'personMonitored', (select u.is_monitored from public.users u where u.id = pc.person_id),
    'signedIn', (select a.name from public.pc_accounts a where a.id = pc.signed_in_account_id
      and (a.person_id is null or a.person_id = any (people))),
    'stopsToday', (select count(*) from public.pc_events e where e.entity_id = pc.entity_id and e.pc_id = pc.id
      and e.kind = 'tamper' and e.happened_at >= today),
    'noticeAt', (select max(n.confirmed_at) from public.notice_confirmations n where n.entity_id = pc.entity_id
      and n.pc_id = pc.id and n.person_id = pc.person_id),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'work', a.is_work_account,
          'personId', u.id, 'person', trim(u.first_name || ' ' || coalesce(u.last_name, '')), 'mode', app.mode_of(u.id),
          'ownMode', u.mode_override is not null, 'monitored', u.is_monitored, 'inUse', a.id is not distinct from pc.signed_in_account_id,
          -- Confirmed by whoever has the account now, or by its user before it was matched.
          'noticeAt', (select max(n.confirmed_at) from public.notice_confirmations n
            where n.entity_id = pc.entity_id and n.account_id = a.id
              and (n.person_id is null or a.person_id is null or n.person_id = a.person_id)))
        order by a.created_at, app.account_name(a.name), a.id), '[]')
      from public.pc_accounts a left join public.users u on u.id = a.person_id
      where a.pc_id = pc.id and (a.person_id is null or a.person_id = any (people))),
    -- On a Multi-user PC a person's own setting or role's can come first for their account.
    'screenshots', (select jsonb_build_object('level', s.level, 'minutes', s.shot_minutes, 'blur', s.blur, 'off', s.shots_off)
      from app.capture_for(pc, pc.person_id) s where pc.pc_use is not null and app.can('capture.view')
        and (pc.person_id is null or exists (select from public.users u where u.id = pc.person_id and u.is_monitored))),
    'hardware', (select jsonb_build_object('windows', h.windows, 'make', h.make, 'model', h.model,
        'processor', h.processor, 'memoryMb', h.memory_mb, 'disks', h.disks, 'graphics', h.graphics,
        'displays', h.displays,
        -- A row with only the Windows version is from when the PC was an employee's own. The rest wasn't sent then.
        'changedAt', case when exists (select from public.pc_hardware o where o.pc_id = pc.id and o.id <> h.id
          and num_nonnulls(o.make, o.model, o.processor, o.memory_mb, o.disks, o.graphics, o.displays) > 0)
          then h.seen_from end)
      from public.pc_hardware h where h.pc_id = pc.id order by h.seen_from desc, h.id limit 1));
end $$;

-- What a setting says, for the audit trail.
create function app.capture_words(s public.capture_settings) returns jsonb
language sql immutable set search_path = '' as $$
  select case when s.id is not null then
    jsonb_build_object('every_minutes', s.shot_minutes, 'blur', s.blur, 'off', s.shots_off) end;
$$;

-- Nobody changes how they are monitored themselves: not their own setting or role's, nor that of a PC that is theirs or
-- where they have an account.
create function app.is_pc_of(pc uuid, person uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from public.pcs p where p.id = pc and p.person_id = person)
    or exists (select from public.pc_accounts a where a.pc_id = pc and a.person_id = person);
$$;

-- The settings that the caller may see, in the order in which they win, and for those who may change them what else can
-- have one.
create function public.capture_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  me constant uuid := app.my_user_id();
  people constant uuid[] := app.my_person_ids();
  my_pcs constant uuid[] := app.my_pc_ids();
  places constant uuid[] := app.my_location_ids();
begin
  if not app.can('capture.view') then
    raise exception 'forbidden';
  end if;
  return (
    with named as (
      select 'person' as level, u.id::text as target, trim(u.first_name || ' ' || u.last_name) as name, u.user_number as more,
          u.is_monitored and u.status <> 'deactivated' as open, u.id = me as own
        from public.users u where u.entity_id = customer and u.id = any (people)
      union all
      select 'pc', p.id::text, p.number || ' · ' || p.windows_name, null, p.pc_use is not null, app.is_pc_of(p.id, me)
        from public.pcs p where p.entity_id = customer and p.id = any (my_pcs)
      union all
      select 'role', r.id::text, r.name, null, true, r.id = (select u.role_id from public.users u where u.id = me) from public.roles r where r.entity_id = customer
      union all
      select 'location', l.id::text, l.name, null, l.is_active, false from public.locations l
        where l.entity_id = customer and l.id = any (places)
      union all
      select 'company', k.use, null, null, true, false from unnest(array['personal', 'multi_user', 'shared']) k (use)
    ),
    listed as (
      select n.*, s.id, coalesce(s.shot_minutes, app.capture_default(n.target)) as minutes, coalesce(s.blur, false) as blur,
        coalesce(s.shots_off, false) as off
      from named n left join public.capture_settings s on s.entity_id = customer and s.level = n.level
        and coalesce(s.pc_use, s.location_id::text, s.role_id::text, s.person_id::text, s.pc_id::text) = n.target
      where n.level = 'company' or s.id is not null
    )
    select jsonb_build_object(
      'settings', (select jsonb_agg(jsonb_build_object('level', l.level, 'target', l.target, 'name', l.name, 'more', l.more,
          'minutes', l.minutes, 'blur', l.blur, 'off', l.off, 'own', l.own)
        order by array_position(array['person', 'pc', 'role', 'location', 'company'], l.level),
          case when l.level = 'company' then array_position(array['personal', 'multi_user', 'shared'], l.target) end,
          lower(l.name), l.more)
        from listed l),
      'choices', case when app.can('capture.manage') then (
        select coalesce(jsonb_agg(jsonb_build_object('level', n.level, 'target', n.target, 'name', n.name, 'more', n.more)
          order by n.level, lower(n.name), n.more), '[]')
        from named n where n.level <> 'company' and n.open and not n.own
          and not exists (select from listed l where l.level = n.level and l.target = n.target)) end));
end $$;

-- What a setting is for, once the caller may change it.
create function app.capture_target(me public.users, level text, target text) returns text
language plpgsql stable set search_path = '' as $$
declare
  people constant uuid[] := app.my_person_ids();
  my_pcs constant uuid[] := app.my_pc_ids();
  places constant uuid[] := app.my_location_ids();
  named text;
  mine boolean := false;
begin
  case level
    when 'company' then
      named := case target when 'personal' then 'Personal PCs' when 'multi_user' then 'Multi-user PCs'
        when 'shared' then 'Shared PCs' end;
    when 'person' then
      select trim(u.first_name || ' ' || u.last_name), u.id = me.id into named, mine from public.users u
        where u.entity_id = me.entity_id and u.id::text = target and u.id = any (people);
    when 'pc' then
      select p.number, app.is_pc_of(p.id, me.id) into named, mine from public.pcs p
        where p.entity_id = me.entity_id and p.id::text = target and p.id = any (my_pcs) and p.pc_use is not null;
    when 'role' then
      select r.name, r.id = me.role_id into named, mine from public.roles r where r.entity_id = me.entity_id and r.id::text = target;
    when 'location' then
      select l.name into named from public.locations l
        where l.entity_id = me.entity_id and l.id::text = target and l.id = any (places);
    else
      raise exception 'invalid: level';
  end case;
  if named is null then
    raise exception 'not_found';
  elsif mine then
    raise exception 'own_monitoring';
  end if;
  return named;
end $$;

-- Makes a setting or changes it. It reaches a PC with its next check-in, within a minute. `adding` says which of the two
-- the caller meant, so that nobody writes over what someone else has just added, or brings back what they removed.
create function public.capture_save(
  level text, target text, shot_minutes int, blur boolean, shots_off boolean, adding boolean default null
) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('capture.manage');
  named constant text := app.capture_target(me, level, target);
  was public.capture_settings;
  now_is public.capture_settings;
begin
  if shot_minutes is null or shot_minutes <> all (array[1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 150, 180, 210, 240]) then
    raise exception 'invalid: minutes';
  end if;
  -- One at a time for each customer.
  perform from public.entities e where e.id = me.entity_id for no key update;
  select s.* into was from public.capture_settings s where s.entity_id = me.entity_id and s.level = capture_save.level
    and coalesce(s.pc_use, s.location_id::text, s.role_id::text, s.person_id::text, s.pc_id::text) = target;
  if adding and was.id is not null then
    raise exception 'duplicate';
  elsif not adding and was.id is null and level <> 'company' then
    raise exception 'not_found';
  end if;
  if was.id is null then
    insert into public.capture_settings (entity_id, level, pc_use, location_id, role_id, person_id, pc_id, shot_minutes, blur,
        shots_off)
      values (me.entity_id, level, case when level = 'company' then target end,
        case when level = 'location' then target::uuid end, case when level = 'role' then target::uuid end,
        case when level = 'person' then target::uuid end, case when level = 'pc' then target::uuid end,
        shot_minutes, coalesce(blur, false), coalesce(shots_off, false))
      returning * into now_is;
  else
    update public.capture_settings s set shot_minutes = capture_save.shot_minutes, blur = coalesce(capture_save.blur, false),
      shots_off = coalesce(capture_save.shots_off, false) where s.id = was.id returning * into now_is;
  end if;
  if app.capture_words(was) is distinct from app.capture_words(now_is) then
    perform app.write_audit(me.entity_id, me.id, 'Capture setting changed', 'capture_setting', now_is.id,
      app.capture_words(was), app.capture_words(now_is), named);
  end if;
end $$;

-- Takes a setting away, so that the next one in the order holds.
create function public.capture_remove(level text, target text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('capture.manage');
  named constant text := app.capture_target(me, level, target);
  was public.capture_settings;
begin
  if level = 'company' then
    raise exception 'invalid: level';
  end if;
  perform from public.entities e where e.id = me.entity_id for no key update;
  delete from public.capture_settings s where s.entity_id = me.entity_id and s.level = capture_remove.level
    and coalesce(s.location_id::text, s.role_id::text, s.person_id::text, s.pc_id::text) = target returning s.* into was;
  if was.id is null then
    raise exception 'not_found';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Capture setting removed', 'capture_setting', was.id, app.capture_words(was),
    null, named);
end $$;

-- A PC's setting was meant for its person and its use. It ends with them, so that it never passes to the next person
-- unseen, and nobody can prepare one and then give themselves the PC.
create function app.pc_capture_ends() returns trigger
language plpgsql set search_path = '' as $$
declare
  was public.capture_settings;
begin
  delete from public.capture_settings s where s.entity_id = new.entity_id and s.pc_id = new.id returning s.* into was;
  if was.id is not null then
    perform app.write_audit(new.entity_id, app.my_user_id(), 'Capture setting removed', 'capture_setting', was.id,
      app.capture_words(was), null, new.number);
  end if;
  return null;
end $$;
create trigger capture_ends after update of person_id, pc_use on public.pcs for each row
  when (old.person_id is distinct from new.person_id or old.pc_use is distinct from new.pc_use)
  execute function app.pc_capture_ends();

-- For the same reason nobody ties their own Windows account to a Multi-user PC that has a setting. Someone else can.
create function app.guard_own_account() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.person_id = app.my_user_id()
    and exists (select from public.capture_settings s where s.entity_id = new.entity_id and s.pc_id = new.pc_id) then
    raise exception 'own_monitoring';
  end if;
  return new;
end $$;
create trigger guard_own before update of person_id on public.pc_accounts for each row
  when (old.person_id is distinct from new.person_id) execute function app.guard_own_account();

grant execute on function public.capture_list(), public.capture_save(text, text, int, boolean, boolean, boolean),
  public.capture_remove(text, text) to authenticated;
