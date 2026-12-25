-- Rules that follow the productivity profiles (docs/03-screens.md S71; the owner's wish of 25 December 2026): a rule can watch
-- for what a profile marks unproductive, for what isn't on it, or for everything that one profile lists. And every rule can be
-- for one device, as a profile can, so that a shared billing computer has rules of its own.
--
-- DayDesk works it out from the apps that a device sends every few minutes. So it holds for every version of the Windows program,
-- and a change of a profile counts at once.
--
-- No row that is there is rewritten or removed.

set local lock_timeout = '20s';

alter table public.rules
  drop constraint rules_type_check,
  add constraint rules_type_check check (type in ('web', 'profile', 'word', 'idle', 'late', 'hours', 'usb', 'signin', 'priv', 'offline',
    'pattern', 'tamper', 'clip'));

-- 1. What a rule reads from a profile.

/** Windows' own parts, DayDesk, and a browser that shows no website: nobody chose to use them, so they are never "outside" a list. */
create function app.is_everywhere(kind text, name text) returns boolean
language sql stable set search_path = '' as $$
  select case kind
    when 'site' then lower(name) ~ '(^|\.)daydesk\.in$' or name !~ '\.'
    else lower(name) like 'daydesk%' or exists (
      select from (values (app.tidy_app(name))) t (said) left join app.app_aliases a on a.said = t.said
      where coalesce(a.app, t.said) = any ('{windows explorer,lockapp,"windows default lock screen",search,searchhost,searchapp,searchui,start,
        "windows start experience host","windows shell experience host",shellexperiencehost,shellhost,startmenuexperiencehost,"application frame host",
        "windows input experience",textinputhost,"credential manager ui host","windows security",
        "windows security notification icon","windows logon user interface host",logonui,"consent ui for administrative applications",consent,
        "user accounts control panel",settings,"immersive control panel","windows control panel","control panel",control,"task manager","microsoft management console","windows installer",
        "windows® installer","windows host process (rundll32)",rundll32,"runtime broker","com surrogate","pick an app",openwith,"print driver host for applications",
        "printer queue",printui,"on-screen keyboard","accessibility on-screen keyboard",magnifier,"screen magnifier",narrator,"screen reader",
        "utility manager","windows update","unknown",
        "google chrome","microsoft edge",firefox,brave,"brave browser",opera,"opera internet browser",vivaldi,chromium,arc,"internet explorer"}'::text[]))
  end;
$$;

/** The lists by which a rule looks at someone at a device: those that decide there, or only the one that the rule names. */
create function app.basis_for_rule(rule_trigger jsonb, customer uuid, person uuid, area uuid, device uuid) returns app.basis
language sql stable set search_path = '' as $$
  select case rule_trigger ->> 'profile'
    when 'own' then app.basis_over(customer, person, coalesce((select u.area_id from public.users u where u.id = person), area),
      app.teams_of(customer, person), array[device])
    when 'company' then app.as_basis(array[device], '{}', '{}', '{}')
    else app.as_basis(array[device], array[(rule_trigger ->> 'profile')::uuid], '{1}', '{0}') end;
$$;

/** Which of these apps and websites a rule about a profile watches for. */
create function app.watched(rule_trigger jsonb, customer uuid, day date, basis app.basis, kinds text[], names text[])
returns table (kind text, name text)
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
    select j.kind, j.name
    from app.judge(customer, watched.day, basis.lists, basis.levels, basis.on_device, array_fill(1::smallint, array[cardinality(names)]), kinds, names) j
    -- The company's list has no say where the rule names a profile.
    cross join lateral (select j.level is not null and (one is null or j.list is not distinct from one) as is_said) s
    where case rule_trigger ->> 'part'
      when 'unproductive' then s.is_said and j.verdict = 'unproductive' and (j.entry_kind <> 'rest' or not app.is_everywhere(j.kind, j.name))
      when 'listed' then s.is_said and j.entry_kind <> 'rest'
      else (s.is_said and j.verdict = 'unproductive' and j.entry_kind <> 'rest')
        or ((not s.is_said or (j.entry_kind = 'rest' and j.verdict <> 'productive')) and not app.is_everywhere(j.kind, j.name)) end;
end $$;

/** The Private time on a device that is known of so far. */
create function app.private_between(device uuid, customer uuid, since timestamptz, until timestamptz) returns tstzmultirange
language sql stable set search_path = '' as $$
  select coalesce(range_agg(t.span), '{}') from (
    select tstzrange(m.minute_at, m.minute_at + interval '1 minute') as span from public.activity_minutes m
      where m.entity_id = customer and m.device_id = device and m.minute_at > since - interval '1 minute' and m.minute_at < until and m.state = 'private'
    union all
    select tstzrange(m.minute_at, m.minute_at + interval '1 minute') from app.refused_minutes m
      where m.device_id = device and m.minute_at > since - interval '1 minute' and m.minute_at < until and m.is_private
    union all
    select tstzrange(t.started_at, t.ended_at) from public.private_time t
      where t.entity_id = customer and t.device_id = device and t.started_at < until and t.ended_at > since) t;
$$;

/** When a rule's shift and days hold, as app.rule_holds says it of one moment. */
create function app.rule_times(rule public.rules, device uuid, person uuid, since timestamptz, until timestamptz) returns tstzmultirange
language plpgsql stable set search_path = '' as $$
declare
  zone constant text := coalesce(app.zone_of(person, device), 'Asia/Kolkata');
  days constant date[] := array(select g::date from generate_series((since at time zone zone)::date, (until at time zone zone)::date, interval '1 day') g);
  times tstzmultirange := tstzmultirange(tstzrange(since, until, '[]'));
  works tstzmultirange;
begin
  if rule.conditions ?| '{shift,off_shift}' then
    select coalesce(range_agg(tstzrange((d.day + p.starts) at time zone zone, (d.day + p.ends) at time zone zone)), '{}') into works
      from unnest(days) d (day)
      join jsonb_array_elements(app.working_hours(person)) h on h -> 'days' @> to_jsonb(extract(isodow from d.day)::int)
      cross join lateral (select (h ->> 'from')::interval as from_at, (h ->> 'to')::interval as to_at) t
      -- A shift over midnight is the night's end and its start, both on the days that it has.
      cross join lateral (select t.from_at as starts, t.to_at as ends where t.from_at < t.to_at
        union all select interval '0', t.to_at where t.from_at >= t.to_at
        union all select t.from_at, interval '1 day' where t.from_at >= t.to_at) p
      where p.starts < p.ends;
    times := case when rule.conditions ? 'shift' then times * works else times - works end;
  end if;
  if rule.conditions ? 'days' then
    times := times * (select coalesce(range_agg(tstzrange(d.day::timestamp at time zone zone, (d.day + 1)::timestamp at time zone zone)), '{}')
      from unnest(days) d (day) where rule.conditions -> 'days' @> to_jsonb(extract(isodow from d.day)::int));
  end if;
  return times;
end $$;

/**
 * Called when a device sent apps. A rule fires once for each stretch in which they were used without a break for as long as it says,
 * at the moment at which that was so. Only time counts in which the rule's conditions hold and that isn't Private time. Shorter
 * pauses than half a minute don't count as a break, as on the device.
 */
create function app.fire_profile_rules(device public.devices, person uuid, first_at timestamptz, last_at timestamptz) returns void
language plpgsql set search_path = '' as $$
declare
  rule public.rules;
  there public.devices := device;
  since timestamptz;
  least_s int;
  counted tstzmultirange;
  found record;
begin
  -- Most companies have none, and devices send all day.
  if not exists (select from public.rules r where r.entity_id = device.entity_id and r.type = 'profile' and r.is_on and r.deleted_at is null) then
    return;
  end if;
  for rule in select r.* from app.rules_over(device, person) r where r.type = 'profile' and r.active_since < last_at loop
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
            coalesce((select d.day from days d where a.started_at <@ d.hours limit 1), (select max(d.day) from days d)) as day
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
          select p.*, p.started_at > max(p.ended_at) over (order by p.started_at, p.id rows between unbounded preceding and 1 preceding)
            + interval '30 seconds' as begins
          from named n
          cross join lateral app.watched(rule.trigger, device.entity_id, n.day,
            app.basis_for_rule(rule.trigger, device.entity_id, person, device.area_id, device.id), n.kinds, n.names) w
          join pieces p on p.day = n.day and p.kind = w.kind and p.name = w.name
        ),
        runs as (select h.*, count(*) filter (where h.begins) over (order by h.started_at, h.id) as run from hits h),
        sums as (
          select r.*, coalesce(sum(extract(epoch from r.ended_at - r.started_at)) over (partition by r.run order by r.started_at, r.id
              rows between unbounded preceding and 1 preceding), 0) as before_s,
            min(r.started_at) over (partition by r.run) as run_from, max(r.ended_at) over (partition by r.run) as run_to
          from runs r
        ),
        crossed as (
          select s.*, s.started_at + (least_s - s.before_s) * interval '1 second' as at from sums s
          where s.before_s <= least_s and s.before_s + extract(epoch from s.ended_at - s.started_at) >= least_s
        )
        select distinct on (c.run) c.* from crossed c
        -- What was here before this upload has had its turn.
        where c.ended_at > first_at
        order by c.run, c.started_at, c.id
      loop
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

create or replace function app.save_apps(device devices, apps jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  -- One change of app every 3 seconds for 8 hours. Without a limit, a copied key could keep the summaries job busy.
  most_a_day constant int := 10000;
  refused uuid[];
  spans jsonb;
  span record;
begin
  with fitting as (
    select (a ->> 'id')::uuid as id, v.*, c.*, coalesce(a -> 'privateWindow' = 'true', false) as private
    from jsonb_array_elements(apps) a
    cross join lateral (select app.moment(a, 'from') as started_at, app.moment(a, 'to') as ended_at,
      app.short_text(a, 'app') as app_name, left(trim(a ->> 'title'), 300) as title,
      trim(a ->> 'address') as address, app.site_of(trim(a ->> 'address')) as site) v
    left join lateral app.credit(device.id, a ->> 'account', v.started_at) c
      on v.app_name is not null and v.started_at > now() - interval '10 days' and v.ended_at > v.started_at
        and v.ended_at <= v.started_at + interval '1 hour' and v.ended_at <= now()
  ),
  numbered as (
    select f.*, date_trunc('day', f.started_at) as day,
      row_number() over (partition by f.location_id is null, date_trunc('day', f.started_at) order by f.started_at, f.id) as place
    from fitting f
  ),
  before as materialized (
    select d.day, (select count(*) from public.app_usage u where u.entity_id = device.entity_id and u.device_id = device.id
      and u.started_at >= d.day and u.started_at < d.day + interval '1 day') as pieces
    from (select distinct n.day from numbered n where n.location_id is not null) d
  ),
  sent as materialized (
    select n.*, coalesce(n.location_id is not null and n.place + b.pieces <= most_a_day, false) as fits
    from numbered n left join before b on b.day = n.day
  ),
  saved as (
    insert into public.app_usage (entity_id, device_id, id, person_id, location_id, area_id, started_at, ended_at, app_name,
        window_title, site_host, site_address, is_private_window)
      select device.entity_id, device.id, s.id, s.person_id, s.location_id, s.area_id, s.started_at, s.ended_at, s.app_name,
        -- A private window is known by its app, and by its site if Windows tells (01-prd.md C2). Its title stays out.
        case when not s.private then nullif(s.title, '') end, s.site,
        -- A name and password written into an address never stay.
        case when s.site is not null then left(regexp_replace(s.address, '^(https?://)[^/?#]*@', '\1', 'i'), 2000) end,
        s.private
      from sent s where s.fits
      on conflict do nothing returning person_id, started_at, ended_at
  )
  select (select array_agg(s.id) from sent s where not s.fits),
    (select jsonb_agg(g) from (select person_id, min(started_at) as first_at, max(ended_at) as last_at
      from saved group by person_id) g)
    into refused, spans;

  for span in select * from jsonb_to_recordset(spans) as s (person_id uuid, first_at timestamptz, last_at timestamptz) loop
    perform app.note_days(device, span.person_id, span.first_at, span.last_at);
    perform app.fire_profile_rules(device, span.person_id, span.first_at, span.last_at);
  end loop;
  return coalesce(refused, '{}');
end $function$;

-- What a rule said of a time that turns out to be Private time goes away, for this kind too.
create or replace function app.drop_private_between(device devices, times tstzmultirange)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    execute format('delete from public.%1$I e where e.entity_id = $1 and e.device_id = $2 and e.%2$I >= $3 and e.%2$I < $4 and e.%2$I <@ $5',
      log.name, log.moment) using device.entity_id, device.id, since, until, times;
  end loop;
  delete from public.anomaly_flags f where f.entity_id = device.entity_id and f.device_id = device.id and f.kind = 'steady_input'
    and f.started_at < until and f.ended_at > since and tstzrange(f.started_at, f.ended_at) && times;
  -- That someone was in Private time for long is itself no secret, and says nothing of what they did.
  perform app.forget_fires(array(select f.id from public.rule_fires f join public.rules r on r.id = f.rule_id
    where f.entity_id = device.entity_id and f.device_id = device.id and f.fired_at >= since and f.fired_at < until and f.fired_at <@ times
      and r.type in ('web', 'profile', 'word', 'idle', 'hours', 'usb', 'signin', 'clip')));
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
    cross join lateral (select app.rule_do(r, not (app.capture_for(device, f.person_id)).shots_off, app.has_my_day(f.person_id)) as part) d
    where f.entity_id = device.entity_id and f.device_id = device.id and f.for_device and f.created_at > now() - interval '10 minutes' and d.part <> '{}'
      -- A day that is judged late began long before. Apps that a device sends after hours without internet are no reason to lock it now.
      and f.fired_at > now() - case when r.type = 'profile' then interval '15 minutes' else interval '1 day' end
      and app.may_record(device) and app.is_still_there(device.id, app.account_in(device), now(), f.person_id, f.area_id)
    order by f.alert_id, f.created_at, f.id) o;
$function$;

-- 2. A rule for one device.

create or replace function app.scope_devices(customer uuid, picked scope_items[], people uuid[])
 RETURNS SETOF devices
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select p.* from public.devices p
  where p.entity_id = customer and p.seat_state = 'ok' and p.removed_at is null and (p.person_id = any (people)
    or p.id in (select i.target_id from unnest(picked) i where i.side = 'include' and i.kind = 'device')
    or (p.device_use = 'shared' and p.area_id in (
      select app.items_areas(array(select i from unnest(picked) i where i.side = 'include'))
      except select app.items_areas(array(select i from unnest(picked) i where i.side = 'exclude'))))
    or exists (select from public.device_accounts a where a.device_id = p.id and a.person_id = any (people)))
    and p.id not in (select i.target_id from unnest(picked) i where i.side = 'exclude' and i.kind = 'device');
$function$;

create or replace function app.rules_about(device devices, person uuid, only_rule uuid DEFAULT NULL::uuid)
 RETURNS SETOF rules
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
    teams := array(select m.team_id from public.team_members m where m.entity_id = device.entity_id and m.user_id = person);
  end if;
  select a.* into place from public.areas a where a.id = case when person is not null then who.area_id else device.area_id end;
  namesakes := array(select a.id from public.areas a where a.entity_id = device.entity_id and lower(a.name) = lower(place.name));
  return query
    with items as (
      select i.scope_set_id, i.side from public.scope_items i where i.entity_id = device.entity_id and case i.kind
        when 'all' then place.id is not null
        when 'location' then i.target_id = place.location_id
        when 'area' then i.target_id = place.id
        when 'same_area' then place.location_id = any (i.location_ids) and i.target_id = any (namesakes)
        when 'person' then i.target_id = person
        when 'team' then i.target_id = any (teams)
        when 'device' then i.target_id = device.id end)
    select r.* from public.rules r where r.entity_id = device.entity_id and coalesce(r.id = only_rule, true)
      and (person is not null or device.device_use = 'shared' or r.type in ('signin', 'tamper'))
      and not coalesce(not r.conditions -> 'device_use' ? device.device_use, false) and not coalesce(not r.conditions -> 'ownership' ? device.ownership, false)
      and exists (select from items i where i.scope_set_id = r.scope_set_id and i.side = 'include')
      and not exists (select from items i where i.scope_set_id = r.scope_set_id and i.side = 'exclude');
end $function$;

/** The profile that a rule names, or nothing for the company's list and for "their own". */
create function app.profile_in(rule_trigger jsonb) returns uuid
language sql immutable set search_path = '' as $$
  select case when rule_trigger ->> 'profile' not in ('own', 'company') then (rule_trigger ->> 'profile')::uuid end;
$$;

create or replace function app.rule_line(r rules)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', r.id, 'number', r.number, 'name', r.name, 'type', r.type, 'trigger', r.trigger, 'valid_mode', r.valid_mode,
    'valid_until', r.valid_until, 'conditions', r.conditions, 'is_on', r.is_on, 'state', app.rule_state(r),
    'actions', r.actions
      || case when r.actions ? 'push_users' then jsonb_build_object('push_users', (
        select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u)) order by u.first_name, u.last_name, u.id), '[]')
        from public.users u where u.entity_id = r.entity_id and r.actions -> 'push_users' ? u.id::text)) else '{}' end
      || case when r.actions ? 'email_to' then (
        select jsonb_build_object('email_to', coalesce(jsonb_agg(case when u.id is null then jsonb_build_object('email', e.outside_email)
          else jsonb_build_object('user', u.id, 'name', app.full_name(u), 'email', l.email) end
          order by u.id is null, u.first_name, u.last_name, u.id, e.outside_email), '[]'))
        from public.email_recipients e left join public.users u on u.id = e.user_id left join public.user_logins l on l.user_id = u.id
        where e.entity_id = r.entity_id and e.rule_id = r.id) else '{}' end,
    'scope', app.items_shown(app.items_of(r)))
    -- A profile for someone whom the reader doesn't see can have a telling name.
    || case when r.type = 'profile' then jsonb_build_object('profile_name', case when app.profile_in(r.trigger) = any (app.my_profile_ids())
      then app.name_of_profile(app.profile_in(r.trigger)) end) else '{}' end;
