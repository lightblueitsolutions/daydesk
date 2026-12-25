-- Rules that hold people to a profile (docs/03-screens.md S71 and section 12; the owner's wish of 25 December 2026): an app or a
-- website outside the profile is blocked, or a window asks at once whether it should be added. A trial comes first: it only lists what
-- would have been blocked. Someone who may change profiles answers each request, and "Allow" puts the name on a profile.
--
-- A device that has an older version of the Windows program never hears of such a rule. There it works as before: it tells people.
--
-- No row that is there is rewritten or removed.

set local lock_timeout = '20s';

-- 1. What was used before a rule began to block.

-- What is known now counts as used before; a constant default writes no row anew.
alter table app.apps_seen add column used_since timestamptz not null default now();
comment on column app.apps_seen.used_since is 'Since when it is known to be used. A rule that blocks asks first about what came later, such as a new version of a program with another name.';

create or replace function app.note_names(customer uuid, kinds text[], names text[], used boolean)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  most constant int := 20000;
begin
  if used then
    update app.apps_seen s set is_used = true, used_since = now() from unnest(kinds, names) n (kind, name)
      where s.entity_id = customer and s.kind = n.kind and lower(s.name) = lower(n.name) and not s.is_used;
  end if;
  if exists (select from unnest(kinds, names) n (kind, name) where not exists (
      select from app.apps_seen s where s.entity_id = customer and s.kind = n.kind and lower(s.name) = lower(n.name)))
    and not (used and (select count(*) >= most from app.apps_seen s where s.entity_id = customer and s.is_used))
  then
    insert into app.apps_seen (entity_id, kind, name, is_used)
      select distinct on (n.kind, lower(n.name)) customer, n.kind, n.name, used from unnest(kinds, names) n (kind, name)
      order by n.kind, lower(n.name), n.name
      on conflict do nothing;
  end if;
end $function$;

alter table public.rules add column holds_since timestamptz;
comment on column public.rules.holds_since is 'Since when a rule about a profile blocks for real. Empty while it is on trial, and for every other rule.';

create table app.rule_trials (
  rule_id uuid not null references public.rules (id) on delete cascade,
  device_id uuid not null references public.devices (id) on delete cascade,
  person_id uuid references public.users (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('app', 'site')),
  name text not null,
  -- When each visit would have been stopped, the latest last. Private time that is told later takes out only its own.
  moments timestamptz[] not null,
  unique nulls not distinct (rule_id, device_id, person_id, day, kind, name)
);
comment on table app.rule_trials is 'What a rule on trial would have blocked. One line for each name, device and day, kept for 30 days.';
create index rule_trials_device on app.rule_trials (device_id, day);
create index rule_trials_day on app.rule_trials (day);
create index rule_trials_person on app.rule_trials (person_id);

create table public.profile_requests (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  device_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  rule_id uuid not null,
  kind text not null check (kind in ('app', 'site')),
  name text not null check (char_length(name) between 1 and 253),
  note text check (char_length(note) <= 200),
  -- When the window came. The device may have told it later.
  asked_at timestamptz not null default now(),
  times int not null default 1,
  created_at timestamptz not null default now(),
  changed_at timestamptz not null default now(),
  state text not null default 'waiting' check (state in ('waiting', 'allowed', 'declined')),
  decided_by uuid,
  decided_at timestamptz,
  check ((state = 'waiting') = (decided_at is null)),
  foreign key (entity_id, device_id) references public.devices (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, decided_by) references public.users (entity_id, id),
  foreign key (entity_id, location_id, area_id) references public.areas (entity_id, location_id, id),
  foreign key (entity_id, rule_id) references public.rules (entity_id, id) on delete cascade
);
comment on table public.profile_requests is 'Someone at a device asked for an app or a website that isn''t on their profile. Nobody on a shared device.';
create unique index profile_requests_waiting on public.profile_requests (entity_id, device_id, coalesce(person_id, device_id), kind, lower(name)) where state = 'waiting';
create index profile_requests_place on public.profile_requests (entity_id, location_id, area_id);
create index profile_requests_person on public.profile_requests (entity_id, person_id);
create index profile_requests_rule on public.profile_requests (entity_id, rule_id);
create index profile_requests_decider on public.profile_requests (entity_id, decided_by);
create index profile_requests_device on public.profile_requests (entity_id, device_id, changed_at desc);
create index profile_requests_waits on public.profile_requests (entity_id, state, asked_at desc);
alter table public.rule_fires add column is_asked boolean not null default false;
comment on column public.rule_fires.is_asked is '"Ask for it" was pressed on its window. A device that sends it twice asks once.';
alter table public.profile_requests enable row level security;
grant select on public.profile_requests to authenticated;
create policy profile_requests_read on public.profile_requests for select to authenticated using (
  entity_id = (select app.my_entity_id()) and (select app.can('profiles.view'))
  and case when person_id is null then area_id = any ((select app.my_scope_area_ids())::uuid[])
    else person_id = any ((select app.my_person_ids())::uuid[]) end);

-- Who may change profiles hears of a request, in the bell and by email. The answer to it is only in the bell.
insert into app.message_events (place, key, channels, starts_on, can_wait, placeholders, bell, modules)
  values (26, 'app.requested', '{push,email,sms}', '{push,email}', true,
    '{user_name,company_name,link,date,time,employee_name,device_name,app_name,note}', '{app_asked}', '{monitoring}');
create or replace function app.gone_notices(customer uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select array(
    select unnest(e.bell) from app.message_events e where not app.has_bought(customer, variadic e.modules)
    union all
    -- These are never sent, so they aren't in Template Master.
    select unnest('{my_alert,dispute_opened,app_answered}'::text[]) where not app.has_bought(customer, 'monitoring')
    union all select 'alert:' || t from unnest(app.gone_alert_types(customer)) t
    union all select 'report:' || t from unnest(app.gone_reports(customer)) t);
$function$;

-- Kept as long as the rest of what someone did on a device.
create or replace function app.captured_tables()
 RETURNS TABLE(kind text, name text, moment text, has_files boolean)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  values ('screenshot', 'screenshots', 'taken_at', true), ('recording', 'recordings', 'asked_at', true),
    ('page', 'print_pages', null, true),
    ('activity', 'activity_minutes', 'minute_at', false), ('activity', 'app_usage', 'started_at', false),
    ('activity', 'daily_summaries', 'day', false), ('activity', 'idle_answers', 'started_at', false),
    ('activity', 'private_time', 'started_at', false), ('activity', 'device_events', 'happened_at', false),
    ('activity', 'alerts', 'fired_at', false), ('activity', 'rule_fires', 'fired_at', false),
    ('activity', 'anomaly_flags', 'day', false), ('activity', 'profile_requests', 'asked_at', false),
    ('clipboard', 'clipboard_events', 'happened_at', false),
    ('log', 'usb_events', 'happened_at', false), ('log', 'scan_events', 'happened_at', false),
    ('log', 'network_events', 'started_at', false), ('log', 'failed_signins', 'happened_at', false),
    ('log', 'location_snapshots', 'happened_at', false), ('log', 'print_jobs', 'printed_at', false);
$function$;

create or replace function app.job_notifications()
 RETURNS text
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  delete from public.notifications where created_at < now() - interval '90 days';
  delete from app.rule_trials where day < current_date - 30;
  delete from public.message_log where happened_at < now() - interval '7 days';
  -- Those of a channel that isn't set up. The others are closed when they are taken.
  delete from app.outbox where drop_at < now() - interval '1 day';
  select null::text;
$function$;

-- 2. What such a rule is.

/** The versions of the Windows program that can hold someone to a profile. */
create function app.holds_to_profiles(device public.devices) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(app.version_parts(device.program_version) >= '{0,2,0}', false);
$$;

/** What no rule about a profile may keep closed, whatever a list says: Windows, DayDesk, printing, a browser by itself, and where people sign in. */
create function app.is_never_held(kind text, name text) returns boolean
language sql stable set search_path = '' as $$
  select app.is_everywhere(kind, name) or (kind = 'site' and lower(name) ~ ('(^|\.)(login\.(microsoftonline|microsoft|live|windows|yahoo|salesforce)\.com'
    || '|accounts\.(google|youtube|zoho)\.(com|in|eu)|(appleid|idmsa)\.apple\.com|account\.apple\.com|(okta|auth0|onelogin|duosecurity)\.com)$'));
$$;

/** Whether a rule blocks or asks, and doesn't only list what it would have done. */
create function app.holds_now(rule public.rules) returns boolean
language sql immutable set search_path = '' as $$
  select rule.type = 'profile' and rule.actions ?| '{block,ask}' and not rule.actions ? 'trial';
$$;

create or replace function app.typed_actions(customer uuid, type text, typed jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
        perform app.need(box in ('loc', 'shot1', 'warn', 'block', 'ask', 'trial', 'lock', 'email_manager', 'push_manager', 'push_employee', 'sms_manager')
          and jsonb_typeof(typed -> box) = 'boolean' and (box <> 'block' or type in ('web', 'profile')) and (box not in ('ask', 'trial') or type = 'profile'), 'actions');
        if typed -> box = 'true' then
          answer := answer || jsonb_build_object(box, true);
        end if;
    end case;
  end loop;
  perform app.need(answer <> '{}' and not answer ?& '{block,ask}' and (not answer ? 'trial' or answer ?| '{block,ask}'), 'actions');
  return answer;
exception when raise_exception then
  raise exception 'invalid: actions';
end $function$;

create or replace function app.rule_do(rule rules, pictures boolean, shows boolean)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select jsonb_strip_nulls(jsonb_build_object(
    -- Nothing on the screen is kept in Private time, also not for the rule about it.
    'screenshot', case when pictures and rule.type <> 'priv' and rule.actions ? 'shot1' then true end,
    'screenshots', case when pictures and rule.type <> 'priv' then rule.actions -> 'shots' end,
    'record', case when pictures and rule.type <> 'priv' then rule.actions -> 'rec' end,
    'warn', case when shows and rule.actions ? 'warn' then true end,
    'block', case when rule.actions ? 'block' then true end,
    -- The window with "Ask for it". Someone in Background mode never sees one. On a shared device there is nobody, so `shows` is empty.
    'ask', case when rule.type = 'profile' and rule.actions ?| '{block,ask}' and shows is not false then true end,
    'lock', case when rule.actions ? 'lock' then true end));
$function$;

create or replace function app.is_for_device(rule rules, device devices)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case rule.type when 'web' then true when 'word' then true when 'idle' then true when 'hours' then true
    when 'profile' then app.holds_now(rule) and app.holds_to_profiles(device)
    -- As with those logs: nothing about the whole of a device that has private accounts.
    when 'usb' then not device.only_selected
    when 'signin' then not device.only_selected and device.device_use <> 'shared'
    when 'clip' then (select e.clipboard_since is not null from public.entities e where e.id = rule.entity_id)
    else false end;
$function$;

create or replace function app.rule_for_device(rule rules, pictures boolean, shows boolean, hours jsonb, zone text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', rule.id, 'type', rule.type)
    || case rule.type
      when 'web' then jsonb_build_object('minutes', rule.trigger -> 'minutes') || app.target_for_device(rule.trigger ->> 'what')
      when 'word' then jsonb_strip_nulls(jsonb_build_object('words', rule.trigger ->> 'what', 'in', (
        select jsonb_agg(app.target_for_device(app.typed_target(p.name)) order by p.place)
        from regexp_split_to_table(rule.trigger ->> 'apps', ',') with ordinality p (name, place) where trim(p.name) <> '')))
      -- Which names those are the device asks each time (public.device_judge), because a profile can hold thousands.
      when 'profile' then jsonb_build_object('minutes', rule.trigger -> 'minutes')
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
      'whenApp', case when rule.conditions ? 'app' then app.target_for_device(app.typed_target(rule.conditions ->> 'app')) end))
    || jsonb_build_object('do', app.rule_do(rule, pictures, shows));
$function$;

/** Which of these apps and websites a rule about a profile watches for, and whether a list names it. */
drop function app.watched(jsonb, uuid, date, app.basis, text[], text[]);
create function app.watched(rule_trigger jsonb, customer uuid, day date, basis app.basis, kinds text[], names text[])
returns table (kind text, name text, is_named boolean)
language plpgsql stable set search_path = '' as $$
declare
  one constant uuid := case when rule_trigger ->> 'profile' not in ('own', 'company') then (rule_trigger ->> 'profile')::uuid end;
begin
  if coalesce(cardinality(names), 0) = 0 then
    return;
  end if;
  -- With nothing on any of the lists there is no profile that something could be outside of.
  if not exists (
    select from public.productivity_groups g join public.productivity_items i on i.entity_id = customer and i.group_id = g.id
      and coalesce(i.from_day <= watched.day, true) and coalesce(i.to_day > watched.day, true)
    where g.entity_id = customer and case when one is not null then g.list_id = one
        and exists (select from public.productivity_profiles p where p.id = one and p.removed_at is null)
      else g.list_id is null or g.list_id = any (basis.lists) end)
  then
    return;
  end if;
  return query
    select j.kind, j.name, coalesce(s.is_said and j.entry_kind <> 'rest', false)
    from app.judge(customer, watched.day, basis.lists, basis.levels, basis.on_device, array_fill(1::smallint, array[cardinality(names)]), kinds, names) j
    -- The company's list has no say where the rule names a profile.
    cross join lateral (select j.level is not null and (one is null or j.list is not distinct from one) as is_said) s
    where case rule_trigger ->> 'part'
      when 'unproductive' then s.is_said and j.verdict = 'unproductive' and (j.entry_kind <> 'rest' or not app.is_everywhere(j.kind, j.name))
      when 'listed' then s.is_said and j.entry_kind <> 'rest'
      else (s.is_said and j.verdict = 'unproductive' and j.entry_kind <> 'rest')
        or ((not s.is_said or (j.entry_kind = 'rest' and j.verdict <> 'productive')) and not app.is_everywhere(j.kind, j.name)) end;
end $$;

create or replace function app.fire_profile_rules(device public.devices, person uuid, first_at timestamptz, last_at timestamptz) returns void
language plpgsql set search_path = '' as $$
declare
  rule public.rules;
  there public.devices := device;
  since timestamptz;
  least_s int;
  counted tstzmultirange;
  on_trial boolean;
  found record;
begin
  -- Most companies have none, and devices send all day.
  if not exists (select from public.rules r where r.entity_id = device.entity_id and r.type = 'profile' and r.is_on and r.deleted_at is null) then
    return;
  end if;
  for rule in select r.* from app.rules_over(device, person) r where r.type = 'profile' and r.active_since < last_at
      -- A device that holds people to their profile says itself what it did.
      and not app.is_for_device(r, device) loop
    on_trial := rule.actions ? 'trial';
    continue when rule.conditions ? 'no_timer' and app.timer_runs(person);
    begin
      least_s := (rule.trigger ->> 'minutes')::int * 60;
      since := greatest(rule.active_since, first_at - least_s * 2 * interval '1 second' - interval '30 minutes');
      counted := app.rule_times(rule, device.id, person, since, last_at) - app.private_between(device.id, device.entity_id, since, last_at);
      continue when isempty(counted);
      for found in
        with days as materialized (
          select g::date as day, app.hours_of(person, device.id, g::date) as hours
          from generate_series(app.day_of(person, device.id, since), app.day_of(person, device.id, last_at), interval '1 day') g
        ),
        pieces as materialized (
          select a.id, lower(t.span) as started_at, upper(t.span) as ended_at, a.location_id, a.area_id,
            case when a.site_host is null then 'app' else 'site' end as kind, coalesce(app.without_www(a.site_host), a.app_name) as name,
            -- Each day has the profiles that counted on it.
            coalesce((select d.day from days d where a.started_at <@ d.hours limit 1), (select max(d.day) from days d)) as day,
            -- Each name is blocked by itself. A rule that only tells takes them together.
            case when on_trial then concat_ws(' ', a.site_host is null, coalesce(app.without_www(a.site_host), a.app_name)) end as part
          from public.app_usage a cross join lateral unnest(tstzmultirange(tstzrange(a.started_at, a.ended_at)) * counted) t (span)
          -- No piece is longer than an hour.
          where a.entity_id = device.entity_id and a.device_id = device.id and a.person_id is not distinct from person
            and a.started_at >= since - interval '1 hour' and a.started_at <= last_at
            and (not rule.conditions ? 'app' or app.is_target(app.typed_target(rule.conditions ->> 'app'), a.app_name, a.site_host))
        ),
        named as materialized (
          select n.day, array_agg(n.kind order by n.kind, n.name) as kinds, array_agg(n.name order by n.kind, n.name) as names
          from (select distinct p.day, p.kind, p.name from pieces p) n group by n.day
        ),
        hits as (
          select p.*, p.started_at > max(p.ended_at) over (partition by p.part order by p.started_at, p.id rows between unbounded preceding and 1 preceding)
            + interval '30 seconds' as begins
          from named n
          cross join lateral app.watched(rule.trigger, device.entity_id, n.day,
            app.basis_for_rule(rule.trigger, device.entity_id, person, device.area_id, device.id), n.kinds, n.names) w
          join pieces p on p.day = n.day and p.kind = w.kind and p.name = w.name
          where not on_trial or not app.is_never_held(w.kind, w.name)
        ),
        runs as (select h.*, count(*) filter (where h.begins) over (partition by h.part order by h.started_at, h.id) as run from hits h),
        sums as (
          select r.*, coalesce(sum(extract(epoch from r.ended_at - r.started_at)) over (partition by r.part, r.run order by r.started_at, r.id
              rows between unbounded preceding and 1 preceding), 0) as before_s,
            min(r.started_at) over (partition by r.part, r.run) as run_from, max(r.ended_at) over (partition by r.part, r.run) as run_to
          from runs r
        ),
        crossed as (
          select s.*, s.started_at + (least_s - s.before_s) * interval '1 second' as at from sums s
          where s.before_s <= least_s and s.before_s + extract(epoch from s.ended_at - s.started_at) >= least_s
        )
        select distinct on (c.part, c.run) c.* from crossed c
        -- What was here before this upload has had its turn.
        where c.ended_at > first_at
        order by c.part, c.run, c.started_at, c.id
      loop
        if on_trial then
          insert into app.rule_trials as r (rule_id, device_id, person_id, day, kind, name, moments)
            values (rule.id, device.id, person, found.day, found.kind, found.name, array[found.at])
            on conflict (rule_id, device_id, person_id, day, kind, name) do update set moments = array(select m from unnest(r.moments || excluded.moments) m order by m)
            -- Not the same visit, which came in several parts.
            where not exists (select from unnest(r.moments) m where m between found.run_from and found.run_to);
          continue;
        end if;
        continue when exists (select from public.rule_fires f where f.entity_id = device.entity_id and f.rule_id = rule.id and f.device_id = device.id
          and f.person_id is not distinct from person and f.fired_at >= found.run_from and f.fired_at <= found.run_to);
        there.location_id := found.location_id;
        there.area_id := found.area_id;
        perform app.fire_rule(rule, there, person, found.at, jsonb_build_object('what', found.name, 'part', rule.trigger ->> 'part',
          'whose', case when rule.trigger ->> 'profile' = 'own' then 'own' else 'chosen' end));
      end loop;
    exception when others then
      -- What the device sent stays. The database's log says what went wrong.
      raise warning 'Rule % could not look at device %: % %', rule.id, device.id, sqlstate, sqlerrm;
    end;
  end loop;
end $$;

create or replace function app.drop_private_between(device devices, times tstzmultirange)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  since constant timestamptz := lower(times);
  until constant timestamptz := upper(times);
  log record;
  asked public.profile_requests;
  asks record;
  dropped int;
  tries timestamptz[];
begin
  if times is null or isempty(times) then
    return;
  end if;
  for log in select * from (values ('print_jobs', 'printed_at'), ('usb_events', 'happened_at'), ('scan_events', 'happened_at'),
      ('clipboard_events', 'happened_at'), ('network_events', 'started_at'), ('idle_answers', 'started_at')) v (name, moment) loop
    execute format('delete from public.%1$I e where e.entity_id = $1 and e.device_id = $2 and e.%2$I >= $3 and e.%2$I < $4 and e.%2$I <@ $5',
      log.name, log.moment) using device.entity_id, device.id, since, until, times;
  end loop;
  delete from public.anomaly_flags f where f.entity_id = device.entity_id and f.device_id = device.id and f.kind = 'steady_input'
    and f.started_at < until and f.ended_at > since and tstzrange(f.started_at, f.ended_at) && times;
  -- That someone was in Private time for long is itself no secret, and says nothing of what they did.
  perform app.forget_fires(array(select f.id from public.rule_fires f join public.rules r on r.id = f.rule_id
    where f.entity_id = device.entity_id and f.device_id = device.id and f.fired_at >= since and f.fired_at < until and f.fired_at <@ times
      and r.type in ('web', 'profile', 'word', 'idle', 'hours', 'usb', 'signin', 'clip')));
  with parts as (
    update app.rule_trials t set moments = array(select m from unnest(t.moments) m where not m <@ times order by m)
      where t.device_id = device.id and t.day between since::date - 1 and until::date + 1 and exists (select from unnest(t.moments) m where m <@ times)
      returning t.rule_id)
  select count(*) into dropped from parts;
  if dropped > 0 then
    delete from app.rule_trials t where t.device_id = device.id and t.moments = '{}';
  end if;
  -- What was asked for then. When it was asked for at another time as well, only that stays.
  for asked in select q.* from public.profile_requests q where q.entity_id = device.entity_id and q.device_id = device.id
      and q.asked_at >= since and q.asked_at < until and q.asked_at <@ drop_private_between.times loop
    select count(*), max(f.fired_at) into asks from public.rule_fires f where f.entity_id = device.entity_id and f.device_id = device.id
      and f.is_asked and f.person_id is not distinct from asked.person_id and lower(f.what) = lower(asked.name)
      and f.fired_at < asked.asked_at and f.created_at >= asked.created_at - interval '1 hour';
    if asks.count = 0 then
      delete from public.profile_requests q where q.id = asked.id;
    else
      update public.profile_requests q set asked_at = asks.max, times = asks.count, changed_at = now() where q.id = asked.id;
    end if;
  end loop;
  update public.network_events e set ended_at = greatest(e.started_at, app.outside_private(device, e.ended_at))
    where e.entity_id = device.entity_id and e.device_id = device.id and e.ended_at >= since and e.ended_at < until and e.ended_at <@ times;

  with gone as (
    delete from public.failed_signins e where e.entity_id = device.entity_id and e.device_id = device.id
      and e.happened_at >= since and e.happened_at < until and e.happened_at <@ times returning e.happened_at)
  select array_agg(g.happened_at) into tries from gone g;
  if tries is not null then
    delete from public.alerts a where a.entity_id = device.entity_id and a.device_id = device.id and a.type = 'failed_signins'
      and a.state = 'new' and a.notes = '[]' and (a.fired_at <@ times or (select count(*) from public.failed_signins f where f.entity_id = device.entity_id and f.device_id = device.id
          and f.happened_at between a.fired_at - interval '10 minutes' and a.fired_at) < (app.alert_rule(device.entity_id, 'failed_signins')).limit_value)
      and exists (select from unnest(tries) t where a.fired_at between t - interval '10 minutes' and t + interval '10 minutes');
    perform app.note_failed_signin(device, f.happened_at) from (
      select distinct e.happened_at from public.failed_signins e
      where e.entity_id = device.entity_id and e.device_id = device.id
        and exists (select from unnest(tries) t where e.happened_at between t - interval '20 minutes' and t + interval '10 minutes')
      order by e.happened_at) f;
  end if;
end $function$;

create or replace function app.rule_commands(device devices)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('name', 'rule', 'id', o.sent_id, 'type', o.type, 'do', o.part) order by o.created_at, o.id), '[]')
  from (
    select distinct on (f.alert_id) f.id, f.sent_id, f.created_at, f.fired_at, r.type, d.part
    from public.rule_fires f join public.rules r on r.id = f.rule_id and r.deleted_at is null and r.is_on
    cross join lateral (select app.rule_do(r, not (app.capture_for(device, f.person_id)).shots_off, app.has_my_day(f.person_id)) - case when r.type = 'profile' then '{block,ask}'::text[] else '{}' end as part) d
    where f.entity_id = device.entity_id and f.device_id = device.id and f.for_device and f.created_at > now() - interval '10 minutes' and d.part <> '{}'
      -- A day that is judged late began long before. Apps that a device sends after hours without internet are no reason to lock it now.
      and f.fired_at > now() - case when r.type = 'profile' then interval '15 minutes' else interval '1 day' end
      and app.may_record(device) and app.is_still_there(device.id, app.account_in(device), now(), f.person_id, f.area_id)
    order by f.alert_id, f.created_at, f.id) o;
