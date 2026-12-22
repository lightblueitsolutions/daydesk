-- M0.4: signing in, sessions, codes and invitations.
--
-- DayDesk's server decides who may try, counts the tries and sends every code itself. Supabase only keeps the password
-- and gives out the sign-in token. A token alone opens nothing: a row in `sessions` has to stand beside it.
--
-- Supabase answers anyone who asks it directly, so it doesn't learn a person's email address. It knows each person by a
-- random address that only DayDesk's server can look up. That way nobody can go around the counting.

----------------------------------------------------------------------------------------------------- counting and waiting

create table app.limits (
  key text primary key,
  hits int not null default 0,
  started_at timestamptz not null default now(),
  locked_until timestamptz
);
comment on table app.limits is 'Counts tries by person, name or address, for minutes at a time. Rows older than a day go.';
create index limits_started on app.limits (started_at);

create type app.hit_answer as (tries_left int, wait_seconds int);

-- Counts one try. The last one allowed starts the wait, so tries sent at the same moment can't slip past the count.
create function app.hit(counted text, most int, during interval, wait_for interval) returns app.hit_answer
language plpgsql volatile set search_path = '' as $$
declare
  row app.limits;
begin
  delete from app.limits where key in (
    select key from app.limits where started_at < now() - interval '1 day'
      and coalesce(locked_until, now()) <= now() limit 20 for update skip locked);
  insert into app.limits (key) values (counted) on conflict do nothing;
  select * into row from app.limits where key = counted for update;
  if row.locked_until > now() then
    return (0, ceil(extract(epoch from row.locked_until - now()))::int);
  end if;
  if row.locked_until is not null or row.started_at <= now() - during then
    row.hits := 0;
    row.started_at := now();
  end if;
  row.hits := row.hits + 1;
  update app.limits set hits = row.hits, started_at = row.started_at,
    locked_until = case when row.hits >= most then now() + wait_for end
  where key = counted;
  return (most - row.hits, 0);
end $$;

create function app.scrambled(words text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  return encode(sha256(convert_to(words, 'UTF8')), 'hex');
end $$;

-------------------------------------------------------------------------------------------------------------- the tables

alter table public.user_logins
  add column password_set_by text check (password_set_by in ('user', 'admin')),
  add column force_password_reset boolean not null default false,
  -- DayDesk opens this for a minute when a person has shown that they may choose a new password.
  add column new_password_until timestamptz,
  -- A sign-in that belongs to a person can't be removed from under them.
  drop constraint user_logins_auth_user_id_fkey,
  add constraint user_logins_auth_user_id_fkey foreign key (auth_user_id) references auth.users (id) on delete restrict;

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  user_id uuid not null,
  auth_session_id uuid not null unique,
  device text not null default '' check (char_length(device) <= 80),
  browser text not null default '' check (char_length(browser) <= 80),
  ip inet,
  last_active_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, user_id) references public.users (entity_id, id) on delete cascade
);
create index sessions_user on public.sessions (entity_id, user_id);
create trigger touch before update on public.sessions for each row execute function app.touch();

create table public.sign_in_codes (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  user_id uuid not null,
  purpose text not null check (purpose in ('sign_in', 'reset')),
  channel text not null default 'email' check (channel in ('email', 'sms')),
  code_hash text not null,
  tries int not null default 0,
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, user_id) references public.users (entity_id, id) on delete cascade
);
create index sign_in_codes_user on public.sign_in_codes (entity_id, user_id, created_at desc);
create trigger touch before update on public.sign_in_codes for each row execute function app.touch();

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  user_id uuid not null,
  token_hash text not null unique,
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz,
  cancelled_at timestamptz,
  invited_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entity_id, user_id) references public.users (entity_id, id) on delete cascade,
  foreign key (entity_id, invited_by) references public.users (entity_id, id)
);
create index invitations_user on public.invitations (entity_id, user_id);
create index invitations_by on public.invitations (entity_id, invited_by);
create trigger touch before update on public.invitations for each row execute function app.touch();

-- Only a Super Admin has a right that no role may be given.
insert into app.permissions (key, may_have, starts_with) values ('sessions.manage', '{}', '{}');

------------------------------------------------------------------------------------------------------ who is asking

-- The person whose live session this is, even when they still have to change their password. Only what a person needs
-- to finish signing in asks here. Everything else asks app.my_user_id().
create function app.signed_in_user_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select u.id
    from public.sessions s
    join public.user_logins l on l.user_id = s.user_id
    join public.users u on u.id = s.user_id
    join public.entities e on e.id = u.entity_id
    where s.auth_session_id = (auth.jwt() ->> 'session_id')::uuid and l.auth_user_id = auth.uid()
      and s.ended_at is null and s.last_active_at > now() - interval '7 days'
      and u.status = 'active' and e.status <> 'cancelled');
