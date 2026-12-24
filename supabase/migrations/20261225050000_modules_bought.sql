-- Someone sees a module only when their company has bought it and their role allows it. Until now only the role counted.
-- Nothing recorded is touched: what belongs to a module that a company drops is kept as before and is there again when the
-- module comes back.

-- 1. What belongs to which module ---------------------------------------------------------------------------------------

-- No defaults, so that a new right, message or kind of alert has to say it.
alter table app.permissions add column modules text[] not null default '{}' check (modules <@ '{monitoring,work}');
update app.permissions set modules = case split_part(key, '.', 1)
  when 'checks' then '{monitoring,work}'::text[]
  when 'work' then '{work}' when 'templates' then '{work}' when 'timesheets' then '{work}' when 'clients' then '{work}'
  when 'budgets' then '{work}'
  when 'company' then '{}' when 'masters' then '{}' when 'roles' then '{}' when 'subscription' then '{}' when 'audit' then '{}'
  when 'reports' then '{}' when 'sessions' then '{}'
  else '{monitoring}' end;
alter table app.permissions alter column modules drop default;
comment on column app.permissions.modules is 'The modules that a company needs for this right. Without them it sleeps, whoever holds it.';

alter table app.message_events add column modules text[] not null default '{}' check (modules <@ '{monitoring,work}');
update app.message_events set modules = case
  when key ~ '^(task|comment|project|timesheet)\.' then '{work}'::text[]
  when key in ('alert.raised', 'digest.daily', 'uninstall.requested', 'dispute.decided', 'seat.limit_reached', 'rule.fired', 'rule.reminder')
    then '{monitoring}'
  -- The code that removes DayDesk from a PC still goes out: that works at the PC, whatever the plan is.
  else '{}' end
  where true;
alter table app.message_events alter column modules drop default;

alter table app.alert_types add column modules text[] not null default '{monitoring}' check (modules <@ '{monitoring,work}');
update app.alert_types set modules = '{work}' where type in ('over_estimate', 'over_budget');
alter table app.alert_types alter column modules drop default;

-- 2. What a company has bought ------------------------------------------------------------------------------------------

-- By the plan of today. A company whose plan isn't written down yet has everything.
create function app.has_bought(customer uuid, variadic modules text[]) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select t.plan = 'both' or modules <@ array[t.plan] from app.current_term(customer) t), true);
$$;

create function app.need_module(me public.users, module text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not app.has_bought(me.entity_id, module) then
    raise exception 'forbidden';
  end if;
end $$;

create function app.gone_alert_types(customer uuid) returns text[]
language sql stable set search_path = '' as $$
  select array(select t.type from app.alert_types t where not app.has_bought(customer, variadic t.modules));
$$;
create function app.report_modules(report text) returns text[]
language sql immutable set search_path = '' as $$
  select case
    when report in ('tasktime', 'timesheets', 'estimates', 'budgets') then '{work}'::text[]
    when report = 'recon' then '{monitoring,work}'
    -- Finished tasks against the goals of each person: either side may read it, but the tasks are Work's.
    when report = 'completion' then '{work}'
    else '{monitoring}' end;
$$;
create function app.gone_reports(customer uuid) returns text[]
language sql stable set search_path = '' as $$
  select array(select r from unnest('{attendance,worked,productivity,apps,input,alerts,tasktime,recon,timesheets,estimates,budgets,targets,
    completion,prints,usb,live,private,pcs}'::text[]) r where not app.has_bought(customer, variadic app.report_modules(r)));
$$;
-- The notices in the bell that belong to a module which the company doesn't have. An alert's kind and a report's name count
-- too, because a notice says them.
create function app.gone_notices(customer uuid) returns text[]
language sql stable set search_path = '' as $$
  select array(
    select unnest(e.bell) from app.message_events e where not app.has_bought(customer, variadic e.modules)
    union all
    -- These two are never sent, so they aren't in Template Master.
    select unnest('{my_alert,dispute_opened}'::text[]) where not app.has_bought(customer, 'monitoring')
    union all select 'alert:' || t from unnest(app.gone_alert_types(customer)) t
    union all select 'report:' || t from unnest(app.gone_reports(customer)) t);
$$;
create function app.notice_shows(event text, facts jsonb, gone text[]) returns boolean
language sql immutable set search_path = '' as $$
  select event <> all (gone) and coalesce('alert:' || (facts ->> 'type') <> all (gone), true)
    and (event not in ('report_ready', 'report_failed') or coalesce('report:' || (facts ->> 'name') <> all (gone), true));
$$;
-- The events of Template Master that the company doesn't have.
create function app.my_gone_events() returns text[]
language sql stable security definer set search_path = '' as $$
  select array(select e.key from app.message_events e where not app.has_bought(app.my_entity_id(), variadic e.modules));
$$;

-- For the policies.
create function app.my_company_has(module text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_bought(app.my_entity_id(), module);
$$;
create function app.my_gone_notices() returns text[]
language sql stable security definer set search_path = '' as $$
  select app.gone_notices(app.my_entity_id());
$$;
create function app.my_gone_alert_types() returns text[]
language sql stable security definer set search_path = '' as $$
  select app.gone_alert_types(app.my_entity_id());
$$;

-- 3. Rights --------------------------------------------------------------------------------------------------------------

create or replace function app.can(permission text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  needed constant text[] := (select p.modules from app.permissions p where p.key = can.permission);
begin
  if needed is null then
    raise exception 'invalid' using detail = format('No such right: %s', can.permission);
  end if;
  return (coalesce(app.my_role_base() = 'super_admin', false) or exists (
    select from public.users u
    join public.role_permissions r on r.entity_id = u.entity_id and r.role_id = u.role_id
    where u.id = (select app.my_user_id()) and r.permission = can.permission))
    and (needed = '{}' or app.has_bought(app.my_entity_id(), variadic needed));
end $$;

create or replace function app.role_may(role public.roles, permission text) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  needed constant text[] := (select p.modules from app.permissions p where p.key = role_may.permission);
begin
  return ((role).base = 'super_admin' or exists (
    select from public.role_permissions p where p.role_id = (role).id and p.permission = role_may.permission))
    and (needed = '{}' or app.has_bought((role).entity_id, variadic needed));
end $$;

-- Whether the caller has every right of a role, also those that sleep: they wake up when the company buys the module.
create or replace function app.holds_all_of(role uuid) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
begin
  return app.my_role_base() = 'super_admin' or not exists (
    select from public.roles r where r.id = role and r.base = 'super_admin') and not exists (
    select g.permission from public.role_permissions g where g.role_id = role
    except
    select g.permission from public.users u join public.role_permissions g on g.entity_id = u.entity_id and g.role_id = u.role_id
      where u.id = me);
end $$;

-- Whose role looks after others. They start on the dashboard of a company without Monitoring, not on My Work.
create function app.oversees(role public.roles) returns boolean
language sql stable set search_path = '' as $$
  select role.base = 'super_admin' or exists (
    select from public.role_permissions p where p.role_id = role.id and p.permission = 'monitoring.view');
$$;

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
  if not app.holds_all_of(origin.id) then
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

create or replace function public.roles_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('roles.view');
begin
  return (
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'base', r.base, 'default_mode', r.default_mode, 'mine', r.id = me.role_id,
      'rights', case when r.base = 'super_admin' then (select jsonb_agg(p.key) from app.permissions p where app.has_bought(me.entity_id, variadic p.modules))
        else coalesce((select jsonb_agg(g.permission) from public.role_permissions g join app.permissions p on p.key = g.permission
          where g.role_id = r.id and app.has_bought(me.entity_id, variadic p.modules)), '[]') end,
      'can_have', coalesce((select jsonb_agg(p.key) from app.permissions p where r.base = any (p.may_have)
        and app.has_bought(me.entity_id, variadic p.modules)), '[]'),
      'approver', (
        select jsonb_build_object('kind', s.kind, 'person_id', s.person_id,
          'person', (select trim(u.first_name || ' ' || u.last_name) || ' (' || pr.name || ')'
            from public.users u join public.roles pr on pr.id = u.role_id where u.id = s.person_id))
        from public.approver_settings s where s.entity_id = r.entity_id and s.role_id = r.id),
      'people_count', (select count(*) from public.users u
        where u.entity_id = r.entity_id and u.role_id = r.id and u.status <> 'deactivated'),
      -- Enough to recognise the group. The full list is in User Master.
      'people', coalesce((select jsonb_agg(first_ones.name) from (
        select trim(u.first_name || ' ' || u.last_name) as name from public.users u
        where u.entity_id = r.entity_id and u.role_id = r.id and u.status <> 'deactivated'
          and u.id = any ((select app.my_person_ids())::uuid[])
        order by 1 limit 20) first_ones), '[]'))
      order by array_position(array['super_admin', 'admin', 'manager', 'employee', 'view_only'], r.base), r.created_at, r.name)
    from public.roles r where r.entity_id = me.entity_id);
end $$;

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
        then (select jsonb_agg(p.key order by p.key) from app.permissions p where app.has_bought(u.entity_id, variadic p.modules))
        else (select coalesce(jsonb_agg(g.permission order by g.permission), '[]') from public.role_permissions g
          join app.permissions p on p.key = g.permission
          where g.entity_id = u.entity_id and g.role_id = r.id and app.has_bought(u.entity_id, variadic p.modules)) end,
      'modules', jsonb_build_object('monitoring', app.has_bought(u.entity_id, 'monitoring'), 'work', app.has_bought(u.entity_id, 'work')),
      'oversees', app.oversees(r))
    from public.users u
    join public.user_logins l on l.user_id = u.id
    join public.entities e on e.id = u.entity_id
    join public.roles r on r.id = u.role_id
    join public.locations place on place.id = u.home_location_id
    join public.areas a on a.id = u.area_id
    left join public.users m on m.id = u.reporting_manager_id
    where u.id = me);
end $$;

create or replace function public.starts_at() returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
begin
  return case
    when me is null then null
    when app.role_may(app.role_of(me), 'monitoring.view') then 'monitor'
    when (app.work_person(me)).id is not null then case when app.oversees(app.role_of(me)) then 'dashboard' else 'work' end
    else 'profile' end;
end $$;

-- 4. A person's own day, and the check of tasks against activity ---------------------------------------------------------

create or replace function app.has_my_day(person uuid) returns boolean
language sql stable set search_path = '' as $$
  select u.is_monitored and app.mode_of(u.id) = 'interactive' and app.has_bought(u.entity_id, 'monitoring') from public.users u where u.id = person;
$$;

create or replace function app.sees_own_activity(person public.users) returns boolean
language sql stable set search_path = '' as $$
  select person.is_monitored and app.mode_of(person.id) = 'interactive' and app.has_bought(person.entity_id, 'monitoring');
$$;

create or replace function app.tells_idle(me public.users) returns boolean
language sql stable set search_path = '' as $$
  select app.has_bought(me.entity_id, 'monitoring') and ((app.role_of(me.id)).base <> 'employee' or (me.is_monitored and app.mode_of(me.id) = 'interactive'));
$$;

