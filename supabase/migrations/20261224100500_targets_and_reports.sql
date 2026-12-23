-- M27: Targets (S08), Standard reports (S37, S38) and the Weekly scorecard (S40).
--
-- A report is worked out for a named person, never for "whoever is signed in", because a large one is made later, when
-- nobody is.

---------------------------------------------------------------------------------------------------------------- targets

create table public.targets (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  level text not null check (level in ('person', 'team', 'role')),
  person_id uuid,
  team_id uuid,
  job_title text check (job_title = trim(job_title) and char_length(job_title) between 1 and 120),
  worked_min int check (worked_min between 1 and 10080),
  productive_min int check (productive_min between 1 and 10080),
  task_words text check (char_length(task_words) between 1 and 120),
  task_count int check (task_count between 1 and 10000),
  task_kind text check (char_length(task_kind) between 1 and 60),
  task_day int check (task_day between 1 and 31),
  starts_on date not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((level = 'person') = (person_id is not null)),
  check ((level = 'team') = (team_id is not null)),
  check ((level = 'role') = (job_title is not null)),
  check (level <> 'role' or (worked_min is null and productive_min is null)),
  check (case when task_words is null then num_nonnulls(task_count, task_kind, task_day) = 0
    else num_nonnulls(task_count, task_day) = 1 end),
  unique (entity_id, id),
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, team_id) references public.teams (entity_id, id) on delete cascade,
  foreign key (entity_id, created_by) references public.users (entity_id, id)
);
comment on table public.targets is 'Each day with a change is a new row, and the last one counts. One with nothing in it says that the target was taken away.';
comment on column public.targets.job_title is 'A role on the work, such as Accountant: the designation in User Master, not the role that decides rights.';
comment on column public.targets.worked_min is 'A week.';
comment on column public.targets.task_words is 'As it was typed: "20 tasks a month", or "GST tasks by the 11th". The columns after it are what that says.';
comment on column public.targets.task_kind is 'Only tasks with this word in their title, or as their label or type.';
create unique index targets_person on public.targets (entity_id, person_id, starts_on) where level = 'person';
create unique index targets_team on public.targets (entity_id, team_id, starts_on) where level = 'team';
create unique index targets_role on public.targets (entity_id, lower(job_title), starts_on) where level = 'role';
create index targets_created_by on public.targets (entity_id, created_by);
create trigger touch before update on public.targets for each row execute function app.touch();

alter table public.targets enable row level security;
create policy targets_read on public.targets for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('monitoring.view')) and case level
    when 'person' then person_id = any ((select app.my_person_ids())::uuid[])
    when 'team' then team_id = any ((select app.my_team_ids())::uuid[])
    else (select app.sees_everyone()) end);
grant select on public.targets to authenticated;

-- What holds on a day: the last one that began by then. For the time before the first one, the first: a new target can be
-- compared with last week at once.
create function app.targets_on(customer uuid, on_day date) returns setof public.targets
language sql stable set search_path = '' as $$
  select distinct on (t.level, t.person_id, t.team_id, lower(t.job_title)) t.*
  from public.targets t where t.entity_id = customer
  order by t.level, t.person_id, t.team_id, lower(t.job_title), t.starts_on <= on_day desc,
    case when t.starts_on <= on_day then t.starts_on end desc, t.starts_on;
$$;

-- The hours expected of each of these people in a week: their own, or else the lowest of their teams'.
create function app.hours_expected(customer uuid, people uuid[], on_day date)
  returns table (person_id uuid, worked_min int, productive_min int, level text, source_id uuid)
language sql stable set search_path = '' as $$
  with here as materialized (select t.* from app.targets_on(customer, on_day) t where num_nonnulls(t.worked_min, t.productive_min) > 0),
  own as (select h.person_id, h.worked_min, h.productive_min from here h where h.level = 'person' and h.person_id = any (people)),
  of_teams as (
    select m.user_id as person_id, min(h.worked_min) as worked_min, min(h.productive_min) as productive_min,
      (array_agg(h.team_id order by h.worked_min, h.productive_min, h.team_id))[1] as team_id
    from here h join public.team_members m on m.entity_id = customer and m.team_id = h.team_id
    where h.level = 'team' and m.user_id = any (people) group by m.user_id
  )
  select coalesce(o.person_id, t.person_id), coalesce(o.worked_min, t.worked_min), coalesce(o.productive_min, t.productive_min),
    case when o.person_id is not null then 'person' else 'team' end, coalesce(o.person_id, t.team_id)
  from own o full join of_teams t on t.person_id = o.person_id;
$$;

-- A word of its own: "design" is in "Design a card" and not in "Redesigned".
create function app.has_word(words text, wanted text) returns boolean
language sql immutable set search_path = '' as $$
  select ' ' || regexp_replace(lower(words), '[^[:alnum:]]+', ' ', 'g') || ' '
    like '% ' || trim(regexp_replace(lower(wanted), '[^[:alnum:]]+', ' ', 'g')) || ' %';
$$;

-- How the task targets went in one month, for those whose people the reader sees all of: a part of a team would give a
-- wrong number. A task belongs to the month in which it is due, or without a day, in which it was finished.
create function app.goals_in(customer uuid, seen uuid[], month date, today date)
  returns table (target_id uuid, level text, source_id uuid, who text, words text, members uuid[], on_time int, late int, missed int, status text)
language plpgsql stable set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
#variable_conflict use_column
declare
  first constant date := date_trunc('month', month);
  next constant date := first + interval '1 month';
  is_over constant boolean := next <= today;
  -- How much of the month is over, today included.
  part constant numeric := least(1, greatest(0, (today - first + 1)::numeric / (next - first)));
begin
  return query
  with held as materialized (
    select t.* from app.targets_on(customer, least(next - 1, today)) t where t.task_words is not null
  ),
  -- Whoever left counts in the months that are over, so that these don't change.
  members as materialized (
    select m.goal, m.person_id, m.is_gone, m.name from (
      select h.id as goal, u.id as person_id, u.status = 'deactivated' as is_gone, app.full_name(u) as name
      from held h join public.users u on u.id = h.person_id where h.level = 'person'
      union all
      select h.id, u.id, u.status = 'deactivated', trim(u.title)
      from held h join public.users u on u.entity_id = customer and lower(trim(u.title)) = lower(h.job_title) where h.level = 'role'
      union all
      select h.id, u.id, u.status = 'deactivated', g.name
      from held h join public.teams g on g.id = h.team_id join public.team_members b on b.entity_id = customer and b.team_id = g.id
      join public.users u on u.id = b.user_id where h.level = 'team') m
    where is_over or not m.is_gone
  ),
  tasks as materialized (
    select k.id, k.assignee_id, k.title, k.due_on, y.name as type, (k.completed_at at time zone l.time_zone)::date as done_on
    from public.tasks k join public.users u on u.id = k.assignee_id join public.locations l on l.id = u.home_location_id
    join public.task_types y on y.id = k.type_id
    -- Putting a finished task away doesn't undo it.
    where k.entity_id = customer and (k.archived_at is null or k.completed_at is not null)
      and k.assignee_id in (select m.person_id from members m)
      and (k.due_on >= first and k.due_on < next or k.due_on is null
        and (k.completed_at at time zone l.time_zone)::date >= first and (k.completed_at at time zone l.time_zone)::date < next)
  ),
  dated as (
    select h.id as goal, t.done_on,
      case when h.task_day is null then t.due_on else least(first + h.task_day - 1, next - 1) end as wanted_on
    from members m join held h on h.id = m.goal join tasks t on t.assignee_id = m.person_id
    where h.task_kind is null or lower(t.type) = lower(h.task_kind) or app.has_word(t.title, h.task_kind)
      or exists (select from public.task_labels b where b.entity_id = customer and b.task_id = t.id and lower(b.label) = lower(h.task_kind))
  ),
  counted as (
    select d.goal, count(*) filter (where d.done_on < next and d.done_on <= coalesce(d.wanted_on, d.done_on))::int as on_time,
      count(*) filter (where d.done_on < next and d.done_on > d.wanted_on)::int as late,
      count(*) filter (where coalesce(d.done_on >= next, true) and d.wanted_on < today)::int as missed
    from dated d group by d.goal
  ),
  goals as (
    select m.goal, array_agg(m.person_id) as people, min(m.name) as name, bool_and(m.is_gone) as is_gone
    from members m group by m.goal having bool_and(m.person_id = any (seen))
  )
  select h.id, h.level, coalesce(h.person_id, h.team_id), g.name, h.task_words, g.people,
    coalesce(c.on_time, 0), coalesce(c.late, 0), coalesce(c.missed, 0),
    -- Whole tasks only: on the first day nobody is behind with one task a month.
    case when h.task_count is not null then case
        when coalesce(c.on_time + c.late, 0) < least(floor(h.task_count * part), 0.75 * h.task_count * part) then 'at_risk'
        when coalesce(c.missed, 0) > 0 or coalesce(c.on_time + c.late, 0) < floor(h.task_count * part) then 'behind' else 'on_track' end
      when c.missed > 0 then 'at_risk' when c.late > 0 then 'behind' else 'on_track' end
  from goals g join held h on h.id = g.goal left join counted c on c.goal = g.goal
  where not (g.is_gone and c.goal is null);
end $$;

-- "20 tasks a month", "8 design tasks a month" or "GST tasks by the 11th", in DayDesk's word for a task or the company's.
create function app.typed_goal(customer uuid, typed text, out words text, out how_many int, out kind text, out by_day int)
language plpgsql stable set search_path = '' as $$
declare
  task_word constant text := (select string_agg(regexp_replace(lower(w.word), '([^[:alnum:] ])', '\\\1', 'g'), '|' order by char_length(w.word) desc)
    from (select 'task' as word union select 'tasks' union select t.singular from public.terminology t where t.entity_id = customer and t.word = 'task'
      union select t.plural from public.terminology t where t.entity_id = customer and t.word = 'task') w);
  parts text[];
