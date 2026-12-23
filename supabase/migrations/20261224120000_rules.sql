-- M17: rules (S70, S71). An Admin says what to watch for, for whom, when, and what then happens. This file keeps them, says whom
-- they cover, and gives each rule that tells someone its own message in Template Master. The next file lets them fire.

------------------------------------------------------------------------------------------------------------- 1. the tables

alter table app.counters drop constraint counters_kind_check, add constraint counters_kind_check
  check (kind in ('pc', 'seat_request', 'project', 'task', 'recording', 'uninstall', 'template', 'client', 'dispute', 'rule'));

create table public.rules (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  sequence int not null check (sequence > 0),
  number text not null generated always as ('RL-' || lpad(sequence::text, greatest(2, length(sequence::text)), '0')) stored,
  name text not null check (char_length(name) between 1 and 80),
  type text not null check (type in ('web', 'word', 'idle', 'late', 'hours', 'usb', 'signin', 'priv', 'offline', 'pattern', 'tamper', 'clip')),
  trigger jsonb not null,
  scope_set_id uuid not null,
  valid_mode text not null check (valid_mode in ('always', 'until', 'while')),
  valid_until date,
  conditions jsonb not null default '{}',
  actions jsonb not null check (actions <> '{}'),
  is_on boolean not null default true,
  changed_at timestamptz not null default now(),
  worded_at timestamptz,
  last_fired_at timestamptz,
  last_fired_for uuid,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  unique (entity_id, sequence),
  foreign key (entity_id, scope_set_id) references public.scope_sets (entity_id, id),
  foreign key (entity_id, last_fired_for) references public.users (entity_id, id),
  check ((valid_mode = 'until') = (valid_until is not null)),
  check ((valid_mode = 'while') = (conditions <> '{}'))
);
comment on column public.rules.changed_at is 'When a PC has to hear of it again. Firing changes nothing for a PC.';
comment on column public.rules.worded_at is 'When someone saved the words of its message for the first time. Until then Template Master marks it New.';
comment on column public.rules.deleted_at is 'A rule that is gone keeps its row, so that its alerts and screenshots still know its name.';
create index rules_scope on public.rules (entity_id, scope_set_id);
create index rules_fired_for on public.rules (entity_id, last_fired_for);
create trigger touch before update on public.rules for each row execute function app.touch();

create table public.email_recipients (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  rule_id uuid,
  report_schedule_id uuid,
  user_id uuid,
  outside_email text check (outside_email = lower(outside_email) and char_length(outside_email) <= 254),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(rule_id, report_schedule_id) = 1),
  check (num_nonnulls(user_id, outside_email) = 1),
  unique nulls not distinct (entity_id, rule_id, report_schedule_id, user_id, outside_email),
  foreign key (entity_id, rule_id) references public.rules (entity_id, id) on delete cascade,
  foreign key (entity_id, user_id) references public.users (entity_id, id)
);
comment on table public.email_recipients is 'Who gets the emails of a rule or of a scheduled report. A person is kept as the person, so a new address is followed.';
create index email_recipients_user on public.email_recipients (entity_id, user_id);
create trigger touch before update on public.email_recipients for each row execute function app.touch();

alter table public.rules enable row level security;
alter table public.email_recipients enable row level security;
create policy rules_read on public.rules for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('rules.view')));
create policy email_recipients_read on public.email_recipients for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('rules.view')));
grant select on public.rules, public.email_recipients to authenticated;

create table app.site_categories (name text primary key, place int not null unique, sites text[] not null);
comment on table app.site_categories is 'What "Category: Shopping" means in a rule. DayDesk''s own short lists of well-known sites; a company can name any other site itself.';
insert into app.site_categories (place, name, sites) values
  (1, 'Shopping', '{amazon.in,amazon.com,flipkart.com,myntra.com,meesho.com,ajio.com,nykaa.com,snapdeal.com,tatacliq.com,jiomart.com,ebay.com,aliexpress.com,olx.in,blinkit.com,bigbasket.com}'),
  (2, 'Social media', '{facebook.com,instagram.com,x.com,twitter.com,threads.net,reddit.com,snapchat.com,pinterest.com,tumblr.com,quora.com,sharechat.com,tiktok.com}'),
  (3, 'Video and music', '{youtube.com,netflix.com,primevideo.com,hotstar.com,jiocinema.com,sonyliv.com,zee5.com,twitch.tv,vimeo.com,dailymotion.com,spotify.com,gaana.com,jiosaavn.com}'),
  (4, 'Games', '{chess.com,poki.com,miniclip.com,crazygames.com,roblox.com,steampowered.com,epicgames.com,itch.io,friv.com,dream11.com,mpl.live}'),
  (5, 'News and sport', '{timesofindia.com,indiatimes.com,ndtv.com,indiatoday.in,hindustantimes.com,thehindu.com,news18.com,cricbuzz.com,espncricinfo.com,espn.com,bbc.com,cnn.com}'),
  (6, 'Job sites', '{naukri.com,indeed.com,foundit.in,shine.com,timesjobs.com,glassdoor.com,glassdoor.co.in,apna.co,internshala.com,hirist.tech}'),
  (7, 'File sharing', '{wetransfer.com,dropbox.com,mega.nz,mediafire.com,sendspace.com,transfernow.net,4shared.com,box.com,smash.gg,filemail.com}'),
  (8, 'Gambling', '{bet365.com,betway.com,1xbet.com,parimatch.in,rummycircle.com,junglee.com,pokerbaazi.com,adda52.com,stake.com}');