create or replace function app.is_checked(person public.users) returns boolean
language sql stable set search_path = '' as $$
  select person.is_monitored and person.task_check_on and app.has_bought(person.entity_id, 'monitoring', 'work')
    and (select e.task_check_on from public.entities e where e.id = person.entity_id)
    and exists (select from app.pcs_of(person.id) p where p.pc_use in ('personal', 'multi_user'));
$$;

-- A Private time that its PC never ended would hold up the person's timer for ever in a company without Monitoring.
create or replace function app.private_now(person uuid) returns table (pc text, since timestamptz)
language sql stable set search_path = '' as $$
  select p.number, t.started_at
  from app.pcs_of(private_now.person) p
  cross join lateral (
    select s.* from public.private_time s
    where s.entity_id = p.entity_id and s.pc_id = p.id and s.person_id = private_now.person
    order by s.started_at desc limit 1) t
  where p.last_seen_at > now() - interval '2 minutes' and app.private_until(t) = 'infinity'
    and app.has_bought(p.entity_id, 'monitoring');
$$;

create or replace function app.private_in(entry public.timer_entries, on_times tstzmultirange, known tstzmultirange, at timestamptz)
returns tstzmultirange
language plpgsql stable set search_path = '' as $$
declare
  found_now tstzmultirange := '{}';
  span record;
  pressed timestamptz[];
  told tstzmultirange;
  stops timestamptz;
  again timestamptz;
begin
  for span in
    with spans as materialized (
      select t.id, t.pc_id, t.started_at, app.private_until(t) as until from public.private_time t
      where t.entity_id = entry.entity_id and t.person_id = entry.person_id and t.started_at > entry.started_at - interval '7 days'
        and t.started_at < coalesce(entry.ended_at, 'infinity') and coalesce(t.ended_at, 'infinity') > entry.started_at)
    select s.*, (select coalesce(range_agg(tstzrange(o.started_at, o.until)), '{}') from spans o where o.id <> s.id) as others
    from spans s
  loop
    -- One that was still on when the company let go of Monitoring: no PC says any more when it ends. It lasted as long as the
    -- last look saw it.
    if span.until = 'infinity' and not app.has_bought(entry.entity_id, 'monitoring') then
      found_now := found_now + tstzmultirange(tstzrange(span.started_at, 'infinity')) * (
        select coalesce(range_agg(case when upper(k.part) = 'infinity'
          then tstzrange(lower(k.part), greatest(lower(k.part), entry.checked_at)) else k.part end), '{}') from unnest(known) k (part));
      continue;
    end if;
    pressed := array(select distinct p.moment from (select lower(r.part) as moment from unnest(on_times) r (part)
      union all select entry.resumed_at union all select unnest(entry.resumes)) p
      where p.moment > span.started_at and p.moment < span.until order by p.moment);
    found_now := found_now + tstzmultirange(tstzrange(span.started_at, coalesce(pressed[1], span.until)));
    continue when pressed = '{}';
    -- What an earlier look found out about this one: not what comes from another PC, and nothing after that look.
    told := (select coalesce(range_agg(case when upper(k.part) = 'infinity'
        then tstzrange(lower(k.part), greatest(lower(k.part), entry.checked_at), '[]') else k.part end), '{}')
      from unnest(known) k (part)) - span.others;
    for n in 1 .. cardinality(pressed) loop
      stops := coalesce(pressed[n + 1], span.until);
      again := (select min(lower(k.part)) from unnest(told * tstzmultirange(tstzrange(pressed[n], stops))) k (part));
      if again is null and stops = 'infinity' and exists (select from public.pcs p
        where p.id = span.pc_id and p.last_seen_at > now() - interval '2 minutes') then
        again := greatest(at, pressed[n]);
      end if;
      if again is not null then
        found_now := found_now + tstzmultirange(tstzrange(again, stops));
      end if;
    end loop;
  end loop;
  return found_now;
end $$;

-- 5. PCs, alerts and messages ---------------------------------------------------------------------------------------------

-- A company without Monitoring has no seats for PCs. That they wait is what it chose, so nobody is told.
create or replace function app.seat_waits() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_bought(new.entity_id, 'monitoring') then
    return null;
  end if;
  if not exists (select from public.alerts a
    where a.entity_id = new.entity_id and a.type = 'seat_waiting' and a.fired_at > now() - interval '1 day')
  then
    perform app.email_super_admins(new.entity_id, 'seat_waiting', jsonb_build_object('pc', new.number));
  end if;
  perform app.raise_alert(new, 'seat_waiting', now());
  return null;
end $$;

create or replace function app.message_is_on(customer uuid, event text, channel text) returns boolean
language sql stable set search_path = '' as $$
  select case
    when e.key is null or message_is_on.channel <> all (e.channels) or not app.has_bought(customer, variadic e.modules) then false
    when message_is_on.channel = 'email' and e.email_locked then true
    when e.key = 'signin.failed_web' then (select c.wrong_password_email from public.entities c where c.id = customer)
    else coalesce((select s.is_on from public.notification_settings s where s.entity_id = customer and s.user_id is null
        and s.event is null and s.channel = message_is_on.channel), message_is_on.channel <> 'sms')
      and coalesce((select s.is_on from public.notification_settings s where s.entity_id = customer and s.user_id is null
        and s.event = e.key and s.channel = message_is_on.channel), message_is_on.channel = any (e.starts_on)) end
  from (select) one left join app.message_events e on e.key = message_is_on.event;
$$;

create or replace function app.notify(person uuid, event text, facts jsonb, link text, in_app_only boolean default false) returns void
language plpgsql set search_path = '' as $$
declare
  reader public.users;
begin
  select u.* into reader from public.users u where u.id = person and u.status <> 'deactivated';
  if reader.id is null or not app.notice_shows(notify.event, notify.facts, app.gone_notices(reader.entity_id)) or (app.mode_of(reader.id) = 'background'
      and exists (select from app.message_events e where notify.event = any (e.bell) and e.about_reader)) then
    return;
  end if;
  insert into public.notifications (entity_id, person_id, event, facts, link)
    values (reader.entity_id, reader.id, notify.event, notify.facts, notify.link);
  if not in_app_only then
    perform app.send(reader, notify.event, notify.facts, notify.link);
  end if;
end $$;

create or replace function public.bell() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  customer constant uuid := app.my_entity_id();
  oldest constant timestamptz := now() - interval '90 days';
  gone constant text[] := app.gone_notices(customer);
begin
  if me is null then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'waiting', (
      select count(*) from public.notifications n
      where n.entity_id = customer and n.person_id = me and n.created_at > oldest and n.seen_at is null
        and app.notice_shows(n.event, n.facts, gone)),
    'notices', (
      select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'at', n.created_at, 'event', n.event, 'facts', n.facts,
        'link', n.link, 'seen', n.seen_at is not null) order by n.created_at desc), '[]')
      from (
        select * from public.notifications one
        where one.entity_id = customer and one.person_id = me and one.created_at > oldest and app.notice_shows(one.event, one.facts, gone)
        order by one.created_at desc limit 50) n));
end $$;

create or replace function app.send_digests(at timestamptz) returns text
language plpgsql set search_path = '' as $$
declare
  reader public.users;
  alerts uuid[];
  problem text;
begin
  for reader in
    select u.* from (select d.user_id, min(d.added_at) as since from app.digest_lines d group by d.user_id) w
    join public.users u on u.id = w.user_id
    where w.since < app.last_time_there('18:00', app.zone_of(u.id, null), at) order by u.id limit 100
  loop
    with gone as (
      delete from app.digest_lines d
        where d.user_id = reader.id and d.added_at < app.last_time_there('18:00', app.zone_of(reader.id, null), at)
        returning d.alert_id)
    select array_agg(g.alert_id) into alerts from gone g join public.alerts a on a.id = g.alert_id
      where a.type <> all (app.gone_alert_types(reader.entity_id));
    continue when alerts is null;
    continue when not exists (select from public.entities e where e.id = reader.entity_id and e.status = 'active');
    begin
      perform app.send(reader, 'alerts_digest', jsonb_build_object('count', cardinality(alerts), 'alerts', (
        select jsonb_agg(app.alert_facts(a) order by a.fired_at) from (
          select * from public.alerts b where b.id = any (alerts) order by b.fired_at desc limit 50) a)), case
          when app.role_may(app.role_of(reader.id), 'monitoring.view') then '/mon-home'
          when (app.work_person(reader.id)).id is not null then '/work-home' else '/me-profile' end);
    exception when others then
      problem := sqlstate || ' ' || left(sqlerrm, 150);
    end;
  end loop;
  return problem;
end $$;

create or replace function public.messages_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
begin
  return jsonb_build_object(
    'channels', (select jsonb_object_agg(c.name, coalesce(s.is_on, c.name <> 'sms'))
      from unnest('{push,email,sms}'::text[]) c (name) left join public.notification_settings s
        on s.entity_id = me.entity_id and s.user_id is null and s.event is null and s.channel = c.name),
    'events', (select jsonb_agg(jsonb_build_object('key', e.key,
        'on', (select jsonb_object_agg(c.name, case when e.key = 'signin.failed_web'
            then (select o.wrong_password_email from public.entities o where o.id = me.entity_id)
            else coalesce(s.is_on, c.name = any (e.starts_on)) end)
          from unnest(e.channels) c (name) left join public.notification_settings s
            on s.entity_id = me.entity_id and s.user_id is null and s.event = e.key and s.channel = c.name),
        'wording', (select coalesce(jsonb_object_agg(t.channel, jsonb_build_object('title', t.title, 'body', t.body, 'dlt_id', t.dlt_id)), '{}')
          from public.message_templates t where t.entity_id = me.entity_id and t.event = e.key)) order by e.place)
      from app.message_events e where not e.for_rules and app.has_bought(me.entity_id, variadic e.modules)
        and (e.key <> 'uninstall.code' or app.has_bought(me.entity_id, 'monitoring')))
    || (select coalesce(jsonb_agg(jsonb_build_object('key', 'rule.' || r.number, 'name', r.name, 'is_new', r.worded_at is null, 'on', app.rule_channels(r),
        'wording', (select coalesce(jsonb_object_agg(t.channel, jsonb_build_object('title', t.title, 'body', t.body, 'dlt_id', t.dlt_id)), '{}')
          from public.message_templates t where t.entity_id = me.entity_id and t.event = 'rule.' || r.number)) order by r.sequence desc), '[]')
      from public.rules r where r.entity_id = me.entity_id and r.deleted_at is null and app.tells_someone(r)
        and app.has_bought(me.entity_id, 'monitoring')));
end $$;

create or replace function public.deliveries_page(page int) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  since constant timestamptz := now() - interval '7 days';
  -- Whoever may not see money isn't told that a budget is used up, here neither.
  hidden constant text[] := array(select e.key from app.message_events e where not app.has_bought(me.entity_id, variadic e.modules)
    or (e.key = 'project.over_budget' and not app.can('clients.view')));
  rules constant boolean := app.has_bought(me.entity_id, 'monitoring');
