-- The task timer (M23): one task at a time for each person, by the clock of the database.

alter table public.entities
  add column timer_idle_pause boolean not null default true,
  add column timer_safety_hours int not null default 10 check (timer_safety_hours between 1 and 24);
comment on column public.entities.timer_idle_pause is 'Whether task timers pause while the PC is idle. A project and a task can say otherwise.';
comment on column public.entities.timer_safety_hours is 'A task timer that has run this long stops by itself.';
alter table public.projects add column idle_pause text not null default 'inherit' check (idle_pause in ('inherit', 'on', 'off'));
alter table public.tasks add column idle_pause text not null default 'inherit' check (idle_pause in ('inherit', 'on', 'off'));

alter table public.task_history drop constraint task_history_field_check;
alter table public.task_history add constraint task_history_field_check check (field in ('created', 'title', 'description',
  'status', 'priority', 'assignee', 'start_on', 'due_on', 'estimate_min', 'type', 'board', 'parent', 'is_billable', 'labels',
  'file', 'archived', 'checklist', 'recurring', 'blocked_by', 'own_field', 'feedback', 'idle_pause'));

alter table public.timer_entries
  add column idle_from timestamptz,
  add column resumed_at timestamptz,
  add column checked_at timestamptz,
  add column safety_hours int,
  add column seen_at timestamptz,
  add check ((stop_reason = 'safety') = (safety_hours is not null));
comment on column public.timer_entries.idle_from is 'From when on idle minutes of the PC count as a pause. Empty while they don''t.';
comment on column public.timer_entries.resumed_at is 'When the person last said that they were there, while the PC said that it was idle.';
comment on column public.timer_entries.checked_at is 'When the minutes of the PC were last looked at.';
comment on column public.timer_entries.safety_hours is 'The limit that ended it, when it stopped by itself.';
comment on column public.timer_entries.seen_at is 'When the person was told that it had stopped by itself.';
create index timer_entries_open on public.timer_entries (id) where state <> 'stopped';
create index timer_entries_ended on public.timer_entries (ended_at) where idle_from is not null;

------------------------------------------------------------------------------------------------------------- helpers

-- The time at this moment. now() is the moment a transaction began, which is too early for one that had to wait.
create function app.clock() returns timestamptz
language sql stable set search_path = '' as $$
  select clock_timestamp();
$$;

-- Who may read about idle time: not an employee in Background mode, or one who isn't monitored (03-screens.md section 5).
create function app.tells_idle(me public.users) returns boolean
language sql stable set search_path = '' as $$
  select (app.role_of(me.id)).base <> 'employee' or (me.is_monitored and app.mode_of(me.id) = 'interactive');
$$;

-- Whether a timer on this task pauses while the PC is idle: the task says so, or its project, or the company.
create function app.pauses_when_idle(task public.tasks) returns boolean
language sql stable set search_path = '' as $$
  select case when task.idle_pause <> 'inherit' then task.idle_pause = 'on'
    else coalesce((select p.idle_pause = 'on' from public.projects p where p.id = task.project_id and p.idle_pause <> 'inherit'),
      (select e.timer_idle_pause from public.entities e where e.id = task.entity_id)) end;
$$;

-- Whether a PC tells when this person is idle. Without one a timer runs until it is stopped.
create function app.idle_is_known(person uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from public.users u where u.id = person and u.is_monitored)
    and exists (select from app.pcs_of(person) p where p.last_seen_at is not null and app.may_record(p));
$$;

-- The seconds a timer ran, all of them or those within some hours.
create function app.timer_seconds(entry uuid, during tstzrange default '(,)') returns numeric
language sql stable set search_path = '' as $$
  select coalesce(sum(greatest(0, extract(epoch from
      least(coalesce(s.to_at, app.clock()), coalesce(upper(during), 'infinity'))
        - greatest(s.from_at, coalesce(lower(during), '-infinity'))))), 0)
  from public.timer_segments s join public.timer_entries e on e.entity_id = s.entity_id and e.id = s.timer_entry_id
  where e.id = entry and s.kind = 'work';
$$;

-- What was logged on a task, in minutes. Nothing for someone who may not read the time of the person who has it.
create function app.logged_on(task public.tasks, readable uuid[]) returns int
language sql stable set search_path = '' as $$
  select case when task.assignee_id = any (readable) then (
    select round(coalesce(sum(greatest(0, extract(epoch from coalesce(s.to_at, app.clock()) - s.from_at))), 0) / 60)::int
    from public.timer_entries e
    join public.timer_segments s on s.entity_id = e.entity_id and s.timer_entry_id = e.id and s.kind = 'work'
    where e.entity_id = task.entity_id and e.task_id = task.id and e.person_id = any (readable)) end;
$$;

