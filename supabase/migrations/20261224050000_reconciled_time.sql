-- M25: Estimated vs actual (S33), Untagged time (S31), Timesheets (S29) and the Daily report (S30).

alter table public.entities
  add column self_report_on boolean not null default true,
  add column day_report_on boolean not null default true,
  add column over_estimate_percent int not null default 10 check (over_estimate_percent between 0 and 100);
comment on column public.entities.self_report_on is 'People write what they finished and what blocks them.';
comment on column public.entities.day_report_on is 'People write what they finished and what they plan for tomorrow.';
comment on column public.entities.over_estimate_percent is 'The reporting manager hears of a task that took this much more than its estimate.';

alter table public.timer_entries add column confirmed_by uuid,
  add foreign key (entity_id, confirmed_by) references public.users (entity_id, id);
comment on column public.timer_entries.confirmed_by is 'Who said that this time without a timer belongs to the task.';
create index timer_entries_confirmed_by on public.timer_entries (entity_id, confirmed_by);

alter table public.alerts drop constraint alerts_type_check;
alter table public.alerts add constraint alerts_type_check
  check (type in ('tamper', 'unmatched_account', 'seat_waiting', 'uninstall', 'over_break', 'over_estimate'));

create table public.timesheets (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  person_id uuid not null,
  week_start date not null check (extract(isodow from week_start) = 1),
  state text not null default 'draft' check (state in ('draft', 'submitted', 'approved', 'returned')),
  with_activity boolean not null default false,
  submitted_at timestamptz,
  approver_id uuid,
  decided_at timestamptz,
  note text check (char_length(note) between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (state = 'draft' or submitted_at is not null),
  check ((state in ('approved', 'returned')) = (approver_id is not null and decided_at is not null)),
  check ((state = 'returned') = (note is not null)),
  check (approver_id <> person_id),
  unique (entity_id, id),
  unique (entity_id, person_id, week_start),
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, approver_id) references public.users (entity_id, id)
);
comment on table public.timesheets is 'One week of one person, from Monday. No row means that they haven''t touched it.';
comment on column public.timesheets.with_activity is 'Whether it was filled from the PC too when it was submitted.';
comment on column public.timesheets.approver_id is 'Who approved or returned it.';
comment on column public.timesheets.note is 'Why it was returned.';
create index timesheets_week on public.timesheets (entity_id, week_start, state);
create index timesheets_waiting on public.timesheets (entity_id, person_id) where state = 'submitted';
create index timesheets_approver on public.timesheets (entity_id, approver_id);
create trigger touch before update on public.timesheets for each row execute function app.touch();

create table public.timesheet_lines (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  timesheet_id uuid not null,
  day date not null,
  typed_min int check (typed_min between 0 and 1440),
  typed_as text check (typed_as in ('added', 'confirmed')),
  words text check (char_length(words) between 1 and 200),
  activity_min int check (activity_min >= 0),
  task_min int check (task_min >= 0),
  confirmed_min int check (confirmed_min between 0 and 1440),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((typed_min is null) = (typed_as is null)),
  unique (entity_id, timesheet_id, day),
  foreign key (entity_id, timesheet_id) references public.timesheets (entity_id, id) on delete cascade
);
comment on table public.timesheet_lines is 'What the person typed for a day, and from when they submit it all that the day had.';
comment on column public.timesheet_lines.typed_as is 'added: on top of the task timers. confirmed: in place of what was measured.';
create trigger touch before update on public.timesheet_lines for each row execute function app.touch();

create table public.self_reports (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  person_id uuid not null,
  day date not null,
  finished text check (char_length(finished) between 1 and 2000),
  blocked text check (char_length(blocked) between 1 and 2000),
  plan text check (char_length(plan) between 1 and 2000),
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(finished, blocked, plan) > 0),
  unique (entity_id, person_id, day),
  foreign key (entity_id, person_id) references public.users (entity_id, id)
);
comment on table public.self_reports is 'What a person wrote about their day.';
create index self_reports_day on public.self_reports (entity_id, day);
create trigger touch before update on public.self_reports for each row execute function app.touch();

alter table public.timesheets enable row level security;
alter table public.timesheet_lines enable row level security;
alter table public.self_reports enable row level security;
create policy timesheets_read on public.timesheets for select to authenticated
  using (entity_id = (select app.my_entity_id()) and person_id = any ((select app.my_person_ids())::uuid[]));
create policy timesheet_lines_read on public.timesheet_lines for select to authenticated
  using (entity_id = (select app.my_entity_id()) and timesheet_id in (select s.id from public.timesheets s
    where s.person_id = any ((select app.my_person_ids())::uuid[])));
create policy self_reports_read on public.self_reports for select to authenticated
  using (entity_id = (select app.my_entity_id()) and person_id = any ((select app.my_person_ids())::uuid[]));
grant select on public.timesheets, public.self_reports to authenticated;
-- Without what was measured. Only timesheet_page tells that, to those who may see it.
grant select (id, entity_id, timesheet_id, day, typed_min, typed_as, words, task_min, confirmed_min, created_at, updated_at)
  on public.timesheet_lines to authenticated;

-- What someone in Background mode, or who isn't monitored, never hears of: anything measured on a PC.
create function app.sees_own_activity(person public.users) returns boolean
language sql stable set search_path = '' as $$
  select person.is_monitored and app.mode_of(person.id) = 'interactive';
$$;

--------------------------------------------------------------------------------------------------- estimates (S33)

