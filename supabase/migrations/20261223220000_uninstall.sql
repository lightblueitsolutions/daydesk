-- M7: removing DayDesk from a PC needs an approver and a code from their email (B7), and a PC says what it still keeps
-- from the time it was offline (B9).

alter table app.counters drop constraint counters_kind_check;
alter table app.counters add constraint counters_kind_check
  check (kind in ('pc', 'seat_request', 'project', 'task', 'recording', 'uninstall'));
alter table public.alerts drop constraint alerts_type_check;
alter table public.alerts add constraint alerts_type_check
  check (type in ('tamper', 'unmatched_account', 'seat_waiting', 'uninstall'));

alter table public.pcs add column removed_at timestamptz, add column unsent_since timestamptz,
  add constraint pcs_removed_check check (removed_at is null or seat_state = 'unassigned');
comment on column public.pcs.removed_at is 'When DayDesk was removed from it, with approval. What it recorded stays.';
comment on column public.pcs.unsent_since is 'The time of the oldest thing that it still keeps, when that is more than a few minutes old.';
grant select (removed_at, unsent_since) on public.pcs to authenticated;

create table public.uninstall_requests (
  -- Made by the program, so that a message that is sent twice counts once.
  id uuid primary key,
  entity_id uuid not null references public.entities (id),
  sequence int not null check (sequence > 0),
  number text not null generated always as (
    'UN-' || lpad(sequence::text, greatest(2, length(sequence::text)), '0')) stored,
  pc_id uuid not null,
  asked_at timestamptz not null default now(),
  typed_number text not null check (typed_number ~ '^[0-9]{0,8}$'),
  approver_id uuid,
  tries int not null default 1 check (tries > 0),
  state text not null check (state in ('waiting', 'refused', 'approved', 'removed')),
  reason text check (reason in ('unknown', 'no_right', 'offline', 'replaced')),
  -- The approver's email could not be sent. A new code can.
  code_unsent boolean not null default false,
  approved_at timestamptz,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  unique (entity_id, sequence),
  check ((state = 'refused') = (reason is not null)),
  check (state = 'refused' or approver_id is not null),
  check ((state in ('approved', 'removed')) = (approved_at is not null)),
  check ((state = 'removed') = (removed_at is not null)),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, approver_id) references public.users (entity_id, id)
);
comment on column public.uninstall_requests.typed_number is 'The User ID that was typed at the PC. It only picks who gets the code.';
create index uninstall_requests_newest on public.uninstall_requests (entity_id, asked_at desc);
create index uninstall_requests_pc on public.uninstall_requests (entity_id, pc_id, asked_at desc);
create index uninstall_requests_approver on public.uninstall_requests (entity_id, approver_id);
create trigger touch before update on public.uninstall_requests for each row execute function app.touch();

alter table public.uninstall_requests enable row level security;
create policy uninstall_requests_read on public.uninstall_requests for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('pcs.manage'))
    and pc_id = any ((select app.my_pc_ids())::uuid[]));
grant select on public.uninstall_requests to authenticated;

alter table public.sign_in_codes
  drop constraint sign_in_codes_purpose_check,
  add constraint sign_in_codes_purpose_check
    check (purpose in ('sign_in', 'reset', 'two_factor', 'new_email', 'uninstall')),
  add column uninstall_id uuid,
  add constraint sign_in_codes_uninstall_check check ((purpose = 'uninstall') = (uninstall_id is not null)),
  add foreign key (entity_id, uninstall_id) references public.uninstall_requests (entity_id, id) on delete cascade;
create index sign_in_codes_uninstall on public.sign_in_codes (entity_id, uninstall_id) where uninstall_id is not null;

---------------------------------------------------------------------------------------------------------------- helpers

create function app.may_approve_uninstall(person public.users) returns boolean
language sql stable set search_path = '' as $$
  -- Without an email address nobody can get a code.
  select person.status = 'active' and exists (select from public.user_logins l where l.user_id = person.id) and exists (
    select from public.roles r where r.id = person.role_id and (r.base = 'super_admin' or exists (
      select from public.role_permissions p
      where p.entity_id = r.entity_id and p.role_id = r.id and p.permission = 'uninstall.approve')));
$$;

-- An approver has a day. After that the PC has to ask again.
create function app.can_be_approved(asked public.uninstall_requests) returns boolean
language sql stable set search_path = '' as $$
  select asked.state = 'waiting' and asked.asked_at > now() - interval '24 hours'
    and app.may_approve_uninstall((select u from public.users u where u.id = asked.approver_id));