begin
  words := nullif(trim(regexp_replace(typed, '\s+', ' ', 'g')), '');
  if words is null then
    return;
  end if;
  perform app.need(char_length(words) <= 120, 'tasks');
  parts := regexp_match(words, '^(\d{1,5}) (?:(.{1,60}) )?(?:' || task_word || ') (?:a|per|each|every) month$', 'i');
  if parts is not null then
    how_many := parts[1]::int;
    kind := parts[2];
    perform app.need(how_many between 1 and 10000, 'tasks');
    return;
  end if;
  parts := regexp_match(words, '^(?:(.{1,60}) )?(?:' || task_word || ') by the (\d{1,2})(?:st|nd|rd|th)?(?: of the month)?$', 'i');
  perform app.need(parts is not null, 'tasks');
  kind := parts[1];
  by_day := parts[2]::int;
  perform app.need(by_day between 1 and 31, 'tasks');
end $$;

create function app.may_set_targets() returns boolean
language sql stable set search_path = '' as $$
  select app.can('monitoring.view') and (app.can('rules.manage') or app.can('alerts.decide'));
$$;
-- Whose targets the reader may set. Nobody's own, and a team's only when they see who runs it.
create function app.target_people(me public.users) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select u.id from public.users u where u.entity_id = me.entity_id and u.id = any (app.my_person_ids()) and u.id <> me.id
    and u.status <> 'deactivated' and u.is_monitored);
$$;
create function app.target_teams(me public.users) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select t.id from public.teams t where t.entity_id = me.entity_id
    and (app.sees_everyone() or t.manager_id = any (app.my_person_ids())));
$$;
create function app.target_facts(t public.targets) returns jsonb
language sql immutable set search_path = '' as $$
  select case when num_nonnulls(t.worked_min, t.productive_min, t.task_words) > 0 then jsonb_build_object(
    'worked_hours', round(t.worked_min / 60.0, 2)::float, 'productive_hours', round(t.productive_min / 60.0, 2)::float, 'tasks', t.task_words) end;
$$;

-- Sets the target of a person, a team or a role from today on. With every box empty it is taken away.
create function public.target_save(typed jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.users;
  made public.targets;
  was public.targets;
  goal record;
  called text;
begin
  select u.* into me from public.users u where u.id = app.my_user_id();
  if me.id is null then
    raise exception 'forbidden';
  elsif not app.may_set_targets() then
    raise exception 'not_yours';
  end if;
  made.entity_id := me.entity_id;
  made.level := typed ->> 'for';
  perform app.need(made.level in ('person', 'team', 'role'), 'for');
  if made.level = 'person' then
    made.person_id := app.typed_id('who', typed ->> 'who');
    perform app.need(made.person_id = any (app.target_people(me)), 'who');
    called := (select app.full_name(u) from public.users u where u.id = made.person_id);
  elsif made.level = 'team' then
    made.team_id := app.typed_id('who', typed ->> 'who');
    perform app.need(made.team_id = any (app.target_teams(me)), 'who');
    called := (select t.name from public.teams t where t.id = made.team_id);
  else
    perform app.need(app.sees_everyone(), 'who');
    made.job_title := (select min(trim(u.title)) from public.users u where u.entity_id = me.entity_id and u.status <> 'deactivated'
      and lower(trim(u.title)) = lower(trim(typed ->> 'who')) and trim(u.title) <> '');
    perform app.need(made.job_title is not null, 'who');
    called := made.job_title;
  end if;
  made.worked_min := round(app.typed_number('worked', typed ->> 'worked', 2, 168) * 60);
  made.productive_min := round(app.typed_number('productive', typed ->> 'productive', 2, 168) * 60);
  perform app.need(coalesce(made.worked_min > 0, true) and (made.level <> 'role' or made.worked_min is null), 'worked');
  perform app.need(coalesce(made.productive_min > 0, true) and coalesce(made.productive_min <= made.worked_min, true)
    and (made.level <> 'role' or made.productive_min is null), 'productive');
  goal := app.typed_goal(me.entity_id, typed ->> 'tasks');
  made.task_words := goal.words;
  made.task_count := goal.how_many;
  made.task_kind := goal.kind;
  made.task_day := goal.by_day;
  made.starts_on := app.my_day(me);

  perform pg_advisory_xact_lock(hashtextextended('targets ' || me.entity_id, 0));
  select t.* into was from app.targets_on(me.entity_id, made.starts_on) t where t.level = made.level
    and coalesce(t.person_id, t.team_id) is not distinct from coalesce(made.person_id, made.team_id)
    and lower(t.job_title) is not distinct from lower(made.job_title);
  -- Two places a day ahead or behind each other must not put a change before the one that it follows.
  made.starts_on := greatest(made.starts_on, was.starts_on);
  if app.target_facts(was) is not distinct from app.target_facts(made) then
    return;
  end if;
  delete from public.targets t where t.id = was.id and t.starts_on = made.starts_on;
  insert into public.targets (entity_id, level, person_id, team_id, job_title, worked_min, productive_min, task_words, task_count,
      task_kind, task_day, starts_on, created_by)
    values (made.entity_id, made.level, made.person_id, made.team_id, made.job_title, made.worked_min, made.productive_min,
      made.task_words, made.task_count, made.task_kind, made.task_day, made.starts_on, me.id);
  perform app.write_audit(me.entity_id, me.id, 'Target changed', made.level, coalesce(made.person_id, made.team_id, me.entity_id),
    app.target_facts(was), coalesce(app.target_facts(made), jsonb_build_object('worked_hours', null, 'productive_hours', null, 'tasks', null)), called);
end $$;

create function public.targets_page(page int default 1, goals_page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('monitoring.view');
  mine constant uuid[] := app.my_person_ids();
  today constant date := app.my_day(me);
  monday constant date := date_trunc('week', today)::date - 7;
  edits constant boolean := app.may_set_targets();
  people constant uuid[] := case when edits then app.target_people(me) else '{}' end;
  teams constant uuid[] := case when edits then app.target_teams(me) else '{}' end;
  roles constant boolean := edits and app.sees_everyone();
begin
  return (
    with expected as materialized (
      select u.id, app.full_name(u) as name, u.user_number, u.title, x.*,
        row_number() over (order by lower(app.full_name(u)), u.user_number) as place
      from app.hours_expected(me.entity_id, mine, today) x join public.users u on u.id = x.person_id
      where u.is_monitored and u.status <> 'deactivated'
    ),
    goals as materialized (
      select g.*, row_number() over (order by array_position(array['team', 'role', 'person'], g.level), lower(g.who), g.target_id) as place
      from app.goals_in(me.entity_id, mine, today, today) g
    )
    select jsonb_build_object('may_edit', edits, 'week', monday, 'month', today, 'found', (select count(*) from expected),
      'goals_found', (select count(*) from goals),
      -- The same for everyone, or nothing.
      'worked_target', (select case when count(distinct coalesce(e.worked_min, 0)) = 1 then max(e.worked_min) end from expected e),
      'productive_target', (select case when count(distinct coalesce(e.productive_min, 0)) = 1 then max(e.productive_min) end from expected e),
      'hours', (select coalesce(jsonb_agg(jsonb_build_object('number', e.user_number, 'name', e.name, 'title', e.title,
          'worked', d.worked, 'productive', d.productive, 'worked_target', e.worked_min, 'productive_target', e.productive_min,
          'for', e.level, 'who', e.source_id) order by e.place), '[]')
        from expected e left join lateral (select sum(s.worked_min) as worked, sum(s.productive_min) as productive
          from public.daily_summaries s where s.entity_id = me.entity_id and s.person_id = e.id and s.day between monday and monday + 6
            and s.state <> 'no_data') d on true
        where e.place > (greatest(page, 1)::bigint - 1) * 50 and e.place <= greatest(page, 1)::bigint * 50),
      'goals', (select coalesce(jsonb_agg(jsonb_build_object('id', g.target_id, 'level', g.level, 'for', g.level,
          'who', g.who, 'key', case when g.level = 'role' then g.who else g.source_id::text end, 'words', g.words,
          'on_time', g.on_time, 'late', g.late, 'missed', g.missed, 'status', g.status) order by g.place), '[]')
        from goals g where g.place > (greatest(goals_page, 1)::bigint - 1) * 50 and g.place <= greatest(goals_page, 1)::bigint * 50),
      'choices', case when edits then jsonb_build_object(
        'person', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u)) order by lower(app.full_name(u)), u.user_number), '[]')
          from public.users u where u.id = any (people)),
        'team', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name)), '[]')
          from public.teams t where t.id = any (teams)),
        'role', (select coalesce(jsonb_agg(jsonb_build_object('id', r.title, 'name', r.title) order by lower(r.title)), '[]') from (
          select min(trim(u.title)) as title from public.users u where roles and u.entity_id = me.entity_id and u.status <> 'deactivated'
            and trim(u.title) <> '' group by lower(trim(u.title))) r)) end,
      -- What each of them has now, to start the boxes with.
      'now', (select coalesce(jsonb_agg(jsonb_build_object('for', t.level, 'who', coalesce(t.person_id::text, t.team_id::text, lower(t.job_title)))
          || app.target_facts(t)), '[]') from app.targets_on(me.entity_id, today) t
        where app.target_facts(t) is not null and case t.level when 'person' then t.person_id = any (people)
          when 'team' then t.team_id = any (teams) else roles end)));
end $$;

------------------------------------------------------------------------------------------------------- who opens which report