-- A person's task time on one day. A timer that crosses midnight is on both days, with its part of each.
create function app.task_time_on(person uuid, on_day date)
returns table (entry_id uuid, task_id uuid, from_at timestamptz, to_at timestamptz, is_open boolean, minutes int)
language sql stable set search_path = '' as $$
  select e.id, e.task_id, greatest(e.started_at, lower(d.hours)), least(coalesce(e.ended_at, app.clock()), upper(d.hours)),
    e.ended_at is null and app.clock() < upper(d.hours), round(app.timer_seconds(e.id, d.hours) / 60)::int
  from (select app.hours_of(person, null, on_day) as hours) d
  join public.users u on u.id = person
  join public.timer_entries e on e.entity_id = u.entity_id and e.person_id = u.id
    and e.started_at < upper(d.hours) and coalesce(e.ended_at, 'infinity') > lower(d.hours);
$$;

-------------------------------------------------------------------------------------------------- how a timer changes
-- All of these get an entry that the caller holds, and answer with what it has become.

-- Ends the part that is open, and begins one of another kind.
create function app.switch_timer(entry public.timer_entries, to_kind text, at timestamptz) returns public.timer_entries
language plpgsql volatile set search_path = '' as $$
begin
  delete from public.timer_segments s
    where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.to_at is null and s.from_at >= at;
  update public.timer_segments s set to_at = at
    where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.to_at is null;
  insert into public.timer_segments (entity_id, timer_entry_id, from_at, kind) values (entry.entity_id, entry.id, at, to_kind);
  update public.timer_entries e set state = case to_kind when 'work' then 'running' else 'paused' end
    where e.id = entry.id returning * into entry;
  return entry;
end $$;

create function app.open_kind(entry public.timer_entries) returns text
language sql stable set search_path = '' as $$
  select s.kind from public.timer_segments s
  where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.to_at is null;
$$;

create function app.end_timer(entry public.timer_entries, at timestamptz, reason text) returns public.timer_entries
language plpgsql volatile set search_path = '' as $$
declare
  ends constant timestamptz := greatest(at, entry.started_at);
  task public.tasks;
begin
  delete from public.timer_segments s
    where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.from_at >= ends;
  update public.timer_segments s set to_at = ends
    where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and coalesce(s.to_at > ends, true);
  update public.timer_entries e set state = 'stopped', ended_at = ends, stop_reason = reason,
      safety_hours = case when reason = 'safety' then (select c.timer_safety_hours from public.entities c where c.id = e.entity_id) end
    where e.id = entry.id returning * into entry;
  select t.* into task from public.tasks t where t.id = entry.task_id;
  perform app.write_audit(entry.entity_id, app.my_user_id(),
    case reason when 'safety' then 'Task timer stopped automatically' else 'Task timer stopped' end, 'task', task.id, null,
    jsonb_build_object('minutes', round(app.timer_seconds(entry.id) / 60), 'reason', reason), app.task_name(task),
    case when app.my_user_id() is null then 'system' else 'screen' end);
  return entry;
end $$;

-- When a person was idle, from the minutes of their PCs. A minute that isn't there counts as idle when its gap is as long
-- as the idle limit: the PC was off. PCs send their minutes every 5 minutes, so the newest ones can still be on their way.
-- Only when nothing has come for 15 minutes is the PC taken to be off since the last one. `since` is when the person last
-- pressed Start or Resume: they were there then, whatever the PC said before. `moment` is now, or when the timer ended: a PC
-- that is switched off soon after Stop doesn't turn its last minutes into idle ones.
create function app.idle_times(person public.users, from_at timestamptz, until timestamptz, moment timestamptz,
  since timestamptz, idle_after int)
returns tstzmultirange
language sql stable set search_path = '' as $$
  with minutes as (
    select m.at, k.state
    from generate_series(date_trunc('minute', from_at) - idle_after * interval '1 minute', date_trunc('minute', until),
      interval '1 minute') m (at)
    left join app.minutes_of(person.entity_id, person.id, null,
      tstzrange(date_trunc('minute', from_at) - idle_after * interval '1 minute', until, '[]')) k on k.minute_at = m.at
  ),
  latest as (
    select max(m.at) as minute from minutes m where m.state is not null
  ),
  known as (
    select m.at, m.state, coalesce(m.state in ('active', 'private'), false) as is_there
    from minutes m, latest l
    where m.at <= l.minute
      or greatest(coalesce(l.minute + interval '1 minute', date_trunc('minute', from_at)), case when m.at >= date_trunc('minute', since) then since end)
        <= moment - interval '15 minutes'
  ),
  gaps as (
    select min(g.at) as starts, max(g.at) + interval '1 minute' as ends
    from (select k.*, count(*) filter (where k.is_there) over (order by k.at) as after from known k) g
    where not g.is_there group by g.after
    having bool_or(g.state is not null) or count(*) >= idle_after
  )
  select coalesce(range_agg(tstzrange(g.starts,
    case when g.ends > n.minute and n.minute >= date_trunc('minute', since) then 'infinity' else g.ends end)), '{}')
  from gaps g, (select max(k.at) as minute from known k) n;