begin
  return jsonb_build_object(
    'found', (select count(*) from public.message_log l where l.entity_id = me.entity_id and l.happened_at > since
      and l.event <> all (hidden) and (rules or l.event not like 'rule.%')),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('at', l.happened_at, 'event', l.event,
        'name', (select r.name from public.rules r where r.entity_id = l.entity_id and 'rule.' || r.number = l.event), 'channel', l.channel,
        'to', coalesce((select app.full_name(u) from public.users u where u.id = l.user_id), l.sent_to), 'result', l.result,
        'reason', l.reason) order by l.happened_at desc, l.id), '[]')
      from (select * from public.message_log o where o.entity_id = me.entity_id and o.happened_at > since
          and o.event <> all (hidden) and (rules or o.event not like 'rule.%')
        order by o.happened_at desc, o.id limit 50 offset (greatest(page, 1) - 1) * 50) l));
end $$;

create or replace function public.notifications_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('company.manage');
begin
  return jsonb_build_object(
    'alerts', (select jsonb_agg(jsonb_build_object('type', r.type, 'send_to', r.send_to, 'delivery', r.delivery, 'is_on', r.is_on) order by t.place)
      from app.alert_types t, lateral app.alert_rule(me.entity_id, t.type) r where t.place is not null
        and app.has_bought(me.entity_id, variadic t.modules)),
    'may_change_alerts', app.can('rules.manage'),
    'work_push', app.has_bought(me.entity_id, 'work') and exists (select from unnest(app.work_push_events()) e where coalesce((select s.is_on from public.notification_settings s
      where s.entity_id = me.entity_id and s.user_id is null and s.event = e and s.channel = 'push'), true)));
end $$;

-- An alert about a task or a budget isn't shown to a company without Work.
drop policy alerts_read on public.alerts;
create policy alerts_read on public.alerts for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('alerts.view'))
    and type <> all ((select app.my_gone_alert_types())::text[])
    and person_id is distinct from (select app.my_user_id())
    and case when person_id is not null then person_id = any ((select app.my_person_ids())::uuid[])
      when pc_id is not null then pc_id = any ((select app.my_pc_ids())::uuid[])
      else (detail ->> 'project_id')::uuid = any ((select app.my_budget_project_ids())::uuid[])
        and (detail ->> 'by' = 'hours' or (select app.can('clients.view'))) end);
-- The same for the functions. Only those of a person can be about a task, and nobody without Work sees a budget.
create or replace view app.alerts_i_see as
  select a.* from public.alerts a where a.entity_id = (select app.my_entity_id()) and (select app.can('alerts.view'))
    and a.type <> all ((select app.my_gone_alert_types())::text[])
    and a.person_id = any ((select app.my_person_ids())::uuid[]) and a.person_id <> (select app.my_user_id())
  union all
  select a.* from public.alerts a where a.entity_id = (select app.my_entity_id()) and (select app.can('alerts.view'))
    and a.person_id is null and a.pc_id = any ((select app.my_pc_ids())::uuid[])
  union all
  select a.* from public.alerts a where a.entity_id = (select app.my_entity_id()) and (select app.can('alerts.view'))
    and a.person_id is null and a.pc_id is null
    and (a.detail ->> 'project_id')::uuid = any ((select app.my_budget_project_ids())::uuid[])
    and (a.detail ->> 'by' = 'hours' or (select app.can('clients.view')));
-- They are counted on every page from this index alone.
drop index public.alerts_state;
create index alerts_state on public.alerts (entity_id, state, fired_at desc) include (person_id, pc_id, type);

create or replace function public.alerts_page(tab text, page integer, open_alert uuid DEFAULT NULL::uuid) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  me constant public.users := app.need_right('alerts.view');
  on_a_page constant int := 50;
  skipped constant bigint := (greatest(coalesce(page, 1), 1)::bigint - 1) * on_a_page;
  opened public.alerts;
  -- Known before the lists are planned, because someone who sees everyone needs another plan than someone who sees ten people.
  people constant uuid[] := array_remove(app.my_person_ids(), me.id);
  pcs constant uuid[] := app.my_pc_ids();
  budgets constant uuid[] := app.my_budget_project_ids();
  sees_money constant boolean := app.can('clients.view');
  gone constant text[] := app.gone_alert_types(me.entity_id);
begin
  select a.* into opened from app.alerts_i_see a where a.id = open_alert;
  return (
    -- The same three parts as app.alerts_i_see.
    with seen as not materialized (
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id = any (people)
        and a.type <> all (gone)
      union all
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id is null and a.pc_id = any (pcs)
      union all
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id is null and a.pc_id is null
        and (a.detail ->> 'project_id')::uuid = any (budgets) and (a.detail ->> 'by' = 'hours' or sees_money)
    ),
    counted as materialized (select s.state, count(*) as many from seen s group by s.state),
    disputes as materialized (select d.* from app.disputes_i_see(me) d),
    shown as (select s.id, s.fired_at from seen s where tab = 'all' or s.state = tab order by s.fired_at desc, s.id limit on_a_page offset skipped)
    select jsonb_build_object(
      'counts', (select jsonb_build_object('new', coalesce(sum(c.many) filter (where c.state = 'new'), 0),
        'disputed', coalesce(sum(c.many) filter (where c.state = 'disputed'), 0), 'resolved', coalesce(sum(c.many) filter (where c.state = 'resolved'), 0),
        'all', coalesce(sum(c.many), 0), 'disputes', (select count(*) from disputes)) from counted c),
      'alerts', (select coalesce(jsonb_agg(app.alert_line(a) order by s.fired_at desc, s.id), '[]') from shown s join public.alerts a on a.id = s.id),
      'disputes', case when tab = 'disputes' then (
        select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'number', d.number, 'comment', d.comment, 'state', d.state,
            'who', app.full_name(u), 'type', a.type,
            'detail', case when a.type = 'rule' then jsonb_build_object('rule', a.detail -> 'rule') end) order by d.state = 'waiting' desc, d.created_at desc, d.id), '[]')
          from (select x.* from disputes x order by x.state = 'waiting' desc, x.created_at desc, x.id limit on_a_page offset skipped) d
          join public.alerts a on a.id = d.alert_id join public.users u on u.id = a.person_id) else '[]' end,
      'open', case when opened.id is not null then app.alert_line(opened) || jsonb_build_object(
        'number', (select u.user_number from public.users u where u.id = opened.person_id),
        -- The day of a night shift is the one on which it began.
        'day', coalesce(opened.day, app.day_of(opened.person_id, opened.pc_id, opened.fired_at)),
        'mode', app.mode_of(opened.person_id),
        'own_mode', (select u.mode_override is not null from public.users u where u.id = opened.person_id),
        'place', (select l.name || ' › ' || r.name from public.pcs p join public.locations l on l.id = p.location_id
          join public.areas r on r.id = p.area_id where p.id = opened.pc_id),
        'may_open_pc', opened.pc_id = any ((select app.my_pc_ids())::uuid[]) and app.can('pcs.view'),
        'send_to', (app.alert_rule(me.entity_id, opened.type)).send_to,
        'resolved_by', (select app.full_name(u) from public.users u where u.id = opened.resolved_by),
        'notes', (select coalesce(jsonb_agg(jsonb_build_object('by', app.full_name(u), 'at', n.value ->> 'at', 'text', n.value ->> 'text')
          order by n.ordinality), '[]') from jsonb_array_elements(opened.notes) with ordinality n
          join public.users u on u.entity_id = opened.entity_id and u.id = (n.value ->> 'by')::uuid)) end,
      'silences', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name), '[]')
        from public.alert_silences s join public.locations l on l.id = s.location_id
        where s.entity_id = me.entity_id and s.undone_at is null and s.day = app.today_at(l.id)
          and (l.id = me.home_location_id or l.id = any ((select app.my_location_ids())::uuid[]))),
      'home', (select jsonb_build_object('id', l.id, 'name', l.name) from public.locations l where l.id = me.home_location_id),
      'may_decide', app.can('alerts.decide')));
end $$;

create or replace function public.person_day(who text, on_day date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  mine constant uuid[] := app.my_person_ids();
  my_pcs constant uuid[] := case when app.can('pcs.view') then app.my_pc_ids() end;
  person public.users;
  frame record;
  zone text;
  hours tstzrange;
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  select * into person from public.users u
    where u.entity_id = customer and u.user_number = who and u.id = any (mine) and u.is_monitored;
  if person.id is null then
    return null;
  end if;
  frame := app.frame_of(customer, person.id, null, on_day);
  zone := frame.zone;
  hours := frame.hours;

  return (
    with pieces as materialized (select * from app.apps_of(customer, person.id, null, hours)),
    names as (select distinct p.kind, p.name from pieces p),
    verdicts as materialized (
      select j.* from app.judge_names(customer, frame.teams, (select array_agg(n.kind order by n.kind, n.name) from names n),
        (select array_agg(n.name order by n.kind, n.name) from names n)) j
    ),
    timed as materialized (select * from app.timed_minutes(customer, person.id, on_day, hours, zone, frame.teams)),
    slots as (
      select distinct on (k.slot) k.slot, k.kind from (
        select t.slot, t.kind, count(*) as minutes from timed t group by t.slot, t.kind) k
      order by k.slot, k.minutes desc,
        array_position(array['productive', 'neutral', 'unproductive', 'private', 'break', 'idle', 'locked'], k.kind)
    ),
    slot_pcs as (
      select distinct on (k.slot) k.slot, case when p.id = any (my_pcs) then p.number end as number from (
        select t.slot, t.pc_id, count(*) as minutes from timed t group by t.slot, t.pc_id) k
      join public.pcs p on p.id = k.pc_id
      order by k.slot, k.minutes desc, p.sequence
    ),
    places as (
      select p.name, p.kind = 'site' as site, v.verdict, p.detail, sum(p.seconds) as seconds
      from pieces p join verdicts v on v.kind = p.kind and v.name = p.name group by 1, 2, 3, 4
    ),
    apps as (
      select p.name, p.site, p.verdict, round(sum(p.seconds))::int as seconds,
        (array_agg(p.detail order by p.seconds desc, p.detail) filter (where p.detail is not null))[1] as detail
      from places p group by p.name, p.site, p.verdict
    ),
    listed as (select a.*, row_number() over (order by a.seconds desc, a.name) as place from apps a)
    select jsonb_build_object(
      'number', person.user_number, 'name', trim(person.first_name || ' ' || person.last_name), 'title', person.title,
      'mode', app.mode_of(person.id), 'own_mode', person.mode_override is not null,
      'location', (select l.name from public.locations l where l.id = person.home_location_id),
      'area', (select a.name from public.areas a where a.id = person.area_id),
      'teams', (select coalesce(jsonb_agg(t.name order by t.name), '[]') from public.team_members m
        join public.teams t on t.id = m.team_id where m.entity_id = customer and m.user_id = person.id),
      'time_zone', zone,
      'begins', app.minute_of((lower(hours) at time zone zone)::time), 'from_at', lower(hours), 'to_at', upper(hours),
      'private_limit', (select e.private_limit_minutes from public.entities e where e.id = customer),
      'day', (select app.day_figures(d) from public.daily_summaries d
        where d.entity_id = customer and d.person_id = person.id and d.day = on_day),
      'slots', (select coalesce(jsonb_agg(jsonb_build_object('minute', s.slot, 'kind', s.kind, 'pc', p.number)
        order by s.slot), '[]') from slots s left join slot_pcs p on p.slot = s.slot),
      'hours', (select coalesce(jsonb_agg(to_jsonb(h) order by h.hour), '[]') from (
        select t.hour, sum(t.keys) as keys, sum(t.clicks) as clicks from timed t
        group by t.hour having sum(t.keys + t.clicks) > 0) h),
      'apps', (select coalesce(jsonb_agg(to_jsonb(a) - 'place' order by a.place), '[]') from listed a where a.place <= 200),
      'more_apps', (select case when count(*) > 0 then jsonb_build_object('count', count(*), 'seconds', sum(a.seconds)) end
        from listed a where a.place > 200),
      'pcs', case when my_pcs is not null then (select coalesce(jsonb_agg(jsonb_build_object('number', p.number, 'windows_name', p.windows_name,
          'pc_use', p.pc_use, 'ownership', p.ownership, 'seat_state', p.seat_state, 'last_seen_at', p.last_seen_at)
        order by p.sequence), '[]') from app.pcs_of(person.id) p where p.id = any (my_pcs)) end,
      -- What they said they were doing while the PC was idle.
      'answers', (select coalesce(jsonb_agg(jsonb_build_object('from', i.started_at, 'to', i.ended_at, 'answer', i.answer, 'note', i.note)
          order by i.started_at, i.id), '[]')
        from public.idle_answers i where i.entity_id = customer and i.person_id = person.id and i.started_at >= lower(hours)
          and i.started_at < upper(hours)),
      -- As on the page of alerts: for those who read alerts, and nobody reads those about themselves.
      'alerts', case when app.can('alerts.view') and person.id <> app.my_user_id() then (
        -- Some alerts say themselves which day they are about. One about work until midnight is raised at 00:00 of the next.
        select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'type', a.type, 'rule', a.detail ->> 'rule') order by a.at, a.id), '[]')
        from (select x.*, greatest(least(x.fired_at, upper(hours) - interval '1 minute'), lower(hours)) as at
          from public.alerts x where x.entity_id = customer and x.person_id = person.id
            and x.type <> all ((select app.gone_alert_types(customer))::text[])
            and case when x.day is null then x.fired_at >= lower(hours) and x.fired_at < upper(hours) else x.day = on_day end
          order by x.fired_at, x.id limit 200) a) end,
      'week', (select jsonb_agg(jsonb_build_object('day', g.day, 'worked', d.worked_min, 'productive', d.productive_min)
          order by g.day)
        from (select today.day - n as day from (select app.day_of(person.id, null, now()) as day) today,
          generate_series(1, 7) n) g
        left join public.daily_summaries d on d.entity_id = customer and d.person_id = person.id and d.day = g.day
          and d.state <> 'no_data')));
