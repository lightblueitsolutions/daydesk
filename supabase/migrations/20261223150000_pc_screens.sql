-- M2, the screens: All PCs, one PC, and what its set-up is chosen from.

-- The notice shows once in each Windows account, often before anyone has said whose account it is.
alter table public.notice_confirmations
  add column account_id uuid,
  add foreign key (entity_id, account_id) references public.pc_accounts (entity_id, id) on delete set null (account_id);
comment on column public.notice_confirmations.account_id is 'The Windows account it was confirmed in. Empty once that account is private again.';
create index notice_confirmations_account on public.notice_confirmations (entity_id, account_id);
update public.notice_confirmations n set account_id = a.id
  from public.pc_accounts a where a.pc_id = n.pc_id and a.name = n.account_name;

-- As before, and it remembers the account.
create or replace function app.save_notices(pc public.pcs, notices jsonb) returns uuid[]
language plpgsql set search_path = '' as $$
declare
  refused uuid[];
begin
  with sent as materialized (
    select (n ->> 'id')::uuid as id, app.whole_number(n, 'version') as version, v.at, a.id as account_id, a.name, c.person_id, c.location_id
    from jsonb_array_elements(notices) n
    -- A notice can't be read in the future.
    cross join lateral (select case when app.moment(n, 'at') > now() then now() else app.moment(n, 'at') end as at) v
    left join public.pc_accounts a on a.pc_id = pc.id and a.fingerprint = n ->> 'account'
    left join lateral app.credit(pc.id, a.fingerprint, v.at) c on true
  ),
  saved as (
    insert into public.notice_confirmations (entity_id, pc_id, id, person_id, account_id, account_name, notice_version,
        confirmed_at)
      select pc.entity_id, pc.id, s.id, s.person_id, s.account_id, s.name, s.version, s.at from sent s
      where s.name is not null and s.version is not null and s.location_id is not null
      on conflict do nothing
  )
  select array_agg(s.id) into refused from sent s
    where s.name is null or s.version is null or s.location_id is null;
  return coalesce(refused, '{}');
end $$;

-- What everyone who sees a PC is told about it. `people` are those whom the reader sees: on a Multi-user PC the accounts
-- of others aren't counted.
create function app.pc_card(p public.pcs, people uuid[]) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'number', p.number, 'windowsName', p.windows_name,
    'programVersion', p.program_version, 'seat', p.seat_state, 'use', p.pc_use, 'ownership', p.ownership,
    'lastSeenAt', p.last_seen_at, 'clockOffsetSeconds', p.clock_offset_seconds,
    'person', (select trim(u.first_name || ' ' || coalesce(u.last_name, '')) from public.users u where u.id = p.person_id),
    'location', (select l.name from public.locations l where l.id = p.location_id),
    'area', (select a.name from public.areas a where a.id = p.area_id),
    'accountCount', c.all_of_them, 'unmatched', c.unmatched,
    -- Minutes arrive every 5 minutes, so what the last one says holds for 15. It says nothing about someone the reader
    -- doesn't see, or who had the PC before.
    'doing', case when p.seat_state <> 'ok' then null
      when p.ownership = 'employee' and p.signed_in_account_id is null then 'not_in_account'
      when (select case when (m.person_id is null or m.person_id = any (people))
          and (p.person_id is null or m.person_id = p.person_id) then m.state end
        from public.activity_minutes m where m.entity_id = p.entity_id and m.pc_id = p.id
          and m.minute_at >= now() - interval '15 minutes' and m.minute_at <= now()
        order by m.minute_at desc, m.state limit 1) in ('idle', 'locked') then 'idle' end)
  from (select count(*) as all_of_them, count(*) filter (where a.person_id is null) as unmatched
    from public.pc_accounts a where p.pc_use = 'multi_user' and a.pc_id = p.id
      and (a.person_id is null or a.person_id = any (people))) c;
$$;