$$;

-- Brings a timer up to date: its idle parts follow the PC, and it ends once it has run as long as the company allows. One
-- that was idle for that long ends as well, or it would go on by itself the next morning.
create function app.settle_timer(entry public.timer_entries, at timestamptz) returns public.timer_entries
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

  if entry.idle_from is not null then
    -- The newest minutes are looked at each time, and older ones when they arrive late. Those just before a late one can turn
    -- out to be idle with it.
    begins := greatest(entry.idle_from, least(
      coalesce(entry.checked_at, entry.idle_from) - (company.idle_after_minutes + 20) * interval '1 minute', (
      select min(m.minute_at) - company.idle_after_minutes * interval '1 minute' from public.activity_minutes m
      where m.entity_id = entry.entity_id and m.person_id = entry.person_id and m.minute_at <= at
        and m.minute_at > entry.idle_from - interval '1 minute' and m.created_at > entry.checked_at - interval '2 minutes')));
    select coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, 'infinity'))), '{}'),
        coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, 'infinity'))) filter (where s.kind = 'idle'), '{}')
      into on_times, idle_was from public.timer_segments s
      where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind <> 'paused';
    idle_now := idle_was - tstzmultirange(tstzrange(begins, 'infinity')) + (on_times * tstzmultirange(tstzrange(begins, 'infinity'))
      * app.idle_times(person, begins, least(at, entry.ended_at), least(at, entry.ended_at),
        greatest(entry.idle_from, entry.resumed_at, (select max(lower(r.part)) from unnest(on_times) r (part))), company.idle_after_minutes));
    if idle_now <> idle_was then
      delete from public.timer_segments s
        where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind <> 'paused';
      insert into public.timer_segments (entity_id, timer_entry_id, from_at, to_at, kind)
        select entry.entity_id, entry.id, lower(r.part), nullif(upper(r.part), 'infinity'), r.kind
        from (select unnest(on_times - idle_now) as part, 'work' as kind union all select unnest(idle_now), 'idle') r;
      if entry.state <> 'stopped' then
        entry.state := case app.open_kind(entry) when 'work' then 'running' else 'paused' end;
      end if;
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

-- Every minute. Whoever is pressing a button at that moment holds their timer, and it is looked at the next time. One that
-- has just ended is still looked at, because the last minutes of the PC come a little later. After two seconds the rest waits
-- for the next minute, the longest waiting first, so that nobody who presses a button waits longer. The name puts it last of
-- all jobs: another one that needs seats or people mustn't come while this one holds timers.
create function app.job_work_timers() returns text
language plpgsql volatile set search_path = '' as $$
declare
  entry public.timer_entries;
  timer uuid;
  problem text;
  began constant timestamptz := clock_timestamp();
begin
  for timer in
    select o.id from (
      select e.id, e.checked_at from public.timer_entries e where e.state <> 'stopped'
      union all
      select e.id, e.checked_at from public.timer_entries e
        where e.idle_from is not null and e.ended_at > app.clock() - interval '30 minutes' and e.edited_by is null) o
      order by o.checked_at nulls first
  loop
    exit when clock_timestamp() > began + interval '2 seconds';
    begin
      select e.* into entry from public.timer_entries e where e.id = timer for no key update skip locked;
      if found and entry.edited_by is null then
        entry := app.settle_timer(entry, app.clock());
        -- Their role may not open Work any more.
        if entry.state <> 'stopped' and (app.work_person(entry.person_id)).id is null then
          perform app.end_timer(entry, app.clock(), 'deactivated');
        end if;
      end if;
    exception when others then
      -- One that can't be worked out doesn't keep the others waiting.
      problem := sqlstate || ' ' || left(sqlerrm, 150);
    end;
  end loop;
  return problem;
end $$;
insert into app.jobs (name) values ('work_timers');

-- Ends timers for a reason that isn't a button of the timer itself.
create function app.end_timers(timers uuid[], reason text) returns void
language plpgsql volatile set search_path = '' as $$
declare
  entry public.timer_entries;
begin
  for entry in select e.* from public.timer_entries e where e.id = any (timers) order by e.id for no key update loop
    if entry.state <> 'stopped' then
      entry := app.settle_timer(entry, app.clock());
    end if;
    if entry.state <> 'stopped' then
      perform app.end_timer(entry, app.clock(), reason);
    end if;
  end loop;
end $$;

