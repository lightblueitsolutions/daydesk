-- The task-vs-activity check (M24): the apps and websites used while a task timer runs, against what is expected on the task.

alter table public.entities
  add column task_check_on boolean not null default true,
  add column task_check_from timestamptz,
  add column check_long_minutes int not null default 10 check (check_long_minutes between 1 and 120),
  add column check_short_minutes int not null default 2 check (check_short_minutes between 1 and 60);
comment on column public.entities.task_check_from is 'When the check was last switched on again. What was before that isn''t checked.';
comment on column public.entities.check_long_minutes is 'How long an app may be used that is allowed but not expected.';
comment on column public.entities.check_short_minutes is 'How long an app may be used that is on no allowed list.';
alter table public.users add column task_check_from timestamptz;
comment on column public.users.task_check_from is 'When the check was last switched on again for this person.';

create function app.check_begins_again() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.task_check_from := app.clock();
  return new;
end $$;
create trigger check_begins_again before update of task_check_on on public.entities for each row
  when (new.task_check_on and not old.task_check_on) execute function app.check_begins_again();
create trigger check_begins_again before update of task_check_on on public.users for each row
  when (new.task_check_on and not old.task_check_on) execute function app.check_begins_again();

create table public.expected_apps (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  project_id uuid,
  task_id uuid,
  name text not null check (name = trim(name) and char_length(name) between 1 and 253),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(project_id, task_id) = 1),
  foreign key (entity_id, project_id) references public.projects (entity_id, id) on delete cascade,
  foreign key (entity_id, task_id) references public.tasks (entity_id, id) on delete cascade
);
comment on table public.expected_apps is 'Apps and websites expected on a project or a task. A task adds to the list of its project.';
create unique index expected_apps_project on public.expected_apps (entity_id, project_id, lower(name));
create unique index expected_apps_task on public.expected_apps (entity_id, task_id, lower(name));
create trigger touch before update on public.expected_apps for each row execute function app.touch();

create table public.check_limits (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  team_id uuid,
  person_id uuid,
  task_id uuid,
  long_minutes int check (long_minutes between 1 and 120),
  short_minutes int check (short_minutes between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(team_id, person_id, task_id) = 1),
  check (num_nonnulls(long_minutes, short_minutes) > 0),
  unique (entity_id, team_id),
  unique (entity_id, person_id),
  unique (entity_id, task_id),
  foreign key (entity_id, team_id) references public.teams (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id) on delete cascade,
  foreign key (entity_id, task_id) references public.tasks (entity_id, id) on delete cascade
);
comment on table public.check_limits is 'Limits that differ from the company''s. The one of the task counts first, then the person''s, then the team''s.';
create trigger touch before update on public.check_limits for each row execute function app.touch();

create table public.task_checks (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  timer_entry_id uuid not null,
  task_id uuid not null,
  person_id uuid not null,
  day date not null,
  app_or_site text not null check (char_length(app_or_site) between 1 and 253),
  minutes int not null check (minutes > 0),
  tier text not null check (tier in ('not_allowed', 'allowed_not_expected', 'expected', 'private')),
  state text not null check (state in ('open', 'accepted_once', 'added_to_list', 'fine')),
  is_work_account boolean not null default false,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((state = 'fine') = (tier in ('expected', 'private'))),
  check ((state in ('accepted_once', 'added_to_list')) = (decided_by is not null and decided_at is not null)),
  unique (entity_id, timer_entry_id, tier, app_or_site),
  foreign key (entity_id, timer_entry_id) references public.timer_entries (entity_id, id) on delete cascade,
  foreign key (entity_id, task_id) references public.tasks (entity_id, id),
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, decided_by) references public.users (entity_id, id)
);
comment on table public.task_checks is 'What the check found in each timer. It stays with the Work data after the activity behind it is gone.';
comment on column public.task_checks.day is 'The day on which the timer began, for the person.';
comment on column public.task_checks.is_work_account is 'Seen in the work account of a PC that belongs to the employee.';
create index task_checks_open on public.task_checks (entity_id, day) where state = 'open';
create index task_checks_day on public.task_checks (entity_id, day, person_id);
create index task_checks_person on public.task_checks (entity_id, person_id);
create index task_checks_task on public.task_checks (entity_id, task_id);
create index task_checks_decided_by on public.task_checks (entity_id, decided_by);
create trigger touch before update on public.task_checks for each row execute function app.touch();

-- Nobody reads what the check found about themselves, whatever their role.
alter table public.expected_apps enable row level security;
alter table public.check_limits enable row level security;
alter table public.task_checks enable row level security;
create policy expected_apps_read on public.expected_apps for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('checks.view'))
    and (project_id in (select app.my_project_ids()) or task_id in (select app.my_task_ids())));