$$;

-- In the audit trail, at most 100 an hour for each PC, so that a stolen key can't fill it, and always in the alert.
create function app.note_uninstall(pc public.pcs, actor uuid, what text) returns void
language plpgsql volatile set search_path = '' as $$
begin
  if (app.hit('uninstall noted ' || pc.id, 100, '1 hour', '1 hour')).wait_seconds = 0 then
    perform app.write_audit(pc.entity_id, actor, 'Uninstall', 'pc', pc.id, null, null,
      'Uninstall attempt on ' || pc.number || ' · ' || what, case when actor is null then 'system' else 'screen' end);
  end if;
  perform app.raise_alert(pc, 'uninstall', now());
end $$;

-- An alert, the bell and an email, for every Super Admin and Admin. What a PC tried without internet comes later and all at
-- once: that is one email an hour, and the page lists each.
create function app.tell_uninstall(pc public.pcs, asked public.uninstall_requests) returns void
language plpgsql volatile set search_path = '' as $$
declare
  facts constant jsonb := jsonb_build_object('pc', pc.number, 'approver', asked.typed_number,
    'sent_to', case when asked.state = 'waiting' then
      (select trim(u.first_name || ' ' || coalesce(u.last_name, '')) from public.users u where u.id = asked.approver_id) end,
    'offline', case when asked.reason = 'offline' then 'yes' end);
  admin uuid;
begin
  perform app.write_audit(pc.entity_id, null, 'Uninstall', 'pc', pc.id, null, null,
    format('Uninstall attempt on %s · approver User ID %s · %s', pc.number, coalesce(nullif(asked.typed_number, ''), 'left empty'),
      case when asked.state = 'waiting' then 'code sent' when asked.reason = 'offline' then 'refused, because the PC was offline'
        else 'not approved' end), 'system');
  perform app.raise_alert(pc, 'uninstall', asked.asked_at);
  if asked.reason = 'offline' then
    if (app.hit('uninstall offline told ' || pc.id, 1, '1 hour', '1 hour')).wait_seconds > 0 then
      return;
    end if;
  end if;
  for admin in
    select u.id from public.users u join public.roles r on r.id = u.role_id
    where u.entity_id = pc.entity_id and u.status = 'active' and r.base in ('super_admin', 'admin') order by u.id
  loop
    perform app.notify(admin, 'uninstall_tried', facts, '/mon-uninstall');
    insert into app.emails (event, user_id, facts) values ('uninstall_tried', admin, facts);
  end loop;
end $$;

