-- M9: seats, the lock for an unpaid invoice, banners, support access, and new versions of the Windows program.

------------------------------------------------------------------------------------------------------------- the tables

-- The form makes the id, so sending it twice makes one request.
create table public.seat_requests (
  id uuid primary key,
  entity_id uuid not null references public.entities (id),
  sequence int not null check (sequence > 0),
  number text not null generated always as (
    'SR-' || lpad(sequence::text, greatest(2, length(sequence::text)), '0')) stored,
  requested_by uuid not null,
  pc_seats int not null check (pc_seats between 0 and 10000),
  work_seats int not null check (work_seats between 0 and 10000),
  state text not null default 'waiting' check (state in ('waiting', 'approved', 'declined')),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  unique (entity_id, sequence),
  foreign key (entity_id, requested_by) references public.users (entity_id, id),
  check (pc_seats + work_seats > 0),
  check ((state = 'waiting') = (decided_at is null))
);
create index seat_requests_person on public.seat_requests (entity_id, requested_by);
create index seat_requests_waiting on public.seat_requests (created_at) where state = 'waiting';
create trigger touch before update on public.seat_requests for each row execute function app.touch();

create table public.support_access (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  opened_by uuid not null,
  opened_at timestamptz not null default now(),
  ends_at timestamptz not null default now() + interval '24 hours',
  closed_at timestamptz,
  closed_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, opened_by) references public.users (entity_id, id),
  foreign key (entity_id, closed_by) references public.users (entity_id, id),
  check (ends_at <= opened_at + interval '24 hours'),
  check ((closed_at is null) = (closed_by is null))
);
comment on table public.support_access is 'When a customer let DayDesk support open its screenshots and recordings. Never live view.';
create index support_access_ends on public.support_access (entity_id, ends_at desc);
create index support_access_opener on public.support_access (entity_id, opened_by);
create index support_access_closer on public.support_access (entity_id, closed_by);
create trigger touch before update on public.support_access for each row execute function app.touch();

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  message text not null check (char_length(message) between 3 and 300),
  -- Empty for all customers.
  customers uuid[] check (cardinality(customers) between 1 and 1000),
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on),
  ended_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table public.announcements is 'Product-wide. Banners from DayDesk, for all customers or the chosen ones.';
create index announcements_last_day on public.announcements (ends_on);

create table public.program_versions (
  version text primary key check (version ~ '^[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}$'),
  file_hash text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
comment on table public.program_versions is 'Product-wide. Versions of the Windows program, and the SHA-256 fingerprint of each installer.';

create table public.program_rollouts (
  id uuid primary key default gen_random_uuid(),
  version text not null unique references public.program_versions (version),
  share int not null default 5 check (share in (5, 100)),
  state text not null default 'running' check (state in ('running', 'paused', 'stopped', 'replaced')),
  -- The last start. The clean day counts from here at the earliest.
  clean_from timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default now()
);
comment on table public.program_rollouts is 'Product-wide. How far each version has gone. "stopped" is DayDesk itself, "paused" is a Product Admin.';
create unique index program_rollouts_one on public.program_rollouts ((true)) where state <> 'replaced';

-- The PCs chosen for a rollout, when each was told to update, and when it came back with the new version.
create table app.rollout_pcs (
  rollout_id uuid not null references public.program_rollouts (id) on delete cascade,
  pc_id uuid not null references public.pcs (id) on delete cascade,
  given_at timestamptz,
  arrived_at timestamptz,
  primary key (rollout_id, pc_id)
);
create index rollout_pcs_pc on app.rollout_pcs (pc_id);

-- Emails that wait to be sent. The address is looked up when an email leaves, so none is kept here.
create table app.emails (
  id uuid primary key default gen_random_uuid(),
  event text not null,
  user_id uuid references public.users (id) on delete cascade,
  admin_id uuid references public.platform_admins (id) on delete cascade,
  facts jsonb not null,
  tries int not null default 0,
  next_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (num_nonnulls(user_id, admin_id) = 1)
);
create index emails_next on app.emails (next_at);

alter table app.counters drop constraint counters_kind_check;
alter table app.counters add constraint counters_kind_check check (kind in ('pc', 'seat_request'));

alter table public.payments add column grace_from date, add column reminded_on date;
comment on column public.payments.grace_from is 'The 7 days start again here, when a Product Admin unlocked the customer by hand.';

alter table public.alerts drop constraint alerts_type_check;
alter table public.alerts add constraint alerts_type_check check (type in ('tamper', 'unmatched_account', 'seat_waiting'));

alter table public.seat_requests enable row level security;
alter table public.support_access enable row level security;
alter table public.announcements enable row level security;
alter table public.program_versions enable row level security;
alter table public.program_rollouts enable row level security;

create policy seat_requests_read on public.seat_requests for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('subscription.view')));
create policy support_access_read on public.support_access for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('subscription.view')));
grant select on public.seat_requests, public.support_access to authenticated;

--------------------------------------------------------------------------------------------------------- email and audit

create function app.email_super_admins(customer uuid, event text, facts jsonb) returns void
language sql volatile set search_path = '' as $$
  insert into app.emails (event, user_id, facts)
  select email_super_admins.event, u.id, email_super_admins.facts
  from public.users u join public.roles r on r.id = u.role_id
  where u.entity_id = customer and r.base = 'super_admin' and u.status = 'active';