-- Tasks whose time changed without a timer running. The job looks at them once.
create table app.estimates_to_look_at (
  id bigint generated always as identity primary key,
  task_id uuid not null
);
-- The estimate about which the reporting manager was told. A changed one can be passed again.
create table app.estimates_told (
  task_id uuid primary key references public.tasks (id) on delete cascade,
  estimate_min int not null,
  told_at timestamptz not null default now()
);

create function app.look_at_estimate() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into app.estimates_to_look_at (task_id) values (new.task_id);
  return null;
end $$;
create trigger look_at_estimate after insert on public.timer_entries
  for each row when (new.state = 'stopped') execute function app.look_at_estimate();
create trigger look_at_estimate_again after update of state, edited_by, edit_reason on public.timer_entries
  for each row when (new.state = 'stopped') execute function app.look_at_estimate();

-- A task can also pass its estimate because that became smaller.
create function app.look_at_new_estimate() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into app.estimates_to_look_at (task_id) values (new.id);
  return null;
end $$;
create trigger look_at_estimate after update of estimate_min on public.tasks
  for each row when (new.estimate_min > 0 and new.estimate_min is distinct from old.estimate_min)
  execute function app.look_at_new_estimate();

create function app.task_minutes(task public.tasks) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(sum(greatest(0, extract(epoch from coalesce(s.to_at, app.clock()) - s.from_at))), 0) / 60
  from public.timer_entries e
  join public.timer_segments s on s.entity_id = e.entity_id and s.timer_entry_id = e.id and s.kind = 'work'
  where e.entity_id = task.entity_id and e.task_id = task.id;
$$;

-- Who hears about a person's work: their reporting manager, or the Admins when there is none (03-screens.md section 18, P7).
create function app.told_about(person public.users) returns setof uuid
language sql stable set search_path = '' as $$
  with manager as (select u.id from public.users u where u.id = person.reporting_manager_id and u.status = 'active')
  select id from manager
  union all
  select l.person_id from app.leaders(person.entity_id) l
    where not exists (select from manager) and l.base in ('super_admin', 'admin') and l.person_id <> person.id;
$$;

create function app.tell_over_estimate(task public.tasks) returns void
language plpgsql set search_path = '' as $$
declare
  percent constant int := (select e.over_estimate_percent from public.entities e where e.id = task.entity_id);
  person public.users;
  reader uuid;
  sees boolean;
begin
  if task.estimate_min is null or task.estimate_min = 0
    or exists (select from app.estimates_told o where o.task_id = task.id and o.estimate_min = task.estimate_min)
    or app.task_minutes(task) * 100 < task.estimate_min * (100 + percent) then
    return;
  end if;
  insert into app.estimates_told (task_id, estimate_min) values (task.id, task.estimate_min)
    on conflict (task_id) do update set estimate_min = excluded.estimate_min, told_at = excluded.told_at;
  -- A task without an assignee is about whoever worked on it last.
  select u.* into person from public.users u where u.id = coalesce(task.assignee_id,
    (select e.person_id from public.timer_entries e where e.entity_id = task.entity_id and e.task_id = task.id
      order by e.started_at desc limit 1));
  insert into public.alerts (entity_id, person_id, type, fired_at, detail, delivery)
    values (task.entity_id, person.id, 'over_estimate', now(),
      jsonb_build_object('task_id', task.id, 'estimate_min', task.estimate_min), 'digest');
  for reader in select app.told_about(person) loop
    -- Hearing about it opens nothing.
    sees := exists (select from app.task_ids_seen_by(reader, task.id));
    perform app.notify(reader, 'task_over_estimate', jsonb_build_object('code', task.code,
      'title', case when sees then task.title end, 'estimate_min', task.estimate_min, 'percent', percent),
      case when sees then '/task-' || task.code else '/work-estimates' end);
  end loop;
end $$;

create function app.job_estimates() returns text
language plpgsql set search_path = '' as $$
declare
  task public.tasks;
  problem text;
begin
  for task in
    with changed as (delete from app.estimates_to_look_at l where l.id in (
      select n.id from app.estimates_to_look_at n order by n.id limit 1000 for update skip locked) returning l.task_id)
    select t.* from public.tasks t where t.archived_at is null and t.estimate_min > 0 and t.id in (
      select c.task_id from changed c
      union
      select e.task_id from public.timer_entries e where e.state = 'running')
  loop
    begin
      perform app.tell_over_estimate(task);
    exception when others then
      problem := sqlstate || ' ' || left(sqlerrm, 150);
      insert into app.estimates_to_look_at (task_id) values (task.id);
    end;
  end loop;
  return problem;
end $$;
insert into app.jobs (name) values ('estimates');