---------------------------------------------------------------------------------------------------- 2. what someone filled in

/* A site, an app or a category, as it is kept: "https://www.YouTube.com/feed" is youtube.com. */
create function app.typed_target(typed text) returns text
language plpgsql stable set search_path = '' as $$
declare
  words constant text := app.typed('trigger', typed, 1, 120);
  host text;
begin
  if words ~* '^category:' then
    return (select 'Category: ' || c.name from app.site_categories c where lower(c.name) = lower(trim(substr(words, 10))));
  end if;
  host := regexp_replace(regexp_replace(lower(words), '^[a-z]+://', ''), '^www\.', '');
  host := regexp_replace(host, '[/:?#].*$', '');
  return case when host ~ '^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$' then host else words end;
end $$;

create function app.typed_trigger(type text, typed jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  one_of constant text[] := case type when 'usb' then '{storage,printing,scanning}' when 'tamper' then '{stopped,blocked,removal}' end;
  minutes int;
  target text;
begin
  if type in ('web', 'idle', 'late', 'signin', 'priv', 'offline', 'pattern') then
    minutes := app.number_between(typed, 'minutes', case when type in ('web', 'late') then 0 else 1 end, case type when 'late' then 240 else 720 end);
  end if;
  case type
    when 'web' then
      target := app.typed_target(typed ->> 'what');
      perform app.need(target is not null, 'trigger');
      return jsonb_build_object('what', target, 'minutes', minutes);
    when 'word' then
      return jsonb_strip_nulls(jsonb_build_object('what', app.typed('trigger', typed ->> 'what', 1, 100),
        'apps', nullif(app.typed('trigger', typed ->> 'apps', 0, 200), '')));
    when 'clip' then
      return jsonb_build_object('what', app.typed('trigger', typed ->> 'what', 1, 100));
    when 'hours' then
      perform app.need(typed ->> 'from' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and typed ->> 'to' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        and typed ->> 'from' <> typed ->> 'to', 'trigger');
      return jsonb_build_object('from', typed ->> 'from', 'to', typed ->> 'to');
    when 'usb', 'tamper' then
      perform app.need(jsonb_typeof(typed -> 'kinds') = 'array' and jsonb_array_length(typed -> 'kinds') > 0
        and not exists (select from jsonb_array_elements_text(typed -> 'kinds') k where k <> all (one_of)), 'trigger');
      return jsonb_build_object('kinds', (select jsonb_agg(k.name order by k.place) from unnest(one_of) with ordinality k (name, place)
        where typed -> 'kinds' ? k.name));
    when 'signin' then
      return jsonb_build_object('tries', app.number_between(typed, 'tries', 1, 50), 'minutes', minutes);
    else
      return jsonb_build_object('minutes', minutes);
  end case;
exception when raise_exception then
  raise exception 'invalid: trigger';
end $$;

create function app.typed_conditions(typed jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  answer jsonb := '{}';
  box text;
begin
  foreach box in array '{shift,off_shift,no_timer}'::text[] loop
    if typed -> box = 'true' then
      answer := answer || jsonb_build_object(box, true);
    end if;
  end loop;
  -- Nothing can happen in both.
  perform app.need(not answer ?& '{shift,off_shift}', 'valid');
  foreach box in array '{days,pc_use,ownership}'::text[] loop
    if coalesce(typed -> box, 'null') <> 'null' then
      perform app.need(jsonb_typeof(typed -> box) = 'array' and jsonb_array_length(typed -> box) > 0
        and not exists (select from jsonb_array_elements_text(typed -> box) v where v <> all (case box
          when 'days' then '{1,2,3,4,5,6,7}' when 'pc_use' then '{personal,multi_user,shared}' else '{company,employee}' end::text[])), 'valid');
      answer := answer || jsonb_build_object(box, (select jsonb_agg(distinct v.value) from jsonb_array_elements(typed -> box) v));
    end if;
  end loop;
  if coalesce(typed -> 'app', 'null') <> 'null' then
    perform app.need(trim(typed ->> 'app') <> '' and char_length(trim(typed ->> 'app')) <= 120, 'valid');
    answer := answer || jsonb_build_object('app', trim(typed ->> 'app'));
  end if;
  perform app.need(answer <> '{}', 'valid');
  return answer;
end $$;

/* Whom the emails go to: `users` and `addresses`. Someone who signs in here is a person, however they were typed. */
create function app.typed_recipients(customer uuid, typed jsonb, out users uuid[], out addresses text[])
language plpgsql stable set search_path = '' as $$
begin
  if jsonb_typeof(typed -> 'users') is distinct from 'array' or jsonb_typeof(typed -> 'addresses') is distinct from 'array'
    or exists (select from jsonb_array_elements_text(typed -> 'users') u where not pg_input_is_valid(u, 'uuid') or not exists (
      select from public.users p where p.entity_id = customer and p.id = u::uuid))
    or exists (select from jsonb_array_elements_text(typed -> 'addresses') a
      where char_length(a) > 254 or a !~ '^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>".]{2,}$')
  then
    raise exception 'invalid: recipients';
  end if;
  users := array(
    select u.id from public.users u where u.entity_id = customer and u.status <> 'deactivated' and exists (
      select from public.user_logins l where l.user_id = u.id and (typed -> 'users' ? u.id::text
        or l.email in (select lower(a) from jsonb_array_elements_text(typed -> 'addresses') a)))
    order by u.id);
  addresses := array(select distinct lower(a) from jsonb_array_elements_text(typed -> 'addresses') a
    where not exists (select from public.user_logins l where l.user_id = any (users) and l.email = lower(a)) order by 1);
  if cardinality(users) + cardinality(addresses) not between 1 and 50 then
    raise exception 'invalid: recipients';
  end if;
end $$;

/* Without the people and addresses of email_to, which have a table of their own. */
create function app.typed_actions(customer uuid, type text, typed jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  answer jsonb := '{}';
  box text;
  chosen uuid[];
begin
  perform app.need(jsonb_typeof(typed) = 'object', 'actions');
  for box in select * from jsonb_object_keys(typed) loop
    case
      when box = 'shots' then
        answer := answer || jsonb_build_object(box, app.number_between(typed, box, 1, 30));
      when box = 'rec' then
        answer := answer || jsonb_build_object(box, app.number_between(typed, box, 1, 10));
      when box = 'push_users' then
        perform app.need(jsonb_typeof(typed -> box) = 'array' and jsonb_array_length(typed -> box) <= 50 and not exists (
          select from jsonb_array_elements_text(typed -> box) u where not pg_input_is_valid(u, 'uuid')
            or not exists (select from public.users p where p.entity_id = customer and p.id = u::uuid)), 'actions');
        chosen := array(select u.id from public.users u where u.entity_id = customer and u.status <> 'deactivated' and typed -> box ? u.id::text
          and exists (select from public.user_logins l where l.user_id = u.id) order by u.id);
        perform app.need(cardinality(chosen) > 0, 'actions');
        answer := answer || jsonb_build_object(box, chosen);
      when box = 'email_to' then
        answer := answer || jsonb_build_object(box, true);
      else
        perform app.need(box in ('loc', 'shot1', 'warn', 'block', 'lock', 'email_manager', 'push_manager', 'push_employee', 'sms_manager')
          and jsonb_typeof(typed -> box) = 'boolean' and (box <> 'block' or type = 'web'), 'actions');
        if typed -> box = 'true' then
          answer := answer || jsonb_build_object(box, true);
        end if;
    end case;
  end loop;
  perform app.need(answer <> '{}', 'actions');
  return answer;
exception when raise_exception then
  raise exception 'invalid: actions';
end $$;

--------------------------------------------------------------------------------------------------------- 3. whom it covers

create function app.scope_people(customer uuid, picked public.scope_items[], only_monitored boolean) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select u.id from public.users u
    where u.entity_id = customer and u.status <> 'deactivated' and (u.is_monitored or not only_monitored)
      and u.id in (select app.items_people(array(select i from unnest(picked) i where i.side = 'include')))
      and u.id not in (select app.items_people(array(select i from unnest(picked) i where i.side = 'exclude'))));
$$;

/* The PCs on which it can work: those of these people, and the Shared ones that stand in the places. */
create function app.scope_pcs(customer uuid, picked public.scope_items[], people uuid[]) returns setof public.pcs
language sql stable set search_path = '' as $$
  select p.* from public.pcs p
  where p.entity_id = customer and p.seat_state = 'ok' and p.removed_at is null and (p.person_id = any (people)
    or (p.pc_use = 'shared' and p.area_id in (
      select app.items_areas(array(select i from unnest(picked) i where i.side = 'include'))
      except select app.items_areas(array(select i from unnest(picked) i where i.side = 'exclude'))))
    or exists (select from public.pc_accounts a where a.pc_id = p.id and a.person_id = any (people)));
$$;

drop function public.scope_preview(jsonb);
create function public.scope_preview(items jsonb, only_monitored boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right(case when only_monitored then 'rules.manage' else 'masters.manage' end);
  picked constant public.scope_items[] := app.typed_scope(me.entity_id, items);
  people constant uuid[] := app.scope_people(me.entity_id, picked, only_monitored);
begin
  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u),
        'location', l.name, 'mode', case when u.is_monitored then app.mode_of(u.id) end) order by u.first_name, u.last_name)
      from public.users u join public.locations l on l.id = u.home_location_id where u.id = any (people)), '[]'),
    'pcs', (select count(*) from app.scope_pcs(me.entity_id, picked, people)));
