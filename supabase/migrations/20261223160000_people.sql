-- M0.7: User Master, the scope picker, the set-up checklist and the audit trail's page.
--
-- Everything is written by the checked functions below. 'invalid: email' and 'duplicate: email' say which box is wrong.

------------------------------------------------------------------------------------------------ what a choice covers

-- The two answers of the scope picker, for rows that are saved or only typed so far. The saved ones go through these
-- too, so that the count a person sees before saving is what they get.
create function app.items_areas(items public.scope_items[]) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a.id
  from unnest(items) i
  join public.areas a on a.entity_id = i.entity_id and (
    i.kind = 'all'
    or (i.kind = 'location' and a.location_id = i.target_id)
    or (i.kind = 'area' and a.id = i.target_id)
    or (i.kind = 'same_area' and a.location_id = any (i.location_ids) and lower(a.name) = (
      select lower(named.name) from public.areas named where named.entity_id = i.entity_id and named.id = i.target_id)));
$$;
create function app.items_people(items public.scope_items[]) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select u.id from public.users u
  where u.entity_id = (items[1]).entity_id and u.area_id in (select app.items_areas(items))
  union
  select u.id
  from unnest(items) i
  join public.users u on u.entity_id = i.entity_id and (
    (i.kind = 'person' and u.id = i.target_id)
    or (i.kind = 'team' and exists (
      select from public.team_members m
      where m.entity_id = i.entity_id and m.team_id = i.target_id and m.user_id = u.id)));
$$;
create function app.scope_side(customer uuid, scope uuid, chosen_side text) returns public.scope_items[]
language sql stable security definer set search_path = '' as $$
  select array(select i from public.scope_items i
    where i.entity_id = customer and i.scope_set_id = scope and i.side = chosen_side);
$$;
create or replace function app.scope_side_areas(customer uuid, scope uuid, chosen_side text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select app.items_areas(app.scope_side(customer, scope, chosen_side));
$$;
create or replace function app.scope_side_people(customer uuid, scope uuid, chosen_side text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select app.items_people(app.scope_side(customer, scope, chosen_side));
$$;

-- What the picker sent, as rows. Everything it names has to belong to the customer.
create function app.typed_scope(customer uuid, items jsonb) returns public.scope_items[]
language plpgsql stable set search_path = '' as $$
declare
  answer public.scope_items[];
begin
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) > 500 then
    raise exception 'invalid: scope';
  end if;
  begin
    select coalesce(array_agg(jsonb_populate_record(null::public.scope_items, jsonb_build_object(
        'id', gen_random_uuid(), 'entity_id', customer, 'side', one ->> 'side', 'kind', one ->> 'kind',
        'target_id', one ->> 'target_id', 'location_ids', nullif(one -> 'location_ids', 'null'),
        -- Keeps the order in which they were picked.
        'created_at', now() + place * interval '1 microsecond', 'updated_at', now())) order by place), '{}')
      into answer from jsonb_array_elements(items) with ordinality item (one, place);
  exception when others then
    raise exception 'invalid: scope';
  end;
  if exists (
    select from unnest(answer) i
    where (case i.kind
      when 'all' then i.side = 'include' and i.target_id is null and i.location_ids is null
      when 'same_area' then i.side = 'include' and cardinality(i.location_ids) > 0
        and exists (select from public.areas a where a.entity_id = customer and a.id = i.target_id)
        and not exists (
          select from unnest(i.location_ids) place where not exists (
            select from public.locations l where l.entity_id = customer and l.id = place))
      else i.side in ('include', 'exclude') and i.location_ids is null and case i.kind
        when 'location' then exists (select from public.locations l where l.entity_id = customer and l.id = i.target_id)
        when 'area' then exists (select from public.areas a where a.entity_id = customer and a.id = i.target_id)
        when 'team' then exists (select from public.teams t where t.entity_id = customer and t.id = i.target_id)
        when 'person' then exists (select from public.users u where u.entity_id = customer and u.id = i.target_id)
        else false end
      end) is not true)
  then
    raise exception 'invalid: scope';
  end if;
  return answer;
end $$;

-- Whom and how many PCs a choice covers today.
create function public.scope_preview(items jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  picked constant public.scope_items[] := app.typed_scope(me.entity_id, items);
  included constant public.scope_items[] := array(select i from unnest(picked) i where i.side = 'include');
  excluded constant public.scope_items[] := array(select i from unnest(picked) i where i.side = 'exclude');
  people uuid[];
  areas uuid[];
begin
  people := array(select u.id from public.users u
    where u.entity_id = me.entity_id and u.status <> 'deactivated'
      and u.id in (select app.items_people(included)) and u.id not in (select app.items_people(excluded)));
  areas := array(select app.items_areas(included) except select app.items_areas(excluded));
  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'name', trim(u.first_name || ' ' || u.last_name),
        'location', l.name, 'mode', case when u.is_monitored then app.mode_of(u.id) end) order by u.first_name, u.last_name)
      from public.users u join public.locations l on l.id = u.home_location_id where u.id = any (people)), '[]'),
    'pcs', (
      select count(*) from public.pcs p
      where p.entity_id = me.entity_id and p.seat_state = 'ok' and (p.person_id = any (people)
        or (p.pc_use = 'shared' and p.area_id = any (areas))
        or exists (select from public.pc_accounts a where a.pc_id = p.id and a.person_id = any (people)))));