create policy check_limits_read on public.check_limits for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('checks.view'))
    and (team_id = any ((select app.my_team_ids())::uuid[]) or person_id = any ((select app.my_person_ids())::uuid[])
      or task_id in (select app.my_task_ids())));
create policy task_checks_read on public.task_checks for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('checks.view'))
    and person_id = any ((select app.my_person_ids())::uuid[]) and person_id <> (select app.my_user_id())
    and task_id in (select app.my_task_ids()));
grant select on public.expected_apps, public.check_limits, public.task_checks to authenticated;

-- When each timer was last checked. Apart from the timer itself, so that the check never holds one that someone stops.
create table app.checked_timers (
  timer_id uuid primary key references public.timer_entries (id) on delete cascade,
  checked_at timestamptz not null
);
create index timer_entries_started on public.timer_entries (started_at);
create index timer_entries_forgotten on public.timer_entries (entity_id, started_at) where stop_reason = 'safety';

------------------------------------------------------------------------------------------------------------- the check

-- An app or website as it is kept on a list: a typed address becomes its website.
create function app.expected_name(typed text) returns text
language sql immutable set search_path = '' as $$
  select case when site is not null and (trim(typed) ~ '[/]' or lower(site) = lower(app.without_www(trim(typed)))
      and trim(typed) = lower(trim(typed)) or trim(typed) ~* '^www\.') then site else trim(typed) end
  from (select app.without_www(app.site_of(trim(typed))) as site) s;
$$;

-- Whether a list names this app, or this website or one that it is a part of.
create function app.is_expected(names text[], kind text, name text) returns boolean
language sql immutable set search_path = '' as $$
  select exists (select from unnest(names) n (name)
    where case when is_expected.kind = 'app' then lower(n.name) = lower(is_expected.name)
      else lower(n.name) = is_expected.name
        or (n.name like '%_._%' and right(is_expected.name, length(n.name) + 1) = '.' || lower(n.name)) end);
$$;

create function app.expected_on(task public.tasks) returns text[]
language sql stable set search_path = '' as $$
  select array(select x.name from public.expected_apps x
    where x.entity_id = task.entity_id and (x.task_id = task.id or x.project_id = task.project_id));
$$;

-- Whether what this person does is checked at all: not when it is switched off, and never without a PC of their own.
create function app.is_checked(person public.users) returns boolean
language sql stable set search_path = '' as $$
  select person.is_monitored and person.task_check_on
    and (select e.task_check_on from public.entities e where e.id = person.entity_id)
    and exists (select from app.pcs_of(person.id) p where p.pc_use in ('personal', 'multi_user'));
$$;

-- How long an app may be used: the task says so, or the person, or the more allowing one of their teams, or the company.
create function app.limits_for(person public.users, task public.tasks, out long_minutes int, out short_minutes int)
language sql stable set search_path = '' as $$
  select coalesce(t.long_minutes, p.long_minutes, m.long_minutes, e.check_long_minutes),
    coalesce(t.short_minutes, p.short_minutes, m.short_minutes, e.check_short_minutes)
  from public.entities e
  left join public.check_limits t on t.entity_id = e.id and t.task_id = task.id
  left join public.check_limits p on p.entity_id = e.id and p.person_id = person.id
  left join lateral (
    select max(l.long_minutes) as long_minutes, max(l.short_minutes) as short_minutes
    from public.team_members g join public.check_limits l on l.entity_id = g.entity_id and l.team_id = g.team_id
    where g.entity_id = e.id and g.user_id = person.id) m on true
  where e.id = person.entity_id;
$$;

-- Compares one timer with what the person's PCs sent. What a manager has decided stays as it is.
create function app.check_timer(entry public.timer_entries) returns void
language plpgsql volatile set search_path = '' as $$
declare
  person constant public.users := (select u from public.users u where u.id = entry.person_id);
  task constant public.tasks := (select t from public.tasks t where t.id = entry.task_id);
  begins constant timestamptz := greatest(entry.started_at, person.task_check_from,
    (select e.task_check_from from public.entities e where e.id = entry.entity_id));
  hours constant tstzrange := tstzrange(begins, greatest(begins, coalesce(entry.ended_at, app.clock())));
  names constant text[] := app.expected_on(task);
  limits record;
  on_times tstzmultirange;
  found_now jsonb;
