-- M18: a rule that blocks a site or an app, and what happens when that isn't possible.
-- The program on the PC blocks. It says of each firing how that went, in `block`: `done` (it didn't open, or was closed),
-- `again` (it was tried again while it was still blocked), `failed` (it opened all the same) or `unseen` (a browser or a VPN
-- was used in which sites can't be seen).

/* How a block failed. Null when it worked, or when nothing was to be blocked. */
create function app.not_blocked(facts jsonb) returns text
language sql immutable set search_path = '' as $$
  select case when facts ->> 'block' in ('failed', 'unseen') then facts ->> 'block' end;
$$;

/* A word of one or two letters is in the name of nearly every app. DayDesk's own sites stay open: people see there what is kept about them. */
create function app.check_block() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.need(char_length(trim(new.trigger ->> 'what')) >= 3 and new.trigger ->> 'what' !~* '(^|\.)daydesk\.in$|^daydesk', 'trigger');
  return new;
end $$;
create trigger check_block before insert or update of trigger, actions on public.rules
  for each row when (new.type = 'web' and new.actions ? 'block') execute function app.check_block();

/* A rule that blocks has a message too, for when that fails. */
create or replace function app.tells_someone(rule public.rules) returns boolean
language sql immutable set search_path = '' as $$
  select rule.actions ?| '{email_manager,push_manager,push_users,email_to,push_employee,sms_manager,block}';
$$;
create function app.names_someone(rule public.rules) returns boolean
language sql immutable set search_path = '' as $$
  select rule.actions ?| '{email_manager,push_manager,push_users,email_to}';
$$;
create or replace function app.rule_channels(rule public.rules) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('push', rule.actions ?| '{push_manager,push_users}' or falls_back, 'email', rule.actions ?| '{email_manager,email_to}' or falls_back,
    'sms', rule.actions ? 'sms_manager', 'push_employee', rule.actions ? 'push_employee')
  from (select rule.actions ? 'block' and not app.names_someone(rule)) f (falls_back);
$$;

/* What a PC is told of a rule. */
create or replace function app.rule_for_pc(rule public.rules, pictures boolean, shows boolean, hours jsonb, zone text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', rule.id, 'type', rule.type)
    || case rule.type
      when 'web' then jsonb_build_object('minutes', rule.trigger -> 'minutes') || app.target_for_pc(rule.trigger ->> 'what')
      when 'word' then jsonb_strip_nulls(jsonb_build_object('words', rule.trigger ->> 'what', 'in', (
        select jsonb_agg(app.target_for_pc(app.typed_target(p.name)) order by p.place)
        from regexp_split_to_table(rule.trigger ->> 'apps', ',') with ordinality p (name, place) where trim(p.name) <> '')))
      when 'clip' then jsonb_build_object('words', rule.trigger ->> 'what')
      else rule.trigger end
    || jsonb_strip_nulls(jsonb_build_object(
      'during', case when rule.conditions ? 'shift' then hours end,
      'outside', case when rule.conditions ? 'off_shift' then hours end,
      'days', rule.conditions -> 'days',
      'zone', case when rule.type = 'hours' or rule.conditions ?| '{shift,off_shift,days}'
        -- What is blocked after some minutes opens again at midnight.
        or (rule.actions ? 'block' and rule.trigger ->> 'minutes' <> '0') then zone end,
      'until', case when rule.valid_until is not null then
        (rule.valid_until + 1)::timestamp at time zone (select e.time_zone from public.entities e where e.id = rule.entity_id) end,
      'noTimer', case when rule.conditions ? 'no_timer' then true end,
      'whenApp', case when rule.conditions ? 'app' then app.target_for_pc(app.typed_target(rule.conditions ->> 'app')) end))
    || jsonb_build_object('do', app.rule_do(rule, pictures, shows));
$$;

/* One firing. Several within 10 minutes are one alert. */
create or replace function app.fire_rule(rule public.rules, pc public.pcs, person uuid, at timestamptz, facts jsonb, once text default null, sent uuid default null)
returns void
language plpgsql set search_path = '' as $$
declare
  fire public.rule_fires;
  alert uuid;
  is_new boolean := false;
  open constant text := app.not_blocked(facts);
begin
  fire.id := gen_random_uuid();
  insert into public.rule_fires (id, entity_id, rule_id, pc_id, sent_id, person_id, location_id, area_id, fired_at, for_pc, once, what, place_wanted)
    select fire.id, rule.entity_id, rule.id, pc.id, coalesce(sent, fire.id), person, pc.location_id, pc.area_id, at, sent is null, fire_rule.once, facts ->> 'what',
      rule.actions ? 'loc' and pc.ownership = 'company' and coalesce(e.location_since <= at, false)
    from public.entities e where e.id = rule.entity_id on conflict do nothing returning * into fire;
  if fire.id is null then
    return;
  end if;
  update public.alerts a set count = a.count + 1 where a.id = (
      select b.id from public.alerts b where b.entity_id = rule.entity_id and b.rule_id = rule.id and b.pc_id = pc.id
        and b.person_id is not distinct from person and b.state <> 'resolved'
        -- A site that opened after all is news, also right after one that didn't.
        and app.not_blocked(b.detail) is not distinct from open
        and b.fired_at > at - interval '10 minutes' and b.fired_at < at + interval '10 minutes' order by b.fired_at desc limit 1)
    returning a.id into alert;
  if alert is null then
    is_new := true;
    -- What a rule watches for can be a private word, so only its name is said. A site can be named: it is no secret to whoever was on it.
    insert into public.alerts (entity_id, pc_id, person_id, type, rule_id, fired_at, detail)
      values (rule.entity_id, pc.id, person, 'rule', rule.id, at, jsonb_build_object('rule', rule.name, 'number', rule.number, 'rule_type', rule.type)
        || (rule.trigger - '{what,apps,kinds}'::text[]) || jsonb_strip_nulls(facts))
      returning id into alert;
  end if;
  if alert is null then
    -- Silenced for today.
    delete from public.rule_fires f where f.id = fire.id;
    return;
  end if;
  update public.rule_fires f set alert_id = alert, is_told = is_new
      and (open is not null or app.names_someone(rule) or rule.actions ?| '{push_employee,sms_manager}') where f.id = fire.id;
end $$;

create or replace function app.save_fires(pc public.pcs, logs jsonb) returns uuid[]
language plpgsql set search_path = '' as $$
declare
  fires constant jsonb := coalesce(nullif(logs -> 'ruleFires', 'null'), '[]');
  answers constant jsonb := coalesce(nullif(logs -> 'ruleAnswers', 'null'), '[]');
  near constant text := nullif(left(trim(logs ->> 'place'), 120), '');
  item record;
  who record;
  rule public.rules;
  there public.pcs;
  refused uuid[] := '{}';
  blocked text;
begin
  perform app.check_list(fires, 100, true);
  perform app.check_list(answers, 100, true);
  -- A copied key can't fill the database. A PC keeps them and tries again later.
  if jsonb_array_length(fires) > 0 and (select count(*) >= 300 from public.rule_fires f where f.entity_id = pc.entity_id and f.pc_id = pc.id
      and not f.for_pc and f.fired_at > now() - interval '11 days' and f.created_at > now() - interval '1 hour') then
    raise exception 'limit_reached';
  end if;
  for item in select distinct on (f ->> 'rule', v.at, v.id) v.*, f ->> 'rule' as rule, f ->> 'account' as account, app.short_text(f, 'what') as what, f ->> 'block' as block
      from jsonb_array_elements(fires) f
      cross join lateral (select (f ->> 'id')::uuid as id, least(app.moment(f, 'at'), now()) as at, app.moment(f, 'at') as said_at) v
      order by f ->> 'rule', v.at, v.id loop
    continue when exists (select from public.rule_fires f where f.entity_id = pc.entity_id and f.pc_id = pc.id and f.sent_id = item.id);
    rule := null;
    if pg_input_is_valid(item.rule, 'uuid') then
      select r.* into rule from public.rules r where r.entity_id = pc.entity_id and r.id = item.rule::uuid and coalesce(r.deleted_at > item.at, true);
    end if;
    select * into who from app.credit(pc.id, item.account, item.at);
    there := pc;
    there.location_id := who.location_id;
    there.area_id := who.area_id;
    if rule.id is null or who.location_id is null or not coalesce(item.said_at < now() + interval '10 minutes' and item.at > now() - interval '10 days', false)
      or not app.is_for_pc(rule, pc) or not app.may_record(pc) or app.is_private(pc.id, pc.entity_id, item.at)
      or (rule.type = 'clip' and item.at < (select e.clipboard_since from public.entities e where e.id = pc.entity_id))
      or item.at < rule.created_at or (not rule.is_on and item.at >= rule.changed_at)
      -- It follows its settings, so what changed since isn't its fault.
      or (item.at >= rule.active_since and not (coalesce(item.at < (rule.valid_until + 1)::timestamp
          at time zone (select e.time_zone from public.entities e where e.id = pc.entity_id), true) and app.covers(rule, pc, who.person_id)))
    then
      refused := refused || item.id;
      continue;
    end if;
    -- What the PC says of a block counts for as long as it may not have heard that the rule changed.
    blocked := case when rule.type = 'web' and (rule.actions ? 'block' or item.at < rule.changed_at) and (item.block in ('done', 'again', 'failed')
      or (item.block = 'unseen' and app.target_for_pc(rule.trigger ->> 'what') ? 'sites')) then item.block end;
    -- A program that doesn't say so didn't block it.
    if blocked is null and rule.actions ? 'block' and item.at >= rule.changed_at then
      blocked := 'failed';
    end if;
    perform app.fire_rule(rule, there, who.person_id, item.at, jsonb_build_object('block', blocked, 'what', case
      when rule.type = 'usb' then item.what
      -- The name of a browser or a VPN. An address or the title of a page has no place in it.
      when blocked = 'unseen' then case when char_length(item.what) <= 60 and item.what !~* '[/@:]|[a-z0-9-]\.[a-z]{2,}' then item.what end
      -- The site that it was, when it is one that the rule names. A title of a page never gets here.
      when rule.type = 'web' and app.is_target(rule.trigger ->> 'what', item.what, lower(item.what)) then item.what end), null, item.id);
  end loop;

  for item in select (a ->> 'id')::uuid as id, a ->> 'fire' as fire, app.shown_to(pc, a ->> 'account', now()) as person,
      nullif(left(trim(a ->> 'note'), 200), '') as note from jsonb_array_elements(answers) a loop
    update public.alerts a set detail = a.detail || jsonb_strip_nulls(jsonb_build_object('for_work', true, 'work_note', item.note))
      from public.rule_fires f where f.entity_id = pc.entity_id and f.pc_id = pc.id and f.sent_id::text = item.fire and f.person_id = item.person
        and a.entity_id = f.entity_id and a.id = f.alert_id;
    if not found then
      refused := refused || item.id;
    end if;
  end loop;

  if near is not null then
    with wanted as (
      update public.rule_fires f set place_wanted = false where f.entity_id = pc.entity_id and f.pc_id = pc.id and f.place_wanted
        and f.fired_at > now() - interval '1 day' returning f.*)
    insert into public.location_snapshots (entity_id, pc_id, person_id, location_id, area_id, happened_at, place)
      select distinct on (w.person_id) w.entity_id, w.pc_id, w.person_id, w.location_id, w.area_id, w.fired_at, near
      from wanted w join public.entities e on e.id = w.entity_id
      -- Where it is now says little about an hour ago.
      where w.fired_at > now() - interval '15 minutes' and e.location_since <= w.fired_at order by w.person_id, w.fired_at desc;
  end if;
  return refused;
end $$;

/* Everyone whom a rule names, each in the ways that it says. */
create or replace function app.tell_rule(alert public.alerts) returns void
language plpgsql set search_path = '' as $$
declare
  rule constant public.rules := (select r from public.rules r where r.id = alert.rule_id);
  facts constant jsonb := app.rule_message_facts(alert);
  subject constant uuid := alert.person_id;
  hidden constant boolean := coalesce(app.mode_of(subject) = 'background', false);
  manager constant uuid := (select m.id from public.users u join public.users m on m.id = u.reporting_manager_id and m.status = 'active'
    where u.id = subject and m.id <> u.id);
  -- A site that couldn't be blocked is never passed over. When the rule names nobody who can still be told, the reporting manager hears of it.
  falls_back constant boolean := app.not_blocked(alert.detail) is not null and not rule.actions ?| '{push_manager,email_manager}' and not exists (
      select from public.users u where u.entity_id = rule.entity_id and u.status = 'active' and u.id is distinct from subject
        and (rule.actions -> 'push_users' ? u.id::text or u.id in (select coalesce(e.user_id, app.person_at(e.entity_id, e.outside_email))
          from public.email_recipients e where e.entity_id = rule.entity_id and e.rule_id = rule.id)))
    and not exists (select from public.email_recipients e where e.entity_id = rule.entity_id and e.rule_id = rule.id and e.outside_email is not null
      and app.person_at(e.entity_id, e.outside_email) is null);
  manager_ways constant text[] := array_remove(array[case when falls_back or rule.actions ? 'push_manager' then 'push' end,
    case when falls_back or rule.actions ? 'email_manager' then 'email' end, case when rule.actions ? 'sms_manager' then 'sms' end], null);
  one record;
  way text;
  link text;
begin
  for one in
    with told as (
      select manager as reader, w as way from unnest(manager_ways) w where manager is not null
      -- With nobody to report to, the Admins see it in the app.
      union all select l.person_id, null from app.leaders(alert.entity_id) l where manager is null and cardinality(manager_ways) > 0
        and l.base in ('admin', 'super_admin') and l.person_id is distinct from subject
      union all select p::uuid, 'push' from jsonb_array_elements_text(rule.actions -> 'push_users') p
      -- An address can have become someone's since it was typed. Then it is about them as a person.
      union all select coalesce(e.user_id, app.person_at(e.entity_id, e.outside_email)), 'email' from public.email_recipients e
        where e.entity_id = rule.entity_id and e.rule_id = rule.id
      union all select subject, 'push' where subject is not null and rule.actions ? 'push_employee' and hidden)
    select u as person, array_remove(array_agg(distinct t.way), null) as ways from told t join public.users u on u.id = t.reader and u.status = 'active'
    group by u.id, u order by u.id
  loop
    if (one.person).id = subject and hidden then
      -- In Background mode nobody hears that they were noticed. The delivery log says that it was asked for.
      foreach way in array one.ways loop
        perform app.log_message(alert.entity_id, facts ->> 'own_event', way, subject, 'skipped');
      end loop;
      continue;
    end if;
    if (one.person).id = subject and rule.actions ? 'push_employee' then
      one.ways := array_remove(one.ways, 'push');
    end if;
    link := app.alert_link(alert, (one.person).id);
    -- Someone who doesn't monitor and only gets the email has nothing to open in the app.
    if (one.ways is distinct from '{email}' or link <> '/me-profile') and ((one.person).id is distinct from subject or cardinality(one.ways) > 0) then
      insert into public.notifications (entity_id, person_id, event, facts, link)
        values (alert.entity_id, (one.person).id, 'rule_fired', facts, link);
    end if;
    perform app.send(one.person, 'rule_fired', facts, link, one.ways);
  end loop;
  perform app.send_outside(alert.entity_id, e.outside_email, 'rule_fired', facts, '/mon-alerts?alert=' || alert.id)
    from public.email_recipients e where e.entity_id = rule.entity_id and e.rule_id = rule.id and e.outside_email is not null
      and app.person_at(e.entity_id, e.outside_email) is null;
  if subject is not null and app.has_my_day(subject) then
    if rule.actions ? 'push_employee' then
      perform app.notify(subject, 'rule_reminder', facts, '/me-alerts');
    else
      perform app.notify(subject, 'my_alert', facts, '/me-alerts', true);
    end if;
  end if;
end $$;