end $$;

------------------------------------------------------------------------------------------------------------- helpers

create function app.full_name(person public.users) returns text
language sql immutable set search_path = '' as $$
  select trim(person.first_name || ' ' || person.last_name);
$$;

create function app.area_words(area uuid) returns text
language sql stable set search_path = '' as $$
  select l.name || ' › ' || a.name from public.areas a join public.locations l on l.id = a.location_id where a.id = area;
$$;

-- Whether the caller holds every right of a role. Without this, an Admin could reach a right through someone else.
create function app.holds_all_of(role uuid) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return app.my_role_base() = 'super_admin' or not exists (
    select from public.roles r where r.id = role and r.base = 'super_admin') and not exists (
    select from public.role_permissions g where g.role_id = role and not app.can(g.permission));
end $$;

-- What is taken before a person, in the order that everything else takes them: giving out a PC holds the seats first, and
-- signing in and joining hold the sign-in first. So two of them never wait for each other.
create function app.hold_before_person(me public.users, person uuid) returns void
language plpgsql volatile set search_path = '' as $$
begin
  perform app.hold_seats(me.entity_id);
  perform from public.user_logins l where l.user_id = person and l.entity_id = me.entity_id for update;
end $$;

-- A person of the caller's company who hasn't left, held until the change is made. Only the Super Admin changes the
-- Super Admin.
create function app.person_to_edit(me public.users, person uuid) returns public.users
language plpgsql volatile set search_path = '' as $$
declare
  found_one public.users;
begin
  perform app.hold_before_person(me, person);
  select u.* into found_one from public.users u
    where u.id = person and u.entity_id = me.entity_id and u.status <> 'deactivated' for update;
  if found_one.id is null then
    raise exception 'not_found';
  end if;
  if (app.role_of(person)).base = 'super_admin' and app.my_role_base() <> 'super_admin' then
    raise exception 'super_admin';
  end if;
  return found_one;
end $$;

-- The same, for what lets someone into the person's account. That needs every right the account has.
create function app.sign_in_to_edit(me public.users, person uuid) returns public.users
language plpgsql volatile set search_path = '' as $$
declare
  found_one constant public.users := app.person_to_edit(me, person);
begin
  if found_one.id = me.id then
    raise exception 'own_settings';
  end if;
  if (app.role_of(person)).base = 'super_admin' then
    raise exception 'super_admin';
  end if;
  if not app.holds_all_of(found_one.role_id) then
    raise exception 'not_held';
  end if;
  return found_one;
end $$;

-- Signs a person out everywhere, at once, also at the sign-in service, where a copied sign-in could otherwise choose a new
-- password. Their links and codes stop working too.
create function app.end_access(person uuid) returns void
language plpgsql volatile set search_path = '' as $$
begin
  update public.sessions set ended_at = now() where user_id = person and ended_at is null;
  delete from auth.sessions s using public.user_logins l where l.user_id = person and s.user_id = l.auth_user_id;
  delete from public.remembered_computers where user_id = person;
  update public.invitations set cancelled_at = now() where user_id = person and used_at is null and cancelled_at is null;
  update public.sign_in_codes set used_at = now() where user_id = person and used_at is null;
end $$;

create function app.item_words(item public.scope_items) returns text
language sql stable set search_path = '' as $$
  select case item.kind
    when 'location' then (select l.name from public.locations l where l.id = item.target_id)
    when 'area' then app.area_words(item.target_id)
    when 'same_area' then (select a.name from public.areas a where a.id = item.target_id)
    when 'team' then (select t.name from public.teams t where t.id = item.target_id)
    when 'person' then (select app.full_name(u) from public.users u where u.id = item.target_id) end;
$$;

create function app.item_places(item public.scope_items) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_agg(l.name order by l.created_at, l.name) from public.locations l where l.id = any (item.location_ids);
$$;

