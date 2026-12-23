-- M31: a person's own AI assistant (MCP). It signs in through DayDesk with OAuth 2.1, acts as that person through the same
-- checked functions as the pages, and every call is written down. It is off until the role allows it AND the person
-- switches it on. An assistant has a key of its own that opens /connect-ai and nothing else.

-- The person's own switch.
alter table public.user_logins add column ai_on boolean not null default false;

-- The AI apps that asked for a sign-in. They belong to no company, and what they call themselves isn't checked.
create table app.ai_apps (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  return_to text[] not null check (cardinality(return_to) between 1 and 5),
  created_at timestamptz not null default now(),
  used_at timestamptz
);

create table public.ai_connections (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  person_id uuid not null,
  app_id uuid references app.ai_apps on delete set null,
  app_name text not null,
  -- Whether the person had passed the second step of the sign-in when they pressed Allow.
  second_step boolean not null,
  last_used_at timestamptz,
  ended_at timestamptz,
  ended_why text check (ended_why in ('person', 'super_admin', 'switch', 'role', 'access', 'replaced', 'key_reused')),
  unique (entity_id, id),
  foreign key (entity_id, person_id) references public.users (entity_id, id) on delete cascade
);
create index ai_connections_person on public.ai_connections (entity_id, person_id, created_at desc);
create index ai_connections_app on public.ai_connections (app_id);
create index ai_connections_open on public.ai_connections (entity_id) where ended_at is null;
create trigger touch before update on public.ai_connections for each row execute function app.touch();

-- The keys of a connection, as fingerprints. Nobody reads them.
create table app.ai_keys (
  connection_id uuid primary key references public.ai_connections on delete cascade,
  key_hash text not null unique,
  key_until timestamptz not null,
  renew_hash text not null unique,
  renew_until timestamptz not null
);

-- The renewals that were used. Whoever comes with one of them later has a copy, so the connection ends.
create table app.ai_used_renewals (
  renew_hash text primary key,
  connection_id uuid not null references public.ai_connections on delete cascade,
  used_at timestamptz not null default now()
);
create index ai_used_renewals_connection on app.ai_used_renewals (connection_id, used_at);

-- What an app gets after Allow, to exchange once within a minute.
create table app.ai_codes (
  code_hash text primary key,
  app_id uuid not null references app.ai_apps on delete cascade,
  entity_id uuid not null,
  person_id uuid not null,
  return_to text not null,
  challenge text not null,
  second_step boolean not null,
  ends_at timestamptz not null default now() + interval '1 minute',
  connection_id uuid references public.ai_connections on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id) on delete cascade
);
create index ai_codes_ends on app.ai_codes (ends_at);

-- Everything that an assistant did or was refused. Nothing changes it, and it goes when the company's data goes.
create table public.ai_activity (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities,
  created_at timestamptz not null default clock_timestamp(),
  person_id uuid not null,
  connection_id uuid,
  app_name text not null,
  tool text not null,
  kind text not null check (kind in ('viewed', 'changed', 'connection')),
  about text check (char_length(about) <= 200),
  result text not null check (result in ('done', 'refused', 'failed')),
  foreign key (entity_id, person_id) references public.users (entity_id, id) on delete cascade,
  foreign key (entity_id, connection_id) references public.ai_connections (entity_id, id) on delete cascade
);
create index ai_activity_newest on public.ai_activity (entity_id, created_at desc, id);
create index ai_activity_person on public.ai_activity (entity_id, person_id, created_at desc, id);
create index ai_activity_connection on public.ai_activity (entity_id, connection_id, created_at desc);

alter table app.ai_apps enable row level security;
alter table app.ai_keys enable row level security;
alter table app.ai_used_renewals enable row level security;
alter table app.ai_codes enable row level security;
alter table public.ai_connections enable row level security;
alter table public.ai_activity enable row level security;

-- Their own, and everyone's for the Super Admin.
create policy ai_connections_read on public.ai_connections for select to authenticated
  using (entity_id = (select app.my_entity_id())
    and (person_id = (select app.my_user_id()) or (select app.my_role_base()) = 'super_admin'));
create policy ai_activity_read on public.ai_activity for select to authenticated
  using (entity_id = (select app.my_entity_id())
    and (person_id = (select app.my_user_id()) or (select app.my_role_base()) = 'super_admin'));
grant execute on function app.my_role_base() to authenticated;
grant select on public.ai_connections, public.ai_activity to authenticated;

-- The role of the Super Admin always has it. Every other one starts without.
create function app.ai_in_role(role public.roles) returns boolean
language sql immutable set search_path = '' as $$
  select (role).base = 'super_admin' or (role).ai_allowed;
$$;

-- A connection, if it may still be used at this moment. Asked again with each call, so whatever ends it ends it at once.
create function app.ai_connection_open(connection uuid) returns public.ai_connections
language plpgsql stable set search_path = '' as $$
declare
  found_one public.ai_connections;
begin
  select c.* into found_one
  from public.ai_connections c
  join public.users u on u.id = c.person_id
  join public.user_logins l on l.user_id = u.id
  join public.entities e on e.id = c.entity_id
  join public.roles r on r.id = u.role_id
  where c.id = connection and c.ended_at is null and u.status = 'active' and l.ai_on and not l.force_password_reset
    and e.status not in ('cancelled', 'locked') and app.ai_in_role(r)
    -- A role that asks for a second step since then asks an assistant's person for it too: they connect again.
    and (c.second_step or not app.two_factor_applies(u.id, r));
  return found_one;
end $$;

-- Whether it can be used, now or with a renewal. The lists show only these.
create function app.ai_is_live(connection uuid) returns boolean
language sql stable set search_path = '' as $$
  select (app.ai_connection_open(connection)).id is not null
    and exists (select from app.ai_keys k where k.connection_id = connection and k.renew_until > now());
$$;

-- The connection for which the database works now. Only ai_use sets it, and nobody can send it: it isn't in any sign-in.
create function app.ai_now() returns public.ai_connections
language plpgsql stable set search_path = '' as $$
declare
  none public.ai_connections;
  connection constant uuid := (auth.jwt() ->> 'ai_connection')::uuid;
begin
  if connection is null then
    return none;
  end if;
  return app.ai_connection_open(connection);
end $$;