$$;

create function app.email_product_admins(event text, facts jsonb) returns void
language sql volatile set search_path = '' as $$
  insert into app.emails (event, admin_id, facts)
  select email_product_admins.event, a.id, email_product_admins.facts from public.platform_admins a where a.state = 'active';
$$;

-- The next emails to send, each with today's address. An email that isn't reported as sent is handed out again, 3 times in
-- all. One that is 2 days old would only confuse, so it is dropped.
create function public.emails_take() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  taken jsonb;
begin
  delete from app.emails where next_at <= now() and (tries >= 3 or created_at <= now() - interval '2 days');
  with these as (
    update app.emails set tries = tries + 1, next_at = now() + interval '10 minutes'
    where id in (select id from app.emails where next_at <= now() order by created_at limit 20 for update skip locked)
    returning *
  )
  select jsonb_agg(jsonb_build_object('id', t.id, 'event', t.event, 'email', coalesce(l.email, a.email),
      'name', coalesce(u.first_name, a.name), 'company', e.name, 'facts', t.facts) order by t.created_at)
    into taken
    from these t
    left join public.users u on u.id = t.user_id and u.status = 'active'
    left join public.user_logins l on l.user_id = u.id
    left join public.entities e on e.id = u.entity_id and e.status <> 'cancelled'
    left join public.platform_admins a on a.id = t.admin_id and a.state = 'active'
    where (l.email is not null and e.id is not null) or a.id is not null;
  return coalesce(taken, '[]');
end $$;

create function public.email_sent(email uuid) returns void
language sql volatile security definer set search_path = '' as $$
  delete from app.emails where id = email;
$$;

-- What DayDesk does by itself, in the console's log and, for a customer, in the customer's own.
create function app.write_system_audits(action text, detail text, customer uuid default null) returns void
language plpgsql volatile set search_path = '' as $$
begin
  insert into public.platform_audit (admin_name, action, entity_id, detail)
    values ('DayDesk', write_system_audits.action, customer, write_system_audits.detail);
  if customer is not null then
    perform app.write_audit(customer, null, action, 'entity', customer, null, null, detail, 'system');
  end if;
end $$;

----------------------------------------------------------------------------------------------------------------- seats

-- Two PCs that ask at the same moment can't both get the last seat. Whoever also locks PCs holds the seats first, so that
-- two of them never wait for each other.
create function app.hold_seats(customer uuid) returns void
language sql volatile set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('seats ' || customer, 0));
$$;

-- As before, with the seats held first.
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
    where p.id = pc_to_manage.pc and p.entity_id = app.my_entity_id() and p.id = any (mine) for update;
  if found_pc.id is null then
    raise exception 'not_found';
  end if;
  return found_pc;
end $$;

create or replace function app.pcs_follow_person() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  pc record;
begin
  if new.status = 'deactivated' and old.status <> 'deactivated' then
    perform app.hold_seats(new.entity_id);
    update public.pc_accounts a set person_id = null where a.entity_id = new.entity_id and a.person_id = new.id;
    for pc in
      update public.pcs p set seat_state = 'unassigned', pc_use = null, ownership = null, person_id = null
        where p.entity_id = new.entity_id and p.person_id = new.id returning p.id, p.number
    loop
      perform app.write_audit(new.entity_id, app.my_user_id(), 'PC unassigned', 'pc', pc.id, null, null,
        pc.number || ': its person left', 'system');
    end loop;
  elsif new.area_id is distinct from old.area_id then
    update public.pcs p set location_id = new.home_location_id, area_id = new.area_id
      where p.entity_id = new.entity_id and p.person_id = new.id;
  end if;
  return null;
end $$;

-- The seat a PC gets when it is set up. It keeps the one it has.
create or replace function app.seat_for(pc public.pcs) returns text
language plpgsql volatile set search_path = '' as $$
begin
  if pc.seat_state = 'ok' then
    return 'ok';
  end if;
  perform app.hold_seats(pc.entity_id);
  return case when
    (select count(*) from public.pcs p where p.entity_id = pc.entity_id and p.seat_state = 'ok')
      < coalesce((app.current_term(pc.entity_id)).pc_seats, 0)
    then 'ok' else 'waiting' end;
end $$;

-- Gives free seats to waiting PCs, lowest number first. With fewer seats than PCs, the newest ones wait.
create function app.settle_seats(customer uuid) returns void
language plpgsql volatile set search_path = '' as $$
begin
  perform app.hold_seats(customer);
  perform set_config('app.settling_seats', 'on', true);
  update public.pcs p set seat_state = ranked.seat
  from (
    select q.id, case when row_number() over (order by q.seat_state = 'ok' desc, q.sequence)
      <= coalesce((app.current_term(customer)).pc_seats, 0) then 'ok' else 'waiting' end as seat
    from public.pcs q where q.entity_id = customer and q.seat_state <> 'unassigned'
  ) ranked
  where p.id = ranked.id and p.seat_state <> ranked.seat;
  perform set_config('app.settling_seats', '', true);
end $$;

-- One email a day says it. Every PC has its own alert.
create function app.seat_waits() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from public.alerts a
    where a.entity_id = new.entity_id and a.type = 'seat_waiting' and a.fired_at > now() - interval '1 day')
  then
    perform app.email_super_admins(new.entity_id, 'seat_waiting', jsonb_build_object('pc', new.number));
  end if;
  perform app.raise_alert(new, 'seat_waiting', now());
  return null;