end $$;

create function app.items_of(rule public.rules) returns public.scope_items[]
language sql stable set search_path = '' as $$
  select array(select i from public.scope_items i where i.entity_id = rule.entity_id and i.scope_set_id = rule.scope_set_id order by i.created_at);
$$;

create function app.rule_state(rule public.rules) returns text
language sql stable set search_path = '' as $$
  select case
    when rule.valid_until < (select (now() at time zone e.time_zone)::date from public.entities e where e.id = rule.entity_id) then 'expired'
    when rule.is_on then 'active' else 'off' end;
$$;

create function app.tells_someone(rule public.rules) returns boolean
language sql immutable set search_path = '' as $$
  select rule.actions ?| '{email_manager,push_manager,push_users,email_to,push_employee,sms_manager}';
$$;

------------------------------------------------------------------------------------------------------ 4. a rule's own message

alter table app.message_events add column for_rules boolean not null default false;
comment on column app.message_events.for_rules is 'What a rule sends. Template Master shows each rule instead, with its own words.';
insert into app.message_events (place, key, channels, starts_on, can_wait, placeholders, bell, about_reader, for_rules) values
  (101, 'rule.fired', '{push,email,sms}', '{push,email,sms}', true, '{employee_name,display_name,employee_id,manager_name,pc_name,location_name,area_name,rule_name,what_happened,time,date,link,company_name,user_name}', '{rule_fired}', false, true),
  (102, 'rule.reminder', '{push}', '{push}', false, '{employee_name,display_name,employee_id,manager_name,pc_name,location_name,area_name,rule_name,what_happened,time,date,link,company_name,user_name}', '{rule_reminder}', true, true);