-- What the audit trail says about a person, in words. The task check has an entry of its own.
create function app.person_facts(person uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('name', app.full_name(u), 'preferred_name', u.preferred_name, 'employee_id', u.employee_id,
    'title', u.title, 'mobile', u.mobile, 'email', l.email, 'username', l.username, 'role', r.name,
    'reports_to', (select app.full_name(m) from public.users m where m.id = u.reporting_manager_id),
    'area', app.area_words(u.area_id), 'mode', u.mode_override, 'is_monitored', u.is_monitored,
    'private_time_allowed', u.private_time_allowed, 'has_work_login', u.has_work_login,
    'two_factor_on', l.two_factor_on, 'two_factor_locked', l.two_factor_locked,
    'teams', (select coalesce(jsonb_agg(t.name order by t.name), '[]') from public.team_members m
      join public.teams t on t.id = m.team_id where m.user_id = u.id),
    'scope', (select coalesce(jsonb_agg(concat_ws(' ', i.side, i.kind, app.item_words(i),
        'in ' || (select string_agg(place, ', ') from jsonb_array_elements_text(app.item_places(i)) place))
        order by i.created_at), '[]')
      from public.scope_items i where i.scope_set_id = u.scope_set_id))
  from public.users u join public.roles r on r.id = u.role_id left join public.user_logins l on l.user_id = u.id
  where u.id = person;
$$;

-- Keeps what differs between the two.
create function app.only_changes(was jsonb, now_is jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(key, value), '{}') from jsonb_each(was) where value is distinct from now_is -> key;
$$;

-------------------------------------------------------------------------------------------------------- User Master

-- Everyone the caller sees, also those who left.
create function public.users_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.view');
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'user_number', u.user_number, 'name', app.full_name(u), 'username', l.username,
      'employee_id', u.employee_id, 'title', u.title, 'role', r.name, 'location', place.name, 'area', a.name,
      'teams', coalesce((
        select jsonb_agg(t.name order by t.name) from public.team_members m join public.teams t on t.id = m.team_id
        where m.user_id = u.id), '[]'),
      'mode', coalesce(u.mode_override, r.default_mode), 'own_mode', u.mode_override is not null,
      'is_monitored', u.is_monitored, 'has_work_login', u.has_work_login, 'task_check_on', u.task_check_on,
      'status', u.status,
      'is_super_admin', r.base = 'super_admin') order by u.created_at, u.user_number), '[]')
    from public.users u
    join public.roles r on r.id = u.role_id
    join public.locations place on place.id = u.home_location_id
    join public.areas a on a.id = u.area_id
    left join public.user_logins l on l.user_id = u.id
    where u.entity_id = me.entity_id and u.id = any (app.my_person_ids()));
end $$;

-- One person, for the form. A scope can name places, teams and people that the caller doesn't see. They have no name here.
create function public.user_details(person uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.view');
begin
  if not coalesce(person = any (app.my_person_ids()), false) then
    raise exception 'not_found';
  end if;
  return (
    select jsonb_build_object(
      'id', u.id, 'user_number', u.user_number, 'name', app.full_name(u), 'first_name', u.first_name,
      'last_name', u.last_name, 'preferred_name', u.preferred_name, 'employee_id', u.employee_id, 'title', u.title,
      'mobile', u.mobile, 'email', l.email, 'username', l.username, 'status', u.status,
      'role_id', u.role_id, 'role', r.name, 'role_mode', r.default_mode, 'is_super_admin', r.base = 'super_admin',
      'manager_id', u.reporting_manager_id,
      'manager', (select app.full_name(m) from public.users m where m.id = u.reporting_manager_id),
      'area_id', u.area_id, 'area', app.area_words(u.area_id),
      'team_ids', coalesce((
        select jsonb_agg(m.team_id) from public.team_members m
        where m.user_id = u.id and m.team_id = any (app.my_team_ids())), '[]'),
      'mode', u.mode_override, 'is_monitored', u.is_monitored, 'has_work_login', u.has_work_login,
      'task_check_on', u.task_check_on, 'private_time_allowed', u.private_time_allowed, 'is_me', u.id = me.id,
      'signs_in', coalesce(l.auth_user_id is not null, false),
      'invited_until', (
        select max(i.expires_at) from public.invitations i
        where i.user_id = u.id and i.used_at is null and i.cancelled_at is null),
      'two_factor_rule', r.two_factor, 'two_factor', app.method_of(u.id), 'two_factor_on', l.two_factor_on,
      'two_factor_locked', l.two_factor_locked,
      'scope', coalesce((
        select jsonb_agg(jsonb_build_object('side', i.side, 'kind', i.kind, 'target_id', i.target_id,
          'location_ids', i.location_ids, 'places', case when seen then app.item_places(i) end,
          'label', case when seen then app.item_words(i) end) order by i.created_at)
        from public.scope_items i, lateral (select case i.kind
            when 'location' then i.target_id = any (app.my_location_ids())
            when 'team' then i.target_id = any (app.my_team_ids())
            when 'person' then i.target_id = any (app.my_person_ids())
            when 'area' then i.target_id = any (app.my_area_ids())
            when 'same_area' then i.location_ids <@ app.my_location_ids() end) one (seen)
        where i.scope_set_id = u.scope_set_id), '[]'))
    from public.users u
    join public.roles r on r.id = u.role_id
    left join public.user_logins l on l.user_id = u.id
    where u.id = person);
end $$;

-- The roles, for the form. The caller can only give those whose every right they hold.
create function public.roles_to_give() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
begin
  return (
    select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'mode', r.default_mode, 'is_employee', r.base = 'employee',
      'may_give', r.base <> 'super_admin' and app.holds_all_of(r.id)) order by r.created_at, r.name)
    from public.roles r where r.entity_id = me.entity_id);
end $$;

-- Writes what the form sent. `was` is empty for someone new.
create function app.save_person(me public.users, was public.users, typed jsonb) returns uuid
language plpgsql volatile set search_path = '' as $$
declare
  now_is public.users := was;
  login public.user_logins;
  new_username constant text := lower(trim(coalesce(typed ->> 'username', '')));
  new_email constant text := lower(trim(coalesce(typed ->> 'email', '')));
  picked public.scope_items[];
  wanted_teams uuid[];
  is_new constant boolean := was.id is null;
  opens_account boolean := false;