-- The code that worked until now stops, and the approver's address is told to nobody but the site's server.
create function app.new_uninstall_code(asked public.uninstall_requests, new_code_hash text) returns jsonb
language plpgsql volatile set search_path = '' as $$
begin
  if coalesce(new_code_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid';
  end if;
  update public.sign_in_codes c set used_at = now()
    where c.entity_id = asked.entity_id and c.uninstall_id = asked.id and c.used_at is null;
  insert into public.sign_in_codes (entity_id, user_id, purpose, code_hash, uninstall_id)
    values (asked.entity_id, asked.approver_id, 'uninstall', new_code_hash, asked.id);
  update public.uninstall_requests r set code_unsent = false where r.id = asked.id and r.code_unsent;
  return (
    select jsonb_build_object('email', l.email, 'first_name', u.first_name, 'pc', p.number, 'company', e.name)
    from public.users u join public.user_logins l on l.user_id = u.id join public.entities e on e.id = u.entity_id
      join public.pcs p on p.id = asked.pc_id
    where u.id = asked.approver_id);
end $$;

-- Tries a code, and approves when it is right. Otherwise it says how often this code can still be tried. `actor` is who typed
-- it on the site, or nobody when it was typed at the PC.
create function app.approve_uninstall(asked public.uninstall_requests, typed_code_hash text, actor uuid) returns int
language plpgsql volatile set search_path = '' as $$
declare
  sent public.sign_in_codes;
  wrong_left int;
begin
  update public.sign_in_codes c set tries = c.tries + 1
    where c.entity_id = asked.entity_id and c.uninstall_id = asked.id and c.used_at is null and c.expires_at > now()
    returning c.* into sent;
  wrong_left := case when sent.id is null or sent.tries > 3 or not app.can_be_approved(asked) then 0
    when sent.code_hash is distinct from typed_code_hash then 3 - sent.tries end;
  if wrong_left is not null then
    perform app.note_uninstall(p, actor, 'wrong code · ' || asked.number) from public.pcs p where p.id = asked.pc_id;
    return wrong_left;
  end if;
  update public.sign_in_codes c set used_at = now() where c.id = sent.id;
  update public.uninstall_requests r set state = 'approved', approved_at = now() where r.id = asked.id;
  perform app.write_audit(asked.entity_id, asked.approver_id, 'Uninstall', 'pc', asked.pc_id, null, null,
    (select format('Approved uninstall on %s · %s', p.number, asked.number) from public.pcs p where p.id = asked.pc_id));
  return null;
end $$;

-- DayDesk is gone from the PC. It gives back its seat, which the caller holds, and its key stops working.
create function app.finish_uninstall(pc public.pcs, request uuid) returns void
language plpgsql volatile set search_path = '' as $$
begin
  update public.uninstall_requests r set state = 'removed', removed_at = now()
    where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.id = request and r.state = 'approved';
  if not found then
    raise exception 'invalid';
  end if;
  update public.device_keys k set cancelled_at = now() where k.pc_id = pc.id and k.cancelled_at is null;
  update public.pc_accounts a set person_id = null where a.pc_id = pc.id and a.person_id is not null;
  update public.pcs p set seat_state = 'unassigned', pc_use = null, ownership = null, person_id = null, location_id = null,
      area_id = null, signed_in_account_id = null, unsent_since = null, removed_at = now()
    where p.id = pc.id;
  -- Or an update would count it as a PC that went silent.
  delete from app.rollout_pcs c where c.pc_id = pc.id;
  perform app.write_audit(pc.entity_id, null, 'Uninstall', 'pc', pc.id, null, null,
    'DayDesk was removed from ' || pc.number, 'system');
end $$;

------------------------------------------------------------------------------------------------ what the program may call

-- Someone at the PC typed an approver's User ID. Every wrong one gets the same answer: unknown, of another customer, or of
-- someone who may not approve. With `offline` the program only reports what was tried while it couldn't reach the site.
create function public.device_uninstall_request(
  device_key text, request uuid, approver_number text, asked_at timestamptz default null, offline boolean default false
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  asked public.uninstall_requests;
  approver public.users;
  counted app.hit_answer;
  approved uuid;
  why text;
  new_state text;
begin
  if request is null or offline is null or coalesce(approver_number, '') !~ '^[0-9]{0,8}$'
    or offline and asked_at is null then
    raise exception 'invalid';
  end if;
  select * into asked from public.uninstall_requests r where r.id = request;
  if asked.pc_id <> pc.id then
    raise exception 'invalid';
  elsif asked.state in ('approved', 'removed') then
    return jsonb_build_object('state', 'approved');
  end if;

  if offline then
    if asked.id is null then
      if (app.hit('uninstall offline ' || pc.id, 100, '1 hour', '1 hour')).wait_seconds > 0 then
        raise exception 'limit_reached';
      end if;
      insert into public.uninstall_requests (id, entity_id, sequence, pc_id, asked_at, typed_number, state, reason)
        values (request, pc.entity_id, app.next_number(pc.entity_id, 'uninstall'), pc.id,
          greatest(least(device_uninstall_request.asked_at, now()), now() - interval '10 days'), coalesce(approver_number, ''),
          'refused', 'offline')
        returning * into asked;
      perform app.tell_uninstall(pc, asked);
    end if;
    return jsonb_build_object('state', 'refused');
  end if;

  select r.id into approved from public.uninstall_requests r
    where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'approved';
  if approved is not null then
    return jsonb_build_object('state', 'approved', 'request', approved);
  end if;
  -- The answer got lost on the way, and the program asks the same again.
  if asked.asked_at > now() - interval '1 minute' and asked.typed_number = coalesce(approver_number, '') then
    if (app.hit('uninstall again ' || pc.id, 10, '1 hour', '1 hour')).wait_seconds = 0 then
      return jsonb_build_object('state', case when asked.state = 'waiting' then 'code_sent' else 'refused' end, 'tries_left',
        (select greatest(0, 5 - l.hits) from app.limits l where l.key = 'uninstall ' || pc.id));
    end if;
  end if;

  counted := app.hit('uninstall ' || pc.id, 5, '1 hour', '1 hour');
  if counted.wait_seconds > 0 then
    -- Counted with the last one, so that nobody fills the list. That one was told to the Admins.
    update public.uninstall_requests r set tries = r.tries + 1
      where r.id = (select l.id from public.uninstall_requests l where l.entity_id = pc.entity_id and l.pc_id = pc.id
        order by l.created_at desc, l.sequence desc limit 1);
    perform app.note_uninstall(pc, null,
      format('approver User ID %s · too many tries', coalesce(nullif(approver_number, ''), 'left empty')));
    return jsonb_build_object('state', 'too_many', 'wait_seconds', counted.wait_seconds);
  end if;

  select * into approver from public.users u where u.entity_id = pc.entity_id and u.user_number = approver_number;
  why := case when approver.id is null then 'unknown' when not app.may_approve_uninstall(approver) then 'no_right' end;
  new_state := case when why is null then 'waiting' else 'refused' end;
  -- One question at a time for each PC, and the last one counts.
  update public.uninstall_requests r set state = 'refused', reason = 'replaced'
    where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'waiting' and r.id <> request;
  update public.sign_in_codes c set used_at = now()
    where c.entity_id = pc.entity_id and c.used_at is null and c.uninstall_id in (
      select r.id from public.uninstall_requests r where r.entity_id = pc.entity_id and r.pc_id = pc.id);
  if asked.id is null then
    insert into public.uninstall_requests (id, entity_id, sequence, pc_id, typed_number, approver_id, state, reason)
      values (request, pc.entity_id, app.next_number(pc.entity_id, 'uninstall'), pc.id, coalesce(approver_number, ''),
        case when why is null then approver.id end, new_state, why)
      returning * into asked;
  else
    update public.uninstall_requests r set tries = r.tries + 1, asked_at = now(), typed_number = coalesce(approver_number, ''),
        approver_id = case when why is null then approver.id end, state = new_state, reason = why
      where r.id = asked.id returning * into asked;
  end if;
  perform app.tell_uninstall(pc, asked);
  return jsonb_build_object('state', case when why is null then 'code_sent' else 'refused' end, 'tries_left', counted.tries_left);
end $$;

-- The approver told the person at the PC the code. `state` is "refused" for a wrong one, and `code_tries_left` is 0 when the
-- code can't be used any more.
create function public.device_uninstall_code(device_key text, request uuid, code_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  asked public.uninstall_requests;
  code_tries_left int;
  counted app.hit_answer;
begin
  select * into asked from public.uninstall_requests r where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.id = request;
  if asked.id is null then
    raise exception 'invalid';
  elsif asked.state in ('approved', 'removed') then
    return jsonb_build_object('state', 'approved');
  end if;
  code_tries_left := app.approve_uninstall(asked, device_uninstall_code.code_hash, null);
  if code_tries_left is null then
    return jsonb_build_object('state', 'approved');
  end if;
  counted := app.hit('uninstall ' || pc.id, 5, '1 hour', '1 hour');
  update public.uninstall_requests r set tries = r.tries + 1 where r.id = asked.id;
  return case when counted.wait_seconds > 0
    then jsonb_build_object('state', 'too_many', 'wait_seconds', counted.wait_seconds)
    else jsonb_build_object('state', 'refused', 'tries_left', counted.tries_left, 'code_tries_left', code_tries_left) end;
end $$;

-- The program's last message.
create function public.device_uninstall_done(device_key text, request uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc public.pcs;
begin
  -- The seats are held before the PC, as everywhere.
  perform app.hold_seats(k.entity_id) from public.device_keys k where k.key_hash = app.fingerprint(device_key);
  pc := app.pc_of_key(device_key);
  perform app.finish_uninstall(pc, request);
  return '{"done": true}';
end $$;

-- Approved on the site: the PC hears it at its next check-in.
create function app.uninstall_command(pc public.pcs) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', 'uninstall', 'id', r.id)), '[]')
  from public.uninstall_requests r where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'approved';
$$;

create or replace function app.commands_for(pc public.pcs) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  -- First, because it locks a live view before its recording, as everything else does.
  live constant jsonb := app.live_commands(pc);
begin
  return app.update_command(pc) || app.record_commands(pc) || live || app.uninstall_command(pc);
end $$;

-- As before, and with the time of the oldest thing that the PC still has to send.
drop function public.device_check_in(text, int, text, timestamptz, jsonb);
create function public.device_check_in(
  device_key text, settings_version int, program_version text, pc_clock timestamptz, account jsonb default null,
  unsent_since timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc public.pcs := app.pc_of_key(device_key);
  account_now uuid;
  settings_now jsonb;
  commands jsonb;
begin
  if pc_clock is null or coalesce(char_length(trim(program_version)), 0) not between 1 and 40 then
    raise exception 'invalid';
  end if;
  account_now := app.account_in_use(pc, case when app.may_record(pc) then account end);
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
  return jsonb_build_object(
    'server_time', clock_timestamp(),
    'wake_channel', app.wake_channel(pc.id),
    'settings', case when device_check_in.settings_version is distinct from pc.settings_version then
      jsonb_build_object('version', pc.settings_version) || settings_now end)
    || case when commands = '[]' then '{}' else jsonb_build_object('commands', commands) end;
end $$;

grant execute on function public.device_check_in(text, int, text, timestamptz, jsonb, timestamptz),
  public.device_uninstall_request(text, uuid, text, timestamptz, boolean), public.device_uninstall_code(text, uuid, text),
  public.device_uninstall_done(text, uuid) to anon;

--------------------------------------------------------------------------------------------------- what the site may call

-- For the site's server, just after a PC asked. Nothing when there is nobody to send a code to.
create function public.uninstall_code_send(request uuid, code_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  asked public.uninstall_requests;
begin
  select * into asked from public.uninstall_requests r where r.id = request for update;
  return case when app.can_be_approved(asked) then app.new_uninstall_code(asked, code_hash) end;
end $$;
-- The email with that code could not be sent.
create function public.uninstall_code_unsent(request uuid) returns void
language sql volatile security definer set search_path = '' as $$
  update public.uninstall_requests r set code_unsent = true where r.id = request and r.state = 'waiting';
$$;
grant execute on function public.uninstall_code_send(uuid, text), public.uninstall_code_unsent(uuid) to service_role;

-- As before, and a PC can also be named by its uninstall request.
create or replace function public.wake_channels(ids uuid[]) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(w.name), '{}') from app.wake_channels w
    where w.pc_id = any (ids) or w.pc_id in (select s.pc_id from public.live_view_sessions s where s.id = any (ids)
      union all select r.pc_id from public.recordings r where r.id = any (ids)
      union all select u.pc_id from public.uninstall_requests u where u.id = any (ids));
$$;

-- The question that the caller was asked, with its PC held as in the program's own calls.
create function app.my_uninstall(request uuid) returns public.uninstall_requests
language plpgsql volatile set search_path = '' as $$
declare
  me constant public.users := app.need_right('uninstall.approve');
  asked public.uninstall_requests;
begin
  perform from public.pcs p where p.entity_id = me.entity_id
    and p.id = (select r.pc_id from public.uninstall_requests r where r.entity_id = me.entity_id and r.id = request)
    for no key update;
  select * into asked from public.uninstall_requests r
    where r.entity_id = me.entity_id and r.id = request and r.approver_id = me.id for update;
  if asked.id is null then
    raise exception 'not_found';
  elsif not app.can_be_approved(asked) then
    raise exception 'expired';
  end if;
  return asked;
end $$;

create function public.uninstall_new_code(request uuid, code_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  asked constant public.uninstall_requests := app.my_uninstall(request);
begin
  if (app.hit('uninstall codes ' || asked.approver_id, 3, '5 minutes', '5 minutes')).wait_seconds > 0 then
    raise exception 'too_many_tries';
  end if;
  return app.new_uninstall_code(asked, code_hash);
end $$;

-- Answers how often this code can still be tried, or nothing when it was right.
create function public.uninstall_approve(request uuid, code_hash text) returns int
language plpgsql volatile security definer set search_path = '' as $$
begin
  return app.approve_uninstall(app.my_uninstall(request), code_hash, app.my_user_id());
end $$;

create function public.uninstall_list(page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('pcs.manage');
  mine constant uuid[] := app.my_pc_ids();
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'found', (select count(*) from public.uninstall_requests r where r.entity_id = me.entity_id and r.pc_id = any (mine)),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'pc', p.number, 'at', r.asked_at,
        'typed', r.typed_number, 'tries', r.tries, 'state', r.state, 'reason', r.reason,
        'approver', trim(u.first_name || ' ' || coalesce(u.last_name, '')), 'mine', coalesce(r.approver_id = me.id, false),
        'open', app.can_be_approved(r), 'late', r.asked_at <= now() - interval '24 hours', 'unsent', r.code_unsent) order by r.asked_at desc, r.sequence desc), '[]')
      from (select * from public.uninstall_requests q where q.entity_id = me.entity_id and q.pc_id = any (mine)
        order by q.asked_at desc, q.sequence desc limit 50 offset (greatest(page, 1)::bigint - 1) * 50) r
      join public.pcs p on p.id = r.pc_id left join public.users u on u.id = r.approver_id));
end $$;

grant execute on function public.uninstall_new_code(uuid, text), public.uninstall_approve(uuid, text),
  public.uninstall_list(int) to authenticated;

-- Each minute. The program says goodbye before it goes, but that message can get lost. A PC that was approved and then not
-- heard of for a day is gone, and its seat is free.
create function app.job_uninstalls() returns text
language plpgsql volatile set search_path = '' as $$
declare
  gone record;
  pc public.pcs;
begin
  for gone in
    select r.id, r.entity_id, r.pc_id from public.uninstall_requests r join public.pcs p on p.id = r.pc_id
    where r.state = 'approved' and greatest(r.approved_at, p.last_seen_at) < now() - interval '1 day'
    order by r.entity_id, r.id
  loop
    perform app.hold_seats(gone.entity_id);
    select * into pc from public.pcs p where p.id = gone.pc_id for no key update;
    -- It may have said goodbye, or come back, while this waited.
    if greatest(pc.last_seen_at, '-infinity') < now() - interval '1 day'
      and exists (select from public.uninstall_requests r where r.id = gone.id and r.state = 'approved') then
      perform app.finish_uninstall(pc, gone.id);
    end if;
  end loop;
  return null;
end $$;
insert into app.jobs (name) values ('uninstalls');
create index uninstall_requests_approved on public.uninstall_requests (approved_at) where state = 'approved';

-------------------------------------------------------------------------------------------------------- PCs without DayDesk

-- The two below are as before, without the PCs from which DayDesk was removed.
create or replace function app.choose_first_pcs(rollout public.program_rollouts) returns void
language sql volatile set search_path = '' as $$
  with online as (
    select p.id, exists (select from app.rollout_pcs c where c.rollout_id = rollout.id and c.pc_id = p.id) as chosen,
      app.version_parts(p.program_version) < app.version_parts(rollout.version) as older
    from public.pcs p join public.entities e on e.id = p.entity_id
    where p.last_seen_at > now() - interval '1 day' and p.removed_at is null and e.status <> 'cancelled'
  )
  insert into app.rollout_pcs (rollout_id, pc_id)
  select rollout.id, o.id from online o where o.older and not o.chosen
  order by md5(rollout.version || o.id)
  limit greatest(0, (select ceil(count(*) * 0.05) from online)
    - (select count(*) from app.rollout_pcs c where c.rollout_id = rollout.id));
$$;

create or replace function public.console_rollout(session_hash text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
  rollout constant public.program_rollouts := app.this_rollout();
begin
  if rollout.id is null then
    return null;
  end if;
  return to_jsonb(rollout) || to_jsonb(app.count_rollout(rollout)) || jsonb_build_object(
    'clean_since', app.clean_since(rollout),
    'chosen', (select count(*) from app.rollout_pcs c where c.rollout_id = rollout.id),
    'versions', (
      select coalesce(jsonb_agg(to_jsonb(v) order by v.pcs desc, v.version), '[]') from (
        select p.program_version as version, count(*) as pcs from public.pcs p join public.entities e on e.id = p.entity_id
        where e.status <> 'cancelled' and p.removed_at is null group by 1) v));
end $$;

-- The three below are as before, except that a PC from which DayDesk was removed is not in the list and can't be set up.
create or replace function public.pcs_page(show text default 'all', page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  seen constant uuid[] := app.my_pc_ids();
  mine constant uuid[] := array(
    select p.id from public.pcs p where p.entity_id = customer and p.id = any (seen) and p.removed_at is null);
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
    'removedAt', pc.removed_at, 'unsentSince', pc.unsent_since, 'areaId', pc.area_id, 'personId', pc.person_id,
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

create or replace function app.pc_to_manage(pc uuid) returns public.pcs
language plpgsql set search_path = '' as $$
declare
  mine constant uuid[] := app.my_pc_ids();
  found_pc public.pcs;
begin
  if not app.can('pcs.manage') then
    raise exception 'forbidden';
  end if;
  perform app.hold_seats(app.my_entity_id());
  select * into found_pc from public.pcs p
    where p.id = pc_to_manage.pc and p.entity_id = app.my_entity_id() and p.id = any (mine) and p.removed_at is null for update;
  if found_pc.id is null then
    raise exception 'not_found';
  end if;
  return found_pc;
end $$;