begin
  -- Without an expected list there is nothing to compare with.
  if not app.is_checked(person) or names = '{}' or isempty(hours) then
    return;
  end if;
  limits := app.limits_for(person, task);
  on_times := (select coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, upper(hours)))), '{}') * tstzmultirange(hours)
    from public.timer_segments s
    where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind = 'work');

  with whole as (
    select tstzrange(date_trunc('minute', lower(hours)), upper(hours)) as hours
  ),
  minutes as materialized (
    -- The part of each minute in which the timer ran.
    select m.minute_at, m.state, m.pc_id, (
      select coalesce(sum(extract(epoch from upper(r) - lower(r))), 0) / 60
      from unnest(on_times * tstzmultirange(tstzrange(m.minute_at, m.minute_at + interval '1 minute'))) r) as share
    from whole w, app.minutes_of(entry.entity_id, entry.person_id, null, w.hours) m
  ),
  used as (
    select a.kind, a.name, sum(a.seconds * m.share) as seconds, bool_or(coalesce(w.ownership = 'employee', false)) as is_work_account
    from whole, app.apps_of(entry.entity_id, entry.person_id, null, whole.hours) a
    join minutes m on m.minute_at = a.minute_at and m.share > 0
    left join lateral (
      select s.ownership from public.pc_assignments s
      where s.entity_id = entry.entity_id and s.pc_id = m.pc_id and s.account_id is null and s.starts_at <= a.minute_at
      order by s.starts_at desc limit 1) w on true
    group by a.kind, a.name
  ),
  judged as (
    select u.*, case when app.is_expected(names, u.kind, u.name) then 'expected'
      when j.verdict = 'unproductive' then 'not_allowed'
      -- Neutral is also the word for what is on no list at all.
      when j.verdict = 'neutral' and not app.is_listed(entry.entity_id, entry.person_id, u.kind, u.name) then 'not_allowed'
      else 'allowed_not_expected' end as tier
    from used u
    join app.judge_names(entry.entity_id, app.teams_of(entry.entity_id, entry.person_id),
      (select array_agg(k.kind order by k.kind, k.name) from used k), (select array_agg(k.name order by k.kind, k.name) from used k)) j
      on j.kind = u.kind and j.name = u.name
  ),
  results as (
    select j.name, j.tier, max(j.seconds) as seconds, bool_or(j.is_work_account) as is_work_account from judged j
    where j.seconds > 60 * case j.tier when 'not_allowed' then limits.short_minutes else limits.long_minutes end
    group by j.name, j.tier
    union all
    select 'Private time', 'private', sum(m.share) * 60, false from minutes m where m.state = 'private' having round(sum(m.share) * 60) > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'tier', r.tier, 'minutes', ceil(round(r.seconds) / 60),
    'is_work_account', r.is_work_account)), '[]') into found_now from results r;

  -- What was found before the check was switched off and on again stays. This look doesn't reach that far back.
  delete from public.task_checks c
    where c.entity_id = entry.entity_id and c.timer_entry_id = entry.id and c.state in ('open', 'fine') and begins = entry.started_at
      and not exists (select from jsonb_to_recordset(found_now) f (name text, tier text)
        where f.name = c.app_or_site and f.tier = c.tier);
  insert into public.task_checks (entity_id, timer_entry_id, task_id, person_id, day, app_or_site, minutes, tier, state, is_work_account)
    select entry.entity_id, entry.id, entry.task_id, entry.person_id, app.day_of(entry.person_id, null, entry.started_at), f.name,
      f.minutes, f.tier, case when f.tier in ('expected', 'private') then 'fine' else 'open' end, f.is_work_account
    from jsonb_to_recordset(found_now) f (name text, tier text, minutes int, is_work_account boolean)
    where not exists (select from public.task_checks c
      where c.entity_id = entry.entity_id and c.timer_entry_id = entry.id and c.app_or_site = f.name
        and c.state in ('accepted_once', 'added_to_list'))
    on conflict (entity_id, timer_entry_id, tier, app_or_site) do update
      set minutes = case when begins = entry.started_at then excluded.minutes else greatest(task_checks.minutes, excluded.minutes) end,
        is_work_account = excluded.is_work_account
      where task_checks.state in ('open', 'fine');
end $$;

-- Whether the company's list or one of the person's teams names this app or website, whatever it says about it.
create function app.is_listed(customer uuid, person uuid, kind text, name text) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select from public.productivity_items i
    join public.productivity_groups g on g.entity_id = customer and g.id = i.group_id
      and (g.team_id is null or g.team_id = any (app.teams_of(customer, person)))
    where i.entity_id = customer and i.kind = is_listed.kind and lower(i.name) = any (
      case when is_listed.kind = 'app' then array[lower(is_listed.name)] else (
        select array_agg(array_to_string(p.parts[n:], '.'))
        from (select string_to_array(lower(is_listed.name), '.') as parts) p,
          generate_series(1, cardinality(p.parts)) n) end));
$$;

