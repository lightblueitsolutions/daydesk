-- While someone's Private time is on, every page of theirs says so, and no task time counts: their timer waits, and they
-- start none and add no time by hand.

alter table public.timer_segments drop constraint timer_segments_kind_check;
alter table public.timer_segments add constraint timer_segments_kind_check check (kind in ('work', 'paused', 'idle', 'private'));

-- When a Private time was over, or infinity while it goes on. Only the person ends it, on the PC, and the PC says so. That
-- word can get lost, for example when DayDesk is installed anew: then a later minute without it, or a later Private time,
-- says that it is over.
create function app.private_until(span public.private_time) returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce(span.ended_at, least(
    (select m.minute_at from public.activity_minutes m where m.entity_id = span.entity_id and m.pc_id = span.pc_id
      and m.person_id is not distinct from span.person_id and m.minute_at > span.started_at and m.state <> 'private'
      order by m.minute_at limit 1),
    (select t.started_at from public.private_time t where t.entity_id = span.entity_id and t.pc_id = span.pc_id
      and t.started_at > span.started_at order by t.started_at limit 1)), 'infinity');
$$;

-- On which PCs someone's Private time is on now. A PC that is out of contact doesn't count: it may be over there, and then
-- the PC records again without anyone here knowing.
create function app.private_now(person uuid) returns table (pc text, since timestamptz)
language sql stable set search_path = '' as $$
  select p.number, t.started_at
  from app.pcs_of(private_now.person) p
  cross join lateral (
    select s.* from public.private_time s
    where s.entity_id = p.entity_id and s.pc_id = p.id and s.person_id = private_now.person
    order by s.started_at desc limit 1) t
  where p.last_seen_at > now() - interval '2 minutes' and app.private_until(t) = 'infinity';
$$;

-- The same for the pages of whoever is signed in.
create function public.my_private_time() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
begin
  if me is null then
    raise exception 'forbidden';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('pc', n.pc, 'since', n.since) order by n.since), '[]')
    from app.private_now(me) n);
end $$;