create function app.task_ends_timers() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.end_timers(array(select e.id from public.timer_entries e
    where e.entity_id = new.entity_id and e.task_id = new.id and e.state <> 'stopped'), 'person');
  return null;
end $$;
create trigger end_timers after update of status, archived_at on public.tasks for each row
  when ((new.status = 'done' and old.status <> 'done') or (new.archived_at is not null and old.archived_at is null))
  execute function app.task_ends_timers();

create function app.project_ends_timers() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.end_timers(array(select e.id from public.timer_entries e
    join public.tasks t on t.entity_id = e.entity_id and t.id = e.task_id
    where t.entity_id = new.entity_id and t.project_id = new.id and e.state <> 'stopped'), 'person');
  return null;
end $$;
create trigger end_timers after update of archived_at on public.projects for each row
  when (new.archived_at is not null and old.archived_at is null)
  execute function app.project_ends_timers();

create function app.person_ends_timer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.end_timers(array(select e.id from public.timer_entries e
    where e.entity_id = new.entity_id and e.person_id = new.id and e.state <> 'stopped'), 'deactivated');
  return null;
end $$;
create trigger end_timers after update of status, has_work_login on public.users for each row
  when ((new.status = 'deactivated' and old.status <> 'deactivated') or (old.has_work_login and not new.has_work_login))
  execute function app.person_ends_timer();

------------------------------------------------------------------------------------------------------------ the buttons

create function app.note_timer(me public.users, entry public.timer_entries, action text) returns void
language sql volatile set search_path = '' as $$
  select app.write_audit(me.entity_id, me.id, action, 'task', t.id, null, null, app.task_name(t))
  from public.tasks t where t.id = entry.task_id;
$$;

-- The caller's own timer, up to date. `after_stop` is for Stop, which then finds that it had ended by itself.
create function app.timer_to_change(me public.users, timer uuid, after_stop boolean) returns public.timer_entries
language plpgsql volatile set search_path = '' as $$
declare
  entry public.timer_entries;
begin
  select e.* into entry from public.timer_entries e
    where e.id = timer and e.entity_id = me.entity_id and e.person_id = me.id for no key update;
  if entry.id is null then
    raise exception 'not_found';
  end if;
  if entry.state <> 'stopped' then
    entry := app.settle_timer(entry, app.clock());
    if entry.state <> 'stopped' or after_stop then
      return entry;
    end if;
  end if;
  raise exception 'not_running';
end $$;

-- Starts the timer on a task. The one on another task stops, and one that was paused on this task goes on.
create function public.timer_start(task_id uuid) returns jsonb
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