end $$;

-- 6. Reports ----------------------------------------------------------------------------------------------------------------


create or replace function app.reports_of(me public.users) returns text[]
language plpgsql stable set search_path = '' as $$
declare
  role constant public.roles := app.role_of(me.id);
  works constant boolean := (app.work_person(me.id)).id is not null;
  monitors constant boolean := app.role_may(role, 'monitoring.view');
begin
  if me.status is distinct from 'active' or not app.role_may(role, 'reports.view') then
    return '{}';
  end if;
  return array(select r.name from (values
    (1, 'attendance', monitors),
    (2, 'worked', monitors),
    (3, 'productivity', monitors),
    (4, 'apps', monitors),
    (5, 'input', monitors),
    (6, 'alerts', app.role_may(role, 'alerts.view')),
    (7, 'tasktime', works),
    (8, 'recon', works and app.role_may(role, 'checks.view')),
    (9, 'timesheets', works),
    (10, 'estimates', works),
    (11, 'budgets', works and app.role_may(role, 'budgets.view')),
    (12, 'targets', monitors),
    (13, 'completion', works or (monitors and app.has_bought(me.entity_id, 'work'))),
    (14, 'prints', monitors),
    (15, 'usb', monitors),
    (16, 'live', app.role_may(role, 'audit.view') and app.has_bought(me.entity_id, 'monitoring')),
    (17, 'private', monitors),
    (18, 'pcs', monitors and app.role_may(role, 'pcs.view'))) r (place, name, opens)
    where r.opens order by r.place);
end $$;

create or replace function app.report_alerts(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with rights as materialized (
      select app.role_may(app.role_of(me.id), 'clients.view') as knows_rates, app.budget_project_ids(me) as projects
    ),
    mine as (
      select a.type, a.detail ->> 'rule' as rule, a.person_id, coalesce(p.location_id, u.home_location_id) as location_id, coalesce(p.area_id, u.area_id) as area_id,
        a.fired_at, coalesce(a.count, 1) as times
      from public.alerts a left join public.users u on u.id = a.person_id left join public.pcs p on p.id = a.pc_id, rights r
      where a.entity_id = me.entity_id and a.type <> all ((select app.gone_alert_types(me.entity_id))::text[])
        and a.fired_at > f.from_day::timestamptz - interval '1 day' and a.fired_at < f.to_day::timestamptz + interval '2 days'
        and coalesce(a.day, (a.fired_at at time zone coalesce(app.zone_of(a.person_id, a.pc_id), f.zone))::date) between f.from_day and f.to_day
        and case when a.person_id is not null then a.person_id = any (f.anywhere) and a.person_id <> me.id
          when f.narrowed and not (f.only_project and a.type = 'over_budget') then false
          when a.pc_id is not null then p.area_id = any (f.places) or (p.area_id is null and app.sees_all(me))
          else a.type = 'over_budget' and (a.detail ->> 'project_id')::uuid = any (r.projects)
            and (f.project_id is null or (a.detail ->> 'project_id')::uuid = f.project_id)
            and (r.knows_rates or a.detail ->> 'by' = 'hours') end
    ),
    found as materialized (
      select m.type, m.rule, m.person_id, m.location_id, m.area_id, sum(m.times) as times, max(m.fired_at) as latest,
        row_number() over (order by sum(m.times) desc, max(m.fired_at) desc, m.type, m.rule, m.person_id, m.area_id) as place
      from mine m where (f.location_id is null or m.location_id = f.location_id) and (f.area_id is null or m.area_id = f.area_id)
      group by m.type, m.rule, m.person_id, m.location_id, m.area_id
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('type', o.type, 'rule', o.rule, 'person', app.full_name(u), 'number', u.user_number, 'location', l.name,
        'area', a.name, 'times', o.times, 'latest', o.latest, 'zone', coalesce(l.time_zone, f.zone)) order by o.place), '[]')
      from found o left join public.users u on u.id = o.person_id left join public.locations l on l.id = o.location_id
      left join public.areas a on a.id = o.area_id where o.place > skip and o.place <= skip + most)));
end $$;

-- A report by email waits while its module is gone, so that it goes on when the module is back.
create or replace function app.job_report_schedules() returns text
language plpgsql volatile set search_path = '' as $$
declare
  due public.report_schedules;
  owner public.users;
  zone text;
  days daterange;
begin
  for due in select s.* from public.report_schedules s where s.next_at <= now() order by s.next_at, s.id limit 100 for update skip locked loop
    select u.* into owner from public.users u where u.id = due.owner_id;
    if not app.has_bought(due.entity_id, variadic app.report_modules(due.report)) then
      update public.report_schedules s set next_at = app.next_report_at(due.repeats, coalesce(app.zone_of(due.owner_id, null), 'Asia/Kolkata'), now())
        where s.id = due.id;
      continue;
    end if;
    if not due.report = any (app.reports_of(owner)) or not app.role_may(app.role_of(owner.id), 'reports.schedule') then
      perform app.write_audit(due.entity_id, null, 'Report schedule removed', 'report', due.id, app.schedule_details(due), null, due.report);
      delete from public.report_schedules s where s.id = due.id;
      continue;
    end if;
    zone := coalesce(app.zone_of(owner.id, null), 'Asia/Kolkata');
    days := app.report_period(due.repeats, (now() at time zone zone)::date);
    update public.report_schedules s set next_at = app.next_report_at(due.repeats, zone, now()), sent_to = greatest(s.sent_to, upper(days) - 1)
      where s.id = due.id;
    continue when due.sent_to >= upper(days) - 1 or (select e.status from public.entities e where e.id = due.entity_id) <> 'active';
    insert into public.export_jobs (id, entity_id, asked_by, report, format, filters, is_scheduled, schedule_id)
      values (gen_random_uuid(), due.entity_id, owner.id, due.report, due.format,
        jsonb_build_object('from', lower(days), 'to', upper(days) - 1), true, due.id);
  end loop;
  return null;
end $$;

create or replace function app.my_schedules(me public.users) returns setof public.report_schedules
language sql stable set search_path = '' as $$
  select s.* from public.report_schedules s where s.entity_id = me.entity_id
    and app.has_bought(me.entity_id, variadic app.report_modules(s.report)) and (s.owner_id = me.id or (select app.sees_all(me)));
$$;

create or replace function public.tasks_to_tag(person_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  whose public.users;
begin
  perform app.need_module(me, 'monitoring');
  whose := app.person_to_tag(me, tasks_to_tag.person_id);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title) order by t.place), '[]') from (
      select t.id, t.code, t.title, row_number() over (order by (t.status = 'done'), app.code_order(t.code)) as place
      from public.tasks t left join public.projects p on p.id = t.project_id
      where t.entity_id = me.entity_id and t.assignee_id = whose.id and t.archived_at is null and p.archived_at is null
        and (t.status <> 'done' or t.updated_at > now() - interval '30 days')
        and t.id in (select app.task_ids_seen_by(me.id))
      order by place limit 200) t);
end $$;