-- The reports of someone's role, in the order of the page. One about something that the role can't see isn't there.
create function app.reports_of(me public.users) returns text[]
language plpgsql stable set search_path = '' as $$
declare
  role constant public.roles := app.role_of(me.id);
  works constant boolean := (app.work_person(me.id)).id is not null;
  monitors constant boolean := app.role_may(role, 'monitoring.view');
begin
  if me.status is distinct from 'active' or not app.role_may(role, 'reports.view') then
    return '{}';
  end if;
  return array(select r.name from (values
    (1, 'attendance', monitors),
    (2, 'worked', monitors),
    (3, 'productivity', monitors),
    (4, 'apps', monitors),
    (5, 'input', monitors),
    (6, 'alerts', app.role_may(role, 'alerts.view')),
    (7, 'tasktime', works),
    (8, 'recon', works and app.role_may(role, 'checks.view')),
    (9, 'timesheets', works),
    (10, 'estimates', works),
    (11, 'budgets', works and app.role_may(role, 'budgets.view')),
    (12, 'targets', monitors),
    (13, 'completion', works or monitors),
    (14, 'prints', monitors),
    (15, 'usb', monitors),
    (16, 'live', app.role_may(role, 'audit.view')),
    (17, 'private', monitors),
    (18, 'pcs', monitors and app.role_may(role, 'pcs.view'))) r (place, name, opens)
    where r.opens order by r.place);
end $$;

-- They see everyone and every place of the company.
create function app.sees_all(me public.users) returns boolean
language sql stable set search_path = '' as $$ select (app.role_of(me.id)).base in ('super_admin', 'admin'); $$;

-- Whether something of a person belongs to these days. A night shift's early hours belong to the day before, as on every
-- page. Only at the edges can that make a difference.
create function app.is_within(person uuid, at timestamptz, zone text, from_day date, to_day date) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  by_clock constant date := (at at time zone zone)::date;
begin
  if by_clock > from_day and by_clock < to_day then
    return true;
  elsif by_clock < from_day - 1 or by_clock > to_day + 1 then
    return false;
  end if;
  return app.day_of(person, null, at) between from_day and to_day;
end $$;

-- When these days began and ended for these people: `app.hours_of` for many at once. That one is asked only where a shift,
-- or a day beside it that began at another hour, can make a difference.
create function app.hours_of_many(customer uuid, people uuid[], days date[]) returns table (person_id uuid, day date, hours tstzrange)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  with shifted as materialized (
    select distinct m.user_id from public.shifts s join public.team_members m on m.entity_id = customer and m.team_id = s.team_id
    where s.entity_id = customer
  )
  select u.id, d.day, case
      when k.day_to <= now() then tstzrange(k.day_from, k.day_to)
      when u.id not in (select h.user_id from shifted h) and not exists (select from public.daily_summaries b where b.entity_id = customer
        and b.person_id = u.id and b.day between d.day - 1 and d.day + 1 and b.day_from is not null)
        then tstzrange(d.day::timestamp at time zone l.time_zone, (d.day + 1)::timestamp at time zone l.time_zone)
      else app.hours_of(u.id, null, d.day) end
  from public.users u join public.locations l on l.id = u.home_location_id cross join unnest(days) d (day)
  left join public.daily_summaries k on k.entity_id = customer and k.person_id = u.id and k.day = d.day and k.day_from is not null
  where u.entity_id = customer and u.id = any (people);
end $$;

-- What a report is asked for, for one reader.
create type app.report_filter as (
  from_day date, to_day date,
  -- The people the reader sees whom the filters let through, by where they belong, and the same wherever they belong: a
  -- print job or a USB device goes by where it happened.
  people uuid[], anywhere uuid[],
  -- Something is chosen that only a person has, so what belongs to nobody stays out.
  narrowed boolean,
  one_person uuid, location_id uuid, area_id uuid,
  -- For what belongs to nobody, such as a Shared PC's: the areas in the reader's viewing scope.
  places uuid[],
  project_id uuid, task_id uuid,
  -- Nothing but a project is chosen, so what belongs to the project itself stays in.
  only_project boolean,
  -- A file is read page by page. What the database heard of after this moment would move the rows between two pages.
  known_by timestamptz,
  -- The time zone of the reader, for what has no place.
  zone text
);

create function app.report_filter_of(me public.users, asked jsonb) returns app.report_filter
language plpgsql stable set search_path = '' as $$
declare
  f app.report_filter;
  seen constant uuid[] := app.people_seen_by(me.id);
  today constant date := app.my_day(me);
  sees_all constant boolean := app.sees_all(me);
  areas uuid[];
  team uuid;
begin
  f.known_by := 'infinity';
  areas := case when sees_all then array(select a.id from public.areas a where a.entity_id = me.entity_id)
    else app.scope_area_ids(me.entity_id, me.scope_set_id) end;
  f.zone := coalesce(app.zone_of(me.id, null), 'Asia/Kolkata');
  f.to_day := coalesce(app.typed_date('to', asked ->> 'to'), today - 1);
  f.from_day := coalesce(app.typed_date('from', asked ->> 'from'), f.to_day - 6);
  -- It can be tomorrow already for someone the reader sees.
  perform app.need(f.to_day <= today + 1, 'to');
  perform app.need(f.from_day <= f.to_day, 'to');
  perform app.need(f.to_day - f.from_day < 366, 'from');

  f.location_id := app.typed_id('location', asked ->> 'location');
  perform app.need(f.location_id is null or exists (select from public.locations l
    where l.entity_id = me.entity_id and l.id = f.location_id and (sees_all
      or exists (select from public.areas a where a.entity_id = me.entity_id and a.location_id = l.id and a.id = any (areas))
      or exists (select from public.users u where u.entity_id = me.entity_id and u.home_location_id = l.id and u.id = any (seen)))), 'location');
  f.area_id := app.typed_id('area', asked ->> 'area');
  perform app.need(f.area_id is null or f.area_id = any (areas) or exists (select from public.users u
    where u.entity_id = me.entity_id and u.area_id = f.area_id and u.id = any (seen)), 'area');
  team := app.typed_id('team', asked ->> 'team');
  perform app.need(team is null or exists (select from public.teams t
    where t.entity_id = me.entity_id and t.id = team and (sees_all or t.manager_id = any (seen)
      or exists (select from public.team_members m where m.entity_id = me.entity_id and m.team_id = t.id and m.user_id = any (seen)))), 'team');
  if coalesce(asked ->> 'person', '') <> '' then
    f.one_person := (select u.id from public.users u
      where u.entity_id = me.entity_id and u.user_number = asked ->> 'person' and u.id = any (seen));
    perform app.need(f.one_person is not null, 'person');
  end if;
  if coalesce(asked ->> 'project', '') <> '' then
    f.project_id := (select p.id from public.projects p where p.entity_id = me.entity_id and p.code = asked ->> 'project'
      and p.id in (select app.project_ids_seen_by(me.id)));
    perform app.need(f.project_id is not null, 'project');
  end if;
  if coalesce(asked ->> 'task', '') <> '' then
    f.task_id := (select t.id from public.tasks t where t.entity_id = me.entity_id and t.code = asked ->> 'task'
      and t.id in (select app.task_ids_seen_by(me.id, t.id)) and (f.project_id is null or t.project_id = f.project_id));
    perform app.need(f.task_id is not null, 'task');
  end if;

  f.narrowed := num_nonnulls(f.one_person, team, f.project_id, f.task_id) > 0;
  f.only_project := f.project_id is not null and num_nonnulls(f.one_person, team, f.task_id) = 0;
  f.places := case when f.narrowed then '{}' else areas end;
  f.anywhere := array(select u.id from public.users u
    where u.entity_id = me.entity_id and u.id = any (seen) and (f.one_person is null or u.id = f.one_person)
      and (team is null or exists (select from public.team_members m
        where m.entity_id = me.entity_id and m.team_id = team and m.user_id = u.id))
      -- People have no project of their own: it is those who had a timer on it in these days.
      and (coalesce(f.project_id, f.task_id) is null or exists (
        select from public.timer_entries e join public.tasks t on t.id = e.task_id
        where e.entity_id = me.entity_id and e.person_id = u.id and (f.task_id is null or t.id = f.task_id)
          and (f.project_id is null or t.project_id = f.project_id)
          and e.started_at > f.from_day::timestamptz - interval '2 days' and e.started_at < f.to_day::timestamptz + interval '3 days'
          and app.is_within(u.id, e.started_at, app.zone_of(u.id, null), f.from_day, f.to_day))));
  f.people := array(select u.id from public.users u where u.id = any (f.anywhere)
    and (f.location_id is null or u.home_location_id = f.location_id) and (f.area_id is null or u.area_id = f.area_id));
  return f;
end $$;

---------------------------------------------------------------------------------------------------- the reports themselves
-- Each one answers how many rows there are and some of them, in an order that never changes between two pages. It picks
-- the rows first and looks up their names after that, one by one (`limit 1`): a day with a hundred thousand new rows
-- would otherwise be read again for each of them, until the database has counted it.