begin
  now_is.entity_id := me.entity_id;
  now_is.first_name := app.typed('name', typed ->> 'first_name', 1, 50);
  now_is.last_name := coalesce(app.typed('name', typed ->> 'last_name', 0, 50), '');
  now_is.preferred_name := app.typed('preferred_name', typed ->> 'preferred_name', 0, 30);
  now_is.employee_id := app.typed('employee_id', typed ->> 'employee_id', 0, 30);
  now_is.title := app.typed('title', typed ->> 'title', 0, 120);
  now_is.mobile := nullif(typed ->> 'mobile', '');
  if now_is.mobile !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'invalid: mobile';
  end if;
  -- A box that the form shows but can't change isn't sent.
  if is_new or typed ? 'role_id' then
    now_is.role_id := app.typed_id('role', typed ->> 'role_id');
  end if;
  now_is.reporting_manager_id := app.typed_id('manager', typed ->> 'manager_id');
  now_is.area_id := app.typed_id('area', typed ->> 'area_id');
  if typed ? 'mode' then
    now_is.mode_override := nullif(typed ->> 'mode', '');
  end if;
  if now_is.mode_override not in ('background', 'interactive') then
    raise exception 'invalid: mode';
  end if;
  now_is.is_monitored := coalesce((typed ->> 'is_monitored')::boolean, was.is_monitored, true);
  now_is.task_check_on := coalesce((typed ->> 'task_check_on')::boolean, was.task_check_on, true);
  now_is.private_time_allowed := coalesce((typed ->> 'private_time_allowed')::boolean, was.private_time_allowed, true);
  now_is.has_work_login := coalesce((typed ->> 'has_work_login')::boolean, was.has_work_login, false);

  if was.id = me.id and (now_is.role_id, now_is.mode_override, now_is.is_monitored, now_is.task_check_on,
      now_is.private_time_allowed) is distinct from (was.role_id, was.mode_override, was.is_monitored, was.task_check_on,
      was.private_time_allowed)
  then
    raise exception 'own_settings';
  end if;
  if now_is.role_id is distinct from was.role_id or is_new then
    -- Super Admin changes hands only by a hand-over.
    if not exists (
        select from public.roles r where r.id = now_is.role_id and r.entity_id = me.entity_id and r.base <> 'super_admin')
      or (not is_new and (app.role_of(was.id)).base = 'super_admin')
    then
      raise exception 'invalid: role';
    end if;
    -- Neither gives nor takes a right that they don't hold.
    if not app.holds_all_of(now_is.role_id) or (not is_new and not app.holds_all_of(was.role_id)) then
      raise exception 'not_held';
    end if;
  end if;
  if not is_new and now_is.task_check_on <> was.task_check_on and not app.can('checks.switch') then
    raise exception 'not_held';
  end if;
  if now_is.reporting_manager_id is distinct from was.reporting_manager_id and now_is.reporting_manager_id is not null
    and not exists (
      select from public.users u where u.id = now_is.reporting_manager_id and u.entity_id = me.entity_id
        and u.status <> 'deactivated' and u.id is distinct from was.id)
  then
    raise exception 'invalid: manager';
  end if;
  select a.location_id into now_is.home_location_id from public.areas a
    where a.id = now_is.area_id and a.entity_id = me.entity_id;
  if not found then
    raise exception 'invalid: area';
  end if;

  select l.* into login from public.user_logins l where l.user_id = was.id for update;
  if new_username <> '' or new_email <> '' or now_is.has_work_login or login.user_id is not null then
    if new_username !~ '^[a-z0-9]([a-z0-9._-]{1,28})[a-z0-9]$' then
      raise exception 'invalid: username';
    end if;
    if new_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(new_email) > 254
      -- Once it lets someone in, it changes with a code from the new address.
      or (login.auth_user_id is not null and new_email <> login.email)
    then
      raise exception 'invalid: email';
    end if;
    opens_account := new_email is distinct from login.email;
  end if;
  -- Whoever reads that mailbox gets every right of the role.
  if opens_account and not app.holds_all_of(now_is.role_id) then
    raise exception 'not_held';
  end if;
  -- Two-factor is a lock on the account, so changing it needs what resetting it needs.
  if not is_new and login.user_id is not null and (
      coalesce((typed ->> 'two_factor_on')::boolean, login.two_factor_on),
      coalesce((typed ->> 'two_factor_locked')::boolean, login.two_factor_locked))
    is distinct from (login.two_factor_on, login.two_factor_locked)
  then
    perform app.sign_in_to_edit(me, was.id);
  end if;
  if now_is.has_work_login and (is_new or not was.has_work_login) and not app.work_seat_free(me.entity_id) then
    raise exception 'seat_needed';
  end if;

  if is_new then
    insert into public.users (entity_id, user_number, first_name, last_name, preferred_name, employee_id, title, mobile,
        role_id, reporting_manager_id, home_location_id, area_id, mode_override, is_monitored, task_check_on,
        private_time_allowed, has_work_login, status)
      values (me.entity_id, app.new_user_number(), now_is.first_name, now_is.last_name, now_is.preferred_name,
        now_is.employee_id, now_is.title, now_is.mobile, now_is.role_id, now_is.reporting_manager_id,
        now_is.home_location_id, now_is.area_id, now_is.mode_override, now_is.is_monitored, now_is.task_check_on,
        now_is.private_time_allowed, now_is.has_work_login, case when opens_account then 'invited' else 'active' end)
      returning id into now_is.id;
  else
    update public.users u set first_name = now_is.first_name, last_name = now_is.last_name,
        preferred_name = now_is.preferred_name, employee_id = now_is.employee_id, title = now_is.title,
        mobile = now_is.mobile, role_id = now_is.role_id, reporting_manager_id = now_is.reporting_manager_id,
        home_location_id = now_is.home_location_id, area_id = now_is.area_id, mode_override = now_is.mode_override,
        is_monitored = now_is.is_monitored, task_check_on = now_is.task_check_on,
        private_time_allowed = now_is.private_time_allowed, has_work_login = now_is.has_work_login
      where u.id = was.id;
  end if;

  if opens_account and login.user_id is null then
    insert into public.user_logins (entity_id, user_id, username, email)
      values (me.entity_id, now_is.id, new_username, new_email);
  elsif login.user_id is not null then
    update public.user_logins l set username = new_username, email = new_email where l.user_id = login.user_id;
    if opens_account then
      -- The link that went to the old address.
      perform app.end_access(was.id);
    end if;
  end if;
  update public.user_logins l set
      two_factor_on = coalesce((typed ->> 'two_factor_on')::boolean, l.two_factor_on),
      two_factor_locked = coalesce((typed ->> 'two_factor_locked')::boolean, l.two_factor_locked)
    where l.user_id = now_is.id and typed ?| array['two_factor_on', 'two_factor_locked'];

  if typed ? 'team_ids' then
    begin
      wanted_teams := array(select distinct jsonb_array_elements_text(typed -> 'team_ids')::uuid);
    exception when others then
      raise exception 'invalid: teams';
    end;
    if exists (select from unnest(wanted_teams) one
      where not exists (select from public.teams t where t.id = one and t.entity_id = me.entity_id))
    then
      raise exception 'invalid: teams';
    end if;
    -- The form names the teams its reader sees. The others stay.
    delete from public.team_members m where m.user_id = now_is.id and m.team_id <> all (wanted_teams)
      and m.team_id = any (app.my_team_ids());
    insert into public.team_members (entity_id, team_id, user_id)
      select me.entity_id, one, now_is.id from unnest(wanted_teams) one on conflict do nothing;
  end if;

  if typed ? 'scope' then
    picked := app.typed_scope(me.entity_id, typed -> 'scope');
    if cardinality(picked) = 0 then
      update public.users u set scope_set_id = null where u.id = now_is.id and u.scope_set_id is not null;
      delete from public.scope_sets s where s.id = was.scope_set_id;
    else
      now_is.scope_set_id := was.scope_set_id;
      if now_is.scope_set_id is null then
        insert into public.scope_sets (entity_id) values (me.entity_id) returning id into now_is.scope_set_id;
        update public.users u set scope_set_id = now_is.scope_set_id where u.id = now_is.id;
      end if;
      delete from public.scope_items i where i.scope_set_id = now_is.scope_set_id;
      insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id, location_ids, created_at)
        select me.entity_id, now_is.scope_set_id, i.side, i.kind, i.target_id, i.location_ids, i.created_at
        from unnest(picked) i;
    end if;
  end if;
  return now_is.id;