-- Each timer every 15 minutes while it runs, and again when its day changes: PCs without internet send up to a week
-- later. While that day still goes on, an hour lies between two looks at a timer that ended. After two seconds the rest
-- waits for the next minute: what runs or just ended first, then the longest waiting.
create function app.job_task_checks() returns text
language plpgsql volatile set search_path = '' as $$
declare
  waiting uuid;
  entry public.timer_entries;
  problem text;
  at constant timestamptz := app.clock();
  began constant timestamptz := clock_timestamp();
begin
  for waiting in
    select e.id from public.timer_entries e
    left join app.checked_timers c on c.timer_id = e.id
    cross join lateral (select coalesce(e.ended_at, 'infinity') > c.checked_at - interval '20 minutes' as is_fresh) f
    where e.started_at > at - interval '10 days' and (c.checked_at is null or (c.checked_at <= at - interval '15 minutes'
      and (f.is_fresh or exists (
        select from public.daily_summaries d
        where d.entity_id = e.entity_id and d.person_id = e.person_id and d.updated_at > c.checked_at
          and d.day between (e.started_at - interval '1 day')::date and (e.ended_at + interval '1 day')::date
          and coalesce(d.day_from < e.ended_at and d.day_to > e.started_at, true)
          and (coalesce(d.day_to, at) <= at or c.checked_at <= at - interval '1 hour')))))
    order by coalesce(f.is_fresh, true) desc, c.checked_at nulls first, e.started_at
  loop
    exit when clock_timestamp() > began + interval '2 seconds';
    begin
      -- Read again now: someone may have corrected it meanwhile.
      select e.* into entry from public.timer_entries e where e.id = waiting for key share;
      continue when entry.id is null;
      insert into app.checked_timers (timer_id, checked_at) values (waiting, at)
        on conflict (timer_id) do update set checked_at = excluded.checked_at;
      perform app.check_timer(entry);
    exception when others then
      -- One that can't be worked out doesn't keep the others waiting.
      problem := sqlstate || ' ' || left(sqlerrm, 150);
      insert into app.checked_timers (timer_id, checked_at) values (waiting, at)
        on conflict (timer_id) do update set checked_at = excluded.checked_at;
    end;
  end loop;
  return problem;
end $$;
insert into app.jobs (name) values ('task_checks');

-- Someone corrected the time, so it is checked again. Until then no undecided result is longer than the timer itself:
-- after a while the activity is gone, and there is nothing to compare with any more.
create function app.check_again() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  lasts constant int := ceil(app.timer_seconds(new.id) / 60);
begin
  delete from app.checked_timers c where c.timer_id = new.id;
  delete from public.task_checks c
    where c.entity_id = new.entity_id and c.timer_entry_id = new.id and c.state in ('open', 'fine') and lasts = 0;
  update public.task_checks c set minutes = lasts
    where c.entity_id = new.entity_id and c.timer_entry_id = new.id and c.state in ('open', 'fine') and c.minutes > lasts;
  return null;
end $$;
create trigger check_again after update of edited_by, edit_reason on public.timer_entries for each row
  execute function app.check_again();

-- The next copy of a task that repeats expects the same apps, has the same limits, and pauses in the same way.
create or replace function app.copy_task(source public.tasks, repeating public.recurrences, day date, shift int, parent uuid, assignee uuid)
returns public.tasks
language plpgsql volatile set search_path = '' as $$
declare
  copy public.tasks := source;
begin
  copy.id := gen_random_uuid();
  copy.parent_id := parent;
  copy.sequence := case when source.project_id is null then app.next_number(source.entity_id, 'task')
    else app.next_task_number(source.project_id) end;
  copy.code := case when source.project_id is null then 'TSK-' || app.padded(copy.sequence, 4)
    else (select p.code from public.projects p where p.id = source.project_id) || '-TSK-' || app.padded(copy.sequence, 3) end;
  insert into public.tasks (id, entity_id, project_id, board_id, parent_id, sequence, code, type_id, title, description,
      priority, assignee_id, created_by, start_on, due_on, estimate_min, is_billable, idle_pause, recurrence_id, copy_for)
    values (copy.id, copy.entity_id, copy.project_id, copy.board_id, copy.parent_id, copy.sequence, copy.code, copy.type_id,
      copy.title, copy.description, copy.priority, assignee, repeating.created_by, source.start_on + shift,
      source.due_on + shift, copy.estimate_min, copy.is_billable, copy.idle_pause, case when parent is null then repeating.id end,
      case when parent is null then day end)
    returning * into copy;
  insert into public.task_labels (entity_id, task_id, label)
    select l.entity_id, copy.id, l.label from public.task_labels l where l.entity_id = source.entity_id and l.task_id = source.id;
  insert into public.task_watchers (entity_id, task_id, person_id)
    select w.entity_id, copy.id, w.person_id from public.task_watchers w
    where w.entity_id = source.entity_id and w.task_id = source.id;
  insert into public.checklists (entity_id, task_id, words, place)
    select c.entity_id, copy.id, c.words, c.place from public.checklists c
    where c.entity_id = source.entity_id and c.task_id = source.id;
  insert into public.custom_values (entity_id, task_id, field_id, value)
    select v.entity_id, copy.id, v.field_id, v.value from public.custom_values v
    where v.entity_id = source.entity_id and v.task_id = source.id;
  insert into public.expected_apps (entity_id, task_id, name)
    select x.entity_id, copy.id, x.name from public.expected_apps x
    where x.entity_id = source.entity_id and x.task_id = source.id order by x.created_at;
  insert into public.check_limits (entity_id, task_id, long_minutes, short_minutes)
    select l.entity_id, copy.id, l.long_minutes, l.short_minutes from public.check_limits l
    where l.entity_id = source.entity_id and l.task_id = source.id;
  insert into public.task_history (entity_id, task_id, actor_name, field) values (copy.entity_id, copy.id, 'DayDesk', 'created');
  perform app.write_audit(copy.entity_id, null, 'Task added', 'task', copy.id, null, app.task_details(copy),
    app.task_name(copy) || ' · a copy of ' || source.code, 'system');
  return copy;