$function$;

-- 3. What the device asks and tells.

/**
 * The day whose lists hold someone now. A night shift belongs to the day before, but what was added to a list after midnight has to open at once.
 */
create function app.day_held(customer uuid, person uuid, device uuid) returns date
language sql stable set search_path = '' as $$
  select greatest(app.day_of(person, device, now()), app.first_day(customer, 'today'));
$$;

/** Which of these names a rule holds someone to now, and whether a list names them or it was only never sorted. */
create function app.held_names(rule public.rules, device public.devices, person uuid, kinds text[], names text[])
returns table (kind text, name text, is_named boolean)
language sql stable set search_path = '' as $$
  select w.kind, w.name, w.is_named from app.watched(rule.trigger, device.entity_id, app.day_held(device.entity_id, person, device.id),
    app.basis_for_rule(rule.trigger, device.entity_id, person, device.area_id, device.id), kinds, names) w
  where not app.is_never_held(w.kind, w.name);
$$;

/** Changes whenever an answer to public.device_judge can change, so that the device asks again. */
create function app.judge_version(device public.devices, person uuid) returns text
language sql stable set search_path = '' as $$
  select md5(concat_ws(' ', b.lists, b.levels, app.day_held(device.entity_id, person, device.id),
    (select max(g.updated_at) from public.productivity_groups g where g.entity_id = device.entity_id),
    (select concat_ws(' ', count(*), sum(r.times), max(r.changed_at)) from public.profile_requests r where r.entity_id = device.entity_id and r.device_id = device.id),
    (select max(r.changed_at) from public.rules r where r.entity_id = device.entity_id and r.type = 'profile')))
  from app.basis_over(device.entity_id, person, coalesce((select u.area_id from public.users u where u.id = person), device.area_id),
    app.teams_of(device.entity_id, person), array[device.id]) b;