create function public.estimates_page(page int, per_page int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  readable constant uuid[] := app.my_person_ids();
  size constant int := least(greatest(per_page, 1), 1000);
begin
  return (
    with seen as (select app.task_ids_seen_by(me.id) as id),
    times as (
      select e.task_id, round(sum(greatest(0, extract(epoch from coalesce(s.to_at, app.clock()) - s.from_at))) / 60)::int as actual
      from public.timer_entries e
      join public.timer_segments s on s.entity_id = e.entity_id and s.timer_entry_id = e.id and s.kind = 'work'
      where e.entity_id = me.entity_id and e.person_id = any (readable)
      group by e.task_id
    ),
    lines as materialized (
      select t.id, t.code, t.title, t.project_id, t.estimate_min, x.actual, app.full_name(u) as assignee,
        row_number() over (order by x.actual::numeric / nullif(t.estimate_min, 0) desc nulls last, x.actual desc, t.id) as place
      from times x join public.tasks t on t.id = x.task_id
      left join public.users u on u.id = t.assignee_id
      where x.actual > 0 and t.archived_at is null and t.id in (select s.id from seen s)
        -- The hours of a task are those of its assignee's managers to see.
        and (t.assignee_id is null or t.assignee_id = any (readable))
    )
    select jsonb_build_object('over_percent', (select e.over_estimate_percent from public.entities e where e.id = me.entity_id),
      'found', (select count(*) from lines),
      'tasks', (select coalesce(jsonb_agg(jsonb_build_object('code', l.code, 'title', l.title, 'assignee', l.assignee,
          'estimate_min', l.estimate_min, 'actual_min', l.actual) order by l.place), '[]')
        from lines l where l.place > (greatest(page, 1) - 1) * size and l.place <= greatest(page, 1) * size),
      -- Only tasks with an estimate can be compared.
      'projects', (select coalesce(jsonb_agg(g.line order by g.ratio desc nulls last, g.code), '[]') from (
          select p.code, sum(l.actual) filter (where l.estimate_min > 0)::numeric / sum(l.estimate_min) as ratio,
            jsonb_build_object('code', p.code, 'name', p.name, 'tasks', count(*) filter (where l.estimate_min > 0),
              'without', count(*) filter (where coalesce(l.estimate_min, 0) = 0),
              'estimate_min', sum(l.estimate_min), 'actual_min', sum(l.actual) filter (where l.estimate_min > 0)) as line
          from lines l join public.projects p on p.id = l.project_id
          where p.archived_at is null group by p.id, p.code, p.name) g)));
end $$;

------------------------------------------------------------------------------------------------- untagged time (S31)

-- The minutes in which a person worked without a task timer.
create function app.untagged_in(person public.users, during tstzrange) returns tstzmultirange
language sql stable set search_path = '' as $$
  with timed as (
    select coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, 'infinity'))), '{}') as times
    from public.timer_entries e
    join public.timer_segments s on s.entity_id = e.entity_id and s.timer_entry_id = e.id and s.kind in ('work', 'idle')
    where e.entity_id = person.entity_id and e.person_id = person.id
      and e.started_at < upper(during) and coalesce(e.ended_at, 'infinity') > lower(during)
  )
  select coalesce(range_agg(tstzrange(m.minute_at, m.minute_at + interval '1 minute')), '{}')
  from app.minutes_of(person.entity_id, person.id, null, during) m, timed
  where m.state = 'active' and not timed.times && tstzrange(m.minute_at, m.minute_at + interval '1 minute');
$$;

-- What of that day has no task, in pieces of 5 minutes and more, and the task that over half of the apps belong to.
create function app.untagged_on(person public.users, on_day date) returns table (from_at timestamptz, to_at timestamptz,
  minutes int, apps jsonb, guess uuid)
language plpgsql stable set search_path = '' as $$
declare
  hours constant tstzrange := app.hours_of(person.id, null, on_day);
begin
  return query
    with pieces as (
      select p.times, lower(p.times) as begins, upper(p.times) as ends,
        lower(p.times) - lag(upper(p.times)) over (order by p.times) as away
      from unnest(app.untagged_in(person, hours)) p (times)
    ),
    joined as (
      select p.*, count(*) filter (where p.away >= interval '5 minutes') over (order by p.begins) as turn from pieces p
    ),
    blocks as materialized (
      select min(j.begins) as begins, max(j.ends) as ends, range_agg(j.times) as times, app.minutes_in(range_agg(j.times)) as lasts
      from joined j group by j.turn having app.minutes_in(range_agg(j.times)) >= 5
    ),
    used as materialized (
      select b.begins, a.kind, a.name, a.detail, sum(a.seconds) as seconds
      from app.apps_of(person.entity_id, person.id, null, hours) a join blocks b on b.times @> a.minute_at
      group by 1, 2, 3, 4
    ),
    named as (
      select u.begins, u.kind, u.name, sum(u.seconds) as seconds,
        (array_agg(u.detail order by u.seconds desc, u.detail))[1] as detail
      from used u group by 1, 2, 3
    ),
    fits as (
      select t.id, app.expected_on(t) as names, (select max(e.started_at) from public.timer_entries e
          where e.entity_id = t.entity_id and e.task_id = t.id and e.person_id = person.id) as last_at
      from public.tasks t left join public.projects p on p.id = t.project_id
      where t.entity_id = person.entity_id and t.assignee_id = person.id and t.status <> 'done'
        and t.archived_at is null and p.archived_at is null
    ),
    matches as (
      select n.begins, f.id, f.last_at,
        sum(n.seconds) filter (where app.is_expected(f.names, n.kind, n.name)) / sum(n.seconds) as share
      from named n cross join fits f where f.names <> '{}' group by 1, 2, 3
    )
    select b.begins, b.ends, b.lasts,
      (select coalesce(jsonb_agg(jsonb_build_object('name', top.name, 'detail', top.detail) order by top.seconds desc, top.name), '[]')
        from (select n.name, n.seconds, case when n.kind = 'app' then n.detail end as detail from named n
          where n.begins = b.begins order by n.seconds desc, n.name limit 2) top),
      (select m.id from matches m where m.begins = b.begins and m.share > 0.5
        order by m.share desc, m.last_at desc nulls last, m.id limit 1)
    from blocks b order by b.begins;