end $$;

create or replace function app.my_user_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select l.user_id from public.user_logins l
    where l.user_id = app.signed_in_user_id() and not l.force_password_reset);
end $$;

-- The person behind a username or an email address, if they can sign in today.
create function app.find_login(typed text, demo_only boolean default false) returns public.user_logins
language plpgsql stable set search_path = '' as $$
declare
  login public.user_logins;
begin
  select l.* into login
    from public.user_logins l
    join public.users u on u.id = l.user_id
    join public.entities e on e.id = u.entity_id
    where (l.username = typed or l.email = typed) and l.auth_user_id is not null
      and u.status = 'active' and e.status <> 'cancelled' and (e.is_demo or not demo_only);
  return login;
end $$;

create function app.sign_in_address(login public.user_logins) returns text
language plpgsql stable set search_path = '' as $$
begin
  return (select email from auth.users where id = login.auth_user_id);
end $$;

create function app.forget_tries(login public.user_logins) returns void
language plpgsql volatile set search_path = '' as $$
begin
  delete from app.limits where key in (
    select place || name from unnest(array['sign-in:', 'preview sign-in:']) place,
      unnest(array[login.user_id::text, app.scrambled(login.username), app.scrambled(login.email)]) name);
end $$;

-------------------------------------------------------------------------------------------------------------- signing in

-- Called before the password is tried. It counts the try first, and answers a name that nobody has in the same way.
-- Preview links don't hold the server key, so for them it knows only the demo company's people (architecture 9, rule 1).
-- Their tries count apart, or a visitor could compare the two counts and learn who has an account.
create function public.sign_in_start(identifier text, from_ip text) returns jsonb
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
      where u.entity_id = login.entity_id and r.base = 'super_admin' and u.status = 'active'));
end $$;

-- Called with the new sign-in token, once the password or the code was right. A new password ends every sign-in, also
-- one that never came here, so the sign-in must still stand. The lock lets only one of the two happen at a time.
create function public.session_start(device text, browser text, from_ip text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant uuid := (auth.jwt() ->> 'session_id')::uuid;
  login public.user_logins;
begin
  select l.* into login
    from public.user_logins l
    join public.users u on u.id = l.user_id
    join public.entities e on e.id = u.entity_id
    where l.auth_user_id = auth.uid() and u.status = 'active' and e.status <> 'cancelled'
    for share of l;
  if login.user_id is null or session is null then
    raise exception 'forbidden';
  end if;
  if not exists (select from auth.sessions where id = session and user_id = login.auth_user_id) then
    raise exception 'expired';
  end if;
  insert into public.sessions (entity_id, user_id, auth_session_id, device, browser, ip)
    values (login.entity_id, login.user_id, session, left(coalesce(session_start.device, ''), 80),
      left(coalesce(session_start.browser, ''), 80), from_ip::inet)
    on conflict (auth_session_id) do nothing;
  if not found then
    raise exception 'expired';
  end if;
  perform app.forget_tries(login);
  update public.users set last_active_at = now() where id = login.user_id;
  return jsonb_build_object('must_change_password', login.force_password_reset);
end $$;

-- Called on every full page load. Empty when the session has ended.
create function public.session_check() returns jsonb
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
    select jsonb_build_object('must_change_password', force_password_reset)
    from public.user_logins where user_id = person);
end $$;

create function public.session_end() returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.sessions set ended_at = now()
    where auth_session_id = (auth.jwt() ->> 'session_id')::uuid and user_id = app.signed_in_user_id();
end $$;

-- What every page shows about the person who is signed in.
create function public.me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select jsonb_build_object(
      'id', u.id, 'user_number', u.user_number, 'name', trim(u.first_name || ' ' || u.last_name),
      'shown_as', coalesce(u.preferred_name, u.first_name), 'employee_id', u.employee_id,
      'username', l.username, 'email', l.email, 'mobile', u.mobile,
      'role', r.name, 'reports_to', trim(m.first_name || ' ' || m.last_name),
      'location', place.name, 'area', a.name, 'time_zone', place.time_zone,
      'company', e.short_name, 'org_id', e.org_id,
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
    where u.id = app.my_user_id());
end $$;

--------------------------------------------------------------------------------------------------------------- passwords