-- Days that people had, one row for each person, or the days of the one person who was chosen.
create function app.report_attendance(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with sums as materialized (
      select d.person_id, count(*) filter (where d.first_at is not null) as days, count(*) filter (where d.state = 'no_data') as silent,
        sum(d.worked_min) filter (where d.state <> 'no_data') as worked, sum(d.productive_min) filter (where d.state <> 'no_data') as productive
      from public.daily_summaries d
      where d.entity_id = me.entity_id and d.person_id = any (f.people) and d.day between f.from_day and f.to_day group by d.person_id
    ),
    found as materialized (
      select u.id, u.home_location_id, app.full_name(u) as name, u.user_number, u.title, s.days, s.silent, s.worked, s.productive,
        row_number() over (order by lower(app.full_name(u)), u.user_number) as place
      from public.users u left join sums s on s.person_id = u.id
      where u.id = any (f.people) and u.is_monitored and (u.status <> 'deactivated' or s.days > 0)
    ),
    expected as materialized (select * from app.hours_expected(me.entity_id, f.people, f.to_day))
    select jsonb_build_object('found', (select count(*) from found), 'days', f.to_day - f.from_day + 1,
      'has_target', exists (select from found o join expected e on e.person_id = o.id where e.worked_min is not null),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('person', o.name, 'number', o.user_number, 'title', o.title, 'location', l.name,
          'days', coalesce(o.days, 0), 'silent', coalesce(o.silent, 0), 'worked', case when o.days > 0 then o.worked end,
          'productive', case when o.days > 0 then o.productive end,
          'target', round(e.worked_min * (f.to_day - f.from_day + 1) / 7.0)) order by o.place), '[]')
        from found o join public.locations l on l.id = o.home_location_id left join expected e on e.person_id = o.id
        where o.place > skip and o.place <= skip + most)));
end $$;

create function app.report_days(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with seen as (select app.people_seen_by(me.id) as people),
    found as materialized (
      select n.day::date as day, d.first_at, d.last_at, d.worked_min, d.productive_min, d.state, l.time_zone,
        case when d.first_at is not null then case when d.is_late then 'late' when d.is_late is null then 'worked' else 'on_time' end
          when d.private_min > 0 then 'private' when d.state = 'no_data' then 'no_data' else 'missing' end as status,
        row_number() over (order by n.day desc) as place
      from public.users u join public.locations l on l.id = u.home_location_id
      cross join generate_series(f.from_day, f.to_day, interval '1 day') n (day)
      left join public.daily_summaries d on d.entity_id = me.entity_id and d.person_id = u.id and d.day = n.day::date
      where u.id = any (f.people) and u.is_monitored and (d.first_at is not null or d.private_min > 0 or d.state = 'no_data'
        -- Missing: they had a PC, the day is over, and others did work, so it wasn't a holiday.
        or (n.day::date < (now() at time zone l.time_zone)::date
          and exists (select from public.pc_assignments a where a.entity_id = me.entity_id and a.person_id = u.id
            and a.starts_at < (n.day + interval '1 day')::timestamp at time zone l.time_zone
            and coalesce(a.ends_at > n.day::timestamp at time zone l.time_zone, true))
          and exists (select from public.daily_summaries o, seen s where o.entity_id = me.entity_id and o.day = n.day::date
            and o.person_id = any (s.people) and o.first_at is not null)))
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('day', o.day, 'first', o.first_at, 'last', o.last_at, 'zone', o.time_zone, 'status', o.status,
        'worked', case when o.first_at is not null then o.worked_min end,
        'productive', case when o.first_at is not null then o.productive_min end) order by o.place), '[]')
      from found o where o.place > skip and o.place <= skip + most)));
end $$;

-- A year of a large company has millions of days. They are counted, and only the ones that are asked for are put in order.
create function app.report_worked(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  whose constant uuid[] := array(select u.id from public.users u where u.id = any (f.people) and u.is_monitored);
begin
  return jsonb_build_object('found', (select count(*) from public.daily_summaries d
      where d.entity_id = me.entity_id and d.person_id = any (whose) and d.day between f.from_day and f.to_day and d.created_at <= f.known_by),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('person', o.name, 'number', o.user_number, 'title', o.title, 'day', o.day,
        'silent', o.state = 'no_data') || case when o.state = 'no_data' then '{}' else jsonb_build_object('worked', o.worked_min, 'break', o.break_min,
          'idle', case when not o.idle_discarded then o.idle_min end, 'private', o.private_min) end
        order by o.day desc, lower(o.name), o.user_number), '[]')
      from (select d.day, d.state, d.worked_min, d.break_min, d.idle_min, d.idle_discarded, d.private_min, u.user_number, u.title, n.name
        from public.daily_summaries d join public.users u on u.id = d.person_id cross join lateral (select app.full_name(u) as name) n
        where d.entity_id = me.entity_id and d.person_id = any (whose) and d.day between f.from_day and f.to_day and d.created_at <= f.known_by
        order by d.day desc, lower(n.name), u.user_number offset skip limit most) o));
end $$;

create function app.report_productivity(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with found as materialized (
      select u.id, app.full_name(u) as name, u.user_number, u.title, s.*, row_number() over (order by lower(app.full_name(u)), u.user_number) as place
      from public.users u join (
        select d.person_id, sum(d.worked_min) as worked, sum(d.productive_min) as productive, sum(d.neutral_min) as neutral,
          sum(d.unproductive_min) as unproductive
        from public.daily_summaries d where d.entity_id = me.entity_id and d.person_id = any (f.people)
          and d.day between f.from_day and f.to_day and d.first_at is not null group by d.person_id) s on s.person_id = u.id
      where u.is_monitored
    ),
    expected as materialized (select * from app.hours_expected(me.entity_id, f.people, f.to_day))
    select jsonb_build_object('found', (select count(*) from found), 'days', f.to_day - f.from_day + 1,
      'has_target', exists (select from found o join expected e on e.person_id = o.id where e.productive_min is not null),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('person', o.name, 'number', o.user_number, 'title', o.title, 'worked', o.worked,
          'productive', o.productive, 'neutral', o.neutral, 'unproductive', o.unproductive,
          'target', round(e.productive_min * (f.to_day - f.from_day + 1) / 7.0)) order by o.place), '[]')
        from found o left join expected e on e.person_id = o.id where o.place > skip and o.place <= skip + most)));
end $$;

create function app.report_apps(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with days as (
      select d.person_id, d.apps, d.app_min from public.daily_summaries d join public.users u on u.id = d.person_id
      where d.entity_id = me.entity_id and d.person_id = any (f.people) and u.is_monitored and d.day between f.from_day and f.to_day
      union all
      select null, d.apps, d.app_min from public.daily_summaries d join public.areas a on a.id = d.area_id
      where d.entity_id = me.entity_id and d.person_id is null and d.area_id = any (f.places) and d.day between f.from_day and f.to_day
        and (f.location_id is null or a.location_id = f.location_id) and (f.area_id is null or a.id = f.area_id)
    ),
    found as materialized (
      select n.name, n.kind, sum(x.minutes) as minutes, count(distinct d.person_id) as people, sum(sum(x.minutes)) over () as whole,
        row_number() over (order by sum(x.minutes) desc, lower(n.name), n.kind, n.name) as place
      from days d cross join lateral unnest(d.apps, d.app_min) x (app, minutes) join app.apps_seen n on n.id = x.app
      group by n.name, n.kind
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'kind', o.kind, 'people', o.people, 'minutes', o.minutes,
        'share', round(100.0 * o.minutes / nullif(o.whole, 0), 1)) order by o.place), '[]')
      from found o where o.place > skip and o.place <= skip + most)));
end $$;

create function app.report_input(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with found as materialized (
      select app.full_name(u) as name, u.user_number, u.title, s.*, row_number() over (order by lower(app.full_name(u)), u.user_number) as place
      from public.users u join (
        select d.person_id, sum(d.keys) as keys, sum(d.typing_keys) as typing_keys, sum(d.typing_min) as typing, sum(d.clicks) as clicks,
          sum(d.mouse_min) as mouse
        from public.daily_summaries d where d.entity_id = me.entity_id and d.person_id = any (f.people)
          and d.day between f.from_day and f.to_day and d.state <> 'no_data' group by d.person_id) s on s.person_id = u.id
      where u.is_monitored
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('person', o.name, 'number', o.user_number, 'title', o.title, 'keys', o.keys, 'typing_keys', o.typing_keys,
        'typing', o.typing, 'clicks', o.clicks, 'mouse', o.mouse) order by o.place), '[]')
      from found o where o.place > skip and o.place <= skip + most)));
end $$;

-- How often each kind of alert came, by person and place. The alert about a project's money is only for those who read
-- rates (security-review.md).
create function app.report_alerts(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with rights as materialized (
      select app.role_may(app.role_of(me.id), 'clients.view') as knows_rates, app.budget_project_ids(me) as projects
    ),
    mine as (
      select a.type, a.person_id, coalesce(p.location_id, u.home_location_id) as location_id, coalesce(p.area_id, u.area_id) as area_id,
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
      select m.type, m.person_id, m.location_id, m.area_id, sum(m.times) as times, max(m.fired_at) as latest,
        row_number() over (order by sum(m.times) desc, max(m.fired_at) desc, m.type, m.person_id, m.area_id) as place
      from mine m where (f.location_id is null or m.location_id = f.location_id) and (f.area_id is null or m.area_id = f.area_id)
      group by m.type, m.person_id, m.location_id, m.area_id
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('type', o.type, 'person', app.full_name(u), 'number', u.user_number, 'location', l.name,
        'area', a.name, 'times', o.times, 'latest', o.latest, 'zone', coalesce(l.time_zone, f.zone)) order by o.place), '[]')
      from found o left join public.users u on u.id = o.person_id left join public.locations l on l.id = o.location_id
      left join public.areas a on a.id = o.area_id where o.place > skip and o.place <= skip + most)));