end $$;

-- Whose untagged time I may see: my own, and that of the people I monitor. Never of someone in Background mode, whose
-- time comes from their timers and from what they type.
create function app.whose_untagged(me public.users) returns setof public.users
language sql stable set search_path = '' as $$
  select u.* from public.users u
  where u.entity_id = me.entity_id and u.is_monitored and app.mode_of(u.id) = 'interactive'
    and (app.work_person(u.id)).id is not null
    and (u.id = me.id or (select app.can('monitoring.view')) and u.id = any ((select app.my_person_ids())::uuid[]));
$$;

create function public.untagged_page(on_day date, page int, per_page int default 20) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  only_own constant boolean := not app.can('monitoring.view');
  tags_others constant boolean := app.can('timesheets.decide');
  tags_own constant boolean := (app.role_of(me.id)).base <> 'view_only';
  size constant int := least(greatest(per_page, 1), 100);
begin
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

create function app.person_to_tag(me public.users, person uuid) returns public.users
language plpgsql stable set search_path = '' as $$
declare
  readable constant uuid[] := app.my_person_ids();
  whose public.users;
begin
  select u.* into whose from public.users u where u.id = person and u.entity_id = me.entity_id and u.id = any (readable);
  if whose.id is null then
    raise exception 'not_found';
  elsif not app.sees_own_activity(whose) or (app.work_person(whose.id)).id is null
    or (case when whose.id = me.id then (app.role_of(me.id)).base = 'view_only'
      else not (app.can('monitoring.view') and app.can('timesheets.decide')) end) then
    raise exception 'not_yours';
  end if;
  return whose;
end $$;

create function public.tasks_to_tag(person_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  whose constant public.users := app.person_to_tag(me, tasks_to_tag.person_id);
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title) order by t.place), '[]') from (
      select t.id, t.code, t.title, row_number() over (order by (t.status = 'done'), app.code_order(t.code)) as place
      from public.tasks t left join public.projects p on p.id = t.project_id
      where t.entity_id = me.entity_id and t.assignee_id = whose.id and t.archived_at is null and p.archived_at is null
        and (t.status <> 'done' or t.updated_at > now() - interval '30 days')
        and t.id in (select app.task_ids_seen_by(me.id))
      order by place limit 200) t);
end $$;

