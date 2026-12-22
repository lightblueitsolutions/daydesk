-- M8: the Product Admin Console. Its sign-in, its activity log, and customers with their subscriptions and payments.
--
-- DayDesk's own team is kept apart from customers: other tables, other sessions, another log. None of the functions
-- here is open to a browser. DayDesk's server calls them, and each one first checks the console session it is given.

---------------------------------------------------------------------------------------------------------- the Product ID

-- Without 0, O, o, 1, l and I, which look alike. Never four letters in a row, so no word can appear in it.
create function app.new_product_id() returns text
language plpgsql volatile set search_path = '' as $$
declare
  letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  in_order constant text := '23456789 98765432';
  drawn text;
begin
  loop
    drawn := '';
    while length(drawn) < 15 loop
      -- 224 is 4 times 56. Bytes above it would favour the first letters.
      drawn := drawn || coalesce((
        select substr(letters, byte % 56 + 1, 1) from (select get_byte(extensions.gen_random_bytes(1), 0) as byte) one
        where byte < 224), '');
    end loop;
    exit when drawn ~ '[A-Z]' and drawn ~ '[a-z]' and drawn ~ '[0-9]' and drawn !~ '(.)\1\1' and drawn !~ '[A-Za-z]{4}'
      and not exists (
        select from generate_series(1, 12) place where position(substr(drawn, place, 4) in in_order) > 0);
  end loop;
  return drawn;
end $$;

create table public.product_identity (
  only_row boolean primary key default true check (only_row),
  product_id text not null check (
    product_id ~ '^[A-Za-z0-9]{15}$' and product_id ~ '[A-Z]' and product_id ~ '[a-z]' and product_id ~ '[0-9]'),
  created_at timestamptz not null default now()
);
comment on table public.product_identity is
  'Product-wide. The Product ID, made once. Typed at console sign-in. Never shown to customers or written anywhere else.';
create function app.refuse_product_id_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'invalid: the Product ID never changes';
end $$;
create trigger locked before update or delete on public.product_identity
  for each row execute function app.refuse_product_id_change();
create trigger never_emptied before truncate on public.product_identity
  for each statement execute function app.refuse_product_id_change();
alter table public.product_identity enable always trigger locked;
alter table public.product_identity enable always trigger never_emptied;
insert into public.product_identity (product_id) values (app.new_product_id());

-- Compares fingerprints, so the time it takes says nothing about how much was right.
create function app.is_product_id(typed text) returns boolean
language sql stable set search_path = '' as $$
  select app.scrambled(coalesce(typed, '')) = app.scrambled(product_id) from public.product_identity;
$$;

--------------------------------------------------------------------------------------------------- DayDesk's own team

create table public.platform_admins (
  id uuid primary key default gen_random_uuid(),
  name text check (char_length(trim(name)) between 2 and 100),
  email text unique check (email = lower(email) and email like '%_@_%'),
  auth_user_id uuid unique references auth.users (id) on delete restrict,
  authenticator_secret text,
  -- The 30-second step of the last code used. A code works once.
  authenticator_step bigint not null default 0,
  state text not null default 'invited' check (state in ('invited', 'active', 'removed')),
  set_up_link_hash text unique,
  set_up_until timestamptz,
  -- The browser that is setting up. Another one with the same link starts again.
  set_up_browser_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (state <> 'active' or (
    name is not null and email is not null and auth_user_id is not null and authenticator_secret is not null))
);
comment on table public.platform_admins is
  'Product-wide. DayDesk''s own team, never mixed with customers'' people. Added, reset or removed by a reviewed change only.';
create trigger touch before update on public.platform_admins for each row execute function app.touch();

create table public.platform_backup_codes (
  admin_id uuid not null references public.platform_admins (id) on delete cascade,
  code_hash text not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (admin_id, code_hash)
);

-- A sign-in on its way. It moves from "password" to "authenticator" to "code", and lasts 15 minutes.
create table public.platform_sign_ins (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.platform_admins (id) on delete cascade,
  token_hash text not null unique,
  step text not null default 'password' check (step in ('password', 'authenticator', 'code', 'done')),
  code_hash text,
  code_tries int not null default 0,
  code_expires_at timestamptz,
  second_step_at timestamptz,
  created_at timestamptz not null default now()
);
create index platform_sign_ins_admin on public.platform_sign_ins (admin_id);

create table public.platform_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.platform_admins (id) on delete cascade,
  token_hash text not null unique,
  ip inet,
  device text,
  second_step_at timestamptz not null,
  last_active_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now()
);
create index platform_sessions_admin on public.platform_sessions (admin_id);

create table public.platform_audit (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  admin_id uuid,
  admin_name text not null,
  action text not null check (char_length(action) between 1 and 80),
  entity_id uuid references public.entities (id),
  detail text,
  before_after jsonb,
  ip inet,
  device text
);
comment on table public.platform_audit is 'Product-wide. Everything done in the console. Add only.';
create index platform_audit_newest on public.platform_audit (created_at desc);
create index platform_audit_customer on public.platform_audit (entity_id);
create trigger add_only before update or delete on public.platform_audit
  for each row execute function app.refuse_audit_change();
create trigger never_emptied before truncate on public.platform_audit
  for each statement execute function app.refuse_audit_change();
alter table public.platform_audit enable always trigger add_only;
alter table public.platform_audit enable always trigger never_emptied;

-- Prices and the support contact, set in the console. One row.
create table public.platform_settings (
  only_row boolean primary key default true check (only_row),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  pc_list_price numeric(12, 2) check (pc_list_price >= 0),
  work_list_price numeric(12, 2) check (work_list_price >= 0),
  pc_lowest_price numeric(12, 2) check (pc_lowest_price >= 0),
  work_lowest_price numeric(12, 2) check (work_lowest_price >= 0),
  yearly_discount_percent numeric(5, 2) not null default 0 check (yearly_discount_percent between 0 and 100),
  support_name text not null default 'DayDesk support' check (char_length(trim(support_name)) between 2 and 120),
  support_email text not null default 'support@daydesk.in' check (support_email like '%_@_%'),
  updated_at timestamptz not null default now()
);
insert into public.platform_settings default values;
create trigger touch before update on public.platform_settings for each row execute function app.touch();

-- What each form sent, so that sending it twice changes nothing and gets the same answer.
create table app.console_requests (
  id uuid primary key,
  answer jsonb not null,
  created_at timestamptz not null default now()
);

--------------------------------------------------------------------------------------------- subscriptions and payments