create or replace function public.untagged_confirm(person_id uuid, from_at timestamptz, to_at timestamptz, task_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  whose public.users;
  task public.tasks;
  times tstzmultirange;
  entry uuid;
begin
  perform app.need_module(me, 'monitoring');
  whose := app.person_to_tag(me, untagged_confirm.person_id);
  if whose.id = me.id then
    perform app.not_in_private(me.id);
  end if;
  perform app.need(from_at < to_at and to_at <= from_at + interval '1 day' and to_at <= now(), 'time');
  perform from public.projects p
    where p.id = (select t.project_id from public.tasks t where t.id = untagged_confirm.task_id and t.entity_id = me.entity_id)
    for share;
  select t.* into task from public.tasks t where t.id = untagged_confirm.task_id and t.entity_id = me.entity_id
    and t.id in (select app.task_ids_seen_by(me.id, t.id)) and t.id in (select app.task_ids_seen_by(whose.id, t.id)) for share;
  if task.id is null then
    raise exception 'not_found';
  elsif task.archived_at is not null
    or exists (select from public.projects p where p.id = task.project_id and p.archived_at is not null) then
    raise exception 'not_open';
  elsif task.assignee_id is distinct from whose.id and not app.edits_task(me, task) then
    raise exception 'not_yours';
  end if;
  perform from public.users u where u.id = whose.id for key share;
  perform pg_advisory_xact_lock(hashtextextended('timer ' || whose.id, 0));
  times := app.untagged_in(whose, tstzrange(from_at, to_at));
  -- A timer covers it by now, or someone else has tagged it.
  if isempty(times) then
    raise exception 'changed';
  end if;
  insert into public.timer_entries (entity_id, task_id, person_id, started_at, ended_at, state, stop_reason, confirmed_by)
    values (me.entity_id, task.id, whose.id, lower(times), upper(times), 'stopped', 'person', me.id) returning id into entry;
  insert into public.timer_segments (entity_id, timer_entry_id, from_at, to_at, kind)
    select me.entity_id, entry, lower(t), upper(t), 'work' from unnest(times) t;
  perform app.write_audit(me.entity_id, me.id, 'Untagged time added', 'task', task.id, null,
    jsonb_build_object('minutes', app.minutes_in(times)),
    app.task_name(task) || case when whose.id <> me.id then ', ' || app.full_name(whose) else '' end);
end $$;

create or replace function public.untagged_page(on_day date, page int, per_page int default 20) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  only_own constant boolean := not app.can('monitoring.view');
  tags_others constant boolean := app.can('timesheets.decide');
  tags_own constant boolean := (app.role_of(me.id)).base <> 'view_only';
  size constant int := least(greatest(per_page, 1), 100);
begin
  perform app.need_module(me, 'monitoring');
  if only_own and not app.sees_own_activity(me) then
    raise exception 'not_yours';
  end if;
  return (
    with people as materialized (
      select u as person, row_number() over (order by app.full_name(u), u.id) as place
      from app.whose_untagged(me) u
      where u.id = me.id or exists (select from public.daily_summaries d
        where d.entity_id = me.entity_id and d.person_id = u.id and d.day = on_day and d.worked_min >= 5)
    )
    select jsonb_build_object('found', (select count(*) from people), 'is_own', only_own,
      'lines', coalesce(jsonb_agg(jsonb_build_object('person_id', (p.person).id, 'who', app.full_name(p.person),
          'is_mine', (p.person).id = me.id, 'from', b.from_at, 'to', b.to_at, 'minutes', b.minutes,
          'apps', case when not only_own then b.apps end,
          'guess', (select jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title) from public.tasks t
            where t.id = b.guess and t.id in (select app.task_ids_seen_by(me.id, t.id))),
          'may_confirm', case when (p.person).id = me.id then tags_own else tags_others end) order by p.place, b.from_at), '[]'))
    from people p cross join lateral app.untagged_on(p.person, on_day) b
    where p.place > (greatest(page, 1) - 1) * size and p.place <= greatest(page, 1) * size);
end $$;

-- 7. Settings and lists -------------------------------------------------------------------------------------------------------

create function app.my_gone_reports() returns text[]
language sql stable security definer set search_path = '' as $$
  select app.gone_reports(app.my_entity_id());
$$;
alter policy report_schedules_read on public.report_schedules
  using (entity_id = (select app.my_entity_id()) and (select app.can('reports.schedule'))
    and (owner_id = (select app.my_user_id()) or (select app.sees_everyone()))
    and report <> all ((select app.my_gone_reports())::text[]));

create function app.default_modules(box text) returns text[]
language sql immutable set search_path = '' as $$
  select case
    when box in ('idle_after', 'discard_idle', 'rounding', 'private_limit') then '{monitoring}'::text[]
    when box in ('timer_safety', 'self_report', 'day_report') then '{work}'
    -- A timer that waits while the PC is idle, and the check of tasks against activity.
    when box in ('timer_pause', 'check_on', 'check_long', 'check_short') then '{monitoring,work}'
    else '{}' end;
$$;

create or replace function public.defaults_save(changes jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('company.manage');
  box text;
  was jsonb;
  now_is jsonb;
begin
  if jsonb_typeof(changes) is distinct from 'object' then
    raise exception 'invalid';
  end if;
  perform from public.entities c where c.id = me.entity_id for no key update;
  was := public.company_defaults();
  now_is := was || changes;
  for box in select jsonb_object_keys(changes) loop
    if not was ? box or not app.has_bought(me.entity_id, variadic app.default_modules(box)) then
      raise exception 'invalid: %', box;
    end if;
  end loop;
  perform app.number_between(now_is, 'idle_after', 1, 60);
  perform app.number_between(now_is, 'private_limit', 10, 240);
  perform app.number_between(now_is, 'timer_safety', 1, 24);
  perform app.number_between(now_is, 'check_long', 1, 120);
  perform app.number_between(now_is, 'check_short', 1, 60);
  if app.number_between(now_is, 'rounding', 0, 15) not in (0, 5, 10, 15) then
    raise exception 'invalid: rounding';
  end if;
  foreach box in array '{discard_idle,timer_pause,check_on,self_report,day_report}'::text[] loop
    if jsonb_typeof(now_is -> box) <> 'boolean' then
      raise exception 'invalid: %', box;
    end if;
  end loop;
  if coalesce(now_is ->> 'reporting_chain', '') not in ('whole', 'direct') then
    raise exception 'invalid: reporting_chain';
  end if;
  if now_is = was then
    return;
  end if;

  update public.entities c set idle_after_minutes = (now_is ->> 'idle_after')::int,
    private_limit_minutes = (now_is ->> 'private_limit')::int, reporting_chain = now_is ->> 'reporting_chain',
    timer_idle_pause = (now_is ->> 'timer_pause')::boolean, timer_safety_hours = (now_is ->> 'timer_safety')::int,
    task_check_on = (now_is ->> 'check_on')::boolean, check_long_minutes = (now_is ->> 'check_long')::int,
    check_short_minutes = (now_is ->> 'check_short')::int, self_report_on = (now_is ->> 'self_report')::boolean,
    day_report_on = (now_is ->> 'day_report')::boolean
    where c.id = me.entity_id;
  if (now_is -> 'discard_idle', now_is -> 'rounding') is distinct from (was -> 'discard_idle', was -> 'rounding') then
    insert into public.time_rules (entity_id, discard_idle, rounding_minutes)
      values (me.entity_id, (now_is ->> 'discard_idle')::boolean, (now_is ->> 'rounding')::int);
    -- Today is worked out again. A day that was over keeps the rule it had, so one too many does no harm.
    insert into app.days_to_sum (entity_id, person_id, pc_id, day)
      select d.entity_id, d.person_id, d.pc_id, d.day from public.daily_summaries d
      where d.entity_id = me.entity_id and d.day >= (now() at time zone 'UTC')::date - 1;
  end if;
  for box in select jsonb_object_keys(changes) loop
    if was -> box <> now_is -> box then
      perform app.write_audit(me.entity_id, me.id, 'Setting changed', 'company', me.entity_id,
        app.default_in_words(box, was ->> box), app.default_in_words(box, now_is ->> box));
    end if;
  end loop;
end $$;

create or replace function public.checklist() returns jsonb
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
      ('profile', exists (select from public.productivity_items i where i.entity_id = e.id)),
      ('program', exists (select from public.pcs p where p.entity_id = e.id))) steps (step, done)
    where e.id = me.entity_id and (step not in ('profile', 'program') or app.has_bought(e.id, 'monitoring')));
end $$;

create or replace function public.checklist_tick(step text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
begin
  if coalesce(step, '') not in ('locations', 'areas', 'teams', 'users', 'profile', 'program')
    or (step in ('profile', 'program') and not app.has_bought(me.entity_id, 'monitoring')) then
    raise exception 'invalid';
  end if;
  update public.entities e set checklist_ticked = e.checklist_ticked || step
    where e.id = me.entity_id and step <> all (e.checklist_ticked);
  if found then
    perform app.write_audit(me.entity_id, me.id, 'Checklist step ticked', 'entity', me.entity_id, null, null, step);
  end if;
end $$;

create or replace function public.places_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.view');
  areas_seen constant uuid[] := app.my_area_ids();
  people_seen constant uuid[] := app.my_person_ids();
  pcs_seen constant uuid[] := case when app.has_bought(me.entity_id, 'monitoring') then app.my_pc_ids() else '{}' end;
begin
  return (
    with here as (
      select a.id, a.location_id, a.name,
        (select count(*) from public.pcs p where p.entity_id = me.entity_id and p.location_id = a.location_id
          and p.area_id = a.id and p.id = any (pcs_seen)) as pcs,
        (select count(*) from public.users u where u.entity_id = me.entity_id and u.home_location_id = a.location_id
          and u.area_id = a.id and u.status <> 'deactivated' and u.id = any (people_seen)) as people
      from public.areas a where a.entity_id = me.entity_id and a.id = any (areas_seen)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id, 'name', l.name, 'short_name', l.short_name, 'code', l.code, 'city', l.city, 'address', l.address,
      'phone', l.phone, 'time_zone', l.time_zone, 'pcs', inside.pcs, 'people', inside.people, 'areas', inside.areas)
      order by l.created_at, l.name), '[]')
    from public.locations l
    cross join lateral (
      select sum(h.pcs) as pcs, sum(h.people) as people, jsonb_agg(
        jsonb_build_object('id', h.id, 'name', h.name, 'pcs', h.pcs, 'people', h.people) order by lower(h.name)) as areas
      from here h where h.location_id = l.id) inside
    where l.entity_id = me.entity_id and l.is_active and inside.areas is not null);
end $$;

create or replace function public.alert_rules_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.view');
begin
  return jsonb_build_object('may_change', app.can('rules.manage'),
    'private_limit', (select e.private_limit_minutes from public.entities e where e.id = me.entity_id),
    'rules', (select jsonb_agg(jsonb_build_object('type', r.type, 'is_on', r.is_on, 'send_to', r.send_to, 'delivery', r.delivery,
        'limit', r.limit_value, 'lowest', t.lowest, 'highest', t.highest) order by t.place)
      from app.alert_types t, lateral app.alert_rule(me.entity_id, t.type) r where t.place is not null
        and app.has_bought(me.entity_id, variadic t.modules)));
end $$;