create function public.timer_pause(timer_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  entry constant public.timer_entries := app.timer_to_change(me, timer_id, false);
begin
  if app.open_kind(entry) <> 'paused' then
    perform app.switch_timer(entry, 'paused', app.clock());
    perform app.note_timer(me, entry, 'Task timer paused');
  end if;
end $$;

create function public.timer_resume(timer_id uuid) returns void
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
  perform app.switch_timer(entry, 'work', at);
  if kind = 'idle' then
    -- The person says that they are there, so what the PC said before isn't true any more. If it sends other minutes of that
    -- time later, those count.
    update public.timer_entries e set resumed_at = at where e.id = entry.id;
  end if;
  perform app.note_timer(me, entry, 'Task timer resumed');
end $$;

create function public.timer_stop(timer_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  entry public.timer_entries := app.timer_to_change(me, timer_id, true);
begin
  if entry.state <> 'stopped' then
    entry := app.end_timer(entry, app.clock(), 'person');
  end if;
  return jsonb_build_object('code', (select t.code from public.tasks t where t.id = entry.task_id),
    'minutes', round(app.timer_seconds(entry.id) / 60));
end $$;

-- The person has read that their timer stopped by itself.
create function public.timer_seen(timer_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
begin
  if not exists (select from public.timer_entries e
    where e.id = timer_id and e.entity_id = me.entity_id and e.person_id = me.id) then
    raise exception 'not_found';
  end if;
  -- Older ones too, or they would come up one after the other.
  update public.timer_entries e set seen_at = now()
    where e.entity_id = me.entity_id and e.person_id = me.id and e.stop_reason = 'safety' and e.seen_at is null;
end $$;

-- Whether timers pause while the PC is idle, for one project or one task.
create function public.idle_pause_save(kind text, record_id uuid, choice text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  project public.projects;
  task public.tasks;
begin
  perform app.need(kind in ('project', 'task'), 'kind');
  perform app.need(choice in ('inherit', 'on', 'off'), 'choice');
  if kind = 'task' then
    task := app.task_to_change(me, record_id, true);
    if task.idle_pause = choice then
      return;
    end if;
    update public.tasks t set idle_pause = choice where t.id = task.id;
    perform app.write_history(me, task, 'idle_pause', task.idle_pause, choice);
  else
    if record_id in (select app.project_ids_seen_by(me.id)) then
      select p.* into project from public.projects p where p.id = record_id for no key update;
    end if;
    if project.id is null then
      raise exception 'not_found';
    elsif not app.runs_project(me, project.id) then
      raise exception 'not_yours';
    elsif project.idle_pause = choice then
      return;
    end if;
    update public.projects p set idle_pause = choice where p.id = project.id;
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Task timer choice changed', kind, record_id,
    jsonb_build_object('idle_pause', coalesce(task.idle_pause, project.idle_pause)), jsonb_build_object('idle_pause', choice),
    coalesce(app.task_name(task), project.code || ' ' || project.name));
end $$;

-- Corrects how long someone's timer ran. It stays where it began: a shorter one loses its end, a longer one goes on after it.
create function public.timer_edit(timer_id uuid, minutes int, reason text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  readable constant uuid[] := app.my_person_ids();
  entry public.timer_entries;
  task public.tasks;
  why text;
  missing interval := minutes * interval '1 minute';
  ends timestamptz;
  was numeric;
  piece record;
begin
  select e.* into entry from public.timer_entries e
    where e.id = timer_id and e.entity_id = me.entity_id and e.person_id = any (readable) for no key update;
  if entry.id is null then
    raise exception 'not_found';
  elsif not app.can('timesheets.decide') then
    raise exception 'not_yours';
  elsif entry.person_id = me.id then
    raise exception 'own_time';
  elsif entry.state <> 'stopped' then
    raise exception 'still_open';
  end if;
  perform app.need(coalesce(minutes between 0 and 6000, false), 'minutes');
  why := app.typed('reason', reason, 1, 500);
  was := round(app.timer_seconds(entry.id) / 60);

  for piece in select s.from_at, s.to_at - s.from_at as lasted from public.timer_segments s
    where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind = 'work' order by s.from_at loop
    if piece.lasted >= missing then
      ends := piece.from_at + missing;
      exit;
    end if;
    missing := missing - piece.lasted;
  end loop;
  if ends is null then
    ends := entry.ended_at + missing;
    if ends > app.clock() then
      raise exception 'in_future';
    elsif exists (select from public.timer_entries e where e.entity_id = me.entity_id and e.person_id = entry.person_id
      and e.id <> entry.id and e.started_at >= entry.started_at and e.started_at < ends) then
      raise exception 'overlaps';
    end if;
    update public.timer_segments s set to_at = ends
      where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind = 'work' and s.to_at = entry.ended_at;
    if not found then
      insert into public.timer_segments (entity_id, timer_entry_id, from_at, to_at, kind)
        values (entry.entity_id, entry.id, entry.ended_at, ends, 'work');
    end if;
  else
    delete from public.timer_segments s
      where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.from_at >= ends;
    update public.timer_segments s set to_at = ends
      where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.to_at > ends;
  end if;
  update public.timer_entries e set ended_at = ends, edited_by = me.id, edit_reason = why where e.id = entry.id;
  select t.* into task from public.tasks t where t.id = entry.task_id;
  perform app.write_audit(me.entity_id, me.id, 'Task time corrected', 'task', task.id, jsonb_build_object('minutes', was),
    jsonb_build_object('minutes', minutes, 'reason', why),
    app.task_name(task) || ', ' || (select app.full_name(u) from public.users u where u.id = entry.person_id));
end $$;

------------------------------------------------------------------------------------------------------------- the pages

-- The caller's timer, for every page, and the newest one that stopped by itself and that they weren't told about yet.
create function app.timer_now(me public.users) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('safety_hours', c.timer_safety_hours, 'tells_idle', app.tells_idle(me),
    'timer', (select jsonb_build_object('id', e.id, 'code', t.code,
        'title', case when seen.is_open then t.title end,
        'project', case when seen.is_open then (select p.name from public.projects p where p.id = t.project_id) end,
        'state', case app.open_kind(e) when 'work' then 'running' when 'idle' then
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

-- The same for a page that has been open for a while. Nothing for someone without a Work login.
create function public.my_timer() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.work_person(app.my_user_id());
begin
  return case when me.id is not null then app.timer_now(me) end;
end $$;

-- What the page of a task says about time. Everyone reads their own, and that of the people they see.
create function app.time_of_task(me public.users, task public.tasks) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  readable constant uuid[] := app.my_person_ids();
  may_edit constant boolean := app.can('timesheets.decide');
begin
  return jsonb_build_object('logged_min', app.logged_on(task, readable),
    'idle_pause', case when app.tells_idle(me) then task.idle_pause end, 'tells_idle', app.tells_idle(me),
    'safety_hours', (select c.timer_safety_hours from public.entities c where c.id = me.entity_id),
    'may_start', task.status <> 'done' and task.archived_at is null and app.edits_task(me, task)
      and not exists (select from public.projects p where p.id = task.project_id and p.archived_at is not null),
    'time', (
      with mine as (
        select e.*, app.full_name(u) as who, round(app.timer_seconds(e.id) / 60)::int as minutes
        from public.timer_entries e join public.users u on u.id = e.person_id
        where e.entity_id = me.entity_id and e.task_id = task.id and e.person_id = any (readable)
        order by e.started_at desc limit 200
      )
      select jsonb_build_object('may_edit', may_edit,
        'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'who', m.who, 'started_at', m.started_at,
            'ended_at', m.ended_at, 'minutes', m.minutes, 'stop_reason', m.stop_reason, 'edit_reason', m.edit_reason,
            'may_edit', may_edit and m.person_id <> me.id and m.state = 'stopped',
            'edited_by', (select app.full_name(u) from public.users u where u.id = m.edited_by)) order by m.started_at), '[]')
          from mine m),
        -- Said on top of the page for two weeks. After that the list of times still says so.
        'stopped', (select jsonb_build_object('id', m.id, 'who', m.who, 'at', m.ended_at, 'hours', m.safety_hours,
            'minutes', m.minutes, 'is_mine', m.person_id = me.id)
          from mine m where m.stop_reason = 'safety' and m.edited_by is null and m.ended_at > now() - interval '14 days'
          order by m.ended_at desc limit 1))));
end $$;

-- As before, with the time of the task.
create or replace function public.task_page(called text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  page constant jsonb := app.task_page(called);
  me constant public.users := app.need_work();
  task public.tasks;
  seen uuid[];
begin
  if page is null then
    return null;
  end if;
  select t.* into task from public.tasks t where t.id = (page ->> 'id')::uuid;
  seen := array(select app.task_ids_seen_by(me.id));
  return page || app.time_of_task(me, task) || jsonb_build_object('feedback', task.feedback,
    'checklist', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'words', c.words, 'is_done', c.is_done)
        order by c.place, c.created_at), '[]')
      from public.checklists c where c.entity_id = me.entity_id and c.task_id = task.id),
    'recurring', (select app.recurrence_details(me, r) from public.recurrences r where r.id = task.recurrence_id),
    'can_be_parent', case when exists (select from public.recurrences r where r.task_id = task.id) then '[]'
      else page -> 'can_be_parent' end,
    'history', (select coalesce(jsonb_agg(case when h ->> 'field' = 'blocked_by' then h || jsonb_build_object(
        'was', app.code_for(h ->> 'was', seen), 'now_is', app.code_for(h ->> 'now_is', seen)) else h end order by place), '[]')
      from jsonb_array_elements(page -> 'history') with ordinality one (h, place)
      where h ->> 'field' <> 'idle_pause' or app.tells_idle(me)),
    'blocked_by', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title,
        'status', t.status) order by d.created_at), '[]')
      from public.task_dependencies d join public.tasks t on t.id = d.blocked_by_id
      where d.entity_id = me.entity_id and d.task_id = task.id and t.id = any (seen)),
    'hidden_blockers', (select count(*) from public.task_dependencies d
      where d.entity_id = me.entity_id and d.task_id = task.id and d.blocked_by_id <> all (seen)),
    -- What "Add dependency" offers: those of the same project first.
    'can_block', case when not (page ->> 'may_edit')::boolean then '[]' else (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title) order by t.place), '[]')
      from (
        select k.id, k.code, k.title, row_number() over (order by k.project_id is not distinct from task.project_id desc,
          k.status = 'done', app.code_order(split_part(k.code, '-', 1)) collate "C", k.sequence) as place
        from public.tasks k
        where k.id = any (seen) and k.id <> task.id and k.archived_at is null and not exists (
          select from public.task_dependencies d
          where d.entity_id = me.entity_id and d.task_id = task.id and d.blocked_by_id = k.id)
        order by place limit 500) t) end,
    'fields', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'kind', f.kind, 'choices', f.choices,
        'value', v.value) order by lower(f.name)), '[]')
      from public.custom_fields f
      left join public.custom_values v on v.entity_id = me.entity_id and v.task_id = task.id and v.field_id = f.id
      where f.entity_id = me.entity_id and (v.value is not null or f.project_ids is null
        or task.project_id = any (f.project_ids))));