end $$;
create trigger seat_waits_from_the_start after insert on public.pcs
  for each row when (new.seat_state = 'waiting') execute function app.seat_waits();
create trigger seat_waits after update of seat_state on public.pcs
  for each row when (new.seat_state = 'waiting' and old.seat_state <> 'waiting') execute function app.seat_waits();

create function app.seat_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('app.settling_seats', true), '') = '' then
    perform app.settle_seats(new.entity_id);
  end if;
  return null;
end $$;
create trigger seat_changed after update of seat_state on public.pcs
  for each row when (old.seat_state <> new.seat_state) execute function app.seat_changed();

create function app.pcs_came_or_went() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.settle_seats(c.entity_id) from (select distinct entity_id from changed where seat_state <> 'unassigned') c;
  return null;
end $$;
create trigger pcs_came after insert on public.pcs
  referencing new table as changed for each statement execute function app.pcs_came_or_went();
create trigger pcs_went after delete on public.pcs
  referencing old table as changed for each statement execute function app.pcs_came_or_went();

create function app.paid_seats_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.settle_seats(coalesce(new.entity_id, old.entity_id));
  return null;
end $$;
create trigger paid_seats_changed after insert or delete or update of pc_seats, term_start, term_end, status
  on public.subscriptions for each row execute function app.paid_seats_changed();

-- A term can begin while a customer is locked, and the morning's job leaves locked customers alone.
create function app.customer_opened() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.settle_seats(new.id);
  return null;
end $$;
create trigger customer_opened after update of status on public.entities
  for each row when (new.status = 'active' and old.status <> 'active') execute function app.customer_opened();

create function app.work_seats_used(customer uuid) returns int
language sql stable set search_path = '' as $$
  select count(*)::int from public.users u
  where u.entity_id = customer and u.has_work_login and u.status in ('invited', 'active');
$$;

-- True while one more person can get a Work login.
create function app.work_seat_free(customer uuid) returns boolean
language plpgsql volatile set search_path = '' as $$
begin
  perform app.hold_seats(customer);
  return app.work_seats_used(customer) < coalesce((app.current_term(customer)).work_seats, 0);
end $$;

create function app.request_words(asked public.seat_requests) returns text
language sql immutable set search_path = '' as $$
  select format('%s: %s PC seats, %s Work seats', asked.number, asked.pc_seats, asked.work_seats);
$$;

create function public.seats_request(request_id uuid, pc_seats int, work_seats int) returns text
language plpgsql volatile security definer set search_path = '' as $$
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
  perform app.need(term.id is not null and pc_seats between 0 and 10000 and pc_seats + work_seats <> 0
    and (pc_seats = 0 or term.pc_seats > 0), 'pc_seats');
  perform app.need(work_seats between 0 and 10000 and (work_seats = 0 or term.work_seats > 0), 'work_seats');
  if (select count(*) >= 5 from public.seat_requests r where r.entity_id = customer and r.state = 'waiting') then
    raise exception 'limit_reached';
  end if;
  insert into public.seat_requests (id, entity_id, sequence, requested_by, pc_seats, work_seats)
    values (request_id, customer, app.next_number(customer, 'seat_request'), app.my_user_id(),
      seats_request.pc_seats, seats_request.work_seats)
    returning * into asked;
  perform app.write_audit(customer, app.my_user_id(), 'Seats requested', 'seat_request', asked.id, null, null,
    app.request_words(asked));
  perform app.email_product_admins('seats_requested', jsonb_build_object('number', asked.number,
    'company', (select name from public.entities where id = customer), 'pc_seats', asked.pc_seats, 'work_seats', asked.work_seats));
  return asked.number;
end $$;
grant execute on function public.seats_request(uuid, int, int) to authenticated;

-- Seats that were approved count from now, in this term and in one that was renewed early. The invoice is made by hand.
create function public.seats_decide(session_hash text, request uuid, approve boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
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
      pc_seats = case when s.pc_seats > 0 then least(s.pc_seats + asked.pc_seats, 100000) else 0 end,
      work_seats = case when s.work_seats > 0 then least(s.work_seats + asked.work_seats, 100000) else 0 end
      where s.entity_id = company.id and s.status = 'active'
        and s.term_start >= (app.current_term(company.id)).term_start;
  end if;
  perform app.write_both_audits(session, company.id, case when approve then 'Seats approved' else 'Seats declined' end,
    app.request_words(asked));
  perform app.email_super_admins(company.id, case when approve then 'seats_approved' else 'seats_declined' end,
    jsonb_build_object('number', asked.number, 'pc_seats', asked.pc_seats, 'work_seats', asked.work_seats));
end $$;

create function public.console_seat_requests(session_hash text, page int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  return jsonb_build_object('total', (select count(*) from public.seat_requests), 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'customer_id', e.id, 'customer', e.name,
      'pc_seats', r.pc_seats, 'work_seats', r.work_seats, 'paid_pc_seats', term.pc_seats, 'paid_work_seats', term.work_seats,
      'state', r.state, 'asked_at', r.created_at, 'decided_at', r.decided_at)
      order by r.state = 'waiting' desc, r.created_at desc, r.id), '[]')
    from (select * from public.seat_requests order by state = 'waiting' desc, created_at desc, id
      limit 50 offset (greatest(page, 1) - 1) * 50) r
    join public.entities e on e.id = r.entity_id
    left join lateral app.current_term(e.id) term on true));