create or replace function public.alert_rule_save(type text, changes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me constant public.users := app.need_right('rules.manage');
  start constant app.alert_types := (select t from app.alert_types t where t.type = type and t.place is not null
    and app.has_bought(me.entity_id, variadic t.modules));
  rule public.alert_rules;
  was jsonb;
  now_is jsonb;
  box text;
begin
  if start.type is null then
    raise exception 'not_found';
  end if;
  if jsonb_typeof(changes) is distinct from 'object' then
    raise exception 'invalid';
  end if;
  perform from public.entities e where e.id = me.entity_id for no key update;
  rule := app.alert_rule(me.entity_id, type);
  was := jsonb_strip_nulls(jsonb_build_object('limit', rule.limit_value, 'send_to', rule.send_to, 'delivery', rule.delivery));
  now_is := was || changes;
  for box in select jsonb_object_keys(changes) loop
    perform app.need(was ? box, box);
  end loop;
  if start.lowest is not null then
    perform app.number_between(now_is, 'limit', start.lowest, start.highest);
  end if;
  perform app.need(jsonb_typeof(now_is -> 'send_to') = 'array' and now_is -> 'send_to' <> '[]'
    and now_is -> 'send_to' <@ '["manager", "admin", "super_admin"]', 'send_to');
  perform app.need(now_is ->> 'delivery' in ('instant', 'digest'), 'delivery');
  now_is := now_is || jsonb_build_object('send_to', (select jsonb_agg(r order by n) from unnest('{manager,admin,super_admin}'::text[]) with ordinality v (r, n)
    where now_is -> 'send_to' ? r));
  if now_is = was || jsonb_build_object('send_to', (select jsonb_agg(r order by n) from unnest('{manager,admin,super_admin}'::text[])
    with ordinality v (r, n) where was -> 'send_to' ? r)) then
    return;
  end if;
  if type = 'over_estimate' then
    update public.entities e set over_estimate_percent = (now_is ->> 'limit')::int where e.id = me.entity_id;
  end if;
  insert into public.alert_rules as r (entity_id, type, is_on, send_to, delivery, limit_value)
    values (me.entity_id, type, rule.is_on, array(select jsonb_array_elements_text(now_is -> 'send_to')), now_is ->> 'delivery',
      case when type <> 'over_estimate' then (now_is ->> 'limit')::int end)
    on conflict on constraint alert_rules_entity_id_type_key do update
      set send_to = excluded.send_to, delivery = excluded.delivery, limit_value = excluded.limit_value;
  perform app.write_audit(me.entity_id, me.id, 'Alert rule changed', 'alert_rule', null,
    (select jsonb_object_agg(e.key, e.value) from jsonb_each(was) e where e.value <> now_is -> e.key),
    (select jsonb_object_agg(e.key, e.value) from jsonb_each(now_is) e where e.value <> was -> e.key), start.name);
end $$;

create or replace function public.alert_rule_switch(type text, is_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me constant public.users := app.need_right('rules.manage');
  rule public.alert_rules;
begin
  if not exists (select from app.alert_types t where t.type = type and t.place is not null
    and app.has_bought(me.entity_id, variadic t.modules)) then
    raise exception 'not_found';
  end if;
  perform app.need(is_on is not null, 'is_on');
  rule := app.alert_rule(me.entity_id, type);
  if rule.is_on = is_on then
    return;
  end if;
  insert into public.alert_rules as r (entity_id, type, is_on, send_to, delivery)
    values (me.entity_id, type, is_on, rule.send_to, rule.delivery)
    on conflict on constraint alert_rules_entity_id_type_key do update set is_on = excluded.is_on;
  perform app.write_audit(me.entity_id, me.id, 'Alert rule changed', 'alert_rule', null, jsonb_build_object('on', not is_on),
    jsonb_build_object('on', is_on), type);
end $$;

-- The part of a target that is about tasks rests without Work.
create or replace function public.targets_page(page int default 1, goals_page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('monitoring.view');
  mine constant uuid[] := app.my_person_ids();
  today constant date := app.my_day(me);
  monday constant date := date_trunc('week', today)::date - 7;
  edits constant boolean := app.may_set_targets();
  people constant uuid[] := case when edits then app.target_people(me) else '{}' end;
  teams constant uuid[] := case when edits then app.target_teams(me) else '{}' end;
  works constant boolean := app.has_bought(me.entity_id, 'work');
  roles constant boolean := works and edits and app.sees_everyone();
begin
  return (
    with expected as materialized (
      select u.id, app.full_name(u) as name, u.user_number, u.title, x.*,
        row_number() over (order by lower(app.full_name(u)), u.user_number) as place
      from app.hours_expected(me.entity_id, mine, today) x join public.users u on u.id = x.person_id
      where u.is_monitored and u.status <> 'deactivated'
    ),
    goals as materialized (
      select g.*, row_number() over (order by array_position(array['team', 'role', 'person'], g.level), lower(g.who), g.target_id) as place
      from app.goals_in(me.entity_id, mine, today, today) g where works
    )
    select jsonb_build_object('may_edit', edits, 'week', monday, 'month', today, 'found', (select count(*) from expected),
      'goals_found', (select count(*) from goals),
      -- The same for everyone, or nothing.
      'worked_target', (select case when count(distinct coalesce(e.worked_min, 0)) = 1 then max(e.worked_min) end from expected e),
      'productive_target', (select case when count(distinct coalesce(e.productive_min, 0)) = 1 then max(e.productive_min) end from expected e),
      'hours', (select coalesce(jsonb_agg(jsonb_build_object('number', e.user_number, 'name', e.name, 'title', e.title,
          'worked', d.worked, 'productive', d.productive, 'worked_target', e.worked_min, 'productive_target', e.productive_min,
          'for', e.level, 'who', e.source_id) order by e.place), '[]')
        from expected e left join lateral (select sum(s.worked_min) as worked, sum(s.productive_min) as productive
          from public.daily_summaries s where s.entity_id = me.entity_id and s.person_id = e.id and s.day between monday and monday + 6
            and s.state <> 'no_data') d on true
        where e.place > (greatest(page, 1)::bigint - 1) * 50 and e.place <= greatest(page, 1)::bigint * 50),
      'goals', (select coalesce(jsonb_agg(jsonb_build_object('id', g.target_id, 'level', g.level, 'for', g.level,
          'who', g.who, 'key', case when g.level = 'role' then g.who else g.source_id::text end, 'words', g.words,
          'on_time', g.on_time, 'late', g.late, 'missed', g.missed, 'status', g.status) order by g.place), '[]')
        from goals g where g.place > (greatest(goals_page, 1)::bigint - 1) * 50 and g.place <= greatest(goals_page, 1)::bigint * 50),
      'choices', case when edits then jsonb_build_object(
        'person', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u)) order by lower(app.full_name(u)), u.user_number), '[]')
          from public.users u where u.id = any (people)),
        'team', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name)), '[]')
          from public.teams t where t.id = any (teams)),
        'role', (select coalesce(jsonb_agg(jsonb_build_object('id', r.title, 'name', r.title) order by lower(r.title)), '[]') from (
          select min(trim(u.title)) as title from public.users u where roles and u.entity_id = me.entity_id and u.status <> 'deactivated'
            and trim(u.title) <> '' group by lower(trim(u.title))) r)) end,
      -- What each of them has now, to start the boxes with.
      'now', (select coalesce(jsonb_agg(jsonb_build_object('for', t.level, 'who', coalesce(t.person_id::text, t.team_id::text, lower(t.job_title)))
          || app.target_facts(t) || case when works then '{}' else '{"tasks": null}'::jsonb end), '[]') from app.targets_on(me.entity_id, today) t
        where app.target_facts(t) is not null and case t.level when 'person' then t.person_id = any (people)
          when 'team' then t.team_id = any (teams) else roles end)));
end $$;

create or replace function public.target_save(typed jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.users;
  made public.targets;
  was public.targets;
  goal record;
  called text;
begin
  select u.* into me from public.users u where u.id = app.my_user_id();
  if me.id is null then
    raise exception 'forbidden';
  elsif not app.may_set_targets() then
    raise exception 'not_yours';
  end if;
  made.entity_id := me.entity_id;
  made.level := typed ->> 'for';
  perform app.need(made.level in ('person', 'team', 'role'), 'for');
  if made.level = 'person' then
    made.person_id := app.typed_id('who', typed ->> 'who');
    perform app.need(made.person_id = any (app.target_people(me)), 'who');
    called := (select app.full_name(u) from public.users u where u.id = made.person_id);
  elsif made.level = 'team' then
    made.team_id := app.typed_id('who', typed ->> 'who');
    perform app.need(made.team_id = any (app.target_teams(me)), 'who');
    called := (select t.name from public.teams t where t.id = made.team_id);
  else
    perform app.need(app.sees_everyone(), 'who');
    made.job_title := (select min(trim(u.title)) from public.users u where u.entity_id = me.entity_id and u.status <> 'deactivated'
      and lower(trim(u.title)) = lower(trim(typed ->> 'who')) and trim(u.title) <> '');
    perform app.need(made.job_title is not null, 'who');
    called := made.job_title;
  end if;
  made.worked_min := round(app.typed_number('worked', typed ->> 'worked', 2, 168) * 60);
  made.productive_min := round(app.typed_number('productive', typed ->> 'productive', 2, 168) * 60);
  perform app.need(coalesce(made.worked_min > 0, true) and (made.level <> 'role' or made.worked_min is null), 'worked');
  perform app.need(coalesce(made.productive_min > 0, true) and coalesce(made.productive_min <= made.worked_min, true)
    and (made.level <> 'role' or made.productive_min is null), 'productive');
  if not app.has_bought(me.entity_id, 'work') then
    perform app.need(made.level <> 'role', 'for');
    perform app.need(trim(coalesce(typed ->> 'tasks', '')) = '', 'tasks');
  end if;
  goal := app.typed_goal(me.entity_id, typed ->> 'tasks');
  made.task_words := goal.words;
  made.task_count := goal.how_many;
  made.task_kind := goal.kind;
  made.task_day := goal.by_day;
  made.starts_on := app.my_day(me);

  perform pg_advisory_xact_lock(hashtextextended('targets ' || me.entity_id, 0));
  select t.* into was from app.targets_on(me.entity_id, made.starts_on) t where t.level = made.level
    and coalesce(t.person_id, t.team_id) is not distinct from coalesce(made.person_id, made.team_id)
    and lower(t.job_title) is not distinct from lower(made.job_title);
  if not app.has_bought(me.entity_id, 'work') then
    made.task_words := was.task_words;
    made.task_count := was.task_count;
    made.task_kind := was.task_kind;
    made.task_day := was.task_day;
  end if;
  -- Two places a day ahead or behind each other must not put a change before the one that it follows.
  made.starts_on := greatest(made.starts_on, was.starts_on);
  if app.target_facts(was) is not distinct from app.target_facts(made) then
    return;
  end if;
  delete from public.targets t where t.id = was.id and t.starts_on = made.starts_on;
  insert into public.targets (entity_id, level, person_id, team_id, job_title, worked_min, productive_min, task_words, task_count,
      task_kind, task_day, starts_on, created_by)
    values (made.entity_id, made.level, made.person_id, made.team_id, made.job_title, made.worked_min, made.productive_min,
      made.task_words, made.task_count, made.task_kind, made.task_day, made.starts_on, me.id);
  perform app.write_audit(me.entity_id, me.id, 'Target changed', made.level, coalesce(made.person_id, made.team_id, me.entity_id),
    app.target_facts(was), coalesce(app.target_facts(made), jsonb_build_object('worked_hours', null, 'productive_hours', null, 'tasks', null)), called);
end $$;

-- It opens screenshots, recordings and live view.
create or replace function public.support_access_open() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  company public.entities;
begin
  if not app.can('subscription.manage') or not app.has_bought(app.my_entity_id(), 'monitoring') then
    raise exception 'forbidden';
  end if;
  company := app.held_customer(app.my_entity_id());
  if (app.open_support_access(company.id)).id is null then
    insert into public.support_access (entity_id, opened_by) values (company.id, app.my_user_id());
    perform app.write_audit(company.id, app.my_user_id(), 'Support access', 'entity', company.id, null, null,
      'Switched on for 24 hours');
  end if;
end $$;

create or replace function public.scope_preview(items jsonb, only_monitored boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right(case when only_monitored then 'rules.manage' else 'masters.manage' end);
  picked constant public.scope_items[] := app.typed_scope(me.entity_id, items);
  people constant uuid[] := app.scope_people(me.entity_id, picked, only_monitored);
begin
  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u),
        'location', l.name, 'mode', case when u.is_monitored and app.has_bought(me.entity_id, 'monitoring') then app.mode_of(u.id) end) order by u.first_name, u.last_name)
      from public.users u join public.locations l on l.id = u.home_location_id where u.id = any (people)), '[]'),
    'pcs', case when app.has_bought(me.entity_id, 'monitoring') then
      (select count(*) from app.scope_pcs(me.entity_id, picked, people)) end);
