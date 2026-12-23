-- M15: messages. Template Master (S55, S56), Notifications (S66), browser push, the delivery log and the messages of the day.
--
-- Whatever DayDesk tells someone goes through app.notify: the bell always gets it, and the queue gets it for each channel
-- that the company, the event and the person allow. The words are made on the website, from the facts that wait here.

--------------------------------------------------------------------------------------------------- the events there are

create table app.message_events (
  key text primary key,
  place int not null unique,
  channels text[] not null check (channels <@ '{push,email,sms}'),
  starts_on text[] not null check (starts_on <@ channels),
  email_locked boolean not null default false,
  can_wait boolean not null default false,
  placeholders text[] not null,
  needs text,
  bell text[] not null default '{}',
  about_reader boolean not null default false
);
comment on table app.message_events is 'Every event of 03-screens.md section 10.2. The website has their names and default words; a test compares the two.';
comment on column app.message_events.email_locked is 'The email goes out whatever anyone switched off.';
comment on column app.message_events.can_wait is 'Its emails wait until tomorrow once 80% of the daily limit is used.';
comment on column app.message_events.needs is 'The placeholder without which its email is useless.';
comment on column app.message_events.bell is 'What public.notifications calls it.';
comment on column app.message_events.about_reader is 'About the reader''s own monitoring, so never for someone in Background mode.';

insert into app.message_events (place, key, channels, starts_on, email_locked, can_wait, placeholders, needs, bell)
select row_number() over (), e.key, e.channels::text[], e.starts_on::text[], e.locked, e.can_wait,
  '{user_name,company_name,link,date,time}'::text[] || e.placeholders::text[], e.needs, e.bell::text[]
from (values
  ('security.2fa_required', '{push,email,sms}', '{email}', true, false, '{last_day}', null, '{two_factor_required}'),
  ('security.2fa_reset', '{email}', '{email}', true, false, '{changed_by}', null, '{}'),
  ('security.backup_code_used', '{email}', '{email}', true, false, '{codes_left}', null, '{}'),
  ('signin.failed_web', '{email}', '{email}', false, false, '{employee_name}', null, '{}'),
  ('signin.code', '{email}', '{email}', true, false, '{code,code_expiry}', 'code', '{}'),
  ('user.invited', '{email}', '{email}', true, false, '{code_expiry}', 'link', '{}'),
  ('password.reset_requested', '{email}', '{email}', true, false, '{code,code_expiry}', 'code', '{}'),
  ('alert.raised', '{push,email,sms}', '{push,email}', false, true, '{employee_name,alert_name,what_happened,pc_name}', null, '{alert_raised}'),
  ('digest.alerts', '{email}', '{email}', false, true, '{alerts_count,alert_list}', null, '{alerts_digest}'),
  ('uninstall.requested', '{push,email,sms}', '{push,email}', false, true, '{pc_name,what_happened}', null, '{uninstall_tried}'),
  ('uninstall.code', '{email}', '{email}', true, false, '{pc_name,code,code_expiry}', 'code', '{}'),
  ('digest.daily', '{email}', '{email}', false, true, '{people_count,worked_time,late_starts,alerts_count}', null, '{day_summary}'),
  ('dispute.decided', '{push,email,sms}', '{push}', false, true, '{alert_name,decision,reply}', null, '{dispute_decided}'),
  ('seat.limit_reached', '{push,email,sms}', '{push,email}', false, true, '{pc_name}', null, '{seat_waiting}'),
  ('seat.request_decided', '{push,email,sms}', '{push,email}', false, true, '{request_number,decision,what_happened}', null, '{seats_approved,seats_declined}'),
  ('subscription.payment', '{push,email,sms}', '{email}', true, false, '{summary,what_happened,invoice_number}', null, '{invoice_reminder,account_locked}'),
  ('export.ready', '{push,email,sms}', '{push,email}', false, true, '{}', null, '{export_ready}'),
  ('report.scheduled', '{email}', '{email}', false, true, '{report_name}', null, '{report_ready}'),
  ('task.assigned', '{push,email,sms}', '{push}', false, true, '{task_name}', null, '{task_assigned,tasks_assigned}'),
  ('comment.mentioned', '{push,email,sms}', '{push,email}', false, true, '{task_name,employee_name,comment}', null, '{mentioned}'),
  ('task.due_soon', '{push,email,sms}', '{push}', false, true, '{task_name}', null, '{task_due}'),
  ('task.over_estimate', '{push,email,sms}', '{push}', false, true, '{task_name,estimate}', null, '{task_over_estimate}'),
  ('project.over_budget', '{push,email,sms}', '{push,email}', false, true, '{project_name,budget}', null, '{over_budget}'),
  ('timesheet.submitted', '{push,email,sms}', '{push}', false, true, '{employee_name,week}', null, '{timesheet_waiting}'),
  ('timesheet.decided', '{push,email,sms}', '{push,email}', false, true, '{week,decision,note}', null, '{timesheet_decided}')
) e (key, channels, starts_on, locked, can_wait, placeholders, needs, bell);
update app.message_events set about_reader = true where key = 'dispute.decided';

----------------------------------------------------------------------------------------------------- what each one chose

create table public.notification_settings (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  user_id uuid,
  event text,
  channel text not null check (channel in ('push', 'email', 'sms')),
  is_on boolean not null,
  last_sent_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (entity_id, user_id, event, channel),
  foreign key (entity_id, user_id) references public.users (entity_id, id)
);
comment on table public.notification_settings is 'Without a person: the company''s switch for a channel, or for one event on it. With one: what that person chose for themselves.';
comment on column public.notification_settings.event is 'Empty for the whole channel. A person''s own rows hold "tasks" or "summary".';
create index notification_settings_summary on public.notification_settings (user_id) where event = 'summary' and is_on;
create trigger touch before update of is_on on public.notification_settings for each row execute function app.touch();