end $$;

------------------------------------------------------------------------------------------------------ an unpaid invoice

-- The invoice that has waited longest after its day, and how many of the 7 days are used. They begin on the due day, or
-- later: when the invoice was entered, or when the customer was unlocked by hand. Empty when nothing is late.
create type app.late_invoice as (
  id uuid, number text, amount numeric, currency text, overdue_days int, late_days int, reminded_on date);
create function app.late_invoice_of(customer uuid) returns app.late_invoice
language sql stable set search_path = '' as $$
  select (p.id, p.invoice_number, p.amount, p.currency, app.today() - p.due_on,
    app.today() - greatest(p.due_on, p.grace_from, (p.created_at at time zone 'Asia/Kolkata')::date), p.reminded_on)::app.late_invoice
  from public.payments p
  where p.entity_id = customer and p.status = 'due' and p.due_on < app.today()
  order by p.due_on, p.created_at limit 1;
$$;

create function app.late_invoice_facts(late app.late_invoice) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('number', late.number, 'amount', late.amount, 'currency', late.currency,
    'overdue_days', late.overdue_days, 'days_left', greatest(7 - late.late_days, 0));
$$;

-- Every morning: 7 days of grace with an email on days 1, 4 and 7, then the lock. An email that was missed goes out the
-- next time, and without one nobody is locked. Seats of a term that begins today count.
create function app.job_subscription() returns text
language plpgsql volatile set search_path = '' as $$
declare
  company public.entities;
  late app.late_invoice;
  reminded_after int;
begin
  for company in select * from public.entities where status = 'active' order by id for no key update loop
    perform app.settle_seats(company.id);
    late := app.late_invoice_of(company.id);
    -- On which of the 7 days the last email went out. Below 1 for none.
    reminded_after := coalesce(late.late_days - (app.today() - late.reminded_on), 0);
    if late.late_days > 7 and reminded_after between 1 and late.late_days - 1 then
      update public.entities set status = 'locked', locked_at = now() where id = company.id;
      perform app.write_system_audits('Customer locked', format('Invoice %s is unpaid', late.number), company.id);
      perform app.email_super_admins(company.id, 'account_locked', app.late_invoice_facts(late));
    elsif reminded_after < (select max(d) from unnest('{1,4,7}'::int[]) d where d <= late.late_days) then
      update public.payments set reminded_on = app.today() where id = late.id;
      perform app.email_super_admins(company.id, 'invoice_reminder', app.late_invoice_facts(late));
    end if;
  end loop;
  return null;
end $$;

create or replace function public.customer_unlock(session_hash text, customer uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  company constant public.entities := app.held_customer(customer);
begin
  if company.status = 'locked' then
    update public.entities set status = 'active', locked_at = null where id = company.id;
    update public.payments set grace_from = app.today() where entity_id = company.id and status = 'due' and due_on < app.today();
    perform app.write_both_audits(session, company.id, 'Customer unlocked');
  end if;
end $$;

-- A locked customer's PCs go on for 15 days, so that a late payment leaves no gap.
create function app.may_record(pc public.pcs) returns boolean
language sql stable set search_path = '' as $$
  select pc.seat_state = 'ok' and not exists (
    select from public.entities e where e.id = pc.entity_id and e.locked_at <= now() - interval '15 days');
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
              else app.account_settings(coalesce(pc.person_id, a.person_id)) end
          order by app.account_name(a.name), a.id)
        from public.pc_accounts a
        where a.pc_id = pc.id and (a.is_work_account or (pc.pc_use = 'multi_user' and a.person_id is not null))), '[]'),
      'otherAccounts', case when pc.ownership = 'employee' then jsonb_build_object('record', false)
        else app.account_settings(pc.person_id) end) end
  from public.entities e where e.id = pc.entity_id;
$$;

