-- M0.5: two-factor, sessions and handing over Super Admin.
--
-- A sign-in opens nothing until its second step is done. app.my_user_id(), which every table asks, answers only then.

---------------------------------------------------------------------------------------------------------- the choices

alter table public.entities
  add column wrong_password_email boolean not null default true,
  -- Empty means that only the 7 days of a sign-in count.
  add column sign_out_after_hours int default 8 check (sign_out_after_hours between 1 and 168),
  add column sign_out_at time,
  -- A time of day chosen after it has passed starts tomorrow, so that nobody is signed out while they choose it.
  add column sign_out_at_since timestamptz not null default now();

alter table public.roles
  add column two_factor_app boolean not null default true,
  add column two_factor_email boolean not null default true,
  -- When Mandatory starts. Until then people see a line with the date and can go on working.
  add column two_factor_from timestamptz not null default now(),
  add column two_factor_may_turn_off boolean not null default false,
  add check (two_factor_app or two_factor_email);
update public.roles set remember_days = 7 where base not in ('super_admin', 'admin');
-- With emailed codes as the second step, a forgotten password can't be reset by email, and nobody stands above a Super
-- Admin to help.
update public.roles set two_factor_email = false where base = 'super_admin';

create or replace function app.create_default_roles(customer uuid) returns void
language plpgsql set search_path = '' as $$
begin
  insert into public.roles (entity_id, name, base, default_mode, two_factor, two_factor_email, remember_days, is_locked) values
    (customer, 'Super Admin', 'super_admin', 'background', 'mandatory', false, 0, true),
    (customer, 'Admin', 'admin', 'interactive', 'mandatory', true, 0, false),
    (customer, 'Manager', 'manager', 'interactive', 'mandatory', true, 7, false),
    (customer, 'Employee', 'employee', 'interactive', 'off', true, 7, false),
    (customer, 'View Only', 'view_only', 'background', 'off', true, 7, false);
  insert into public.role_permissions (entity_id, role_id, permission)
    select customer, r.id, p.key from public.roles r join app.permissions p on r.base = any (p.starts_with)
    where r.entity_id = customer;
end $$;

-- For a person whose role says Optional. Mandatory and Off always win over these.
alter table public.user_logins
  add column two_factor_on boolean not null default false,
  add column two_factor_locked boolean not null default false;

---------------------------------------------------------------------------------------------------------- the tables

alter table public.sessions
  add column place text not null default '' check (char_length(place) <= 80),
  add column first_step text not null default 'password' check (first_step in ('password', 'email_code')),
  add column second_step_at timestamptz,
  add column second_step_method text check (second_step_method in ('app', 'email', 'backup_code', 'remembered', 'preview')),
  add unique (entity_id, id);

alter table public.sign_in_codes
  drop constraint sign_in_codes_purpose_check,
  add constraint sign_in_codes_purpose_check check (purpose in ('sign_in', 'reset', 'two_factor'));

create table public.two_factor_methods (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  user_id uuid not null unique,
  kind text not null check (kind in ('app', 'email')),
  secret text,
  -- The 30-second step of the newest code that was accepted. An older or equal one is refused.
  last_used_step bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((secret is not null) = (kind = 'app')),
  foreign key (entity_id, user_id) references public.users (entity_id, id) on delete cascade
);
comment on column public.two_factor_methods.secret is 'Encrypted by the server with TOTP_ENCRYPTION_KEY.';
create index two_factor_methods_user on public.two_factor_methods (entity_id, user_id);
create trigger touch before update on public.two_factor_methods for each row execute function app.touch();

create table public.backup_codes (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  user_id uuid not null,
  code_hash text not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, code_hash),
  foreign key (entity_id, user_id) references public.users (entity_id, id) on delete cascade
);
create index backup_codes_user on public.backup_codes (entity_id, user_id);
create trigger touch before update on public.backup_codes for each row execute function app.touch();

create table public.remembered_computers (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  user_id uuid not null,
  -- The newest sign-in on this computer.
  session_id uuid not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, user_id) references public.users (entity_id, id) on delete cascade,
  foreign key (entity_id, session_id) references public.sessions (entity_id, id) on delete cascade
);
create index remembered_computers_user on public.remembered_computers (entity_id, user_id);
create index remembered_computers_session on public.remembered_computers (entity_id, session_id);
create trigger touch before update on public.remembered_computers for each row execute function app.touch();

create table public.handovers (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  from_user_id uuid not null,
  to_user_id uuid not null check (to_user_id <> from_user_id),
  next_role_id uuid not null,
  from_code_hash text not null,
  to_code_hash text not null,
  from_confirmed_at timestamptz,
  to_confirmed_at timestamptz,
  tries int not null default 0,
  expires_at timestamptz not null default now() + interval '24 hours',
  finished_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, from_user_id) references public.users (entity_id, id) on delete cascade,
  foreign key (entity_id, to_user_id) references public.users (entity_id, id) on delete cascade,
  foreign key (entity_id, next_role_id) references public.roles (entity_id, id) on delete cascade
);
create unique index handovers_one_open on public.handovers (entity_id) where finished_at is null and cancelled_at is null;
create index handovers_from on public.handovers (entity_id, from_user_id);
create index handovers_to on public.handovers (entity_id, to_user_id);
create index handovers_next_role on public.handovers (entity_id, next_role_id);
create trigger touch before update on public.handovers for each row execute function app.touch();

------------------------------------------------------------------------------------------------------- live sessions

-- The last moment at which this time of day passed there.
create function app.last_time_of_day(clock time, zone text) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  there constant timestamp := now() at time zone zone;
begin
  return (there::date + clock - case when clock > there::time then interval '1 day' else interval '0' end)
    at time zone zone;
end $$;

-- The sessions that are still open, whoever they belong to. The one place that decides it.
create view app.live_sessions as
  select s.*, l.auth_user_id, l.force_password_reset
  from public.sessions s
  join public.user_logins l on l.user_id = s.user_id
  join public.users u on u.id = s.user_id
  join public.entities e on e.id = s.entity_id
  join public.locations place on place.id = u.home_location_id
  where s.ended_at is null and u.status = 'active' and e.status <> 'cancelled'
    and s.last_active_at > now() - make_interval(hours => coalesce(e.sign_out_after_hours, 168))
    and (e.sign_out_at is null
      or s.created_at >= app.last_time_of_day(e.sign_out_at, place.time_zone)
      or e.sign_out_at_since > app.last_time_of_day(e.sign_out_at, place.time_zone));