create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  event text not null,
  channel text not null check (channel in ('push', 'email', 'sms')),
  title text,
  body text not null,
  dlt_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, event, channel),
  check ((channel = 'sms') = (title is null))
);
comment on table public.message_templates is 'A company''s own words. Without a row the website''s default words are sent.';
comment on column public.message_templates.dlt_id is 'India: the number under which this SMS was approved. Without it the SMS waits.';
create trigger touch before update on public.message_templates for each row execute function app.touch();

create table public.message_log (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  happened_at timestamptz not null default clock_timestamp(),
  event text not null,
  channel text not null check (channel in ('push', 'email', 'sms')),
  user_id uuid,
  sent_to text,
  result text not null check (result in ('sent', 'failed', 'not_allowed', 'waiting')),
  reason text check (char_length(reason) <= 200),
  foreign key (entity_id, user_id) references public.users (entity_id, id)
);
comment on table public.message_log is 'What was sent to whom, for 7 days. Never what it said.';
comment on column public.message_log.sent_to is 'For someone who isn''t in User Master.';
create index message_log_newest on public.message_log (entity_id, happened_at desc);
create index message_log_person on public.message_log (entity_id, user_id);
create index message_log_age on public.message_log (happened_at);

create table app.alert_types (
  type text primary key,
  place int unique,
  send_to text[] not null check (send_to <@ '{manager,admin,super_admin}' and send_to <> '{}'),
  delivery text not null check (delivery in ('instant', 'digest')),
  message text not null default 'alert.raised' references app.message_events (key)
);
comment on column app.alert_types.place is 'In the list of alert rules. One without a place can''t be switched off.';
comment on column app.alert_types.message is 'Alerts with an event of their own are told by whoever raises them.';
insert into app.alert_types (type, place, send_to, delivery, message) values
  ('failed_signins', 4, '{admin,super_admin}', 'instant', default),
  ('tamper', 5, '{admin,super_admin}', 'instant', default),
  ('unmatched_account', 7, '{admin}', 'instant', default),
  ('over_break', 9, '{manager}', 'digest', default),
  ('over_private', 10, '{manager}', 'digest', default),
  ('uninstall', 11, '{super_admin,admin}', 'instant', 'uninstall.requested'),
  ('over_estimate', 12, '{manager}', 'digest', 'task.over_estimate'),
  ('over_budget', 13, '{manager,admin}', 'instant', 'project.over_budget'),
  ('seat_waiting', null, '{super_admin}', 'instant', 'seat.limit_reached');

create table public.alert_rules (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  type text not null references app.alert_types (type),
  is_on boolean not null default true,
  send_to text[] not null check (send_to <@ '{manager,admin,super_admin}' and send_to <> '{}'),
  delivery text not null check (delivery in ('instant', 'digest')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, type)
);
comment on table public.alert_rules is 'Without a row an alert goes by app.alert_types.';
create index alert_rules_type on public.alert_rules (type);
create trigger touch before update on public.alert_rules for each row execute function app.touch();

alter table public.notification_settings enable row level security;
alter table public.message_templates enable row level security;
alter table public.message_log enable row level security;
alter table public.alert_rules enable row level security;
create policy notification_settings_read on public.notification_settings for select to authenticated
  using (entity_id = (select app.my_entity_id())
    and (user_id = (select app.my_user_id()) or (user_id is null and (select app.can('masters.manage')))));
create policy message_templates_read on public.message_templates for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('masters.manage')));
create policy message_log_read on public.message_log for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('masters.manage')));
create policy alert_rules_read on public.alert_rules for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('rules.view')));
grant select on public.notification_settings, public.message_templates, public.message_log, public.alert_rules to authenticated;

----------------------------------------------------------------------------------------------------- what waits to be sent

create table app.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) between 10 and 1000),
  public_key text not null check (char_length(public_key) between 1 and 200),
  secret text not null check (char_length(secret) between 1 and 100),
  browser text not null check (char_length(browser) between 10 and 100),
  session_id uuid references public.sessions (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, browser)
);
comment on table app.push_subscriptions is 'The browsers in which someone allowed messages. Nobody reads the keys.';
comment on column app.push_subscriptions.browser is 'Both sites know a browser by the same mark, so that it gets a message once.';
comment on column app.push_subscriptions.session_id is 'The sign-in in that browser. Once it ends nothing is sent there, until the same person signs in again.';
create index push_subscriptions_browser on app.push_subscriptions (browser);
create index push_subscriptions_session on app.push_subscriptions (session_id);
create function app.browsers_of(person uuid) returns setof app.push_subscriptions
language sql stable set search_path = '' as $$
  select s.* from app.push_subscriptions s where s.user_id = person and exists (select from app.live_sessions l where l.id = s.session_id);
$$;

create table app.outbox (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('push', 'email')),
  event text not null,
  message text references app.message_events (key),
  user_id uuid references public.users (id) on delete cascade,
  admin_id uuid references public.platform_admins (id) on delete cascade,
  outside_email text check (outside_email = lower(outside_email)),
  entity_id uuid references public.entities (id),
  facts jsonb not null,
  link text,
  tries int not null default 0,
  next_at timestamptz not null default now(),
  drop_at timestamptz not null default now() + interval '2 days',
  created_at timestamptz not null default now(),
  check (num_nonnulls(user_id, admin_id, outside_email) = 1),
  check ((outside_email is null) = (entity_id is null))
);
comment on column app.outbox.outside_email is 'Someone who isn''t in User Master, chosen by the company in entity_id.';
comment on table app.outbox is 'Messages that the scheduler''s tick sends. A Product Admin''s has no event of Template Master.';
create index outbox_next on app.outbox (next_at);
create index outbox_user on app.outbox (user_id);
create index outbox_admin on app.outbox (admin_id);
create index outbox_entity on app.outbox (entity_id);
insert into app.outbox (channel, event, message, user_id, admin_id, facts, tries, next_at, drop_at, created_at)
  select 'email', m.event, (select e.key from app.message_events e where m.event = any (e.bell)), m.user_id, m.admin_id, m.facts,
    least(m.tries, 1), m.next_at, m.created_at + interval '2 days', m.created_at
  from app.emails m;