-- As before, and nothing after the 15 days is kept, whatever a PC sends.
create or replace function public.device_upload_batch(
  device_key text, batch_id uuid, events jsonb, minutes jsonb default '[]', apps jsonb default '[]',
  hardware jsonb default null, notices jsonb default '[]'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  refused uuid[];
  refused_minutes jsonb := '[]';
begin
  if batch_id is null then
    raise exception 'invalid';
  end if;
  perform app.check_list(events, 500, true);
  perform app.check_list(coalesce(minutes, '[]'), 1500, false);
  perform app.check_list(coalesce(apps, '[]'), 1000, true);
  perform app.check_list(coalesce(notices, '[]'), 50, true);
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
  end if;
  if jsonb_array_length(coalesce(apps, '[]')) > 0 then
    refused := refused || app.save_apps(pc, apps);
  end if;
  return jsonb_build_object('refused', refused, 'refused_minutes', refused_minutes);
end $$;

create or replace function app.credit(pc uuid, print text, at timestamptz)
returns table (person_id uuid, location_id uuid, area_id uuid)
language sql stable set search_path = '' as $$
  select who.person_id, w.location_id, w.area_id
  from public.pc_assignments w
  left join public.pc_accounts a on a.pc_id = pc and a.fingerprint = print
  left join public.pc_assignments m on m.pc_id = pc and m.account_id = a.id and w.pc_use = 'multi_user'
    and m.starts_at <= at and coalesce(m.ends_at > at, true)
  cross join lateral (select coalesce(w.person_id, m.person_id) as person_id) who
  left join public.users u on u.id = who.person_id
  where w.pc_id = pc and w.account_id is null and w.starts_at <= at and coalesce(w.ends_at > at, true)
    and (w.ownership = 'company'
      or (coalesce(a.is_work_account, false) and (w.pc_use <> 'multi_user' or m.person_id is not null)))
    and coalesce(u.is_monitored, true)
    and not exists (select from public.entities e where e.id = w.entity_id and e.locked_at + interval '15 days' <= at);
$$;

-- Every night: how many PCs reported in the day before.
create function app.job_usage() returns text
language sql volatile set search_path = '' as $$
  insert into public.usage_events (entity_id, day, pcs_reporting)
  select e.id, app.today() - 1, (
    select count(*) from public.pcs p where p.entity_id = e.id and p.last_seen_at > now() - interval '1 day')
  from public.entities e where e.status <> 'cancelled'
  on conflict (entity_id, day) do update set pcs_reporting = excluded.pcs_reporting;
  select null::text;
$$;

--------------------------------------------------------------------------------------------------------------- banners

create function public.banner_publish(session_hash text, request_id uuid, typed jsonb) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  before constant jsonb := app.answered_before(request_id);
  words constant text := trim(typed ->> 'message');
  everyone constant boolean := typed -> 'everyone' = 'true';
  chosen uuid[];
  made public.announcements;
begin
  if before is not null then
    return before ->> 'id';
  end if;
  perform app.need(char_length(words) between 3 and 300, 'message');
  -- Employees see it too (03-screens.md section 4). The notice on every PC tells them what is recorded.
  perform app.need(words !~*
    '\m(monitor|surveil|spy|captur|screen ?shot|screen ?record|record(ing|ed)|live view|watch|track(ing|ed)|key ?(stroke|log))',
    'message_about_monitoring');
  perform app.need(pg_input_is_valid(typed ->> 'starts_on', 'date'), 'starts_on');
  perform app.need(pg_input_is_valid(typed ->> 'ends_on', 'date'), 'ends_on');
  perform app.need((typed ->> 'ends_on')::date >= greatest((typed ->> 'starts_on')::date, app.today()), 'ends_on');
  if not coalesce(everyone, false) then
    perform app.need(jsonb_typeof(typed -> 'customers') = 'array', 'customers');
    select array_agg(e.id order by e.name) into chosen
      from public.entities e where e.org_id in (select jsonb_array_elements_text(typed -> 'customers'));
    perform app.need(cardinality(chosen) = (
      select count(distinct c) from jsonb_array_elements_text(typed -> 'customers') c), 'customers');
  end if;
  insert into public.announcements (message, customers, starts_on, ends_on)
    values (words, chosen, (typed ->> 'starts_on')::date, (typed ->> 'ends_on')::date) returning * into made;
  perform app.write_platform_audit(session.admin_id, 'Banner published', null, made.message, null,
    jsonb_build_object('starts_on', made.starts_on, 'ends_on', made.ends_on,
      'customers', coalesce((select string_agg(e.name, ', ' order by e.name) from public.entities e where e.id = any (chosen)),
        'All customers')),
    host(session.ip), session.device);
  perform app.keep_answer(request_id, jsonb_build_object('id', made.id));
  return made.id;
end $$;

create function public.banner_end(session_hash text, banner uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  words text;
begin
  update public.announcements set ended_at = now() where id = banner and ended_at is null returning message into words;
  if found then
    perform app.write_platform_audit(
      session.admin_id, 'Banner ended', null, words, ip => host(session.ip), device => session.device);
  end if;
end $$;

create function public.console_banners(session_hash text, page int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  return jsonb_build_object('total', (select count(*) from public.announcements), 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'message', a.message, 'starts_on', a.starts_on,
      'ends_on', a.ends_on,
      'customers', (select string_agg(e.name, ', ' order by e.name) from public.entities e where e.id = any (a.customers)),
      'state', case when a.ended_at is not null or a.ends_on < app.today() then 'ended'
        when a.starts_on > app.today() then 'later' else 'showing' end)
      order by a.created_at desc, a.id), '[]')
    from (select * from public.announcements order by created_at desc, id limit 50 offset (greatest(page, 1) - 1) * 50) a));
end $$;

-- What stands at the top of every page: the unpaid invoice, for Super Admins, and then DayDesk's banners, newest first. Its
-- id changes every day, so an unpaid invoice that was closed is back the next morning.
create function public.notices() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  late app.late_invoice;
  notes jsonb := '[]';
begin
  if customer is null then
    return notes;
  end if;
  if app.can('subscription.view') then
    late := app.late_invoice_of(customer);
    if late.id is not null then
      notes := jsonb_build_array(jsonb_build_object('id', format('invoice-%s-%s', late.id, late.overdue_days), 'text', format(
        'Your DayDesk invoice is %s overdue. Pay %s to avoid a lock. Everything works until then.',
        late.overdue_days || case late.overdue_days when 1 then ' day' else ' days' end,
        case when late.late_days >= 7 then 'today'
          else 'within ' || 7 - late.late_days || case late.late_days when 6 then ' day' else ' days' end end)));
    end if;
  end if;
  return notes || (
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'text', a.message) order by a.created_at desc, a.id), '[]')
    from public.announcements a
    where app.today() between a.starts_on and a.ends_on and a.ended_at is null
      and (a.customers is null or customer = any (a.customers)));