end $$;
-- The time that people had on tasks, by the day on which a timer began. The tasks are those that the reader sees.
create function app.report_times(me public.users, f app.report_filter)
  returns table (task_id uuid, person_id uuid, seconds numeric)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  with seen as materialized (select app.task_ids_seen_by(me.id) as id),
  spans as materialized (
    select h.person_id, min(lower(h.hours)) as begins, max(upper(h.hours)) as ends
    from app.hours_of_many(me.entity_id, f.people, array[f.from_day, f.to_day]) h group by h.person_id
  )
  select e.task_id, e.person_id, sum(greatest(0, extract(epoch from coalesce(s.to_at, app.clock()) - s.from_at)))
  from public.timer_entries e join public.tasks t on t.id = e.task_id join spans n on n.person_id = e.person_id
  join public.timer_segments s on s.entity_id = e.entity_id and s.timer_entry_id = e.id and s.kind = 'work'
  where e.entity_id = me.entity_id and e.task_id in (select n.id from seen n)
    and (f.task_id is null or t.id = f.task_id) and (f.project_id is null or t.project_id = f.project_id)
    and e.started_at > f.from_day::timestamptz - interval '2 days' and e.started_at < f.to_day::timestamptz + interval '3 days'
    and e.started_at >= n.begins and e.started_at < n.ends
  group by e.task_id, e.person_id;
end $$;

create function app.report_tasktime(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with found as materialized (
      select x.task_id, x.person_id, x.seconds, t.code, app.full_name(u) as name,
        row_number() over (order by app.code_order(t.code) collate "C", lower(app.full_name(u)), u.user_number) as place
      from app.report_times(me, f) x join public.tasks t on t.id = x.task_id join public.users u on u.id = x.person_id
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('task', o.code, 'title', t.title, 'project', p.name, 'person', o.name,
        'estimate', t.estimate_min, 'tracked', round(o.seconds / 60)) order by o.place), '[]')
      from found o join public.tasks t on t.id = o.task_id left join public.projects p on p.id = t.project_id
      where o.place > skip and o.place <= skip + most)));
end $$;

-- The tasks on which someone worked in these days, with all the time that they ever took, as on Estimated vs actual.
create function app.report_estimates(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with readable as materialized (select app.people_seen_by(me.id) as people),
    asked as materialized (select distinct x.task_id from app.report_times(me, f) x),
    found as materialized (
      select t.id, t.code, t.title, t.estimate_min, app.full_name(u) as name, x.actual, row_number() over (
        order by x.actual::numeric / nullif(t.estimate_min, 0) desc nulls last, x.actual desc, t.id) as place
      from asked k join public.tasks t on t.id = k.task_id left join public.users u on u.id = t.assignee_id, readable r
      cross join lateral (select round(sum(greatest(0, extract(epoch from coalesce(s.to_at, app.clock()) - s.from_at))) / 60)::int as actual
        from public.timer_entries e join public.timer_segments s on s.entity_id = e.entity_id and s.timer_entry_id = e.id and s.kind = 'work'
        where e.entity_id = me.entity_id and e.task_id = t.id and e.person_id = any (r.people)) x
      -- The hours of a task are those of its assignee's managers to see.
      where x.actual > 0 and t.archived_at is null and (t.assignee_id is null or t.assignee_id = any (r.people))
    )
    select jsonb_build_object('found', (select count(*) from found),
      'over_percent', (select e.over_estimate_percent from public.entities e where e.id = me.entity_id),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('task', o.code, 'title', o.title, 'person', o.name,
          'estimate', o.estimate_min, 'tracked', o.actual) order by o.place), '[]')
        from found o where o.place > skip and o.place <= skip + most)));
end $$;

-- What the task-vs-activity check found, and what became of it. Nobody reads a flag about themselves.
create function app.report_recon(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with seen as materialized (select app.task_ids_seen_by(me.id) as id),
    mine as (
      select c.id, c.day, c.person_id, c.task_id, e.started_at, false as stopped
      from public.task_checks c join public.timer_entries e on e.entity_id = c.entity_id and e.id = c.timer_entry_id
      where c.entity_id = me.entity_id and c.day between f.from_day and f.to_day and c.person_id = any (f.people)
      union all
      select e.id, app.day_of(e.person_id, null, e.started_at), e.person_id, e.task_id, e.started_at, true
      from public.timer_entries e join public.users u on u.id = e.person_id join public.locations l on l.id = u.home_location_id
      where e.entity_id = me.entity_id and e.stop_reason = 'safety' and e.person_id = any (f.people)
        and e.started_at > f.from_day::timestamptz - interval '2 days' and e.started_at < f.to_day::timestamptz + interval '3 days'
        and app.is_within(e.person_id, e.started_at, l.time_zone, f.from_day, f.to_day)
    ),
    found as materialized (
      select m.*, row_number() over (order by m.day desc, m.started_at, m.id) as place
      from mine m join public.tasks t on t.id = m.task_id
      where m.person_id <> me.id and m.task_id in (select s.id from seen s)
        and (f.task_id is null or t.id = f.task_id) and (f.project_id is null or t.project_id = f.project_id)
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('day', o.day, 'person', app.full_name(u), 'number', u.user_number, 'task', t.code) || case
          when o.stopped then jsonb_build_object('app', null, 'minutes', round(app.timer_seconds(o.id) / 60)::int, 'tier', 'stopped',
            'state', case when e.edited_by is null then 'open' else 'fine' end,
            'decided_by', (select app.full_name(b) from public.users b where b.id = e.edited_by))
          else jsonb_build_object('app', c.app_or_site, 'minutes', c.minutes, 'tier', c.tier, 'state', c.state,
            'decided_by', (select app.full_name(b) from public.users b where b.id = c.decided_by)) end order by o.place), '[]')
      from found o join public.users u on u.id = o.person_id join public.tasks t on t.id = o.task_id
      left join lateral (select x.* from public.task_checks x where not o.stopped and x.id = o.id limit 1) c on true
      left join lateral (select x.* from public.timer_entries x where o.stopped and x.id = o.id limit 1) e on true
      where o.place > skip and o.place <= skip + most)));
end $$;

-- Every week that has a day in this period, for everyone who has a timesheet (`app.has_timesheet`, for many at once).
create function app.report_timesheets(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with roles as materialized (
      select r.id from public.roles r where r.entity_id = me.entity_id and r.base not in ('super_admin', 'view_only')
        and app.role_may(r, 'work.view')
    ),
    weeks as (
      select w::date as week from generate_series(date_trunc('week', f.from_day), f.to_day, interval '7 days') w
    ),
    sheets as materialized (
      select t.id, t.person_id, t.week_start from public.timesheets t where t.entity_id = me.entity_id and t.person_id = any (f.people)
        and t.week_start in (select k.week from weeks k)
    ),
    whole as materialized (
      select u.id as person_id, w.week, s.id as sheet_id from public.users u cross join weeks w
      left join sheets s on s.person_id = u.id and s.week_start = w.week
      where u.id = any (f.people) and (s.id is not null
        or u.status = 'active' and u.has_work_login and u.role_id in (select r.id from roles r))
    ),
    found as materialized (
      select x.*, app.full_name(u) as name, u.user_number
      from whole x join public.users u on u.id = x.person_id
      order by x.week desc, lower(app.full_name(u)), u.user_number offset skip limit most
    ),
    leaders as materialized (select n.person_id from app.leaders(me.entity_id) n),
    -- Whom a week goes to hangs on the role and the reporting manager, and nobody approves their own.
    asks as materialized (
      select distinct u.role_id, u.reporting_manager_id, (select n.person_id from leaders n where n.person_id = u.id) as self
      from found o join public.users u on u.id = o.person_id
    ),
    approvers as materialized (
      select k.*, n.names from asks k cross join lateral (
        select u.* from public.users u where u.entity_id = me.entity_id and u.role_id = k.role_id
          and u.reporting_manager_id is not distinct from k.reporting_manager_id and u.id = any (f.people)
          and (u.id = k.self or k.self is null and u.id not in (select n.person_id from leaders n)) limit 1) u
      cross join lateral (select app.approver_names(u) as names) n
    ),
    -- The hours of a week: what was sent, or else day by day as `app.sheet_days` has them.
    sent as (
      select o.person_id, o.week, sum(l.confirmed_min) as minutes from found o join public.timesheets s on s.id = o.sheet_id
      left join public.timesheet_lines l on l.entity_id = s.entity_id and l.timesheet_id = s.id
      where s.state in ('submitted', 'approved') group by o.person_id, o.week
    ),
    open as materialized (
      select o.person_id, o.week, o.sheet_id, app.role_may(app.role_of(me.id), 'monitoring.view') and app.sees_own_activity(u) as with_activity
      from found o join public.users u on u.id = o.person_id left join public.timesheets s on s.id = o.sheet_id
      where coalesce(s.state, 'draft') not in ('submitted', 'approved')
    ),
    hours as materialized (
      select h.* from app.hours_of_many(me.entity_id, array(select distinct k.person_id from open k where exists (
          select from public.timer_entries e where e.entity_id = me.entity_id and e.person_id = k.person_id
            and e.started_at < k.week::timestamptz + interval '9 days' and coalesce(e.ended_at, 'infinity') > k.week::timestamptz - interval '2 days')),
        array(select distinct k.week + n from open k, generate_series(0, 6) n)) h
    ),
    timed as materialized (
      select h.person_id, h.day, sum(round(app.timer_seconds(e.id, h.hours) / 60))::int as minutes
      from hours h join public.timer_entries e on e.entity_id = me.entity_id and e.person_id = h.person_id
        and e.started_at < upper(h.hours) and coalesce(e.ended_at, 'infinity') > lower(h.hours)
      group by h.person_id, h.day
    ),
    filled as (
      select k.person_id, k.week, sum(least(1440, case when l.typed_as = 'confirmed' then l.typed_min
          else greatest(coalesce(t.minutes, 0), case when k.with_activity and d.state <> 'no_data' then d.worked_min else 0 end)
            + coalesce(l.typed_min, 0) end)) as minutes
      from open k cross join generate_series(0, 6) n
      left join timed t on t.person_id = k.person_id and t.day = k.week + n
      left join public.daily_summaries d on d.entity_id = me.entity_id and d.person_id = k.person_id and d.day = k.week + n
      left join public.timesheet_lines l on l.entity_id = me.entity_id and l.timesheet_id = k.sheet_id and l.day = k.week + n
      group by k.person_id, k.week
    )
    select jsonb_build_object('found', (select count(*) from whole), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('person', o.name, 'number', o.user_number, 'title', u.title, 'week', o.week,
          'minutes', coalesce(x.minutes, y.minutes), 'state', coalesce(s.state, 'draft'),
          'approver', coalesce((select app.full_name(a) from public.users a where a.id = s.approver_id),
            array_to_string(p.names[1:2], ', ') || case when cardinality(p.names) > 2 then ' +' || cardinality(p.names) - 2 else '' end))
          order by o.week desc, lower(o.name), o.user_number), '[]')
      from found o join public.users u on u.id = o.person_id left join public.timesheets s on s.id = o.sheet_id
      left join approvers p on cardinality(p.names) > 0 and p.role_id = u.role_id
        and p.reporting_manager_id is not distinct from u.reporting_manager_id
        and p.self is not distinct from (select n.person_id from leaders n where n.person_id = u.id)
      left join sent x on x.person_id = o.person_id and x.week = o.week
      left join filled y on y.person_id = o.person_id and y.week = o.week)));