drop function public.emails_take(), public.email_sent(uuid);
drop table app.emails;

create table app.email_days (day date primary key, sent int not null);
comment on table app.email_days is 'How many emails left on each day in India. The email service refuses what comes above its daily limit.';
alter table public.platform_settings add column daily_emails int not null default 10000 check (daily_emails between 100 and 10000000);
comment on column public.platform_settings.daily_emails is 'The daily limit that is set at the email service. Alerts, digests and reports stop at 80% of it.';

create table app.digest_lines (
  user_id uuid not null references public.users (id) on delete cascade,
  alert_id uuid not null references public.alerts (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (user_id, alert_id)
);
create index digest_lines_alert on app.digest_lines (alert_id);
comment on table app.digest_lines is 'Alerts for the email of 18:00.';

create table app.due_told (
  task_id uuid primary key references public.tasks (id) on delete cascade,
  person_id uuid not null,
  due_on date not null
);
create index tasks_due on public.tasks (due_on) where assignee_id is not null and archived_at is null and status <> 'done';

--------------------------------------------------------------------------------------------------- what may be sent to whom

create function app.message_is_on(customer uuid, event text, channel text) returns boolean
language sql stable set search_path = '' as $$
  select case
    when e.key is null or message_is_on.channel <> all (e.channels) then false
    when message_is_on.channel = 'email' and e.email_locked then true
    when e.key = 'signin.failed_web' then (select c.wrong_password_email from public.entities c where c.id = customer)
    else coalesce((select s.is_on from public.notification_settings s where s.entity_id = customer and s.user_id is null
        and s.event is null and s.channel = message_is_on.channel), message_is_on.channel <> 'sms')
      and coalesce((select s.is_on from public.notification_settings s where s.entity_id = customer and s.user_id is null
        and s.event = e.key and s.channel = message_is_on.channel), message_is_on.channel = any (e.starts_on)) end
  from (select) one left join app.message_events e on e.key = message_is_on.event;
$$;

create function app.log_message(customer uuid, event text, channel text, person uuid, result text, reason text default null) returns void
language sql set search_path = '' as $$
  insert into public.message_log (entity_id, event, channel, user_id, result, reason)
    values (customer, log_message.event, log_message.channel, person, log_message.result, left(log_message.reason, 200));
$$;

-- Queues what the bell was told for the other channels.
create function app.send(person public.users, event text, facts jsonb, link text, by text[] default '{push,email,sms}') returns void
language plpgsql set search_path = '' as $$
declare
  message app.message_events;
  way text;
begin
  select * into message from app.message_events e where send.event = any (e.bell);
  if message.key is null or person.status <> 'active' then
    return;
  end if;
  foreach way in array by loop
    continue when not app.message_is_on(person.entity_id, message.key, way);
    if way = 'push' then
      if not exists (select from app.browsers_of(person.id)) then
        perform app.log_message(person.entity_id, message.key, way, person.id, 'not_allowed');
        continue;
      end if;
    elsif way = 'email' then
      continue when not exists (select from public.user_logins l where l.user_id = person.id);
      continue when message.key in ('task.assigned', 'comment.mentioned', 'task.due_soon') and exists (
        select from public.notification_settings s
        where s.entity_id = person.entity_id and s.user_id = person.id and s.event = 'tasks' and not s.is_on);
    else
      -- There is no SMS service yet, so nothing goes in the queue.
      perform app.log_message(person.entity_id, message.key, way, person.id, 'waiting', case
        when person.mobile is null then 'no_mobile'
        when not exists (select from public.message_templates t where t.entity_id = person.entity_id and t.event = message.key
          and t.channel = 'sms' and t.dlt_id is not null) then 'no_template'
        else 'not_set_up' end);
      continue;
    end if;
    insert into app.outbox (channel, event, message, user_id, facts, link)
      values (way, send.event, message.key, person.id, send.facts, send.link);
  end loop;
end $$;

-- The same for an address outside the company. Whoever lets someone choose one writes that to the audit trail.
create function app.send_outside(customer uuid, address text, event text, facts jsonb, link text) returns void
language sql set search_path = '' as $$
  insert into app.outbox (channel, event, message, outside_email, entity_id, facts, link)
    select 'email', send_outside.event, e.key, lower(address), customer, send_outside.facts, send_outside.link
    from app.message_events e where send_outside.event = any (e.bell) and app.message_is_on(customer, e.key, 'email');
$$;

drop function app.notify(uuid, text, jsonb, text);
create function app.notify(person uuid, event text, facts jsonb, link text, in_app_only boolean default false) returns void
language plpgsql set search_path = '' as $$
declare
  reader public.users;
begin
  select u.* into reader from public.users u where u.id = person and u.status <> 'deactivated';
  if reader.id is null or (app.mode_of(reader.id) = 'background'
      and exists (select from app.message_events e where notify.event = any (e.bell) and e.about_reader)) then
    return;
  end if;
  insert into public.notifications (entity_id, person_id, event, facts, link)
    values (reader.entity_id, reader.id, notify.event, notify.facts, notify.link);
  if not in_app_only then
    perform app.send(reader, notify.event, notify.facts, notify.link);
  end if;
end $$;

create or replace function app.email_super_admins(customer uuid, event text, facts jsonb) returns void
language sql set search_path = '' as $$
  select app.notify(l.person_id, email_super_admins.event, email_super_admins.facts, '/set-subscription')
  from app.leaders(customer) l where l.base = 'super_admin' order by l.person_id;
$$;

create or replace function app.email_product_admins(event text, facts jsonb) returns void
language sql set search_path = '' as $$
  insert into app.outbox (channel, event, admin_id, facts)
  select 'email', email_product_admins.event, a.id, email_product_admins.facts from public.platform_admins a where a.state = 'active';
$$;

---------------------------------------------------------------------------------------------------------- the sender's side

create function app.close_message(gone app.outbox, result text, reason text default null) returns void
language plpgsql set search_path = '' as $$
begin
  delete from app.outbox o where o.id = gone.id;
  if gone.message is not null then
    perform app.log_message(u.entity_id, gone.message, gone.channel, u.id, close_message.result, close_message.reason)
      from public.users u where u.id = gone.user_id;
    insert into public.message_log (entity_id, event, channel, sent_to, result, reason)
      select gone.entity_id, gone.message, gone.channel, gone.outside_email, close_message.result, left(close_message.reason, 200)
      where gone.outside_email is not null;
  end if;
end $$;

create function app.count_email() returns void
language sql set search_path = '' as $$
  insert into app.email_days as d (day, sent) values (app.today(), 1) on conflict (day) do update set sent = d.sent + 1;
$$;

-- A company's own words, in the form the website reads them.
create function app.words_of(customer uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('word', t.word, 'singular', t.singular, 'plural', t.plural)), '[]')
  from public.terminology t where t.entity_id = customer;