-- As before, and an assistant is its person. What a session is needed for (passwords, second steps, sessions, whatever only
-- the Super Admin may do) goes by app.my_session(), which knows no assistant.
create or replace function app.my_user_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  mine constant public.sessions := app.my_session();
begin
  if mine.id is null then
    return (app.ai_now()).person_id;
  elsif app.second_step(mine) is not null then
    return null;
  end if;
  return (select user_id from public.user_logins where user_id = mine.user_id and not force_password_reset
    and not app.is_locked_out(mine.user_id));
end $$;

-- The audit trail says when a change came through an assistant, and through which one.
create or replace function app.write_audit(customer uuid, actor uuid, action text, target_kind text, target_id uuid,
  was jsonb, now_is jsonb, detail text default null, via text default 'screen', ip inet default null, device text default null)
returns void
language plpgsql set search_path = '' as $$
declare
  assistant constant public.ai_connections := case when via = 'screen' then app.ai_now() end;
begin
  insert into public.audit_log
    (entity_id, actor_id, actor_name, action, target_kind, target_id, before_after, detail, via, ip, device)
  values (
    customer, actor,
    coalesce((select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = actor), 'DayDesk'),
    write_audit.action, write_audit.target_kind, write_audit.target_id,
    case when was is not null or now_is is not null then
      jsonb_build_object('before', app.without_contact_details(was, now_is), 'after', app.without_contact_details(now_is, was)) end,
    -- What a person types into a note can hold an address or a number too.
    regexp_replace(regexp_replace(write_audit.detail, '[^\s@]+@[^\s@]+\.[[:alnum:]-]+', '[email]', 'g'),
      '\+[0-9][0-9 -]{6,}[0-9]', '[phone]', 'g'),
    case when assistant.id is not null then 'ai' else write_audit.via end, write_audit.ip,
    case when assistant.id is not null then assistant.app_name else write_audit.device end);
end $$;

create function app.note_ai(connection public.ai_connections, tool text, kind text, about text, result text) returns void
language sql volatile set search_path = '' as $$
  insert into public.ai_activity (entity_id, person_id, connection_id, app_name, tool, kind, about, result)
    values ((connection).entity_id, (connection).person_id, (connection).id, (connection).app_name, tool, kind, left(about, 200), result);
$$;

-- Ends connections. Their keys go with it.
create function app.end_ai(connections uuid[], why text) returns int
language plpgsql volatile set search_path = '' as $$
declare
  one public.ai_connections;
  ended int := 0;
begin
  for one in
    update public.ai_connections c set ended_at = now(), ended_why = why
      where c.id = any (connections) and c.ended_at is null returning c.*
  loop
    delete from app.ai_keys k where k.connection_id = one.id;
    perform app.note_ai(one, 'disconnected', 'connection', null, 'done');
    ended := ended + 1;
  end loop;
  return ended;
end $$;

create function app.ai_of(person uuid) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select c.id from public.ai_connections c where c.person_id = person and c.ended_at is null);
$$;