end $$;

----------------------------------------------------------------------------------------------------------- the choices

create function app.need_check_right(right_name text) returns public.users
language plpgsql stable set search_path = '' as $$
declare
  me constant public.users := app.need_work();
begin
  if not app.can(right_name) then
    raise exception 'not_yours';
  end if;
  return me;
end $$;

-- The whole expected list of a project, one name for each line.
create function public.expected_save(project_id uuid, names text[]) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_check_right('checks.decide');
  project public.projects;
  wanted text[];
  was text[];
begin
  if expected_save.project_id in (select app.project_ids_seen_by(me.id)) then
    select p.* into project from public.projects p where p.id = expected_save.project_id for no key update;
  end if;
  if project.id is null then
    raise exception 'not_found';
  elsif not app.runs_project(me, project.id) then
    raise exception 'not_yours';
  end if;
  select coalesce(array_agg(n.name order by n.place), '{}') into wanted from (
    select distinct on (lower(l.name)) l.name, l.place
    from (select app.expected_name(t.typed) as name, t.place from unnest(names) with ordinality t (typed, place)) l
    where l.name <> '' order by lower(l.name), l.place) n;
  perform app.need(cardinality(wanted) <= 100
    and not exists (select from unnest(wanted) n (name) where char_length(n.name) > 120), 'names');
  was := array(select x.name from public.expected_apps x
    where x.entity_id = me.entity_id and x.project_id = project.id order by x.created_at);
  if was = wanted then
    return;
  end if;
  delete from public.expected_apps x where x.entity_id = me.entity_id and x.project_id = project.id;
  insert into public.expected_apps (entity_id, project_id, name)
    select me.entity_id, project.id, n.name from unnest(wanted) with ordinality n (name, place) order by n.place;
  perform app.write_audit(me.entity_id, me.id, 'Expected apps changed', 'project', project.id,
    jsonb_build_object('expected', array_to_string(was, ', ')), jsonb_build_object('expected', array_to_string(wanted, ', ')),
    project.code || ' ' || project.name);
end $$;