$$;

-- What is due on these channels, with each person's address and browsers of this moment. What nobody answered for comes
-- once more after 10 minutes.
create function public.messages_take(channels text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  old app.outbox;
  batch uuid[];
  taken jsonb;
begin
  for old in select o.* from app.outbox o where o.channel = any (channels)
      and (o.drop_at <= now() or (o.tries >= 2 and o.next_at <= now())) limit 100 for update skip locked loop
    perform app.close_message(old, 'failed', case when old.tries >= 2 then 'no_answer' else 'too_late' end);
  end loop;
  if (select d.sent from app.email_days d where d.day = app.today()) * 100 >= (select p.daily_emails * 80 from public.platform_settings p) then
    update app.outbox o set next_at = t.morning, drop_at = t.morning + interval '2 days'
      from (select (app.today() + 1)::timestamp at time zone 'Asia/Kolkata' as morning) t
      where o.channel = 'email' and o.next_at <= now()
        and o.message in (select e.key from app.message_events e where e.can_wait);
  end if;
  loop
    batch := array(select o.id from app.outbox o where o.channel = any (channels) and o.next_at <= now() order by o.created_at, o.id limit 20
      for update skip locked);
    exit when cardinality(batch) = 0;
    -- Nobody can get these any more.
    for old in
      select o.* from app.outbox o where o.id = any (batch) and not exists (
        select from public.users u join public.user_logins l on l.user_id = u.id join public.entities e on e.id = u.entity_id
          where u.id = o.user_id and u.status = 'active' and e.status <> 'cancelled'
        union all select from public.entities e where e.id = o.entity_id and o.outside_email is not null and e.status <> 'cancelled'
        union all select from public.platform_admins a where a.id = o.admin_id and a.state = 'active')
    loop
      perform app.close_message(old, 'failed', 'no_reader');
    end loop;
    with these as (
      update app.outbox o set tries = o.tries + 1, next_at = now() + interval '10 minutes' where o.id = any (batch) returning o.*
    )
    select jsonb_agg(jsonb_build_object('id', t.id, 'channel', t.channel, 'event', t.event, 'message', t.message,
        'email', coalesce(l.email, a.email, t.outside_email), 'name', coalesce(u.first_name, a.name), 'company', e.name,
        'zone', coalesce(app.zone_of(u.id, null), e.time_zone, 'Asia/Kolkata'), 'words', app.words_of(e.id), 'facts', t.facts, 'link', t.link,
        'at', t.created_at, 'wording', (select jsonb_build_object('title', m.title, 'body', m.body) from public.message_templates m
          where m.entity_id = e.id and m.event = t.message and m.channel = t.channel),
        'browsers', case when t.channel = 'push' then (
          select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'public_key', s.public_key, 'secret', s.secret)), '[]')
          from app.browsers_of(u.id) s) end) order by t.created_at)
      into taken
      from these t
      left join public.users u on u.id = t.user_id
      left join public.user_logins l on l.user_id = u.id
      left join public.entities e on e.id in (u.entity_id, t.entity_id)
      left join public.platform_admins a on a.id = t.admin_id;
    exit when taken is not null;
  end loop;
  return coalesce(taken, '[]');
end $$;

-- How it went. `gone` names the browsers that no longer take messages. Nothing is sent to a made-up address, so there is no second try.
create function public.message_done(message uuid, problem text default null, gone uuid[] default '{}') returns void
language plpgsql security definer set search_path = '' as $$
declare
  one app.outbox;
begin
  delete from app.push_subscriptions s where s.id = any (gone);
  select o.* into one from app.outbox o where o.id = message_done.message for update;
  if one.id is null then
    return;
  end if;
  if problem is null then
    perform app.close_message(one, 'sent');
    if one.channel = 'email' then
      perform app.count_email();
    end if;
  elsif problem = 'made_up' then
    perform app.close_message(one, 'not_allowed', problem);
  elsif one.tries >= 2 then
    perform app.close_message(one, 'failed', problem);
  end if;
end $$;