end $$;

-- As before, with the caller's timer.
create or replace function public.work_menu() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.work_person(app.my_user_id());
begin
  if me.id is null then
    return null;
  end if;
  return (
    with seen as (
      select p.code, p.name, p.status, row_number() over (partition by p.status order by app.code_order(p.code)) as turn
      from public.projects p where p.archived_at is null and p.id in (select app.project_ids_seen_by(me.id))
    )
    select jsonb_build_object('timer', app.timer_now(me), 'projects', count(*),
      'totals', jsonb_build_object('active', count(*) filter (where s.status = 'active'),
        'on_hold', count(*) filter (where s.status = 'on_hold'),
        'completed', count(*) filter (where s.status = 'completed')),
      'my_open_tasks', (select count(*) from public.tasks t left join public.projects p on p.id = t.project_id
        where t.entity_id = me.entity_id and t.assignee_id = me.id and t.status <> 'done' and t.archived_at is null
          and p.archived_at is null),
      'listed', coalesce(jsonb_agg(jsonb_build_object('code', s.code, 'name', s.name, 'status', s.status)
        order by app.code_order(s.code)) filter (where s.turn <= 50), '[]'))
    from seen s);
end $$;

-- As before, with whether timers pause while the PC is idle.
create or replace function public.project_page(called text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  seen constant uuid[] := array(select app.project_ids_seen_by(me.id));
  tasks_seen uuid[];
  project public.projects;
begin
  select p.* into project from public.projects p
    where p.entity_id = me.entity_id and p.code = upper(called) and p.id = any (seen);
  if project.id is null then
    return null;
  end if;
  tasks_seen := array(select app.task_ids_seen_by(me.id));
  return jsonb_build_object('id', project.id, 'code', project.code, 'name', project.name, 'status', project.status,
    'start_on', project.start_on, 'due_on', project.due_on, 'is_billable', project.is_billable,
    'is_archived', project.archived_at is not null,
    'client', (select jsonb_build_object('id', c.id, 'name', c.name) from public.clients c
      where c.id = project.client_id and app.knows_clients(me)),
    'team', (select jsonb_build_object('id', t.id, 'name', t.name) from public.teams t where t.id = project.team_id),
    'owner', (select jsonb_build_object('id', u.id, 'name', app.full_name(u)) from public.users u where u.id = project.owner_id),
    'parent', (select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name) from public.projects p
      where p.id = project.parent_id and p.id = any (seen)),
    'has_hidden_parent', coalesce(project.parent_id <> all (seen), false),
    'children', (select coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name) order by app.code_order(p.code)), '[]')
      from public.projects p
      where p.entity_id = me.entity_id and p.parent_id = project.id and p.archived_at is null and p.id = any (seen)),
    'boards', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'tasks', (
        select count(*) from public.tasks k where k.entity_id = me.entity_id and k.project_id = project.id
          and k.board_id = b.id and k.archived_at is null and k.id = any (tasks_seen))) order by b.place), '[]')
      from public.boards b where b.entity_id = me.entity_id and b.project_id = project.id),
    'tells_idle', app.tells_idle(me), 'idle_pause', case when app.tells_idle(me) then project.idle_pause end,
    'company_pauses', (select e.timer_idle_pause from public.entities e where e.id = me.entity_id and app.tells_idle(me)),
    'may_edit', app.runs_project(me, project.id), 'may_add', not app.is_view_only(me) and project.archived_at is null);