alter table public.message_templates drop constraint message_templates_channel_check, add constraint message_templates_channel_check
  check (channel in ('push', 'email', 'sms', 'push_employee'));
comment on column public.message_templates.event is 'One of app.message_events, or "rule." with the number of a rule.';
comment on column public.message_templates.channel is '"push_employee" is what a rule says to the person it is about.';

/* The switches that a rule stands for in Template Master. They are changed in the rule. */
create function app.rule_channels(rule public.rules) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('push', rule.actions ?| '{push_manager,push_users}', 'email', rule.actions ?| '{email_manager,email_to}',
    'sms', rule.actions ? 'sms_manager', 'push_employee', rule.actions ? 'push_employee');
$$;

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
      from app.message_events e where not e.for_rules)
    || (select coalesce(jsonb_agg(jsonb_build_object('key', 'rule.' || r.number, 'name', r.name, 'is_new', r.worded_at is null, 'on', app.rule_channels(r),
        'wording', (select coalesce(jsonb_object_agg(t.channel, jsonb_build_object('title', t.title, 'body', t.body, 'dlt_id', t.dlt_id)), '{}')
          from public.message_templates t where t.entity_id = me.entity_id and t.event = 'rule.' || r.number)) order by r.sequence desc), '[]')
      from public.rules r where r.entity_id = me.entity_id and r.deleted_at is null and app.tells_someone(r)));
end $$;