end $$;

-- What a budget has left. Money is only for those who read rates, and the others never learn that it is used up.
create function app.report_budgets(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with rights as materialized (select app.role_may(app.role_of(me.id), 'clients.view') as knows_rates),
    spent as materialized (
      select t.project_id, sum(x.seconds) as seconds from app.report_times(me, f) x join public.tasks t on t.id = x.task_id group by t.project_id
    ),
    found as materialized (
      select p.id, p.code, p.name, s.seconds, row_number() over (order by app.code_order(p.code) collate "C") as place
      from public.projects p left join spent s on s.project_id = p.id
      where p.entity_id = me.entity_id and p.archived_at is null and p.id = any (app.budget_project_ids(me))
        and (app.budget_now(me.entity_id, p.id)).id is not null and (f.project_id is null or p.id = f.project_id)
        -- With a person, a team or a place chosen: the projects on which those people worked.
        and (s.seconds > 0 or not (f.narrowed and f.project_id is null or f.location_id is not null or f.area_id is not null or f.task_id is not null
          or f.one_person is not null))
    ),
    shown as materialized (select o.* from found o where o.place > skip and o.place <= skip + most),
    used as materialized (select u.* from app.used_by(me.entity_id, array(select s.id from shown s)) u)
    select jsonb_build_object('found', (select count(*) from found), 'knows_rates', (select r.knows_rates from rights r),
      'currency', (select e.currency from public.entities e where e.id = me.entity_id),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('project', o.code, 'name', o.name, 'period_min', round(coalesce(o.seconds, 0) / 60))
          || app.budget_line(app.budget_now(me.entity_id, o.id), u.minutes, u.amount, u.unpriced, r.knows_rates) order by o.place), '[]')
        from shown o join used u on u.project_id = o.id, rights r)));
end $$;

-- Weeks that ended in these days, for everyone with a target, which is the one that held at the end of that week.
create function app.report_targets(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with weeks as (
      select w::date as week from generate_series(date_trunc('week', f.from_day), f.to_day, interval '7 days') w where w::date + 6 <= f.to_day
    ),
    found as materialized (
      select u.id, app.full_name(u) as name, u.user_number, u.title, w.week, x.worked_min, x.productive_min,
        row_number() over (order by w.week desc, lower(app.full_name(u)), u.user_number) as place
      from weeks w cross join lateral app.hours_expected(me.entity_id, f.people, w.week + 6) x join public.users u on u.id = x.person_id
      where u.is_monitored and num_nonnulls(x.worked_min, x.productive_min) > 0 and (u.status <> 'deactivated' or exists (
        select from public.daily_summaries d where d.entity_id = me.entity_id and d.person_id = u.id and d.day between w.week and w.week + 6
          and d.first_at is not null))
    )
    select jsonb_build_object('found', (select count(*) from found), 'has_worked', (select bool_or(o.worked_min is not null) from found o),
      'has_productive', (select bool_or(o.productive_min is not null) from found o), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('person', o.name, 'number', o.user_number, 'title', o.title, 'week', o.week, 'worked', d.worked,
        'worked_target', o.worked_min, 'productive', d.productive, 'productive_target', o.productive_min) order by o.place), '[]')
      from found o left join lateral (select sum(s.worked_min) as worked, sum(s.productive_min) as productive from public.daily_summaries s
        where s.entity_id = me.entity_id and s.person_id = o.id and s.day between o.week and o.week + 6 and s.first_at is not null) d on true
      where o.place > skip and o.place <= skip + most)));
end $$;

create function app.report_completion(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with found as materialized (
      select g.*, m::date as month, row_number() over (order by m desc, array_position(array['team', 'role', 'person'], g.level),
        lower(g.who), g.target_id) as place
      from generate_series(date_trunc('month', f.from_day), f.to_day, interval '1 month') m
      cross join lateral app.goals_in(me.entity_id, app.people_seen_by(me.id), m::date, app.my_day(me)) g
      where g.members && f.people
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('who', o.who, 'level', o.level, 'words', o.words, 'month', o.month, 'on_time', o.on_time,
        'late', o.late, 'missed', o.missed, 'status', o.status) order by o.place), '[]')
      from found o where o.place > skip and o.place <= skip + most)));
end $$;

-- What happened at a PC: whose it was is seen by those who see that person, and what is nobody's by the area.
create function app.report_prints(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with found as materialized (
      select j.id, coalesce(l.time_zone, f.zone) as zone, row_number() over (order by j.printed_at desc, j.id) as place
      from public.print_jobs j left join public.locations l on l.id = j.location_id
      where j.entity_id = me.entity_id and j.created_at <= f.known_by and j.printed_at > (select app.kept_from('log'))
        and case when j.person_id is null then j.area_id = any (f.places) else j.person_id = any (f.anywhere) end
        and (f.location_id is null or j.location_id = f.location_id) and (f.area_id is null or j.area_id = f.area_id)
        and j.printed_at > f.from_day::timestamptz - interval '1 day' and j.printed_at < f.to_day::timestamptz + interval '2 days'
        and (j.printed_at at time zone coalesce(l.time_zone, f.zone))::date between f.from_day and f.to_day
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('at', j.printed_at, 'zone', o.zone, 'person', app.full_name(u), 'number', u.user_number,
        'pc', p.number, 'document', j.document, 'printer', j.printer, 'pages', j.pages, 'copies', j.copies) order by o.place), '[]')
      from found o join lateral (select x.* from public.print_jobs x where x.id = o.id limit 1) j on true
      join public.pcs p on p.id = j.pc_id left join public.users u on u.id = j.person_id
      where o.place > skip and o.place <= skip + most)));
end $$;

-- Scans hold the names of files, so they need the right to screen text, as on their own page.
create function app.report_usb(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with rights as materialized (select app.role_may(app.role_of(me.id), 'screen_text.view') as scans),
    mine as (
      select e.id, 'usb' as kind, e.happened_at, e.person_id, e.location_id, e.area_id from public.usb_events e
      where e.entity_id = me.entity_id and e.created_at <= f.known_by and e.happened_at > (select app.kept_from('log'))
        and e.happened_at > f.from_day::timestamptz - interval '1 day' and e.happened_at < f.to_day::timestamptz + interval '2 days'
      union all
      select e.id, 'scan', e.happened_at, e.person_id, e.location_id, e.area_id from public.scan_events e, rights r
      where r.scans and e.entity_id = me.entity_id and e.created_at <= f.known_by and e.happened_at > (select app.kept_from('log'))
        and e.happened_at > f.from_day::timestamptz - interval '1 day' and e.happened_at < f.to_day::timestamptz + interval '2 days'
    ),
    found as materialized (
      select m.id, m.kind, coalesce(l.time_zone, f.zone) as zone, row_number() over (order by m.happened_at desc, m.id) as place
      from mine m left join public.locations l on l.id = m.location_id
      where case when m.person_id is null then m.area_id = any (f.places) else m.person_id = any (f.anywhere) end
        and (f.location_id is null or m.location_id = f.location_id) and (f.area_id is null or m.area_id = f.area_id)
        and (m.happened_at at time zone coalesce(l.time_zone, f.zone))::date between f.from_day and f.to_day
    )
    select jsonb_build_object('found', (select count(*) from found), 'scans', (select r.scans from rights r), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('at', coalesce(b.happened_at, c.happened_at), 'zone', o.zone, 'kind', o.kind,
        'person', app.full_name(u), 'number', u.user_number, 'pc', p.number, 'device', coalesce(b.device, c.scanner),
        'event', case when b.id is not null then case when b.is_plugged_in then 'plugged_in' else 'removed' end end,
        'file', c.file_name) order by o.place), '[]')
      from found o
      left join lateral (select x.* from public.usb_events x where o.kind = 'usb' and x.id = o.id limit 1) b on true
      left join lateral (select x.* from public.scan_events x where o.kind = 'scan' and x.id = o.id limit 1) c on true
      join public.pcs p on p.id = coalesce(b.pc_id, c.pc_id) left join public.users u on u.id = coalesce(b.person_id, c.person_id)
      where o.place > skip and o.place <= skip + most)));
end $$;