end $$;

create function app.typed_id(box text, words text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return nullif(words, '')::uuid;
exception when invalid_text_representation then
  raise exception 'invalid: %', box;
end $$;

-- Says which box holds something that another person already has.
create function app.taken_box(rule text) returns text
language sql immutable set search_path = '' as $$
  select 'duplicate: ' || case rule
    when 'user_logins_username_key' then 'username'
    when 'user_logins_email_key' then 'email'
    when 'users_employee_id_key' then 'employee_id'
    else rule end;
$$;

-- Adds a person. Someone with an email address gets the invitation whose fingerprint the server sends along.
create function public.user_create(typed jsonb, link_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  new_id uuid;
  made public.users;
  rule text;
begin
  new_id := app.save_person(me, null, typed);
  select u.* into made from public.users u where u.id = new_id;
  if made.status = 'invited' then
    perform app.create_invitation(made.id, link_hash, me.id);
  end if;
  perform app.write_audit(me.entity_id, me.id, 'User added', 'user', made.id, null, jsonb_strip_nulls(app.person_facts(made.id) - array['email', 'mobile']),
    app.full_name(made));
  return jsonb_build_object('id', made.id, 'user_number', made.user_number, 'first_name', made.first_name,
    'email', (select l.email from public.user_logins l where l.user_id = made.id),
    'company', (select e.name from public.entities e where e.id = me.entity_id));
exception when unique_violation then
  get stacked diagnostics rule = constraint_name;
  raise exception '%', app.taken_box(rule);
end $$;

-- Someone who hasn't signed in yet and gets an email address, or another one, is invited there. Then this answers whom to
-- write to, and `link_hash` is the fingerprint of the link.
create function public.user_update(person uuid, typed jsonb, link_hash text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  was constant public.users := app.person_to_edit(me, person);
  before constant jsonb := app.person_facts(person);
  after jsonb;
  checked boolean;
  had_email constant text := (select l.email from public.user_logins l where l.user_id = person);
  login public.user_logins;
  rule text;
begin
  perform app.save_person(me, was, typed);
  after := app.person_facts(person);
  if after <> before then
    perform app.write_audit(me.entity_id, me.id, 'User changed', 'user', person, app.only_changes(before, after),
      app.only_changes(after, before), after ->> 'name');
  end if;
  select u.task_check_on into checked from public.users u where u.id = person;
  if checked <> was.task_check_on then
    perform app.write_audit(me.entity_id, me.id, 'Task check switched', 'user', person,
      jsonb_build_object('task_check_on', was.task_check_on), jsonb_build_object('task_check_on', checked),
      after ->> 'name');
  end if;
  select l.* into login from public.user_logins l where l.user_id = person;
  if login.auth_user_id is not null or login.email is not distinct from had_email then
    return null;
  end if;
  perform app.need(link_hash is not null, 'link');
  perform app.create_invitation(person, link_hash, me.id);
  perform app.write_audit(me.entity_id, me.id, 'Invitation sent', 'user', person, null, null, after ->> 'name');
  return jsonb_build_object('email', login.email, 'first_name', typed ->> 'first_name',
    'company', (select e.name from public.entities e where e.id = me.entity_id));
exception when unique_violation then
  get stacked diagnostics rule = constraint_name;
  raise exception '%', app.taken_box(rule);
end $$;

------------------------------------------------------------------------------------------------------- their sign-in

-- A new invitation for someone who hasn't used one yet. The link before it stops working.
create function public.invite_send(person uuid, link_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  invited constant public.users := app.sign_in_to_edit(me, person);
  login public.user_logins;
begin
  select l.* into login from public.user_logins l where l.user_id = invited.id;
  if login.user_id is null then
    raise exception 'invalid: email';
  end if;
  if login.auth_user_id is not null then
    raise exception 'in_use';
  end if;
  perform app.create_invitation(invited.id, link_hash, me.id);
  perform app.write_audit(me.entity_id, me.id, 'Invitation sent', 'user', invited.id, null, null, app.full_name(invited));
  return jsonb_build_object('email', login.email, 'first_name', invited.first_name,
    'company', (select e.name from public.entities e where e.id = me.entity_id));
end $$;

-- The invitation behind a link, as it stands once nobody else is changing its person.
create function app.held_invitation(link_hash text) returns public.invitations
language plpgsql volatile set search_path = '' as $$
begin
  perform from public.user_logins l
    where l.user_id = (select i.user_id from public.invitations i where i.token_hash = link_hash) for update;
  return app.open_invitation(link_hash);
end $$;

-- As before, with the invitation held.
create or replace function public.invite_finish(link_hash text, new_auth_user_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  invitation constant public.invitations := app.held_invitation(link_hash);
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

-- When the Admin chose the password: ties the new sign-in to the person. The server proves with the invitation, which it
-- didn't send to anyone, that the Admin was allowed to add this person.
create function public.user_first_password(link_hash text, new_auth_user_id uuid, must_change boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  invitation constant public.invitations := app.held_invitation(link_hash);
begin
  update public.user_logins l set auth_user_id = new_auth_user_id, password_set_by = 'admin',
      force_password_reset = coalesce(must_change, true)
    where l.user_id = invitation.user_id and l.auth_user_id is null;
  if not found then
    raise exception 'expired';
  end if;
  update public.users u set status = 'active' where u.id = invitation.user_id;
  update public.invitations i set used_at = now() where i.id = invitation.id;
  perform app.write_audit(invitation.entity_id, invitation.invited_by, 'Password chosen by an Admin', 'user',
    invitation.user_id, null, jsonb_build_object('must_change', coalesce(must_change, true)),
    (select app.full_name(u) from public.users u where u.id = invitation.user_id));
end $$;

-- For someone who forgot their password: until when an emailed code lets them choose a new one, whoever chose the last.
alter table public.user_logins add column reset_until timestamptz;

-- As before, and an Admin can open the way.
create or replace function public.code_request(identifier text, code_purpose text, new_code_hash text, from_ip text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  typed constant text := lower(trim(identifier));
  login public.user_logins;
  answer app.hit_answer;
  role public.roles;
  asked_by_admin boolean;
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
  -- An Admin who asked for a new password has made sure whose mailbox it is.
  asked_by_admin := code_purpose = 'reset' and coalesce(login.reset_until > now(), false);
  -- A password that an Admin chose is reset by an Admin.
  if login.user_id is null
    or (code_purpose = 'reset' and login.password_set_by is distinct from 'user' and not asked_by_admin)
  then
    return null;
  end if;
  -- When the second step is an emailed code, a mailbox alone would open everything.
  role := app.role_of(login.user_id);
  if not asked_by_admin and app.two_factor_applies(login.user_id, role) and (app.method_of(login.user_id) = 'email'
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

-- As before, and the way closes with the new password.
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
    perform app.forget_tries(login);
    perform app.write_audit(login.entity_id, login.user_id, 'Password changed', 'user', login.user_id, null, null);
  end if;
  return new;
end $$;

-- The person chooses a new password after their next sign-in, or with a code sent to them within a day. Nobody else learns it.
create function public.user_new_password(person uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  asked constant public.users := app.sign_in_to_edit(me, person);
begin
  update public.user_logins l set force_password_reset = true, reset_until = now() + interval '1 day'
    where l.user_id = asked.id and l.auth_user_id is not null;
  if not found then
    raise exception 'not_joined';
  end if;
  perform app.end_access(asked.id);
  perform app.write_audit(me.entity_id, me.id, 'New password asked for', 'user', asked.id, null, null,
    app.full_name(asked));
end $$;

-- For someone who lost their phone. They set two-factor up again after their next sign-in, if their role asks for it.
create function public.two_factor_reset(person uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  asked constant public.users := app.sign_in_to_edit(me, person);
begin
  delete from public.two_factor_methods m where m.user_id = asked.id;
  delete from public.backup_codes b where b.user_id = asked.id;
  perform app.end_access(asked.id);
  perform app.write_audit(me.entity_id, me.id, 'Two-factor reset', 'user', asked.id, null, null, app.full_name(asked));
  return (select jsonb_build_object('email', l.email, 'first_name', asked.first_name)
    from public.user_logins l where l.user_id = asked.id);
end $$;

alter table public.sign_in_codes
  drop constraint sign_in_codes_purpose_check,
  add constraint sign_in_codes_purpose_check check (purpose in ('sign_in', 'reset', 'two_factor', 'new_email')),
  -- The address that the code went to, which becomes the person's own.
  add column new_email text,
  add constraint sign_in_codes_new_email_check check ((purpose = 'new_email') = (new_email is not null));

-- Someone whose address changes could be let into their account by it, so only a Super Admin starts this.
create function public.user_email_start(person uuid, new_email text, code_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  asked public.users;
  wanted constant text := lower(trim(coalesce(new_email, '')));
begin
  if app.my_role_base() <> 'super_admin' then
    raise exception 'not_held';
  end if;
  asked := app.person_to_edit(me, person);
  if (app.role_of(person)).base = 'super_admin' then
    raise exception 'super_admin';
  end if;
  if wanted !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(wanted) > 254 then
    raise exception 'invalid: email';
  end if;
  if exists (select from public.user_logins l where l.email = wanted) then
    raise exception 'duplicate: email';
  end if;
  if (app.hit('new email:' || asked.id, 10, '1 hour', '1 hour')).wait_seconds > 0 then
    raise exception 'too_many_tries';
  end if;
  update public.sign_in_codes c set used_at = now()
    where c.user_id = asked.id and c.purpose = 'new_email' and c.used_at is null;
  insert into public.sign_in_codes (entity_id, user_id, purpose, code_hash, new_email)
    values (me.entity_id, asked.id, 'new_email', user_email_start.code_hash, wanted);
  return jsonb_build_object('first_name', asked.first_name, 'email', wanted);
end $$;

-- Answers nothing for a wrong or an old code, because an error would also undo the counting. Otherwise it says where the
-- news goes: the old address, whose reader may know nothing of it.
create function public.user_email_finish(person uuid, code_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  asked public.users;
  sent public.sign_in_codes;
  old_email text;
begin
  if app.my_role_base() <> 'super_admin' then
    raise exception 'not_held';
  end if;
  asked := app.person_to_edit(me, person);
  update public.sign_in_codes c set tries = c.tries + 1
    where c.user_id = asked.id and c.purpose = 'new_email' and c.used_at is null and c.expires_at > now()
    returning c.* into sent;
  if sent.id is null or sent.tries > 3 or sent.code_hash <> user_email_finish.code_hash then
    return null;
  end if;
  -- This code, and any that went to the old address.
  update public.sign_in_codes c set used_at = now() where c.user_id = asked.id and c.used_at is null;
  update public.invitations i set cancelled_at = now()
    where i.user_id = asked.id and i.used_at is null and i.cancelled_at is null;
  select l.email into old_email from public.user_logins l where l.user_id = asked.id;
  update public.user_logins l set email = sent.new_email where l.user_id = asked.id;
  perform app.write_audit(me.entity_id, me.id, 'Email changed', 'user', asked.id, null, null, app.full_name(asked));
  return jsonb_build_object('old_email', old_email, 'first_name', asked.first_name);
exception when unique_violation then
  raise exception 'duplicate: email';
end $$;

---------------------------------------------------------------------------------------------- leaving and coming back

-- Everything about the person stays. A trigger frees their PC.
create function public.user_deactivate(person uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  leaving public.users;
begin
  -- The first thing to say about the only Super Admin, whoever asks.
  if (app.role_of(person)).base = 'super_admin' and not exists (
    select from public.users u where u.entity_id = me.entity_id and u.id <> person and u.status = 'active'
      and (app.role_of(u.id)).base = 'super_admin')
    and exists (select from public.users u where u.id = person and u.entity_id = me.entity_id and u.status = 'active')
  then
    raise exception 'last_super_admin';
  end if;
  leaving := app.person_to_edit(me, person);
  if leaving.id = me.id then
    raise exception 'own_settings';
  end if;
  update public.users u set status = 'deactivated' where u.id = leaving.id;
  perform app.end_access(leaving.id);
  perform app.write_audit(me.entity_id, me.id, 'User deactivated', 'user', leaving.id, null, null, app.full_name(leaving));
end $$;

-- `new_area` is for someone whose own place is gone.
create function public.user_reactivate(person uuid, new_area uuid default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  back public.users;
  place public.areas;
begin
  perform app.hold_before_person(me, person);
  select u.* into back from public.users u
    where u.id = person and u.entity_id = me.entity_id and u.status = 'deactivated' for update;
  if back.id is null then
    raise exception 'not_found';
  end if;
  if not app.holds_all_of(back.role_id) then
    raise exception 'not_held';
  end if;
  if back.has_work_login and not app.work_seat_free(me.entity_id) then
    raise exception 'seat_needed';
  end if;
  if new_area is not null then
    select a.* into place from public.areas a where a.id = new_area and a.entity_id = me.entity_id;
    if place.id is null then
      raise exception 'invalid: area';
    end if;
    back.area_id := place.id;
    back.home_location_id := place.location_id;
  end if;
  update public.users u set area_id = back.area_id, home_location_id = back.home_location_id, status = case when exists (
      select from public.user_logins l where l.user_id = u.id and l.auth_user_id is null) then 'invited' else 'active' end
    where u.id = back.id;
  perform app.write_audit(me.entity_id, me.id, 'User reactivated', 'user', back.id, null, null, app.full_name(back));
end $$;

------------------------------------------------------------------------------------------------- the set-up checklist

-- The steps that someone ticked by hand. The others tick themselves.
alter table public.entities add column checklist_ticked text[] not null default '{}'
  check (checklist_ticked <@ array['locations', 'areas', 'teams', 'users', 'profile', 'program']);

create function public.checklist() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
begin
  return (
    select jsonb_object_agg(step, done or step = any (e.checklist_ticked))
    from public.entities e, lateral (values
      ('locations', exists (select from public.locations l where l.entity_id = e.id and l.is_active)),
      ('areas', exists (select from public.locations l where l.entity_id = e.id and l.is_active) and not exists (
        select from public.locations l where l.entity_id = e.id and l.is_active and not exists (
          select from public.areas a where a.location_id = l.id))),
      ('teams', exists (select from public.teams t where t.entity_id = e.id)),
      -- The first person is the Super Admin, who came with the company.
      ('users', (select count(*) > 1 from public.users u where u.entity_id = e.id and u.status <> 'deactivated')),
      -- M10 brings the productivity profile, and looks here for itself.
      ('profile', false),
      ('program', exists (select from public.pcs p where p.entity_id = e.id))) steps (step, done)
    where e.id = me.entity_id);
end $$;

create function public.checklist_tick(step text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
begin
  if coalesce(step, '') not in ('locations', 'areas', 'teams', 'users', 'profile', 'program') then
    raise exception 'invalid';
  end if;
  update public.entities e set checklist_ticked = e.checklist_ticked || step
    where e.id = me.entity_id and step <> all (e.checklist_ticked);
  if found then
    perform app.write_audit(me.entity_id, me.id, 'Checklist step ticked', 'entity', me.entity_id, null, null, step);
  end if;
end $$;

----------------------------------------------------------------------------------------------------- the audit trail

-- The filters of the Audit Trail page. Each kind of entry belongs to one of them at most.
create function app.audit_kind(action text, target_kind text) returns text
language sql immutable set search_path = '' as $$
  select case
    when action like 'Live view%' then 'live'
    when action like 'Media export%' then 'export'
    when action like 'Support access%' then 'support'
    when action like 'Blur%' then 'blur'
    when target_kind in ('entity', 'location', 'area', 'team', 'terminology', 'role')
      or action in ('User added', 'User changed', 'User deactivated', 'User reactivated', 'Task check switched')
    then 'settings' end;
$$;

-- The newest entries, or the ones that come after a given entry.
create function public.audit_list(kind text, after_entry uuid, most int) returns jsonb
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
      'detail', g.detail, 'before', g.before_after -> 'before', 'after', g.before_after -> 'after', 'via', g.via)
      order by g.created_at desc, g.id desc), '[]')
    from (
      select * from public.audit_log log
      where log.entity_id = me.entity_id
        and (kind = 'all' or app.audit_kind(log.action, log.target_kind) = kind)
        and (last_one.id is null or (log.created_at, log.id) < (last_one.created_at, last_one.id))
      order by log.created_at desc, log.id desc limit least(greatest(most, 1), 1000)) g);
end $$;

-- Written down before the file leaves.
create function public.audit_download(kind text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('audit.export');
begin
  perform app.write_audit(me.entity_id, me.id, 'Audit trail downloaded', 'audit', null, null, null, kind);
end $$;

---------------------------------------------------------------------------------------------------- who may run what

grant execute on function
  public.users_list(), public.user_details(uuid), public.roles_to_give(), public.user_create(jsonb, text),
  public.user_update(uuid, jsonb, text), public.user_deactivate(uuid), public.user_reactivate(uuid, uuid),
  public.invite_send(uuid, text), public.user_new_password(uuid), public.two_factor_reset(uuid),
  public.user_email_start(uuid, text, text), public.user_email_finish(uuid, text), public.scope_preview(jsonb),
  public.checklist(), public.checklist_tick(text), public.audit_list(text, uuid, int), public.audit_download(text)
  to authenticated;
grant execute on function public.user_first_password(text, uuid, boolean) to service_role;
