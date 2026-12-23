-- M1: the installer can be downloaded, and an Admin can cancel a PC's key on its page. Such a PC is refused at its next
-- contact, and DayDesk can be uninstalled on it without a code. So it gives back its seat, as after a removal.

alter table public.uninstall_requests
  drop constraint uninstall_requests_reason_check,
  add constraint uninstall_requests_reason_check
    check (reason in ('unknown', 'no_right', 'offline', 'replaced', 'key_cancelled'));
comment on column public.pcs.removed_at is
  'When DayDesk was removed from it with approval, or an Admin cancelled its key. What it recorded stays.';

create function app.retire_pc(pc public.pcs) returns void
language plpgsql volatile set search_path = '' as $$
begin
  update public.pc_accounts a set person_id = null where a.pc_id = pc.id and a.person_id is not null;
  update public.pcs p set seat_state = 'unassigned', pc_use = null, ownership = null, person_id = null, location_id = null,
      area_id = null, signed_in_account_id = null, unsent_since = null, removed_at = coalesce(p.removed_at, now())
    where p.id = pc.id;
  -- Or an update would count it as a PC that went silent.
  delete from app.rollout_pcs c where c.pc_id = pc.id;
end $$;
revoke all on function app.retire_pc(public.pcs) from public;

create or replace function app.finish_uninstall(pc public.pcs, request uuid) returns void
language plpgsql volatile set search_path = '' as $$
begin
  update public.uninstall_requests r set state = 'removed', removed_at = now()
    where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.id = request and r.state = 'approved';
  if not found then
    raise exception 'invalid';
  end if;
  update public.device_keys k set cancelled_at = now() where k.pc_id = pc.id and k.cancelled_at is null;
  perform app.retire_pc(pc);
  perform app.write_audit(pc.entity_id, null, 'Uninstall', 'pc', pc.id, null, null,
    'DayDesk was removed from ' || pc.number, 'system');
end $$;

create or replace function public.pc_key_cancel(pc_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  mine constant uuid[] := app.my_pc_ids();
  pc public.pcs;
begin
  if not app.can('pcs.manage') then
    raise exception 'forbidden';
  end if;
  -- The seats are held before the PC, as everywhere.
  perform app.hold_seats(app.my_entity_id());
  select * into pc from public.pcs p
    where p.id = pc_key_cancel.pc_id and p.entity_id = app.my_entity_id() and p.id = any (mine)
    -- Held, so a PC that is joining again at this moment can't come away with a new key.
    for update;
  if pc.id is null then
    raise exception 'not_found';
  end if;
  update public.device_keys k set cancelled_at = now(), cancelled_by = me
    where k.pc_id = pc.id and k.cancelled_at is null;
  if pc.removed_at is null then
    -- It will never hear that a removal was approved, so nobody may think that one ran.
    update public.uninstall_requests r set state = 'refused', reason = 'key_cancelled', approved_at = null
      where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state in ('waiting', 'approved');
    perform app.retire_pc(pc);
    perform app.write_audit(pc.entity_id, me, 'PC key cancelled', 'pc', pc.id, null, null, pc.number);
  end if;
end $$;

-- As before, and whether an Admin cancelled its key.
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
    'removedAt', pc.removed_at,
    'keyCancelled', pc.removed_at is not null and not exists (select from public.uninstall_requests r
      where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'removed'),
    'unsentSince', pc.unsent_since, 'areaId', pc.area_id, 'personId', pc.person_id,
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

-- Demo Exports Private Limited: the prototype's waiting request for 3 seats is approved. A first real PC needs one.
do $demo$
declare
  demo constant uuid := (select id from public.entities where org_id = '4820193756');
begin
  update public.seat_requests set state = 'approved', decided_at = now()
    where entity_id = demo and sequence = 7 and state = 'waiting';
  if found then
    update public.subscriptions set pc_seats = pc_seats + 3 where entity_id = demo and pc_seats = 28;
  end if;
end $demo$;