create function public.untagged_confirm(person_id uuid, from_at timestamptz, to_at timestamptz, task_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  whose constant public.users := app.person_to_tag(me, untagged_confirm.person_id);
  task public.tasks;
  times tstzmultirange;
  entry uuid;
begin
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

-- M23's, where confirmed time and a timer inside it could have grown into each other.
create or replace function public.timer_edit(timer_id uuid, minutes int, reason text) returns void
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
    where e.id = timer_id and e.entity_id = me.entity_id and e.person_id = any (readable);
  -- As everywhere: first the person's timer, then what was recorded.
  perform pg_advisory_xact_lock(hashtextextended('timer ' || entry.person_id, 0));
  select e.* into entry from public.timer_entries e where e.id = entry.id for no key update;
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
    -- Confirmed time (M25) can lie around a timer, so the other times are compared, not only the later ones.
    elsif exists (select from public.timer_entries e
      join public.timer_segments s on s.entity_id = e.entity_id and s.timer_entry_id = e.id and s.kind in ('work', 'idle')
      where e.entity_id = me.entity_id and e.person_id = entry.person_id and e.id <> entry.id
        and e.started_at < ends and coalesce(e.ended_at, 'infinity') > entry.ended_at
        and s.from_at < ends and coalesce(s.to_at, 'infinity') > entry.ended_at) then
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

---------------------------------------------------------------------------------------------------- timesheets (S29)

create function app.this_week(me public.users) returns date
language sql stable set search_path = '' as $$ select date_trunc('week', app.my_day(me))::date; $$;

-- Whose timesheets I approve, by the approver set on their role (app.approvers_for says it for one person). goes_to: it is
-- sent to me. Otherwise I stand in while the approver is away, for the people I see.
create function app.approves_for(me public.users) returns table (person_id uuid, goes_to boolean)
language sql stable set search_path = '' as $$
  with leaders as materialized (select * from app.leaders(me.entity_id)),
  -- Without a Work login or the right nobody can open a timesheet, so it goes to the others.
  able as materialized (select l.* from leaders l
    where (app.work_person(l.person_id)).id is not null and app.role_may(app.role_of(l.person_id), 'timesheets.decide')),
  i as (select * from able l where l.person_id = me.id),
  asks as (
    select u.id, s.kind, case s.kind when 'reporting_manager' then u.reporting_manager_id when 'person' then s.person_id end as chosen,
      s.person_role_id
    from public.users u join public.approver_settings s on s.entity_id = u.entity_id and s.role_id = u.role_id
    where u.entity_id = me.entity_id and u.id <> me.id
  )
  select a.id, a.chosen is null or a.chosen = me.id or a.chosen = a.id or not exists (select from able l where l.person_id = a.chosen)
  from asks a cross join i left join public.users c on c.id = a.chosen left join leaders cl on cl.person_id = a.chosen
  where i.base = a.kind or i.role_id = case a.kind when 'reporting_manager' then c.role_id
    when 'person' then coalesce(cl.role_id, a.person_role_id) end;
$$;

-- Who can approve the timesheets of a person, and to whom they are sent. Nobody when no one may.
create function app.sheet_approvers(person public.users) returns table (approver_id uuid, goes_to boolean)
language plpgsql stable set search_path = '' as $$
begin
  return query
    with able as (
      select a.approver_id, a.goes_to from app.approvers_for(person.id) a
      where (app.work_person(a.approver_id)).id is not null and app.role_may(app.role_of(a.approver_id), 'timesheets.decide')
    )
    select a.approver_id, a.goes_to or not exists (select from able b where b.goes_to) from able a;
exception when raise_exception then
  -- No approver is set for the role.
  return;
end $$;

create function app.approver_names(person public.users) returns text[]
language sql stable set search_path = '' as $$
  select array(select app.full_name(u) from app.sheet_approvers(person) a join public.users u on u.id = a.approver_id
    where a.goes_to order by 1);
$$;

-- Whether a person fills timesheets at all.
create function app.has_timesheet(person public.users) returns boolean
language sql stable set search_path = '' as $$
  select (app.work_person(person.id)).id is not null and (app.role_of(person.id)).base not in ('super_admin', 'view_only');
$$;

-- The seven days of a week. Until it is submitted they are worked out anew each time. `measured`: whether the reader may
-- hear what the PC measured.
create function app.sheet_days(person public.users, sheet public.timesheets, week date, measured boolean) returns table (day date, activity_min int,
  task_min int, added_min int, confirmed_min int, words text, is_typed boolean)
language plpgsql stable set search_path = '' as $$
declare
  with_activity constant boolean := measured and app.sees_own_activity(person);
begin
  if sheet.state in ('submitted', 'approved') then
    return query
      select l.day, case when measured then l.activity_min end, l.task_min, case when l.typed_as = 'added' then l.typed_min else 0 end, l.confirmed_min,
        l.words, l.typed_min is not null
      from public.timesheet_lines l where l.entity_id = sheet.entity_id and l.timesheet_id = sheet.id order by l.day;
    return;
  end if;
  return query
    select d.day, d.activity, d.task, case when l.typed_as = 'added' then l.typed_min else 0 end,
      least(1440, case when l.typed_as = 'confirmed' then l.typed_min
        else greatest(d.task, coalesce(d.activity, 0)) + coalesce(l.typed_min, 0) end),
      l.words, l.typed_min is not null
    from (
      select week + n as day,
        case when with_activity then (select s.worked_min from public.daily_summaries s
          where s.entity_id = person.entity_id and s.person_id = person.id and s.day = week + n and s.state <> 'no_data') end as activity,
        (select coalesce(sum(t.minutes), 0)::int from app.task_time_on(person.id, week + n) t) as task
      from generate_series(0, 6) n) d
    left join public.timesheet_lines l on l.entity_id = sheet.entity_id and l.timesheet_id = sheet.id and l.day = d.day
    order by d.day;
end $$;

create function app.need_week(me public.users, week date) returns void
language sql stable set search_path = '' as $$
  select app.need(week = date_trunc('week', week)::date and week <= app.this_week(me) and week > app.my_day(me) - 400, 'week');
$$;

-- Whether the working days of a week have all come.
create function app.week_is_done(week date, today date) returns boolean
language sql immutable set search_path = '' as $$ select today >= week + 4; $$;

-- My timesheet, or the one of a person I see. Someone who approves for a person they don't see reads what was sent to them.
-- What was measured is for those who may see it: the person in Interactive mode, and whoever monitors them.
create function public.timesheet_page(week date, person_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  readable constant uuid[] := app.my_person_ids();
  is_mine constant boolean := coalesce(timesheet_page.person_id, me.id) = me.id;
  whose public.users;
  sheet public.timesheets;
  sees boolean;
  measured boolean;
begin
  perform app.need_week(me, week);
  select u.* into whose from public.users u where u.id = coalesce(timesheet_page.person_id, me.id) and u.entity_id = me.entity_id;
  sees := whose.id = any (readable);
  select s.* into sheet from public.timesheets s
    where s.entity_id = me.entity_id and s.person_id = whose.id and s.week_start = week;
  if not sees and not (coalesce(sheet.state in ('submitted', 'approved'), false) and app.can('timesheets.decide')
    and exists (select from app.approves_for(me) a where a.person_id = whose.id and a.goes_to)) then
    raise exception 'not_found';
  end if;
  measured := case when is_mine then app.sees_own_activity(whose) else sees and app.can('monitoring.view') end;
  if sheet.id is null and not app.has_timesheet(whose) then
    if is_mine then
      return null;
    end if;
    raise exception 'not_found';
  end if;
  return jsonb_build_object('id', sheet.id, 'week', week, 'who', app.full_name(whose), 'state', coalesce(sheet.state, 'draft'), 'note', sheet.note,
    'with_activity', measured
      and case when sheet.state in ('submitted', 'approved') then sheet.with_activity else app.sees_own_activity(whose) end,
    'may_change', is_mine and coalesce(sheet.state, 'draft') in ('draft', 'returned'),
    'may_decide', coalesce(sheet.state = 'submitted' and app.can('timesheets.decide') and sheet.id = any (app.sheets_waiting(me)), false),
    'decided_by', (select app.full_name(u) from public.users u where u.id = sheet.approver_id),
    'approvers', to_jsonb(app.approver_names(whose)),
    'days', (select jsonb_agg(jsonb_build_object('day', d.day, 'activity_min', d.activity_min, 'task_min', d.task_min,
      'added_min', d.added_min, 'confirmed_min', d.confirmed_min, 'note', d.words, 'is_typed', d.is_typed) order by d.day)
      from app.sheet_days(whose, sheet, week, measured) d));
end $$;

-- My own timesheet of a week, to change it.
create function app.sheet_to_change(me public.users, week date) returns public.timesheets
language plpgsql volatile set search_path = '' as $$
declare
  sheet public.timesheets;
begin
  if not app.has_timesheet(me) then
    raise exception 'not_yours';
  end if;
  insert into public.timesheets (entity_id, person_id, week_start) values (me.entity_id, me.id, week)
    on conflict (entity_id, person_id, week_start) do nothing;
  select s.* into sheet from public.timesheets s
    where s.entity_id = me.entity_id and s.person_id = me.id and s.week_start = week for no key update;
  if sheet.state in ('submitted', 'approved') then
    raise exception 'submitted_already';
  end if;
  return sheet;
end $$;

-- What I say about a day: the time to add to my timers, or, where the PC measured it, the time to confirm. Nothing takes it back.
create function public.timesheet_day_save(day date, minutes int, note text) returns void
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

-- Sends the week to its approver. The answer is how many working days have nothing: with two or more it isn't sent.
create function public.timesheet_submit(week date) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  sheet public.timesheets;
  empty_days int;
  reader uuid;
begin
  perform app.need_week(me, week);
  if not app.week_is_done(week, app.my_day(me)) then
    raise exception 'not_over';
  end if;
  sheet := app.sheet_to_change(me, week);
  empty_days := (select count(*) from app.sheet_days(me, sheet, week, true) d
    where d.day < week + 5 and d.confirmed_min = 0 and not d.is_typed);
  if empty_days >= 2 then
    return empty_days;
  elsif not exists (select from app.sheet_approvers(me)) then
    raise exception 'no_approver';
  end if;
  insert into public.timesheet_lines as l (entity_id, timesheet_id, day, activity_min, task_min, confirmed_min)
    select me.entity_id, sheet.id, d.day, d.activity_min, d.task_min, d.confirmed_min from app.sheet_days(me, sheet, week, true) d
    on conflict (entity_id, timesheet_id, day) do update
      set activity_min = excluded.activity_min, task_min = excluded.task_min, confirmed_min = excluded.confirmed_min;
  update public.timesheets s set state = 'submitted', submitted_at = now(), with_activity = app.sees_own_activity(me),
    approver_id = null, decided_at = null, note = null where s.id = sheet.id;
  for reader in select a.approver_id from app.sheet_approvers(me) a where a.goes_to loop
    perform app.notify(reader, 'timesheet_waiting', jsonb_build_object('who', app.full_name(me), 'week', week),
      '/work-timesheets?week=' || week);
  end loop;
  perform app.write_audit(me.entity_id, me.id, 'Timesheet submitted', 'timesheet', sheet.id, null, null, 'Week from ' || week);
  return 0;
end $$;

-- Approves or returns timesheets. The answer is how many. One that somebody else decided about meanwhile stays as it is.
create function public.timesheet_decide(sheets uuid[], approve boolean, note text default '') returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  readable constant uuid[] := app.my_person_ids();
  said constant text := app.typed('note', note, case when approve then 0 else 1 end, 500);
  decided int := 0;
  one record;
begin
  perform app.need(approve is not null and cardinality(sheets) between 1 and 1000, 'sheets');
  for one in
    select s.*, app.full_name(u) as who, a.goes_to from public.timesheets s join public.users u on u.id = s.person_id
    left join app.approves_for(me) a on a.person_id = s.person_id
    where s.entity_id = me.entity_id and s.id = any (sheets) order by s.id for no key update of s
  loop
    if not (one.person_id = any (readable) or coalesce(one.goes_to, false)) then
      raise exception 'not_found';
    elsif one.goes_to is null or not app.can('timesheets.decide') then
      raise exception 'not_yours';
    end if;
    continue when one.state <> 'submitted';
    update public.timesheets s set state = case when approve then 'approved' else 'returned' end, approver_id = me.id,
      decided_at = now(), note = case when not approve then said end where s.id = one.id;
    perform app.notify(one.person_id, 'timesheet_decided', jsonb_build_object('week', one.week_start,
      'state', case when approve then 'approved' else 'returned' end, 'note', case when not approve then said end),
      '/work-timesheets?week=' || one.week_start || '&tab=mine');
    perform app.write_audit(me.entity_id, me.id, case when approve then 'Timesheet approved' else 'Timesheet rejected' end,
      'timesheet', one.id, null, null, one.who || ', week from ' || one.week_start);
    decided := decided + 1;
  end loop;
  if decided = 0 then
    raise exception 'changed';
  end if;
  return decided;
end $$;

-- The timesheets that wait for me, in every week that can still be opened.
create function app.sheets_waiting(me public.users) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select s.id from public.timesheets s join app.approves_for(me) a on a.person_id = s.person_id
    where s.entity_id = me.entity_id and s.state = 'submitted' and s.week_start > app.my_day(me) - 390
      and (a.goes_to or s.person_id = any ((select app.my_person_ids())::uuid[])));
$$;

create function public.timesheets_page(week date, page int, per_page int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  readable constant uuid[] := app.my_person_ids();
  decides constant boolean := app.can('timesheets.decide');
  measures constant boolean := app.can('monitoring.view');
  waiting uuid[] := '{}';
  elsewhere jsonb := '[]';
  size constant int := least(greatest(per_page, 1), 1000);
begin
  if (app.role_of(me.id)).base = 'employee' then
    raise exception 'not_yours';
  end if;
  perform app.need_week(me, week);
  if decides then
    waiting := app.sheets_waiting(me);
    elsewhere := (select coalesce(jsonb_agg(jsonb_build_object('week', w.week_start, 'waiting', w.sheets) order by w.week_start), '[]')
      from (select s.week_start, count(*) as sheets from public.timesheets s where s.id = any (waiting)
        and s.week_start <> timesheets_page.week group by s.week_start) w);
    waiting := array(select s.id from public.timesheets s where s.id = any (waiting) and s.week_start = timesheets_page.week);
  end if;
  return (
    with sent as (select a.person_id from app.approves_for(me) a where decides and a.goes_to),
    people as materialized (
      select u as person, s as sheet, row_number() over (order by not coalesce(s.id = any (waiting), false),
        array_position(array['submitted', 'returned', 'draft', 'approved'], coalesce(s.state, 'draft')), app.full_name(u), u.id) as place
      from public.users u
      left join public.timesheets s on s.entity_id = u.entity_id and s.person_id = u.id and s.week_start = week
      where u.entity_id = me.entity_id and u.id <> me.id and (u.id = any (readable)
          or s.state in ('submitted', 'approved') and u.id in (select n.person_id from sent n))
        and (s.id is not null or app.has_timesheet(u))
    )
    select jsonb_build_object('found', (select count(*) from people), 'waiting', cardinality(waiting), 'may_decide', decides,
      -- What "Approve all submitted" is about, on every page.
      'waiting_ids', to_jsonb(waiting),
      -- The menu counts every week.
      'elsewhere', elsewhere,
      'lines', coalesce(jsonb_agg(jsonb_build_object('id', (p.sheet).id, 'person_id', (p.person).id, 'who', app.full_name(p.person),
          'state', coalesce((p.sheet).state, 'draft'), 'note', (p.sheet).note,
          'hours', (select jsonb_agg(d.confirmed_min order by d.day) 
            from app.sheet_days(p.person, p.sheet, week, measures and (p.person).id = any (readable)) d),
          'approver', coalesce((select app.full_name(u) from public.users u where u.id = (p.sheet).approver_id),
            (select nullif(array_to_string(n[1:2], ', ') || case when cardinality(n) > 2 then ' +' || cardinality(n) - 2 else '' end, '')
              from app.approver_names(p.person) n)),
          'may_decide', coalesce((p.sheet).id = any (waiting), false)) order by p.place), '[]'))
    from people p where p.place > (greatest(page, 1) - 1) * size and p.place <= greatest(page, 1) * size);
end $$;

-------------------------------------------------------------------------------------------------- daily report (S30)

create function app.need_reports(me public.users) returns public.entities
language plpgsql stable set search_path = '' as $$
declare
  company public.entities;
begin
  select e.* into company from public.entities e where e.id = me.entity_id;
  if not company.self_report_on and not company.day_report_on then
    raise exception 'switched_off';
  end if;
  return company;
end $$;

-- on_day: the day that the form was opened for, which may have ended a moment ago.
create function public.self_report_save(finished text, blocked text, plan text, on_day date default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  company constant public.entities := app.need_reports(me);
  did constant text := app.typed('finished', finished, 0, 2000);
  waits constant text := case when company.self_report_on then app.typed('blocked', blocked, 0, 2000) end;
  next_up constant text := case when company.day_report_on then app.typed('plan', plan, 0, 2000) end;
  today constant date := app.day_of(me.id, null, now());
  report uuid;
begin
  perform app.need(coalesce(on_day, today) between today - 1 and today, 'day');
  if (app.role_of(me.id)).base = 'view_only' then
    raise exception 'not_yours';
  elsif num_nonnulls(did, waits, next_up) = 0 then
    raise exception 'empty';
  end if;
  insert into public.self_reports as r (entity_id, person_id, day, finished, blocked, plan)
    values (me.entity_id, me.id, coalesce(on_day, today), did, waits, next_up)
    on conflict (entity_id, person_id, day) do update set finished = excluded.finished,
      -- A box that is switched off by now isn't asked, and keeps what it had.
      blocked = case when company.self_report_on then excluded.blocked else r.blocked end,
      plan = case when company.day_report_on then excluded.plan else r.plan end, submitted_at = now()
    returning r.id into report;
  -- That they wrote one. What they wrote is for their managers, not for everyone who reads the audit trail.
  perform app.write_audit(me.entity_id, me.id, 'Daily report sent', 'self_report', report, null, null);
end $$;

create function app.report_line(r public.self_reports) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('day', r.day, 'at', r.submitted_at, 'finished', r.finished, 'blocked', r.blocked, 'plan', r.plan);
$$;

-- Today's report of the person, their last ones, and for managers those of their people on a day.
create function public.reports_page(on_day date, page int default 1, per_page int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  company constant public.entities := app.need_reports(me);
  readable constant uuid[] := app.my_person_ids();
  is_employee constant boolean := (app.role_of(me.id)).base = 'employee';
  today constant date := app.day_of(me.id, null, now());
  size constant int := least(greatest(per_page, 1), 200);
begin
  return jsonb_build_object('self', company.self_report_on, 'day', company.day_report_on, 'today', today,
    'may_write', (app.role_of(me.id)).base <> 'view_only', 'has_manager', me.reporting_manager_id is not null,
    'mine', (select app.report_line(r) from public.self_reports r
      where r.entity_id = me.entity_id and r.person_id = me.id and r.day = today),
    'past', (select coalesce(jsonb_agg(app.report_line(r) order by r.day desc), '[]') from (
      select * from public.self_reports r where r.entity_id = me.entity_id and r.person_id = me.id and r.day < today
      order by r.day desc limit 30) r))
    || case when is_employee then jsonb_build_object('team', null, 'found', 0) else (
      with people as materialized (
        select u.id, app.full_name(u) as who, r, row_number() over (order by r.id is null, app.full_name(u), u.id) as place
        from public.users u
        left join public.self_reports r on r.entity_id = u.entity_id and r.person_id = u.id and r.day = on_day
        where u.entity_id = me.entity_id and u.id = any (readable) and u.id <> me.id
          and (r.id is not null or (app.work_person(u.id)).id is not null and (app.role_of(u.id)).base <> 'view_only')
      )
      select jsonb_build_object('found', (select count(*) from people),
        'team', coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'who', p.who) || case when (p.r).id is null then '{}'
          else app.report_line(p.r) end order by p.place), '[]'))
      from people p where p.place > (greatest(page, 1) - 1) * size and p.place <= greatest(page, 1) * size) end;
end $$;

------------------------------------------------------------------------------------------------------- the menu (M20)

create or replace function public.work_menu() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.work_person(app.my_user_id());
begin
  if me.id is null then
    return null;
  end if;
  return app.work_menu() || jsonb_build_object(
    'flags', case when app.can('checks.view') then app.open_flags(me, app.my_day(me) - 1) end,
    'sheets', case when app.can('timesheets.decide') then cardinality(app.sheets_waiting(me)) end,
    'untagged', app.can('monitoring.view') or app.sees_own_activity(me),
    'reports', (select e.self_report_on or e.day_report_on from public.entities e where e.id = me.entity_id));
end $$;

grant execute on function public.estimates_page(int, int), public.untagged_page(date, int, int), public.tasks_to_tag(uuid),
  public.untagged_confirm(uuid, timestamptz, timestamptz, uuid), public.timesheet_page(date, uuid),
  public.timesheet_day_save(date, int, text), public.timesheet_submit(date), public.timesheet_decide(uuid[], boolean, text),
  public.timesheets_page(date, int, int), public.self_report_save(text, text, text, date), public.reports_page(date, int, int)
  to authenticated;

------------------------------------------------------------------------------------------ the time of a task (M23)

create or replace function app.time_of_task(me public.users, task public.tasks) returns jsonb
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
            'edited_by', (select app.full_name(u) from public.users u where u.id = m.edited_by),
            'confirmed_by', (select app.full_name(u) from public.users u where u.id = m.confirmed_by)) order by m.started_at), '[]')
          from mine m),
        -- Said on top of the page for two weeks. After that the list of times still says so.
        'stopped', (select jsonb_build_object('id', m.id, 'who', m.who, 'at', m.ended_at, 'hours', m.safety_hours,
            'minutes', m.minutes, 'is_mine', m.person_id = me.id)
          from mine m where m.stop_reason = 'safety' and m.edited_by is null and m.ended_at > now() - interval '14 days'
          order by m.ended_at desc limit 1))));