-- Puts one name on a task's own list, or takes it off.
create function public.expected_change(task_id uuid, name text, put_on boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_check_right('checks.decide');
  task constant public.tasks := app.task_to_change(me, expected_change.task_id, true);
begin
  perform app.typed('name', expected_change.name, 1, 120);
  perform app.expect(me, task, app.expected_name(expected_change.name), put_on);
end $$;

create function app.expect(me public.users, task public.tasks, called text, put_on boolean) returns void
language plpgsql volatile set search_path = '' as $$
begin
  if put_on then
    if (select count(*) from public.expected_apps x where x.entity_id = me.entity_id and x.task_id = task.id) >= 100 then
      raise exception 'limit_reached';
    end if;
    insert into public.expected_apps (entity_id, task_id, name) values (me.entity_id, task.id, called) on conflict do nothing;
  else
    delete from public.expected_apps x where x.entity_id = me.entity_id and x.task_id = task.id and lower(x.name) = lower(called);
  end if;
  if found then
    perform app.write_audit(me.entity_id, me.id, 'Expected apps changed', 'task', task.id,
      case when not put_on then jsonb_build_object('expected', called) end,
      case when put_on then jsonb_build_object('expected', called) end, app.task_name(task));
  end if;
end $$;

-- Decides about one flag: accepted this once, or put on the task's expected list, which also stops it next time.
create function public.check_decide(check_id uuid, choice text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_check_right('checks.decide');
  readable constant uuid[] := app.my_person_ids();
  flag public.task_checks;
  task public.tasks;
begin
  perform app.need(choice in ('accept_once', 'add_to_list'), 'choice');
  select t.* into task from public.tasks t
    where t.id = (select c.task_id from public.task_checks c where c.id = check_id and c.entity_id = me.entity_id
      and c.person_id = any (readable) and c.person_id <> me.id)
      and exists (select from app.task_ids_seen_by(me.id, t.id)) for no key update;
  if task.id is null then
    raise exception 'not_found';
  end if;
  select c.* into flag from public.task_checks c where c.id = check_id for no key update;
  if flag.state is distinct from 'open' then
    raise exception 'decided_already';
  end if;
  if choice = 'add_to_list' then
    if not app.edits_task(me, task) or task.archived_at is not null then
      raise exception 'not_yours';
    end if;
    perform app.expect(me, task, flag.app_or_site, true);
  end if;
  update public.task_checks c set state = case choice when 'accept_once' then 'accepted_once' else 'added_to_list' end,
      decided_by = me.id, decided_at = now() where c.id = flag.id;
  -- What was found, and about whom, stays on the flag itself: that person may be one who reads the audit trail.
  perform app.write_audit(me.entity_id, me.id,
    case choice when 'accept_once' then 'Flag accepted once' else 'Flag added to the expected list' end, 'task_check',
    flag.id, null, null, app.task_name(task));
end $$;

-- The limits of a team, a person or a task. Empty ones follow the next level.
create function public.check_limits_save(kind text, record_id uuid, long_minutes int, short_minutes int) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_check_right('checks.decide');
  readable constant uuid[] := app.my_person_ids();
  called text;
  was public.check_limits;
begin
  perform app.need(kind in ('team', 'person', 'task'), 'kind');
  perform app.need(coalesce(long_minutes between 1 and 120, true), 'long');
  perform app.need(coalesce(short_minutes between 1 and 60, true), 'short');
  if kind = 'task' then
    called := app.task_name(app.task_to_change(me, record_id, true));
  elsif not app.can('checks.switch') then
    raise exception 'not_yours';
  elsif kind = 'team' then
    select t.name into called from public.teams t where t.id = record_id and t.entity_id = me.entity_id for no key update;
  else
    select app.full_name(u) into called from public.users u
      where u.id = record_id and u.entity_id = me.entity_id and u.id = any (readable) for no key update;
  end if;
  if called is null then
    raise exception 'not_found';
  end if;
  delete from public.check_limits l
    where l.entity_id = me.entity_id and coalesce(l.team_id, l.person_id, l.task_id) = record_id returning l.* into was;
  if (was.long_minutes, was.short_minutes) is not distinct from (check_limits_save.long_minutes, check_limits_save.short_minutes)
    and was.id is null then
    return;
  end if;
  if num_nonnulls(check_limits_save.long_minutes, check_limits_save.short_minutes) > 0 then
    insert into public.check_limits (entity_id, team_id, person_id, task_id, long_minutes, short_minutes)
      values (me.entity_id, case kind when 'team' then record_id end, case kind when 'person' then record_id end,
        case kind when 'task' then record_id end, check_limits_save.long_minutes, check_limits_save.short_minutes);
  end if;
  if (was.long_minutes, was.short_minutes) is distinct from (check_limits_save.long_minutes, check_limits_save.short_minutes) then
    perform app.write_audit(me.entity_id, me.id, 'Off-task limits changed', kind, record_id,
      jsonb_build_object('long_limit', was.long_minutes, 'short_limit', was.short_minutes),
      jsonb_build_object('long_limit', check_limits_save.long_minutes, 'short_limit', check_limits_save.short_minutes), called);
  end if;
end $$;

------------------------------------------------------------------------------------------------------------- the pages

create function app.check_line(c public.task_checks, e public.timer_entries) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'from', e.started_at, 'to', e.ended_at, 'app', c.app_or_site, 'minutes', c.minutes,
    'tier', c.tier, 'state', c.state, 'is_work_account', c.is_work_account,
    'decided_by', (select app.full_name(u) from public.users u where u.id = c.decided_by));
$$;

-- What the check found on one day, with the timers that stopped by themselves. Nobody sees what is about themselves.
create function app.found_on(me public.users, on_day date) returns table (started_at timestamptz, person_id uuid, who text,
  task_id uuid, code text, title text, is_open boolean, kept text, name text, line jsonb)
language plpgsql stable set search_path = '' as $$
declare
  readable constant uuid[] := app.my_person_ids();
  seen constant uuid[] := array(select app.task_ids_seen_by(me.id));
begin
  return query
    select e.started_at, u.id, app.full_name(u), t.id, t.code, t.title, c.state = 'open',
      case c.state when 'open' then 'open' when 'accepted_once' then 'accepted' else 'fine' end,
      c.app_or_site, app.check_line(c, e)
    from public.task_checks c
    join public.timer_entries e on e.entity_id = c.entity_id and e.id = c.timer_entry_id
    join public.users u on u.id = c.person_id join public.tasks t on t.id = c.task_id
    where c.entity_id = me.entity_id and c.day = on_day and c.person_id = any (readable) and c.person_id <> me.id
      and c.task_id = any (seen)
    union all
    select e.started_at, u.id, app.full_name(u), t.id, t.code, t.title, e.edited_by is null,
      case when e.edited_by is null then 'open' else 'fine' end, null,
      jsonb_build_object('id', e.id, 'from', e.started_at, 'to', e.ended_at, 'app', null,
        'minutes', round(app.timer_seconds(e.id) / 60)::int, 'tier', 'stopped',
        'state', case when e.edited_by is null then 'open' else 'fine' end, 'is_work_account', false,
        'decided_by', (select app.full_name(b) from public.users b where b.id = e.edited_by))
    from public.timer_entries e
    join public.users u on u.id = e.person_id join public.tasks t on t.id = e.task_id
    where e.entity_id = me.entity_id and e.stop_reason = 'safety' and e.person_id = any (readable) and e.person_id <> me.id
      and e.started_at > on_day::timestamptz - interval '2 days' and e.started_at < on_day::timestamptz + interval '3 days'
      and app.day_of(e.person_id, null, e.started_at) = on_day and e.task_id = any (seen);
end $$;

-- How many flags of one day wait for a decision, for the menu of every page.
create function app.open_flags(me public.users, on_day date) returns int
language plpgsql stable set search_path = '' as $$
declare
  readable constant uuid[] := app.my_person_ids();
  on_tasks uuid[];
  seen uuid[];
begin
  on_tasks := array(
    select c.task_id from public.task_checks c
      where c.entity_id = me.entity_id and c.day = on_day and c.state = 'open' and c.person_id = any (readable) and c.person_id <> me.id
    union all
    select e.task_id from public.timer_entries e
      where e.entity_id = me.entity_id and e.stop_reason = 'safety' and e.edited_by is null
        and e.started_at > on_day::timestamptz - interval '2 days' and e.started_at < on_day::timestamptz + interval '3 days'
        and e.person_id = any (readable) and e.person_id <> me.id and app.day_of(e.person_id, null, e.started_at) = on_day);
  if on_tasks = '{}' then
    return 0;
  end if;
  seen := array(select app.task_ids_seen_by(me.id));
  return (select count(*) from unnest(on_tasks) t (id) where t.id = any (seen));
end $$;

create function public.checks_page(on_day date, show text, page int, per_page int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_check_right('checks.view');
  readable constant uuid[] := app.my_person_ids();
  seen constant uuid[] := array(select app.task_ids_seen_by(me.id));
  size constant int := least(greatest(per_page, 1), 1000);
begin
  perform app.need(show in ('open', 'accepted', 'fine', 'all'), 'show');
  return (
    with found as materialized (select f.* from app.found_on(me, on_day) f),
    shown as (
      select f.*, row_number() over (order by f.started_at, f.who, f.person_id, f.name) as place
      from found f where checks_page.show in ('all', f.kept)
    ),
    people as (
      select u from public.users u where u.entity_id = me.entity_id and u.id = any (readable) and u.id <> me.id
        and u.status = 'active' and (app.work_person(u.id)).id is not null
    )
    select jsonb_build_object('open', (select count(*) from found f where f.is_open),
      'any', exists (select from found), 'found', (select count(*) from shown),
      'long', e.check_long_minutes, 'short', e.check_short_minutes, 'is_on', e.task_check_on,
      'off_for', (select count(*) from people p where not app.is_checked(p.u)),
      'no_list', (
        select count(distinct e.task_id) from public.timer_entries e join public.tasks t on t.id = e.task_id
        where e.entity_id = me.entity_id and e.started_at > on_day::timestamptz - interval '2 days'
          and e.started_at < on_day::timestamptz + interval '3 days' and e.person_id = any (readable) and e.person_id <> me.id
          and app.day_of(e.person_id, null, e.started_at) = on_day and e.task_id = any (seen) and app.expected_on(t) = '{}'),
      'has_pcs', exists (select from people p where (p.u).is_monitored and exists (select from app.pcs_of((p.u).id))),
      'may_decide', app.can('checks.decide'), 'may_edit_time', app.can('timesheets.decide'),
      'lines', (select coalesce(jsonb_agg(s.line || jsonb_build_object('who', s.who, 'code', s.code, 'title', s.title,
            'may_add', s.is_open and s.name is not null and app.can('checks.decide') and exists (select from public.tasks t
              where t.id = s.task_id and t.archived_at is null and app.edits_task(me, t)))
          order by s.place), '[]')
        from shown s where s.place > (greatest(page, 1) - 1) * size and s.place <= greatest(page, 1) * size))
    from public.entities e where e.id = me.entity_id);
end $$;

-- Whose limits this person may change, with the ones they have now.
create function public.check_limits_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_check_right('checks.decide');
  readable constant uuid[] := app.my_person_ids();
  for_all constant boolean := app.can('checks.switch');
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object('kind', o.kind, 'id', o.id, 'name', o.name, 'long', l.long_minutes,
      'short', l.short_minutes) order by o.place, o.turn, o.name), '[]')
    from (
      select 1 as place, '' as turn, 'team' as kind, t.id, t.name from public.teams t where for_all and t.entity_id = me.entity_id
      union all
      select 2, '', 'person', u.id, app.full_name(u) from public.users u
        where for_all and u.entity_id = me.entity_id and u.id = any (readable) and u.status = 'active' and u.has_work_login
      union all
      (select 3, app.code_order(split_part(t.code, '-', 1)), 'task', t.id, app.task_name(t) from public.tasks t
        where t.entity_id = me.entity_id and t.archived_at is null and t.status <> 'done'
          and t.id = any (app.tasks_i_edit(me, array(select app.task_ids_seen_by(me.id))))
        order by t.updated_at desc limit 500)) o
    left join public.check_limits l on l.entity_id = me.entity_id and coalesce(l.team_id, l.person_id, l.task_id) = o.id);