$function$;

create or replace function app.rule_facts(rule rules)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_strip_nulls(jsonb_build_object('name', rule.name, 'type', rule.type, 'trigger', rule.trigger
      || case when app.profile_in(rule.trigger) is not null then jsonb_build_object('profile', app.name_of_profile(app.profile_in(rule.trigger))) else '{}' end, 'valid', rule.valid_mode,
    'valid_until', rule.valid_until, 'conditions', nullif(rule.conditions, '{}'), 'actions', rule.actions,
    'applies_to', (select jsonb_agg(concat_ws(' ', i.side, i.kind, app.item_words(i),
        case when i.kind = 'same_area' then '(' || (select string_agg(p.name, ', ') from jsonb_array_elements_text(app.item_places(i)) p (name)) || ')' end)
      order by i.side desc, i.created_at) from unnest(app.items_of(rule)) i),
    'emails_to', (select jsonb_agg(app.full_name(u) order by u.first_name, u.id) from public.email_recipients e join public.users u on u.id = e.user_id
      where e.entity_id = rule.entity_id and e.rule_id = rule.id),
    'outside_addresses', (select nullif(count(*), 0) from public.email_recipients e where e.entity_id = rule.entity_id and e.rule_id = rule.id
      and e.outside_email is not null)));
$function$;