alter table public.entities add column locked_at timestamptz;
update public.entities set locked_at = now() where status = 'locked';
alter table public.entities add constraint entities_locked_since check ((status = 'locked') = (locked_at is not null));

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  plan text not null check (plan in ('monitoring', 'work', 'both')),
  pc_seats int not null check (pc_seats between 0 and 100000),
  work_seats int not null check (work_seats between 0 and 100000),
  price text not null check (price in ('list', 'custom')),
  pc_price numeric(12, 2) not null check (pc_price >= 0),
  work_price numeric(12, 2) not null check (work_price >= 0),
  discount_percent numeric(5, 2) not null default 0 check (discount_percent between 0 and 100),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  term_start date not null,
  term_end date not null,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  unique (entity_id, term_start),
  check (term_end > term_start),
  check ((plan = 'work') = (pc_seats = 0)),
  check ((plan = 'monitoring') = (work_seats = 0))
);
comment on table public.subscriptions is 'One row for each term. The current one covers today. Prices are for one seat a month.';
create trigger touch before update on public.subscriptions for each row execute function app.touch();

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  subscription_id uuid not null,
  invoice_number text not null check (char_length(trim(invoice_number)) between 1 and 40),
  amount numeric(12, 2) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  due_on date not null,
  covers_until date not null,
  paid_on date,
  reference text check (char_length(trim(reference)) between 2 and 60),
  status text not null default 'due' check (status in ('due', 'paid')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  foreign key (entity_id, subscription_id) references public.subscriptions (entity_id, id),
  check ((status = 'paid') = (paid_on is not null and reference is not null))
);
comment on table public.payments is 'Invoices made outside DayDesk, and how they were paid. Never a card or bank account number.';
create unique index payments_invoice on public.payments (entity_id, lower(invoice_number));
create index payments_subscription on public.payments (entity_id, subscription_id);
create index payments_due on public.payments (due_on) where status = 'due';
create trigger touch before update on public.payments for each row execute function app.touch();

create table public.usage_events (
  entity_id uuid not null references public.entities (id),
  day date not null,
  pcs_reporting int not null default 0 check (pcs_reporting >= 0),
  storage_bytes bigint not null default 0 check (storage_bytes >= 0),
  live_view_minutes int not null default 0 check (live_view_minutes >= 0),
  created_at timestamptz not null default now(),
  primary key (entity_id, day)
);
comment on table public.usage_events is 'Totals for each customer and day. They never say who or what.';

alter table public.product_identity enable row level security;
alter table public.platform_admins enable row level security;
alter table public.platform_backup_codes enable row level security;
alter table public.platform_sign_ins enable row level security;
alter table public.platform_sessions enable row level security;
alter table public.platform_audit enable row level security;
alter table public.platform_settings enable row level security;
alter table public.subscriptions enable row level security;
alter table public.payments enable row level security;
alter table public.usage_events enable row level security;

create policy subscriptions_read on public.subscriptions for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('subscription.view')));
create policy payments_read on public.payments for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('subscription.view')));
create policy usage_events_read on public.usage_events for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('subscription.view')));
grant select on public.subscriptions, public.payments, public.usage_events to authenticated;

-- The day it is where DayDesk's team and its invoices are.
create function app.today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;

-- The term that covers today. Before the first one starts, or after the last one ended, the nearest one.
create function app.current_term(customer uuid) returns public.subscriptions
language sql stable set search_path = '' as $$
  select s from public.subscriptions s where s.entity_id = customer and s.status = 'active'
  order by s.term_start <= app.today() desc,
    case when s.term_start <= app.today() then s.term_start end desc, s.term_start
  limit 1;
$$;

------------------------------------------------------------------------------------------------ who is asking, and trying

create function app.write_platform_audit(
  admin uuid, action text, customer uuid default null, detail text default null, was jsonb default null,
  now_is jsonb default null, ip text default null, device text default null
) returns void
language sql volatile set search_path = '' as $$
  insert into public.platform_audit (admin_id, admin_name, action, entity_id, detail, before_after, ip, device)
  values (
    admin, coalesce((select a.name from public.platform_admins a where a.id = admin), 'Unknown'),
    write_platform_audit.action, customer, write_platform_audit.detail,
    case when was is not null or now_is is not null then
      jsonb_build_object('before', app.without_contact_details(was, now_is), 'after', app.without_contact_details(now_is, was)) end,
    write_platform_audit.ip::inet, left(write_platform_audit.device, 80));
$$;

-- A change to a customer is written in the console's log and in the customer's own.
create function app.write_both_audits(
  session public.platform_sessions, customer uuid, action text, detail text default null, was jsonb default null,
  now_is jsonb default null
) returns void
language plpgsql volatile set search_path = '' as $$
begin
  perform app.write_platform_audit(
    session.admin_id, action, customer, detail, was, now_is, host(session.ip), session.device);
  perform app.write_audit(customer, null, action, 'entity', customer, was, now_is, detail, 'console');
end $$;

-- 30 minutes without activity, or 8 hours after signing in, and it is over.
create function app.live_session(session_hash text) returns public.platform_sessions
language sql stable set search_path = '' as $$
  select s from public.platform_sessions s join public.platform_admins a on a.id = s.admin_id
  where s.token_hash = session_hash and s.ended_at is null and a.state = 'active'
    and s.last_active_at > now() - interval '30 minutes' and s.created_at > now() - interval '8 hours';
$$;

create function app.console_reader(session_hash text) returns public.platform_sessions
language plpgsql stable set search_path = '' as $$
declare
  session constant public.platform_sessions := app.live_session(session_hash);
begin
  if session.id is null then
    raise exception 'expired';
  end if;
  return session;
end $$;

create function app.console_writer(session_hash text) returns public.platform_sessions
language plpgsql stable set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  if session.second_step_at <= now() - interval '5 minutes' then
    raise exception 'second_step_needed';
  end if;
  return session;
end $$;

-- An address counts together with its whole network at home or in an office, because one person there can use any of them.
create function app.console_address(from_ip text) returns text
language sql immutable set search_path = '' as $$
  select 'console address:' || app.scrambled(case when family(from_ip::inet) = 6
    then host(network(set_masklen(from_ip::inet, 64))) else from_ip end);
$$;

-- 5 failures in 10 minutes lock the account, and the address they came from, for 30 minutes. A try is counted before it
-- is judged, so tries sent at the same moment can't slip past. One that was right is taken back.
create function app.console_count(who text, from_ip text) returns int
language plpgsql volatile set search_path = '' as $$
declare
  waiting int := 0;
  counted text;
  counts constant text[] := array['console:' || who, app.console_address(from_ip)];