create function app.report_live(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with found as materialized (
      select v.id, coalesce(l.time_zone, f.zone) as zone, row_number() over (order by v.started_at desc, v.id) as place
      from public.live_view_sessions v left join public.locations l on l.id = v.location_id
      where v.entity_id = me.entity_id and v.created_at <= f.known_by
        and case when v.person_id is null then v.area_id = any (f.places) else v.person_id = any (f.anywhere) end
        and (f.location_id is null or v.location_id = f.location_id) and (f.area_id is null or v.area_id = f.area_id)
        and v.started_at > f.from_day::timestamptz - interval '1 day' and v.started_at < f.to_day::timestamptz + interval '2 days'
        and (v.started_at at time zone coalesce(l.time_zone, f.zone))::date between f.from_day and f.to_day
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('at', v.started_at, 'zone', o.zone, 'viewer', app.full_name(w), 'person', app.full_name(u),
        'number', u.user_number, 'pc', p.number, 'kind', v.kind, 'seconds', case when v.ended_at is not null then
          round(extract(epoch from v.ended_at - v.started_at)) end) order by o.place), '[]')
      from found o join lateral (select x.* from public.live_view_sessions x where x.id = o.id limit 1) v on true
      join public.users w on w.id = v.viewer_id
      join public.pcs p on p.id = v.pc_id left join public.users u on u.id = v.person_id
      where o.place > skip and o.place <= skip + most)));
end $$;

create function app.report_private(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with found as materialized (
      select d.day, d.private_min, app.full_name(u) as name, u.user_number, u.title,
        row_number() over (order by d.day desc, lower(app.full_name(u)), u.user_number) as place
      from public.daily_summaries d join public.users u on u.id = d.person_id
      where d.entity_id = me.entity_id and d.person_id = any (f.people) and u.is_monitored and d.private_min > 0
        and d.day between f.from_day and f.to_day
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('day', o.day, 'person', o.name, 'number', o.user_number, 'title', o.title, 'private', o.private_min,
        'limit', e.private_limit_minutes) order by o.place), '[]')
      from found o, public.entities e where e.id = me.entity_id and o.place > skip and o.place <= skip + most)));
end $$;

create function app.report_pcs(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with found as materialized (
      select p.id, row_number() over (order by p.sequence) as place from public.pcs p
      where p.entity_id = me.entity_id and p.removed_at is null
        and case when p.person_id is not null then p.person_id = any (f.anywhere)
          else p.area_id = any (f.places) or (p.area_id is null and not f.narrowed and app.sees_all(me))
            or exists (select from public.pc_accounts a where a.entity_id = me.entity_id and a.pc_id = p.id and a.person_id = any (f.anywhere)) end
        and (f.location_id is null or p.location_id = f.location_id) and (f.area_id is null or p.area_id = f.area_id)
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('pc', p.number, 'windows_name', p.windows_name, 'use', p.pc_use, 'person', app.full_name(u),
        'location', l.name, 'area', a.name, 'seat', p.seat_state, 'version', p.program_version, 'last_seen_at', p.last_seen_at,
        'zone', coalesce(l.time_zone, f.zone), 'windows', coalesce(h.windows, p.windows_version), 'make', h.make, 'model', h.model,
        'processor', h.processor, 'memory_mb', h.memory_mb, 'disks', h.disks) order by o.place), '[]')
      from found o join public.pcs p on p.id = o.id left join public.users u on u.id = p.person_id
      left join public.locations l on l.id = p.location_id left join public.areas a on a.id = p.area_id
      left join lateral (select h.* from public.pc_hardware h where h.entity_id = me.entity_id and h.pc_id = p.id order by h.seen_from desc, h.id limit 1) h on true
      where o.place > skip and o.place <= skip + most)));
end $$;

------------------------------------------------------------------------------------------------------------ running one

-- The names of what was chosen, for the head of a file and for the audit trail. The filters are checked before.
create function app.chosen_names(customer uuid, filters jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'person', (select app.full_name(u) from public.users u where u.entity_id = customer and u.user_number = filters ->> 'person'),
    'team', (select t.name from public.teams t where t.entity_id = customer and t.id::text = lower(filters ->> 'team')),
    'location', (select l.name from public.locations l where l.entity_id = customer and l.id::text = lower(filters ->> 'location')),
    'area', (select a.name from public.areas a where a.entity_id = customer and a.id::text = lower(filters ->> 'area')),
    'project', (select p.code || ' ' || p.name from public.projects p where p.entity_id = customer and p.code = filters ->> 'project'),
    'task', (select t.code || ' ' || t.title from public.tasks t where t.entity_id = customer and t.code = filters ->> 'task')));
$$;

-- Any report, for one reader. A plan made for a manager of five is slow for an Admin of thousands, so each time gets its own.
-- A file is asked for in parts of the days, each as it was known at one moment: a year in one piece takes too long, and
-- what arrives meanwhile would move the rows. The filters still go by all of the days.
create function app.run_report(me public.users, report text, filters jsonb, skip int, most int, part daterange default null,
  known_by timestamptz default null) returns jsonb
language plpgsql stable set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  f app.report_filter;
  answer jsonb;
begin
  if report is null or not report = any (app.reports_of(me)) then
    raise exception 'forbidden';
  end if;
  f := app.report_filter_of(me, coalesce(filters, '{}'));
  f.known_by := coalesce(known_by, f.known_by);
  f.from_day := greatest(f.from_day, lower(part));
  f.to_day := least(f.to_day, upper(part) - 1);
  execute format('select app.%I($1, $2, $3, $4)',
      case when report = 'attendance' and f.one_person is not null then 'report_days' else 'report_' || report end)
    into answer using me, f, skip, most;
  return answer || jsonb_build_object('from', f.from_day, 'to', f.to_day, 'one_person', f.one_person is not null,
    'chosen', app.chosen_names(me.entity_id, filters));
end $$;

create function app.most_report_rows() returns int
language sql immutable set search_path = '' as $$ select 100000; $$;

-- As many rows as a file made in the background may have. It can be made well within the scheduler's 5 minutes.
create function app.most_file_rows() returns int
language sql immutable set search_path = '' as $$ select 1000000; $$;

-- One page of a report, or of a part of its days.
create function public.report_run(report text, filters jsonb default '{}', page int default 1, per_page int default 50,
  part_from date default null, part_to date default null, known_by timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('reports.view');
begin
  perform app.need(per_page between 1 and 25000, 'per_page');
  perform app.need(coalesce(part_from <= part_to, true), 'part_to');
  return (select r.answer || jsonb_build_object('large', (r.answer ->> 'found')::int > app.most_report_rows())
    from (select app.run_report(me, report, filters, (least(greatest(page, 1), 1000000) - 1) * per_page, per_page,
      daterange(part_from, part_to, '[]'), known_by) as answer) r);
end $$;

-- What the boxes above a report offer, and which reports there are.
create function public.report_choices(in_project text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('reports.view');
  people constant uuid[] := app.my_person_ids();
  project uuid;
begin
  project := (select p.id from public.projects p where p.entity_id = me.entity_id and p.code = in_project
    and p.id in (select app.project_ids_seen_by(me.id)));
  return jsonb_build_object('reports', to_jsonb(app.reports_of(me)),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', u.user_number, 'name', app.full_name(u)) order by lower(app.full_name(u)), u.user_number), '[]')
      from public.users u where u.entity_id = me.entity_id and u.id = any (people)),
    'teams', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name)), '[]')
      from public.teams t where t.entity_id = me.entity_id and t.id = any (app.my_team_ids())),
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'areas', (
        select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name) order by lower(a.name)), '[]')
        from public.areas a where a.entity_id = me.entity_id and a.location_id = l.id and a.id = any (app.my_area_ids()))) order by lower(l.name)), '[]')
      from public.locations l where l.entity_id = me.entity_id and l.id = any (app.my_location_ids())),
    'projects', (select coalesce(jsonb_agg(jsonb_build_object('id', p.code, 'name', p.name) order by app.code_order(p.code) collate "C"), '[]')
      from public.projects p where p.entity_id = me.entity_id and p.id in (select app.project_ids_seen_by(me.id))),
    -- Of the chosen project alone, or else those without a project: a company can have a hundred thousand.
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.code, 'name', t.title) order by app.code_order(t.code) collate "C"), '[]')
      from (select t.code, t.title from public.tasks t where t.entity_id = me.entity_id and t.project_id is not distinct from project and t.archived_at is null
        and t.id in (select app.task_ids_seen_by(me.id)) order by t.sequence desc limit 1000) t));
end $$;

---------------------------------------------------------------------------------------------- the weekly scorecard (S40)

-- One row for each person: their week, the tasks they finished and what the check still asks about them.
create function app.scorecard(me public.users, week date, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  seen constant uuid[] := app.people_seen_by(me.id);
  works constant boolean := (app.work_person(me.id)).id is not null;
  flags constant boolean := works and app.role_may(app.role_of(me.id), 'checks.view');
  tasks constant uuid[] := case when works then array(select app.task_ids_seen_by(me.id)) end;
begin
  return (
    with found as materialized (
      select u.id, app.full_name(u) as name, u.user_number, u.title, l.time_zone, d.*,
        row_number() over (order by lower(app.full_name(u)), u.user_number) as place
      from public.users u join public.locations l on l.id = u.home_location_id
      left join lateral (select count(*) as days, sum(s.worked_min) as worked, sum(s.productive_min) as productive,
          count(*) filter (where s.is_late) as late
        from public.daily_summaries s where s.entity_id = me.entity_id and s.person_id = u.id and s.day between week and week + 6
          and s.first_at is not null) d on true
      where u.entity_id = me.entity_id and u.id = any (seen) and u.is_monitored and (u.status <> 'deactivated' or d.days > 0)
    )
    select jsonb_build_object('week', week, 'found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('number', o.user_number, 'person', o.name, 'title', o.title, 'days', o.days,
        'worked', o.worked, 'productive', o.productive, 'late', case when o.days > 0 then o.late end,
        'done', t.done, 'on_time', t.on_time, 'flags', g.flags) order by o.place), '[]')
      from found o
      left join lateral (select count(*) as done, count(*) filter (where t.due_on is null or (t.completed_at at time zone o.time_zone)::date <= t.due_on) as on_time
        from public.tasks t where t.entity_id = me.entity_id and t.assignee_id = o.id and t.id = any (tasks)
          and t.completed_at >= week::timestamp at time zone o.time_zone and t.completed_at < (week + 7)::timestamp at time zone o.time_zone
        having works) t on true
      left join lateral (select (select count(*) from public.task_checks c where c.entity_id = me.entity_id and c.person_id = o.id
            and c.day between week and week + 6 and c.state = 'open' and c.task_id = any (tasks))
          + (select count(*) from public.timer_entries e where e.entity_id = me.entity_id and e.person_id = o.id and e.stop_reason = 'safety'
            and e.edited_by is null and e.task_id = any (tasks) and e.started_at > week::timestamptz - interval '2 days'
            and e.started_at < week::timestamptz + interval '9 days'
            and app.is_within(o.id, e.started_at, o.time_zone, week, week + 6)) as flags
        -- Nobody reads that they were flagged.
        where flags and o.id <> me.id) g on true
      where o.place > skip and o.place <= skip + most)));