create function app.not_in_private(person uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if exists (select from app.private_now(person)) then
    raise exception 'private_time';
  end if;
end $$;

-- Which times of a timer were Private time. Someone who pressed Start or Resume in the middle of one could do so only while
-- their PC was out of contact, and is believed: from then on it counts again when the PC tells that it still goes on.
-- A Private time that began more than a week before the timer is left out, or each look would go through years of them.
create function app.private_in(entry public.timer_entries, on_times tstzmultirange, known tstzmultirange, at timestamptz)
returns tstzmultirange
language plpgsql stable set search_path = '' as $$
declare
  found_now tstzmultirange := '{}';
  span public.private_time;
  until timestamptz;
  pressed timestamptz;
  again timestamptz;
begin
  for span in select t.* from public.private_time t
    where t.entity_id = entry.entity_id and t.person_id = entry.person_id and t.started_at > entry.started_at - interval '7 days'
      and t.started_at < coalesce(entry.ended_at, 'infinity') and coalesce(t.ended_at, 'infinity') > entry.started_at
  loop
    until := app.private_until(span);
    select max(p.moment) into pressed from (select lower(r.part) as moment from unnest(on_times) r (part)
      union all select entry.resumed_at) p
      where p.moment > span.started_at and p.moment < until;
    found_now := found_now + tstzmultirange(tstzrange(span.started_at, coalesce(pressed, until)));
    if pressed is not null then
      again := (select min(lower(k.part)) from unnest(known) k (part) where lower(k.part) > pressed and lower(k.part) < until);
      if again is null and until = 'infinity' and exists (select from public.pcs p
        where p.id = span.pc_id and p.last_seen_at > now() - interval '2 minutes') then
        again := greatest(at, pressed);
      end if;
      if again is not null then
        found_now := found_now + tstzmultirange(tstzrange(again, until));
      end if;
    end if;
  end loop;
  return found_now;
end $$;

-- As before, and Private time is left out of a timer too, whatever the task says about idle time.
create or replace function app.settle_timer(entry public.timer_entries, at timestamptz) returns public.timer_entries
language plpgsql volatile set search_path = '' as $$
declare
  person constant public.users := (select u from public.users u where u.id = entry.person_id);
  company constant public.entities := (select c from public.entities c where c.id = entry.entity_id);
  allowed constant interval := company.timer_safety_hours * interval '1 hour';
  watched boolean;
  begins timestamptz;
  on_times tstzmultirange;
  idle_was tstzmultirange;
  idle_now tstzmultirange;
  private_was tstzmultirange;
  private_now tstzmultirange;
  worked interval := '0';
  piece record;
begin
  if entry.state <> 'stopped' then
    watched := app.idle_is_known(person.id)
      and (select app.pauses_when_idle(t) from public.tasks t where t.id = entry.task_id);
    if watched and entry.idle_from is null then
      -- What came before was meant to go on without the PC.
      entry.idle_from := at;
    elsif not watched and entry.idle_from is not null then
      entry.idle_from := null;
      if app.open_kind(entry) = 'idle' then
        perform app.switch_timer(entry, 'work', at);
        entry.state := 'running';
      end if;
    end if;
  end if;

  select coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, 'infinity'))), '{}'),
      coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, 'infinity'))) filter (where s.kind = 'idle'), '{}'),
      coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, 'infinity'))) filter (where s.kind = 'private'), '{}')
    into on_times, idle_was, private_was from public.timer_segments s
    where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind <> 'paused';
  private_now := on_times * app.private_in(entry, on_times, private_was, at);
  idle_now := idle_was;
  if entry.idle_from is not null then
    -- The newest minutes are looked at each time, and older ones when they arrive late. Those just before a late one can turn
    -- out to be idle with it.
    begins := greatest(entry.idle_from, least(
      coalesce(entry.checked_at, entry.idle_from) - (company.idle_after_minutes + 20) * interval '1 minute', (
      select min(m.minute_at) - company.idle_after_minutes * interval '1 minute' from public.activity_minutes m
      where m.entity_id = entry.entity_id and m.person_id = entry.person_id and m.minute_at <= at
        and m.minute_at > entry.idle_from - interval '1 minute' and m.created_at > entry.checked_at - interval '2 minutes')));
    idle_now := idle_was - tstzmultirange(tstzrange(begins, 'infinity')) + (on_times * tstzmultirange(tstzrange(begins, 'infinity'))
      * app.idle_times(person, begins, least(at, entry.ended_at), least(at, entry.ended_at),
        greatest(entry.idle_from, entry.resumed_at, (select max(lower(r.part)) from unnest(on_times) r (part))), company.idle_after_minutes));
  end if;
  -- Of a time that is both, Private time says more.
  idle_now := idle_now - private_now;
  if idle_now <> idle_was or private_now <> private_was then
    delete from public.timer_segments s
      where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind <> 'paused';
    insert into public.timer_segments (entity_id, timer_entry_id, from_at, to_at, kind)
      select entry.entity_id, entry.id, lower(r.part), nullif(upper(r.part), 'infinity'), r.kind
      from (select unnest(on_times - idle_now - private_now) as part, 'work' as kind union all select unnest(idle_now), 'idle'
        union all select unnest(private_now), 'private') r;
    if entry.state <> 'stopped' then
      entry.state := case app.open_kind(entry) when 'work' then 'running' else 'paused' end;
    end if;
  end if;
  update public.timer_entries e set state = entry.state, idle_from = entry.idle_from, checked_at = at
    where e.id = entry.id returning * into entry;

  if entry.state <> 'stopped' then
    for piece in select s.kind, s.from_at, coalesce(s.to_at, at) - s.from_at as lasted from public.timer_segments s
      where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind <> 'paused' order by s.from_at loop
      if piece.kind = 'work' then
        worked := worked + piece.lasted;
        if worked >= allowed then
          return app.end_timer(entry, piece.from_at + piece.lasted - (worked - allowed), 'safety');
        end if;
      elsif piece.lasted >= allowed then
        return app.end_timer(entry, piece.from_at + allowed, 'safety');
      end if;
    end loop;
  end if;
  return entry;
end $$;
-- As before, with Private time as a state of its own.
create or replace function app.timer_now(me public.users) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('safety_hours', c.timer_safety_hours, 'tells_idle', app.tells_idle(me),
    'timer', (select jsonb_build_object('id', e.id, 'code', t.code,
        'title', case when seen.is_open then t.title end,
        'project', case when seen.is_open then (select p.name from public.projects p where p.id = t.project_id) end,
        'state', case app.open_kind(e) when 'work' then 'running' when 'private' then 'private' when 'idle' then
          case when app.tells_idle(me) then 'idle' else 'paused' end else 'paused' end,
        -- The job that ends it comes once a minute.
        'seconds', least(floor(app.timer_seconds(e.id)), c.timer_safety_hours * 3600),
        'pauses', case when app.tells_idle(me) then app.pauses_when_idle(t) end)
      from public.timer_entries e join public.tasks t on t.id = e.task_id
      cross join lateral (select exists (select from app.task_ids_seen_by(me.id, t.id)) as is_open) seen
      where e.entity_id = me.entity_id and e.person_id = me.id and e.state <> 'stopped'),
    'stopped', (select jsonb_build_object('id', e.id, 'code', t.code, 'hours', e.safety_hours)
      from public.timer_entries e join public.tasks t on t.id = e.task_id
      where e.entity_id = me.entity_id and e.person_id = me.id and e.stop_reason = 'safety' and e.seen_at is null
      order by e.ended_at desc limit 1))
  from public.entities c where c.id = me.entity_id;