end $$;

-- A Work login that sleeps takes no seat.
create or replace function public.user_reactivate(person uuid, new_area uuid default null) returns void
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
  if back.has_work_login and app.has_bought(me.entity_id, 'work') and not app.work_seat_free(me.entity_id) then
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

create or replace function public.subscription() returns jsonb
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
    'pcs_waiting', (select count(*) from public.pcs p where p.entity_id = customer and p.seat_state = 'waiting'
      and app.has_bought(customer, 'monitoring')),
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

create or replace function public.fields_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.view');
  seen constant uuid[] := array(select app.project_ids_seen_by(me.id));
begin
  perform app.need_module(me, 'work');
  return jsonb_build_object('may_edit', app.can('masters.manage'),
    'fields', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'kind', f.kind, 'choices', f.choices,
        'is_everywhere', f.project_ids is null,
        'projects', (select coalesce(jsonb_agg(p.code order by app.code_order(p.code) collate "C"), '[]')
          from public.projects p where p.entity_id = me.entity_id and p.id = any (f.project_ids) and p.id = any (seen)),
        'other_projects', (select count(*) from unnest(f.project_ids) one (id) where one.id <> all (seen)),
        'tasks', (select count(*) from public.custom_values v where v.entity_id = me.entity_id and v.field_id = f.id))
        order by f.created_at, f.id), '[]')
      from public.custom_fields f where f.entity_id = me.entity_id),
    'types', (select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'is_fixed', t.is_fixed) order by t.place)
      from public.task_types t where t.entity_id = me.entity_id),
    'skills', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.created_at, s.id), '[]')
      from public.skills s where s.entity_id = me.entity_id),
    'company', (select e.short_name from public.entities e where e.id = me.entity_id));
end $$;

create or replace function public.field_save(field_id uuid, typed jsonb, is_new boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  was public.custom_fields;
  now_is public.custom_fields;
  codes text[];
  unseen uuid[];
begin
  perform app.need_module(me, 'work');
  perform app.need(field_save.field_id is not null, 'id');
  -- Held against someone who fills it in now, because a choice in use stays.
  select f.* into was from public.custom_fields f where f.id = field_save.field_id and f.entity_id = me.entity_id for update;
  if was.id is null and not is_new then
    raise exception 'not_found';
  end if;
  now_is := was;
  now_is.name := app.typed('name', typed ->> 'name', 1, 60);
  if was.id is null then
    now_is.kind := typed ->> 'kind';
    perform app.need(coalesce(now_is.kind in ('text', 'number', 'date', 'choice'), false), 'kind');
  end if;
  now_is.choices := '{}';
  if now_is.kind = 'choice' then
    perform app.need(jsonb_typeof(typed -> 'choices') = 'array' and jsonb_array_length(typed -> 'choices') between 1 and 100, 'choices');
    now_is.choices := array(
      select app.typed('choices', one, 1, 100) from jsonb_array_elements_text(typed -> 'choices') with ordinality c (one, place)
      order by place);
    perform app.need((select count(distinct lower(c)) = count(*) from unnest(now_is.choices) c), 'choices');
  end if;
  if exists (select from public.custom_values v
      where v.entity_id = me.entity_id and v.field_id = was.id and was.kind = 'choice'
        and v.value = any (was.choices) and v.value <> all (now_is.choices)) then
    raise exception 'in_use: choices';
  end if;
  -- Nothing stands for all projects, and a list for those with these codes.
  now_is.project_ids := null;
  if coalesce(jsonb_typeof(typed -> 'projects'), 'null') <> 'null' then
    perform app.need(jsonb_typeof(typed -> 'projects') = 'array', 'projects');
    codes := array(select distinct upper(trim(c)) from jsonb_array_elements_text(typed -> 'projects') c);
    now_is.project_ids := array(
      select p.id from public.projects p where p.entity_id = me.entity_id and p.code = any (codes) order by p.id);
    perform app.need(cardinality(now_is.project_ids) = cardinality(codes), 'projects');
    -- The form names those that the caller doesn't see only by their number, so they stay.
    unseen := array(select one from unnest(was.project_ids) one where one not in (select app.project_ids_seen_by(me.id)));
    -- One whose last project was deleted may stay without any.
    perform app.need(cardinality(codes) > 0 or cardinality(unseen) > 0 or coalesce(cardinality(was.project_ids) = 0, false),
      'projects');
    now_is.project_ids := array(select distinct one from unnest(now_is.project_ids || unseen) one order by one);
  end if;

  if was.id is null then
    if (select count(*) from public.custom_fields f where f.entity_id = me.entity_id) >= 50 then
      raise exception 'limit_reached';
    end if;
    insert into public.custom_fields (id, entity_id, name, kind, choices, project_ids)
      values (field_save.field_id, me.entity_id, now_is.name, now_is.kind, now_is.choices, now_is.project_ids)
      returning * into now_is;
  elsif was is distinct from now_is then
    update public.custom_fields f set name = now_is.name, choices = now_is.choices, project_ids = now_is.project_ids
      where f.id = was.id;
  else
    return;
  end if;
  perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Field added' else 'Field changed' end, 'field',
    now_is.id, case when was.id is not null then app.field_details(was) end, app.field_details(now_is), now_is.name);
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