$$;

/**
 * A device with a rule about a profile asks what that says of an app or a website that came to the front (docs/device-messages.md).
 * It says only what is blocked or asked about. Nothing of it is kept.
 */
create function public.device_judge(device_key text, account text, items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  device constant public.devices := app.device_of_key(device_key);
  who record;
  asked record;
  answers jsonb;
begin
  perform app.need(jsonb_typeof(items) = 'array', 'items');
  if jsonb_array_length(items) > 100 or (app.hit('judge ' || device.id, 600, interval '10 minutes', interval '1 minute')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;
  select * into who from app.credit(device.id, device_judge.account, now());
  if who.location_id is null or not app.may_record(device) or app.is_private(device.id, device.entity_id, now())
    or exists (select from public.private_time t where t.entity_id = device.entity_id and t.device_id = device.id and t.started_at <= now() and app.private_until(t) > now())
  then
    return jsonb_build_object('version', '', 'answers', '[]'::jsonb);
  end if;
  select array_agg(n.kind) as kinds, array_agg(n.name) as names into asked from (
    select distinct case when i ? 'site' then 'site' else 'app' end as kind,
      case when i ? 'site' then app.without_www(app.site_of(trim(i ->> 'site'))) else app.short_text(i, 'app') end as name
    from jsonb_array_elements(items) i) n where n.name is not null;
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('rule', r.id, case h.kind when 'site' then 'site' else 'app' end, h.name, 'answer', v.answer,
      'state', case when q.is_waiting then 'waiting' when q.is_declined then 'declined' end)) order by r.sequence, h.kind, h.name) into answers
    from app.rules_over(device, who.person_id) r
    cross join lateral app.held_names(r, device, who.person_id, asked.kinds, asked.names) h
    -- The last answer that someone got here about this name, and whether they wait for another one.
    cross join lateral (select coalesce((array_agg(p.state order by p.decided_at desc) filter (where p.state <> 'waiting'))[1] = 'declined', false) as is_declined,
        coalesce(bool_or(p.state = 'waiting'), false) as is_waiting
      from public.profile_requests p where p.entity_id = device.entity_id and p.device_id = device.id
        and p.person_id is not distinct from who.person_id and p.kind = h.kind and lower(p.name) = lower(h.name)) q
    cross join lateral (select case when r.actions ? 'block' and (h.is_named or q.is_declined or exists (
        -- A name that nobody here used before the rule began to block, such as a new version of the billing program, is asked about first.
        select from app.apps_seen s where s.entity_id = device.entity_id and s.kind = h.kind and lower(s.name) = lower(h.name) and s.is_used
          and s.used_since < r.holds_since)) then 'block' else 'ask' end as answer) v
    where r.type = 'profile' and app.is_for_device(r, device)
      -- Who asked for the first time can go on until someone answers.
      and not (v.answer = 'ask' and q.is_waiting and not q.is_declined);
  return jsonb_build_object('version', app.judge_version(device, who.person_id), 'answers', coalesce(answers, '[]'));