-- 3. Saving one, and looking at it beforehand.

create or replace function app.typed_trigger(type text, typed jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  one_of constant text[] := case type when 'usb' then '{storage,printing,scanning}' when 'tamper' then '{stopped,blocked,removal}' end;
  minutes int;
  target text;
begin
  if type in ('web', 'profile', 'idle', 'late', 'signin', 'priv', 'offline', 'pattern') then
    minutes := app.number_between(typed, 'minutes', case when type in ('web', 'profile', 'late') then 0 else 1 end, case type when 'late' then 240 else 720 end);
  end if;
  case type
    when 'web' then
      target := app.typed_target(typed ->> 'what');
      perform app.need(target is not null, 'trigger');
      return jsonb_build_object('what', target, 'minutes', minutes);
    when 'profile' then
      perform app.need(typed ->> 'part' in ('unproductive', 'outside', 'listed')
        and (typed ->> 'profile' in ('own', 'company') or pg_input_is_valid(typed ->> 'profile', 'uuid'))
        -- Everything on one's own profile is what one should use.
        and (typed ->> 'part' <> 'listed' or typed ->> 'profile' <> 'own'), 'trigger');
      return jsonb_build_object('profile', lower(typed ->> 'profile'), 'part', typed ->> 'part', 'minutes', minutes);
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
end $function$;

/** How often a rule about a profile would have fired on a day. People with the same lists are looked at together. */
create function app.profile_would_have_fired(customer uuid, devices uuid[], rule_trigger jsonb, day date, since timestamptz, until timestamptz)
returns int
-- With the arrays in the plan, Postgres knows how many rows they hold.
language plpgsql stable set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  nobody constant uuid := '00000000-0000-0000-0000-000000000000';
  alike record;
  used record;
  watched text[];
  total int := 0;
begin
  for alike in
    select (p.basis).lists as lists, (p.basis).levels as levels, (p.basis).on_device as on_device,
      array_agg(p.device_id) as devices, array_agg(p.who) as people
    from (
      select u.device_id, u.who, app.basis_for_rule(rule_trigger, customer, nullif(u.who, nobody), d.area_id, d.id) as basis
      from (select distinct a.device_id, coalesce(a.person_id, nobody) as who from public.app_usage a
        where a.entity_id = customer and a.device_id = any (devices) and a.started_at >= since and a.started_at < until) u
      join public.devices d on d.id = u.device_id) p
    group by 1, 2, 3
  loop
    select array_agg(n.kind) as kinds, array_agg(n.name) as names into used from (
      select distinct case when a.site_host is null then 'app' else 'site' end as kind, coalesce(app.without_www(a.site_host), a.app_name) as name
      from unnest(alike.devices, alike.people) p (device_id, who)
      -- One device after the other, however few rows Postgres expects. The same below.
      cross join lateral (select u.site_host, u.app_name from public.app_usage u where u.entity_id = customer and u.device_id = p.device_id
        and u.started_at >= since and u.started_at < until and coalesce(u.person_id, nobody) = p.who offset 0) a) n;
    watched := array(select w.kind || ' ' || w.name
      from app.watched(rule_trigger, customer, profile_would_have_fired.day,
        row(array[null]::uuid[], alike.lists, alike.levels, alike.on_device, false)::app.basis, used.kinds, used.names) w);
    continue when watched = '{}';
    total := total + (
      with pieces as (
        select p.device_id, p.who, a.started_at, a.ended_at, a.started_at > max(a.ended_at) over (partition by p.device_id, p.who
          order by a.started_at, a.id rows between unbounded preceding and 1 preceding) + interval '30 seconds' as begins
        from unnest(alike.devices, alike.people) p (device_id, who)
        cross join lateral (select u.id, u.started_at, u.ended_at from public.app_usage u where u.entity_id = customer and u.device_id = p.device_id
          and u.started_at >= since and u.started_at < until and coalesce(u.person_id, nobody) = p.who
          and case when u.site_host is null then 'app ' || u.app_name else 'site ' || app.without_www(u.site_host) end = any (watched) offset 0) a),
      runs as (select p.*, count(*) filter (where p.begins) over (partition by p.device_id, p.who order by p.started_at, p.ended_at) as run from pieces p)
      select count(*) from (select from runs r group by r.device_id, r.who, r.run
        having extract(epoch from sum(r.ended_at - r.started_at)) >= (rule_trigger ->> 'minutes')::int * 60) long);
  end loop;
  return total;
end $$;

create or replace function app.would_have_fired(customer uuid, people uuid[], devices uuid[], type text, trigger jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
#variable_conflict use_variable
declare
  zone constant text := (select e.time_zone from public.entities e where e.id = customer);
  yesterday constant date := (now() at time zone zone)::date - 1;
  since constant timestamptz := yesterday::timestamp at time zone zone;
  until constant timestamptz := (yesterday + 1)::timestamp at time zone zone;
  minutes constant int := (trigger ->> 'minutes')::int;
begin
  case type
    when 'web' then
      return (with pieces as (
          select a.device_id, a.started_at, a.ended_at, a.started_at > max(a.ended_at) over (partition by a.device_id order by a.started_at, a.id
            rows between unbounded preceding and 1 preceding) + interval '30 seconds' as begins
          from public.app_usage a where a.entity_id = customer and a.device_id = any (devices) and a.started_at >= since and a.started_at < until
            and app.is_target(trigger ->> 'what', a.app_name, a.site_host)),
        runs as (select p.*, count(*) filter (where p.begins) over (partition by p.device_id order by p.started_at, p.ended_at) as run from pieces p)
        select count(*) from (select from runs r group by r.device_id, r.run
          having extract(epoch from sum(r.ended_at - r.started_at)) >= minutes * 60) long);
    when 'profile' then
      return app.profile_would_have_fired(customer, devices, trigger, yesterday, since, until);
    when 'idle' then
      return (with still as (
          select m.device_id, m.minute_at - row_number() over (partition by m.device_id order by m.minute_at) * interval '1 minute' as run
          from public.activity_minutes m where m.entity_id = customer and m.device_id = any (devices) and m.minute_at >= since and m.minute_at < until
            and m.state = 'idle')
        select count(*) from (select from still s group by s.device_id, s.run having count(*) > minutes) long);
    when 'late' then
      return (select count(*) filter (where d.first_at > d.shift_from + minutes * interval '1 minute')
          + count(*) filter (where d.last_at < d.shift_to - minutes * interval '1 minute')
        from public.daily_summaries d where d.entity_id = customer and d.person_id = any (people) and d.day = yesterday);
    when 'hours' then
      return (select count(distinct (m.device_id, m.person_id)) from public.activity_minutes m
        where m.entity_id = customer and m.device_id = any (devices) and m.minute_at >= since and m.minute_at < until and m.state = 'active'
          and app.in_hours((m.minute_at at time zone zone)::time, (trigger ->> 'from')::time, (trigger ->> 'to')::time));
    when 'usb' then
      return (select count(*) from public.usb_events e where trigger -> 'kinds' ? 'storage' and e.entity_id = customer and e.device_id = any (devices)
          and e.is_plugged_in and e.happened_at >= since and e.happened_at < until)
        + (select count(*) from public.print_jobs e where trigger -> 'kinds' ? 'printing' and e.entity_id = customer and e.device_id = any (devices)
          and e.printed_at >= since and e.printed_at < until)
        + (select count(*) from public.scan_events e where trigger -> 'kinds' ? 'scanning' and e.entity_id = customer and e.device_id = any (devices)
          and e.happened_at >= since and e.happened_at < until);
    when 'signin' then
      return (select count(*) from (select count(*) over (partition by e.device_id order by e.happened_at
            range between minutes * interval '1 minute' preceding and current row) as together
          from public.failed_signins e where e.entity_id = customer and e.device_id = any (devices) and e.happened_at >= since and e.happened_at < until) t
        where t.together = (trigger ->> 'tries')::int);
    when 'priv' then
      return (select count(*) from public.daily_summaries d where d.entity_id = customer and d.person_id = any (people)
        and d.day = yesterday and d.private_min > minutes);
    when 'clip' then
      return (select count(*) from public.clipboard_events e where e.entity_id = customer and e.device_id = any (devices) and e.happened_at >= since
        and e.happened_at < until and strpos(lower(e.copied_text), lower(trigger ->> 'what')) > 0);
    else
      return null;
  end case;
end $function$;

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
    'categories', (select jsonb_agg(c.name order by c.place) from app.site_categories c),
    'can_push', case when app.can('rules.manage') then (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u))
        order by u.first_name, u.last_name, u.id), '[]')
      from public.users u join public.user_logins l on l.user_id = u.id where u.entity_id = me.entity_id and u.status = 'active') else '[]' end);
