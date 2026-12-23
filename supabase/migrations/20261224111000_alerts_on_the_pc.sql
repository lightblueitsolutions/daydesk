-- M16, on the PC of an Interactive person: their own alerts, a dispute, and what they were doing while it was idle.
-- docs/device-messages.md says how the Windows program shows and sends them. In Background mode there is none of it.

create table public.idle_answers (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  -- The PC's own id for it, the same each time it is sent.
  sent_id uuid not null,
  person_id uuid not null,
  location_id uuid not null,
  area_id uuid not null,
  started_at timestamptz not null,
  ended_at timestamptz not null check (ended_at > started_at),
  answer text not null check (answer in ('meeting', 'phone_call', 'break', 'away')),
  note text check (char_length(note) between 1 and 200),
  created_at timestamptz not null default now(),
  unique (entity_id, pc_id, sent_id),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, location_id, area_id) references public.areas (entity_id, location_id, id)
);
comment on table public.idle_answers is 'What someone said they were doing while their PC was idle. It changes no figure: idle stays idle.';
create index idle_answers_person on public.idle_answers (entity_id, person_id, started_at desc);
create index idle_answers_pc on public.idle_answers (entity_id, pc_id, started_at desc);
create index idle_answers_place on public.idle_answers (entity_id, location_id, area_id);
alter table public.idle_answers enable row level security;
create policy idle_answers_read on public.idle_answers for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('monitoring.view'))
    and person_id = any ((select app.my_person_ids())::uuid[]));
grant select on public.idle_answers to authenticated;

-- For the alerts that a PC may still have to show.
create index alerts_to_show on public.alerts (person_id, created_at desc) where state = 'new' and person_id is not null;

-- The Interactive person who uses this Windows account of the PC at a moment, if there is one. What is done on someone's own PC
-- counts as theirs in every account, but nobody else may read about them: while a second account is in use there, nobody does.
create function app.shown_to(pc public.pcs, account text, at timestamptz) returns uuid
language sql stable set search_path = '' as $$
  select c.person_id from app.credit(pc.id, account, at) c where account is not null and c.location_id is not null
    and app.has_my_day(c.person_id) and not (pc.pc_use = 'personal' and pc.ownership = 'company' and exists (
      select from public.pc_accounts o where o.pc_id = pc.id and o.fingerprint <> account and o.last_used_at > at - interval '7 days'));
$$;

-- What someone's PC shows them about themselves. It comes for 10 minutes, should an answer get lost, and the program shows it
-- once. Five at a time, so that someone who comes back isn't buried in them.
create function app.alert_commands(pc public.pcs) returns jsonb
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
      -- The window of a removal says itself that it was reported.
      and n.type <> 'uninstall' and n.created_at > now() - interval '1 day' and n.shown_at is null
      and not exists (select from public.alerts s where s.entity_id = pc.entity_id and s.person_id = reader and s.state = 'new'
        and s.created_at > now() - interval '1 day' and s.shown_at > now() - interval '10 minutes')
    order by n.fired_at desc, n.id limit 5 for no key update skip locked));
  return (select coalesce(jsonb_agg(app.alert_facts(a) || jsonb_build_object('name', 'alert', 'id', a.id, 'words', app.words_of(a.entity_id))
      order by a.fired_at, a.id), '[]')
    from public.alerts a where a.entity_id = pc.entity_id and a.person_id = reader and a.state = 'new'
      and a.created_at > now() - interval '1 day' and a.shown_at > now() - interval '10 minutes');
end $$;

create or replace function app.commands_for(pc public.pcs) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  -- First, because it locks a live view before its recording, as everything else does.
  live constant jsonb := app.live_commands(pc);
begin
  return app.update_command(pc) || app.record_commands(pc) || live || app.uninstall_command(pc) || app.alert_commands(pc);
end $$;