-- Whoever is deactivated, moves to other hands or has their second step reset loses their assistants too.
create or replace function app.end_access(person uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform app.end_ai(app.ai_of(person), 'access');
  update public.sessions set ended_at = now() where user_id = person and ended_at is null;
  delete from auth.sessions s using public.user_logins l where l.user_id = person and s.user_id = l.auth_user_id;
  delete from public.remembered_computers where user_id = person;
  delete from app.push_subscriptions where user_id = person;
  update public.invitations set cancelled_at = now() where user_id = person and used_at is null and cancelled_at is null;
  update public.sign_in_codes set used_at = now() where user_id = person and used_at is null;
end $$;

-- As before, and a new password ends the person's assistants too: whoever knew the old one could have allowed one.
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
    update public.user_logins set password_set_by = 'user', force_password_reset = false, new_password_until = null,
        reset_until = null
      where user_id = login.user_id;
    update public.sessions set ended_at = now() where user_id = login.user_id and ended_at is null;
    delete from public.remembered_computers where user_id = login.user_id;
    perform app.end_ai(app.ai_of(login.user_id), 'access');
    perform app.forget_tries(login);
    perform app.write_audit(login.entity_id, login.user_id, 'Password changed', 'user', login.user_id, null, null);
  end if;
  return new;
end $$;

-- Another role that has it not ends them as well.
create function app.ai_follows_role() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not app.ai_in_role((select r from public.roles r where r.id = new.role_id)) then
    perform app.end_ai(app.ai_of(new.id), 'role');
  end if;
  return null;
end $$;
create trigger ai_follows_role after update of role_id on public.users for each row
  when (new.role_id is distinct from old.role_id) execute function app.ai_follows_role();

-- ===== The sign-in of an AI app. The site's server asks these. =====

-- An app introduces itself. Where it wants to be sent back to is fixed from then on.
-- Its name is what it calls itself, without signs that nobody sees or that turn the words around.
-- An assistant on the internet introduces itself for all of its customers from a few addresses, so the limit is wide.
create function public.ai_app_add(called text, return_to text[], from_ip text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  name constant text := left(coalesce(nullif(trim(regexp_replace(called, '[[:cntrl:]\s\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]+', ' ', 'g')), ''), 'An AI app'), 60);
  tries app.hit_answer := app.hit('ai app:' || app.scrambled(coalesce(from_ip, '')), 300, '1 hour', '10 minutes');
  made uuid;
begin
  if tries.wait_seconds > 0 then
    return jsonb_build_object('wait_seconds', tries.wait_seconds);
  end if;
  -- Those that nobody ever allowed.
  delete from app.ai_apps a where a.id in (
    select o.id from app.ai_apps o where o.used_at is null and o.created_at < now() - interval '1 day' limit 50);
  delete from app.ai_codes c where c.ends_at < now() - interval '1 day';
  insert into app.ai_apps (name, return_to) values (name, ai_app_add.return_to) returning id into made;
  return jsonb_build_object('id', made, 'name', name);
end $$;

create function app.ai_fresh_keys(connection uuid) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  key constant text := 'dda_' || encode(extensions.gen_random_bytes(32), 'hex');
  renew constant text := 'ddr_' || encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into app.ai_used_renewals (renew_hash, connection_id)
    select k.renew_hash, k.connection_id from app.ai_keys k where k.connection_id = connection;
  delete from app.ai_used_renewals o where o.connection_id = connection and o.used_at < now() - interval '30 days';
  insert into app.ai_keys (connection_id, key_hash, key_until, renew_hash, renew_until)
    values (connection, app.fingerprint(key), now() + interval '1 hour', app.fingerprint(renew), now() + interval '30 days')
    on conflict (connection_id) do update set key_hash = excluded.key_hash, key_until = excluded.key_until,
      renew_hash = excluded.renew_hash, renew_until = excluded.renew_until;
  return jsonb_build_object('key', key, 'renew', renew, 'seconds', 3600);
end $$;

-- The code for the first keys. It works once. A second use means that somebody has a copy, so it ends what the first made.
create function public.ai_code_use(code text, app_id uuid, return_to text, challenge text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  mine app.ai_codes;
  connection public.ai_connections;
begin
  select c.* into mine from app.ai_codes c where c.code_hash = app.fingerprint(code) for update;
  if mine.connection_id is not null then
    perform app.end_ai(array[mine.connection_id], 'key_reused');
    return null;
  end if;
  if mine.code_hash is null or mine.ends_at < now() or mine.app_id is distinct from ai_code_use.app_id
    or mine.return_to is distinct from ai_code_use.return_to or mine.challenge is distinct from ai_code_use.challenge then
    return null;
  end if;
  -- The same app connected again takes the place of its older connection.
  perform app.end_ai(array(select c.id from public.ai_connections c
    where c.person_id = mine.person_id and c.app_id = mine.app_id and c.ended_at is null), 'replaced');
  insert into public.ai_connections (entity_id, person_id, app_id, app_name, second_step)
    select mine.entity_id, mine.person_id, a.id, a.name, mine.second_step from app.ai_apps a where a.id = mine.app_id
    returning * into connection;
  update app.ai_codes c set connection_id = connection.id where c.code_hash = mine.code_hash;
  if (app.ai_connection_open(connection.id)).id is null then
    perform app.end_ai(array[connection.id], 'access');
    return null;
  end if;
  update app.ai_apps a set used_at = now() where a.id = mine.app_id;
  perform app.note_ai(connection, 'connected', 'connection', null, 'done');
  perform app.write_audit(connection.entity_id, connection.person_id, 'AI assistant connected', 'user', connection.person_id,
    null, null, connection.app_name);
  return app.ai_fresh_keys(connection.id);
end $$;

-- New keys for the last ones, while the person may still have an assistant.
create function public.ai_key_renew(renew text, app_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  keys app.ai_keys;
  used app.ai_used_renewals;
  connection public.ai_connections;
begin
  select k.* into keys from app.ai_keys k where k.connection_id = coalesce(
    (select n.connection_id from app.ai_keys n where n.renew_hash = app.fingerprint(renew)),
    (select o.connection_id from app.ai_used_renewals o where o.renew_hash = app.fingerprint(renew))) for update;
  if keys.connection_id is null then
    return null;
  end if;
  connection := app.ai_connection_open(keys.connection_id);
  if connection.id is null or connection.app_id is distinct from ai_key_renew.app_id then
    return null;
  end if;
  -- An app whose answer got lost asks once more with the old one. After a minute somebody has a copy.
  select o.* into used from app.ai_used_renewals o where o.renew_hash = app.fingerprint(renew);
  if used.used_at < now() - interval '1 minute' then
    perform app.end_ai(array[connection.id], 'key_reused');
    return null;
  end if;
  if keys.renew_until < now() then
    return null;
  end if;
  return app.ai_fresh_keys(connection.id);
end $$;

-- An app that says goodbye itself.
create function public.ai_key_end(key text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.end_ai(array(select k.connection_id from app.ai_keys k where app.fingerprint(key) in (k.key_hash, k.renew_hash)), 'person');
end $$;

-- ===== The person on DayDesk's own pages =====

-- An app on the person's own computer listens on another port each time. Everything else has to be the same letter by letter.
create function app.ai_knows(asks app.ai_apps, address text) returns boolean
language sql immutable set search_path = '' as $$
  select exists (select from unnest((asks).return_to) known
    where known = address or (known ~ '^http://(localhost|127\.0\.0\.1|\[::1\])[:/]'
      and regexp_replace(known, '^(http://[^/]*?)(:[0-9]+)?(/|$)', '\1\3') = regexp_replace(address, '^(http://[^/]*?)(:[0-9]+)?(/|$)', '\1\3')));
$$;

-- What stands in the way of an assistant for this person: nothing, their role, or their own switch.
create function app.ai_refusal(person uuid) returns text
language sql stable set search_path = '' as $$
  select case when not app.ai_in_role(app.role_of(person)) then 'role'
    when not (select l.ai_on from public.user_logins l where l.user_id = person) then 'switch' end;
$$;

-- For an assistant that asks for something of a person, nobody but the person can answer.
create function app.need_me() returns public.users
language plpgsql stable set search_path = '' as $$
declare
  me public.users;
begin
  if (app.ai_now()).id is null then
    select u.* into me from public.users u where u.id = (select app.my_user_id());
  end if;
  if me.id is null then
    raise exception 'forbidden';
  end if;
  return me;
end $$;

-- What the page "Connect ... to DayDesk" shows. Nothing for an app or an address that isn't known.
create function public.ai_asks(app_id uuid, return_to text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_me();
begin
  return (select jsonb_build_object('app', a.name, 'refused', app.ai_refusal(me.id), 'person', app.full_name(me),
      'role', (app.role_of(me.id)).name, 'company', (select e.name from public.entities e where e.id = me.entity_id))
    from app.ai_apps a where a.id = ai_asks.app_id and app.ai_knows(a, ai_asks.return_to));
end $$;

-- The person pressed Allow. The answer is the code that goes back to the app.
create function public.ai_allow(app_id uuid, return_to text, challenge text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_me();
  code constant text := encode(extensions.gen_random_bytes(32), 'hex');
  asks app.ai_apps;
  refusal constant text := app.ai_refusal(me.id);
begin
  select a.* into asks from app.ai_apps a where a.id = ai_allow.app_id and app.ai_knows(a, ai_allow.return_to);
  if asks.id is null then
    raise exception 'not_found';
  end if;
  if (app.hit('ai allow:' || me.id, 20, '1 hour', '1 hour')).wait_seconds > 0 then
    raise exception 'too_many';
  end if;
  perform app.need(challenge ~ '^[A-Za-z0-9_-]{43}$', 'challenge');
  if refusal is not null then
    insert into public.ai_activity (entity_id, person_id, app_name, tool, kind, result)
      values (me.entity_id, me.id, asks.name, 'connected', 'connection', 'refused');
    return null;
  end if;
  insert into app.ai_codes (code_hash, app_id, entity_id, person_id, return_to, challenge, second_step)
    values (app.fingerprint(code), asks.id, me.entity_id, me.id, ai_allow.return_to, challenge,
      (app.my_session()).second_step_at is not null);
  return code;
end $$;

create function app.ai_listed(c public.ai_connections) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', (c).id, 'app', (c).app_name, 'connected_at', (c).created_at, 'used_at', (c).last_used_at,
    'actions', (select count(*) from public.ai_activity a where a.entity_id = (c).entity_id and a.connection_id = (c).id
      and a.kind <> 'connection' and a.created_at > now() - interval '7 days'));
$$;

-- The person's own page. Nothing when their role hasn't got it.
create function public.ai_mine() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_me();
begin
  if app.ai_refusal(me.id) = 'role' then
    return null;
  end if;
  return jsonb_build_object('is_on', app.ai_refusal(me.id) is null, 'connections', coalesce((
    select jsonb_agg(app.ai_listed(c) order by c.created_at desc) from public.ai_connections c
    where c.entity_id = me.entity_id and c.person_id = me.id and c.ended_at is null and app.ai_is_live(c.id)), '[]'));
end $$;

create function public.ai_switch(is_on boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_me();
begin
  if is_on and app.ai_refusal(me.id) = 'role' then
    raise exception 'forbidden';
  end if;
  update public.user_logins l set ai_on = ai_switch.is_on where l.user_id = me.id and l.ai_on is distinct from ai_switch.is_on;
  if not found then
    return;
  end if;
  if not is_on then
    perform app.end_ai(app.ai_of(me.id), 'switch');
  end if;
  perform app.write_audit(me.entity_id, me.id, case when is_on then 'AI access switched on' else 'AI access switched off' end,
    'user', me.id, null, null, app.full_name(me));
end $$;

-- One connection, all of one's own, or all of the company. Those of others are for the Super Admin.
create function public.ai_disconnect(connection uuid default null, everyone boolean default false) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_me();
  all_of_them constant boolean := (app.role_of(me.id)).base = 'super_admin';
  one record;
  ended int := 0;
begin
  if everyone and not all_of_them then
    raise exception 'forbidden';
  end if;
  for one in
    select c.id, c.app_name, c.person_id from public.ai_connections c
    where c.entity_id = me.entity_id and c.ended_at is null and (c.id = connection or connection is null)
      and (c.person_id = me.id or (all_of_them and (everyone or connection is not null)))
  loop
    ended := ended + app.end_ai(array[one.id], case when one.person_id = me.id then 'person' else 'super_admin' end);
    perform app.write_audit(me.entity_id, me.id, 'AI assistant disconnected', 'user', one.person_id, null, null,
      one.app_name || ' of ' || (select app.full_name(u) from public.users u where u.id = one.person_id));
  end loop;
  if connection is not null and ended = 0 then
    raise exception 'not_found';
  end if;
  return ended;
end $$;

-- AI Activity, the newest first: one's own, or everyone's for the Super Admin.
create function public.ai_activity_page(everyone boolean, page integer default 1, kind text default null, connection uuid default null,
  from_day date default null, to_day date default null, per_page integer default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_me();
  zone constant text := coalesce(app.zone_of(me.id, null), 'Asia/Kolkata');
begin
  if everyone and (app.role_of(me.id)).base <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  perform app.need(coalesce(kind, 'viewed') in ('viewed', 'changed', 'connection'), 'kind');
  perform app.need(per_page between 1 and 1000, 'per_page');
  return (
    with found_ones as materialized (
      select a.* from public.ai_activity a
      where a.entity_id = me.entity_id and (everyone or a.person_id = me.id)
        and (ai_activity_page.kind is null or a.kind = ai_activity_page.kind)
        and (connection is null or a.connection_id = connection)
        and (from_day is null or a.created_at >= from_day::timestamp at time zone zone)
        and (to_day is null or a.created_at < (to_day + 1)::timestamp at time zone zone)
      order by a.created_at desc, a.id limit per_page + 1 offset per_page * (greatest(page, 1) - 1))
    select jsonb_build_object('more', count(*) > per_page, 'rows', coalesce(jsonb_agg(jsonb_build_object(
        'id', f.id, 'at', f.created_at, 'person', app.full_name(u), 'app', f.app_name, 'tool', f.tool, 'kind', f.kind,
        'about', f.about, 'result', f.result) order by f.created_at desc, f.id) filter (where f.place <= per_page), '[]'))
    from (select o.*, row_number() over (order by o.created_at desc, o.id) as place from found_ones o) f
    join public.users u on u.id = f.person_id);
end $$;

-- Written down before a file of everyone's activity leaves.
create function public.ai_activity_download() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_me();
begin
  if (app.role_of(me.id)).base <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'AI activity downloaded', 'entity', me.entity_id, null, null);
end $$;

-- The audit trail also names the assistant that made a change for someone.
create or replace function public.audit_list(kind text, after_entry uuid, most int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('audit.view');
  last_one public.audit_log;
begin
  if coalesce(kind, '') not in ('all', 'live', 'export', 'settings', 'support', 'blur') then
    raise exception 'invalid';
  end if;
  select g.* into last_one from public.audit_log g where g.id = after_entry and g.entity_id = me.entity_id;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'at', g.created_at, 'who', g.actor_name, 'what', g.action,
      'detail', g.detail, 'before', g.before_after -> 'before', 'after', g.before_after -> 'after', 'via', g.via,
      'assistant', case when g.via = 'ai' then g.device end)
      order by g.created_at desc, g.id desc), '[]')
    from (
      select * from public.audit_log log
      where log.entity_id = me.entity_id
        and (kind = 'all' or app.audit_kind(log.action, log.target_kind) = kind)
        and (last_one.id is null or (log.created_at, log.id) < (last_one.created_at, last_one.id))
      order by log.created_at desc, log.id desc limit least(greatest(most, 1), 1000)) g);
end $$;

-- The menu asks whether there is a page about assistants for this person.
create or replace function public.me()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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
      'my_day', app.has_my_day(u.id),
      'may_have_ai', app.ai_in_role(r),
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

-- Settings, AI Connector (MCP): what each role has, and who is connected. The names are for the Super Admin.
create function public.ai_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('roles.view');
begin
  return jsonb_build_object(
    'roles', (select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'base', r.base, 'allowed', app.ai_in_role(r))
        order by array_position(array['super_admin', 'admin', 'manager', 'employee', 'view_only'], r.base), r.created_at, r.name)
      from public.roles r where r.entity_id = me.entity_id),
    'people', (select count(distinct c.person_id) from public.ai_connections c where c.entity_id = me.entity_id and c.ended_at is null and app.ai_is_live(c.id)),
    'connections', case when (app.role_of(me.id)).base = 'super_admin' then coalesce((
      select jsonb_agg(app.ai_listed(c) || jsonb_build_object('person', app.full_name(u), 'role', r.name) order by c.created_at desc)
      from public.ai_connections c join public.users u on u.id = c.person_id join public.roles r on r.id = u.role_id
      where c.entity_id = me.entity_id and c.ended_at is null and app.ai_is_live(c.id)), '[]') end);
end $$;

create function public.role_ai_save(role_id uuid, allowed boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('roles.manage');
  was constant public.roles := app.role_to_edit(me.entity_id, role_ai_save.role_id);
begin
  perform app.need(allowed is not null, 'allowed');
  if was.ai_allowed = allowed then
    return;
  end if;
  update public.roles r set ai_allowed = allowed where r.id = was.id;
  if not allowed then
    perform app.end_ai(array(select c.id from public.ai_connections c join public.users u on u.id = c.person_id
      where c.entity_id = me.entity_id and u.role_id = was.id and c.ended_at is null), 'role');
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Role changed', 'role', was.id,
    jsonb_build_object('ai_allowed', was.ai_allowed), jsonb_build_object('ai_allowed', allowed), was.name);
end $$;

-- As before, but a copy of a role starts without assistants: it has to be decided for each role.
create or replace function public.role_duplicate(from_role uuid, called text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('roles.manage');
  new_name constant text := app.typed('name', called, 2, 120);
  origin public.roles;
  made uuid;
begin
  select r.* into origin from public.roles r where r.id = from_role and r.entity_id = me.entity_id for share;
  if origin.id is null then
    raise exception 'not_found';
  end if;
  if origin.base = 'super_admin' then
    raise exception 'invalid: from';
  end if;
  if exists (select from public.role_permissions g where g.role_id = origin.id and not app.can(g.permission)) then
    raise exception 'not_held';
  end if;
  insert into public.roles (entity_id, name, base, default_mode, two_factor, two_factor_app, two_factor_email,
      two_factor_from, two_factor_may_turn_off, remember_days)
    values (origin.entity_id, new_name, origin.base, origin.default_mode, origin.two_factor, origin.two_factor_app,
      origin.two_factor_email, origin.two_factor_from, origin.two_factor_may_turn_off, origin.remember_days)
    returning id into made;
  insert into public.role_permissions (entity_id, role_id, permission)
    select g.entity_id, made, g.permission from public.role_permissions g where g.role_id = origin.id;
  insert into public.approver_settings (entity_id, role_id, kind, person_id, person_role_id)
    select s.entity_id, made, s.kind, s.person_id, s.person_role_id
    from public.approver_settings s where s.entity_id = origin.entity_id and s.role_id = origin.id;
  perform app.write_audit(me.entity_id, me.id, 'Role added', 'role', made, null, null,
    new_name || ', a copy of ' || origin.name);
  return made;
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

-- The export of everything has it too.
create or replace function app.export_list(list text) returns text
language sql immutable set search_path = '' as $$
  select case list
    when 'people' then $q$ select u.created_at as at, u.id, jsonb_build_array(u.user_number, u.first_name, u.last_name, u.employee_id, u.title,
        l.username, l.email, u.mobile, r.name, h.name, a.name, app.full_name(m), u.status) as cells
      from public.users u join public.roles r on r.id = u.role_id left join public.locations h on h.id = u.home_location_id
        left join public.areas a on a.id = u.area_id left join public.user_logins l on l.user_id = u.id
        left join public.users m on m.id = u.reporting_manager_id where u.entity_id = $1 $q$
    when 'places' then $q$ select a.created_at as at, a.id, jsonb_build_array(l.name, a.name, l.city, l.address, l.phone, l.time_zone, a.is_active) as cells
      from public.areas a join public.locations l on l.id = a.location_id where a.entity_id = $1 $q$
    when 'clients' then $q$ select c.created_at as at, c.id, jsonb_build_array(c.code, c.name, c.country, c.city, c.currency, c.payment_terms, c.tax_id,
        c.contact_name, c.phone, c.email, c.archived_at is not null) as cells from public.clients c where c.entity_id = $1 $q$
    when 'projects' then $q$ select p.created_at as at, p.id, jsonb_build_array(p.code, p.name, b.code, c.name, t.name, app.full_name(o), p.status, p.start_on, p.due_on,
        p.is_billable, p.archived_at is not null) as cells
      from public.projects p left join public.projects b on b.id = p.parent_id left join public.clients c on c.id = p.client_id
        left join public.teams t on t.id = p.team_id left join public.users o on o.id = p.owner_id where p.entity_id = $1 $q$
    when 'tasks' then $q$ select t.created_at as at, t.id, jsonb_build_array(t.code, t.title, p.code, b.code, t.description, t.status, t.priority, app.full_name(a), app.full_name(c),
        t.start_on, t.due_on, t.estimate_min, t.is_billable, to_char(t.completed_at at time zone $5, 'YYYY-MM-DD HH24:MI'), t.archived_at is not null) as cells
      from public.tasks t left join public.projects p on p.id = t.project_id left join public.tasks b on b.id = t.parent_id
        left join public.users a on a.id = t.assignee_id left join public.users c on c.id = t.created_by where t.entity_id = $1 $q$
    when 'comments' then $q$ select c.created_at as at, c.id, jsonb_build_array(to_char(c.created_at at time zone $5, 'YYYY-MM-DD HH24:MI'), t.code, app.full_name(u), c.words) as cells
      from public.task_comments c join public.tasks t on t.id = c.task_id left join public.users u on u.id = c.author_id where c.entity_id = $1 $q$
    when 'timers' then $q$ select e.started_at as at, e.id, jsonb_build_array(app.full_name(u), t.code, to_char(e.started_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'),
        to_char(e.ended_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), e.stop_reason, e.edit_reason) as cells
      from public.timer_entries e join public.tasks t on t.id = e.task_id join public.users u on u.id = e.person_id where e.entity_id = $1 $q$
    when 'self_reports' then $q$ select r.created_at as at, r.id, jsonb_build_array(r.day, app.full_name(u), r.finished, r.blocked, r.plan) as cells
      from public.self_reports r join public.users u on u.id = r.person_id where r.entity_id = $1 $q$
    when 'rates' then $q$ select r.created_at as at, r.id, jsonb_build_array(r.level, app.full_name(u), r.job_title, p.code, c.name, r.amount, r.currency, r.starts_on) as cells
      from public.rates r left join public.users u on u.id = r.person_id left join public.projects p on p.id = r.project_id
        left join public.clients c on c.id = r.client_id where r.entity_id = $1 $q$
    when 'timesheets' then $q$ select s.created_at as at, s.id, jsonb_build_array(app.full_name(u), s.week_start, s.state,
        to_char(s.submitted_at at time zone $5, 'YYYY-MM-DD HH24:MI'), app.full_name(a), to_char(s.decided_at at time zone $5, 'YYYY-MM-DD HH24:MI'), s.note) as cells
      from public.timesheets s join public.users u on u.id = s.person_id left join public.users a on a.id = s.approver_id where s.entity_id = $1 $q$
    when 'timesheet_days' then $q$ select s.created_at as at, l.id, jsonb_build_array(app.full_name(u), l.day, l.words, l.activity_min, l.task_min, l.typed_min,
        l.typed_as, l.confirmed_min) as cells
      from public.timesheet_lines l join public.timesheets s on s.id = l.timesheet_id join public.users u on u.id = s.person_id where l.entity_id = $1 $q$
    when 'checks' then $q$ select c.created_at as at, c.id, jsonb_build_array(c.day, app.full_name(u), t.code, c.app_or_site, c.minutes, c.tier, c.state, app.full_name(b)) as cells
      from public.task_checks c join public.tasks t on t.id = c.task_id join public.users u on u.id = c.person_id left join public.users b on b.id = c.decided_by
      -- Nobody sees a flag about themselves, whatever their role.
      where c.entity_id = $1 and c.person_id <> $6 $q$
    when 'budgets' then $q$ select b.created_at as at, b.id, jsonb_build_array(p.code, p.name, round(b.minutes / 60.0, 2), b.amount, c.currency) as cells
      from public.budgets b join public.projects p on p.id = b.project_id left join public.clients c on c.id = p.client_id where b.entity_id = $1 $q$
    when 'fields' then $q$ select t.created_at as at, md5(v.task_id::text || v.field_id)::uuid as id, jsonb_build_array(t.code, f.name, v.value) as cells
      from public.custom_values v join public.tasks t on t.id = v.task_id join public.custom_fields f on f.id = v.field_id where v.entity_id = $1 $q$
    when 'history' then $q$ select h.created_at as at, h.id, jsonb_build_array(to_char(h.created_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), t.code, h.actor_name, h.field, h.was, h.now_is) as cells
      from public.task_history h join public.tasks t on t.id = h.task_id where h.entity_id = $1 $q$
    when 'disputes' then $q$ select d.created_at as at, d.id, jsonb_build_array(d.number, to_char(d.created_at at time zone $5, 'YYYY-MM-DD HH24:MI'), app.full_name(u), a.type, a.day, d.comment,
        d.state, app.full_name(b), to_char(d.decided_at at time zone $5, 'YYYY-MM-DD HH24:MI')) as cells
      from public.alert_disputes d join public.alerts a on a.id = d.alert_id left join public.users u on u.id = a.person_id left join public.users b on b.id = d.decided_by
      where d.entity_id = $1 $q$
    when 'checklists' then $q$ select c.created_at as at, c.id, jsonb_build_array(t.code, c.words, c.is_done) as cells
      from public.checklists c join public.tasks t on t.id = c.task_id where c.entity_id = $1 $q$
    when 'teams' then $q$ select t.created_at as at, md5(t.id::text || coalesce(m.user_id::text, ''))::uuid as id, jsonb_build_array(t.name, t.about, app.full_name(l), app.full_name(u)) as cells
      from public.teams t left join public.users l on l.id = t.manager_id left join public.team_members m on m.team_id = t.id
        left join public.users u on u.id = m.user_id where t.entity_id = $1 $q$
    when 'rules' then $q$ select r.created_at as at, r.id, jsonb_build_array(r.number, r.name, r.type, r.trigger::text, r.actions::text, r.is_on,
        to_char(r.created_at at time zone $5, 'YYYY-MM-DD HH24:MI'), to_char(r.deleted_at at time zone $5, 'YYYY-MM-DD HH24:MI')) as cells
      from public.rules r where r.entity_id = $1 $q$
    when 'notices' then $q$ select n.confirmed_at as at, n.id, jsonb_build_array(to_char(n.confirmed_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), p.number, app.full_name(u), n.account_name, n.notice_version) as cells
      from public.notice_confirmations n join public.pcs p on p.id = n.pc_id left join public.users u on u.id = n.person_id where n.entity_id = $1 $q$
    when 'live_views' then $q$ select v.started_at as at, v.id, jsonb_build_array(to_char(v.started_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'),
        to_char(v.ended_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), app.full_name(w), p.number, app.full_name(u), v.kind, v.sound) as cells
      from public.live_view_sessions v join public.pcs p on p.id = v.pc_id left join public.users w on w.id = v.viewer_id
        left join public.users u on u.id = v.person_id where v.entity_id = $1 $q$
    -- As on the page of patterns: not those of an allowed app, and nobody reads what was noticed about themselves.
    when 'patterns' then $q$ select f.started_at as at, f.id, jsonb_build_array(f.day, app.full_name(u), p.number, f.kind,
        to_char(f.started_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), to_char(f.ended_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), f.app, f.detail::text) as cells
      from public.anomaly_flags f join public.users u on u.id = f.person_id left join public.pcs p on p.id = f.pc_id
      where f.entity_id = $1 and f.person_id <> $6 and not app.is_allowed_input(f) and f.day > (app.kept_from('activity', $1) at time zone $5)::date $q$
    when 'clipboard' then $q$ select e.happened_at as at, e.id, jsonb_build_array(to_char(e.happened_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), app.full_name(u), p.number, e.copied_text) as cells
      from public.clipboard_events e join public.pcs p on p.id = e.pc_id left join public.users u on u.id = e.person_id
      where e.entity_id = $1 and e.happened_at > app.kept_from('clipboard', $1) $q$
    when 'network' then $q$ select e.started_at as at, e.id, jsonb_build_array(to_char(e.started_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'),
        to_char(e.ended_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), app.full_name(u), p.number, e.kind, e.name) as cells
      from public.network_events e join public.pcs p on p.id = e.pc_id left join public.users u on u.id = e.person_id
      where e.entity_id = $1 and e.started_at > app.kept_from('log', $1) $q$
    when 'signins' then $q$ select e.happened_at as at, e.id, jsonb_build_array(to_char(e.happened_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), p.number, e.account_name, app.full_name(u)) as cells
      from public.failed_signins e join public.pcs p on p.id = e.pc_id left join public.users u on u.id = e.person_id
      where e.entity_id = $1 and e.happened_at > app.kept_from('log', $1) $q$
    when 'places_seen' then $q$ select e.happened_at as at, e.id, jsonb_build_array(to_char(e.happened_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), p.number, app.full_name(u), e.place) as cells
      from public.location_snapshots e join public.pcs p on p.id = e.pc_id left join public.users u on u.id = e.person_id
      where e.entity_id = $1 and e.happened_at > app.kept_from('log', $1) $q$
    when 'ai_activity' then $q$ select e.created_at as at, e.id, jsonb_build_array(to_char(e.created_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), app.full_name(u), e.app_name, e.tool, e.kind, e.about, e.result) as cells
      from public.ai_activity e join public.users u on u.id = e.person_id where e.entity_id = $1 $q$
    when 'audit' then $q$ select e.created_at as at, e.id, jsonb_build_array(to_char(e.created_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), e.actor_name, e.action, e.detail, e.before_after::text) as cells
      from public.audit_log e where e.entity_id = $1 $q$
  end;
$$;

-- ===== What an assistant may do =====

-- One line for each tool. Nothing here deletes, sends, pays, changes settings or shows pictures of a screen.
create table app.ai_tools (
  name text primary key,
  kind text not null check (kind in ('viewed', 'changed'))
);
alter table app.ai_tools enable row level security;
insert into app.ai_tools (name, kind) values
  ('about_me', 'viewed'), ('my_work', 'viewed'), ('list_projects', 'viewed'), ('read_project', 'viewed'), ('list_tasks', 'viewed'),
  ('read_task', 'viewed'), ('list_timesheets', 'viewed'), ('working_now', 'viewed'), ('people_on_day', 'viewed'),
  ('person_on_day', 'viewed'), ('list_alerts', 'viewed'), ('run_report', 'viewed'),
  ('add_task', 'changed'), ('change_task', 'changed'), ('add_comment', 'changed'), ('start_timer', 'changed'), ('stop_timer', 'changed');

create function app.ai_task(me uuid, called text) returns uuid
language plpgsql stable set search_path = '' as $$
declare
  found_one constant uuid := (select t.id from public.tasks t join public.users u on u.entity_id = t.entity_id
    where u.id = me and t.code = upper(trim(called)) and t.id in (select app.task_ids_seen_by(me, t.id)));
begin
  if found_one is null then
    raise exception 'not_found: task';
  end if;
  return found_one;
end $$;

create function app.ai_project(me uuid, called text) returns uuid
language plpgsql stable set search_path = '' as $$
declare
  found_one constant uuid := (select p.id from public.projects p join public.users u on u.entity_id = p.entity_id
    where u.id = me and p.code = upper(trim(called)) and p.id in (select app.project_ids_seen_by(me)));
begin
  if found_one is null then
    raise exception 'not_found: project';
  end if;
  return found_one;
end $$;

-- What was typed for a task, in the words of task_save. People are named by their User ID.
create function app.ai_typed(me uuid, asked jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  typed jsonb := (select coalesce(jsonb_object_agg(k.key, k.value), '{}') from jsonb_each(asked) k
    where k.key in ('title', 'description', 'status', 'priority', 'start_on', 'due_on', 'estimate_min'));
  person uuid;
begin
  if asked ? 'assignee' then
    person := (select u.id from public.users u where u.user_number = asked ->> 'assignee'
      and u.id = any ((select app.people_seen_by(me))::uuid[]));
    perform app.need(person is not null or asked ->> 'assignee' is null, 'assignee');
    typed := typed || jsonb_build_object('assignee_id', person);
  end if;
  return typed;
end $$;

-- Each tool is the function of a page, asked as the person. That function checks what they may see and do.
create function app.ai_run(me uuid, tool text, asked jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  page constant int := greatest(coalesce((asked ->> 'page')::int, 1), 1);
  day constant date := (asked ->> 'day')::date;
  person public.users;
  place uuid;
  new_one uuid;
begin
  case tool
    when 'about_me' then
      select u.* into person from public.users u where u.id = me;
      return jsonb_build_object('name', app.full_name(person), 'user_id', person.user_number, 'role', (app.role_of(me)).name,
        'company', (select e.name from public.entities e where e.id = person.entity_id), 'today', app.my_day(person),
        'time_zone', app.zone_of(me, null), 'timer', public.my_timer());
    when 'my_work' then
      return public.my_work(coalesce(asked ->> 'tab', 'open'), page);
    when 'list_projects' then
      return public.projects_page(page);
    when 'read_project' then
      return public.project_page(upper(trim(asked ->> 'project')));
    when 'list_tasks' then
      return public.tasks_page(coalesce(asked ->> 'show', 'all'),
        case when asked ->> 'project' is not null then app.ai_project(me, asked ->> 'project') end, null, page);
    when 'read_task' then
      -- Without what the page's boxes offer to choose from: hundreds of other tasks.
      return public.task_page(upper(trim(asked ->> 'task'))) - '{can_block,can_be_parent,can_be_mentioned}'::text[];
    when 'list_timesheets' then
      return public.timesheets_page(date_trunc('week', day)::date, page);
    when 'working_now' then
      if asked ->> 'location' is not null and app.can('monitoring.view') then
        select l.id into place from public.locations l join public.users u on u.entity_id = l.entity_id
          where u.id = me and lower(l.name) = lower(trim(asked ->> 'location')) and l.id = any (app.my_location_ids());
        if place is null then
          raise exception 'not_found: location';
        end if;
      end if;
      return public.now_board(place, page);
    when 'people_on_day' then
      return public.people_day(day, asked ->> 'find', page);
    when 'person_on_day' then
      return public.person_day(asked ->> 'person', day);
    when 'list_alerts' then
      return public.alerts_page(coalesce(asked ->> 'tab', 'new'), page);
    when 'run_report' then
      return public.report_run(asked ->> 'report', jsonb_strip_nulls(jsonb_build_object('from', asked ->> 'from', 'to', asked ->> 'to',
        'person', asked ->> 'person', 'project', upper(trim(asked ->> 'project')))), page);
    when 'add_task' then
      new_one := gen_random_uuid();
      return jsonb_build_object('task', public.task_save(new_one, jsonb_build_object('assignee_id', me) || app.ai_typed(me, asked - 'status') || jsonb_build_object(
        'project_id', case when asked ->> 'project' is not null then app.ai_project(me, asked ->> 'project') end), true));
    when 'change_task' then
      return jsonb_build_object('task', public.task_save(app.ai_task(me, asked ->> 'task'), app.ai_typed(me, asked), false));
    when 'add_comment' then
      perform public.comment_add(gen_random_uuid(), app.ai_task(me, asked ->> 'task'), asked ->> 'words', '{}');
      return jsonb_build_object('task', upper(trim(asked ->> 'task')));
    when 'start_timer' then
      return public.timer_start(app.ai_task(me, asked ->> 'task'));
    when 'stop_timer' then
      select e.id into new_one from public.timer_entries e
        where e.entity_id = (select u.entity_id from public.users u where u.id = me) and e.person_id = me and e.state <> 'stopped';
      if new_one is null then
        raise exception 'not_running';
      end if;
      return public.timer_stop(new_one);
  end case;
end $$;

-- How long an assistant has to wait: 60 calls a minute for a person and 600 for a company, counted in what is written down,
-- and at most 4 and 20 at the same moment. Nobody waits for a call of somebody else to finish.
create function app.ai_wait(link public.ai_connections) returns int
language plpgsql volatile set search_path = '' as $$
declare
  since constant timestamptz := clock_timestamp() - interval '1 minute';
  oldest timestamptz;
begin
  select min(l.created_at) into oldest from (select a.created_at from public.ai_activity a where a.entity_id = (link).entity_id
    and a.person_id = (link).person_id and a.kind <> 'connection' and a.created_at > since order by a.created_at desc limit 60) l
    having count(*) = 60;
  if oldest is null then
    select min(l.created_at) into oldest from (select a.created_at from public.ai_activity a where a.entity_id = (link).entity_id
      and a.kind <> 'connection' and a.created_at > since order by a.created_at desc limit 600) l having count(*) = 600;
  end if;
  if oldest is not null then
    return greatest(ceil(extract(epoch from oldest - since)), 1);
  elsif not exists (select from generate_series(1, 4) place
      where pg_try_advisory_xact_lock(hashtextextended('ai person:' || (link).person_id, place)) limit 1)
    or not exists (select from generate_series(1, 20) place
      where pg_try_advisory_xact_lock(hashtextextended('ai company:' || (link).entity_id, place)) limit 1) then
    return 5;
  end if;
  return 0;
end $$;

-- The one door of an assistant. The key opens it, as a PC's own key opens the device functions: the site doesn't use its
-- server key for a company's data. The answer is what the person would get, "ended" when the connection isn't open any
-- more, or why not. Every call is written down, also one that is refused or takes too long. Only one that has to wait
-- isn't: it read nothing.
create function public.ai_use(key text, tool text, asked jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' set statement_timeout = '20s' as $$
declare
  link public.ai_connections;
  its_kind constant text := (select t.kind from app.ai_tools t where t.name = tool);
  wait int;
  claims constant text := current_setting('request.jwt.claims', true);
  answer jsonb;
  said jsonb;
  result text := 'done';
  problem text;
  detail text;
  state text;
begin
  select * into link from app.ai_connection_open((
    select k.connection_id from app.ai_keys k where k.key_hash = app.fingerprint(key) and k.key_until > now()));
  if link.id is null then
    return '{"ended": true}';
  elsif tool is null then
    -- Only asks whether the key works, and what this company calls things.
    return jsonb_build_object('words', app.words_of(link.entity_id));
  end if;
  perform app.need(its_kind is not null and jsonb_typeof(asked) = 'object', 'tool');
  wait := app.ai_wait(link);
  if wait > 0 then
    return jsonb_build_object('wait_seconds', wait);
  end if;
  -- From here on the database answers as this person. It ends with this call.
  perform set_config('request.jwt.claims', jsonb_build_object('ai_connection', link.id, 'role', 'authenticated')::text, true);
  begin
    answer := app.ai_run(link.person_id, tool, asked);
    said := jsonb_build_object('answer', answer);
    if answer is null then
      result := 'refused';
      said := '{"refused": "not_found"}';
    end if;
  exception when query_canceled or others then
    get stacked diagnostics problem = message_text, detail = pg_exception_detail, state = returned_sqlstate;
    -- P0001 is a refusal of one of our functions. 22 is something that can't be read as a number or a day.
    result := case when state = 'P0001' or state like '22%' then 'refused' else 'failed' end;
    said := case when state = 'P0001' then jsonb_strip_nulls(jsonb_build_object('refused', problem, 'detail', nullif(detail, '')))
      when result = 'refused' then '{"refused": "invalid"}' else jsonb_build_object('failed', state) end;
  end;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform app.note_ai(link, tool, its_kind, nullif(concat_ws(', ', coalesce(answer ->> 'task', asked ->> 'task', case when its_kind = 'changed' then answer ->> 'code' end),
    asked ->> 'report', upper(trim(asked ->> 'project')), asked ->> 'location', asked ->> 'person', asked ->> 'find',
    asked ->> 'day', asked ->> 'from', asked ->> 'to'), ''), result);
  -- Last, so that ending the connection never waits for a long report.
  update public.ai_connections c set last_used_at = now()
    where c.id = link.id and coalesce(c.last_used_at < now() - interval '1 minute', true);
  return said;
end $$;

-- ===== Who may ask what =====
revoke execute on all functions in schema app from public;
revoke execute on function public.ai_app_add(text, text[], text), public.ai_code_use(text, uuid, text, text),
  public.ai_key_renew(text, uuid), public.ai_key_end(text), public.ai_asks(uuid, text), public.ai_allow(uuid, text, text),
  public.ai_mine(), public.ai_switch(boolean), public.ai_disconnect(uuid, boolean),
  public.ai_activity_page(boolean, integer, text, uuid, date, date, integer), public.ai_activity_download(), public.ai_settings(), public.role_ai_save(uuid, boolean),
  public.ai_use(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.ai_app_add(text, text[], text), public.ai_code_use(text, uuid, text, text),
  public.ai_key_renew(text, uuid), public.ai_key_end(text) to service_role;
grant execute on function public.ai_asks(uuid, text), public.ai_allow(uuid, text, text), public.ai_mine(), public.ai_switch(boolean),
  public.ai_disconnect(uuid, boolean), public.ai_activity_page(boolean, integer, text, uuid, date, date, integer), public.ai_activity_download(), public.ai_settings(),
  public.role_ai_save(uuid, boolean) to authenticated;
grant execute on function public.ai_use(text, text, jsonb) to anon;