end $function$;

/** A rule can only name a profile that is there. */
create function app.names_a_list(customer uuid, rule_trigger jsonb) returns boolean
language sql stable set search_path = '' as $$
  select not rule_trigger ? 'profile' or app.profile_in(rule_trigger) is null or exists (
    select from public.productivity_profiles p where p.entity_id = customer and p.id = app.profile_in(rule_trigger) and p.removed_at is null);
$$;

/** The devices that someone who sets something up can pick by themselves. */
create function app.devices_to_pick(me public.users) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'number', d.number, 'windows_name', d.windows_name, 'device_use', d.device_use,
      'area', app.area_words(d.area_id)) order by d.number collate app.numbered), '[]')
  from public.devices d where d.entity_id = me.entity_id and d.removed_at is null and d.id = any ((select app.my_device_ids())::uuid[]);
$$;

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

create or replace function public.scope_preview(items jsonb, only_monitored boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right(case when only_monitored then 'rules.manage' else 'masters.manage' end);
  picked constant public.scope_items[] := app.typed_scope(me.entity_id, items, only_monitored);
  people constant uuid[] := app.scope_people(me.entity_id, picked, only_monitored);
begin
  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u),
        'location', l.name, 'mode', case when u.is_monitored and app.has_bought(me.entity_id, 'monitoring') then app.mode_of(u.id) end) order by u.first_name, u.last_name)
      from public.users u join public.locations l on l.id = u.home_location_id where u.id = any (people)), '[]'),
    'devices', case when app.has_bought(me.entity_id, 'monitoring') then
      (select count(*) from app.scope_devices(me.entity_id, picked, people)) end);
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
    'background', (select count(*) from unnest(people) u where app.mode_of(u) = 'background'),
    'offline', to_jsonb(offline[1:3]), 'offline_count', cardinality(offline),
    'employee_owned', (select count(*) from public.devices p where p.id = any (devices) and p.ownership = 'employee'),
    'no_manager', (select count(*) from public.users u where u.id = any (people) and not exists (
      select from public.users m where m.id = u.reporting_manager_id and m.status = 'active')),
    'would_have_fired', case when checked is not null then app.would_have_fired(me.entity_id,
      -- Whoever has a device that is picked by itself is covered too.
      people || array(select distinct a.person_id from unnest(picked) i join public.device_assignments a on a.entity_id = me.entity_id
        and a.device_id = i.target_id and a.ends_at is null where i.side = 'include' and i.kind = 'device' and a.person_id <> all (people)),
      devices, rule_preview.type, checked) end);