begin
  -- Looked at first, so a try during the wait for one doesn't count for the other.
  select coalesce(max(ceil(extract(epoch from locked_until - now()))), 0)::int into waiting
    from app.limits where key = any (counts) and locked_until > now();
  if waiting = 0 then
    foreach counted in array counts loop
      if counted is not null then
        waiting := greatest(waiting, (app.hit(counted, 5, '10 minutes', '30 minutes')).wait_seconds);
      end if;
    end loop;
  end if;
  return waiting;
end $$;

create function app.console_uncount(who text, from_ip text) returns void
language sql volatile set search_path = '' as $$
  update app.limits set hits = greatest(hits - 1, 0), locked_until = null
  where key in ('console:' || who, app.console_address(from_ip)) and hits > 0;
$$;

create function app.console_locked(who text, from_ip text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from app.limits
    where key in ('console:' || who, app.console_address(from_ip)) and locked_until > now());
$$;

-- Writes a failure down. When it was the one that started a lock, it answers with everyone who should hear of it.
-- Strangers can go on for ever, so at most 60 of their failures an hour and one of their locks in 30 minutes are told.
create function app.console_failure(admin uuid, who text, step text, from_ip text, device text) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  stranger constant boolean := starts_with(who, 'stranger ');
begin
  if not stranger or (app.hit('console strangers', 60, '1 hour', '1 hour')).wait_seconds = 0 then
    perform app.write_platform_audit(admin, 'Sign-in failed', null, step, ip => from_ip, device => device);
  end if;
  if not app.console_locked(who, from_ip)
    or (stranger and (app.hit('console strangers locked', 1, '30 minutes', '30 minutes')).wait_seconds > 0)
  then
    return '[]';
  end if;
  perform app.write_platform_audit(admin, 'Sign-in locked', null, '30 minutes', ip => from_ip, device => device);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('email', a.email, 'name', a.name)), '[]')
    from public.platform_admins a where a.state = 'active');
end $$;

create function app.product_admin_by_email(typed text) returns public.platform_admins
language sql stable set search_path = '' as $$
  select a from public.platform_admins a where a.email = lower(trim(typed)) and a.state = 'active';
$$;

-- Someone who doesn't have the Product ID is counted as a stranger, known email or not. So nobody can keep a Product Admin
-- out by failing in their name.
create function app.stranger(typed_email text) returns text
language sql immutable set search_path = '' as $$
  select 'stranger ' || app.scrambled(lower(trim(coalesce(typed_email, ''))));
$$;

-- Whose tries a sign-in, a set-up link or a session counts for. A session counts by itself, so a locked sign-in doesn't stop
-- someone who is already in.
create function app.console_counted(token_hash text) returns text
language sql stable set search_path = '' as $$
  select coalesce(
    (select s.admin_id::text from public.platform_sign_ins s where s.token_hash = console_counted.token_hash),
    (select a.id::text from public.platform_admins a where a.set_up_link_hash = console_counted.token_hash),
    (select 'session ' || s.id from public.platform_sessions s where s.token_hash = console_counted.token_hash));
$$;

create function app.sign_in_on_its_way(sign_in_hash text, at_step text) returns public.platform_sign_ins
language sql volatile set search_path = '' as $$
  select s from public.platform_sign_ins s join public.platform_admins a on a.id = s.admin_id
  where s.token_hash = sign_in_hash and s.step = at_step and s.created_at > now() - interval '15 minutes'
    and a.state = 'active'
  for update of s;
$$;

------------------------------------------------------------------------------------------------------------ signing in