-- For an email that someone waits for, such as a code, which the site sends right away: the company's words for it.
create function public.message_direct(event text, address text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('is_on', app.message_is_on(e.id, message_direct.event, 'email'), 'company', e.name,
    'zone', app.zone_of(u.id, null), 'words', app.words_of(e.id),
    'wording', (select jsonb_build_object('title', m.title, 'body', m.body) from public.message_templates m
      where m.entity_id = e.id and m.event = message_direct.event and m.channel = 'email'))
  from public.user_logins l join public.users u on u.id = l.user_id join public.entities e on e.id = l.entity_id
  where l.email = lower(address);
$$;

-- And how that went.
create function public.message_note(event text, address text, problem text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if problem is null then
    perform app.count_email();
  end if;
  perform app.log_message(l.entity_id, message_note.event, 'email', l.user_id,
      case when problem is null then 'sent' when problem = 'made_up' then 'not_allowed' else 'failed' end, problem)
    from public.user_logins l where l.email = lower(address);
end $$;

revoke execute on function public.messages_take(text[]), public.message_done(uuid, text, uuid[]), public.message_direct(text, text),
  public.message_note(text, text, text) from public;
grant execute on function public.messages_take(text[]), public.message_done(uuid, text, uuid[]), public.message_direct(text, text),
  public.message_note(text, text, text) to service_role;

---------------------------------------------------------------------------------------------------------------- browsers

create function public.push_allow(endpoint text, public_key text, secret text, browser text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
begin
  if me is null then
    raise exception 'forbidden';
  end if;
  perform app.need(char_length(endpoint) between 10 and 1000 and char_length(public_key) between 1 and 200
    and char_length(secret) between 1 and 100 and char_length(browser) between 10 and 100, 'endpoint');
  -- One browser tells one person, and tells them once.
  delete from app.push_subscriptions s where s.browser = push_allow.browser or s.endpoint = push_allow.endpoint;
  delete from app.push_subscriptions s where s.id in (
    select o.id from app.push_subscriptions o where o.user_id = me order by o.created_at desc offset 19);
  insert into app.push_subscriptions (user_id, endpoint, public_key, secret, browser, session_id)
    values (me, endpoint, public_key, secret, browser, (app.my_session()).id);
end $$;

create function public.push_remove(browser text) returns void
language sql security definer set search_path = '' as $$
  delete from app.push_subscriptions s where s.user_id = (select app.my_user_id()) and s.browser = push_remove.browser;
$$;

-- Someone signed in in this browser.
create function public.push_here(browser text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
begin
  if me is null then
    return;
  end if;
  delete from app.push_subscriptions s where s.browser = push_here.browser and s.user_id <> me;
  update app.push_subscriptions s set session_id = (app.my_session()).id where s.browser = push_here.browser and s.user_id = me;
end $$;

create or replace function app.end_access(person uuid) returns void
language plpgsql set search_path = '' as $$
begin
  update public.sessions set ended_at = now() where user_id = person and ended_at is null;
  delete from auth.sessions s using public.user_logins l where l.user_id = person and s.user_id = l.auth_user_id;
  delete from public.remembered_computers where user_id = person;
  delete from app.push_subscriptions where user_id = person;
  update public.invitations set cancelled_at = now() where user_id = person and used_at is null and cancelled_at is null;
  update public.sign_in_codes set used_at = now() where user_id = person and used_at is null;
end $$;

------------------------------------------------------------------------------------------------- Template Master (S55, S56)

create function app.set_message_switch(customer uuid, person uuid, event text, channel text, is_on boolean) returns boolean
language plpgsql set search_path = '' as $$
#variable_conflict use_variable
begin
  insert into public.notification_settings as s (entity_id, user_id, event, channel, is_on)
    values (customer, person, event, channel, is_on)
    on conflict on constraint notification_settings_entity_id_user_id_event_channel_key do update set is_on = excluded.is_on where s.is_on <> excluded.is_on;
  return found;
end $$;

create function public.messages_page() returns jsonb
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
      from app.message_events e));
end $$;

create function public.channel_switch(channel text, is_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
begin
  perform app.need(channel in ('push', 'email', 'sms'), 'channel');
  perform app.need(is_on is not null, 'is_on');
  if app.set_message_switch(me.entity_id, null, null, channel, is_on) then
    perform app.write_audit(me.entity_id, me.id, 'Channel switched', 'message', null, null, null,
      case channel when 'push' then 'Push' when 'email' then 'Email' else 'SMS' end || case when is_on then ' on' else ' off' end);
  end if;
end $$;

-- The words of one channel, as someone typed them.
create function app.check_wording(message app.message_events, channel text, typed jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  title constant text := typed ->> 'title';
  body constant text := typed ->> 'body';
  unknown text;
begin
  perform app.need(channel = any (message.channels), channel);
  if channel <> 'sms' then
    perform app.need(trim(title) <> '' and title !~ '[\r\n]' and char_length(title) <= case channel when 'push' then 50 else 200 end, channel || '.title');
  end if;
  perform app.need(trim(body, E' \r\n\t') <> '' and char_length(body) <= case channel when 'push' then 160 when 'sms' then 480 else 5000 end, channel || '.body');
  select trim(f[1]) into unknown from regexp_matches(concat_ws(' ', title, body), '\{\{([^{}]*)\}\}', 'g') f
    where trim(f[1]) <> all (message.placeholders) limit 1;
  if unknown is not null then
    raise exception 'unknown_placeholder: %', left(unknown, 60);
  end if;
  if channel = 'email' and message.needs is not null and body !~ ('\{\{\s*' || message.needs || '\s*\}\}') then
    raise exception 'needs_placeholder: %', message.needs;
  end if;
end $$;

-- `wording` holds the channels whose words change; null goes back to the default. `is_on` holds the switches that change.
create function public.template_message_save(event text, wording jsonb, is_on jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  message app.message_events;
  way text;
  typed jsonb;
  changed boolean := false;
begin
  select e.* into message from app.message_events e where e.key = template_message_save.event;
  if message.key is null then
    raise exception 'not_found';
  end if;
  perform app.need(jsonb_typeof(wording) = 'object', 'wording');
  perform app.need(jsonb_typeof(is_on) = 'object', 'is_on');
  for way, typed in select * from jsonb_each(wording) loop
    if typed = 'null' then
      delete from public.message_templates t where t.entity_id = me.entity_id and t.event = message.key and t.channel = way;
      changed := changed or found;
      continue;
    end if;
    perform app.check_wording(message, way, typed);
    perform app.need(way <> 'sms' or coalesce(typed ->> 'dlt_id', '') ~ '^[0-9A-Za-z-]{0,40}$', 'sms.dlt_id');
    insert into public.message_templates as t (entity_id, event, channel, title, body, dlt_id)
      values (me.entity_id, message.key, way, case when way <> 'sms' then trim(typed ->> 'title') end, typed ->> 'body',
        case when way = 'sms' then nullif(typed ->> 'dlt_id', '') end)
      on conflict on constraint message_templates_entity_id_event_channel_key do update set title = excluded.title, body = excluded.body, dlt_id = excluded.dlt_id
      where (t.title, t.body, t.dlt_id) is distinct from (excluded.title, excluded.body, excluded.dlt_id);
    changed := changed or found;
  end loop;
  for way, typed in select * from jsonb_each(is_on) loop
    perform app.need(way = any (message.channels) and jsonb_typeof(typed) = 'boolean', way);
    perform app.need(not (way = 'email' and message.email_locked) or typed = 'true', way);
    if message.key = 'signin.failed_web' then
      -- The switch of Security and sign-in, with its own right and its own line in the audit trail.
      perform public.wrong_password_email_save(typed::boolean);
    else
      changed := app.set_message_switch(me.entity_id, null, message.key, way, typed::boolean) or changed;
    end if;
  end loop;
  if changed then
    perform app.write_audit(me.entity_id, me.id, 'Message wording changed', 'message', null, null, null, message.key);
  end if;
end $$;

create function public.template_message_reset(event text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
begin
  delete from public.message_templates t where t.entity_id = me.entity_id and t.event = template_message_reset.event;
  if found then
    perform app.write_audit(me.entity_id, me.id, 'Message wording reset', 'message', null, null, null, event);
  end if;
end $$;

create function public.deliveries_page(page int) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  since constant timestamptz := now() - interval '7 days';
  -- Whoever may not see money isn't told that a budget is used up, here neither.
  hidden constant text := case when app.can('clients.view') then '' else 'project.over_budget' end;
begin
  return jsonb_build_object(
    'found', (select count(*) from public.message_log l where l.entity_id = me.entity_id and l.happened_at > since and l.event <> hidden),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('at', l.happened_at, 'event', l.event, 'channel', l.channel,
        'to', coalesce((select app.full_name(u) from public.users u where u.id = l.user_id), l.sent_to), 'result', l.result,
        'reason', l.reason) order by l.happened_at desc, l.id), '[]')
      from (select * from public.message_log o where o.entity_id = me.entity_id and o.happened_at > since and o.event <> hidden
        order by o.happened_at desc, o.id limit 50 offset (greatest(page, 1) - 1) * 50) l));
end $$;

------------------------------------------------------------------------------------------------------ Notifications (S66)

create function app.work_push_events() returns text[]
language sql immutable set search_path = '' as $$ select '{task.assigned,comment.mentioned,task.due_soon,timesheet.submitted}'::text[]; $$;

create function app.alert_rule(customer uuid, type text) returns public.alert_rules
language plpgsql stable set search_path = '' as $$
declare
  rule public.alert_rules;
begin
  select r.* into rule from public.alert_rules r where r.entity_id = customer and r.type = alert_rule.type;
  if rule.id is null then
    select customer, t.type, true, t.send_to, t.delivery into rule.entity_id, rule.type, rule.is_on, rule.send_to, rule.delivery
      from app.alert_types t where t.type = alert_rule.type;
  end if;
  return rule;
end $$;

create function public.notifications_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('company.manage');
begin
  return jsonb_build_object(
    'alerts', (select jsonb_agg(jsonb_build_object('type', r.type, 'send_to', r.send_to, 'delivery', r.delivery, 'is_on', r.is_on) order by t.place)
      from app.alert_types t, lateral app.alert_rule(me.entity_id, t.type) r where t.place is not null),
    'may_change_alerts', app.can('rules.manage'),
    'work_push', exists (select from unnest(app.work_push_events()) e where coalesce((select s.is_on from public.notification_settings s
      where s.entity_id = me.entity_id and s.user_id is null and s.event = e and s.channel = 'push'), true)));
end $$;

create function public.alert_rule_switch(type text, is_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me constant public.users := app.need_right('rules.manage');
  rule public.alert_rules;
begin
  if not exists (select from app.alert_types t where t.type = type and t.place is not null) then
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

create function public.work_push_save(is_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('company.manage');
begin
  perform app.need(is_on is not null, 'is_on');
  if array(select app.set_message_switch(me.entity_id, null, e, 'push', is_on) from unnest(app.work_push_events()) e) && '{t}' then
    perform app.write_audit(me.entity_id, me.id, 'Channel switched', 'message', null, null, null,
      'Push about tasks' || case when is_on then ' on' else ' off' end);
  end if;
end $$;

-- What someone chose for themselves, in My profile.
create function public.my_notifications() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := (select u from public.users u where u.id = app.my_user_id());
begin
  if me.id is null then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'tasks', coalesce((select s.is_on from public.notification_settings s where s.entity_id = me.entity_id and s.user_id = me.id and s.event = 'tasks'), true),
    'summary', coalesce((select s.is_on from public.notification_settings s where s.entity_id = me.entity_id and s.user_id = me.id and s.event = 'summary'), false),
    'may_have_summary', app.can('monitoring.view'),
    'browsers', (select coalesce(jsonb_agg(s.browser), '[]') from app.browsers_of(me.id) s));
end $$;

create function public.notification_save(choice text, is_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := (select u from public.users u where u.id = app.my_user_id());
begin
  if me.id is null or (choice = 'summary' and not app.can('monitoring.view')) then
    raise exception 'forbidden';
  end if;
  perform app.need(choice in ('tasks', 'summary'), 'choice');
  perform app.need(is_on is not null, 'is_on');
  perform app.set_message_switch(me.entity_id, me.id, choice, 'email', is_on);
end $$;

revoke execute on function public.push_allow(text, text, text, text), public.push_remove(text), public.push_here(text),
  public.messages_page(), public.channel_switch(text, boolean), public.template_message_save(text, jsonb, jsonb),
  public.template_message_reset(text), public.deliveries_page(int), public.notifications_page(),
  public.alert_rule_switch(text, boolean), public.work_push_save(boolean), public.my_notifications(),
  public.notification_save(text, boolean) from public;
grant execute on function public.push_allow(text, text, text, text), public.push_remove(text), public.push_here(text),
  public.messages_page(), public.channel_switch(text, boolean), public.template_message_save(text, jsonb, jsonb),
  public.template_message_reset(text), public.deliveries_page(int), public.notifications_page(),
  public.alert_rule_switch(text, boolean), public.work_push_save(boolean), public.my_notifications(),
  public.notification_save(text, boolean) to authenticated;

------------------------------------------------------------------------------------------------------- alerts tell people

-- Who hears about an alert of this kind. A reporting manager hears about their people and nothing opens for them; without
-- one it is for the Admins, in the app only (03-screens.md section 18, P7). Nobody hears about themselves, and an Admin
-- whose role may not see monitoring hears about work only.
create function app.alert_people(customer uuid, type text, subject uuid) returns table (reader uuid, in_app_only boolean)
language sql stable set search_path = '' as $$
  with rule as (select r.send_to from app.alert_rule(customer, alert_people.type) r),
  manager as (
    select m.id from public.users u join public.users m on m.id = u.reporting_manager_id and m.status = 'active'
    where u.id = subject and m.id <> subject
  ),
  leads as (
    select l.person_id, l.base from app.leaders(customer) l where l.person_id is distinct from subject
      and (alert_people.type = 'over_estimate' or app.role_may(app.role_of(l.person_id), 'monitoring.view'))
  ),
  named as (
    select m.id, false as in_app from manager m, rule where 'manager' = any (rule.send_to)
    union all
    select l.person_id, false from leads l, rule where l.base = any (rule.send_to) and l.base <> 'manager'
  ),
  everyone as (
    select * from named
    union all
    select l.person_id, true from leads l, rule
      where l.base in ('admin', 'super_admin') and 'manager' = any (rule.send_to) and not exists (select from manager)
    union all
    -- A company without Admins still has its Super Admin.
    select l.person_id, false from leads l where l.base = 'super_admin' and not exists (select from named)
      and exists (select from rule where 'manager' <> all (rule.send_to))
  )
  select e.id, bool_and(e.in_app) from everyone e group by e.id order by e.id;
$$;

create function app.alert_facts(alert public.alerts) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('type', alert.type, 'at', alert.fired_at, 'count', alert.count, 'detail', alert.detail,
    'who', (select app.full_name(u) from public.users u where u.id = alert.person_id),
    'pc', (select p.number from public.pcs p where p.id = alert.pc_id),
    'task', (select t.code from public.tasks t where t.entity_id = alert.entity_id and t.id = (alert.detail ->> 'task_id')::uuid)));
$$;

-- The page that says more, when the reader may open it.
create function app.alert_link(alert public.alerts, reader uuid) returns text
language sql stable set search_path = '' as $$
  select case
    when not app.role_may(app.role_of(reader), 'monitoring.view') then '/me-profile'
    when alert.person_id = any (app.people_seen_by(reader)) then
      (select '/person-' || u.user_number from public.users u where u.id = alert.person_id)
    when alert.person_id is null and (app.role_of(reader)).base in ('super_admin', 'admin') then
      (select '/pc-' || p.number from public.pcs p where p.id = alert.pc_id)
    else '/mon-home' end;
$$;

create function app.follow_alert_rule() returns trigger
language plpgsql set search_path = '' as $$
declare
  rule constant public.alert_rules := app.alert_rule(new.entity_id, new.type);
begin
  if not rule.is_on then
    return null;
  end if;
  new.delivery := rule.delivery;
  return new;
end $$;
create trigger follow_rule before insert on public.alerts for each row execute function app.follow_alert_rule();

create function app.tell_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  own_event constant boolean := (select t.message <> 'alert.raised' from app.alert_types t where t.type = new.type);
  one record;
begin
  for one in select * from app.alert_people(new.entity_id, new.type, new.person_id) loop
    if new.delivery = 'digest' and not one.in_app_only then
      insert into app.digest_lines (user_id, alert_id) values (one.reader, new.id);
    end if;
    if not own_event then
      perform app.notify(one.reader, 'alert_raised', app.alert_facts(new), app.alert_link(new, one.reader),
        one.in_app_only or new.delivery = 'digest');
    end if;
  end loop;
  return null;
exception when others then
  -- The alert and what a PC sent with it stay. The database's log says what went wrong.
  raise warning 'Telling about alert % failed: % %', new.id, sqlstate, sqlerrm;
  return null;
end $$;
create trigger tell after insert on public.alerts for each row execute function app.tell_alert();

create or replace function app.tell_uninstall(pc public.pcs, asked public.uninstall_requests) returns void
language plpgsql set search_path = '' as $$
declare
  facts constant jsonb := jsonb_build_object('pc', pc.number, 'approver', asked.typed_number,
    'sent_to', case when asked.state = 'waiting' then
      (select trim(u.first_name || ' ' || coalesce(u.last_name, '')) from public.users u where u.id = asked.approver_id) end,
    'offline', case when asked.reason = 'offline' then 'yes' end);
begin
  perform app.write_audit(pc.entity_id, null, 'Uninstall', 'pc', pc.id, null, null,
    format('Uninstall attempt on %s · approver User ID %s · %s', pc.number, coalesce(nullif(asked.typed_number, ''), 'left empty'),
      case when asked.state = 'waiting' then 'code sent' when asked.reason = 'offline' then 'refused, because the PC was offline'
        else 'not approved' end), 'system');
  perform app.raise_alert(pc, 'uninstall', asked.asked_at);
  if not (app.alert_rule(pc.entity_id, 'uninstall')).is_on then
    return;
  end if;
  if asked.reason = 'offline' then
    if (app.hit('uninstall offline told ' || pc.id, 1, '1 hour', '1 hour')).wait_seconds > 0 then
      return;
    end if;
  end if;
  perform app.notify(p.reader, 'uninstall_tried', facts, '/mon-uninstall', p.in_app_only)
    from app.alert_people(pc.entity_id, 'uninstall', null) p;
end $$;

create or replace function app.tell_over_estimate(task public.tasks) returns void
language plpgsql set search_path = '' as $$
declare
  percent constant int := (select e.over_estimate_percent from public.entities e where e.id = task.entity_id);
  subject uuid;
  one record;
  sees boolean;
begin
  if task.estimate_min is null or task.estimate_min = 0 or not (app.alert_rule(task.entity_id, 'over_estimate')).is_on
    or exists (select from app.estimates_told o where o.task_id = task.id and o.estimate_min = task.estimate_min)
    or app.task_minutes(task) * 100 < task.estimate_min * (100 + percent) then
    return;
  end if;
  insert into app.estimates_told (task_id, estimate_min) values (task.id, task.estimate_min)
    on conflict (task_id) do update set estimate_min = excluded.estimate_min, told_at = excluded.told_at;
  -- A task without an assignee is about whoever worked on it last.
  subject := coalesce(task.assignee_id, (select e.person_id from public.timer_entries e
    where e.entity_id = task.entity_id and e.task_id = task.id order by e.started_at desc limit 1));
  insert into public.alerts (entity_id, person_id, type, fired_at, detail)
    values (task.entity_id, subject, 'over_estimate', now(),
      jsonb_build_object('task_id', task.id, 'estimate_min', task.estimate_min));
  for one in select * from app.alert_people(task.entity_id, 'over_estimate', subject) loop
    -- Hearing about it opens nothing.
    sees := exists (select from app.task_ids_seen_by(one.reader, task.id));
    perform app.notify(one.reader, 'task_over_estimate', jsonb_build_object('code', task.code,
      'title', case when sees then task.title end, 'estimate_min', task.estimate_min, 'percent', percent),
      case when sees then '/task-' || task.code else '/work-estimates' end, one.in_app_only);
  end loop;
end $$;
drop function app.told_about(public.users);

-- As before, but not while the rule is off.
alter function app.tell_over_budget(public.projects) rename to tell_budget_readers;
create function app.tell_over_budget(project public.projects) returns void
language plpgsql set search_path = '' as $$
begin
  if (app.alert_rule(project.entity_id, 'over_budget')).is_on then
    perform app.tell_budget_readers(project);
  end if;
end $$;

------------------------------------------------------------------------------------------------ two-factor becomes required

create function app.tell_two_factor() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify(u.id, 'two_factor_required', jsonb_build_object('from', new.two_factor_from), '/me-profile')
    from public.users u where u.entity_id = new.entity_id and u.role_id = new.id and u.status = 'active'
      and app.usable_method(u.id, new) is null and exists (select from public.user_logins l where l.user_id = u.id);
  return null;
end $$;
create trigger tell_two_factor after update of two_factor on public.roles for each row
  when (new.two_factor = 'mandatory' and old.two_factor <> 'mandatory') execute function app.tell_two_factor();

------------------------------------------------------------------------------------------------------ messages of the day

-- The last time a clock showed this, at some place.
create function app.last_time_there(clock time, zone text, at timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select (((at at time zone zone) - clock)::date + clock) at time zone zone;
$$;

-- The email of 18:00, at the reader's own place, about the alerts that aren't urgent. The bell had them right away.
-- One that fails is left out, for the bell has it all, and the others go. Answers with the last problem.
create function app.send_digests(at timestamptz) returns text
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
    select array_agg(g.alert_id) into alerts from gone g;
    continue when not exists (select from public.entities e where e.id = reader.entity_id and e.status = 'active');
    begin
      perform app.send(reader, 'alerts_digest', jsonb_build_object('count', cardinality(alerts), 'alerts', (
        select jsonb_agg(app.alert_facts(a) order by a.fired_at) from (
          select * from public.alerts b where b.id = any (alerts) order by b.fired_at desc limit 50) a)), '/mon-home');
    exception when others then
      problem := sqlstate || ' ' || left(sqlerrm, 150);
    end;
  end loop;
  return problem;
end $$;
create function app.job_digests() returns text
language sql set search_path = '' as $$ select app.send_digests(now()); $$;

-- The email of 08:00 about yesterday, for whoever switched it on. Someone who does so later that day gets the first one tomorrow.
create function app.send_summaries(at timestamptz) returns text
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
create function app.job_day_summaries() returns text
language sql set search_path = '' as $$ select app.send_summaries(now()); $$;

-- "Due tomorrow", from 09:00 on the assignee's clock. After noon it's too late to help, and a task given then says when it is due.
create function app.remind_of_tasks(at timestamptz) returns text
language plpgsql set search_path = '' as $$
declare
  one record;
  problem text;
begin
  for one in
    select t.id, t.code, t.title, t.due_on, t.assignee_id from public.tasks t
    join public.users u on u.id = t.assignee_id and u.status = 'active'
    join public.entities e on e.id = t.entity_id and e.status = 'active'
    join public.locations l on l.id = u.home_location_id
    where not exists (select from public.projects p where p.entity_id = t.entity_id and p.id = t.project_id and p.archived_at is not null)
      and t.due_on between at::date and at::date + 2 and t.archived_at is null and t.status <> 'done'
      and t.due_on = (at at time zone l.time_zone)::date + 1 and (at at time zone l.time_zone)::time between '09:00' and '12:00'
      and not exists (select from app.due_told d where d.task_id = t.id and d.person_id = t.assignee_id and d.due_on = t.due_on)
    order by t.id limit 500 for update of t skip locked
  loop
    insert into app.due_told (task_id, person_id, due_on) values (one.id, one.assignee_id, one.due_on)
      on conflict (task_id) do update set person_id = excluded.person_id, due_on = excluded.due_on;
    begin
      perform app.notify(one.assignee_id, 'task_due', jsonb_build_object('code', one.code, 'title', one.title, 'due_on', one.due_on),
        '/task-' || one.code);
    exception when others then
      problem := sqlstate || ' ' || left(sqlerrm, 150);
    end;
  end loop;
  return problem;
end $$;
create function app.job_due_tasks() returns text
language sql set search_path = '' as $$ select app.remind_of_tasks(now()); $$;

create or replace function app.job_notifications() returns text
language sql set search_path = '' as $$
  delete from public.notifications where created_at < now() - interval '90 days';
  delete from public.message_log where happened_at < now() - interval '7 days';
  -- Those of a channel that isn't set up. The others are closed when they are taken.
  delete from app.outbox where drop_at < now() - interval '1 day';
  select null::text;
$$;

insert into app.jobs (name) values ('digests'), ('day_summaries'), ('due_tasks');