end $$;

-- What the page of a task says about the check, for those who may read that.
create function app.checks_of_task(me public.users, task public.tasks) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  readable uuid[];
begin
  if not app.can('checks.view') then
    return jsonb_build_object('expected', null, 'flags', null);
  end if;
  readable := app.my_person_ids();
  return jsonb_build_object('expected', jsonb_build_object(
      'from_project', (select coalesce(jsonb_agg(x.name order by x.created_at), '[]') from public.expected_apps x
        where x.entity_id = me.entity_id and x.project_id = task.project_id),
      'own', (select coalesce(jsonb_agg(x.name order by x.created_at), '[]') from public.expected_apps x
        where x.entity_id = me.entity_id and x.task_id = task.id),
      'may_edit', app.can('checks.decide') and app.edits_task(me, task)),
    'flags', (select coalesce(jsonb_agg(f.line order by f.at desc), '[]') from (
      select e.started_at as at, app.check_line(c, e) as line
      from public.task_checks c join public.timer_entries e on e.entity_id = c.entity_id and e.id = c.timer_entry_id
      where c.entity_id = me.entity_id and c.task_id = task.id and c.person_id = any (readable) and c.person_id <> me.id
      order by e.started_at desc limit 100) f));
end $$;

-- The pages of a project and a task, and the menu, as they were and with what the check adds.
alter function public.project_page(text) set schema app;
revoke execute on function app.project_page(text) from authenticated;
create function public.project_page(called text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  page constant jsonb := app.project_page(called);
begin
  return page || jsonb_build_object('expected', case when app.can('checks.view') then jsonb_build_object(
    'names', (select coalesce(jsonb_agg(x.name order by x.created_at), '[]') from public.expected_apps x
      where x.entity_id = app.my_entity_id() and x.project_id = (page ->> 'id')::uuid),
    'may_edit', app.can('checks.decide') and (page ->> 'may_edit')::boolean) end);
end $$;

alter function public.task_page(text) rename to task_page_with_time;
alter function public.task_page_with_time(text) set schema app;
revoke execute on function app.task_page_with_time(text) from authenticated;
create function public.task_page(called text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  page constant jsonb := app.task_page_with_time(called);
begin
  return page || app.checks_of_task(me, (select t from public.tasks t where t.id = (page ->> 'id')::uuid));
end $$;

alter function public.work_menu() set schema app;
revoke execute on function app.work_menu() from authenticated;
create function public.work_menu() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.work_person(app.my_user_id());
begin
  if me.id is null then
    return null;
  end if;
  return app.work_menu() || jsonb_build_object('flags', case when app.can('checks.view') then
    app.open_flags(me, app.my_day(me) - 1) end);
end $$;

grant execute on function public.expected_save(uuid, text[]), public.expected_change(uuid, text, boolean),
  public.check_decide(uuid, text), public.check_limits_save(text, uuid, int, int), public.check_limits_list(),
  public.checks_page(date, text, int, int),
  public.project_page(text), public.task_page(text), public.work_menu()
  to authenticated;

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
      'check_long', e.check_long_minutes, 'check_short', e.check_short_minutes)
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
  foreach box in array '{discard_idle,timer_pause,check_on}'::text[] loop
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
    check_short_minutes = (now_is ->> 'check_short')::int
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
  end;
$$;