end $$;
create function public.scorecard_page(week date default null, page int default 1, per_page int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('reports.view');
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  perform app.need(per_page between 1 and 10000, 'per_page');
  perform app.need(week is null or extract(isodow from week) = 1 and week <= app.my_day(me), 'week');
  return app.scorecard(me, coalesce(week, date_trunc('week', app.my_day(me))::date - 7), (least(greatest(page, 1), 1000000) - 1) * per_page, per_page);
end $$;

--------------------------------------------------------------------------------------------------- files that are made later

-- A report of over 100,000 rows. The server makes the file bit by bit, for the person who asked and with their rights at
-- that moment, and tells them when it is there.
create table public.export_jobs (
  id uuid primary key,
  entity_id uuid not null references public.entities (id),
  asked_by uuid not null,
  report text not null,
  filters jsonb not null default '{}',
  state text not null default 'waiting' check (state in ('waiting', 'ready', 'failed', 'ended')),
  -- As many as there were when the person asked.
  row_count int not null default 0,
  tries int not null default 0,
  busy_until timestamptz,
  file_path text,
  bytes bigint check (bytes >= 0),
  ready_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((state = 'ready') <= (file_path is not null and bytes is not null and ends_at is not null)),
  foreign key (entity_id, asked_by) references public.users (entity_id, id)
);
comment on column public.export_jobs.ends_at is 'The file can be opened for 24 hours. Then it is deleted.';
create index export_jobs_asked_by on public.export_jobs (entity_id, asked_by, created_at);
create index export_jobs_open on public.export_jobs (created_at) where state in ('waiting', 'ready');
create trigger touch before update on public.export_jobs for each row execute function app.touch();
alter table public.export_jobs enable row level security;
create policy export_jobs_read on public.export_jobs for select to authenticated
  using (entity_id = (select app.my_entity_id()) and asked_by = (select app.my_user_id()));
grant select (id, entity_id, asked_by, report, filters, state, bytes, ready_at, ends_at, created_at) on public.export_jobs to authenticated;

-- Written down each time someone takes a report away. The lists that can be downloaded from their own page count as one too.
create function public.report_downloaded(report text, filters jsonb, format text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('reports.view');
begin
  perform app.need(format in ('xlsx', 'pdf'), 'format');
  perform app.need(jsonb_typeof(coalesce(filters, '{}')) = 'object' and char_length(filters::text) < 2000, 'filters');
  if not (report = any (app.reports_of(me)) or (report in ('summary', 'people', 'person', 'scorecard') and app.can('monitoring.view'))) then
    raise exception 'forbidden';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Report downloaded', 'report', null, null,
    coalesce(filters, '{}') || app.chosen_names(me.entity_id, filters), report || ' · ' || format);
end $$;

create function public.report_make(id uuid, report text, filters jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('reports.view');
  answer jsonb;
begin
  perform app.need(report_make.id is not null, 'id');
  perform app.need(jsonb_typeof(coalesce(filters, '{}')) = 'object' and char_length(filters::text) < 2000, 'filters');
  -- It says no to a report or a filter that isn't theirs, before anything is promised.
  answer := app.run_report(me, report, filters, 0, 0);
  if (answer ->> 'found')::int > app.most_file_rows() then
    raise exception 'too_many_rows';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('export ' || me.id, 0));
  if exists (select from public.export_jobs j where j.id = report_make.id) then
    return;
  elsif (select count(*) from public.export_jobs j where j.entity_id = me.entity_id and j.asked_by = me.id and j.state = 'waiting') >= 3 then
    raise exception 'too_many';
  end if;
  -- With its days, so that they are still the same after midnight.
  insert into public.export_jobs (id, entity_id, asked_by, report, row_count, filters)
    values (report_make.id, me.entity_id, me.id, report_make.report, (answer ->> 'found')::int,
      coalesce(report_make.filters, '{}') || jsonb_build_object('from', answer -> 'from', 'to', answer -> 'to'));
  perform app.write_audit(me.entity_id, me.id, 'Report downloaded', 'report', null, null,
    coalesce(filters, '{}') || app.chosen_names(me.entity_id, filters), report || ' · xlsx');
end $$;

-- The server's part. It takes one that waits, for 5 minutes. Someone else may take it after that, 3 times at most.
create function public.export_take() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  job public.export_jobs;
begin
  select j.* into job from public.export_jobs j where j.state = 'waiting' and coalesce(j.busy_until < now(), true) and j.tries < 3
    order by j.created_at limit 1 for update skip locked;
  if job.id is null then
    return null;
  end if;
  -- A file that an earlier try left is deleted.
  insert into app.old_files (path, delete_after) select job.file_path, now() + interval '10 minutes' where job.file_path is not null
    on conflict do nothing;
  update public.export_jobs j set tries = j.tries + 1, busy_until = now() + interval '5 minutes',
      file_path = format('%s/exports/%s.xlsx', j.entity_id, gen_random_uuid())
    where j.id = job.id returning j.* into job;
  return jsonb_build_object('id', job.id, 'report', job.report, 'path', job.file_path, 'rows', job.row_count,
    'from', job.filters -> 'from', 'to', job.filters -> 'to', 'now', clock_timestamp(),
    'time_zone', coalesce(app.zone_of(job.asked_by, null), 'Asia/Kolkata'),
    'company', (select e.name from public.entities e where e.id = job.entity_id),
    'words', (select coalesce(jsonb_agg(jsonb_build_object('word', t.word, 'singular', t.singular, 'plural', t.plural)), '[]')
      from public.terminology t where t.entity_id = job.entity_id));
end $$;

create function public.export_rows(job uuid, page int, per_page int, part_from date, part_to date, known_by timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  asked public.export_jobs;
  who public.users;
begin
  select j.* into asked from public.export_jobs j where j.id = export_rows.job and j.state = 'waiting' and j.busy_until > now();
  if asked.id is null then
    raise exception 'not_found';
  end if;
  select u.* into who from public.users u where u.id = asked.asked_by;
  return app.run_report(who, asked.report, asked.filters, (page - 1) * per_page, per_page, daterange(part_from, part_to, '[]'), known_by);
end $$;

create function public.export_done(job uuid, path text, bytes bigint) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  done public.export_jobs;
begin
  update public.export_jobs j set state = 'ready', bytes = export_done.bytes, ready_at = now(), ends_at = now() + interval '24 hours', busy_until = null
    where j.id = export_done.job and j.state = 'waiting' and j.file_path = export_done.path returning j.* into done;
  if done.id is not null then
    perform app.notify(done.asked_by, 'report_ready', jsonb_build_object('name', done.report), '/rep-file-' || done.id);
  end if;
end $$;

-- Where a finished file is, for the person who asked for it, while they may still open that report.
create function public.export_open(id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('reports.view');
begin
  return (select jsonb_build_object('path', j.file_path, 'report', j.report, 'made_on', (j.ready_at at time zone coalesce(app.zone_of(me.id, null), 'Asia/Kolkata'))::date)
    from public.export_jobs j where j.id = export_open.id and j.entity_id = me.entity_id and j.asked_by = me.id and j.state = 'ready' and j.ends_at > now()
      and j.report = any (app.reports_of(me)));
end $$;

-- Ends what is over: files after 24 hours, and a report that couldn't be made 3 times.
create function app.job_exports() returns text
language plpgsql volatile set search_path = '' as $$
declare
  one public.export_jobs;
begin
  for one in select j.* from public.export_jobs j
    where (j.state = 'ready' and j.ends_at <= now()) or (j.state = 'waiting' and j.tries >= 3 and j.busy_until < now())
    order by j.id limit 100 for update skip locked
  loop
    insert into app.old_files (path, delete_after) values (one.file_path, now()) on conflict do nothing;
    update public.export_jobs j set state = case when one.state = 'ready' then 'ended' else 'failed' end, busy_until = null where j.id = one.id;
    if one.state = 'waiting' then
      perform app.notify(one.asked_by, 'report_failed', jsonb_build_object('name', one.report), '/report-' || one.report);
    end if;
  end loop;
  return null;
end $$;
insert into app.jobs (name) values ('exports');

grant execute on function public.target_save(jsonb), public.targets_page(int, int), public.report_run(text, jsonb, int, int, date, date, timestamptz),
  public.report_choices(text), public.scorecard_page(date, int, int), public.report_downloaded(text, jsonb, text),
  public.report_make(uuid, text, jsonb), public.export_open(uuid) to authenticated;
grant execute on function public.export_take(), public.export_rows(uuid, int, int, date, date, timestamptz), public.export_done(uuid, text, bigint) to service_role;