end $$;

-- As before, with the time that was logged and the lines of the checklist.
create or replace function public.tasks_page(show text default 'all', in_project uuid default null, on_board uuid default null,
  page int default 1, per_page int default 50, open_first boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  today constant date := app.my_day(me);
  seen constant uuid[] := array(select app.task_ids_seen_by(me.id));
  chosen uuid[];
  shown uuid[];
  mine uuid[];
  readable constant uuid[] := app.my_person_ids();
begin
  perform app.need(show in ('all', 'mine', 'week', 'overdue'), 'show');
  perform app.need(per_page between 1 and 200, 'per_page');
  chosen := array(
    select t.id from public.tasks t left join public.projects p on p.id = t.project_id
    where t.entity_id = me.entity_id and t.id = any (seen) and t.archived_at is null
      and (in_project is null or t.project_id = in_project) and (in_project is not null or p.archived_at is null)
      and (on_board is null or t.board_id = on_board)
      and case show when 'mine' then t.assignee_id = me.id
        when 'week' then t.status <> 'done' and t.due_on between today and today + 6
        when 'overdue' then t.status <> 'done' and t.due_on < today
        else true end
    order by open_first and t.status = 'done', p.id is null, app.code_order(p.code) collate "C", t.sequence);
  shown := chosen[per_page * (greatest(page, 1) - 1) + 1 : per_page * greatest(page, 1)];
  mine := app.tasks_i_edit(me, shown);
  return jsonb_build_object('found', cardinality(chosen), 'today', today,
    'counts', (select jsonb_object_agg(s.status, (select count(*) from public.tasks t where t.id = any (chosen) and t.status = s.status))
      from unnest(array['todo', 'in_progress', 'in_review', 'done']) s (status)),
    'views', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'layout', v.layout, 'show', v.show,
        'project', p.code, 'board', v.board_id) order by lower(v.name)), '[]')
      from public.saved_views v left join public.projects p on p.id = v.project_id
      where v.entity_id = me.entity_id and v.person_id = me.id and (in_project is null or v.project_id = in_project)
        and (v.project_id is null or v.project_id in (select app.project_ids_seen_by(me.id)))),
    'tasks', (
      select coalesce(jsonb_agg(app.task_line(t) || jsonb_build_object('may_edit', t.id = any (mine),
        'logged_min', app.logged_on(t, readable),
        'checks', (select count(*) from public.checklists c where c.entity_id = me.entity_id and c.task_id = t.id),
        'checks_done', (select count(*) from public.checklists c
          where c.entity_id = me.entity_id and c.task_id = t.id and c.is_done),
        'subtasks', (select count(*) from public.tasks s where s.entity_id = me.entity_id and s.parent_id = t.id
          and s.archived_at is null and s.id = any (seen)),
        'subtasks_done', (select count(*) from public.tasks s where s.entity_id = me.entity_id and s.parent_id = t.id
          and s.archived_at is null and s.status = 'done' and s.id = any (seen))) order by one.place), '[]')
      from unnest(shown) with ordinality one (id, place)
      join public.tasks t on t.id = one.id));