create or replace function public.field_remove(field_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  gone public.custom_fields;
begin
  perform app.need_module(me, 'work');
  delete from public.custom_fields f where f.id = field_remove.field_id and f.entity_id = me.entity_id returning f.* into gone;
  if gone.id is null then
    raise exception 'not_found';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Field removed', 'field', gone.id, app.field_details(gone), null, gone.name);
exception when foreign_key_violation then
  raise exception 'in_use';
end $$;

create or replace function public.task_type_save(type_id uuid, name text, is_new boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  called constant text := app.typed('name', name, 1, 30);
  was public.task_types;
begin
  perform app.need_module(me, 'work');
  perform app.need(task_type_save.type_id is not null, 'id');
  select t.* into was from public.task_types t where t.id = task_type_save.type_id and t.entity_id = me.entity_id for no key update;
  if was.id is null and not is_new then
    raise exception 'not_found';
  end if;
  if was.is_fixed then
    raise exception 'fixed';
  end if;
  if was.id is null then
    if (select count(*) from public.task_types t where t.entity_id = me.entity_id) >= 50 then
      raise exception 'limit_reached';
    end if;
    insert into public.task_types (id, entity_id, name, place)
      values (task_type_save.type_id, me.entity_id, called,
        1 + (select max(t.place) from public.task_types t where t.entity_id = me.entity_id));
  elsif was.name <> called then
    update public.task_types t set name = called where t.id = was.id;
  else
    return;
  end if;
  perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Task type added' else 'Task type changed' end,
    'task_type', task_type_save.type_id, case when was.id is not null then jsonb_build_object('name', was.name) end,
    jsonb_build_object('name', called), called);
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

create or replace function public.task_type_remove(type_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  gone public.task_types;
begin
  perform app.need_module(me, 'work');
  select t.* into gone from public.task_types t where t.id = task_type_remove.type_id and t.entity_id = me.entity_id for update;
  if gone.id is null then
    raise exception 'not_found';
  end if;
  if gone.is_fixed then
    raise exception 'fixed';
  end if;
  if exists (select from public.templates t, jsonb_array_elements(t.boards) b, jsonb_array_elements(b -> 'tasks') k
      where t.entity_id = me.entity_id and k ->> 'type_id' = gone.id::text) then
    raise exception 'in_use';
  end if;
  delete from public.task_types t where t.id = gone.id;
  perform app.write_audit(me.entity_id, me.id, 'Task type removed', 'task_type', gone.id,
    jsonb_build_object('name', gone.name), null, gone.name);
exception when foreign_key_violation then
  raise exception 'in_use';
end $$;

create or replace function public.skill_save(skill_id uuid, name text, is_new boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  called constant text := app.typed('name', name, 1, 60);
  was public.skills;
begin
  perform app.need_module(me, 'work');
  perform app.need(skill_save.skill_id is not null, 'id');
  select s.* into was from public.skills s where s.id = skill_save.skill_id and s.entity_id = me.entity_id for no key update;
  if was.id is null and not is_new then
    raise exception 'not_found';
  end if;
  if was.id is null then
    if (select count(*) from public.skills s where s.entity_id = me.entity_id) >= 200 then
      raise exception 'limit_reached';
    end if;
    insert into public.skills (id, entity_id, name) values (skill_save.skill_id, me.entity_id, called);
  elsif was.name <> called then
    update public.skills s set name = called where s.id = was.id;
  else
    return;
  end if;
  perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Skill added' else 'Skill changed' end, 'skill',
    skill_save.skill_id, case when was.id is not null then jsonb_build_object('name', was.name) end,
    jsonb_build_object('name', called), called);
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

create or replace function public.skill_remove(skill_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  gone text;
begin
  perform app.need_module(me, 'work');
  delete from public.skills s where s.id = skill_remove.skill_id and s.entity_id = me.entity_id returning s.name into gone;
  if gone is null then
    raise exception 'not_found';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Skill removed', 'skill', skill_remove.skill_id, jsonb_build_object('name', gone),
    null, gone);
end $$;

create or replace function public.work_push_save(is_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('company.manage');
begin
  perform app.need_module(me, 'work');
  perform app.need(is_on is not null, 'is_on');
  if array(select app.set_message_switch(me.entity_id, null, e, 'push', is_on) from unnest(app.work_push_events()) e) && '{t}' then
    perform app.write_audit(me.entity_id, me.id, 'Channel switched', 'message', null, null, null,
      'Push about tasks' || case when is_on then ' on' else ' off' end);
  end if;
end $$;

-- A person's own alerts, and what an assistant is offered.
create or replace function public.my_alerts(page int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  on_a_page constant int := 50;
begin
  if not coalesce(app.has_my_day(me), false) then
    raise exception 'forbidden';
  end if;
  return (
    with mine as materialized (select a.* from public.alerts a where a.entity_id = app.my_entity_id() and a.person_id = me
      and app.is_told(a.type) and a.type <> all ((select app.my_gone_alert_types())::text[]))
    select jsonb_build_object('found', (select count(*) from mine), 'alerts', (
      select coalesce(jsonb_agg((app.alert_facts(m) - 'who') || jsonb_build_object('id', m.id, 'state', m.state, 'dispute', (
          select jsonb_build_object('comment', d.comment, 'state', d.state) from public.alert_disputes d
          where d.entity_id = m.entity_id and d.alert_id = m.id)) order by m.fired_at desc, m.id), '[]')
      from (select * from mine order by fired_at desc, id limit on_a_page offset (greatest(coalesce(page, 1), 1)::bigint - 1) * on_a_page) m)));
end $$;

create or replace function public.alert_counts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
begin
  return jsonb_build_object(
    'new', case when app.can('alerts.view') then (select count(*) from app.alerts_i_see a where a.state = 'new') end,
    'mine', case when app.has_my_day(me) then (select count(*) from public.alerts a
      where a.entity_id = app.my_entity_id() and a.person_id = me and a.state = 'new' and app.is_told(a.type)
        and a.type <> all ((select app.my_gone_alert_types())::text[])) end);
end $$;

create or replace function app.open_dispute(person public.users, alert uuid, comment text) returns void
language plpgsql set search_path = '' as $$
declare
  about public.alerts;
  said constant text := app.typed('comment', comment, 1, 500);
  approver uuid;
begin
  if not coalesce(app.has_my_day(person.id), false) then
    raise exception 'forbidden';
  end if;
  select a.* into about from public.alerts a where a.entity_id = person.entity_id and a.id = alert and a.person_id = person.id and app.is_told(a.type)
      and app.has_bought(person.entity_id, variadic (select t.modules from app.alert_types t where t.type = a.type))
    for no key update;
  if about.id is null then
    raise exception 'not_found';
  end if;
  insert into public.alert_disputes (entity_id, sequence, alert_id, comment)
    select person.entity_id, app.next_number(person.entity_id, 'dispute'), about.id, said
    where not exists (select from public.alert_disputes d where d.entity_id = person.entity_id and d.alert_id = about.id);
  if not found then
    raise exception 'already_added';
  end if;
  update public.alerts a set state = 'disputed', resolved_by = null, resolved_at = null where a.id = about.id;
  perform app.write_audit(person.entity_id, person.id, 'Alert disputed', 'alert', about.id, null, null,
    (select t.name from app.alert_types t where t.type = about.type));
  foreach approver in array app.dispute_approvers(person.id) loop
    perform app.notify(approver, 'dispute_opened', app.alert_facts(about) || jsonb_build_object('comment', said), '/mon-alerts?tab=disputes', true);
  end loop;
end $$;

create or replace function public.ai_use(key text, tool text, asked jsonb) returns jsonb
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
    -- Only asks whether the key works, what this company calls things and which modules it has bought.
    return jsonb_build_object('words', app.words_of(link.entity_id), 'modules', jsonb_build_object(
      'monitoring', app.has_bought(link.entity_id, 'monitoring'), 'work', app.has_bought(link.entity_id, 'work')));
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

-- What was made before a module went.
create or replace function public.export_open(id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.users;
  made public.export_jobs;
  opens boolean;
begin
  select u.* into me from public.users u where u.id = app.my_user_id();
  select j.* into made from public.export_jobs j where j.id = export_open.id and j.entity_id = me.entity_id and j.kind <> 'all_data'
    and (j.asked_by = me.id or me.id = any (j.readers));
  opens := made.state = 'ready' and made.ends_at > now() and made.report <> all (app.gone_reports(me.entity_id)) and case
    when made.kind = 'media' then app.may_open_media(me, made.filters)
    else me.id = any (made.readers) or made.report = any (app.reports_of(me)) end;
  return case when opens or made.kind = 'media' then jsonb_build_object('path', case when opens then made.file_path end, 'report', made.report,
    'format', made.format, 'made_on', (made.ready_at at time zone coalesce(app.zone_of(me.id, null), 'Asia/Kolkata'))::date) end;
end $$;

create or replace function public.export_shared(token text, from_ip text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  waits constant int := app.wrong_links_wait(from_ip);
  file jsonb;
begin
  if waits > 0 then
    return jsonb_build_object('wait_seconds', waits);
  end if;
  select jsonb_build_object('path', j.file_path, 'report', j.report, 'format', j.format,
      'made_on', (j.ready_at at time zone coalesce(app.zone_of(j.asked_by, null), 'Asia/Kolkata'))::date)
    into file
  from app.file_links k join public.export_jobs j on j.id = k.job_id join public.entities e on e.id = j.entity_id
  where k.token_hash = app.fingerprint(export_shared.token) and k.ends_at > now() and j.state = 'ready' and j.ends_at > now()
    and e.status = 'active' and j.report <> all (app.gone_reports(j.entity_id));
  if file is null and not exists (select from app.file_links k where k.token_hash = app.fingerprint(export_shared.token)) then
    perform app.count_wrong_link(from_ip);
  end if;
  return file;
end $$;

create or replace function app.disputes_i_see(me public.users) returns setof public.alert_disputes
language sql stable set search_path = '' as $$
  select d.* from public.alert_disputes d join public.alerts a on a.id = d.alert_id
  where d.entity_id = me.entity_id and a.person_id <> me.id and app.can('alerts.view')
    and a.type <> all ((select app.gone_alert_types(me.entity_id))::text[])
    and (a.person_id = any ((select app.my_person_ids())::uuid[]) or d.decided_by = me.id
      or (d.state = 'waiting' and app.can('alerts.decide') and me.id = any (app.dispute_approvers(a.person_id))));
$$;

create or replace function app.send_summaries(at timestamptz) returns text
language plpgsql set search_path = '' as $$
declare
  chosen record;
  here date;
  people uuid[];
  facts jsonb;
  problem text;
begin
  for chosen in
    select s.id, u as reader, app.zone_of(u.id, null) as zone from public.notification_settings s
    join public.users u on u.id = s.user_id and u.status = 'active'
    join public.entities e on e.id = u.entity_id and e.status = 'active'
    where s.event = 'summary' and s.is_on
  loop
    here := (at at time zone chosen.zone)::date;
    continue when at < (here + time '08:00') at time zone chosen.zone;
    update public.notification_settings s set last_sent_on = here
      where s.id = chosen.id and s.last_sent_on is distinct from here and s.updated_at < (here + time '08:00') at time zone chosen.zone;
    continue when not found or not app.role_may(app.role_of((chosen.reader).id), 'monitoring.view');
    begin
      people := array_remove(app.people_seen_by((chosen.reader).id), (chosen.reader).id);
      select jsonb_build_object('day', here - 1, 'people', count(*), 'worked_min', sum(d.worked_min), 'late', count(*) filter (where d.is_late),
          'alerts', (select count(*) from public.alerts a where a.entity_id = (chosen.reader).entity_id and a.person_id = any (people)
            and a.type <> all ((select app.gone_alert_types((chosen.reader).entity_id))::text[])
            and a.fired_at >= (here - 1)::timestamp at time zone chosen.zone and a.fired_at < here::timestamp at time zone chosen.zone))
        into facts from public.daily_summaries d
        where d.entity_id = (chosen.reader).entity_id and d.day = here - 1 and d.person_id = any (people) and d.state <> 'no_data';
      if (facts ->> 'people')::int > 0 then
        perform app.send(chosen.reader, 'day_summary', facts, '/mon-home');
      end if;
    exception when others then
      problem := sqlstate || ' ' || left(sqlerrm, 150);
    end;
  end loop;
  return problem;
end $$;

create or replace function public.schedule_save(id uuid, report text, repeats text, format text, recipients jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('reports.schedule');
  made public.report_schedules;
begin
  perform app.need(schedule_save.id is not null, 'id');
  perform app.need(coalesce(report = any (app.reports_of(me)), false), 'report');
  perform app.need(coalesce(repeats in ('daily', 'weekly', 'monthly'), false), 'repeats');
  perform app.need(coalesce(format in ('xlsx', 'pdf'), false), 'format');
  perform pg_advisory_xact_lock(hashtextextended('schedules ' || me.id, 0));
  if exists (select from public.report_schedules s where s.id = schedule_save.id) then
    return;
  elsif (select count(*) from public.report_schedules s where s.entity_id = me.entity_id and s.owner_id = me.id
      and s.report <> all ((select app.gone_reports(me.entity_id))::text[])) >= 20 then
    raise exception 'too_many';
  end if;
  insert into public.report_schedules (id, entity_id, owner_id, report, format, repeats, next_at)
    values (schedule_save.id, me.entity_id, me.id, schedule_save.report, schedule_save.format, schedule_save.repeats,
      app.next_report_at(schedule_save.repeats, coalesce(app.zone_of(me.id, null), 'Asia/Kolkata'), now())) returning * into made;
  perform app.save_recipients(me, recipients, null, made.id);
  perform app.write_audit(me.entity_id, me.id, 'Report scheduled', 'report', made.id, null, app.schedule_details(made), made.report);
end $$;

-- Seats settle once a day. Until then nothing may be recorded that nobody can see or stop.
create or replace function app.may_record(pc public.pcs) returns boolean
language sql stable set search_path = '' as $$
  select pc.seat_state = 'ok' and app.has_bought(pc.entity_id, 'monitoring') and not exists (
    select from public.entities e where e.id = pc.entity_id and e.locked_at <= now() - interval '15 days');
$$;

-- 8. The tables that no right guards ----------------------------------------------------------------------------------------

alter policy timer_entries_read on public.timer_entries
  using (entity_id = (select app.my_entity_id()) and (select app.my_company_has('work')) and person_id = any ((select app.my_person_ids())::uuid[]));
alter policy timesheets_read on public.timesheets
  using (entity_id = (select app.my_entity_id()) and (select app.my_company_has('work')) and person_id = any ((select app.my_person_ids())::uuid[]));
alter policy self_reports_read on public.self_reports
  using (entity_id = (select app.my_entity_id()) and (select app.my_company_has('work')) and person_id = any ((select app.my_person_ids())::uuid[]));
alter policy saved_views_read on public.saved_views
  using (entity_id = (select app.my_entity_id()) and (select app.my_company_has('work')) and person_id = (select app.my_user_id()));
alter policy task_favourites_read on public.task_favourites
  using (entity_id = (select app.my_entity_id()) and (select app.my_company_has('work')) and person_id = (select app.my_user_id()));
alter policy notifications_read on public.notifications
  using (entity_id = (select app.my_entity_id()) and person_id = (select app.my_user_id())
    -- As app.notice_shows says, written out so that nothing runs for each row.
    and event <> all ((select app.my_gone_notices())::text[])
    and coalesce('alert:' || (facts ->> 'type') <> all ((select app.my_gone_notices())::text[]), true)
    and (event not in ('report_ready', 'report_failed')
      or coalesce('report:' || (facts ->> 'name') <> all ((select app.my_gone_notices())::text[]), true)));

alter policy export_jobs_read on public.export_jobs
  using (entity_id = (select app.my_entity_id()) and asked_by = (select app.my_user_id())
    and report <> all ((select app.my_gone_reports())::text[]));
alter policy message_log_read on public.message_log
  using (entity_id = (select app.my_entity_id()) and (select app.can('masters.manage')) and event <> all ((select app.my_gone_events())::text[])
    and ((select app.my_company_has('monitoring')) or event not like 'rule.%'));
alter policy message_templates_read on public.message_templates
  using (entity_id = (select app.my_entity_id()) and (select app.can('masters.manage')) and event <> all ((select app.my_gone_events())::text[])
    and ((select app.my_company_has('monitoring')) or event not like 'rule.%'));
alter policy notification_settings_read on public.notification_settings
  using (entity_id = (select app.my_entity_id())
    and (user_id = (select app.my_user_id()) or (user_id is null and (select app.can('masters.manage'))))
    and coalesce(event <> all ((select app.my_gone_events())::text[]) and ((select app.my_company_has('monitoring')) or event not like 'rule.%'), true));

alter policy live_view_sessions_read on public.live_view_sessions
  using (entity_id = (select app.my_entity_id()) and (select app.my_company_has('monitoring')) and (select app.can('audit.view')));

grant execute on function app.my_company_has(text), app.my_gone_notices(), app.my_gone_alert_types(), app.my_gone_reports(), app.my_gone_events()
  to authenticated;