-- The password itself lives with Supabase, which would let anyone who holds a sign-in token choose a new one. Only
-- DayDesk decides when a password may change, and the address that Supabase knows the person by never does.
create function app.sign_in_changed() returns trigger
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
    perform app.forget_tries(login);
    perform app.write_audit(login.entity_id, login.user_id, 'Password changed', 'user', login.user_id, null, null);
  end if;
  return new;
end $$;
create trigger daydesk_sign_in_changed before update of email, encrypted_password on auth.users
  for each row execute function app.sign_in_changed();

----------------------------------------------------------------------------------------------------------- emailed codes

-- Keeps the fingerprint of a new code and says where to send it. Empty when nothing should be sent; the page says the
-- same either way.
create function public.code_request(identifier text, code_purpose text, new_code_hash text, from_ip text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  typed constant text := lower(trim(identifier));
  login public.user_logins;
  answer app.hit_answer;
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
  update public.sign_in_codes set used_at = now()
    where entity_id = login.entity_id and user_id = login.user_id and purpose = code_purpose and used_at is null;
  insert into public.sign_in_codes (entity_id, user_id, purpose, code_hash)
    values (login.entity_id, login.user_id, code_purpose, new_code_hash);
  return (
    select jsonb_build_object('email', login.email, 'first_name', first_name) from public.users where id = login.user_id);
end $$;

create function public.code_use(identifier text, code_purpose text, typed_code_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  typed constant text := lower(trim(identifier));
  counted constant text := 'code tries:' || code_purpose || app.scrambled(typed);
  login constant public.user_logins := app.find_login(typed);
  wrong_today constant text := 'wrong codes:' || coalesce(login.user_id::text, app.scrambled(typed));
  blocked_until constant timestamptz := (select locked_until from app.limits where key = wrong_today);
  answer app.hit_answer;
  sent public.sign_in_codes;
begin
  -- Every new code brings new tries, so someone patient could go on guessing. The day has its own limit.
  if blocked_until > now() then
    return jsonb_build_object(
      'ok', false, 'tries_left', 0, 'wait_seconds', ceil(extract(epoch from blocked_until - now()))::int);
  end if;
  answer := app.hit(counted, 3, '10 minutes', '10 minutes');
  if answer.wait_seconds > 0 then
    return jsonb_build_object('ok', false, 'tries_left', 0);
  end if;
  update public.sign_in_codes set tries = tries + 1
    where id = (
      select id from public.sign_in_codes
      where entity_id = login.entity_id and user_id = login.user_id and purpose = code_purpose
        and used_at is null and expires_at > now()
      order by created_at desc limit 1)
      and used_at is null
    returning * into sent;
  -- The count on the code itself also covers someone who types the username once and the email address the next time.
  if sent.id is null or sent.tries > 3 or sent.code_hash <> typed_code_hash then
    perform app.hit(wrong_today, 10, '1 day', '1 day');
    return jsonb_build_object('ok', false, 'tries_left', answer.tries_left);
  end if;
  update public.sign_in_codes set used_at = now() where id = sent.id;
  delete from app.limits where key = counted;
  if code_purpose = 'reset' then
    update public.user_logins set new_password_until = now() + interval '1 minute' where user_id = login.user_id;
  end if;
  return jsonb_build_object(
    'ok', true, 'tries_left', 3, 'address', app.sign_in_address(login), 'auth_user_id', login.auth_user_id);
end $$;

------------------------------------------------------------------------------------------------------------- invitations

-- Called by the functions that add people. The newest invitation cancels the ones before it.
create function app.create_invitation(person uuid, new_token_hash text, by_person uuid) returns void
language plpgsql set search_path = '' as $$
begin
  update public.invitations set cancelled_at = now() where user_id = person and used_at is null and cancelled_at is null;
  insert into public.invitations (entity_id, user_id, token_hash, invited_by)
    select entity_id, id, new_token_hash, by_person from public.users where id = person;
end $$;

-- The invitation behind a link, if the person can still use it.
create function app.open_invitation(link_hash text) returns public.invitations
language plpgsql stable set search_path = '' as $$
declare
  found_one public.invitations;
begin
  select i.* into found_one
    from public.invitations i
    join public.users u on u.id = i.user_id
    join public.user_logins l on l.user_id = i.user_id
    join public.entities e on e.id = i.entity_id
    where i.token_hash = link_hash and i.used_at is null and i.cancelled_at is null and i.expires_at > now()
      and l.auth_user_id is null and u.status in ('invited', 'active') and e.status <> 'cancelled';
  return found_one;
end $$;

create function public.invite_open(link_hash text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  invitation constant public.invitations := app.open_invitation(link_hash);
begin
  return (
    select jsonb_build_object(
      'company', e.name, 'role', r.name, 'user_number', u.user_number, 'username', l.username)
    from public.users u
    join public.entities e on e.id = u.entity_id
    join public.roles r on r.id = u.role_id
    join public.user_logins l on l.user_id = u.id
    where u.id = invitation.user_id);
end $$;

create function app.save_username(person uuid, wanted text) returns void
language plpgsql set search_path = '' as $$
begin
  update public.user_logins set username = lower(trim(wanted)) where user_id = person;
exception
  when unique_violation then raise exception 'duplicate';
  when check_violation then raise exception 'invalid';
end $$;

-- First half of joining: keeps the username, before the server makes the sign-in.
create function public.invite_claim(link_hash text, wanted_username text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  invitation constant public.invitations := app.open_invitation(link_hash);
begin
  if invitation.id is null then
    raise exception 'expired';
  end if;
  perform app.save_username(invitation.user_id, wanted_username);
end $$;

-- Second half: ties the new sign-in to the person. When the form was sent twice, the first one stays.
create function public.invite_finish(link_hash text, new_auth_user_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  invitation constant public.invitations := app.open_invitation(link_hash);
begin
  update public.user_logins set auth_user_id = new_auth_user_id, password_set_by = 'user', force_password_reset = false
    where user_id = invitation.user_id and auth_user_id is null;
  if not found then
    raise exception 'expired';
  end if;
  update public.users set status = 'active' where id = invitation.user_id;
  update public.invitations set used_at = now() where id = invitation.id;
  perform app.write_audit(
    invitation.entity_id, invitation.user_id, 'Invitation accepted', 'user', invitation.user_id, null, null);
end $$;

--------------------------------------------------------------------------------------------------------------- usernames

create function public.username_free(wanted text, from_ip text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  answer app.hit_answer;
begin
  if me is null and auth.role() is distinct from 'service_role' then
    raise exception 'forbidden';
  end if;
  answer := app.hit('usernames:' || coalesce(me::text, app.scrambled(coalesce(from_ip, ''))), 60, '1 minute', '1 minute');
  if answer.wait_seconds > 0 then
    raise exception 'too_many_tries';
  end if;
  return not exists (
    select from public.user_logins where username = lower(trim(wanted)) and user_id is distinct from me);
end $$;

-- Answers why the username wasn't kept, or nothing when it was. An error would also undo the counting.
create function public.username_change(wanted text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  was public.user_logins;
  answer app.hit_answer;
begin
  select * into was from public.user_logins where user_id = me for update;
  if was.user_id is null then
    raise exception 'forbidden';
  end if;
  answer := app.hit('username changes:' || me, 10, '1 hour', '1 hour');
  if answer.wait_seconds > 0 then
    return 'too_many_tries';
  end if;
  begin
    perform app.save_username(me, wanted);
  exception
    when raise_exception then return sqlerrm;
  end;
  if was.username <> lower(trim(wanted)) then
    perform app.write_audit(was.entity_id, me, 'Username changed', 'user', me,
      jsonb_build_object('username', was.username), jsonb_build_object('username', lower(trim(wanted))));
  end if;
  return null;
end $$;

---------------------------------------------------------------------------------------------------------- read rules

alter table public.sessions enable row level security;
alter table public.sign_in_codes enable row level security;
alter table public.invitations enable row level security;

create policy sessions_read on public.sessions for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (user_id = (select app.my_user_id())
    or (select app.can('sessions.manage'))));
create policy sign_in_codes_read on public.sign_in_codes for select to authenticated
  using (entity_id = (select app.my_entity_id()) and user_id = (select app.my_user_id()));
create policy invitations_read on public.invitations for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('masters.view'))
    and user_id = any ((select app.my_person_ids())::uuid[]));

grant select on public.sessions to authenticated;
-- Fingerprints stay inside. A 6-digit code can be worked out from its fingerprint.
grant select (id, entity_id, user_id, purpose, channel, expires_at, used_at, created_at) on public.sign_in_codes
  to authenticated;
grant select (id, entity_id, user_id, expires_at, used_at, cancelled_at, invited_by, created_at) on public.invitations
  to authenticated;

grant execute on function public.sign_in_start(text, text) to anon, service_role;
grant execute on function public.session_start(text, text, text), public.session_check(), public.session_end(),
  public.me(), public.username_change(text) to authenticated;
grant execute on function public.username_free(text, text) to authenticated, service_role;
grant execute on function public.code_request(text, text, text, text), public.code_use(text, text, text),
  public.invite_open(text), public.invite_claim(text, text), public.invite_finish(text, uuid) to service_role;

-- Supabase adds this one to a new project. It only belongs to a database trigger, so nobody needs to call it.
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