create or replace function app.check_wording(message app.message_events, channel text, typed jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  title constant text := typed ->> 'title';
  body constant text := typed ->> 'body';
  is_push constant boolean := channel in ('push', 'push_employee');
  unknown text;
begin
  perform app.need(channel = any (message.channels) or (channel = 'push_employee' and message.for_rules), channel);
  if channel <> 'sms' then
    perform app.need(trim(title) <> '' and title !~ '[\r\n]' and char_length(title) <= case when is_push then 50 else 200 end, channel || '.title');
  end if;
  perform app.need(trim(body, E' \r\n\t') <> '' and char_length(body) <= case when is_push then 160 when channel = 'sms' then 480 else 5000 end, channel || '.body');
  select trim(f[1]) into unknown from regexp_matches(concat_ws(' ', title, body), '\{\{([^{}]*)\}\}', 'g') f
    where trim(f[1]) <> all (message.placeholders) limit 1;
  if unknown is not null then
    raise exception 'unknown_placeholder: %', left(unknown, 60);
  end if;
  if channel = 'email' and message.needs is not null and body !~ ('\{\{\s*' || message.needs || '\s*\}\}') then
    raise exception 'needs_placeholder: %', message.needs;
  end if;
end $$;

create or replace function public.template_message_save(event text, wording jsonb, is_on jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  message app.message_events;
  rule public.rules;
  way text;
  typed jsonb;
  changed boolean := false;
begin
  select e.* into message from app.message_events e where e.key = template_message_save.event and not e.for_rules;
  if event like 'rule.%' then
    select r.* into rule from public.rules r where r.entity_id = me.entity_id and 'rule.' || r.number = template_message_save.event
      and r.deleted_at is null and app.tells_someone(r) for no key update;
    select e.* into message from app.message_events e where e.key = 'rule.fired' and rule.id is not null;
  end if;
  if message.key is null then
    raise exception 'not_found';
  end if;
  perform app.need(jsonb_typeof(wording) = 'object', 'wording');
  perform app.need(jsonb_typeof(is_on) = 'object', 'is_on');
  for way, typed in select * from jsonb_each(wording) loop
    if typed = 'null' then
      delete from public.message_templates t where t.entity_id = me.entity_id and t.event = template_message_save.event and t.channel = way;
      changed := changed or found;
      continue;
    end if;
    perform app.check_wording(message, way, typed);
    perform app.need(way <> 'sms' or coalesce(typed ->> 'dlt_id', '') ~ '^[0-9A-Za-z-]{0,40}$', 'sms.dlt_id');
    insert into public.message_templates as t (entity_id, event, channel, title, body, dlt_id)
      values (me.entity_id, template_message_save.event, way, case when way <> 'sms' then trim(typed ->> 'title') end, typed ->> 'body',
        case when way = 'sms' then nullif(typed ->> 'dlt_id', '') end)
      on conflict on constraint message_templates_entity_id_event_channel_key do update set title = excluded.title, body = excluded.body, dlt_id = excluded.dlt_id
      where (t.title, t.body, t.dlt_id) is distinct from (excluded.title, excluded.body, excluded.dlt_id);
    changed := changed or found;
  end loop;
  for way, typed in select * from jsonb_each(is_on) loop
    -- Who is told, and how, is chosen in the rule.
    perform app.need(rule.id is null and way = any (message.channels) and jsonb_typeof(typed) = 'boolean', way);
    perform app.need(not (way = 'email' and message.email_locked) or typed = 'true', way);
    if message.key = 'signin.failed_web' then
      -- The switch of Security and sign-in, with its own right and its own line in the audit trail.
      perform public.wrong_password_email_save(typed::boolean);
    else
      changed := app.set_message_switch(me.entity_id, null, message.key, way, typed::boolean) or changed;
    end if;
  end loop;
  update public.rules r set worded_at = now() where r.id = rule.id and r.worded_at is null;
  if changed then
    perform app.write_audit(me.entity_id, me.id, 'Message wording changed', 'message', null, null, null, event);
  end if;
end $$;

------------------------------------------------------------------------------------------------- 5. making and changing one

/* A rule as people know it, for the audit trail. An address outside the company is only counted: each has a line of its own. */
create function app.rule_facts(rule public.rules) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('name', rule.name, 'type', rule.type, 'trigger', rule.trigger, 'valid', rule.valid_mode,
    'valid_until', rule.valid_until, 'conditions', nullif(rule.conditions, '{}'), 'actions', rule.actions,
    'applies_to', (select jsonb_agg(concat_ws(' ', i.side, i.kind, app.item_words(i),
        case when i.kind = 'same_area' then '(' || (select string_agg(p.name, ', ') from jsonb_array_elements_text(app.item_places(i)) p (name)) || ')' end)
      order by i.side desc, i.created_at) from unnest(app.items_of(rule)) i),
    'emails_to', (select jsonb_agg(app.full_name(u) order by u.first_name, u.id) from public.email_recipients e join public.users u on u.id = e.user_id
      where e.entity_id = rule.entity_id and e.rule_id = rule.id),
    'outside_addresses', (select nullif(count(*), 0) from public.email_recipients e where e.entity_id = rule.entity_id and e.rule_id = rule.id
      and e.outside_email is not null)));
$$;

create function app.rule_to_change(me public.users, rule uuid) returns public.rules
language plpgsql set search_path = '' as $$
declare
  found_rule public.rules;
begin
  select r.* into found_rule from public.rules r where r.entity_id = me.entity_id and r.id = rule and r.deleted_at is null for update;
  if found_rule.id is null then
    raise exception 'not_found';
  end if;
  return found_rule;
end $$;

create function public.rule_save(rule uuid, typed jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.manage');
  was public.rules;
  now_is public.rules;
  was_facts jsonb;
  facts jsonb;
  picked public.scope_items[];
  people record;
  line record;
  addresses_before constant text[] := array(select e.outside_email from public.email_recipients e where e.entity_id = me.entity_id
    and e.rule_id = rule_save.rule and e.outside_email is not null);
begin
  if rule is not null then
    was := app.rule_to_change(me, rule);
    was_facts := app.rule_facts(was);
  elsif (select count(*) >= 100 from public.rules r where r.entity_id = me.entity_id and r.deleted_at is null) then
    raise exception 'limit_reached';
  end if;
  now_is := was;
  now_is.name := app.typed('name', typed ->> 'name', 1, 80);
  now_is.type := typed ->> 'type';
  perform app.need(now_is.type in ('web', 'word', 'idle', 'late', 'hours', 'usb', 'signin', 'priv', 'offline', 'pattern', 'tamper', 'clip'), 'type');
  now_is.trigger := app.typed_trigger(now_is.type, typed -> 'trigger');
  picked := app.typed_scope(me.entity_id, typed -> 'scope');
  perform app.need(exists (select from unnest(picked) i where i.side = 'include'), 'scope');
  now_is.valid_mode := typed ->> 'valid_mode';
  perform app.need(now_is.valid_mode in ('always', 'until', 'while'), 'valid');
  now_is.valid_until := case when now_is.valid_mode = 'until' then app.typed_date('valid', typed ->> 'valid_until') end;
  if now_is.valid_mode = 'until' then
    -- A rule that ended may be saved again as it is, for another word in its name.
    perform app.need(now_is.valid_until = was.valid_until
      or now_is.valid_until >= (select (now() at time zone e.time_zone)::date from public.entities e where e.id = me.entity_id), 'valid');
  end if;
  now_is.conditions := case when now_is.valid_mode = 'while' then app.typed_conditions(typed -> 'conditions') else '{}' end;
  now_is.actions := app.typed_actions(me.entity_id, now_is.type, typed -> 'actions');
  if now_is.actions ? 'email_to' then
    begin
      select * into people from app.typed_recipients(me.entity_id, typed -> 'actions' -> 'email_to');
    exception when raise_exception then
      raise exception 'invalid: actions';
    end;
  else
    select '{}'::uuid[] as users, '{}'::text[] as addresses into people;
  end if;

  if was.id is null then
    now_is.id := gen_random_uuid();
    insert into public.scope_sets (entity_id) values (me.entity_id) returning id into now_is.scope_set_id;
    insert into public.rules (id, entity_id, sequence, name, type, trigger, scope_set_id, valid_mode, valid_until, conditions, actions)
      values (now_is.id, me.entity_id, app.next_number(me.entity_id, 'rule'), now_is.name, now_is.type, now_is.trigger, now_is.scope_set_id,
        now_is.valid_mode, now_is.valid_until, now_is.conditions, now_is.actions) returning * into now_is;
  else
    update public.rules r set name = now_is.name, type = now_is.type, trigger = now_is.trigger, valid_mode = now_is.valid_mode,
        valid_until = now_is.valid_until, conditions = now_is.conditions, actions = now_is.actions
      where r.id = was.id returning * into now_is;
    delete from public.scope_items i where i.entity_id = me.entity_id and i.scope_set_id = now_is.scope_set_id;
  end if;
  insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id, location_ids, created_at)
    select me.entity_id, now_is.scope_set_id, i.side, i.kind, i.target_id, i.location_ids, i.created_at from unnest(picked) i;

  delete from public.email_recipients e where e.entity_id = me.entity_id and e.rule_id = now_is.id
    and not coalesce(e.user_id = any (people.users), e.outside_email = any (people.addresses));
  insert into public.email_recipients (entity_id, rule_id, user_id, outside_email)
    select me.entity_id, now_is.id, u, null from unnest(people.users) u
    union all select me.entity_id, now_is.id, null, a from unnest(people.addresses) a on conflict do nothing;

  facts := app.rule_facts(now_is);
  if facts is distinct from was_facts then
    update public.rules r set changed_at = now() where r.id = now_is.id;
    perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Rule created' else 'Rule changed' end, 'rule', now_is.id,
      case when was.id is not null then app.only_changes(was_facts, facts) end,
      case when was.id is not null then app.only_changes(facts, was_facts) else facts end, now_is.name);
  end if;
  -- The trail keeps no one's address, so it says which company it is at.
  for line in select a.address, true as is_new from unnest(people.addresses) a (address) where a.address <> all (addresses_before)
      union all select a.address, false from unnest(addresses_before) a (address) where a.address <> all (people.addresses) order by 2 desc, 1 loop
    perform app.write_audit(me.entity_id, me.id, case when line.is_new then 'Rule recipient added' else 'Rule recipient removed' end, 'rule', now_is.id,
      null, null, now_is.name || ' · an address at ' || split_part(line.address, '@', 2));
  end loop;
  return jsonb_build_object('id', now_is.id, 'number', now_is.number, 'offline', (
    select count(*) from app.scope_pcs(me.entity_id, picked, app.scope_people(me.entity_id, picked, true)) p
      where coalesce(p.last_seen_at < now() - interval '2 minutes', true)));