-- Answers with the random address that the sign-in service knows the person by. It is empty when the email or the Product
-- ID is wrong, without saying which.
create function public.console_sign_in_start(
  typed_email text, typed_product_id text, sign_in_hash text, from_ip text, device text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  admin constant public.platform_admins := app.product_admin_by_email(typed_email);
  known constant boolean := admin.id is not null and app.is_product_id(typed_product_id);
  waiting constant int := app.console_count(case when known then admin.id::text else app.stranger(typed_email) end, from_ip);
begin
  if waiting > 0 or not known then
    return jsonb_build_object('address', null, 'wait_seconds', waiting);
  end if;
  delete from public.platform_sign_ins where created_at < now() - interval '1 day';
  insert into public.platform_sign_ins (admin_id, token_hash) values (admin.id, sign_in_hash);
  return jsonb_build_object(
    'address', (select email from auth.users where id = admin.auth_user_id), 'wait_seconds', 0);
end $$;

create function public.console_password_right(sign_in_hash text, from_ip text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  sign_in constant public.platform_sign_ins := app.sign_in_on_its_way(sign_in_hash, 'password');
begin
  if sign_in.id is null then
    raise exception 'expired';
  end if;
  update public.platform_sign_ins set step = 'authenticator' where id = sign_in.id;
  perform app.console_uncount(sign_in.admin_id::text, from_ip);
end $$;

create function public.console_sign_in_failed(
  step text, typed_email text, token_hash text, from_ip text, device text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  admin constant uuid := coalesce(
    (select s.admin_id from public.platform_sign_ins s where s.token_hash = console_sign_in_failed.token_hash),
    (select s.admin_id from public.platform_sessions s where s.token_hash = console_sign_in_failed.token_hash),
    (select a.id from public.platform_admins a where a.set_up_link_hash = console_sign_in_failed.token_hash),
    (app.product_admin_by_email(typed_email)).id);
begin
  return app.console_failure(admin, coalesce(app.console_counted(token_hash), app.stranger(typed_email)),
    case step when 'details' then 'Email, Product ID or password' when 'authenticator' then 'Authenticator code' end,
    from_ip, device);
end $$;

-- The person behind a sign-in that waits for the authenticator, or behind a session that needs a fresh code.
create function app.at_authenticator(token_hash text) returns uuid
language sql volatile set search_path = '' as $$
  select coalesce((app.sign_in_on_its_way(token_hash, 'authenticator')).admin_id, (app.live_session(token_hash)).admin_id);
$$;

create function public.console_authenticator_start(token_hash text, from_ip text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  admin constant uuid := app.at_authenticator(token_hash);
  who constant text := app.console_counted(token_hash);
  waiting int;
begin
  if admin is null then
    return null;
  end if;
  waiting := app.console_count(who, from_ip);
  return jsonb_build_object('admin_id', admin, 'wait_seconds', waiting, 'secret', case when waiting = 0 then
    (select authenticator_secret from public.platform_admins where id = admin) end);
end $$;

create function app.second_step_done(token_hash text) returns void
language sql volatile set search_path = '' as $$
  update public.platform_sign_ins s set step = 'code', second_step_at = now()
    where s.token_hash = second_step_done.token_hash and s.step = 'authenticator';
  update public.platform_sessions s set second_step_at = now() where s.token_hash = second_step_done.token_hash;
$$;

-- False for a code that was used before. The server checks the code itself, because only it can read the secret.
create function public.console_authenticator_right(token_hash text, time_step bigint, from_ip text, device text)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  admin constant uuid := app.at_authenticator(token_hash);
  who constant text := app.console_counted(token_hash);
begin
  update public.platform_admins set authenticator_step = time_step where id = admin and authenticator_step < time_step;
  if not found then
    return false;
  end if;
  perform app.second_step_done(token_hash);
  perform app.console_uncount(who, from_ip);
  return true;
end $$;

create function public.console_backup_code_use(token_hash text, typed_code_hash text, from_ip text, device text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  admin constant uuid := app.at_authenticator(token_hash);
  who constant text := app.console_counted(token_hash);
  waiting int;
begin
  if admin is null then
    return null;
  end if;
  waiting := app.console_count(who, from_ip);
  if waiting > 0 then
    return jsonb_build_object('ok', false, 'wait_seconds', waiting, 'tell', '[]'::jsonb);
  end if;
  update public.platform_backup_codes set used_at = now()
    where admin_id = admin and code_hash = typed_code_hash and used_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'wait_seconds', 0,
      'tell', app.console_failure(admin, who, 'Backup code', from_ip, device));
  end if;
  perform app.second_step_done(token_hash);
  perform app.console_uncount(who, from_ip);
  perform app.write_platform_audit(admin, 'Backup code used', ip => from_ip, device => device);
  return (
    select jsonb_build_object('ok', true, 'wait_seconds', 0, 'tell', jsonb_build_array(
      jsonb_build_object('email', a.email, 'name', a.name)))
    from public.platform_admins a where a.id = admin);
end $$;

create function public.console_code_send(sign_in_hash text, new_code_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  sign_in constant public.platform_sign_ins := app.sign_in_on_its_way(sign_in_hash, 'code');
  answer app.hit_answer;
begin
  if sign_in.id is null then
    return null;
  end if;
  answer := app.hit('console codes:' || sign_in.admin_id, 3, '5 minutes', '5 minutes');
  if answer.wait_seconds > 0 then
    return jsonb_build_object('wait_seconds', answer.wait_seconds);
  end if;
  update public.platform_sign_ins set code_hash = new_code_hash, code_tries = 0,
    code_expires_at = now() + interval '10 minutes' where id = sign_in.id;
  return (
    select jsonb_build_object('email', email, 'name', name, 'wait_seconds', 0)
    from public.platform_admins where id = sign_in.admin_id);
end $$;

-- The last step. Only now is there a console session.
create function public.console_code_use(
  sign_in_hash text, typed_code_hash text, new_session_hash text, from_ip text, device text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  sign_in public.platform_sign_ins := app.sign_in_on_its_way(sign_in_hash, 'code');
  who constant text := sign_in.admin_id::text;
  waiting int;
begin
  if sign_in.id is null then
    return jsonb_build_object('ok', false, 'wait_seconds', 0, 'new_code_needed', false, 'over', true, 'tell', '[]'::jsonb);
  end if;
  waiting := app.console_count(who, from_ip);
  if waiting > 0 then
    return jsonb_build_object(
      'ok', false, 'wait_seconds', waiting, 'new_code_needed', false, 'over', false, 'tell', '[]'::jsonb);
  end if;
  update public.platform_sign_ins set code_tries = code_tries + 1 where id = sign_in.id returning * into sign_in;
  if sign_in.code_hash is distinct from typed_code_hash or sign_in.code_tries > 3
    or coalesce(sign_in.code_expires_at <= now(), true)
  then
    return jsonb_build_object('ok', false, 'wait_seconds', 0, 'over', false,
      'new_code_needed', sign_in.code_tries >= 3 or coalesce(sign_in.code_expires_at <= now(), true),
      'tell', app.console_failure(sign_in.admin_id, who, 'Emailed code', from_ip, device));
  end if;
  update public.platform_sign_ins set step = 'done', code_hash = null where id = sign_in.id;
  delete from app.limits where key in ('console:' || who, app.console_address(from_ip));
  insert into public.platform_sessions (admin_id, token_hash, second_step_at, ip, device)
    values (sign_in.admin_id, new_session_hash, sign_in.second_step_at, from_ip::inet, left(device, 80));
  perform app.write_platform_audit(sign_in.admin_id, 'Signed in', ip => from_ip, device => device);
  return jsonb_build_object('ok', true, 'wait_seconds', 0, 'new_code_needed', false, 'over', false, 'tell', '[]'::jsonb);
end $$;

create function public.console_session(session_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.live_session(session_hash);
begin
  if session.id is null then
    return null;
  end if;
  update public.platform_sessions set last_active_at = now()
    where id = session.id and last_active_at < now() - interval '1 minute';
  return (
    select jsonb_build_object('name', a.name,
      'second_step_fresh', session.second_step_at > now() - interval '5 minutes',
      'product_id', (select product_id from public.product_identity),
      'backup_codes_left', (
        select count(*) from public.platform_backup_codes c where c.admin_id = a.id and c.used_at is null))
    from public.platform_admins a where a.id = session.admin_id);
end $$;

create function public.console_session_end(session_hash text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.live_session(session_hash);
begin
  update public.platform_sessions set ended_at = now() where id = session.id;
  if found then
    perform app.write_platform_audit(session.admin_id, 'Signed out', ip => host(session.ip), device => session.device);
  end if;
end $$;

create function public.console_backup_codes_create(session_hash text, code_hashes text[]) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
begin
  delete from public.platform_backup_codes where admin_id = session.admin_id;
  insert into public.platform_backup_codes (admin_id, code_hash) select session.admin_id, unnest(code_hashes);
  perform app.write_platform_audit(
    session.admin_id, 'New backup codes made', ip => host(session.ip), device => session.device);
end $$;

------------------------------------------------------------------------------------------------ setting up a Product Admin

-- Called by a reviewed change only: a new Product Admin, or one who starts again. Everything they had stops working.
create function app.invite_product_admin(link_hash text, admin uuid default null) returns void
language plpgsql volatile set search_path = '' as $$
begin
  if admin is null then
    insert into public.platform_admins (set_up_link_hash, set_up_until) values (link_hash, now() + interval '7 days');
    return;
  end if;
  update public.platform_admins set state = 'invited', set_up_link_hash = link_hash,
    set_up_until = now() + interval '7 days', set_up_browser_hash = null, authenticator_secret = null
    where id = admin;
  update public.platform_sessions set ended_at = now() where admin_id = admin and ended_at is null;
  delete from public.platform_sign_ins where admin_id = admin;
  delete from public.platform_backup_codes where admin_id = admin;
  perform app.write_platform_audit(admin, 'Product Admin reset');
end $$;

create function app.setting_up(link_hash text) returns public.platform_admins
language sql volatile set search_path = '' as $$
  select a from public.platform_admins a
  where a.set_up_link_hash = link_hash and a.set_up_until > now() and a.state = 'invited' for update;
$$;

create function public.console_set_up_open(link_hash text, browser_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  admin constant public.platform_admins := app.setting_up(link_hash);
begin
  return case
    when admin.id is null then null
    when admin.authenticator_secret is not null and admin.set_up_browser_hash = browser_hash then jsonb_build_object(
      'step', 'authenticator', 'admin_id', admin.id, 'secret', admin.authenticator_secret, 'email', admin.email)
    else jsonb_build_object('step', 'details') end;
end $$;

create function public.console_set_up_start(link_hash text, typed_product_id text, from_ip text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  admin constant public.platform_admins := app.setting_up(link_hash);
  waiting int;
  answer boolean;
begin
  if admin.id is null then
    raise exception 'expired';
  end if;
  waiting := app.console_count(admin.id::text, from_ip);
  answer := waiting = 0 and app.is_product_id(typed_product_id);
  if answer then
    perform app.console_uncount(admin.id::text, from_ip);
  end if;
  return jsonb_build_object(
    'ok', answer, 'wait_seconds', waiting, 'admin_id', admin.id, 'auth_user_id', admin.auth_user_id);
end $$;

create function public.console_set_up_save(
  link_hash text, browser_hash text, new_name text, new_email text, new_auth_user_id uuid, new_secret text
) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  admin constant public.platform_admins := app.setting_up(link_hash);
begin
  if admin.id is null then
    raise exception 'expired';
  end if;
  update public.platform_admins set name = trim(new_name), email = lower(trim(new_email)),
    auth_user_id = new_auth_user_id, authenticator_secret = new_secret, authenticator_step = 0,
    set_up_browser_hash = browser_hash where id = admin.id;
exception
  when unique_violation then raise exception 'duplicate';
  when check_violation then raise exception 'invalid';
end $$;

create function public.console_set_up_confirm(link_hash text, browser_hash text, time_step bigint, code_hashes text[])
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  admin constant public.platform_admins := app.setting_up(link_hash);
begin
  if admin.id is null or admin.set_up_browser_hash is distinct from browser_hash then
    raise exception 'expired';
  end if;
  if time_step <= admin.authenticator_step then
    return false;
  end if;
  update public.platform_admins set authenticator_step = time_step where id = admin.id;
  delete from public.platform_backup_codes where admin_id = admin.id;
  insert into public.platform_backup_codes (admin_id, code_hash) select admin.id, unnest(code_hashes);
  return true;
end $$;

create function public.console_set_up_finish(link_hash text, browser_hash text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  admin constant public.platform_admins := app.setting_up(link_hash);
begin
  if admin.id is null or admin.set_up_browser_hash is distinct from browser_hash
    or not exists (select from public.platform_backup_codes where admin_id = admin.id)
  then
    raise exception 'expired';
  end if;
  update public.platform_admins set state = 'active', set_up_link_hash = null, set_up_until = null,
    set_up_browser_hash = null where id = admin.id;
  perform app.write_platform_audit(admin.id, 'Product Admin set up');
end $$;

-- Supabase would let anyone who holds a sign-in token choose a new password. For the console there is no such way.
create function app.console_sign_in_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select from public.platform_admins where auth_user_id = new.id and state <> 'invited')
    and (new.email is distinct from old.email or new.encrypted_password is distinct from old.encrypted_password)
  then
    raise exception 'forbidden';
  end if;
  return new;
end $$;
create trigger daydesk_console_sign_in_changed before update of email, encrypted_password on auth.users
  for each row execute function app.console_sign_in_changed();

------------------------------------------------------------------------------------------------------- changing customers

-- The answer to a form that was sent before. The lock makes a second copy wait for the first.
create function app.answered_before(request uuid) returns jsonb
language plpgsql volatile set search_path = '' as $$
begin
  if request is null then
    raise exception 'invalid: request';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('console ' || request, 0));
  return (select answer from app.console_requests where id = request);
end $$;

create function app.keep_answer(request uuid, answer jsonb) returns jsonb
language sql volatile set search_path = '' as $$
  -- A form isn't sent again after a day, and the answer can hold a contact's details.
  delete from app.console_requests where created_at < now() - interval '1 day';
  insert into app.console_requests (id, answer) values (request, answer) returning answer;
$$;

create function app.need(right_now boolean, field text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if not coalesce(right_now, false) then
    raise exception 'invalid: %', field;
  end if;
end $$;

create function app.is_yearly(first_day date, last_day date) returns boolean
language sql immutable set search_path = '' as $$
  select last_day + 1 >= first_day + interval '1 year';
$$;

-- Works out seats and prices from what a form sent. A term of a year or more gets the yearly discount on list prices.
create function app.plan_from(typed jsonb, yearly boolean) returns public.subscriptions
language plpgsql stable set search_path = '' as $$
declare
  plan public.subscriptions;
  set_up constant public.platform_settings := (select s from public.platform_settings s);
begin
  plan.plan := typed ->> 'plan';
  perform app.need(plan.plan in ('monitoring', 'work', 'both'), 'plan');
  perform app.need(typed ->> 'pc_seats' ~ '^[0-9]{1,6}$', 'pc_seats');
  perform app.need(typed ->> 'work_seats' ~ '^[0-9]{1,6}$', 'work_seats');
  plan.pc_seats := typed ->> 'pc_seats';
  plan.work_seats := typed ->> 'work_seats';
  perform app.need(plan.pc_seats <= 100000 and (plan.pc_seats = 0) = (plan.plan = 'work'), 'pc_seats');
  perform app.need(plan.work_seats <= 100000 and (plan.work_seats = 0) = (plan.plan = 'monitoring'), 'work_seats');
  plan.price := typed ->> 'price';
  plan.currency := set_up.currency;
  if plan.price = 'list' then
    if (plan.pc_seats > 0 and set_up.pc_list_price is null) or (plan.work_seats > 0 and set_up.work_list_price is null) then
      raise exception 'no_list_price';
    end if;
    plan.pc_price := coalesce(set_up.pc_list_price, 0);
    plan.work_price := coalesce(set_up.work_list_price, 0);
    plan.discount_percent := case when yearly then set_up.yearly_discount_percent else 0 end;
  else
    perform app.need(plan.price = 'custom', 'price');
    perform app.need(plan.pc_seats = 0 or typed ->> 'pc_price' ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$', 'pc_price');
    perform app.need(plan.work_seats = 0 or typed ->> 'work_price' ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$', 'work_price');
    plan.pc_price := case when plan.pc_seats > 0 then (typed ->> 'pc_price')::numeric else 0 end;
    plan.work_price := case when plan.work_seats > 0 then (typed ->> 'work_price')::numeric else 0 end;
    plan.discount_percent := 0;
  end if;
  return plan;
end $$;

create function app.below_lowest(plan public.subscriptions) returns boolean
language sql stable set search_path = '' as $$
  select plan.price = 'custom' and (
    coalesce(plan.pc_seats > 0 and plan.pc_price < s.pc_lowest_price, false)
    or coalesce(plan.work_seats > 0 and plan.work_price < s.work_lowest_price, false))
  from public.platform_settings s;
$$;

create function app.term_details(term public.subscriptions) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('plan', term.plan, 'pc_seats', term.pc_seats, 'work_seats', term.work_seats,
    'price', term.price, 'pc_price', term.pc_price, 'work_price', term.work_price,
    'discount_percent', term.discount_percent, 'term_start', term.term_start, 'term_end', term.term_end);
$$;

create function app.free_username(email text) returns text
language plpgsql volatile set search_path = '' as $$
declare
  wanted text := left(trim(both '._-' from regexp_replace(split_part(email, '@', 1), '[^a-z0-9._-]', '', 'g')), 26);
  free text;
  number int := 1;
begin
  wanted := trim(both '._-' from wanted);
  if length(wanted) < 3 then
    wanted := trim(both '.' from 'admin.' || wanted);
  end if;
  free := wanted;
  while exists (select from public.user_logins where username = free) loop
    number := number + 1;
    free := wanted || number;
  end loop;
  return free;
end $$;

create function public.customer_create(session_hash text, request_id uuid, typed jsonb, link_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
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
  insert into public.subscriptions (entity_id, plan, pc_seats, work_seats, price, pc_price, work_price, discount_percent,
      currency, term_start, term_end)
    values (customer, plan.plan, plan.pc_seats, plan.work_seats, plan.price, plan.pc_price, plan.work_price,
      plan.discount_percent, plan.currency, starts_on, (starts_on + make_interval(months => months))::date - 1);
  perform app.create_invitation(person, link_hash, null);
  perform app.write_both_audits(session, customer, 'Customer created', null, null, app.term_details(app.current_term(customer)));
  return app.keep_answer(request_id, jsonb_build_object('id', customer, 'email', new_email,
    'first_name', trim(typed ->> 'first_name'), 'company', trim(typed ->> 'name'),
    'below_lowest', app.below_lowest(plan), 'repeated', false));
exception
  when unique_violation then
    -- The same email or username, saved by someone else at this very moment.
    raise exception 'duplicate: email';
end $$;

-- The customer behind an id, held until the change is saved.
create function app.held_customer(customer uuid) returns public.entities
language plpgsql volatile set search_path = '' as $$
declare
  held public.entities;
begin
  select * into held from public.entities where id = customer for no key update;
  if held.id is null then
    raise exception 'not_found';
  end if;
  return held;
end $$;

create function public.customer_invite(session_hash text, customer uuid, link_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  company constant public.entities := app.held_customer(customer);
  person public.users;
begin
  select u.* into person from public.users u join public.roles r on r.id = u.role_id
    where u.entity_id = company.id and r.base = 'super_admin' and u.status = 'invited' order by u.created_at limit 1;
  if person.id is null then
    raise exception 'in_use';
  end if;
  perform app.create_invitation(person.id, link_hash, null);
  perform app.write_both_audits(session, company.id, 'Invitation sent again');
  return (
    select jsonb_build_object('email', l.email, 'first_name', person.first_name, 'company', company.name)
    from public.user_logins l where l.user_id = person.id);
end $$;

create function public.customer_update_plan(session_hash text, request_id uuid, customer uuid, typed jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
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
    update public.subscriptions set plan = plan.plan, pc_seats = plan.pc_seats, work_seats = plan.work_seats,
      price = plan.price, pc_price = plan.pc_price, work_price = plan.work_price,
      discount_percent = plan.discount_percent
      where id = was.id returning * into changed;
    perform app.write_both_audits(
      session, company.id, 'Plan changed', null, app.term_details(was), app.term_details(changed));
  end loop;
  return app.keep_answer(request_id, jsonb_build_object('below_lowest', app.below_lowest(plan)));
end $$;

create function public.customer_renew(session_hash text, request_id uuid, customer uuid, months int) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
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
  insert into public.subscriptions (entity_id, plan, pc_seats, work_seats, price, pc_price, work_price, discount_percent,
      currency, term_start, term_end)
    values (company.id, last_one.plan, last_one.pc_seats, last_one.work_seats, last_one.price, last_one.pc_price,
      last_one.work_price, discount, last_one.currency, last_one.term_end + 1,
      (last_one.term_end + 1 + make_interval(months => months))::date - 1)
    returning * into next_one;
  perform app.write_both_audits(session, company.id, 'Subscription renewed', null, null, app.term_details(next_one));
  return app.keep_answer(request_id, jsonb_build_object('term_end', next_one.term_end));
end $$;

create function public.customer_lock(session_hash text, customer uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  company constant public.entities := app.held_customer(customer);
begin
  if company.status = 'cancelled' then
    raise exception 'in_use';
  end if;
  if company.status = 'active' then
    update public.entities set status = 'locked', locked_at = now() where id = company.id;
    perform app.write_both_audits(session, company.id, 'Customer locked');
  end if;
end $$;

create function public.customer_unlock(session_hash text, customer uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  company constant public.entities := app.held_customer(customer);
begin
  if company.status = 'locked' then
    update public.entities set status = 'active', locked_at = null where id = company.id;
    perform app.write_both_audits(session, company.id, 'Customer unlocked');
  end if;
end $$;

create function public.invoice_add(session_hash text, request_id uuid, customer uuid, typed jsonb) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  before constant jsonb := app.answered_before(request_id);
  company constant public.entities := app.held_customer(customer);
  term constant public.subscriptions := app.current_term(company.id);
  made public.payments;
begin
  if before is not null then
    return before ->> 'id';
  end if;
  if term.id is null then
    raise exception 'not_found';
  end if;
  perform app.need(typed ->> 'number' ~ '^[A-Za-z0-9][A-Za-z0-9/ ._-]{0,39}$', 'number');
  perform app.need(typed ->> 'amount' ~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' and (typed ->> 'amount')::numeric > 0, 'amount');
  perform app.need(pg_input_is_valid(typed ->> 'due_on', 'date'), 'due_on');
  perform app.need(pg_input_is_valid(typed ->> 'covers_until', 'date'), 'covers_until');
  insert into public.payments (entity_id, subscription_id, invoice_number, amount, currency, due_on, covers_until)
    values (company.id, term.id, trim(typed ->> 'number'), (typed ->> 'amount')::numeric, term.currency,
      (typed ->> 'due_on')::date, (typed ->> 'covers_until')::date)
    returning * into made;
  perform app.write_both_audits(session, company.id, 'Invoice added', made.invoice_number, null,
    jsonb_build_object('amount', made.amount, 'currency', made.currency, 'due_on', made.due_on));
  perform app.keep_answer(request_id, jsonb_build_object('id', made.id));
  return made.id;
exception
  when unique_violation then raise exception 'duplicate: number';
end $$;

-- Paying the last overdue invoice opens the customer again.
create function public.payment_record(session_hash text, request_id uuid, typed jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  before constant jsonb := app.answered_before(request_id);
  company public.entities;
  invoice public.payments;
  words constant text := trim(typed ->> 'reference');
  opened boolean := false;
begin
  if before is not null then
    return before;
  end if;
  perform app.need(pg_input_is_valid(typed ->> 'payment_id', 'uuid'), 'payment_id');
  company := app.held_customer((select entity_id from public.payments where id = (typed ->> 'payment_id')::uuid));
  select * into invoice from public.payments where id = (typed ->> 'payment_id')::uuid for update;
  if invoice.status = 'paid' then
    raise exception 'in_use';
  end if;
  perform app.need(pg_input_is_valid(typed ->> 'paid_on', 'date'), 'paid_on');
  perform app.need((typed ->> 'paid_on')::date <= app.today(), 'paid_on');
  perform app.need(char_length(words) between 2 and 60, 'reference');
  -- A card has 13 to 19 digits. A bank reference this long has letters in it.
  perform app.need(regexp_replace(words, '[\s-]', '', 'g') !~ '^[0-9]{13,19}$', 'reference');
  update public.payments set status = 'paid', paid_on = (typed ->> 'paid_on')::date, reference = words
    where id = invoice.id;
  perform app.write_both_audits(session, company.id, 'Payment recorded', invoice.invoice_number, null,
    jsonb_build_object('amount', invoice.amount, 'currency', invoice.currency, 'paid_on', typed ->> 'paid_on'));
  if company.status = 'locked' and not exists (
    select from public.payments where entity_id = company.id and status = 'due' and due_on < app.today())
  then
    perform public.customer_unlock(session_hash, company.id);
    opened := true;
  end if;
  return app.keep_answer(request_id, jsonb_build_object('customer', company.id, 'unlocked', opened));
end $$;

create function public.prices_save(session_hash text, typed jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  was constant public.platform_settings := (select s from public.platform_settings s for update);
  field text;
begin
  foreach field in array array['pc_list_price', 'work_list_price', 'pc_lowest_price', 'work_lowest_price'] loop
    perform app.need(coalesce(typed ->> field, '0') ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$', field);
  end loop;
  perform app.need(typed ->> 'yearly_discount_percent' ~ '^[0-9]{1,3}(\.[0-9]{1,2})?$'
    and (typed ->> 'yearly_discount_percent')::numeric <= 100, 'yearly_discount_percent');
  perform app.need(char_length(trim(typed ->> 'support_name')) between 2 and 120, 'support_name');
  perform app.need(trim(typed ->> 'support_email') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$', 'support_email');
  update public.platform_settings set
    pc_list_price = (typed ->> 'pc_list_price')::numeric, work_list_price = (typed ->> 'work_list_price')::numeric,
    pc_lowest_price = (typed ->> 'pc_lowest_price')::numeric,
    work_lowest_price = (typed ->> 'work_lowest_price')::numeric,
    yearly_discount_percent = (typed ->> 'yearly_discount_percent')::numeric,
    support_name = trim(typed ->> 'support_name'), support_email = lower(trim(typed ->> 'support_email'));
  perform app.write_platform_audit(session.admin_id, 'Prices and support contact changed', null, null,
    to_jsonb(was) - '{only_row,updated_at}'::text[],
    (select to_jsonb(s) - '{only_row,updated_at}'::text[] from public.platform_settings s), host(session.ip), session.device);
end $$;

---------------------------------------------------------------------------------------------------- the console's pages

-- Exactly the columns that the console may show about a customer, 50 to a page.
create function public.console_customers(
  session_hash text, search text, status_is text, plan_is text, ending_soon boolean, page int
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
  words constant text := '%' || regexp_replace(trim(coalesce(search, '')), '([\\%_])', '\\\1', 'g') || '%';
begin
  return (
    with listed as (
      select e.id, e.name, e.org_id, e.status, e.is_demo, term.plan, term.term_start, term.term_end,
        term.term_end - app.today() as days_left,
        (select max(p.paid_on) from public.payments p where p.entity_id = e.id) as last_paid_on,
        (select min(s.term_start) from public.subscriptions s where s.entity_id = e.id) as subscriber_since
      from public.entities e
      left join lateral app.current_term(e.id) term on true
      where (e.name ilike words or e.org_id like words) and (status_is is null or e.status = status_is)
        and (plan_is is null or term.plan = plan_is)
        and (not ending_soon or term.term_end - app.today() between 0 and 30)
    ), one_page as (
      select * from listed order by term_end nulls last, name, id limit 50 offset (greatest(page, 1) - 1) * 50
    )
    select jsonb_build_object('total', (select count(*) from listed), 'rows',
      (select coalesce(jsonb_agg(to_jsonb(p) order by p.term_end nulls last, p.name, p.id), '[]') from one_page p)));
end $$;

create function public.console_customer(session_hash text, customer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  return (
    select jsonb_build_object('id', e.id, 'name', e.name, 'org_id', e.org_id, 'status', e.status, 'is_demo', e.is_demo,
      'locked_at', e.locked_at, 'basis_confirmed_on', e.monitoring_basis_confirmed_on,
      'owner_joined', not exists (
        select from public.users u join public.roles r on r.id = u.role_id
        where u.entity_id = e.id and r.base = 'super_admin' and u.status = 'invited'),
      'term', (select to_jsonb(t) - '{entity_id,created_at,updated_at}'::text[] from app.current_term(e.id) t),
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
end $$;

-- Totals only (05-decisions.md AD-08). The demo company is left out.
create function public.console_usage(session_hash text, page int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  return (
    with counted as (
      select e.id, e.name, coalesce(term.pc_seats, 0) as pc_seats, coalesce(term.work_seats, 0) as work_seats,
        (select count(*) from public.users u
          where u.entity_id = e.id and u.has_work_login and u.status in ('invited', 'active')) as work_used,
        (select count(*) from public.pcs p where p.entity_id = e.id and p.seat_state = 'ok') as pcs_used,
        (select count(*) from public.pcs p where p.entity_id = e.id and p.seat_state = 'ok'
          and p.last_seen_at > now() - interval '1 day') as pcs_reporting,
        (select coalesce(jsonb_agg(jsonb_build_object('version', v.program_version, 'pcs', v.pcs)
            order by v.program_version), '[]')
          from (select p.program_version, count(*) as pcs from public.pcs p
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
        select jsonb_build_object('customers', count(*), 'pc_seats', coalesce(sum(pc_seats), 0),
          'pcs_used', coalesce(sum(pcs_used), 0), 'work_seats', coalesce(sum(work_seats), 0), 'work_used', coalesce(sum(work_used), 0),
          'pcs_reporting', coalesce(sum(pcs_reporting), 0), 'storage_bytes', sum(storage_bytes),
          'live_view_minutes', sum(live_view_minutes)) from counted),
      'rows', (select coalesce(jsonb_agg(to_jsonb(p) - 'id' order by p.name, p.id), '[]') from one_page p)));
end $$;

create function public.console_settings(session_hash text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  return (select to_jsonb(s) - '{only_row}'::text[] from public.platform_settings s);
end $$;

create function public.console_activity(session_hash text, page int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  return jsonb_build_object('total', (select count(*) from public.platform_audit), 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('at', a.created_at, 'who', a.admin_name, 'action', a.action,
      'customer', e.name, 'detail', a.detail, 'before_after', a.before_after, 'ip', host(a.ip), 'device', a.device)
      order by a.created_at desc, a.id), '[]')
    from (select * from public.platform_audit order by created_at desc, id limit 50 offset (greatest(page, 1) - 1) * 50) a
    left join public.entities e on e.id = a.entity_id));
end $$;

--------------------------------------------------------------------------------------------- a customer that is locked

create function app.is_locked_out(person uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select from public.users u join public.entities e on e.id = u.entity_id where u.id = person and e.status = 'locked');
$$;

-- Every read rule and every checked function asks this, so a locked customer is closed everywhere at once.
create or replace function app.my_user_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select l.user_id from public.user_logins l
    where l.user_id = app.signed_in_user_id() and not l.force_password_reset and not app.is_locked_out(l.user_id));
end $$;

create or replace function public.session_check() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  person constant uuid := app.signed_in_user_id();
begin
  if person is null then
    return null;
  end if;
  update public.sessions set last_active_at = now()
    where auth_session_id = (auth.jwt() ->> 'session_id')::uuid and last_active_at < now() - interval '1 minute';
  if found then
    update public.users set last_active_at = now() where id = person;
  end if;
  return (
    select jsonb_build_object('must_change_password', force_password_reset, 'locked', app.is_locked_out(person))
    from public.user_logins where user_id = person);
end $$;

-- What the lock page says. Only the Super Admin sees the invoice. Empty when the customer isn't locked.
create function public.lock_notice() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select jsonb_build_object('company', e.name) || case when r.base <> 'super_admin' then '{}' else jsonb_build_object(
      'contact', (select support_email from public.platform_settings),
      'records_until', (e.locked_at at time zone 'Asia/Kolkata')::date + 15,
      'invoice', (
        select jsonb_build_object('number', p.invoice_number, 'amount', p.amount, 'currency', p.currency, 'due_on', p.due_on)
        from public.payments p where p.entity_id = e.id and p.status = 'due' order by p.due_on, p.created_at limit 1)) end
    from public.users u
    join public.entities e on e.id = u.entity_id
    join public.roles r on r.id = u.role_id
    where u.id = app.signed_in_user_id() and e.status = 'locked');
end $$;
grant execute on function public.lock_notice() to authenticated;

grant execute on function
  public.console_sign_in_start(text, text, text, text, text), public.console_password_right(text, text),
  public.console_sign_in_failed(text, text, text, text, text), public.console_authenticator_start(text, text),
  public.console_authenticator_right(text, bigint, text, text), public.console_backup_code_use(text, text, text, text),
  public.console_code_send(text, text), public.console_code_use(text, text, text, text, text),
  public.console_session(text), public.console_session_end(text), public.console_backup_codes_create(text, text[]),
  public.console_set_up_open(text, text), public.console_set_up_start(text, text, text),
  public.console_set_up_save(text, text, text, text, uuid, text),
  public.console_set_up_confirm(text, text, bigint, text[]), public.console_set_up_finish(text, text),
  public.customer_create(text, uuid, jsonb, text), public.customer_invite(text, uuid, text),
  public.customer_update_plan(text, uuid, uuid, jsonb), public.customer_renew(text, uuid, uuid, int),
  public.customer_lock(text, uuid), public.customer_unlock(text, uuid), public.invoice_add(text, uuid, uuid, jsonb),
  public.payment_record(text, uuid, jsonb), public.prices_save(text, jsonb),
  public.console_customers(text, text, text, text, boolean, int), public.console_customer(text, uuid),
  public.console_usage(text, int), public.console_settings(text), public.console_activity(text, int)
  to service_role;