end $$;
revoke execute on function public.device_judge(text, text, jsonb) from public, authenticated;
grant execute on function public.device_judge(text, text, jsonb) to anon;

/** "Ask for it" on the window at the device. */
create function app.ask_for_name(device public.devices, account text, fire text, is_site boolean, said text) returns boolean
language plpgsql set search_path = '' as $$
declare
  fired public.rule_fires;
  who record;
  request public.profile_requests;
  reader uuid;
begin
  select f.* into fired from public.rule_fires f join public.rules r on r.id = f.rule_id and r.type = 'profile'
    where f.entity_id = device.entity_id and f.device_id = device.id and f.sent_id::text = fire;
  select * into who from app.credit(device.id, account, now());
  if fired.what is null or who.location_id is null or who.person_id is distinct from fired.person_id
    -- In Background mode nobody saw a window. On a shared device there is nobody, and the window is there.
    or not coalesce(app.has_my_day(fired.person_id), fired.person_id is null)
    or (select count(*) >= 50 from public.profile_requests r where r.entity_id = device.entity_id and r.device_id = device.id
      and r.changed_at > now() - interval '1 day')
  then
    return false;
  end if;
  -- The device sends it again when it didn't hear that it arrived.
  if fired.is_asked then
    return true;
  end if;
  update public.rule_fires f set is_asked = true where f.id = fired.id;
  -- What waited under a rule that is gone is no longer shown to anyone, so this one is new.
  delete from public.profile_requests r where r.entity_id = device.entity_id and r.device_id = device.id and r.state = 'waiting'
    and exists (select from public.rules w where w.id = r.rule_id and (w.deleted_at is not null or w.type <> 'profile'));
  insert into public.profile_requests as r (entity_id, device_id, person_id, location_id, area_id, rule_id, kind, name, note, asked_at)
    values (device.entity_id, device.id, fired.person_id, fired.location_id, fired.area_id, fired.rule_id, case when is_site then 'site' else 'app' end, fired.what, said, fired.fired_at)
    on conflict (entity_id, device_id, coalesce(person_id, device_id), kind, lower(name)) where state = 'waiting'
    do update set times = r.times + 1, note = coalesce(excluded.note, r.note), rule_id = excluded.rule_id,
      asked_at = greatest(r.asked_at, excluded.asked_at), changed_at = now() returning * into request;
  if request.times = 1 then
    for reader in select l.person_id from app.leaders(device.entity_id) l where l.person_id is distinct from fired.person_id
        and (l.base = 'super_admin' or (l.base = 'admin' and exists (select from public.role_permissions g where g.role_id = l.role_id and g.permission = 'profiles.manage'))) loop
      perform app.notify(reader, 'app_asked', app.request_facts(request), '/mon-profiles');
    end loop;
  end if;
  return true;