end $$;

create function public.rule_toggle(rule uuid, is_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.manage');
  was constant public.rules := app.rule_to_change(me, rule);
begin
  perform app.need(is_on is not null, 'is_on');
  if was.is_on = rule_toggle.is_on then
    return;
  end if;
  update public.rules r set is_on = rule_toggle.is_on, changed_at = now() where r.id = was.id;
  perform app.write_audit(me.entity_id, me.id, 'Rule changed', 'rule', was.id, null, null, was.name || case when rule_toggle.is_on then ' on' else ' off' end);
end $$;

create function public.rule_delete(rule uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.manage');
  was constant public.rules := app.rule_to_change(me, rule);
begin
  perform app.write_audit(me.entity_id, me.id, 'Rule deleted', 'rule', was.id, app.rule_facts(was), null, was.name);
  update public.rules r set deleted_at = now(), changed_at = now() where r.id = was.id;
  delete from public.email_recipients e where e.entity_id = me.entity_id and e.rule_id = was.id;
  delete from public.message_templates t where t.entity_id = me.entity_id and t.event = 'rule.' || was.number;
end $$;

------------------------------------------------------------------------------------------------------------ 6. the two pages

create function app.rule_line(r public.rules) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'number', r.number, 'name', r.name, 'type', r.type, 'trigger', r.trigger, 'valid_mode', r.valid_mode,
    'valid_until', r.valid_until, 'conditions', r.conditions, 'is_on', r.is_on, 'state', app.rule_state(r), 'last_fired_at', r.last_fired_at,
    'last_fired_for', (select app.full_name(u) from public.users u where u.id = r.last_fired_for),
    'actions', r.actions
      || case when r.actions ? 'push_users' then jsonb_build_object('push_users', (
        select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u)) order by u.first_name, u.last_name, u.id), '[]')
        from public.users u where u.entity_id = r.entity_id and r.actions -> 'push_users' ? u.id::text)) else '{}' end
      || case when r.actions ? 'email_to' then (
        select jsonb_build_object('email_to', jsonb_build_object(
          'users', coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u), 'email', l.email) order by u.first_name, u.last_name, u.id)
            filter (where u.id is not null), '[]'),
          'addresses', coalesce(jsonb_agg(e.outside_email order by e.outside_email) filter (where e.outside_email is not null), '[]')))
        from public.email_recipients e left join public.users u on u.id = e.user_id left join public.user_logins l on l.user_id = u.id
        where e.entity_id = r.entity_id and e.rule_id = r.id) else '{}' end,
    'scope', (select coalesce(jsonb_agg(jsonb_build_object('side', i.side, 'kind', i.kind, 'target_id', i.target_id,
        'location_ids', i.location_ids, 'places', case when seen then app.item_places(i) end,
        'label', case when seen then app.item_words(i) end) order by i.created_at), '[]')
      from unnest(app.items_of(r)) i, lateral (select case i.kind
          when 'location' then i.target_id = any ((select app.my_location_ids())::uuid[])
          when 'team' then i.target_id = any ((select app.my_team_ids())::uuid[])
          when 'person' then i.target_id = any ((select app.my_person_ids())::uuid[])
          when 'area' then i.target_id = any ((select app.my_area_ids())::uuid[])
          when 'same_area' then i.location_ids <@ (select app.my_location_ids())::uuid[] end) one (seen)));
$$;

create function public.rules_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.view');
  waiting text[];