end $$;

-- As before, with the time that was logged, and the caller's task time of today.
create or replace function public.my_work(tab text default 'open', page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  today constant date := app.my_day(me);
  readable constant uuid[] := app.my_person_ids();
begin
  perform app.need(tab in ('open', 'watching', 'favourites', 'done'), 'tab');
  return (
    with tasks as materialized (
      select t.id, t.project_id, t.status, t.due_on, t.code, t.assignee_id = me.id as is_mine,
        exists (select from public.task_watchers w
          where w.entity_id = me.entity_id and w.task_id = t.id and w.person_id = me.id) as is_watched,
        exists (select from public.task_favourites f
          where f.entity_id = me.entity_id and f.task_id = t.id and f.person_id = me.id) as is_favourite
      from app.my_live_tasks(me) t
    ),
    in_tab as (
      select t.*, row_number() over (order by case when tab = 'done' then null else t.due_on end nulls last, t.code) as place
      from tasks t
      where case tab when 'open' then t.is_mine and t.status <> 'done' when 'done' then t.is_mine and t.status = 'done'
        when 'watching' then t.is_watched and t.is_mine is not true else t.is_favourite end
    )
    select jsonb_build_object('today', today, 'tells_idle', app.tells_idle(me), 'found', (select count(*) from in_tab),
      'counts', (select jsonb_build_object('open', count(*) filter (where t.is_mine and t.status <> 'done'),
          'done', count(*) filter (where t.is_mine and t.status = 'done'),
          'watching', count(*) filter (where t.is_watched and t.is_mine is not true),
          'favourites', count(*) filter (where t.is_favourite)) from tasks t),
      'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'code', k.code, 'title', k.title,
          'project', (select p.name from public.projects p where p.id = k.project_id), 'status', k.status,
          'priority', k.priority, 'due_on', k.due_on, 'is_favourite', one.is_favourite,
          'logged_min', app.logged_on(k, readable), 'may_start', k.status <> 'done' and app.edits_task(me, k))
          order by one.place), '[]')
        from in_tab one join public.tasks k on k.id = one.id
        where one.place > 50 * (greatest(page, 1) - 1) and one.place <= 50 * greatest(page, 1)),
      'time_today', (select coalesce(jsonb_agg(jsonb_build_object('id', d.entry_id, 'code', t.code,
          'title', case when exists (select from app.task_ids_seen_by(me.id, t.id)) then t.title end,
          'started_at', d.from_at, 'ended_at', case when not d.is_open then d.to_at end, 'minutes', d.minutes)
          order by d.from_at), '[]')
        from app.task_time_on(me.id, today) d join public.tasks t on t.id = d.task_id),
      'projects', (select coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name)
          order by app.code_order(p.code) collate "C"), '[]')
        from (select p.code, p.name from public.projects p where p.id in (select t.project_id from tasks t where t.is_mine)
          order by app.code_order(p.code) collate "C" limit 50) p)));
end $$;

-------------------------------------------------------------------------------------------------------- who may run what

grant execute on function public.my_timer(), public.timer_start(uuid), public.timer_pause(uuid), public.timer_resume(uuid),
  public.timer_stop(uuid), public.timer_seen(uuid), public.timer_edit(uuid, int, text), public.idle_pause_save(text, uuid, text)
  to authenticated;