-- What someone said on their PC: that an alert is wrong, and what they were doing while it was idle.
create function app.save_said(pc public.pcs, logs jsonb) returns uuid[]
language plpgsql set search_path = '' as $$
declare
  disputes constant jsonb := coalesce(nullif(logs -> 'disputes', 'null'), '[]');
  answers constant jsonb := coalesce(nullif(logs -> 'idleAnswers', 'null'), '[]');
  item jsonb;
  person public.users;
  refused uuid[] := '{}';
  others uuid[];
begin
  perform app.check_list(disputes, 50, true);
  perform app.check_list(answers, 100, true);
  for item in select d.value from jsonb_array_elements(disputes) d loop
    select u.* into person from public.users u where u.id = app.shown_to(pc, item ->> 'account', now());
    -- The same one again was saved already.
    if exists (select from public.alert_disputes d where d.entity_id = pc.entity_id and d.alert_id::text = item ->> 'alert'
        and d.comment = trim(item ->> 'comment')) then
      continue;
    end if;
    begin
      if person.id is null or not pg_input_is_valid(item ->> 'alert', 'uuid') then
        raise exception 'not_found';
      end if;
      perform app.open_dispute(person, (item ->> 'alert')::uuid, item ->> 'comment');
    exception when raise_exception then
      refused := refused || (item ->> 'id')::uuid;
    end;
  end loop;

  if jsonb_array_length(answers) = 0 then
    return refused;
  end if;
  -- A copied key can't fill the database.
  if (select count(*) >= 500 from public.idle_answers i where i.entity_id = pc.entity_id and i.pc_id = pc.id
      and i.started_at > now() - interval '11 days' and i.created_at > now() - interval '1 hour') then
    raise exception 'limit_reached';
  end if;
  with sent as (
    select distinct on (v.id) v.*, c.* from jsonb_array_elements(answers) i (item)
      cross join lateral (select (i.item ->> 'id')::uuid as id, app.moment(i.item, 'from') as since, app.end_of(i.item) as until,
        app.moment(i.item, 'to') as said_until, i.item ->> 'answer' as answer, nullif(left(trim(i.item ->> 'note'), 200), '') as note) v
      left join lateral (select c.* from app.credit(pc.id, i.item ->> 'account', v.since) c
        where c.person_id = app.shown_to(pc, i.item ->> 'account', v.since)) c
        on v.since > now() - interval '10 days' and v.until > v.since and v.said_until < now() + interval '10 minutes'
          and v.until - v.since <= interval '1 day' and v.answer in ('meeting', 'phone_call', 'break', 'away')
          and not app.is_private(pc.id, pc.entity_id, v.since)
      order by v.id),
  saved as (
    insert into public.idle_answers (entity_id, pc_id, sent_id, person_id, location_id, area_id, started_at, ended_at, answer, note)
      select pc.entity_id, pc.id, s.id, s.person_id, s.location_id, s.area_id, s.since, s.until, s.answer, s.note
      from sent s where s.person_id is not null and s.location_id is not null on conflict do nothing)
  select array_agg(s.id) into others from sent s where s.person_id is null or s.location_id is null;
  return refused || coalesce(others, '{}');
end $$;

-- As before, and what someone said about a time that turned out to be Private time.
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

-- As before, and with what someone said on the PC.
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
  refused := refused || app.save_logs(pc, logs) || app.save_said(pc, logs);
  return jsonb_build_object('refused', refused, 'refused_minutes', refused_minutes);
end $$;

-- As before, and with what someone said about the time that their PC was idle.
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
      'week', (select jsonb_agg(jsonb_build_object('day', g.day, 'worked', d.worked_min, 'productive', d.productive_min)
          order by g.day)
        from (select today.day - n as day from (select app.day_of(person.id, null, now()) as day) today,
          generate_series(1, 7) n) g
        left join public.daily_summaries d on d.entity_id = customer and d.person_id = person.id and d.day = g.day
          and d.state <> 'no_data')));
end $$;