end $$;
grant execute on function public.notices() to authenticated;

-- What the Subscription page and the list of PCs show. Empty for a company without a plan.
create function public.subscription() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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
    'pc_seats', term.pc_seats, 'pc_price', term.pc_price, 'work_seats', term.work_seats, 'work_price', term.work_price,
    'monthly_total',
      round((term.pc_seats * term.pc_price + term.work_seats * term.work_price) * (100 - term.discount_percent) / 100, 2),
    'pcs_used', (select count(*) from public.pcs p where p.entity_id = customer and p.seat_state = 'ok'),
    'pcs_waiting', (select count(*) from public.pcs p where p.entity_id = customer and p.seat_state = 'waiting'),
    'work_used', app.work_seats_used(customer),
    'paid_until', (select max(p.covers_until) from public.payments p where p.entity_id = customer and p.status = 'paid'),
    'overdue', (app.late_invoice_of(customer)).id is not null,
    'requests', (
      select coalesce(jsonb_agg(jsonb_build_object('number', r.number, 'at', r.created_at,
        'by', concat_ws(' ', u.first_name, u.last_name), 'pc_seats', r.pc_seats, 'work_seats', r.work_seats,
        'state', r.state) order by r.sequence desc), '[]')
      from (select * from public.seat_requests where entity_id = customer order by sequence desc limit 50) r
      join public.users u on u.id = r.requested_by));
end $$;
grant execute on function public.subscription() to authenticated;

-------------------------------------------------------------------------------------------------------- support access

create function app.open_support_access(customer uuid) returns public.support_access
language sql stable set search_path = '' as $$
  select a from public.support_access a join public.entities e on e.id = a.entity_id
  where a.entity_id = customer and a.closed_at is null and a.ends_at > now()
    -- Nobody in a locked company could end it.
    and e.status = 'active'
  order by a.ends_at desc limit 1;
$$;

create function public.support_access_open() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  company public.entities;
begin
  if not app.can('subscription.manage') then
    raise exception 'forbidden';
  end if;
  company := app.held_customer(app.my_entity_id());
  if (app.open_support_access(company.id)).id is null then
    insert into public.support_access (entity_id, opened_by) values (company.id, app.my_user_id());
    perform app.write_audit(company.id, app.my_user_id(), 'Support access', 'entity', company.id, null, null,
      'Switched on for 24 hours');
  end if;
end $$;

create function public.support_access_close() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  company public.entities;
begin
  if not app.can('subscription.manage') then
    raise exception 'forbidden';
  end if;
  company := app.held_customer(app.my_entity_id());
  update public.support_access set closed_at = now(), closed_by = app.my_user_id()
    where id = (app.open_support_access(company.id)).id;
  if found then
    perform app.write_audit(company.id, app.my_user_id(), 'Support access', 'entity', company.id, null, null,
      'Switched off early');
  end if;
end $$;
grant execute on function public.support_access_open(), public.support_access_close() to authenticated;

-- Everything that shows a customer's screenshots or recordings in the console asks this first. Live view has no such door.
create function public.console_media(session_hash text, customer uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  company constant public.entities := app.held_customer(customer);
  access constant public.support_access := app.open_support_access(company.id);
begin
  if access.id is null then
    raise exception 'media_locked';
  end if;
  perform app.write_both_audits(session, company.id, 'Support opened media');
  return jsonb_build_object('customer', company.name, 'ends_at', access.ends_at);
end $$;

create function public.console_support(session_hash text, page int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  return jsonb_build_object('total', (select count(*) from public.entities where status <> 'cancelled'), 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'ends_at', e.ends_at)
      order by e.ends_at nulls last, e.name, e.id), '[]')
    from (
      select c.id, c.name, (app.open_support_access(c.id)).ends_at from public.entities c where c.status <> 'cancelled'
      order by 3 nulls last, 2, 1 limit 50 offset (greatest(page, 1) - 1) * 50) e));
end $$;

---------------------------------------------------------------------------------------- new versions of the program

-- 0.10.0 is newer than 0.9.0. Empty for what isn't a version, so nothing is newer or older than it.
create function app.version_parts(version text) returns int[]
language sql immutable set search_path = '' as $$
  select case when version ~ '^[0-9]{1,5}(\.[0-9]{1,5}){1,3}$' then string_to_array(version, '.')::int[] end;
$$;

create function app.this_rollout() returns public.program_rollouts
language sql stable set search_path = '' as $$
  select r from public.program_rollouts r where r.state <> 'replaced';
$$;