end $$;

create function app.request_facts(request public.profile_requests) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('name', request.name, 'kind', request.kind, 'note', request.note, 'state', request.state,
    'who', (select app.full_name(u) from public.users u where u.id = request.person_id),
    'device', (select d.number from public.devices d where d.id = request.device_id)));
$$;

create or replace function app.save_fires(device devices, logs jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  fires constant jsonb := coalesce(nullif(logs -> 'ruleFires', 'null'), '[]');
  answers constant jsonb := coalesce(nullif(logs -> 'ruleAnswers', 'null'), '[]');
  near constant text := nullif(left(trim(logs ->> 'place'), 120), '');
  item record;
  who record;
  rule public.rules;
  there public.devices;
  refused uuid[] := '{}';
  blocked text;
  watched text;
begin
  perform app.check_list(fires, 100, true);
  perform app.check_list(answers, 100, true);
  -- A copied key can't fill the database. A device keeps them and tries again later.
  if jsonb_array_length(fires) > 0 and (select count(*) >= 300 from public.rule_fires f where f.entity_id = device.entity_id and f.device_id = device.id
      and not f.for_device and f.fired_at > now() - interval '11 days' and f.created_at > now() - interval '1 hour') then
    raise exception 'limit_reached';
  end if;
  for item in select distinct on (f ->> 'rule', v.at, v.id) v.*, f ->> 'rule' as rule, f ->> 'account' as account, app.short_text(f, 'what') as what, f ->> 'block' as block,
        coalesce(f -> 'site' = 'true', false) as is_site
      from jsonb_array_elements(fires) f
      cross join lateral (select (f ->> 'id')::uuid as id, least(app.moment(f, 'at'), now()) as at, app.moment(f, 'at') as said_at) v
      order by f ->> 'rule', v.at, v.id loop
    continue when exists (select from public.rule_fires f where f.entity_id = device.entity_id and f.device_id = device.id and f.sent_id = item.id);
    rule := null;
    if pg_input_is_valid(item.rule, 'uuid') then
      select r.* into rule from public.rules r where r.entity_id = device.entity_id and r.id = item.rule::uuid and coalesce(r.deleted_at > item.at, true);
    end if;
    select * into who from app.credit(device.id, item.account, item.at);
    there := device;
    there.location_id := who.location_id;
    there.area_id := who.area_id;
    if rule.id is null or who.location_id is null or not coalesce(item.said_at < now() + interval '10 minutes' and item.at > now() - interval '10 days', false)
      or not app.is_for_device(rule, device) or not app.may_record(device) or app.is_private(device.id, device.entity_id, item.at)
      or (rule.type = 'clip' and item.at < (select e.clipboard_since from public.entities e where e.id = device.entity_id))
      or item.at < rule.created_at or (not rule.is_on and item.at >= rule.changed_at)
      -- It follows its settings, so what changed since isn't its fault.
      or (item.at >= rule.active_since and not (coalesce(item.at < (rule.valid_until + 1)::timestamp
          at time zone (select e.time_zone from public.entities e where e.id = device.entity_id), true) and app.covers(rule, device, who.person_id)))
    then
      refused := refused || item.id;
      continue;
    end if;
    -- What the device says of a block counts for as long as it may not have heard that the rule changed.
    blocked := case
      when rule.type = 'web' and (rule.actions ? 'block' or item.at < rule.changed_at) and (item.block in ('done', 'again', 'failed')
        or (item.block = 'unseen' and app.target_for_device(rule.trigger ->> 'what') ? 'sites')) then item.block
      when rule.type = 'profile' and item.block in ('done', 'again', 'failed', 'unseen', 'ask') then item.block end;
    -- A program that doesn't say so didn't block it.
    if blocked is null and rule.actions ? 'block' and item.at >= rule.changed_at then
      blocked := 'failed';
    end if;
    if rule.type = 'profile' then
      -- Only a name that the rule watches for. A title of a page never gets here.
      watched := (select w.name from app.held_names(rule, device, who.person_id, array[case when item.is_site then 'site' else 'app' end],
        array[case when item.is_site then app.without_www(app.site_of(item.what)) else item.what end]) w);
    end if;
    perform app.fire_rule(rule, there, who.person_id, item.at, case when rule.type = 'profile' then jsonb_build_object('part', rule.trigger ->> 'part',
        'whose', case when rule.trigger ->> 'profile' = 'own' then 'own' else 'chosen' end) else '{}' end || jsonb_build_object('block', blocked, 'what', case
      when rule.type = 'usb' then item.what
      -- The name of a browser or a VPN. An address or the title of a page has no place in it.
      when blocked = 'unseen' then case when char_length(item.what) <= 60 and item.what !~* '[/@:]|[a-z0-9-]\.[a-z]{2,}' then item.what end
      when rule.type = 'profile' then watched
      -- The site that it was, when it is one that the rule names. A title of a page never gets here.
      when rule.type = 'web' and app.is_target(rule.trigger ->> 'what', item.what, lower(item.what)) then item.what end), null, item.id);
  end loop;

  for item in select (a ->> 'id')::uuid as id, a ->> 'fire' as fire, app.shown_to(device, a ->> 'account', now()) as person,
      nullif(left(trim(a ->> 'note'), 200), '') as note, a ->> 'account' as account, coalesce(a -> 'ask' = 'true', false) as asks,
      coalesce(a -> 'site' = 'true', false) as is_site from jsonb_array_elements(answers) a loop
    if item.asks then
      if not app.ask_for_name(device, item.account, item.fire, item.is_site, item.note) then
        refused := refused || item.id;
      end if;
      continue;
    end if;
    update public.alerts a set detail = a.detail || jsonb_strip_nulls(jsonb_build_object('for_work', true, 'work_note', item.note))
      from public.rule_fires f where f.entity_id = device.entity_id and f.device_id = device.id and f.sent_id::text = item.fire and f.person_id = item.person
        and a.entity_id = f.entity_id and a.id = f.alert_id;
    if not found then
      refused := refused || item.id;
    end if;
  end loop;

  if near is not null then
    with wanted as (
      update public.rule_fires f set place_wanted = false where f.entity_id = device.entity_id and f.device_id = device.id and f.place_wanted
        and f.fired_at > now() - interval '1 day' returning f.*)
    insert into public.location_snapshots (entity_id, device_id, person_id, location_id, area_id, happened_at, place)
      select distinct on (w.person_id) w.entity_id, w.device_id, w.person_id, w.location_id, w.area_id, w.fired_at, near
      from wanted w join public.entities e on e.id = w.entity_id
      -- Where it is now says little about an hour ago.
      where w.fired_at > now() - interval '15 minutes' and e.location_since <= w.fired_at order by w.person_id, w.fired_at desc;
  end if;
  return refused;
end $function$;

create or replace function public.device_check_in(device_key text, settings_version integer, program_version text, device_clock timestamp with time zone, account jsonb DEFAULT NULL::jsonb, unsent_since timestamp with time zone DEFAULT NULL::timestamp with time zone, tells_owner boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device public.devices := app.device_of_key(device_key);
  account_now uuid;
  settings_now jsonb;
  commands jsonb;
  timer jsonb := '{}';
begin
  if device_clock is null or coalesce(char_length(trim(program_version)), 0) not between 1 and 40 then
    raise exception 'invalid';
  end if;
  -- What may be recorded can depend on the program, so on the one that asks now.
  device.program_version := trim(device_check_in.program_version);
  device.tells_owner := coalesce(device_check_in.tells_owner, false);
  account_now := app.account_in_use(device, case when app.may_record(device) then account end);
  settings_now := app.device_settings(device);
  update public.devices p set
    last_seen_at = now(),
    program_version = trim(device_check_in.program_version),
    tells_owner = coalesce(device_check_in.tells_owner, false),
    -- A clock can be thousands of years wrong. Ten years either way says enough.
    clock_offset_seconds = greatest(-315360000, least(315360000, extract(epoch from device_clock - clock_timestamp())))::int,
    unsent_since = case when device_check_in.unsent_since is not null then
      greatest(least(device_check_in.unsent_since, now()), now() - interval '30 days') end,
    signed_in_account_id = account_now,
    settings = settings_now,
    settings_version = p.settings_version + (settings_now is distinct from p.settings)::int
    where p.id = device.id
    returning * into device;
  -- Once an hour is enough to tell which keys are in use.
  update public.device_keys k set last_used_at = now()
    where k.device_id = device.id and k.cancelled_at is null and coalesce(k.last_used_at < now() - interval '1 hour', true);
  commands := app.commands_for(device);
  if jsonb_path_exists(settings_now, '$.**.noTimer') then
    timer := jsonb_build_object('timer_running', app.timer_runs(coalesce(device.person_id,
      (select a.person_id from public.device_accounts a where a.id = account_now))));
  end if;
  if jsonb_path_exists(settings_now, '$.**.rules[*] ? (@.type == "profile")') then
    timer := timer || jsonb_build_object('profile_version', app.judge_version(device, coalesce(device.person_id,
      (select a.person_id from public.device_accounts a where a.id = account_now))));
  end if;
  return jsonb_build_object(
    'server_time', clock_timestamp(),
    'wake_channel', app.wake_channel(device.id),
    'settings', case when device_check_in.settings_version is distinct from device.settings_version then
      jsonb_build_object('version', device.settings_version) || settings_now end)
    || case when commands = '[]' then '{}' else jsonb_build_object('commands', commands) end || timer;
end $function$;

-- 4. The pages.

/** What a rule on trial would have blocked in the last 7 days, as far as the reader sees those people and devices. */
create function app.trial_of(me public.users, rule public.rules) returns jsonb
language sql stable set search_path = '' as $$
  with seen as materialized (
    select t.* from app.rule_trials t join public.devices d on d.id = t.device_id
    where t.rule_id = rule.id and t.day > (now() at time zone (select e.time_zone from public.entities e where e.id = me.entity_id))::date - 7
      and case when t.person_id is null then d.area_id = any ((select app.my_scope_area_ids())::uuid[])
        else t.person_id = any ((select app.my_person_ids())::uuid[]) and t.person_id <> me.id end),
  names as (
    select s.kind, s.name, sum(cardinality(s.moments))::int as times, count(distinct s.device_id)::int as devices, count(distinct s.person_id)::int as people,
      max(s.moments[cardinality(s.moments)]) as last_at
    from seen s group by s.kind, s.name)
  select jsonb_build_object('count', (select count(*) from names), 'names', coalesce((select jsonb_agg(to_jsonb(n) order by n.times desc, lower(n.name))
    from (select * from names order by times desc, lower(name) limit 100) n), '[]'));
$$;

create or replace function public.rule_page(number text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'profiles', case when app.can('rules.manage') then (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by lower(p.name)), '[]')
      from public.productivity_profiles p where p.id = any (app.my_profile_ids())) else '[]' end,
    'devices', case when app.can('rules.manage') then app.devices_to_pick(me) else '[]' end,
    'trial', case when one.type = 'profile' and one.actions ? 'trial' then app.trial_of(me, one) end,
    -- They have an older version of the Windows program, so there the rule only tells.
    'too_old', case when app.holds_now(one) then (select coalesce(jsonb_agg(d.number order by d.number collate app.numbered), '[]')
      from app.scope_devices(me.entity_id, app.items_of(one), app.scope_people(me.entity_id, app.items_of(one), true)) d
      where d.id = any (app.my_device_ids()) and not app.holds_to_profiles(d)) end,
    'categories', (select jsonb_agg(c.name order by c.place) from app.site_categories c),
    'can_push', case when app.can('rules.manage') then (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u))
        order by u.first_name, u.last_name, u.id), '[]')
      from public.users u join public.user_logins l on l.user_id = u.id where u.entity_id = me.entity_id and u.status = 'active') else '[]' end);