-- The PCs that the person asking sees, 50 at a time: those without a place first, then by location. `show` is a filter of
-- the screen. Each location on the page comes with how many it has in all.
create function public.pcs_page(show text default 'all', page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  mine constant uuid[] := app.my_pc_ids();
  people constant uuid[] := app.my_person_ids();
begin
  if not (app.can('monitoring.view') and app.can('pcs.view')) then
    raise exception 'forbidden';
  end if;
  return (
    with found as materialized (
      select p.id, p.location_id, l.name as location,
        row_number() over (order by lower(l.name) nulls first, l.id, p.sequence) as place
      from public.pcs p left join public.locations l on l.id = p.location_id
      where p.entity_id = customer and p.id = any (mine) and case show
        when 'all' then true
        when 'waiting' then p.seat_state = 'waiting'
        when 'unassigned' then p.seat_state = 'unassigned'
        when 'offline' then p.seat_state <> 'waiting' and (coalesce(p.last_seen_at < now() - interval '2 minutes', true)
          or (p.seat_state = 'ok' and p.ownership = 'employee' and p.signed_in_account_id is null))
        else p.pc_use = show end
    ),
    shown as (
      select * from found f
      where f.place > (greatest(page, 1)::bigint - 1) * 50 and f.place <= greatest(page, 1)::bigint * 50
    )
    select jsonb_build_object(
      'all', (select count(*) from public.pcs p where p.entity_id = customer and p.id = any (mine)),
      'waiting', (select count(*) from public.pcs p where p.entity_id = customer and p.id = any (mine)
        and p.seat_state = 'waiting'),
      'found', (select count(*) from found),
      'places', (select coalesce(jsonb_agg(jsonb_build_object('location', t.location, 'count',
            (select count(*) from found f where f.location_id is not distinct from t.location_id), 'pcs', t.pcs)
          order by t.first), '[]')
        from (select s.location_id, s.location, min(s.place) as first,
            jsonb_agg(app.pc_card(p, people) order by s.place) as pcs
          from shown s join public.pcs p on p.id = s.id group by s.location_id, s.location) t)));
end $$;

-- One PC by its number, or nothing when the person asking may not see it. `today` is when the reader's day began.
create function public.pc_page(pc_number text, today timestamptz) returns jsonb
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
    'hardware', (select jsonb_build_object('windows', h.windows, 'make', h.make, 'model', h.model,
        'processor', h.processor, 'memoryMb', h.memory_mb, 'disks', h.disks, 'graphics', h.graphics,
        'displays', h.displays,
        -- A row with only the Windows version is from when the PC was an employee's own. The rest wasn't sent then.
        'changedAt', case when exists (select from public.pc_hardware o where o.pc_id = pc.id and o.id <> h.id
          and num_nonnulls(o.make, o.model, o.processor, o.memory_mb, o.disks, o.graphics, o.displays) > 0)
          then h.seen_from end)
      from public.pc_hardware h where h.pc_id = pc.id order by h.seen_from desc, h.id limit 1));
end $$;

-- The people and the areas that a PC can be given, for those who may set PCs up.
create function public.pc_choices() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
begin
  if not app.can('pcs.manage') then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'number', u.user_number,
          'name', trim(u.first_name || ' ' || coalesce(u.last_name, '')), 'monitored', u.is_monitored,
          'mode', app.mode_of(u.id))
        order by lower(u.first_name), lower(u.last_name), u.user_number), '[]')
      from public.users u where u.entity_id = customer and u.id = any (people) and u.status <> 'deactivated'),
    'areas', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', l.name || ' › ' || a.name)
        order by lower(l.name), l.id, lower(a.name)), '[]')
      from public.areas a join public.locations l on l.id = a.location_id
      where a.entity_id = customer and a.is_active and l.is_active));
end $$;

grant execute on function public.pcs_page(text, int), public.pc_page(text, timestamptz), public.pc_choices()
  to authenticated;