end $$;

--------------------------------------------------------------------------------------------- Company Defaults (M10's)

create or replace function public.company_defaults() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('company.view');
begin
  return (
    select jsonb_build_object('idle_after', e.idle_after_minutes, 'discard_idle', r.discard_idle,
      'rounding', r.rounding_minutes, 'reporting_chain', e.reporting_chain, 'private_limit', e.private_limit_minutes,
      'timer_pause', e.timer_idle_pause, 'timer_safety', e.timer_safety_hours, 'check_on', e.task_check_on,
      'check_long', e.check_long_minutes, 'check_short', e.check_short_minutes,
      'self_report', e.self_report_on, 'day_report', e.day_report_on)
    from public.entities e, app.time_rule(e.id, tstzrange(null, 'infinity')) r where e.id = me.entity_id);
end $$;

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
    if not was ? box then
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

create or replace function app.default_in_words(box text, value text) returns jsonb
language sql immutable set search_path = '' as $$
  select case box
    when 'idle_after' then jsonb_build_object('Idle after', value || ' min')
    when 'discard_idle' then jsonb_build_object('Discard idle time', case value when 'true' then 'On' else 'Off' end)
    when 'rounding' then jsonb_build_object('Time-clock rounding', case value when '0' then 'Off' else value || ' min' end)
    when 'reporting_chain' then jsonb_build_object('Manager sees', case value when 'whole' then 'Whole chain' else 'Direct reportees' end)
    when 'private_limit' then jsonb_build_object('Private time daily limit', value || ' min')
    when 'timer_pause' then jsonb_build_object('Pause task timers when the PC is idle', case value when 'true' then 'On' else 'Off' end)
    when 'timer_safety' then jsonb_build_object('Safety stop', value || case value when '1' then ' hour' else ' hours' end)
    when 'check_on' then jsonb_build_object('Task-vs-activity check', case value when 'true' then 'On' else 'Off' end)
    when 'check_long' then jsonb_build_object('Long limit', value || ' min')
    when 'check_short' then jsonb_build_object('Short limit', value || ' min')
    when 'self_report' then jsonb_build_object('Daily self-report', case value when 'true' then 'On' else 'Off' end)
    when 'day_report' then jsonb_build_object('End-of-day report', case value when 'true' then 'On' else 'Off' end)
  end;
$$;