-- 5% of the PCs that reported in the last day, at least one. The version's name mixes them, so it isn't always the same PCs
-- that go first. A PC that was chosen stays chosen.
create function app.choose_first_pcs(rollout public.program_rollouts) returns void
language sql volatile set search_path = '' as $$
  with online as (
    select p.id, exists (select from app.rollout_pcs c where c.rollout_id = rollout.id and c.pc_id = p.id) as chosen,
      app.version_parts(p.program_version) < app.version_parts(rollout.version) as older
    from public.pcs p join public.entities e on e.id = p.entity_id
    where p.last_seen_at > now() - interval '1 day' and e.status <> 'cancelled'
  )
  insert into app.rollout_pcs (rollout_id, pc_id)
  select rollout.id, o.id from online o where o.older and not o.chosen
  order by md5(rollout.version || o.id)
  limit greatest(0, (select ceil(count(*) * 0.05) from online)
    - (select count(*) from app.rollout_pcs c where c.rollout_id = rollout.id));
$$;

-- What a PC is told when it checks in. It also notes that the PC was told, and that it came back with the new version.
create function app.commands_for(pc public.pcs) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  rollout constant public.program_rollouts := app.this_rollout();
begin
  if rollout.id is null then
    return '[]';
  end if;
  if pc.program_version = rollout.version then
    update app.rollout_pcs set arrived_at = clock_timestamp()
      where rollout_id = rollout.id and pc_id = pc.id and given_at is not null and arrived_at is null;
    return '[]';
  end if;
  if rollout.state <> 'running'
    or not coalesce(app.version_parts(pc.program_version) < app.version_parts(rollout.version), false)
    or (rollout.share < 100
      and not exists (select from app.rollout_pcs c where c.rollout_id = rollout.id and c.pc_id = pc.id))
  then
    return '[]';
  end if;
  insert into app.rollout_pcs as c (rollout_id, pc_id, given_at) values (rollout.id, pc.id, clock_timestamp())
    on conflict (rollout_id, pc_id) do update set given_at = excluded.given_at where c.given_at is null;
  return (select jsonb_build_array(jsonb_build_object('name', 'update', 'version', v.version, 'sha256', v.file_hash))
    from public.program_versions v where v.version = rollout.version);
end $$;

-- As before, with what the PC should do besides its settings.
create or replace function public.device_check_in(
  device_key text, settings_version int, program_version text, pc_clock timestamptz, account jsonb default null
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
    'settings', case when device_check_in.settings_version is distinct from pc.settings_version then
      jsonb_build_object('version', pc.settings_version) || settings_now end)
    || case when commands = '[]' then '{}' else jsonb_build_object('commands', commands) end;
end $$;

