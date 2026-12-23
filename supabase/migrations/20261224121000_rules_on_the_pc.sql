-- M17: rules at work. A PC hears what to watch for and says when it saw it. What only the site knows is judged here: a late start,
-- Private time, a PC that is silent, tampering. Each time makes one alert, tells whom the rule names, and lets the PC do its part.

--------------------------------------------------------------------------------------------------------------- 1. the tables

insert into app.alert_types (type, send_to, delivery, message, name) values ('rule', '{manager}', 'instant', 'rule.fired', 'Rule');
comment on table app.alert_types is 'What an alert can be about. One of a rule follows its rule, so it isn''t in Notifications.';

alter table public.alerts add column rule_id uuid,
  add foreign key (entity_id, rule_id) references public.rules (entity_id, id),
  add constraint alerts_of_rules check ((type = 'rule') = (rule_id is not null));
create index alerts_rule on public.alerts (entity_id, rule_id, fired_at desc) where rule_id is not null;
alter table public.screenshots add column rule_id uuid, add foreign key (entity_id, rule_id) references public.rules (entity_id, id);
create index screenshots_rule on public.screenshots (entity_id, rule_id, taken_at) where rule_id is not null;
alter table public.recordings add column rule_id uuid, add foreign key (entity_id, rule_id) references public.rules (entity_id, id);
create index recordings_rule on public.recordings (entity_id, rule_id, asked_at) where rule_id is not null;

create table public.rule_fires (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  rule_id uuid not null,
  pc_id uuid not null,
  sent_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  fired_at timestamptz not null,
  alert_id uuid,
  is_told boolean not null default false,
  for_pc boolean not null default false,
  place_wanted boolean not null default false,
  clip_id uuid,
  once text,
  what text,
  created_at timestamptz not null default now(),
  unique (entity_id, pc_id, sent_id),
  unique (rule_id, once),
  foreign key (entity_id, rule_id) references public.rules (entity_id, id),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, location_id, area_id) references public.areas (entity_id, location_id, id),
  foreign key (entity_id, alert_id) references public.alerts (entity_id, id) on delete set null (alert_id)
);
comment on table public.rule_fires is 'Each time that a rule fired. Several within 10 minutes share one alert.';
comment on column public.rule_fires.sent_id is 'The ID by which the PC knows it. What the site judged has its own ID here.';
comment on column public.rule_fires.for_pc is 'Judged by the site, so the PC still has to hear of it to do its part.';
comment on column public.rule_fires.once is 'What this can happen for only once, such as one day of one person.';
comment on column public.rule_fires.what is 'The site or the device that it was. Never a word that was seen or copied.';
create index rule_fires_time on public.rule_fires (entity_id, fired_at desc);
create index rule_fires_rule on public.rule_fires (entity_id, rule_id, fired_at desc);
create index rule_fires_pc on public.rule_fires (entity_id, pc_id, fired_at desc);
create index rule_fires_person on public.rule_fires (entity_id, person_id);
create index rule_fires_place on public.rule_fires (entity_id, location_id, area_id);
create index rule_fires_alert on public.rule_fires (entity_id, alert_id);
alter table public.rule_fires enable row level security;
create policy rule_fires_read on public.rule_fires for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('alerts.view'))
    and case when person_id is null then area_id = any ((select app.my_scope_area_ids())::uuid[])
      else person_id = any ((select app.my_person_ids())::uuid[]) and person_id <> (select app.my_user_id()) end);
grant select on public.rule_fires to authenticated;

alter table public.message_log drop constraint message_log_result_check, add constraint message_log_result_check
  check (result in ('sent', 'failed', 'not_allowed', 'waiting', 'skipped'));
comment on column public.message_log.event is 'One of app.message_events, or "rule." with the number of a rule.';

------------------------------------------------------------------------------------------- 2. whom a rule covers, and when it holds

/* The rules, also those that are off, about this person on this PC. With nobody known on it: about a Shared PC, or about what can happen before
   anybody signs in. What is asked of the person is asked once, because a PC checks in each minute. */
create function app.rules_about(pc public.pcs, person uuid, only_rule uuid default null) returns setof public.rules
language plpgsql stable set search_path = '' as $$
declare
  who public.users;
  place public.areas;
  teams uuid[];
  -- The Areas here that have the same name in another place.
  namesakes uuid[];
begin
  if person is not null then
    select u.* into who from public.users u where u.id = person;
    if not who.is_monitored or who.status = 'deactivated' then
      return;
    end if;
    teams := array(select m.team_id from public.team_members m where m.entity_id = pc.entity_id and m.user_id = person);
  end if;
  select a.* into place from public.areas a where a.id = case when person is not null then who.area_id else pc.area_id end;
  namesakes := array(select a.id from public.areas a where a.entity_id = pc.entity_id and lower(a.name) = lower(place.name));
  return query
    with items as (
      select i.scope_set_id, i.side from public.scope_items i where i.entity_id = pc.entity_id and case i.kind
        when 'all' then place.id is not null
        when 'location' then i.target_id = place.location_id
        when 'area' then i.target_id = place.id
        when 'same_area' then place.location_id = any (i.location_ids) and i.target_id = any (namesakes)
        when 'person' then i.target_id = person
        when 'team' then i.target_id = any (teams) end)
    select r.* from public.rules r where r.entity_id = pc.entity_id and coalesce(r.id = only_rule, true)
      and (person is not null or pc.pc_use = 'shared' or r.type in ('signin', 'tamper'))
      and not coalesce(not r.conditions -> 'pc_use' ? pc.pc_use, false) and not coalesce(not r.conditions -> 'ownership' ? pc.ownership, false)
      and exists (select from items i where i.scope_set_id = r.scope_set_id and i.side = 'include')
      and not exists (select from items i where i.scope_set_id = r.scope_set_id and i.side = 'exclude');
end $$;

create function app.covers(rule public.rules, pc public.pcs, person uuid) returns boolean
language sql stable set search_path = '' as $$ select exists (select from app.rules_about(pc, person, rule.id)); $$;

/* The rules that are on for this person on this PC. */
create function app.rules_over(pc public.pcs, person uuid) returns setof public.rules
language sql stable set search_path = '' as $$
  select r.* from app.rules_about(pc, person) r where r.deleted_at is null and r.is_on and app.rule_state(r) = 'active' order by r.sequence;
$$;

/* When someone works: `days` counts from Monday. Without a shift it is the week that DayDesk starts with. */
create function app.working_hours(person uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(
    (select jsonb_agg(distinct jsonb_build_object('days', '[1,2,3,4,5,6,7]'::jsonb, 'from', to_char(s.starts, 'HH24:MI'), 'to', to_char(s.ends, 'HH24:MI')))
      from public.team_members m join public.shifts s on s.entity_id = m.entity_id and s.team_id = m.team_id where m.user_id = person),
    '[{"days": [1,2,3,4,5,6], "from": "09:30", "to": "18:30"}]');
$$;

create function app.timer_runs(person uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from public.timer_entries e where e.entity_id = (select u.entity_id from public.users u where u.id = person)
    and e.person_id = person and e.state <> 'stopped' and app.open_kind(e) = 'work');
$$;

/* The conditions of a rule, for what the site judges. The PC judges its own. A night shift is of the `day` on which it began. */
create function app.rule_holds(rule public.rules, pc uuid, person uuid, at timestamptz, day date default null) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  here constant timestamp := at at time zone coalesce(app.zone_of(person, pc), 'Asia/Kolkata');
  works boolean;
  front public.app_usage;
begin
  if rule.conditions ?| '{shift,off_shift}' then
    works := exists (select from jsonb_array_elements(app.working_hours(person)) h
      where h -> 'days' @> to_jsonb(extract(isodow from here)::int) and app.in_hours(here::time, (h ->> 'from')::time, (h ->> 'to')::time));
    if works <> (rule.conditions ? 'shift') then
      return false;
    end if;
  end if;
  if rule.conditions ? 'days' and not rule.conditions -> 'days' @> to_jsonb(extract(isodow from coalesce(day, here::date))::int) then
    return false;
  end if;
  if rule.conditions ? 'no_timer' and app.timer_runs(person) then
    return false;
  end if;
  if rule.conditions ? 'app' then
    -- What was in front last. A PC sends that every 5 minutes.
    select a.* into front from public.app_usage a where a.entity_id = rule.entity_id and a.pc_id = pc and a.started_at <= at
      and a.started_at > at - interval '1 day' and a.ended_at > at - interval '10 minutes' order by a.started_at desc limit 1;
    return front.id is not null and app.is_target(app.typed_target(rule.conditions ->> 'app'), front.app_name, front.site_host);
  end if;
  return true;
end $$;

------------------------------------------------------------------------------------------------------- 3. what the PC is told

/* The part of the PC. Telling people and noting where it is are the site's. `pictures`: screenshots are on for this person. `shows`: they are
   in Interactive mode. In Background mode nothing is shown to them. */
create function app.rule_do(rule public.rules, pictures boolean, shows boolean) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    -- Nothing on the screen is kept in Private time, also not for the rule about it.
    'screenshot', case when pictures and rule.type <> 'priv' and rule.actions ? 'shot1' then true end,
    'screenshots', case when pictures and rule.type <> 'priv' then rule.actions -> 'shots' end,
    'record', case when pictures and rule.type <> 'priv' then rule.actions -> 'rec' end,
    'warn', case when shows and rule.actions ? 'warn' then true end,
    'block', case when rule.actions ? 'block' then true end,
    'lock', case when rule.actions ? 'lock' then true end));