end $function$;

create or replace function public.rule_save(rule uuid, typed jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('rules.manage');
  was public.rules;
  now_is public.rules;
  was_facts jsonb;
  facts jsonb;
  -- What it does and what it is called, not what it watches for.
  said constant text[] := '{name,actions,emails_to,outside_addresses}';
  picked public.scope_items[];
  line record;
  addresses_before constant text[] := array(select e.outside_email from public.email_recipients e where e.entity_id = me.entity_id
    and e.rule_id = rule_save.rule and e.outside_email is not null);
  addresses_now text[];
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
  perform app.need(now_is.type in ('web', 'profile', 'word', 'idle', 'late', 'hours', 'usb', 'signin', 'priv', 'offline', 'pattern', 'tamper', 'clip'), 'type');
  now_is.trigger := app.typed_trigger(now_is.type, typed -> 'trigger');
  perform app.need(app.names_a_list(me.entity_id, now_is.trigger), 'trigger');
  picked := app.typed_scope(me.entity_id, typed -> 'scope', true);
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
  now_is.holds_since := case when app.holds_now(now_is) and now_is.actions ? 'block' then coalesce(was.holds_since, now()) end;
  if was.id is null then
    now_is.id := gen_random_uuid();
    insert into public.scope_sets (entity_id) values (me.entity_id) returning id into now_is.scope_set_id;
    insert into public.rules (id, entity_id, sequence, name, type, trigger, scope_set_id, valid_mode, valid_until, conditions, actions, holds_since)
      values (now_is.id, me.entity_id, app.next_number(me.entity_id, 'rule'), now_is.name, now_is.type, now_is.trigger, now_is.scope_set_id,
        now_is.valid_mode, now_is.valid_until, now_is.conditions, now_is.actions, now_is.holds_since) returning * into now_is;
  else
    update public.rules r set name = now_is.name, type = now_is.type, trigger = now_is.trigger, valid_mode = now_is.valid_mode,
        valid_until = now_is.valid_until, conditions = now_is.conditions, actions = now_is.actions,
        holds_since = now_is.holds_since
      where r.id = was.id returning * into now_is;
    delete from public.scope_items i where i.entity_id = me.entity_id and i.scope_set_id = now_is.scope_set_id;
  end if;
  insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id, location_ids, created_at)
    select me.entity_id, now_is.scope_set_id, i.side, i.kind, i.target_id, i.location_ids, i.created_at from unnest(picked) i;

  if now_is.actions ? 'email_to' then
    begin
      perform app.save_recipients(me, typed -> 'actions' -> 'email_to', now_is.id, null);
    exception when raise_exception then
      raise exception 'invalid: actions';
    end;
  else
    delete from public.email_recipients e where e.entity_id = me.entity_id and e.rule_id = now_is.id;
  end if;
  addresses_now := array(select e.outside_email from public.email_recipients e where e.entity_id = me.entity_id and e.rule_id = now_is.id
    and e.outside_email is not null);

  facts := app.rule_facts(now_is);
  if facts is distinct from was_facts then
    update public.rules r set changed_at = now(), active_since = case when (facts - said) is distinct from (was_facts - said) then now()
      else r.active_since end where r.id = now_is.id;
    perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Rule created' else 'Rule changed' end, 'rule', now_is.id,
      case when was.id is not null then app.only_changes(was_facts, facts) end,
      case when was.id is not null then app.only_changes(facts, was_facts) else facts end, now_is.name);
  end if;
  -- The trail keeps no one's address, so it says which company it is at.
  for line in select a.address, true as is_new from unnest(addresses_now) a (address) where a.address <> all (addresses_before)
      union all select a.address, false from unnest(addresses_before) a (address) where a.address <> all (addresses_now) order by 2 desc, 1 loop
    perform app.write_audit(me.entity_id, me.id, case when line.is_new then 'Rule recipient added' else 'Rule recipient removed' end, 'rule', now_is.id,
      null, null, now_is.name || ' · an address at ' || split_part(line.address, '@', 2));
  end loop;
  return jsonb_build_object('id', now_is.id, 'number', now_is.number, 'offline', (
    select count(*) from app.scope_devices(me.entity_id, picked, app.scope_people(me.entity_id, picked, true)) p
      where coalesce(p.last_seen_at < now() - interval '2 minutes', true)));