-- A PC is silent when it hasn't reported since 10 minutes after it was told, and an hour has passed.
create function app.went_silent(told_at timestamptz, seen_at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select told_at < now() - interval '1 hour' and coalesce(seen_at < told_at + interval '10 minutes', true);
$$;

create type app.rollout_count as (given int, arrived int, bad int);
create function app.count_rollout(rollout public.program_rollouts) returns app.rollout_count
language sql stable set search_path = '' as $$
  select (count(*), count(c.arrived_at), count(*) filter (where app.went_silent(c.given_at, p.last_seen_at) or exists (
    select from public.pc_events v where v.entity_id = p.entity_id and v.pc_id = p.id and v.kind = 'tamper'
      and v.happened_at >= greatest(c.given_at, rollout.clean_from))))::app.rollout_count
  from app.rollout_pcs c join public.pcs p on p.id = c.pc_id
  where c.rollout_id = rollout.id and c.given_at is not null;
$$;

-- The clean day counts from the first PC that has the version, or from the last start. Empty while no PC has it.
create function app.clean_since(rollout public.program_rollouts) returns timestamptz
language sql stable set search_path = '' as $$
  select case when min(c.arrived_at) is not null then greatest(min(c.arrived_at), rollout.clean_from) end
  from app.rollout_pcs c where c.rollout_id = rollout.id;
$$;

-- Every 15 minutes. While it looks, PCs can still be told, so it doesn't lock the rollout whole. More than 2% of the updated PCs that stop or go silent end the rollout. A clean day opens it to all.
create function app.job_rollout() returns text
language plpgsql volatile set search_path = '' as $$
declare
  rollout public.program_rollouts;
  counted app.rollout_count;
begin
  select * into rollout from public.program_rollouts where state = 'running' for no key update;
  if rollout.id is null then
    return null;
  end if;
  counted := app.count_rollout(rollout);
  if counted.bad > counted.given * 0.02 then
    update public.program_rollouts set state = 'stopped' where id = rollout.id;
    perform app.write_system_audits('Update stopped',
      format('%s: %s of %s PCs stopped or went silent', rollout.version, counted.bad, counted.given));
    perform app.email_product_admins('rollout_stopped',
      jsonb_build_object('version', rollout.version, 'bad', counted.bad, 'given', counted.given));
  elsif rollout.share = 5 and app.clean_since(rollout) <= clock_timestamp() - interval '24 hours' then
    update public.program_rollouts set share = 100 where id = rollout.id;
    perform app.write_system_audits('Update sent to all PCs', rollout.version);
  elsif rollout.share = 5 then
    perform app.choose_first_pcs(rollout);
  end if;
  return null;
end $$;

create function public.rollout_start(session_hash text, request_id uuid, typed jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  before constant jsonb := app.answered_before(request_id);
  new_version constant text := trim(typed ->> 'version');
  fingerprint constant text := lower(trim(typed ->> 'file_hash'));
  rollout public.program_rollouts;
begin
  if before is not null then
    return;
  end if;
  perform app.need(new_version ~ '^[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}$', 'version');
  perform app.need(fingerprint ~ '^[0-9a-f]{64}$', 'file_hash');
  -- One at a time, or two versions could both be the newest.
  perform pg_advisory_xact_lock(hashtextextended('rollout', 0));
  if exists (select from public.program_versions v where app.version_parts(v.version) >= app.version_parts(new_version)) then
    raise exception 'duplicate: version';
  end if;
  update public.program_rollouts set state = 'replaced' where state <> 'replaced';
  insert into public.program_versions (version, file_hash) values (new_version, fingerprint);
  insert into public.program_rollouts (version) values (new_version) returning * into rollout;
  perform app.choose_first_pcs(rollout);
  perform app.write_platform_audit(session.admin_id, 'Update started', null, new_version || ' to 5% of the PCs',
    ip => host(session.ip), device => session.device);
  perform app.keep_answer(request_id, '{}');
end $$;

create function app.held_rollout(states text[]) returns public.program_rollouts
language plpgsql volatile set search_path = '' as $$
declare
  rollout public.program_rollouts;
begin
  select * into rollout from public.program_rollouts where state <> 'replaced' for no key update;
  if rollout.id is null or rollout.state <> all (states) then
    raise exception 'in_use';
  end if;
  return rollout;
end $$;

create function public.rollout_all(session_hash text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  rollout constant public.program_rollouts := app.held_rollout('{running}');
begin
  update public.program_rollouts set share = 100 where id = rollout.id;
  perform app.write_platform_audit(session.admin_id, 'Update sent to all PCs', null, rollout.version,
    ip => host(session.ip), device => session.device);
end $$;

create function public.rollout_pause(session_hash text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  rollout constant public.program_rollouts := app.held_rollout('{running}');
begin
  update public.program_rollouts set state = 'paused' where id = rollout.id;
  perform app.write_platform_audit(session.admin_id, 'Update paused', null, rollout.version,
    ip => host(session.ip), device => session.device);
end $$;

-- Goes on with 5% and a new clean day. A PC that went silent before no longer counts, or it would stop the rollout again.
create function public.rollout_resume(session_hash text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  rollout constant public.program_rollouts := app.held_rollout('{paused,stopped}');
begin
  update public.program_rollouts set state = 'running', share = 5, clean_from = clock_timestamp() where id = rollout.id;
  delete from app.rollout_pcs c using public.pcs p
    where c.rollout_id = rollout.id and p.id = c.pc_id and app.went_silent(c.given_at, p.last_seen_at);
  perform app.write_platform_audit(session.admin_id, 'Update resumed', null, rollout.version || ' to 5% of the PCs',
    ip => host(session.ip), device => session.device);
end $$;

create function public.console_rollout(session_hash text) returns jsonb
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
        where e.status <> 'cancelled' group by 1) v));
end $$;

----------------------------------------------------------------------------------------------------- when each job runs

insert into app.jobs (name) values ('subscription'), ('usage'), ('rollout');

-- The last time that a clock in India showed this time of day.
create function app.last_time(clock time, at timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select (((at at time zone 'Asia/Kolkata') - clock)::date + clock) at time zone 'Asia/Kolkata';
$$;

create function app.job_is_due(job text, last_done timestamptz, at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select case job
    when 'subscription' then last_done < app.last_time('06:00', at)
    when 'usage' then last_done < app.last_time('03:00', at)
    when 'slices' then last_done <= at - interval '1 day'
    when 'rollout' then last_done <= at - interval '15 minutes'
    when 'day_close' then last_done <= at - interval '5 minutes'
    else last_done <= at end;
$$;

-- As before, with the times in one place.
create or replace function public.jobs_run() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  job record;
  problem text;
  failing jsonb := '[]';
begin
  if not pg_try_advisory_xact_lock(hashtextextended('jobs_run', 0)) then
    return failing;
  end if;
  for job in
    select j.name, j.failed_times from app.jobs j
    where j.last_done_at is null or j.failed_times > 0 or app.job_is_due(j.name, j.last_done_at, now())
    order by j.name
  loop
    begin
      execute format('select app.%I()', 'job_' || job.name) into problem;
      if problem is not null then
        failing := failing || jsonb_build_object('job', job.name, 'problem', problem);
      end if;
      update app.jobs j set last_done_at = now(), failed_times = 0, last_problem = null where j.name = job.name;
    exception when query_canceled or others then
      update app.jobs j set failed_times = j.failed_times + 1, last_problem = sqlstate || ' ' || left(sqlerrm, 200)
        where j.name = job.name;
      if job.failed_times = 2 then
        failing := failing || jsonb_build_object('job', job.name, 'problem', sqlstate);
      end if;
      exit when sqlstate = '57014';
    end;
  end loop;
  return failing;
end $$;

grant execute on function
  public.emails_take(), public.email_sent(uuid), public.seats_decide(text, uuid, boolean),
  public.console_seat_requests(text, int), public.banner_publish(text, uuid, jsonb), public.banner_end(text, uuid),
  public.console_banners(text, int), public.console_media(text, uuid), public.console_support(text, int),
  public.rollout_start(text, uuid, jsonb), public.rollout_all(text), public.rollout_pause(text),
  public.rollout_resume(text), public.console_rollout(text)
  to service_role;