create function app.my_session() returns public.sessions
language plpgsql stable security definer set search_path = '' as $$
declare
  mine public.sessions;
begin
  select s.* into mine from public.sessions s
    where s.id = (
      select id from app.live_sessions
      where auth_session_id = (auth.jwt() ->> 'session_id')::uuid and auth_user_id = auth.uid());
  return mine;
end $$;

create or replace function app.signed_in_user_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return (app.my_session()).user_id;
end $$;

-------------------------------------------------------------------------------------------------------- the second step

create function app.role_of(person uuid) returns public.roles
language plpgsql stable set search_path = '' as $$
declare
  found_one public.roles;
begin
  select r.* into found_one from public.users u join public.roles r on r.id = u.role_id where u.id = person;
  return found_one;
end $$;

-- How the person does their second step: 'app' or 'email'. Empty when it isn't set up.
create function app.method_of(person uuid) returns text
language plpgsql stable set search_path = '' as $$
begin
  return (select kind from public.two_factor_methods where user_id = person);
end $$;

-- The same, but empty when the role no longer allows it.
create function app.usable_method(person uuid, role public.roles) returns text
language plpgsql stable set search_path = '' as $$
begin
  return (
    select kind from public.two_factor_methods
    where user_id = person
      and case kind when 'app' then (role).two_factor_app else (role).two_factor_email end);
end $$;

-- Whether two-factor applies to a person today. The role decides first, then the person's own choice.
create function app.two_factor_applies(person uuid, role public.roles) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return ((role).two_factor = 'mandatory' and (role).two_factor_from <= now())
    or ((role).two_factor <> 'off' and (select two_factor_on from public.user_logins where user_id = person));
end $$;

-- A code in the last 5 minutes. A remembered computer and a preview link don't count.
create function app.second_step_is_fresh(session public.sessions) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return coalesce(session.second_step_at > now() - interval '5 minutes'
    and session.second_step_method not in ('remembered', 'preview'), false);
end $$;

-- What a session still owes: 'code', 'set_up' or nothing.
create function app.second_step(session public.sessions) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  role constant public.roles := app.role_of(session.user_id);
  method constant text := app.method_of(session.user_id);
begin
  if not app.two_factor_applies(session.user_id, role) or session.second_step_method = 'preview'
    or (session.second_step_at is not null
      and (method is null or app.usable_method(session.user_id, role) is not null))
  then
    return null;
  end if;
  -- When the role no longer allows a person's way, it still proves who they are, once, before they choose another.
  return case when method is null or app.second_step_is_fresh(session) then 'set_up' else 'code' end;
end $$;

create or replace function app.my_user_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.my_session();
begin
  if mine.id is null or app.second_step(mine) is not null then
    return null;
  end if;
  return (select user_id from public.user_logins where user_id = mine.user_id and not force_password_reset
    and not app.is_locked_out(mine.user_id));
end $$;

-- The session that the server names, while it is open.
create function app.step_session(named uuid) returns public.sessions
language plpgsql stable set search_path = '' as $$
declare
  one public.sessions;
begin
  select s.* into one from public.sessions s where s.id = (select id from app.live_sessions where id = named);
  if one.id is null then
    raise exception 'expired';
  end if;
  return one;
end $$;

-- Preview links hold no server key and no key for authenticator secrets, and nobody can read the mailbox of a made-up
-- person. So there the demo company's people skip the second step of their own sign-in. That opens made-up data only.
create function public.second_step_skip() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.my_session();
begin
  if not exists (select from public.entities where id = mine.entity_id and is_demo) then
    raise exception 'forbidden';
  end if;
  update public.sessions set second_step_at = now(), second_step_method = 'preview'
    where id = mine.id and second_step_at is null;
end $$;

-- Counts one try, for the app, the email code and the backup codes together, on all devices together.
create function app.count_second_step(person uuid) returns app.hit_answer
language plpgsql volatile set search_path = '' as $$
declare
  today constant timestamptz := (select locked_until from app.limits where key = 'wrong second steps:' || person);
begin
  if today > now() then
    return (0, ceil(extract(epoch from today - now()))::int);
  end if;
  return app.hit('second step:' || person, 3, '10 minutes', '15 minutes');
end $$;

create function app.second_step_wrong(session public.sessions) returns void
language plpgsql volatile set search_path = '' as $$
begin
  perform app.hit('wrong second steps:' || session.user_id, 20, '1 day', '1 day');
  perform app.write_audit(session.entity_id, session.user_id, 'Two-factor code wrong', 'user', session.user_id, null,
    null, case when exists (select from app.limits
      where key in ('second step:' || session.user_id, 'wrong second steps:' || session.user_id)
        and locked_until > now()) then 'No more tries for now' end);
end $$;

create function app.second_step_done(session public.sessions, method text, computer_hash text) returns void
language plpgsql volatile set search_path = '' as $$
declare
  days constant int := (app.role_of(session.user_id)).remember_days;
begin
  update public.sessions set second_step_at = now(), second_step_method = method where id = session.id;
  delete from app.limits where key = 'second step:' || session.user_id;
  if computer_hash is not null and days > 0 then
    insert into public.remembered_computers (entity_id, user_id, session_id, token_hash, expires_at)
      values (session.entity_id, session.user_id, session.id, computer_hash, now() + make_interval(days => days));
  end if;
end $$;

-- Uses up the newest emailed code, when it is the right one.
create function app.take_two_factor_code(session public.sessions, typed_code_hash text) returns boolean
language plpgsql volatile set search_path = '' as $$
declare
  sent public.sign_in_codes;
begin
  update public.sign_in_codes set tries = tries + 1
    where id = (
      select id from public.sign_in_codes
      where entity_id = session.entity_id and user_id = session.user_id and purpose = 'two_factor'
        and used_at is null and expires_at > now()
      order by created_at desc limit 1)
      and used_at is null
    returning * into sent;
  if sent.id is null or sent.tries > 3 or sent.code_hash is distinct from typed_code_hash then
    return false;
  end if;
  update public.sign_in_codes set used_at = now() where id = sent.id;
  return true;