begin
  waiting := array(select distinct p.number from public.rules r
      cross join lateral (select app.items_of(r) as items offset 0) i
      cross join lateral app.scope_pcs(me.entity_id, i.items, app.scope_people(me.entity_id, i.items, true)) p
    where r.entity_id = me.entity_id and p.last_seen_at < r.changed_at
      -- A new PC, and one that comes back, hears of everything at its first check-in.
      and r.changed_at > now() - interval '30 days' order by p.number);
  return jsonb_build_object(
    'may_change', app.can('rules.manage'),
    'figures', (select jsonb_build_object('active', count(*) filter (where s.state = 'active'), 'not_active', count(*) filter (where s.state <> 'active'),
        'waiting', cardinality(waiting), 'waiting_pcs', to_jsonb(waiting[1:3]))
      from public.rules r cross join lateral (select app.rule_state(r) as state) s where r.entity_id = me.entity_id and r.deleted_at is null),
    'rules', (select coalesce(jsonb_agg(app.rule_line(r) || jsonb_build_object('people', c.people) order by r.sequence desc), '[]')
      from public.rules r cross join lateral (select cardinality(app.scope_people(me.entity_id, app.items_of(r), true)) as people) c
      where r.entity_id = me.entity_id and r.deleted_at is null));
end $$;

/* One rule with what its page needs. Without a number: what the page for a new one needs. */
create function public.rule_page(number text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.view');
  one public.rules;
begin
  if number is not null then
    select r.* into one from public.rules r where r.entity_id = me.entity_id and r.number = rule_page.number and r.deleted_at is null;
    if one.id is null then
      raise exception 'not_found';
    end if;
  end if;
  return jsonb_build_object(
    'may_change', app.can('rules.manage'),
    'rule', case when one.id is not null then app.rule_line(one) end,
    'company', (select jsonb_build_object('clipboard', e.clipboard_since is not null, 'location', e.location_since is not null,
        'private_limit', e.private_limit_minutes, 'channels', (select jsonb_object_agg(c.name, coalesce(s.is_on, c.name <> 'sms'))
          from unnest('{push,email,sms}'::text[]) c (name) left join public.notification_settings s
            on s.entity_id = e.id and s.user_id is null and s.event is null and s.channel = c.name))
      from public.entities e where e.id = me.entity_id),
    'categories', (select jsonb_agg(c.name order by c.place) from app.site_categories c),
    'can_push', case when app.can('rules.manage') then (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u))
        order by u.first_name, u.last_name, u.id), '[]')
      from public.users u join public.user_logins l on l.user_id = u.id where u.entity_id = me.entity_id and u.status = 'active') else '[]' end);
end $$;

/* The company's own people, for the box in which someone chooses who gets an email (03-screens.md section 9.2). */
create function public.email_people(typed text, without uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.manage');
  words constant text[] := array(select lower(w) from regexp_split_to_table(left(typed, 200), '\s+') w where w <> '');
begin
  if cardinality(words) = 0 then
    return '{"people": [], "more": 0}';
  end if;
  return (
    with fits as (
      select u.id, app.full_name(u) as name, l.email, u.title, lower(app.full_name(u)) as sorted
      from public.users u join public.user_logins l on l.user_id = u.id
      where u.entity_id = me.entity_id and u.status = 'active' and u.id <> all (coalesce(without, '{}'))
        and not exists (select from unnest(words) w where strpos(lower(concat_ws(' ', app.full_name(u), u.preferred_name, l.username,
          case when strpos(w, '@') > 0 then l.email else split_part(l.email, '@', 1) end, u.employee_id, u.title)), w) = 0)
    ),
    best as (select f.*, starts_with(f.sorted, words[1]) as starts from fits f order by starts desc, f.sorted, f.id limit 8)
    select jsonb_build_object('people', coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'email', b.email, 'title', b.title)
        order by b.starts desc, b.sorted, b.id), '[]'), 'more', greatest(0, (select count(*) from fits) - 8)) from best b);
end $$;

/* Whether an app or a site that was in front is what a rule watches for. */
create function app.is_target(target text, app_name text, site_host text) returns boolean
language sql stable set search_path = '' as $$
  select case
    when target like 'Category: %' then exists (select from app.site_categories c cross join unnest(c.sites) s (site)
      where c.name = substr(target, 11) and (site_host = s.site or site_host like '%.' || s.site))
    when target ~ '^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$' then site_host = target or site_host like '%.' || target
    else strpos(lower(app_name), lower(target)) > 0 end;
$$;

/* How often it would have fired yesterday, from what is known of that day. Null: only the PC itself could have said. */
create function app.would_have_fired(customer uuid, people uuid[], pcs uuid[], type text, trigger jsonb) returns int
language plpgsql stable set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
#variable_conflict use_variable
declare
  zone constant text := (select e.time_zone from public.entities e where e.id = customer);
  day constant date := (now() at time zone zone)::date - 1;
  since constant timestamptz := day::timestamp at time zone zone;
  until constant timestamptz := (day + 1)::timestamp at time zone zone;
  minutes constant int := (trigger ->> 'minutes')::int;