$$;

/* What someone named, as a PC looks for it: `sites`, or a part of an app's name. */
create function app.target_for_pc(target text) returns jsonb
language sql stable set search_path = '' as $$
  select case when target like 'Category: %' then jsonb_build_object('sites', (select c.sites from app.site_categories c where c.name = substr(target, 11)))
    when target ~ '^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$' then jsonb_build_object('sites', jsonb_build_array(target))
    else jsonb_build_object('app', target) end;
$$;

create function app.rule_for_pc(rule public.rules, pictures boolean, shows boolean, hours jsonb, zone text) returns jsonb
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
      'zone', case when rule.type = 'hours' or rule.conditions ?| '{shift,off_shift,days}' then zone end,
      'until', case when rule.valid_until is not null then
        (rule.valid_until + 1)::timestamp at time zone (select e.time_zone from public.entities e where e.id = rule.entity_id) end,
      'noTimer', case when rule.conditions ? 'no_timer' then true end,
      'whenApp', case when rule.conditions ? 'app' then app.target_for_pc(app.typed_target(rule.conditions ->> 'app')) end))
    || jsonb_build_object('do', app.rule_do(rule, pictures, shows));
$$;

/* Whether a PC like this can watch for it. The other kinds are judged by the site. */
create function app.is_for_pc(rule public.rules, pc public.pcs) returns boolean
language sql stable set search_path = '' as $$
  select case rule.type when 'web' then true when 'word' then true when 'idle' then true when 'hours' then true
    -- As with those logs: nothing about the whole of someone's own PC.
    when 'usb' then pc.ownership = 'company'
    when 'signin' then pc.ownership = 'company' and pc.pc_use <> 'shared'
    when 'clip' then (select e.clipboard_since is not null from public.entities e where e.id = rule.entity_id)
    else false end;
$$;