end $function$;

create or replace function public.rule_preview(type text, trigger jsonb, items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('rules.manage');
  picked constant public.scope_items[] := app.typed_scope(me.entity_id, items, true);
  people constant uuid[] := app.scope_people(me.entity_id, picked, true);
  devices constant uuid[] := array(select p.id from app.scope_devices(me.entity_id, picked, people) p);
  offline text[];
  checked jsonb;
begin
  -- Half filled in, it has no number yet.
  begin
    checked := app.typed_trigger(rule_preview.type, rule_preview.trigger);
    perform app.need(app.names_a_list(me.entity_id, checked), 'trigger');
  exception when raise_exception then
    checked := null;
  end;
  offline := array(select p.number from public.devices p where p.id = any (devices) and coalesce(p.last_seen_at < now() - interval '2 minutes', true) order by p.sequence);
  return jsonb_build_object(
    'people', cardinality(people), 'devices', cardinality(devices),
    'shared', (select count(*) from public.devices p where p.id = any (devices) and p.device_use = 'shared'),
    'too_old', (select count(*) from public.devices p where p.id = any (devices) and not app.holds_to_profiles(p)),
    'background', (select count(*) from unnest(people) u where app.mode_of(u) = 'background'),
    'offline', to_jsonb(offline[1:3]), 'offline_count', cardinality(offline),
    'only_selected', (select count(*) from public.devices p where p.id = any (devices) and p.only_selected),
    'no_manager', (select count(*) from public.users u where u.id = any (people) and not exists (
      select from public.users m where m.id = u.reporting_manager_id and m.status = 'active')),
    'would_have_fired', case when checked is not null then app.would_have_fired(me.entity_id,
      -- Whoever has a device that is picked by itself is covered too.
      people || array(select distinct a.person_id from unnest(picked) i join public.device_assignments a on a.entity_id = me.entity_id
        and a.device_id = i.target_id and a.ends_at is null where i.side = 'include' and i.kind = 'device' and a.person_id <> all (people)),
      devices, rule_preview.type, checked) end);
end $function$;

/** What people at a device asked for, those that wait first. */
create function public.profile_requests_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.view');
  people constant uuid[] := app.my_person_ids();
  areas constant uuid[] := app.my_scope_area_ids();
begin
  return (select coalesce(jsonb_agg(app.request_facts(r) || jsonb_build_object('id', r.id, 'asked_at', r.asked_at, 'times', r.times, 'decided_at', r.decided_at,
      'decided_by', (select app.full_name(u) from public.users u where u.id = r.decided_by), 'takes_off', u.trigger ->> 'part' = 'listed',
      'lists', case when r.state = 'waiting' and app.can('profiles.manage') then app.lists_for(me, r, u) end)
      order by r.state <> 'waiting', coalesce(r.decided_at, r.asked_at) desc, r.id), '[]')
    from (select q.* from public.profile_requests q where q.entity_id = me.entity_id
        -- With its rule gone, nothing is held back any more and there is nothing to answer.
        and (q.decided_at > now() - interval '7 days' or (q.state = 'waiting' and exists (
          select from public.rules w where w.id = q.rule_id and w.deleted_at is null and w.type = 'profile')))
        and case when q.person_id is null then q.area_id = any (areas) else q.person_id = any (people) end
      order by q.state <> 'waiting', coalesce(q.decided_at, q.asked_at) desc limit 100) r
    join public.rules u on u.id = r.rule_id);
end $$;

/** The lists on which a name can be allowed for whoever asked: those that count there, the closest first. */
create function app.lists_for(me public.users, request public.profile_requests, rule public.rules) returns jsonb
language sql stable set search_path = '' as $$
  select case when app.profile_in(rule.trigger) is not null
      then jsonb_build_array(jsonb_build_object('id', app.profile_in(rule.trigger), 'name', app.name_of_profile(app.profile_in(rule.trigger))))
    when rule.trigger ->> 'profile' = 'company' then '[{"id": null, "name": null}]'
    else (select coalesce(jsonb_agg(jsonb_build_object('id', l.list, 'name', app.name_of_profile(l.list)) order by l.level, lower(app.name_of_profile(l.list))), '[]')
        from unnest(b.lists, b.levels) l (list, level)) || '[{"id": null, "name": null}]' end
  from public.devices d cross join lateral app.basis_for_rule(rule.trigger, me.entity_id, request.person_id, d.area_id, d.id) b
  where d.id = request.device_id;
$$;

/**
 * Allows what someone asked for, which puts it on a list from today on (or takes it off a list of things to keep away from), or says no.
 * `blocks`: whether that rule blocks, or only asks.
 */
create function public.profile_request_answer(request uuid, allow boolean, list uuid default null, verdict text default 'productive') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor();
  asked public.profile_requests;
  rule public.rules;
  device public.devices;
  is_keep_away boolean;
begin
  select r.* into asked from public.profile_requests r where r.entity_id = me.entity_id and r.id = request
    and case when r.person_id is null then r.area_id = any (app.my_scope_area_ids()) else r.person_id = any (app.my_person_ids()) end for update;
  select r.* into rule from public.rules r where r.id = asked.rule_id and r.deleted_at is null and r.type = 'profile';
  if asked.id is null or (asked.state = 'waiting' and rule.id is null) then
    raise exception 'not_found';
  end if;
  if asked.state <> 'waiting' then
    raise exception 'answered';
  end if;
  perform app.need(allow is not null, 'allow');
  select d.* into device from public.devices d where d.id = asked.device_id;
  if allow then
    is_keep_away := rule.trigger ->> 'part' = 'listed';
    perform app.need(verdict in ('productive', 'neutral'), 'verdict');
    perform app.need(app.lists_for(me, asked, rule) @> jsonb_build_array(jsonb_build_object('id', list)), 'list');
    perform app.change_list(me, list, false, null, null, array[asked.kind], array[asked.name], array[case when not is_keep_away then verdict end], 'today');
    -- Another entry or a closer list can still hold it back. Then nothing of this is saved, or they would be told that they can use it.
    if exists (select from app.held_names(rule, device, asked.person_id, array[asked.kind], array[asked.name])) then
      raise exception '%', case when is_keep_away then 'still_listed' else 'still_held' end;
    end if;
  end if;
  update public.profile_requests r set state = case when allow then 'allowed' else 'declined' end, decided_by = me.id, decided_at = now(), changed_at = now()
    where r.id = asked.id returning * into asked;
  perform app.write_audit(me.entity_id, me.id, case when allow then 'App request allowed' else 'App request declined' end, 'profile_request', asked.id, null,
    app.request_facts(asked) - 'state', asked.name);
  if app.has_my_day(asked.person_id) then
    perform app.notify(asked.person_id, 'app_answered', app.request_facts(asked), '/me-alerts', true);
  end if;
  return jsonb_build_object('device', device.id, 'blocks', rule.actions ? 'block');
end $$;

-- 5. Who may call what. Everything else is closed by itself.

grant execute on function public.profile_requests_page(), public.profile_request_answer(uuid, boolean, uuid, text) to authenticated;