begin
  case type
    when 'web' then
      return (with pieces as (
          select a.pc_id, a.started_at, a.ended_at, a.started_at > max(a.ended_at) over (partition by a.pc_id order by a.started_at, a.id
            rows between unbounded preceding and 1 preceding) + interval '30 seconds' as begins
          from public.app_usage a where a.entity_id = customer and a.pc_id = any (pcs) and a.started_at >= since and a.started_at < until
            and app.is_target(trigger ->> 'what', a.app_name, a.site_host)),
        runs as (select p.*, count(*) filter (where p.begins) over (partition by p.pc_id order by p.started_at, p.ended_at) as run from pieces p)
        select count(*) from (select from runs r group by r.pc_id, r.run
          having extract(epoch from sum(r.ended_at - r.started_at)) >= minutes * 60) long);
    when 'idle' then
      return (with still as (
          select m.pc_id, m.minute_at - row_number() over (partition by m.pc_id order by m.minute_at) * interval '1 minute' as run
          from public.activity_minutes m where m.entity_id = customer and m.pc_id = any (pcs) and m.minute_at >= since and m.minute_at < until
            and m.state = 'idle')
        select count(*) from (select from still s group by s.pc_id, s.run having count(*) > minutes) long);
    when 'late' then
      return (select count(*) filter (where d.first_at > d.shift_from + minutes * interval '1 minute')
          + count(*) filter (where d.last_at < d.shift_to - minutes * interval '1 minute')
        from public.daily_summaries d where d.entity_id = customer and d.person_id = any (people) and d.day = would_have_fired.day);
    when 'hours' then
      return (select count(distinct (m.pc_id, m.person_id)) from public.activity_minutes m
        where m.entity_id = customer and m.pc_id = any (pcs) and m.minute_at >= since and m.minute_at < until and m.state = 'active'
          and app.in_hours((m.minute_at at time zone zone)::time, (trigger ->> 'from')::time, (trigger ->> 'to')::time));
    when 'usb' then
      return (select count(*) from public.usb_events e where trigger -> 'kinds' ? 'storage' and e.entity_id = customer and e.pc_id = any (pcs)
          and e.is_plugged_in and e.happened_at >= since and e.happened_at < until)
        + (select count(*) from public.print_jobs e where trigger -> 'kinds' ? 'printing' and e.entity_id = customer and e.pc_id = any (pcs)
          and e.printed_at >= since and e.printed_at < until)
        + (select count(*) from public.scan_events e where trigger -> 'kinds' ? 'scanning' and e.entity_id = customer and e.pc_id = any (pcs)
          and e.happened_at >= since and e.happened_at < until);
    when 'signin' then
      return (select count(*) from (select count(*) over (partition by e.pc_id order by e.happened_at
            range between minutes * interval '1 minute' preceding and current row) as together
          from public.failed_signins e where e.entity_id = customer and e.pc_id = any (pcs) and e.happened_at >= since and e.happened_at < until) t
        where t.together = (trigger ->> 'tries')::int);
    when 'priv' then
      return (select count(*) from public.daily_summaries d where d.entity_id = customer and d.person_id = any (people)
        and d.day = would_have_fired.day and d.private_min > minutes);
    when 'clip' then
      return (select count(*) from public.clipboard_events e where e.entity_id = customer and e.pc_id = any (pcs) and e.happened_at >= since
        and e.happened_at < until and strpos(lower(e.copied_text), lower(trigger ->> 'what')) > 0);
    else
      return null;
  end case;
end $$;

create function app.in_hours(clock time, since time, until time) returns boolean
language sql immutable set search_path = '' as $$
  select case when since < until then clock >= since and clock < until else clock >= since or clock < until end;
$$;

create function public.rule_preview(type text, trigger jsonb, items jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('rules.manage');
  picked constant public.scope_items[] := app.typed_scope(me.entity_id, items);
  people constant uuid[] := app.scope_people(me.entity_id, picked, true);
  pcs constant uuid[] := array(select p.id from app.scope_pcs(me.entity_id, picked, people) p);
  offline text[];
  checked jsonb;
begin
  -- Half filled in, it has no number yet.
  begin
    checked := app.typed_trigger(rule_preview.type, rule_preview.trigger);
  exception when raise_exception then
    checked := null;
  end;
  offline := array(select p.number from public.pcs p where p.id = any (pcs) and coalesce(p.last_seen_at < now() - interval '2 minutes', true) order by p.sequence);
  return jsonb_build_object(
    'people', cardinality(people), 'pcs', cardinality(pcs),
    'background', (select count(*) from unnest(people) u where app.mode_of(u) = 'background'),
    'offline', to_jsonb(offline[1:3]), 'offline_count', cardinality(offline),
    'employee_owned', (select count(*) from public.pcs p where p.id = any (pcs) and p.ownership = 'employee'),
    'no_manager', (select count(*) from public.users u where u.id = any (people) and not exists (
      select from public.users m where m.id = u.reporting_manager_id and m.status = 'active')),
    'would_have_fired', case when checked is not null then app.would_have_fired(me.entity_id, people, pcs, rule_preview.type, checked) end);
end $$;

revoke execute on function public.rule_save(uuid, jsonb), public.rule_toggle(uuid, boolean), public.rule_delete(uuid), public.rules_page(),
  public.rule_page(text), public.email_people(text, uuid[]), public.rule_preview(text, jsonb, jsonb), public.scope_preview(jsonb, boolean) from public;
grant execute on function public.rule_save(uuid, jsonb), public.rule_toggle(uuid, boolean), public.rule_delete(uuid), public.rules_page(),
  public.rule_page(text), public.email_people(text, uuid[]), public.rule_preview(text, jsonb, jsonb), public.scope_preview(jsonb, boolean) to authenticated;