create or replace function app.account_settings(pc public.pcs, person uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  account constant jsonb := app.account_settings(person);
  -- The same for every rule, so asked once.
  capture public.capture_settings;
  rules jsonb;
begin
  if account ->> 'record' is distinct from 'true' then
    return account;
  end if;
  capture := app.capture_for(pc, person);
  rules := (
    with covering as materialized (select r from app.rules_over(pc, person) r where app.is_for_pc(r, pc)),
      them as materialized (select app.has_my_day(person) as shows, app.working_hours(person) as hours,
        coalesce(app.zone_of(person, pc.id), 'Asia/Kolkata') as zone where exists (select from covering))
    select jsonb_agg(app.rule_for_pc(c.r, not capture.shots_off, t.shows, t.hours, t.zone) order by (c.r).sequence) from covering c cross join them t);
  return account || jsonb_build_object('screenshots',
      case when not capture.shots_off then jsonb_build_object('everyMinutes', capture.shot_minutes, 'blur', capture.blur) end)
    || case when rules is not null then jsonb_build_object('rules', rules) else '{}' end;
end $$;
create or replace function public.device_check_in(
  device_key text, settings_version int, program_version text, pc_clock timestamptz, account jsonb default null,
  unsent_since timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc public.pcs := app.pc_of_key(device_key);
  account_now uuid;
  settings_now jsonb;
  commands jsonb;
  timer jsonb := '{}';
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
    unsent_since = case when device_check_in.unsent_since is not null then
      greatest(least(device_check_in.unsent_since, now()), now() - interval '30 days') end,
    signed_in_account_id = account_now,
    settings = settings_now,
    settings_version = p.settings_version + (settings_now is distinct from p.settings)::int
    where p.id = pc.id
    returning * into pc;
  -- Once an hour is enough to tell which keys are in use.
  update public.device_keys k set last_used_at = now()
    where k.pc_id = pc.id and k.cancelled_at is null and coalesce(k.last_used_at < now() - interval '1 hour', true);
  commands := app.commands_for(pc);
  if jsonb_path_exists(settings_now, '$.**.noTimer') then
    timer := jsonb_build_object('timer_running', app.timer_runs(coalesce(pc.person_id,
      (select a.person_id from public.pc_accounts a where a.id = account_now))));
  end if;
  return jsonb_build_object(
    'server_time', clock_timestamp(),
    'wake_channel', app.wake_channel(pc.id),
    'settings', case when device_check_in.settings_version is distinct from pc.settings_version then
      jsonb_build_object('version', pc.settings_version) || settings_now end)
    || case when commands = '[]' then '{}' else jsonb_build_object('commands', commands) end || timer;
end $$;

/* What the site judged, for 10 minutes: long enough for a PC that missed a check-in, too short to act on old news. Once for each alert. */
create function app.rule_commands(pc public.pcs) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', 'rule', 'id', o.sent_id, 'type', o.type, 'do', o.part) order by o.created_at, o.id), '[]')
  from (
    select distinct on (f.alert_id) f.id, f.sent_id, f.created_at, f.fired_at, r.type, d.part
    from public.rule_fires f join public.rules r on r.id = f.rule_id and r.deleted_at is null and r.is_on
    cross join lateral (select app.rule_do(r, not (app.capture_for(pc, f.person_id)).shots_off, app.has_my_day(f.person_id)) as part) d
    where f.entity_id = pc.entity_id and f.pc_id = pc.id and f.for_pc and f.created_at > now() - interval '10 minutes' and d.part <> '{}'
      and app.may_record(pc) and app.is_still_there(pc.id, app.account_in(pc), now(), f.person_id, f.area_id)
    order by f.alert_id, f.created_at, f.id) o
  -- A day that is judged late began long before.
  where o.fired_at > now() - interval '1 day';
$$;

create or replace function app.commands_for(pc public.pcs) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  -- First, because it locks a live view before its recording, as everything else does.
  live constant jsonb := app.live_commands(pc);
begin
  return app.update_command(pc) || app.record_commands(pc) || live || app.uninstall_command(pc) || app.alert_commands(pc) || app.rule_commands(pc);
end $$;
create or replace function app.alert_commands(pc public.pcs) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  reader constant uuid := case when app.may_record(pc) then app.shown_to(pc, app.account_in(pc), now()) end;
begin
  if reader is null then
    return '[]';
  end if;
  -- An array, because a list of rows could be worked out more than once, with five others each time.
  update public.alerts a set shown_at = now() where a.id = any (array(
    select n.id from public.alerts n where n.entity_id = pc.entity_id and n.person_id = reader and n.state = 'new'
      -- The window of a removal says itself that it was reported, and a rule says itself whether the person is told.
      and n.type not in ('uninstall', 'rule') and n.created_at > now() - interval '1 day' and n.shown_at is null
      and not exists (select from public.alerts s where s.entity_id = pc.entity_id and s.person_id = reader and s.state = 'new'
        and s.created_at > now() - interval '1 day' and s.shown_at > now() - interval '10 minutes')
    order by n.fired_at desc, n.id limit 5 for no key update skip locked));
  return (select coalesce(jsonb_agg(app.alert_facts(a) || jsonb_build_object('name', 'alert', 'id', a.id, 'words', app.words_of(a.entity_id))
      order by a.fired_at, a.id), '[]')
    from public.alerts a where a.entity_id = pc.entity_id and a.person_id = reader and a.state = 'new'
      and a.created_at > now() - interval '1 day' and a.shown_at > now() - interval '10 minutes');
end $$;

------------------------------------------------------------------------------------------------------------ 4. when it fires

create or replace function app.is_silenced(alert public.alerts) returns boolean
language sql stable set search_path = '' as $$
  select (exists (select from app.alert_types t where t.type = alert.type and t.can_be_silenced)
      or (alert.type = 'rule' and alert.detail ->> 'rule_type' in ('late', 'offline')))
    and exists (select from public.alert_silences s where s.entity_id = alert.entity_id and s.undone_at is null
      and s.location_id = app.alert_location(alert) and s.day = coalesce(alert.day, app.today_at(s.location_id, alert.fired_at)));
$$;
create or replace function app.alert_location(alert public.alerts) returns uuid
language sql stable set search_path = '' as $$
  select case when alert.person_id is null or alert.type = 'pc_silent' or alert.detail ->> 'rule_type' = 'offline' then
      (select p.location_id from public.pcs p where p.id = alert.pc_id)
    else (select u.home_location_id from public.users u where u.id = alert.person_id) end;
$$;

/* One time that a rule fired. Again within 10 minutes it is the same alert, and nobody is told twice. */
create function app.fire_rule(rule public.rules, pc public.pcs, person uuid, at timestamptz, facts jsonb, once text default null, sent uuid default null)
returns void
language plpgsql set search_path = '' as $$
declare
  fire public.rule_fires;
  alert uuid;
  is_new boolean := false;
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
  update public.rule_fires f set alert_id = alert, is_told = is_new and app.tells_someone(rule) where f.id = fire.id;
end $$;

/* Something that only the site sees, now. `kind` is for the rules that watch for one of several things. */
create function app.fire_rules(pc public.pcs, type text, at timestamptz, facts jsonb default '{}', kind text default null) returns void
language plpgsql set search_path = '' as $$
declare
  rule public.rules;
  who record;
begin
  select * into who from app.credit(pc.id, app.account_in(pc), at);
  -- Nobody is signed in to the work account of an employee's own PC, and it is still their PC.
  if who.location_id is null and pc.ownership = 'employee' then
    who.person_id := pc.person_id;
  elsif who.location_id is null then
    return;
  end if;
  for rule in select r.* from app.rules_over(pc, who.person_id) r where r.type = fire_rules.type and r.active_since <= at
      and (kind is null or r.trigger -> 'kinds' ? kind) and app.rule_holds(r, pc.id, who.person_id, at) loop
    perform app.fire_rule(rule, pc, who.person_id, at, jsonb_build_object('part', kind) || facts);
  end loop;
end $$;

/* What turned out not to be so. An alert that someone dealt with stays. */
create function app.forget_fires(fires uuid[]) returns void
language plpgsql set search_path = '' as $$
declare
  alerts uuid[];
begin
  with gone as (delete from public.rule_fires f where f.id = any (fires) returning f.alert_id)
    select array_agg(distinct g.alert_id) into alerts from gone g where g.alert_id is not null;
  delete from public.alerts a where a.id = any (alerts) and a.state = 'new' and a.notes = '[]'
    and not exists (select from public.rule_fires f where f.entity_id = a.entity_id and f.alert_id = a.id);
  -- It says what the first one was that still counts.
  update public.alerts a set count = t.times, fired_at = t.first_at, detail = a.detail - 'what' || jsonb_strip_nulls(jsonb_build_object('what', t.what)) from (
      select f.alert_id, count(*) as times, min(f.fired_at) as first_at, (array_agg(f.what order by f.fired_at, f.id))[1] as what
      from public.rule_fires f where f.alert_id = any (alerts) group by f.alert_id) t
    where a.id = t.alert_id;
end $$;

/* Once a day for one person: a late start, an early finish, or Private time. */
create function app.fire_day(rule public.rules, day public.daily_summaries, part text, at timestamptz, facts jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  pc public.pcs;
  this constant text := concat_ws(' ', part, day.person_id, day.day);
begin
  if at < rule.active_since or exists (select from public.rule_fires f where f.rule_id = rule.id and f.once = this) then
    return;
  end if;
  select p.* into pc from public.activity_minutes m join public.pcs p on p.id = m.pc_id
    where m.entity_id = day.entity_id and m.person_id = day.person_id and m.minute_at <= at and m.minute_at >= day.day_from
    order by m.minute_at desc limit 1;
  if pc.id is not null and app.covers(rule, pc, day.person_id) and app.rule_holds(rule, pc.id, day.person_id, at, day.day) then
    perform app.fire_rule(rule, pc, day.person_id, at, facts || jsonb_build_object('part', nullif(part, 'priv')), this);
  end if;
end $$;

create function app.judge_day_by_rules() returns trigger
language plpgsql set search_path = '' as $$
declare
  rule public.rules;
  most int;
  moment timestamptz;
begin
  for rule in select r.* from public.rules r where r.entity_id = new.entity_id and r.deleted_at is null and r.type in ('late', 'priv')
      and app.rule_state(r) = 'active' order by r.sequence loop
    most := (rule.trigger ->> 'minutes')::int;
    if rule.type = 'priv' then
      if new.private_min > most and new.day_to > now() - interval '1 day' then
        select m.minute_at + interval '1 minute' into moment
          from app.minutes_of(new.entity_id, new.person_id, null, tstzrange(new.day_from, new.day_to)) m
          where m.state = 'private' order by m.minute_at offset most limit 1;
        perform app.fire_day(rule, new, 'priv', moment, '{}');
      end if;
      continue;
    end if;
    -- A PC that was offline can still say that the person was there. By the real time and by the rounded one, as for a late login.
    perform app.forget_fires(array(select f.id from public.rule_fires f where f.rule_id = rule.id
      and ((f.once = concat_ws(' ', 'late', new.person_id, new.day) and new.first_at <= new.shift_from + most * interval '1 minute')
        or (f.once = concat_ws(' ', 'early', new.person_id, new.day) and new.last_at >= new.shift_to - most * interval '1 minute'))));
    if new.first_at > new.shift_from + most * interval '1 minute' then
      select m.minute_at into moment from app.minutes_of(new.entity_id, new.person_id, null, tstzrange(new.day_from, new.day_to)) m
        where m.state = 'active' order by m.minute_at limit 1;
      if moment > new.shift_from + most * interval '1 minute' then
        perform app.fire_day(rule, new, 'late', moment, '{}');
      end if;
    end if;
  end loop;
  return null;
end $$;
create trigger rules_judge after insert on public.daily_summaries for each row
  when (new.person_id is not null and new.day_from is not null) execute function app.judge_day_by_rules();

/* Ten minutes after a shift, when the last minutes have come in. A night shift ends on the next day, and is still of the day it began. */
create function app.fire_early_finish(at timestamptz) returns text
language plpgsql set search_path = '' as $$
declare
  one record;
  problem text;
begin
  for one in
    select r as rule, d as day from public.rules r join public.daily_summaries d on d.entity_id = r.entity_id
      where r.type = 'late' and r.deleted_at is null and app.rule_state(r) = 'active' and d.person_id is not null and d.day_from is not null
        and d.day between at::date - 2 and at::date + 1 and d.shift_to <= at - interval '10 minutes' and d.shift_to > at - interval '1 day'
        and d.last_at < d.shift_to - (r.trigger ->> 'minutes')::int * interval '1 minute'
      order by r.id, d.person_id, d.day
  loop
    begin
      perform app.fire_day(one.rule, one.day, 'early', (one.day).last_at, '{}');
    exception when others then
      problem := sqlstate || ' ' || left(sqlerrm, 150);
    end;
  end loop;
  return problem;
end $$;
create function app.job_rules() returns text language sql set search_path = '' as $$ select app.fire_early_finish(now()); $$;
insert into app.jobs (name) values ('rules');

/* PC silent, and the rules about a PC that is off: each with its own minutes. `rule_id` is empty for the alert of Alert Rules. */
drop function app.silent_pcs(timestamptz);
create function app.silent_pcs(at timestamptz) returns table (id uuid, entity_id uuid, person_id uuid, last_seen_at timestamptz, minutes int, rule_id uuid)
language sql stable set search_path = '' as $$
  with rules as materialized (
    select e.id as customer, r.limit_value * interval '1 minute' as most, r.limit_value as minutes, null::public.rules as rule, null::uuid as rule_id
    from public.entities e cross join lateral app.alert_rule(e.id, 'pc_silent') r where e.status = 'active' and r.is_on
    union all
    select r.entity_id, (r.trigger ->> 'minutes')::int * interval '1 minute', (r.trigger ->> 'minutes')::int, r, r.id
    from public.rules r join public.entities e on e.id = r.entity_id and e.status = 'active'
    where r.type = 'offline' and r.deleted_at is null and app.rule_state(r) = 'active'
  ),
  silent as materialized (
    select p.id, p.entity_id, p.last_seen_at, p.location_id, r.most, r.minutes, r.rule, r.rule_id, p as pc
    from rules r join public.pcs p on p.entity_id = r.customer join public.locations l on l.id = p.location_id
    where p.seat_state = 'ok' and p.removed_at is null and p.last_seen_at <= at - r.most
      and not exists (select from public.alert_silences s where s.entity_id = p.entity_id and s.location_id = p.location_id
        and s.undone_at is null and s.day = (at at time zone l.time_zone)::date)
      and not exists (select from public.lunch_windows w cross join lateral (select (at at time zone l.time_zone)::date as day) o
        where w.entity_id = p.entity_id and w.location_id = p.location_id
          and (o.day + w.from_minute * interval '1 minute') at time zone l.time_zone < at
          and (o.day + w.to_minute * interval '1 minute') at time zone l.time_zone > at - r.most)
  ),
  people as (
    select s.*, u.id as person_id, l.time_zone
    from silent s join public.pc_assignments a on a.entity_id = s.entity_id and a.pc_id = s.id and a.ends_at is null
    join public.users u on u.id = a.person_id and u.status = 'active' and u.is_monitored
    join public.locations l on l.id = u.home_location_id
    where not exists (select from public.pc_assignments o join public.pcs p on p.id = o.pc_id
      where o.entity_id = a.entity_id and o.person_id = a.person_id and o.ends_at is null and p.last_seen_at > at - s.most)
      and (s.rule_id is null or ((s.rule).active_since <= at and app.covers(s.rule, s.pc, u.id) and app.rule_holds(s.rule, s.id, u.id, at)))
  ),
  -- The PC that each of them used last, whether it was reported or not.
  due as (
    select distinct on (w.rule_id, w.person_id) w.*
    from people w
    left join lateral (select d.first_at, d.shift_from, d.shift_to from public.daily_summaries d where d.entity_id = w.entity_id
      and d.person_id = w.person_id and d.day between at::date - 2 and at::date + 1 and d.day_from <= at and d.day_to > at limit 1) today on true
    left join lateral (
      select max(t.from_at) as from_at from (
        select (o.day + s.starts) at time zone w.time_zone as from_at, (o.day + s.starts + case when s.ends > s.starts then s.ends - s.starts
          else s.ends - s.starts + interval '1 day' end) at time zone w.time_zone as to_at
        from public.team_members m join public.shifts s on s.entity_id = m.entity_id and s.team_id = m.team_id
        cross join generate_series((at at time zone w.time_zone)::date - 1, (at at time zone w.time_zone)::date + 1, interval '1 day') g
        cross join lateral (select g::date as day) o
        where m.entity_id = w.entity_id and m.user_id = w.person_id) t
      where t.from_at < at + interval '12 hours'
      having bool_or(t.from_at <= at and t.to_at > at) and max(t.from_at) <= at) theirs on true
    where case
      when today.first_at is not null then today.shift_from <= at - w.most and today.shift_to > at
      else theirs.from_at <= at - w.most and exists (select from public.pcs p where p.entity_id = w.entity_id
        and p.location_id = w.location_id and p.id <> w.id and p.last_seen_at >= theirs.from_at) end
    order by w.rule_id, w.person_id, w.last_seen_at desc, w.id
  ),
  -- Whether that place is up: another PC there has been on for as long as this one is silent, so nobody is still starting again.
  unreported as (
    select d.*, exists (select from public.pcs p where p.entity_id = d.entity_id and p.location_id = d.location_id and p.id <> d.id
      and p.last_seen_at > at - interval '5 minutes' and exists (select from public.activity_minutes m where m.entity_id = p.entity_id
        and m.pc_id = p.id and m.minute_at > at - d.most - interval '5 minutes' and m.minute_at <= at - d.most)) as place_is_up
    from due d where not exists (select from public.alerts a where a.entity_id = d.entity_id and a.pc_id = d.id
      and a.type = case when d.rule_id is null then 'pc_silent' else 'rule' end and a.rule_id is not distinct from d.rule_id
      and a.fired_at > d.last_seen_at)
  ),
  spoken as (
    select u.*, row_number() over (partition by u.rule_id, u.location_id, u.place_is_up order by u.last_seen_at, u.id) as place
    from unreported u where u.place_is_up or not exists (select from public.alerts a join public.pcs p on p.id = a.pc_id
      where a.entity_id = u.entity_id and a.type = case when u.rule_id is null then 'pc_silent' else 'rule' end
        and a.rule_id is not distinct from u.rule_id and a.fired_at > u.last_seen_at and p.location_id = u.location_id)
  )
  select distinct s.id, s.entity_id, p.person_id, s.last_seen_at, s.minutes, s.rule_id from spoken s join public.pcs p on p.id = s.id
    where s.place_is_up or s.place = 1 order by s.last_seen_at limit 200;
$$;
create or replace function app.raise_silent_pcs(at timestamptz) returns text
language plpgsql set search_path = '' as $$
declare
  one record;
  problem text;
begin
  for one in select * from app.silent_pcs(at) loop
    begin
      if one.rule_id is not null then
        perform app.fire_rule(r, p, one.person_id, at, jsonb_build_object('since', one.last_seen_at))
          from public.rules r, public.pcs p where r.id = one.rule_id and p.id = one.id;
        continue;
      end if;
      insert into public.alerts (entity_id, pc_id, person_id, type, fired_at, detail) values (one.entity_id, one.id, one.person_id, 'pc_silent',
        at, jsonb_build_object('since', one.last_seen_at, 'limit', one.minutes));
    exception when others then
      problem := sqlstate || ' ' || left(sqlerrm, 150);
    end;
  end loop;
  return problem;
end $$;
create or replace function app.save_events(pc public.pcs, events jsonb) returns uuid[]
language plpgsql set search_path = '' as $$
declare
  event record;
  is_new boolean;
  refused uuid[] := '{}';
begin
  -- A copied key can't fill the database. A PC keeps its events and tries again later.
  if (select count(*) >= 1000 from public.pc_events e
    where e.entity_id = pc.entity_id and e.pc_id = pc.id and e.created_at > now() - interval '1 hour')
  then
    raise exception 'limit_reached';
  end if;
  for event in
    select (e ->> 'id')::uuid as id, e ->> 'kind' as kind,
      app.moment(e, 'at') as at, coalesce(e ->> 'how', 'stopped') as how
    from jsonb_array_elements(events) e order by at
  loop
    if event.kind is distinct from 'tamper' or event.at is null or event.how not in ('stopped', 'blocked') then
      refused := refused || event.id;
      continue;
    end if;
    event.at := least(event.at, now());
    -- A PC doesn't hold a stop for this long, so its clock was wrong. The stop still happened.
    if event.at < now() - interval '30 days' then
      event.at := now();
    end if;
    insert into public.pc_events (entity_id, pc_id, id, kind, happened_at)
      values (pc.entity_id, pc.id, event.id, event.kind, event.at) on conflict do nothing
      returning true into is_new;
    if is_new then
      perform app.raise_alert(pc, 'tamper', event.at);
      perform app.fire_rules(pc, 'tamper', event.at, '{}', event.how);
    end if;
  end loop;
  return refused;
end $$;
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
  perform app.fire_rules(pc, 'tamper', asked.asked_at, '{}', 'removal');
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

----------------------------------------------------------------------------------------------------- 5. what the PC says of it

create function app.save_fires(pc public.pcs, logs jsonb) returns uuid[]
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
begin
  perform app.check_list(fires, 100, true);
  perform app.check_list(answers, 100, true);
  -- A copied key can't fill the database. A PC keeps them and tries again later.
  if jsonb_array_length(fires) > 0 and (select count(*) >= 300 from public.rule_fires f where f.entity_id = pc.entity_id and f.pc_id = pc.id
      and not f.for_pc and f.fired_at > now() - interval '11 days' and f.created_at > now() - interval '1 hour') then
    raise exception 'limit_reached';
  end if;
  for item in select distinct on (f ->> 'rule', v.at, v.id) v.*, f ->> 'rule' as rule, f ->> 'account' as account, app.short_text(f, 'what') as what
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
    perform app.fire_rule(rule, there, who.person_id, item.at, jsonb_build_object('what', case rule.type
      when 'usb' then item.what
      -- The site that it was, when it is one that the rule names. A title of a page never gets here.
      when 'web' then case when app.is_target(rule.trigger ->> 'what', item.what, lower(item.what)) then item.what end end), null, item.id);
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

create or replace function public.device_upload_batch(
  device_key text, batch_id uuid, events jsonb, minutes jsonb default '[]', apps jsonb default '[]',
  hardware jsonb default null, notices jsonb default '[]', logs jsonb default '{}'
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
  perform app.check_list(coalesce(nullif(logs -> 'prints', 'null'), '[]'), 500, true);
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
    perform app.drop_spoiled(pc, minutes);
    perform app.note_places(pc, minutes, logs ->> 'place');
  end if;
  if jsonb_array_length(coalesce(apps, '[]')) > 0 then
    refused := refused || app.save_apps(pc, apps);
  end if;
  -- After the minutes, which say when it was Private time.
  if jsonb_typeof(logs -> 'prints') = 'array' then
    refused := refused || app.save_prints(pc, logs -> 'prints');
  end if;
  refused := refused || app.save_logs(pc, logs) || app.save_said(pc, logs) || app.save_fires(pc, logs);
  return jsonb_build_object('refused', refused, 'refused_minutes', refused_minutes);
end $$;
create or replace function app.drop_private_between(pc public.pcs, times tstzmultirange) returns void
language plpgsql set search_path = '' as $$
declare
  since constant timestamptz := lower(times);
  until constant timestamptz := upper(times);
  log record;
  tries timestamptz[];
begin
  if times is null or isempty(times) then
    return;
  end if;
  for log in select * from (values ('print_jobs', 'printed_at'), ('usb_events', 'happened_at'), ('scan_events', 'happened_at'),
      ('clipboard_events', 'happened_at'), ('network_events', 'started_at'), ('idle_answers', 'started_at')) v (name, moment) loop
    execute format('delete from public.%1$I e where e.entity_id = $1 and e.pc_id = $2 and e.%2$I >= $3 and e.%2$I < $4 and e.%2$I <@ $5',
      log.name, log.moment) using pc.entity_id, pc.id, since, until, times;
  end loop;
  -- That someone was in Private time for long is itself no secret, and says nothing of what they did.
  perform app.forget_fires(array(select f.id from public.rule_fires f join public.rules r on r.id = f.rule_id
    where f.entity_id = pc.entity_id and f.pc_id = pc.id and f.fired_at >= since and f.fired_at < until and f.fired_at <@ times
      and r.type in ('web', 'word', 'idle', 'hours', 'usb', 'signin', 'clip')));
  update public.network_events e set ended_at = greatest(e.started_at, app.outside_private(pc, e.ended_at))
    where e.entity_id = pc.entity_id and e.pc_id = pc.id and e.ended_at >= since and e.ended_at < until and e.ended_at <@ times;

  with gone as (
    delete from public.failed_signins e where e.entity_id = pc.entity_id and e.pc_id = pc.id
      and e.happened_at >= since and e.happened_at < until and e.happened_at <@ times returning e.happened_at)
  select array_agg(g.happened_at) into tries from gone g;
  if tries is not null then
    delete from public.alerts a where a.entity_id = pc.entity_id and a.pc_id = pc.id and a.type = 'failed_signins'
      and a.state = 'new' and a.notes = '[]' and (a.fired_at <@ times or (select count(*) from public.failed_signins f where f.entity_id = pc.entity_id and f.pc_id = pc.id
          and f.happened_at between a.fired_at - interval '10 minutes' and a.fired_at) < (app.alert_rule(pc.entity_id, 'failed_signins')).limit_value)
      and exists (select from unnest(tries) t where a.fired_at between t - interval '10 minutes' and t + interval '10 minutes');
    perform app.note_failed_signin(pc, f.happened_at) from (
      select distinct e.happened_at from public.failed_signins e
      where e.entity_id = pc.entity_id and e.pc_id = pc.id
        and exists (select from unnest(tries) t where e.happened_at between t - interval '20 minutes' and t + interval '10 minutes')
      order by e.happened_at) f;
  end if;
end $$;

--------------------------------------------------------------------------------------------------- 6. pictures and clips for it

/* The time that the PC names, when a picture of this moment can be for it. */
create function app.fire_for(pc public.pcs, fire uuid, person uuid, at timestamptz) returns public.rule_fires
language sql stable set search_path = '' as $$
  select f.* from public.rule_fires f
  cross join lateral (select case when f.for_pc then f.created_at else f.fired_at end as since) s
  where f.entity_id = pc.entity_id and f.pc_id = pc.id and f.sent_id = fire and f.person_id is not distinct from person
    and at >= s.since - interval '1 minute' and at < s.since + interval '45 minutes';
$$;

drop function public.device_upload_link(text, uuid, text, timestamptz, text, int, int, int, boolean, text);
drop function public.device_clip_link(text, uuid, timestamptz, text, int, int, int);

create function public.device_upload_link(
  device_key text, media_id uuid, kind text, taken_at timestamptz, account text, screen_no int, bytes int, thumb_bytes int,
  is_blurred boolean, reason text, fire uuid default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc public.pcs := app.pc_of_key(device_key);
  known app.uploads;
  who record;
  fired public.rule_fires;
  rule public.rules;
  heard_at timestamptz;
begin
  -- One a minute on four screens for a whole day comes to 5,760. After a week offline a PC needs some hours.
  if (app.hit('files ' || pc.id, 1500, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;
  if media_id is null or kind is distinct from 'screenshot' or not coalesce(reason in ('schedule', 'rule', 'on_demand')
      and screen_no between 1 and 16 and bytes between 1 and 10000000 and thumb_bytes between 1 and 200000
      and taken_at <= now() + interval '1 minute' and taken_at > now() - interval '10 days', false)
    or not app.may_record(pc) then
    raise exception 'invalid';
  end if;
  select * into who from app.credit(pc.id, account, taken_at);
  if who.location_id is null or app.is_private(pc.id, pc.entity_id, taken_at) then
    raise exception 'invalid';
  end if;
  -- Someone asked for exactly this one, of whoever is on it.
  if reason = 'on_demand' and not exists (select from app.asked_shots a where a.id = device_upload_link.media_id and a.pc_id = pc.id
      and a.screen_no = device_upload_link.screen_no and a.person_id is not distinct from who.person_id
      and taken_at between a.asked_at - interval '1 minute' and a.asked_at + interval '5 minutes') then
    raise exception 'invalid';
  end if;
  -- One each minute for as long as the rule says. The PC hears within 10 minutes of what the site judged.
  if reason = 'rule' then
    fired := app.fire_for(pc, fire, who.person_id, taken_at);
    select r.* into rule from public.rules r where r.id = fired.rule_id;
    heard_at := case when fired.for_pc then fired.created_at else fired.fired_at end;
    if fired.id is null or not (rule.actions ?| '{shot1,shots}' or rule.changed_at > heard_at)
      or (rule.changed_at <= heard_at and taken_at > case when fired.for_pc then fired.created_at + interval '10 minutes' else fired.fired_at end
        + (coalesce((rule.actions ->> 'shots')::int, 1) + 2) * interval '1 minute') then
      raise exception 'invalid';
    end if;
  end if;
  -- The PC follows its settings. This is for one that missed a change, and gives it 2 minutes to hear of it.
  pc.location_id := who.location_id;
  if (select bool_and(s.shots_off or (s.blur and not coalesce(device_upload_link.is_blurred, false)))
      from unnest(array[taken_at, taken_at - interval '2 minutes']) moment
      cross join lateral app.capture_at(pc, who.person_id, moment) s) then
    raise exception 'invalid';
  end if;

  -- What it says the last time is what counts, because that is the file it sends.
  insert into app.uploads as u (pc_id, media_id, kind, file_path, thumb_path, row)
    values (pc.id, media_id, kind, app.new_path(pc.entity_id, pc.id, taken_at, 'webp'), app.new_path(pc.entity_id, pc.id, taken_at, 'webp'),
      jsonb_build_object('person_id', who.person_id, 'location_id', who.location_id, 'area_id', who.area_id,
        'taken_at', taken_at, 'screen_no', screen_no, 'bytes', bytes, 'reason', reason, 'rule_id', rule.id,
        'is_blurred', coalesce(is_blurred, false)))
    on conflict on constraint uploads_pc_id_media_id_key do update set row = excluded.row where u.done_at is null
    returning * into known;
  if known.id is null then
    return '{"done": true}';
  end if;
  return jsonb_build_object('done', false, 'path', known.file_path, 'thumb_path', known.thumb_path);
end $$;
create function public.device_clip_link(
  device_key text, recording uuid, started_at timestamptz, account text, seconds int, screen_no int, bytes int,
  fire uuid default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  clip public.recordings;
  ended_at timestamptz;
  known app.uploads;
  fired public.rule_fires;
begin
  if (app.hit('files ' || pc.id, 1500, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;
  select * into clip from public.recordings r where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.id = recording;
  if clip.id is null and fire is not null then
    select f.* into fired from public.rule_fires f where f.entity_id = pc.entity_id and f.pc_id = pc.id and f.sent_id = fire for no key update;
    -- As for a screenshot: no clip of someone whose screenshots are off, and 2 minutes to hear of it.
    if (select bool_and((app.capture_at(pc, fired.person_id, moment)).shots_off)
        from unnest(array[device_clip_link.started_at, device_clip_link.started_at - interval '2 minutes']) moment) then
      raise exception 'invalid';
    end if;
    clip := app.clip_of_rule(pc, fired, recording, device_clip_link.started_at, seconds, screen_no);
  end if;
  if clip.state = 'saved' then
    return '{"done": true}';
  end if;
  ended_at := least(now(), device_clip_link.started_at + seconds * interval '1 second');
  if clip.told_at is null or not app.may_record(pc)
    -- The PC may not have heard that less would do, and it ends with a whole picture.
    or not coalesce(seconds between 1 and clip.told_seconds + 10
      and screen_no between 1 and 16 and bytes between 1 and 200000000
      and device_clip_link.started_at between clip.asked_at - interval '1 minute' and clip.told_at + interval '11 minutes'
      and device_clip_link.started_at <= now() + interval '1 minute' and clip.asked_at > now() - interval '10 days', false)
    or not app.is_of_clip(clip, account, device_clip_link.started_at) or not app.is_of_clip(clip, account, ended_at)
    or app.is_spoiled(clip, device_clip_link.started_at, seconds) then
    raise exception 'invalid';
  end if;
  insert into app.uploads as u (pc_id, media_id, kind, file_path, row)
    values (pc.id, clip.id, 'recording', app.new_path(pc.entity_id, pc.id, device_clip_link.started_at, 'mp4'),
      jsonb_build_object('started_at', device_clip_link.started_at, 'seconds', seconds, 'screen_no', screen_no, 'bytes', bytes))
    on conflict on constraint uploads_pc_id_media_id_key do update set row = excluded.row where u.done_at is null
    returning * into known;
  if known.id is null then
    -- It arrived, and then it had to go.
    raise exception 'invalid';
  end if;
  return jsonb_build_object('done', false, 'path', known.file_path);
end $$;

-- Without the clips of rules: the PC has made those already.
create or replace function app.record_commands(pc public.pcs) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  account constant text := (select a.fingerprint from public.pc_accounts a where a.id = pc.signed_in_account_id);
  allowed boolean;
  last_end timestamptz;
  clip public.recordings;
begin
  if not exists (select from public.recordings r where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.rule_id is null and r.state = 'asked') then
    return '[]';
  end if;
  allowed := app.may_record(pc) and account is not null;
  for clip in
    update public.recordings r set stopped_at = now()
      where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.rule_id is null and r.state = 'asked' and r.stopped_at is null and app.ends_at(r) > now()
        and not (allowed and app.is_of_clip(r, account, now()))
      returning r.*
  loop
    perform app.write_audit(pc.entity_id, null, 'Recording', 'recording', clip.id, null, null,
      format('Stopped recording %s, because the person it was asked for can''t be recorded there now (%s)', pc.number, clip.number));
  end loop;
  -- One clip at a time, so a second one begins when the first ends.
  last_end := (select max(app.ends_at(r)) from public.recordings r
    where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.rule_id is null and r.state = 'asked' and r.stopped_at is null);
  update public.recordings r set told_at = greatest(now(), last_end)
    where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.rule_id is null and r.state = 'asked' and r.told_at is null
      and r.asked_at > now() - interval '3 minutes' and allowed and app.is_of_clip(r, account, now());
  update public.recordings r set told_seconds = greatest(r.told_seconds, r.wanted_seconds)
    where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.rule_id is null and r.state = 'asked' and r.told_at is not null and r.stopped_at is null
      and app.ends_at(r) > now() and coalesce(r.told_seconds < r.wanted_seconds, true);
  return (select coalesce(jsonb_agg(jsonb_build_object('name', 'record', 'id', r.id, 'screen', r.screen_no,
      'seconds', r.wanted_seconds, 'stop', r.stopped_at is not null) order by r.asked_at, r.sequence), '[]')
    from public.recordings r where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.rule_id is null and r.state = 'asked'
      and case when r.stopped_at is null then app.ends_at(r) > now() else r.stopped_at > now() - interval '10 minutes' end);
end $$;

/* A clip that a rule asked for is known only when the PC has it. One for each time that the rule fired. */
create function app.clip_of_rule(pc public.pcs, fired public.rule_fires, recording uuid, from_at timestamptz, seconds int, screen_no int)
returns public.recordings
language plpgsql set search_path = '' as $$
declare
  rule constant public.rules := (select r from public.rules r where r.id = fired.rule_id);
  heard_at constant timestamptz := case when fired.for_pc then fired.created_at + interval '10 minutes' else fired.fired_at end;
  -- A word was on the screen for a while before it was read there.
  before constant int := case when rule.type = 'word' then 30 else 0 end;
  clip public.recordings;
begin
  if fired.id is null or fired.clip_id is not null or not coalesce(screen_no between 1 and 16 and seconds > 0
      and from_at >= fired.fired_at - (before + 60) * interval '1 second' and from_at <= heard_at + interval '2 minutes'
      and (rule.changed_at > case when fired.for_pc then fired.created_at else fired.fired_at end or seconds <= (rule.actions ->> 'rec')::int * 60 + before + 10) and seconds <= 640, false) then
    raise exception 'invalid';
  end if;
  insert into public.recordings (id, entity_id, sequence, pc_id, person_id, location_id, area_id, screen_no, asked_at, told_at, wanted_seconds, told_seconds,
      reason, rule_id)
    values (recording, pc.entity_id, app.next_number(pc.entity_id, 'recording'), pc.id, fired.person_id, fired.location_id, fired.area_id, screen_no,
      -- Half a minute before counts as part of it.
      least(fired.fired_at, from_at), least(now(), from_at), least(seconds, 600), seconds, 'rule', rule.id)
    returning * into clip;
  update public.rule_fires f set clip_id = clip.id where f.id = fired.id;
  return clip;
end $$;

create or replace function public.device_media_done(device_key text, media_id uuid, screen_text text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  said constant text := left(screen_text, 20000);
  known app.uploads;
  shot public.screenshots;
  film public.recordings;
  clip public.recordings;
  page public.print_pages;
begin
  select * into known from app.uploads u where u.pc_id = pc.id and u.media_id = device_media_done.media_id for update;
  if known.id is null then
    return '{"saved": false}';
  elsif known.done_at is not null then
    return '{"saved": true}';
  end if;
  if known.kind = 'recording' then
    film := jsonb_populate_record(null::public.recordings, known.row);
    select * into clip from public.recordings r where r.entity_id = pc.entity_id and r.id = known.media_id for update;
    if app.is_spoiled(clip, film.started_at, film.seconds) then
      raise exception 'invalid';
    end if;
    -- Also one that had been given up as failed.
    update public.recordings r set state = 'saved', pc_offline = false, started_at = film.started_at, seconds = film.seconds,
        screen_no = film.screen_no, file_path = known.file_path, bytes = film.bytes, screen_text = said
      where r.id = clip.id;
  elsif known.kind = 'page' then
    page := jsonb_populate_record(null::public.print_pages, known.row);
    -- The job is gone when it turned out to be from Private time.
    perform from public.print_jobs j where j.entity_id = pc.entity_id and j.id = page.print_job_id for key share;
    if not found then
      raise exception 'invalid';
    end if;
    insert into public.print_pages (entity_id, print_job_id, page_no, file_path, bytes)
      values (pc.entity_id, page.print_job_id, page.page_no, known.file_path, page.bytes) on conflict do nothing;
    if not found then
      insert into app.old_files (path, delete_after) values (known.file_path, now() + interval '10 minutes') on conflict do nothing;
    end if;
  else
    shot := jsonb_populate_record(null::public.screenshots, known.row);
    if app.is_private(pc.id, pc.entity_id, shot.taken_at) then
      raise exception 'invalid';
    end if;
    insert into public.screenshots (id, entity_id, pc_id, person_id, location_id, area_id, taken_at, screen_no, file_path,
        thumb_path, bytes, reason, is_blurred, screen_text, rule_id)
      values (known.id, pc.entity_id, pc.id, shot.person_id, shot.location_id, shot.area_id, shot.taken_at, shot.screen_no,
        known.file_path, known.thumb_path, shot.bytes, shot.reason, shot.is_blurred, case when not shot.is_blurred then said end, shot.rule_id);
  end if;
  update app.uploads u set done_at = now() where u.id = known.id;
  return '{"saved": true}';
end $$;

------------------------------------------------------------------------------------------------------------- 7. whom it tells

/* Facts for the bell and the messages of a rule. What it watches for isn't among them. */
create function app.rule_message_facts(alert public.alerts) returns jsonb
language sql stable set search_path = '' as $$
  select app.alert_facts(alert) || jsonb_strip_nulls(jsonb_build_object('own_event', 'rule.' || (alert.detail ->> 'number'),
      'display_name', u.preferred_name, 'employee_id', u.employee_id,
      'manager', (select app.full_name(m) from public.users m where m.id = u.reporting_manager_id and m.status = 'active'),
      'location', (select l.name from public.locations l where l.id = coalesce(u.home_location_id, p.location_id)),
      'area', (select a.name from public.areas a where a.id = coalesce(u.area_id, p.area_id))))
  from (select) one left join public.users u on u.id = alert.person_id left join public.pcs p on p.id = alert.pc_id;
$$;

create function app.person_at(customer uuid, address text) returns uuid
language sql stable set search_path = '' as $$
  select u.id from public.user_logins l join public.users u on u.id = l.user_id where l.email = address and u.entity_id = customer;
$$;

create function app.tell_rule(alert public.alerts) returns void
language plpgsql set search_path = '' as $$
declare
  rule constant public.rules := (select r from public.rules r where r.id = alert.rule_id);
  facts constant jsonb := app.rule_message_facts(alert);
  subject constant uuid := alert.person_id;
  hidden constant boolean := coalesce(app.mode_of(subject) = 'background', false);
  manager constant uuid := (select m.id from public.users u join public.users m on m.id = u.reporting_manager_id and m.status = 'active'
    where u.id = subject and m.id <> u.id);
  manager_ways constant text[] := array_remove(array[case when rule.actions ? 'push_manager' then 'push' end,
    case when rule.actions ? 'email_manager' then 'email' end, case when rule.actions ? 'sms_manager' then 'sms' end], null);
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

create or replace function app.tell_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  own_event constant boolean := (select t.message <> 'alert.raised' from app.alert_types t where t.type = new.type);
  facts constant jsonb := app.alert_facts(new);
  one record;
begin
  if new.type = 'rule' then
    perform app.tell_rule(new);
    return null;
  end if;
  -- A budget has its own readers.
  if new.type <> 'over_budget' then
    for one in select * from app.alert_people(new.entity_id, new.type, new.person_id) loop
      if new.delivery = 'digest' and not one.in_app_only then
        insert into app.digest_lines (user_id, alert_id) values (one.reader, new.id);
      end if;
      if not own_event then
        perform app.notify(one.reader, 'alert_raised', facts, app.alert_link(new, one.reader),
          one.in_app_only or new.delivery = 'digest');
      end if;
    end loop;
  end if;
  -- In Interactive mode people see their own alerts, and can say that one is wrong.
  if new.person_id is not null and app.has_my_day(new.person_id) then
    perform app.notify(new.person_id, 'my_alert', facts, '/me-alerts', true);
  end if;
  return null;
exception when others then
  -- The alert and what a PC sent with it stay. The database's log says what went wrong.
  raise warning 'Telling about alert % failed: % %', new.id, sqlstate, sqlerrm;
  return null;
end $$;
create or replace function app.send(person public.users, event text, facts jsonb, link text, by text[] default '{push,email,sms}') returns void
language plpgsql set search_path = '' as $$
declare
  message app.message_events;
  way text;
  -- A rule has words and a line in the delivery log of its own.
  named text;
begin
  select * into message from app.message_events e where send.event = any (e.bell);
  if message.key is null or person.status <> 'active' then
    return;
  end if;
  named := coalesce(facts ->> 'own_event', message.key);
  foreach way in array by loop
    continue when not app.message_is_on(person.entity_id, message.key, way);
    if way = 'push' then
      if not exists (select from app.browsers_of(person.id)) then
        perform app.log_message(person.entity_id, named, way, person.id, 'not_allowed');
        continue;
      end if;
    elsif way = 'email' then
      continue when not exists (select from public.user_logins l where l.user_id = person.id);
      continue when message.key in ('task.assigned', 'comment.mentioned', 'task.due_soon') and exists (
        select from public.notification_settings s
        where s.entity_id = person.entity_id and s.user_id = person.id and s.event = 'tasks' and not s.is_on);
    else
      -- There is no SMS service yet, so nothing goes in the queue.
      perform app.log_message(person.entity_id, named, way, person.id, 'waiting', case
        when person.mobile is null then 'no_mobile'
        when not exists (select from public.message_templates t where t.entity_id = person.entity_id and t.event = named
          and t.channel = 'sms' and t.dlt_id is not null) then 'no_template'
        else 'not_set_up' end);
      continue;
    end if;
    insert into app.outbox (channel, event, message, user_id, facts, link)
      values (way, send.event, message.key, person.id, send.facts, send.link);
  end loop;
end $$;
create or replace function app.close_message(gone app.outbox, result text, reason text default null) returns void
language plpgsql set search_path = '' as $$
begin
  delete from app.outbox o where o.id = gone.id;
  if gone.message is not null then
    perform app.log_message(u.entity_id, coalesce(gone.facts ->> 'own_event', gone.message), gone.channel, u.id, close_message.result, close_message.reason)
      from public.users u where u.id = gone.user_id;
    insert into public.message_log (entity_id, event, channel, sent_to, result, reason)
      select gone.entity_id, coalesce(gone.facts ->> 'own_event', gone.message), gone.channel, gone.outside_email, close_message.result, left(close_message.reason, 200)
      where gone.outside_email is not null;
  end if;
end $$;
create or replace function public.messages_take(channels text[]) returns jsonb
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
          where m.entity_id = e.id and m.event = coalesce(t.facts ->> 'own_event', t.message)
            and m.channel = case when t.message = 'rule.reminder' then 'push_employee' else t.channel end),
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
create or replace function public.deliveries_page(page int) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  since constant timestamptz := now() - interval '7 days';
  -- Whoever may not see money isn't told that a budget is used up, here neither.
  hidden constant text := case when app.can('clients.view') then '' else 'project.over_budget' end;
begin
  return jsonb_build_object(
    'found', (select count(*) from public.message_log l where l.entity_id = me.entity_id and l.happened_at > since and l.event <> hidden),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('at', l.happened_at, 'event', l.event,
        'name', (select r.name from public.rules r where r.entity_id = l.entity_id and 'rule.' || r.number = l.event), 'channel', l.channel,
        'to', coalesce((select app.full_name(u) from public.users u where u.id = l.user_id), l.sent_to), 'result', l.result,
        'reason', l.reason) order by l.happened_at desc, l.id), '[]')
      from (select * from public.message_log o where o.entity_id = me.entity_id and o.happened_at > since and o.event <> hidden
        order by o.happened_at desc, o.id limit 50 offset (greatest(page, 1) - 1) * 50) l));
end $$;

------------------------------------------------------------------------------------------------------- 8. what the page counts

create function app.rule_line(r public.rules) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'number', r.number, 'name', r.name, 'type', r.type, 'trigger', r.trigger, 'valid_mode', r.valid_mode,
    'valid_until', r.valid_until, 'conditions', r.conditions, 'is_on', r.is_on, 'state', app.rule_state(r),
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
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  me constant public.users := app.need_right('rules.view');
  waiting text[];
  seen constant uuid[] := app.my_person_ids();
  -- Nobody learns here that a rule was about them.
  people constant uuid[] := array_remove(seen, me.id);
  places constant uuid[] := app.my_scope_area_ids();
  pcs constant uuid[] := app.my_pc_ids();
  zone constant text := (select e.time_zone from public.entities e where e.id = me.entity_id);
  yesterday constant timestamptz := ((now() at time zone zone)::date - 1)::timestamp at time zone zone;
  today constant timestamptz := (now() at time zone zone)::date::timestamp at time zone zone;
begin
  waiting := array(select distinct p.number from public.rules r
      cross join lateral (select app.items_of(r) as items offset 0) i
      cross join lateral app.scope_pcs(me.entity_id, i.items, app.scope_people(me.entity_id, i.items, true)) p
    where r.entity_id = me.entity_id and p.id = any (pcs) and p.last_seen_at < r.changed_at
      -- A new PC, and one that comes back, hears of everything at its first check-in.
      and r.changed_at > now() - interval '30 days' order by p.number);
  return jsonb_build_object(
    'may_change', app.can('rules.manage'),
    'yesterday', (select jsonb_build_object('fired', count(*), 'notices', count(*) filter (where f.is_told)) from public.rule_fires f
        where f.entity_id = me.entity_id and f.fired_at >= yesterday and f.fired_at < today
          and case when f.person_id is null then f.area_id = any (places) else f.person_id = any (people) end)
      || (select jsonb_build_object('shots', count(*)) from public.screenshots s where s.entity_id = me.entity_id and s.rule_id is not null
        and s.taken_at >= yesterday and s.taken_at < today and case when s.person_id is null then s.area_id = any (places) else s.person_id = any (people) end)
      || (select jsonb_build_object('clips', count(*)) from public.recordings c where c.entity_id = me.entity_id and c.rule_id is not null and c.state = 'saved'
        and c.asked_at >= yesterday and c.asked_at < today and case when c.person_id is null then c.area_id = any (places) else c.person_id = any (people) end),
    'figures', (select jsonb_build_object('active', count(*) filter (where s.state = 'active'), 'not_active', count(*) filter (where s.state <> 'active'),
        'waiting', cardinality(waiting), 'waiting_pcs', to_jsonb(waiting[1:3]))
      from public.rules r cross join lateral (select app.rule_state(r) as state) s where r.entity_id = me.entity_id and r.deleted_at is null),
    'rules', (select coalesce(jsonb_agg(app.rule_line(r) || jsonb_build_object('people', c.many, 'last_fired_at', l.fired_at,
          'last_fired_for', (select app.full_name(u) from public.users u where u.id = l.person_id)) order by r.sequence desc), '[]')
      from public.rules r
      cross join lateral (select count(*) as many from unnest(app.scope_people(me.entity_id, app.items_of(r), true)) p (id) where p.id = any (seen)) c
      left join lateral (select f.fired_at, f.person_id from public.rule_fires f where f.entity_id = me.entity_id and f.rule_id = r.id
        and case when f.person_id is null then f.area_id = any (places) else f.person_id = any (people) end order by f.fired_at desc limit 1) l on true
      where r.entity_id = me.entity_id and r.deleted_at is null));
end $$;

revoke execute on function public.rules_page() from public;
grant execute on function public.rules_page() to authenticated;
revoke execute on function public.device_upload_link(text, uuid, text, timestamptz, text, int, int, int, boolean, text, uuid),
  public.device_clip_link(text, uuid, timestamptz, text, int, int, int, uuid) from public;
grant execute on function public.device_upload_link(text, uuid, text, timestamptz, text, int, int, int, boolean, text, uuid),
  public.device_clip_link(text, uuid, timestamptz, text, int, int, int, uuid) to anon;

------------------------------------------------------------------------------- the name of the rule, wherever an alert is named

create or replace function public.alerts_page(tab text, page int, open_alert uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = force_custom_plan as $$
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
begin
  select a.* into opened from app.alerts_i_see a where a.id = open_alert;
  return (
    -- The same three parts as app.alerts_i_see.
    with seen as not materialized (
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id = any (people)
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
        'may_open_pc', opened.pc_id = any (app.my_pc_ids()) and app.can('pcs.view'),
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
      where a.entity_id = me.entity_id
        and a.fired_at > f.from_day::timestamptz - interval '1 day' and a.fired_at < f.to_day::timestamptz + interval '2 days'
        and coalesce(a.day, (a.fired_at at time zone coalesce(app.zone_of(a.person_id, a.pc_id), f.zone))::date) between f.from_day and f.to_day
        and case when a.person_id is not null then a.person_id = any (f.anywhere)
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