$$;
-- These four as before, but not while the person's own Private time is on.
create or replace function public.timer_start(task_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me public.users := app.need_work();
  task public.tasks;
  entry public.timer_entries;
  other text;
  did text := 'started';
begin
  -- The project first, so that it isn't archived meanwhile.
  perform from public.projects p
    where p.id = (select t.project_id from public.tasks t where t.id = timer_start.task_id and t.entity_id = me.entity_id)
    for share;
  task := app.task_to_change(me, timer_start.task_id, true);
  if task.status = 'done' or task.archived_at is not null
    or exists (select from public.projects p where p.id = task.project_id and p.archived_at is not null) then
    raise exception 'not_open';
  end if;
  -- Then the person, so that they aren't deactivated meanwhile.
  perform from public.users u where u.id = me.id for key share;
  me := app.need_work();
  -- Two tabs at the same moment come one after the other.
  perform pg_advisory_xact_lock(hashtextextended('timer ' || me.id, 0));
  perform app.not_in_private(me.id);
  select e.* into entry from public.timer_entries e
    where e.entity_id = me.entity_id and e.person_id = me.id and e.state <> 'stopped' for no key update;
  if entry.id is not null then
    entry := app.settle_timer(entry, app.clock());
  end if;
  if entry.state <> 'stopped' and entry.task_id = task.id then
    did := case when entry.state = 'running' then 'running' else 'resumed' end;
    if did = 'resumed' then
      perform public.timer_resume(entry.id);
    end if;
  else
    if entry.state <> 'stopped' then
      perform app.end_timer(entry, app.clock(), 'other_task');
      other := (select t.code from public.tasks t where t.id = entry.task_id);
    end if;
    insert into public.timer_entries (entity_id, task_id, person_id, started_at, state)
      values (me.entity_id, task.id, me.id, app.clock(), 'running') returning * into entry;
    insert into public.timer_segments (entity_id, timer_entry_id, from_at, kind)
      values (me.entity_id, entry.id, entry.started_at, 'work');
    -- From now on the PC says when it is idle, if it should.
    perform app.settle_timer(entry, entry.started_at);
    perform app.note_timer(me, entry, 'Task timer started');
  end if;
  if task.status = 'todo' then
    perform app.task_save(task.id, '{"status": "in_progress"}', false);
  end if;
  return jsonb_build_object('did', did, 'code', task.code, 'stopped', other);
end $$;
create or replace function public.timer_resume(timer_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  entry constant public.timer_entries := app.timer_to_change(me, timer_id, false);
  kind constant text := app.open_kind(entry);
  at constant timestamptz := app.clock();
begin
  if kind = 'work' then
    return;
  end if;
  perform app.not_in_private(me.id);
  perform app.switch_timer(entry, 'work', at);
  if kind in ('idle', 'private') then
    -- The person says that they are there, so what the PC said before isn't true any more. If it sends other minutes of that
    -- time later, those count.
    update public.timer_entries e set resumed_at = at where e.id = entry.id;
  end if;
  perform app.note_timer(me, entry, 'Task timer resumed');
end $$;
create or replace function public.untagged_confirm(person_id uuid, from_at timestamptz, to_at timestamptz, task_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  whose constant public.users := app.person_to_tag(me, untagged_confirm.person_id);
  task public.tasks;
  times tstzmultirange;
  entry uuid;
begin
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
create or replace function public.timesheet_day_save(day date, minutes int, note text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  week constant date := date_trunc('week', timesheet_day_save.day)::date;
  said text;
  sheet public.timesheets;
begin
  perform app.need(timesheet_day_save.day <= app.my_day(me) and timesheet_day_save.day > app.my_day(me) - 400, 'day');
  perform app.need(minutes is null or minutes between 0 and 1440, 'minutes');
  said := app.typed('note', note, 0, 200);
  if minutes is not null then
    perform app.not_in_private(me.id);
  end if;
  sheet := app.sheet_to_change(me, week);
  if minutes is null then
    delete from public.timesheet_lines l
      where l.entity_id = me.entity_id and l.timesheet_id = sheet.id and l.day = timesheet_day_save.day;
  else
    insert into public.timesheet_lines as l (entity_id, timesheet_id, day, typed_min, typed_as, words)
      values (me.entity_id, sheet.id, timesheet_day_save.day, minutes,
        case when app.sees_own_activity(me) then 'confirmed' else 'added' end, said)
      on conflict on constraint timesheet_lines_entity_id_timesheet_id_day_key do update
        set typed_min = excluded.typed_min, typed_as = excluded.typed_as, words = excluded.words;
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Timesheet changed', 'timesheet', sheet.id, null,
    jsonb_build_object('day', timesheet_day_save.day, 'minutes', minutes));
end $$;
grant execute on function public.my_private_time() to authenticated;