end $function$;

-- 4. The profile knows its rules.

create or replace function public.profile_read(which text default 'new') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.view');
  list uuid;
begin
  perform app.need(which is not null, 'which');
  if which not in ('new', 'company') then
    begin
      list := which::uuid;
    exception when others then
      return null;
    end;
    if not coalesce(list = any (app.my_profile_ids()), false) then
      return null;
    end if;
  end if;
  return jsonb_build_object(
    'may_change', app.can('profiles.manage'),
    'categories', (select jsonb_agg(jsonb_build_object('name', c.name, 'sites', c.sites) order by c.place) from app.site_categories c),
    'devices', case when app.can('profiles.manage') then app.devices_to_pick(me) end,
    'rules', case when app.can('rules.view') and which <> 'new' then (
      select coalesce(jsonb_agg(jsonb_build_object('number', r.number, 'name', r.name, 'state', app.rule_state(r)) order by r.sequence), '[]')
      from public.rules r where r.entity_id = me.entity_id and r.deleted_at is null and r.type = 'profile'
        and r.trigger ->> 'profile' = coalesce(list::text, 'company')) else '[]' end,
    'profile', case when which <> 'new' then jsonb_build_object('id', list, 'name', app.name_of_profile(list),
        'scope', app.items_shown(app.items_of_profile(list)),
        'entries', (select coalesce(jsonb_agg(jsonb_build_object('kind', i.kind, 'name', i.name, 'verdict', g.verdict, 'from_day', i.from_day)
            order by lower(i.name), i.kind), '[]')
          from public.productivity_groups g join public.productivity_items i on i.entity_id = me.entity_id and i.group_id = g.id and i.to_day is null
          where g.entity_id = me.entity_id and g.list_id is not distinct from list)) || app.list_line(me.entity_id, list) end);
end $$;

create or replace function public.profile_end(profile uuid, since text default 'today') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.list_editor();
  floor constant date := app.first_day(me.entity_id, since);
begin
  if not coalesce(profile = any (app.my_profile_ids()), false) then
    raise exception 'not_found';
  end if;
  -- A rule that names it would watch for nothing, and nobody would know.
  if exists (select from public.rules r where r.entity_id = me.entity_id and r.deleted_at is null and r.trigger ->> 'profile' = profile_end.profile::text) then
    raise exception 'in_use';
  end if;
  update public.productivity_profiles p set removed_at = now() where p.id = profile;
  perform app.let_earlier_finish(me.entity_id, profile, floor);
  perform app.write_audit(me.entity_id, me.id, 'Productivity profile removed', 'productivity_list', profile, null,
    nullif(app.since_said(since, floor), '{}'), app.list_name(profile));
  return jsonb_build_object('recounted', app.list_changed(me.entity_id, profile, floor, true));
end $$;