end $$;

-- Keeps the fingerprint of a new code and says where to send it. Empty when nothing should be sent.
create function public.two_factor_send(session uuid, new_code_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.step_session(session);
  role constant public.roles := app.role_of(mine.user_id);
  answer app.hit_answer;
begin
  -- One mailbox can't be both steps.
  if mine.first_step = 'email_code' or not (
    case app.second_step(mine) when 'code' then app.method_of(mine.user_id) = 'email' else role.two_factor_email end)
  then
    return null;
  end if;
  answer := app.hit('second step codes:' || mine.user_id, 3, '5 minutes', '5 minutes');
  if answer.wait_seconds > 0 then
    return null;
  end if;
  update public.sign_in_codes set used_at = now()
    where entity_id = mine.entity_id and user_id = mine.user_id and purpose = 'two_factor' and used_at is null;
  insert into public.sign_in_codes (entity_id, user_id, purpose, code_hash)
    values (mine.entity_id, mine.user_id, 'two_factor', new_code_hash);
  return (
    select jsonb_build_object('email', l.email, 'first_name', u.first_name)
    from public.users u join public.user_logins l on l.user_id = u.id where u.id = mine.user_id);
end $$;

create function public.two_factor_code_use(session uuid, typed_code_hash text, computer_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.step_session(session);
  answer constant app.hit_answer := app.count_second_step(mine.user_id);
begin
  if answer.wait_seconds = 0 and mine.first_step = 'password'
    and app.method_of(mine.user_id) = 'email'
    and app.take_two_factor_code(mine, typed_code_hash)
  then
    perform app.second_step_done(mine, 'email', computer_hash);
    return jsonb_build_object('ok', true);
  end if;
  if answer.wait_seconds = 0 then
    perform app.second_step_wrong(mine);
  end if;
  return jsonb_build_object('ok', false, 'tries_left', answer.tries_left, 'wait_seconds', answer.wait_seconds);
end $$;

-- The server checks an app's code itself. This counts the try first and hands over the secret, which is encrypted.
create function public.two_factor_app_start(session uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.step_session(session);
  answer constant app.hit_answer := app.count_second_step(mine.user_id);
begin
  return jsonb_build_object('user_id', mine.user_id, 'tries_left', answer.tries_left, 'wait_seconds', answer.wait_seconds,
    'secret', case when answer.wait_seconds = 0 and app.method_of(mine.user_id) = 'app'
      then (select secret from public.two_factor_methods where user_id = mine.user_id) end);
end $$;

-- `code_step` is the 30-second step the typed code belongs to, or nothing when the code was wrong.
create function public.two_factor_app_finish(session uuid, code_step bigint, computer_hash text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.step_session(session);
begin
  if app.method_of(mine.user_id) = 'app' then
    update public.two_factor_methods set last_used_step = code_step
      where user_id = mine.user_id and last_used_step < code_step;
    if found then
      perform app.second_step_done(mine, 'app', computer_hash);
      return true;
    end if;
  end if;
  perform app.second_step_wrong(mine);
  return false;
end $$;

-- Sets two-factor up, or changes how it is done. For the app, the server has checked one code first.
create function public.two_factor_save(
  session uuid, new_kind text, new_secret text, code_step bigint, typed_code_hash text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.step_session(session);
  role constant public.roles := app.role_of(mine.user_id);
  answer app.hit_answer;
  was text;
begin
  perform from public.user_logins where user_id = mine.user_id for update;
  if new_kind not in ('app', 'email') or (new_kind = 'app' and (new_secret is null or code_step is null)) then
    raise exception 'invalid';
  end if;
  if not (case new_kind when 'app' then role.two_factor_app else role.two_factor_email end)
    or not app.may_set_up(role)
  then
    raise exception 'forbidden';
  end if;
  was := app.method_of(mine.user_id);
  if was is not null and not app.second_step_is_fresh(mine) then
    raise exception 'second_step_needed';
  end if;
  if new_kind = 'email' then
    answer := app.count_second_step(mine.user_id);
    if answer.wait_seconds > 0 or mine.first_step = 'email_code' or not app.take_two_factor_code(mine, typed_code_hash)
    then
      if answer.wait_seconds = 0 then
        perform app.second_step_wrong(mine);
      end if;
      return jsonb_build_object('ok', false, 'tries_left', answer.tries_left, 'wait_seconds', answer.wait_seconds);
    end if;
  end if;
  insert into public.two_factor_methods (entity_id, user_id, kind, secret, last_used_step)
    values (mine.entity_id, mine.user_id, new_kind, case when new_kind = 'app' then new_secret end, code_step)
    on conflict (user_id) do update
      set kind = excluded.kind, secret = excluded.secret, last_used_step = excluded.last_used_step;
  update public.user_logins set two_factor_on = true where user_id = mine.user_id;
  delete from public.remembered_computers where user_id = mine.user_id;
  perform app.second_step_done(mine, new_kind, null);
  perform app.write_audit(mine.entity_id, mine.user_id,
    case when was is null then 'Two-factor set up' else 'Two-factor changed' end, 'user', mine.user_id,
    jsonb_build_object('method', was), jsonb_build_object('method', new_kind));
  return jsonb_build_object('ok', true, 'backup_codes', role.base = 'super_admin' and not exists (
    select from public.backup_codes where user_id = mine.user_id and used_at is null));
end $$;

create function app.role_may(role public.roles, permission text) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return (role).base = 'super_admin' or exists (
    select from public.role_permissions p where p.role_id = (role).id and p.permission = role_may.permission);
end $$;

-- Someone who may change roles sets it up before they ask it of their own role.
create function app.may_set_up(role public.roles) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return (role).two_factor <> 'off' or app.role_may(role, 'roles.manage');
end $$;

-- Answers why it stayed on, or nothing.
create function public.two_factor_off() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.my_session();
  role constant public.roles := app.role_of(app.my_user_id());
begin
  if role.id is null or role.two_factor <> 'optional' or not role.two_factor_may_turn_off
    or (select two_factor_locked from public.user_logins where user_id = mine.user_id)
  then
    return 'forbidden';
  end if;
  if not app.second_step_is_fresh(mine) then
    return 'second_step_needed';
  end if;
  update public.user_logins set two_factor_on = false where user_id = mine.user_id;
  delete from public.two_factor_methods where user_id = mine.user_id;
  delete from public.remembered_computers where user_id = mine.user_id;
  perform app.write_audit(mine.entity_id, mine.user_id, 'Two-factor switched off', 'user', mine.user_id, null, null);
  return null;
end $$;

-- What the person's own two-factor pages show. Works before the second step too.
create function public.my_two_factor() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.my_session();
  role constant public.roles := app.role_of(mine.user_id);
begin
  return (
    select jsonb_build_object(
      'session', mine.id, 'user_id', mine.user_id, 'second_step', app.second_step(mine), 'first_step', mine.first_step,
      'may_set_up', app.may_set_up(role),
      'choice', role.two_factor, 'app', role.two_factor_app, 'email', role.two_factor_email,
      'method', app.method_of(mine.user_id), 'remember_days', role.remember_days,
      'may_turn_off', role.two_factor = 'optional' and role.two_factor_may_turn_off and not l.two_factor_locked,
      'fresh', app.second_step_is_fresh(mine), 'username', l.username, 'address', l.email,
      'backup_codes', case when role.base = 'super_admin' then (
        select count(*) from public.backup_codes where user_id = mine.user_id and used_at is null) end)
    from public.user_logins l where l.user_id = mine.user_id);
end $$;

--------------------------------------------------------------------------------------------------------- backup codes

create function public.backup_codes_save(session uuid, code_hashes text[]) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.step_session(session);
  role constant public.roles := app.role_of(mine.user_id);
begin
  if role.base <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  if app.usable_method(mine.user_id, role) is null or not app.second_step_is_fresh(mine) then
    raise exception 'second_step_needed';
  end if;
  if (select count(distinct code) from unnest(code_hashes) code) <> 10 or cardinality(code_hashes) <> 10 then
    raise exception 'invalid';
  end if;
  delete from public.backup_codes where user_id = mine.user_id;
  insert into public.backup_codes (entity_id, user_id, code_hash)
    select mine.entity_id, mine.user_id, code from unnest(code_hashes) code;
  perform app.write_audit(mine.entity_id, mine.user_id, 'New backup codes', 'user', mine.user_id, null, null);
end $$;

-- Also says whom to tell, because a used backup code may be someone else's work.
create function public.backup_code_use(session uuid, typed_code_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.step_session(session);
  answer constant app.hit_answer := app.count_second_step(mine.user_id);
begin
  if answer.wait_seconds > 0 then
    return jsonb_build_object('ok', false, 'tries_left', 0, 'wait_seconds', answer.wait_seconds);
  end if;
  update public.backup_codes set used_at = now()
    where user_id = mine.user_id and code_hash = typed_code_hash and used_at is null
      and (app.role_of(mine.user_id)).base = 'super_admin';
  if not found then
    perform app.second_step_wrong(mine);
    return jsonb_build_object('ok', false, 'tries_left', answer.tries_left, 'wait_seconds', 0);
  end if;
  perform app.second_step_done(mine, 'backup_code', null);
  perform app.write_audit(mine.entity_id, mine.user_id, 'Backup code used', 'user', mine.user_id, null, null);
  return (
    select jsonb_build_object('ok', true, 'email', l.email, 'first_name', u.first_name, 'left', (
      select count(*) from public.backup_codes where user_id = u.id and used_at is null))
    from public.users u join public.user_logins l on l.user_id = u.id where u.id = mine.user_id);
end $$;

--------------------------------------------------------------------------------------------------------- signing in

drop function public.session_start(text, text, text);
-- `computer` is what a remembered computer keeps. The database holds only its fingerprint.
create function public.session_start(
  device text, browser text, from_ip text, place text default null, computer text default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  signed_in_as constant uuid := (auth.jwt() ->> 'session_id')::uuid;
  login public.user_logins;
  mine public.sessions;
begin
  select l.* into login
    from public.user_logins l
    join public.users u on u.id = l.user_id
    join public.entities e on e.id = u.entity_id
    where l.auth_user_id = auth.uid() and u.status = 'active' and e.status <> 'cancelled'
    for share of l;
  if login.user_id is null or signed_in_as is null then
    raise exception 'forbidden';
  end if;
  if not exists (select from auth.sessions where id = signed_in_as and user_id = login.auth_user_id) then
    raise exception 'expired';
  end if;
  insert into public.sessions (entity_id, user_id, auth_session_id, device, browser, ip, place, first_step)
    values (login.entity_id, login.user_id, signed_in_as, left(coalesce(session_start.device, ''), 80),
      left(coalesce(session_start.browser, ''), 80), from_ip::inet, left(coalesce(session_start.place, ''), 80),
      case when auth.jwt() -> 'amr' @> '[{"method": "password"}]' then 'password' else 'email_code' end)
    on conflict (auth_session_id) do nothing
    returning * into mine;
  if mine.id is null then
    raise exception 'expired';
  end if;
  if app.second_step(mine) = 'code' and app.usable_method(mine.user_id, app.role_of(mine.user_id)) is not null then
    update public.remembered_computers set session_id = mine.id
      where user_id = mine.user_id and token_hash = app.scrambled(computer) and expires_at > now()
        and created_at > now() - make_interval(days => (app.role_of(mine.user_id)).remember_days);
    if found then
      update public.sessions set second_step_at = now(), second_step_method = 'remembered' where id = mine.id
        returning * into mine;
    end if;
  end if;
  perform app.forget_tries(login);
  update public.users set last_active_at = now() where id = login.user_id;
  return jsonb_build_object('must_change_password', login.force_password_reset, 'second_step', app.second_step(mine));
end $$;

create function app.session_used(session public.sessions) returns void
language plpgsql volatile set search_path = '' as $$
begin
  update public.sessions set last_active_at = now()
    where id = session.id and last_active_at < now() - interval '1 minute';
  if found then
    update public.users set last_active_at = now() where id = session.user_id;
  end if;
end $$;

create or replace function public.session_check() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.my_session();
begin
  if mine.id is null then
    return null;
  end if;
  perform app.session_used(mine);
  return (
    select jsonb_build_object('must_change_password', force_password_reset, 'second_step', app.second_step(mine),
      'locked', app.is_locked_out(mine.user_id))
    from public.user_logins where user_id = mine.user_id);
end $$;

-- As before, and only after the second step: the unpaid invoice is not for someone who has just the password.
create or replace function public.lock_notice() returns jsonb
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
    where u.id = app.signed_in_user_id() and e.status = 'locked' and app.second_step(app.my_session()) is null);
end $$;

create or replace function public.me() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
begin
  if me is not null then
    perform app.session_used(app.my_session());
  end if;
  return (
    select jsonb_build_object(
      'id', u.id, 'user_number', u.user_number, 'name', trim(u.first_name || ' ' || u.last_name),
      'shown_as', coalesce(u.preferred_name, u.first_name), 'employee_id', u.employee_id,
      'username', l.username, 'email', l.email, 'mobile', u.mobile,
      'role', r.name, 'super_admin', r.base = 'super_admin', 'reports_to', trim(m.first_name || ' ' || m.last_name),
      'location', place.name, 'area', a.name, 'time_zone', place.time_zone,
      'company', e.short_name, 'org_id', e.org_id,
      -- The day two-factor starts, for someone who still has to set it up.
      'two_factor_by', case when r.two_factor = 'mandatory' and r.two_factor_from > now()
        and app.usable_method(u.id, r) is null then r.two_factor_from end,
      -- Their own code for a handover is still missing.
      'handover', exists (
        select from app.open_handover(u.id) h
        where (case when u.id = h.from_user_id then h.from_confirmed_at else h.to_confirmed_at end) is null
          and h.id is not null),
      -- Nobody stands above a Super Admin who loses their phone.
      'no_backup_codes', r.base = 'super_admin' and app.method_of(u.id) is not null and not exists (
        select from public.backup_codes where user_id = u.id and used_at is null),
      'rights', case when r.base = 'super_admin'
        then (select jsonb_agg(p.key order by p.key) from app.permissions p)
        else (select coalesce(jsonb_agg(p.permission order by p.permission), '[]') from public.role_permissions p
          where p.entity_id = u.entity_id and p.role_id = r.id) end)
    from public.users u
    join public.user_logins l on l.user_id = u.id
    join public.entities e on e.id = u.entity_id
    join public.roles r on r.id = u.role_id
    join public.locations place on place.id = u.home_location_id
    join public.areas a on a.id = u.area_id
    left join public.users m on m.id = u.reporting_manager_id
    where u.id = me);
end $$;

-- As before, and the email to the account owner can be switched off.
create or replace function public.sign_in_start(identifier text, from_ip text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  typed constant text := lower(trim(identifier));
  trusted constant boolean := coalesce(auth.role() = 'service_role', false);
  place constant text := case when trusted then 'sign-in:' else 'preview sign-in:' end;
  login public.user_logins;
  person text;
  answer app.hit_answer;
  -- Every name has its own count, which is the one the person sees. The person's count, for the username and the email
  -- address together, decides about the wait.
  by_name app.hit_answer;
  by_person app.hit_answer;
begin
  if trusted and from_ip is not null then
    answer := app.hit('sign-in address:' || app.scrambled(from_ip), 101, '1 minute', '1 minute');
    if answer.wait_seconds > 0 or answer.tries_left = 0 then
      return jsonb_build_object('address', null, 'tries_left', 0, 'wait_seconds', greatest(answer.wait_seconds, 60));
    end if;
  end if;
  login := app.find_login(typed, not trusted);
  by_name := app.hit(place || app.scrambled(typed), 3, '10 minutes', '15 minutes');
  by_person := by_name;
  if login.user_id is not null then
    by_person := app.hit(place || login.user_id, 3, '10 minutes', '15 minutes');
  end if;
  if greatest(by_name.wait_seconds, by_person.wait_seconds) > 0 then
    return jsonb_build_object(
      'address', null, 'tries_left', 0, 'wait_seconds', greatest(by_name.wait_seconds, by_person.wait_seconds));
  end if;
  answer.tries_left := case when by_person.tries_left > 0 then by_name.tries_left else 0 end;
  if not trusted or login.user_id is null or answer.tries_left > 0 then
    return jsonb_build_object(
      'address', app.sign_in_address(login), 'tries_left', answer.tries_left, 'wait_seconds', 0);
  end if;
  -- If this last try is wrong too, the server tells the account owner.
  select trim(first_name || ' ' || last_name) into person from public.users where id = login.user_id;
  return jsonb_build_object(
    'address', app.sign_in_address(login), 'tries_left', 0, 'wait_seconds', 0, 'person', person,
    'owners', (
      select coalesce(jsonb_agg(jsonb_build_object('email', l.email, 'first_name', u.first_name)), '[]')
      from public.users u
      join public.roles r on r.id = u.role_id
      join public.user_logins l on l.user_id = u.id
      where u.entity_id = login.entity_id and r.base = 'super_admin' and u.status = 'active'
        and (select wrong_password_email from public.entities where id = login.entity_id)));
end $$;

create or replace function public.code_request(identifier text, code_purpose text, new_code_hash text, from_ip text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  typed constant text := lower(trim(identifier));
  login public.user_logins;
  answer app.hit_answer;
  role public.roles;
begin
  if from_ip is not null then
    answer := app.hit('codes address:' || app.scrambled(from_ip), 30, '10 minutes', '10 minutes');
    if answer.wait_seconds > 0 then
      return null;
    end if;
  end if;
  login := app.find_login(typed);
  answer := app.hit('codes:' || coalesce(login.user_id::text, app.scrambled(typed)), 3, '5 minutes', '5 minutes');
  if answer.wait_seconds > 0 then
    return null;
  end if;
  delete from app.limits where key = 'code tries:' || code_purpose || app.scrambled(typed);
  -- A password that an Admin chose is reset by an Admin.
  if login.user_id is null or (code_purpose = 'reset' and login.password_set_by is distinct from 'user') then
    return null;
  end if;
  -- When the second step is an emailed code, a mailbox alone would open everything.
  role := app.role_of(login.user_id);
  if app.two_factor_applies(login.user_id, role) and (app.method_of(login.user_id) = 'email'
    or (code_purpose = 'sign_in' and not role.two_factor_app))
  then
    return null;
  end if;
  update public.sign_in_codes set used_at = now()
    where entity_id = login.entity_id and user_id = login.user_id and purpose = code_purpose and used_at is null;
  insert into public.sign_in_codes (entity_id, user_id, purpose, code_hash)
    values (login.entity_id, login.user_id, code_purpose, new_code_hash);
  return (
    select jsonb_build_object('email', login.email, 'first_name', first_name) from public.users where id = login.user_id);
end $$;

-- As before, and a new password ends every remembered computer.
create or replace function app.sign_in_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  login public.user_logins;
begin
  select * into login from public.user_logins where auth_user_id = new.id;
  if login.user_id is null then
    return new;
  end if;
  if new.email is distinct from old.email then
    raise exception 'forbidden';
  end if;
  if new.encrypted_password is distinct from old.encrypted_password then
    if not login.force_password_reset and coalesce(login.new_password_until <= now(), true) then
      raise exception 'forbidden';
    end if;
    update public.user_logins set password_set_by = 'user', force_password_reset = false, new_password_until = null
      where user_id = login.user_id;
    update public.sessions set ended_at = now() where user_id = login.user_id and ended_at is null;
    delete from public.remembered_computers where user_id = login.user_id;
    perform app.forget_tries(login);
    perform app.write_audit(login.entity_id, login.user_id, 'Password changed', 'user', login.user_id, null, null);
  end if;
  return new;
end $$;

----------------------------------------------------------------------------------------------------- ending sessions

-- The person's own, or everyone's for a Super Admin, the one used last first.
create function public.sessions_list(everyone boolean, search text)
returns table (id uuid, user_id uuid, name text, device text, browser text, place text, ip text, signed_in_at timestamptz,
  last_active_at timestamptz, is_this_one boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me constant uuid := app.my_user_id();
begin
  if me is null or (everyone and not app.can('sessions.manage')) then
    raise exception 'forbidden';
  end if;
  return query
    select s.id, s.user_id, p.name, s.device, s.browser, s.place, host(s.ip), s.created_at, s.last_active_at,
      s.id = (app.my_session()).id
    from app.live_sessions s
    join (select u.id, trim(u.first_name || ' ' || u.last_name) as name from public.users u) p on p.id = s.user_id
    where s.entity_id = app.my_entity_id() and (everyone or s.user_id = me)
      and strpos(lower(p.name), lower(trim(coalesce(search, '')))) > 0
    order by s.last_active_at desc, s.id
    limit 200;
end $$;

-- Signs a person's other devices out, and answers how many there were.
create function public.sessions_end_mine() returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.my_session();
  ended int;
begin
  if app.my_user_id() is null then
    raise exception 'forbidden';
  end if;
  delete from public.remembered_computers where user_id = mine.user_id and session_id <> mine.id;
  update public.sessions set ended_at = now()
    where id <> mine.id and id in (select id from app.live_sessions where user_id = mine.user_id);
  get diagnostics ended = row_count;
  if ended > 0 then
    perform app.write_audit(mine.entity_id, mine.user_id, 'Signed out other devices', 'user', mine.user_id, null,
      jsonb_build_object('devices', ended));
  end if;
  return ended;
end $$;

-- Signs out the ticked sessions of other people. The one in use is left alone.
create function public.sessions_end_others(ids uuid[]) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.my_session();
  person record;
  ended int := 0;
begin
  if not app.can('sessions.manage') then
    raise exception 'forbidden';
  end if;
  for person in
    with gone as (
      update public.sessions set ended_at = now()
        where id <> mine.id and id in (
          select id from app.live_sessions where id = any (ids) and entity_id = mine.entity_id)
        returning id, user_id),
    forgotten as (
      -- Also those remembered at a sign-in that is over by now, which no list shows.
      delete from public.remembered_computers
        where user_id in (select user_id from gone) and session_id is distinct from mine.id)
    select user_id, count(*)::int as devices from gone group by user_id
  loop
    ended := ended + person.devices;
    perform app.write_audit(mine.entity_id, mine.user_id, 'Signed out by a Super Admin', 'user', person.user_id, null,
      jsonb_build_object('devices', person.devices));
  end loop;
  return ended;
end $$;

create function public.auto_sign_out_save(after_hours int, at_time time) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  was public.entities;
begin
  if not app.can('sessions.manage') then
    raise exception 'forbidden';
  end if;
  if after_hours not between 1 and 168 then
    raise exception 'invalid';
  end if;
  select * into was from public.entities where id = app.my_entity_id() for update;
  -- What is over by the old choice stays over.
  update public.sessions set ended_at = now()
    where entity_id = was.id and ended_at is null and id not in (select id from app.live_sessions);
  update public.entities set sign_out_after_hours = after_hours, sign_out_at = at_time,
    sign_out_at_since = case when at_time is distinct from was.sign_out_at then now() else was.sign_out_at_since end
    where id = was.id;
  perform app.write_audit(was.id, app.my_user_id(), 'Automatic sign-out changed', 'entity', was.id,
    jsonb_build_object('after_hours', was.sign_out_after_hours, 'at', to_char(was.sign_out_at, 'HH24:MI')),
    jsonb_build_object('after_hours', after_hours, 'at', to_char(at_time, 'HH24:MI')));
end $$;

create function public.wrong_password_email_save(send boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
begin
  if not app.can('company.manage') then
    raise exception 'forbidden';
  end if;
  update public.entities set wrong_password_email = send where id = customer and wrong_password_email <> send;
  if found then
    perform app.write_audit(customer, app.my_user_id(), 'Wrong-password notice changed', 'entity', customer,
      jsonb_build_object('on', not send), jsonb_build_object('on', send));
  end if;
end $$;

------------------------------------------------------------------------------------------------- two-factor of a role

create function app.two_factor_choices(role public.roles) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return jsonb_build_object('two_factor', (role).two_factor, 'may_turn_off', (role).two_factor_may_turn_off,
    'app', (role).two_factor_app, 'emailed_code', case when (role).two_factor_email then 'yes' else 'no' end,
    'remember_days', (role).remember_days, 'starts', (role).two_factor_from);
end $$;

-- Answers what the person has to do first, or nothing when it was saved. `grace` is the days until Mandatory starts.
create function public.role_two_factor_save(
  role_id uuid, choice text, app boolean, email boolean, days int, may_turn_off boolean, grace int
) returns text
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me constant uuid := app.my_user_id();
  mine constant public.sessions := app.my_session();
  strength constant text[] := '{off,optional,mandatory}';
  was public.roles;
  now_is public.roles;
begin
  if not app.can('roles.manage') then
    raise exception 'forbidden';
  end if;
  select r.* into was from public.roles r where r.id = role_id and r.entity_id = app.my_entity_id() for update;
  if was.id is null then
    raise exception 'not_found';
  end if;
  if was.base = 'super_admin' and (app.role_of(me)).base <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  if coalesce(array_position(strength, choice), 0) = 0 or not coalesce(app or email, false)
    or coalesce(days, -1) not between 0 and 30 or coalesce(grace, -1) not between 0 and 14 or may_turn_off is null
    or (was.base = 'super_admin' and choice <> 'mandatory')
  then
    raise exception 'invalid';
  end if;
  now_is := was;
  now_is.two_factor := choice;
  now_is.two_factor_app := app;
  now_is.two_factor_email := email;
  now_is.remember_days := days;
  now_is.two_factor_may_turn_off := may_turn_off;
  if choice = 'mandatory' and was.two_factor <> 'mandatory' then
    now_is.two_factor_from := now() + make_interval(days => grace);
  end if;
  -- A stolen sign-in alone can't lower the company's protection. Taking a way out counts too: its people choose anew.
  if (array_position(strength, choice) < array_position(strength, was.two_factor)
      or was.two_factor_app <> app or was.two_factor_email <> email
      or days > was.remember_days or (may_turn_off and not was.two_factor_may_turn_off))
    and not app.second_step_is_fresh(mine)
  then
    return case when app.method_of(me) is null then 'set_up_first' else 'second_step_needed' end;
  end if;
  if choice = 'mandatory' and (app.role_of(me)).id = was.id and app.usable_method(me, now_is) is null then
    return 'set_up_first';
  end if;
  update public.roles r set two_factor = now_is.two_factor, two_factor_app = now_is.two_factor_app,
    two_factor_email = now_is.two_factor_email, remember_days = now_is.remember_days,
    two_factor_may_turn_off = now_is.two_factor_may_turn_off, two_factor_from = now_is.two_factor_from
    where r.id = was.id;
  perform app.write_audit(was.entity_id, me, 'Two-factor of a role changed', 'role', was.id,
    app.two_factor_choices(was), app.two_factor_choices(now_is), was.name);
  return null;
end $$;

-- For each role: how many people sign in with it, how many of them set two-factor up, and whether it holds a sensitive
-- right (one that no role starts with).
create function public.role_two_factor_counts() returns table (role_id uuid, people int, set_up int, sensitive boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
    select r.id, count(l.user_id)::int, count(l.user_id) filter (where app.usable_method(u.id, r) is not null)::int,
      r.base = 'super_admin' or exists (
        select from public.role_permissions g join app.permissions p on p.key = g.permission
        where g.role_id = r.id and r.base <> all (p.starts_with))
    from public.roles r
    left join public.users u on u.entity_id = r.entity_id and u.role_id = r.id and u.status = 'active'
    left join public.user_logins l on l.user_id = u.id
    where r.entity_id = app.my_entity_id() and app.can('roles.view')
    group by r.id;
end $$;

------------------------------------------------------------------------------------------------ the last Super Admin

-- A customer always keeps an active Super Admin. Looks at the whole change at once, so two people can swap.
create function app.keep_a_super_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- One after the other, or two changes at once could each count on the other person.
  perform from public.entities where id in (
    select w.entity_id from was w join public.roles r on r.id = w.role_id and r.base = 'super_admin') for update;
  if exists (
    select from was w
    join public.roles r on r.id = w.role_id and r.base = 'super_admin'
    join public.entities e on e.id = w.entity_id and e.status <> 'cancelled'
    where w.status = 'active' and not exists (
      select from public.users u where u.entity_id = w.entity_id and u.role_id = r.id and u.status = 'active'))
  then
    raise exception 'last_super_admin';
  end if;
  return null;
end $$;
create trigger keep_a_super_admin after update on public.users referencing old table as was
  for each statement execute function app.keep_a_super_admin();
create trigger keep_a_super_admin_there after delete on public.users referencing old table as was
  for each statement execute function app.keep_a_super_admin();

---------------------------------------------------------------------------------------------------------- handing over

-- The handover this person is part of, while it can still go on.
create function app.open_handover(person uuid) returns public.handovers
language plpgsql stable set search_path = '' as $$
declare
  found_one public.handovers;
begin
  select h.* into found_one from public.handovers h
    join public.users f on f.id = h.from_user_id and f.status = 'active'
    join public.roles r on r.id = f.role_id and r.base = 'super_admin'
    join public.users t on t.id = h.to_user_id and t.status = 'active'
    where person in (h.from_user_id, h.to_user_id) and h.finished_at is null and h.cancelled_at is null
      and h.expires_at > now();
  return found_one;
end $$;

-- Called by the server, which made both codes. A new handover cancels the one before it. Answers whom to send them to.
create function public.handover_start(
  session uuid, new_owner uuid, next_role uuid, from_hash text, to_hash text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.step_session(session);
  answer app.hit_answer;
begin
  if app.second_step(mine) is not null or (app.role_of(mine.user_id)).base <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  if new_owner = mine.user_id
    or not exists (
      select from public.users u
      join public.roles r on r.id = u.role_id
      join public.user_logins l on l.user_id = u.id
      where u.id = new_owner and u.entity_id = mine.entity_id and u.status = 'active' and l.auth_user_id is not null
        and r.base <> 'super_admin')
    or not exists (
      select from public.roles where id = next_role and entity_id = mine.entity_id and base <> 'super_admin')
  then
    raise exception 'invalid';
  end if;
  answer := app.hit('handovers:' || mine.entity_id, 10, '1 hour', '1 hour');
  if answer.wait_seconds > 0 then
    return jsonb_build_object('wait_seconds', answer.wait_seconds);
  end if;
  update public.handovers set cancelled_at = now()
    where entity_id = mine.entity_id and finished_at is null and cancelled_at is null;
  insert into public.handovers (entity_id, from_user_id, to_user_id, next_role_id, from_code_hash, to_code_hash)
    values (mine.entity_id, mine.user_id, new_owner, next_role, from_hash, to_hash);
  perform app.write_audit(
    mine.entity_id, mine.user_id, 'Super Admin handover started', 'user', new_owner, null, null);
  return jsonb_build_object('wait_seconds', 0, 'from', app.whom_to_tell(mine.user_id), 'to', app.whom_to_tell(new_owner));
end $$;

create function app.whom_to_tell(person uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    select jsonb_build_object('email', l.email, 'first_name', u.first_name, 'name', trim(u.first_name || ' ' || u.last_name))
    from public.users u join public.user_logins l on l.user_id = u.id where u.id = person);
end $$;

create function public.handover_now() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  h constant public.handovers := app.open_handover(me);
begin
  if h.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'from', (select trim(first_name || ' ' || last_name) from public.users where id = h.from_user_id),
    'to', (select trim(first_name || ' ' || last_name) from public.users where id = h.to_user_id),
    'next_role', (select name from public.roles where id = h.next_role_id),
    'i_am', case when me = h.from_user_id then 'from' else 'to' end,
    'i_confirmed', case when me = h.from_user_id then h.from_confirmed_at else h.to_confirmed_at end is not null,
    'they_confirmed', case when me = h.from_user_id then h.to_confirmed_at else h.from_confirmed_at end is not null,
    'expires_at', h.expires_at);
end $$;

-- Each person enters the code from their own mailbox. The roles change when both have, and not before.
create function public.handover_confirm(typed_code_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  h public.handovers := app.open_handover(me);
  is_from constant boolean := me = h.from_user_id;
begin
  select * into h from public.handovers
    where id = h.id and finished_at is null and cancelled_at is null for update;
  if h.id is null then
    return jsonb_build_object('ok', false, 'tries_left', 0);
  end if;
  if typed_code_hash is distinct from (case when is_from then h.from_code_hash else h.to_code_hash end) then
    update public.handovers set tries = h.tries + 1, cancelled_at = case when h.tries >= 2 then now() end
      where id = h.id;
    return jsonb_build_object('ok', false, 'tries_left', 2 - h.tries);
  end if;
  update public.handovers set
    from_confirmed_at = case when is_from then now() else from_confirmed_at end,
    to_confirmed_at = case when is_from then to_confirmed_at else now() end
    where id = h.id returning * into h;
  if h.from_confirmed_at is null or h.to_confirmed_at is null then
    return jsonb_build_object('ok', true, 'finished', false);
  end if;
  update public.users u set role_id = case when u.id = h.from_user_id then h.next_role_id else (
      select id from public.roles where entity_id = h.entity_id and base = 'super_admin') end
    where u.id in (h.from_user_id, h.to_user_id);
  delete from public.backup_codes where user_id = h.from_user_id;
  -- A remembered computer isn't enough for a Super Admin.
  delete from public.remembered_computers where user_id = h.to_user_id;
  update public.sessions set second_step_at = null, second_step_method = null
    where user_id = h.to_user_id and second_step_method = 'remembered';
  update public.handovers set finished_at = now() where id = h.id;
  perform app.write_audit(h.entity_id, h.from_user_id, 'Super Admin handed over', 'user', h.to_user_id, null, null);
  return jsonb_build_object('ok', true, 'finished', true,
    'from', app.whom_to_tell(h.from_user_id), 'to', app.whom_to_tell(h.to_user_id), 'others', (
      select coalesce(jsonb_agg(app.whom_to_tell(u.id)), '[]')
      from public.users u join public.roles r on r.id = u.role_id
      where u.entity_id = h.entity_id and r.base = 'super_admin' and u.status = 'active' and u.id <> h.to_user_id));
end $$;

create function public.handover_cancel() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  h constant public.handovers := app.open_handover(me);
begin
  update public.handovers set cancelled_at = now() where id = h.id and finished_at is null and cancelled_at is null;
  if found then
    perform app.write_audit(
      h.entity_id, me, 'Super Admin handover cancelled', 'user', h.to_user_id, null, null);
  end if;
end $$;

---------------------------------------------------------------------------------------------------------- read rules

alter table public.two_factor_methods enable row level security;
alter table public.backup_codes enable row level security;
alter table public.remembered_computers enable row level security;
alter table public.handovers enable row level security;

create policy two_factor_methods_read on public.two_factor_methods for select to authenticated
  using (entity_id = (select app.my_entity_id()) and user_id = (select app.my_user_id()));
create policy backup_codes_read on public.backup_codes for select to authenticated
  using (entity_id = (select app.my_entity_id()) and user_id = (select app.my_user_id()));
create policy remembered_computers_read on public.remembered_computers for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (user_id = (select app.my_user_id())
    or (select app.can('sessions.manage'))));
create policy handovers_read on public.handovers for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.my_user_id()) in (from_user_id, to_user_id));

-- Secrets and fingerprints stay inside.
grant select (id, entity_id, user_id, kind, created_at, updated_at) on public.two_factor_methods to authenticated;
grant select (id, entity_id, user_id, used_at, created_at) on public.backup_codes to authenticated;
grant select (id, entity_id, user_id, session_id, expires_at, created_at) on public.remembered_computers to authenticated;
grant select (id, entity_id, from_user_id, to_user_id, next_role_id, from_confirmed_at, to_confirmed_at, expires_at,
  finished_at, cancelled_at, created_at) on public.handovers to authenticated;

grant execute on function public.session_start(text, text, text, text, text), public.my_two_factor(),
  public.second_step_skip(),
  public.two_factor_off(), public.sessions_list(boolean, text), public.sessions_end_mine(),
  public.sessions_end_others(uuid[]), public.auto_sign_out_save(int, time), public.wrong_password_email_save(boolean),
  public.role_two_factor_save(uuid, text, boolean, boolean, int, boolean, int), public.role_two_factor_counts(),
  public.handover_now(), public.handover_confirm(text), public.handover_cancel() to authenticated;
-- Only the server runs the second step.
grant execute on function public.two_factor_send(uuid, text), public.two_factor_code_use(uuid, text, text),
  public.two_factor_save(uuid, text, text, bigint, text) to service_role;
grant execute on function public.two_factor_app_start(uuid), public.two_factor_app_finish(uuid, bigint, text),
  public.backup_codes_save(uuid, text[]), public.backup_code_use(uuid, text),
  public.handover_start(uuid, uuid, uuid, text, text) to service_role;
