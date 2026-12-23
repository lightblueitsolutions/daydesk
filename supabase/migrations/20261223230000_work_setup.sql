-- M22: templates, repeating tasks, checklists, a company's own fields, types and skills, what a task waits for, feedback,
-- the archive, deleting a project, and the org chart.

alter table app.counters drop constraint counters_kind_check;
alter table app.counters add constraint counters_kind_check
  check (kind in ('pc', 'seat_request', 'project', 'task', 'recording', 'uninstall', 'template'));

------------------------------------------------------------------------------------------------------------- the tables

create table public.templates (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  code text not null check (code ~ '^TP-[0-9]{2,}$'),
  name text not null check (char_length(trim(name)) between 2 and 120),
  boards jsonb not null check (jsonb_typeof(boards) = 'array'),
  created_by uuid,
  unique (entity_id, id),
  unique (entity_id, code),
  foreign key (entity_id, created_by) references public.users (entity_id, id)
);
comment on column public.templates.boards is
  'The boards in order, each with its tasks in order: title, type_id, estimate_min, starts_after and due_after in days, and job, the job title of whoever gets it. A task of the type Subtask belongs to the task above it. Kept as one piece, because a project gets a copy and nothing points into it.';
comment on column public.templates.created_by is 'Empty for the ones every company starts with.';
create index templates_maker on public.templates (entity_id, created_by);
create trigger touch before update on public.templates for each row execute function app.touch();

create table public.recurrences (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  task_id uuid not null,
  repeats text not null check (repeats in ('daily', 'weekly', 'monthly', 'yearly', 'after_done')),
  on_day int check (on_day between 1 and 31),
  every_days int check (every_days between 1 and 365),
  from_on date not null,
  next_on date,
  ends_on date,
  latest_id uuid not null,
  try_after timestamptz,
  created_by uuid not null,
  check ((repeats = 'monthly') = (on_day is not null)),
  check ((repeats = 'after_done') = (every_days is not null)),
  check (next_on <= ends_on),
  unique (entity_id, id),
  unique (entity_id, task_id),
  foreign key (entity_id, task_id) references public.tasks (entity_id, id),
  foreign key (entity_id, latest_id) references public.tasks (entity_id, id),
  foreign key (entity_id, created_by) references public.users (entity_id, id)
);
comment on column public.recurrences.task_id is 'Every copy is made from this one.';
comment on column public.recurrences.from_on is 'Gives a weekly task its weekday, and a yearly one its day and month.';
comment on column public.recurrences.next_on is 'Empty after the end, and while the newest copy of an "after completion" one is still open.';
comment on column public.recurrences.latest_id is 'The newest copy, or the task itself before there is one.';
comment on column public.recurrences.try_after is 'After a copy that failed: when to try again.';
create index recurrences_latest on public.recurrences (entity_id, latest_id);
create index recurrences_maker on public.recurrences (entity_id, created_by);
create index recurrences_next on public.recurrences (next_on) where next_on is not null;
create trigger touch before update on public.recurrences for each row execute function app.touch();

alter table public.tasks
  add column recurrence_id uuid,
  add column copy_for date,
  add column feedback int check (feedback between 1 and 5),
  add foreign key (entity_id, recurrence_id) references public.recurrences (entity_id, id) on delete set null (recurrence_id);
comment on column public.tasks.copy_for is 'The day this copy of a repeating task was made for.';
-- One copy for each day, whatever runs twice.
create unique index tasks_copy on public.tasks (entity_id, recurrence_id, copy_for);

create table public.checklists (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default clock_timestamp(),
  task_id uuid not null,
  words text not null check (char_length(trim(words)) between 1 and 200),
  is_done boolean not null default false,
  place int not null check (place > 0),
  foreign key (entity_id, task_id) references public.tasks (entity_id, id)
);
comment on table public.checklists is 'The items of the checklist on a task.';
create index checklists_task on public.checklists (entity_id, task_id, place);

create table public.custom_fields (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now(),
  name text not null check (char_length(trim(name)) between 1 and 60),
  kind text not null check (kind in ('text', 'number', 'date', 'choice')),
  choices text[] not null default '{}',
  project_ids uuid[],
  check ((kind = 'choice') = (cardinality(choices) > 0)),
  unique (entity_id, id)
);
comment on column public.custom_fields.project_ids is 'Empty means every task. Without any left in it, no task.';
create unique index custom_fields_name on public.custom_fields (entity_id, lower(name));
create trigger touch before update on public.custom_fields for each row execute function app.touch();

create table public.custom_values (
  entity_id uuid not null references public.entities (id),
  task_id uuid not null,
  field_id uuid not null,
  value text not null check (char_length(value) between 1 and 500),
  primary key (entity_id, task_id, field_id),
  foreign key (entity_id, task_id) references public.tasks (entity_id, id),
  foreign key (entity_id, field_id) references public.custom_fields (entity_id, id)
);
create index custom_values_field on public.custom_values (entity_id, field_id);

create table public.skills (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default clock_timestamp(),
  name text not null check (char_length(trim(name)) between 1 and 60)
);
create unique index skills_name on public.skills (entity_id, lower(name));

create table public.task_dependencies (
  entity_id uuid not null references public.entities (id),
  task_id uuid not null,
  blocked_by_id uuid not null check (blocked_by_id <> task_id),
  created_at timestamptz not null default clock_timestamp(),
  primary key (entity_id, task_id, blocked_by_id),
  foreign key (entity_id, task_id) references public.tasks (entity_id, id),
  foreign key (entity_id, blocked_by_id) references public.tasks (entity_id, id)
);
create index task_dependencies_blocker on public.task_dependencies (entity_id, blocked_by_id);

-- The time of the task timer, which M23 starts. It is here already because a project with time on it can't be deleted.
create table public.timer_entries (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now(),
  task_id uuid not null,
  person_id uuid not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  state text not null check (state in ('running', 'paused', 'stopped')),
  stop_reason text check (stop_reason in ('person', 'other_task', 'safety', 'deactivated')),
  edited_by uuid,
  edit_reason text check (char_length(edit_reason) <= 500),
  check (ended_at >= started_at),
  check ((state = 'stopped') = (ended_at is not null)),
  check ((state = 'stopped') = (stop_reason is not null)),
  unique (entity_id, id),
  foreign key (entity_id, task_id) references public.tasks (entity_id, id),
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, edited_by) references public.users (entity_id, id)
);
create unique index timer_entries_one_open on public.timer_entries (entity_id, person_id) where state <> 'stopped';
create index timer_entries_person on public.timer_entries (entity_id, person_id, started_at);
create index timer_entries_task on public.timer_entries (entity_id, task_id, started_at);
create index timer_entries_editor on public.timer_entries (entity_id, edited_by);
create trigger touch before update on public.timer_entries for each row execute function app.touch();

create table public.timer_segments (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  timer_entry_id uuid not null,
  from_at timestamptz not null,
  to_at timestamptz,
  kind text not null check (kind in ('work', 'paused', 'idle')),
  check (to_at >= from_at),
  foreign key (entity_id, timer_entry_id) references public.timer_entries (entity_id, id)
);
create index timer_segments_entry on public.timer_segments (entity_id, timer_entry_id, from_at);

alter table public.templates enable row level security;
alter table public.recurrences enable row level security;
alter table public.checklists enable row level security;
alter table public.custom_fields enable row level security;
alter table public.custom_values enable row level security;
alter table public.skills enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.timer_entries enable row level security;
alter table public.timer_segments enable row level security;
-- Others get only what `templates_page` tells: the titles in a template can come from a project that they don't see.
create policy templates_read on public.templates for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('templates.manage')));
create policy recurrences_read on public.recurrences for select to authenticated
  using (entity_id = (select app.my_entity_id()) and task_id in (select app.my_task_ids()));
create policy checklists_read on public.checklists for select to authenticated
  using (entity_id = (select app.my_entity_id()) and task_id in (select app.my_task_ids()));
create policy custom_fields_read on public.custom_fields for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('work.view')));
create policy custom_values_read on public.custom_values for select to authenticated
  using (entity_id = (select app.my_entity_id()) and task_id in (select app.my_task_ids()));
create policy skills_read on public.skills for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('work.view')));
create policy task_dependencies_read on public.task_dependencies for select to authenticated
  using (entity_id = (select app.my_entity_id()) and task_id in (select app.my_task_ids()));
create policy timer_entries_read on public.timer_entries for select to authenticated
  using (entity_id = (select app.my_entity_id()) and person_id = any ((select app.my_person_ids())::uuid[]));
create policy timer_segments_read on public.timer_segments for select to authenticated
  using (entity_id = (select app.my_entity_id()) and timer_entry_id in (
    select e.id from public.timer_entries e where e.person_id = any ((select app.my_person_ids())::uuid[])));
grant select on public.templates, public.recurrences, public.checklists, public.custom_fields, public.custom_values,
  public.skills, public.task_dependencies, public.timer_entries, public.timer_segments to authenticated;

alter table public.task_history drop constraint task_history_field_check;
alter table public.task_history add constraint task_history_field_check check (field in ('created', 'title', 'description',
  'status', 'priority', 'assignee', 'start_on', 'due_on', 'estimate_min', 'type', 'board', 'parent', 'is_billable', 'labels',
  'file', 'archived', 'checklist', 'recurring', 'blocked_by', 'own_field', 'feedback'));

------------------------------------------------------------------------------------------------------------- templates

create function app.fixed_type(customer uuid, called text) returns uuid
language sql stable set search_path = '' as $$
  select t.id from public.task_types t where t.entity_id = customer and t.is_fixed and t.name = called;
$$;

-- A number of days that a box held: nothing, or 0 to 3650.
create function app.typed_days(typed text) returns int
language plpgsql immutable set search_path = '' as $$
begin
  perform app.need(coalesce(typed, '') ~ '^([0-9]{1,4})?$', 'tasks');
  perform app.need(coalesce(nullif(typed, '')::int <= 3650, true), 'tasks');
  return nullif(typed, '')::int;
end $$;

-- What a form sent as the boards of a template, checked and without anything else that was in it.
create function app.typed_boards(customer uuid, typed jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  subtask constant uuid := app.fixed_type(customer, 'Subtask');
  answer jsonb := '[]';
  board jsonb;
  task jsonb;
  tasks jsonb;
  type uuid;
  estimate text;
  starts int;
  due int;
begin
  perform app.need(jsonb_typeof(typed) = 'array' and jsonb_array_length(typed) between 1 and 30, 'boards');
  for board in select * from jsonb_array_elements(typed) loop
    tasks := '[]';
    perform app.need(jsonb_typeof(board -> 'tasks') = 'array', 'tasks');
    for task in select * from jsonb_array_elements(board -> 'tasks') loop
      type := app.typed_id('tasks', task ->> 'type_id');
      perform from public.task_types t where t.entity_id = customer and t.id = type for key share;
      perform app.need(found, 'tasks');
      -- A subtask belongs to the task above it.
      perform app.need(type <> subtask or jsonb_array_length(tasks) > 0, 'tasks');
      estimate := task ->> 'estimate_min';
      perform app.need(coalesce(estimate, '0') ~ '^[0-9]{1,6}$' and coalesce(estimate::int, 0) <= 600000, 'tasks');
      starts := app.typed_days(task ->> 'starts_after');
      due := app.typed_days(task ->> 'due_after');
      perform app.need(coalesce(due >= starts, true), 'tasks');
      tasks := tasks || jsonb_build_object('title', app.typed('tasks', task ->> 'title', 1, 200), 'type_id', type,
        'estimate_min', estimate::int, 'starts_after', starts, 'due_after', due,
        'job', app.typed('tasks', task ->> 'job', 0, 120));
    end loop;
    answer := answer || jsonb_build_object('name', app.typed('boards', board ->> 'name', 1, 60), 'tasks', tasks);
  end loop;
  perform app.need((select coalesce(sum(jsonb_array_length(b -> 'tasks')), 0) <= 200 from jsonb_array_elements(answer) b), 'tasks');
  if exists (select from jsonb_array_elements(answer) b group by lower(b ->> 'name') having count(*) > 1) then
    raise exception 'duplicate: boards';
  end if;
  return answer;
end $$;

-- The boards and how many tasks there are, for the audit trail.
create function app.template_details(template public.templates) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('name', template.name,
    'boards', (select string_agg(b ->> 'name', ', ') from jsonb_array_elements(template.boards) b),
    'tasks', (select sum(jsonb_array_length(b -> 'tasks')) from jsonb_array_elements(template.boards) b));
$$;

create function app.edits_templates(me public.users) returns boolean
language sql stable set search_path = '' as $$
  select app.role_may(app.role_of(me.id), 'templates.manage') and not app.is_view_only(me);
$$;

create function app.add_template(me public.users, template_id uuid, name text, boards jsonb) returns text
language plpgsql volatile set search_path = '' as $$
declare
  template public.templates;
begin
  perform app.need(template_id is not null, 'id');
  perform pg_advisory_xact_lock(hashtextextended('templates ' || me.entity_id, 0));
  if (select count(*) from public.templates t where t.entity_id = me.entity_id) >= 100 then
    raise exception 'limit_reached';
  end if;
  insert into public.templates (id, entity_id, code, name, boards, created_by)
    values (template_id, me.entity_id, 'TP-' || app.padded(app.next_number(me.entity_id, 'template'), 2),
      add_template.name, add_template.boards, me.id)
    returning * into template;
  perform app.write_audit(me.entity_id, me.id, 'Template added', 'template', template.id, null,
    app.template_details(template), template.code || ' ' || template.name);
  return template.code;
exception when unique_violation then
  raise exception 'not_found';
end $$;

-- Adds a template, or changes one. A form that is sent twice adds one. `changed_at` says which version the form showed: one
-- that is older than the last change of someone else is refused, because it would undo that change.
create function public.template_save(template_id uuid, typed jsonb, is_new boolean) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  name text;
  boards jsonb;
  was public.templates;
  now_is public.templates;
begin
  if not app.edits_templates(me) then
    raise exception 'not_yours';
  end if;
  select t.* into was from public.templates t where t.id = template_id and t.entity_id = me.entity_id for no key update;
  if was.id is null and not is_new then
    raise exception 'not_found';
  end if;
  name := app.typed('name', typed ->> 'name', 2, 120);
  boards := app.typed_boards(me.entity_id, typed -> 'boards');
  if was.id is null then
    return app.add_template(me, template_id, name, boards);
  end if;
  if typed ->> 'changed_at' <> to_jsonb(was.updated_at) #>> '{}' and (was.name, was.boards) is distinct from (name, boards) then
    raise exception 'changed';
  end if;
  update public.templates t set name = template_save.name, boards = template_save.boards
    from (select name, boards) template_save
    where t.id = was.id and (t.name, t.boards) is distinct from (template_save.name, template_save.boards)
    returning t.* into now_is;
  if now_is.id is not null then
    perform app.write_audit(me.entity_id, me.id, 'Template changed', 'template', was.id, app.template_details(was),
      app.template_details(now_is), was.code || ' ' || now_is.name);
  end if;
  return was.code;
end $$;

create function public.template_remove(template_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  gone public.templates;
begin
  if not (app.edits_templates(me) and app.sees_everyone()) then
    raise exception 'not_yours';
  end if;
  delete from public.templates t where t.id = template_id and t.entity_id = me.entity_id returning t.* into gone;
  if gone.id is null then
    raise exception 'not_found';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Template removed', 'template', gone.id, app.template_details(gone), null,
    gone.code || ' ' || gone.name);
end $$;

-- Makes a template from the boards and tasks of a project, as far as the caller sees them. Days count from the start of
-- the project, or from its first task when that is earlier.
create function public.template_from_project(template_id uuid, project_id uuid, name text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  project public.projects;
  seen uuid[];
  first_day date;
  boards jsonb;
begin
  select p.* into project from public.projects p
    where p.id = template_from_project.project_id and p.id in (select app.project_ids_seen_by(me.id));
  if project.id is null then
    raise exception 'not_found';
  end if;
  if not (app.edits_templates(me) and app.runs_project(me, project.id)) then
    raise exception 'not_yours';
  end if;
  if exists (select from public.templates t
      where t.id = template_id and t.entity_id = me.entity_id and t.created_by = me.id) then
    return (select t.code from public.templates t where t.id = template_id);
  end if;
  seen := array(
    select t.id from public.tasks t
    where t.entity_id = me.entity_id and t.project_id = project.id and t.archived_at is null
      and t.id in (select app.task_ids_seen_by(me.id)));
  if cardinality(seen) > 200 then
    raise exception 'limit_reached: tasks';
  end if;
  first_day := least(project.start_on, (
    select min(least(t.start_on, t.due_on)) from public.tasks t where t.id = any (seen)));
  boards := (
    select jsonb_agg(jsonb_build_object('name', b.name, 'tasks', (
      select coalesce(jsonb_agg(jsonb_build_object('title', t.title,
          'type_id', case when up.id is not null then app.fixed_type(me.entity_id, 'Subtask')
            when t.type_id = app.fixed_type(me.entity_id, 'Subtask') then app.fixed_type(me.entity_id, 'Task')
            else t.type_id end,
          'estimate_min', t.estimate_min,
          'starts_after', case when t.start_on - first_day <= 3650 then t.start_on - first_day end,
          'due_after', case when t.due_on - first_day <= 3650 then t.due_on - first_day end,
          'job', nullif(trim((select u.title from public.users u where u.id = t.assignee_id)), ''))
        order by coalesce(up.sequence, t.sequence), up.id is not null, t.sequence), '[]')
      from public.tasks t left join public.tasks up on up.id = t.parent_id and up.id = any (seen)
      where t.id = any (seen) and coalesce(up.board_id, t.board_id) = b.id)) order by b.place)
    from public.boards b where b.entity_id = me.entity_id and b.project_id = project.id);
  return app.add_template(me, template_id, app.typed('name', name, 2, 120), boards);
end $$;

-- Who gets the tasks of a job title: someone of the project's team first, then anyone the caller could give a task to.
create function app.person_for(me public.users, team uuid, job text, people uuid[]) returns uuid
language sql stable set search_path = '' as $$
  select u.id from public.users u
  where job is not null and u.entity_id = me.entity_id and lower(trim(u.title)) = lower(job) and u.id = any (people)
    and (app.work_person(u.id)).id is not null and not app.is_view_only(u)
  order by exists (select from public.team_members m where m.entity_id = me.entity_id and m.team_id = team and m.user_id = u.id)
    or exists (select from public.teams t where t.id = team and t.manager_id = u.id) desc, u.user_number
  limit 1;
$$;

-- Makes a project with a copy of what a template holds. Nothing ties the two together afterwards.
create function public.template_apply(project_id uuid, template_id uuid, typed jsonb) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  people constant uuid[] := app.my_person_ids();
  template public.templates;
  project public.projects;
  first_day date;
  code text;
  board uuid;
  above uuid;
  item record;
  one public.tasks;
  told record;
begin
  if not app.role_may(app.role_of(me.id), 'work.manage') then
    raise exception 'not_yours';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('project ' || template_apply.project_id, 0));
  if exists (select from public.projects p where p.id = template_apply.project_id) then
    return public.project_save(template_apply.project_id, typed, true);
  end if;
  select t.* into template from public.templates t where t.id = template_apply.template_id and t.entity_id = me.entity_id;
  if template.id is null then
    raise exception 'not_found';
  end if;
  perform app.need(coalesce(typed ->> 'first_task_after', '') ~ '^([0-9]{1,3})?$', 'first_task_after');
  code := public.project_save(template_apply.project_id, typed || jsonb_build_object('boards', (
    select jsonb_agg(jsonb_build_object('name', b ->> 'name') order by place)
    from jsonb_array_elements(template.boards) with ordinality t (b, place))), true);
  select p.* into project from public.projects p where p.id = template_apply.project_id;
  first_day := coalesce(project.start_on, app.my_day(me)) + coalesce(nullif(typed ->> 'first_task_after', '')::int, 0);

  for item in
    select b.place as board_place, k.place, k.task
    from jsonb_array_elements(template.boards) with ordinality b (board, place),
      jsonb_array_elements(b.board -> 'tasks') with ordinality k (task, place)
    order by b.place, k.place
  loop
    if item.place = 1 then
      above := null;
      board := (select b.id from public.boards b
        where b.entity_id = me.entity_id and b.project_id = project.id and b.place = item.board_place);
    end if;
    one := null;
    one.type_id := coalesce(
      (select t.id from public.task_types t where t.entity_id = me.entity_id and t.id = (item.task ->> 'type_id')::uuid),
      app.fixed_type(me.entity_id, 'Task'));
    one.parent_id := case when one.type_id = app.fixed_type(me.entity_id, 'Subtask') then above end;
    one.sequence := app.next_task_number(project.id);
    insert into public.tasks (entity_id, project_id, board_id, parent_id, sequence, code, type_id, title, assignee_id,
        created_by, start_on, due_on, estimate_min, is_billable)
      values (me.entity_id, project.id, board, one.parent_id, one.sequence,
        project.code || '-TSK-' || app.padded(one.sequence, 3), one.type_id, item.task ->> 'title',
        coalesce(app.person_for(me, project.team_id, item.task ->> 'job', people), me.id), me.id,
        first_day + (item.task ->> 'starts_after')::int, first_day + (item.task ->> 'due_after')::int,
        (item.task ->> 'estimate_min')::int, project.is_billable)
      returning * into one;
    if one.parent_id is null then
      above := one.id;
    end if;
    perform app.write_history(me, one, 'created', null, null);
  end loop;
  perform app.write_audit(me.entity_id, me.id, 'Template used', 'project', project.id, null, app.template_details(template),
    project.code || ' ' || project.name || ' · ' || template.code || ' ' || template.name);
  -- One note for each person, however many tasks they got.
  for told in
    select t.assignee_id as person, count(*) as tasks from public.tasks t
    where t.entity_id = me.entity_id and t.project_id = project.id and t.assignee_id <> me.id group by 1
  loop
    perform app.notify(told.person, 'tasks_assigned', jsonb_build_object('count', told.tasks, 'code', project.code,
      'name', project.name, 'by', app.full_name(me)), '/project-' || project.code);
  end loop;
  return code;
end $$;

-- The templates of the company, for everyone with Work. What is in them goes only to those who may change them.
create function public.templates_page(with_content boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  may_edit constant boolean := app.edits_templates(me);
begin
  return jsonb_build_object('may_edit', may_edit, 'may_remove', may_edit and app.sees_everyone(),
    'may_use', app.role_may(app.role_of(me.id), 'work.manage'),
    'templates', (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'name', t.name,
        'from', (select app.full_name(u) from public.users u where u.id = t.created_by),
        'boards', jsonb_array_length(t.boards),
        'tasks', (select sum(jsonb_array_length(b -> 'tasks')) from jsonb_array_elements(t.boards) b),
        'jobs', (select coalesce(jsonb_agg(job order by place), '[]') from (
          select k ->> 'job' as job, min(row_number) as place from (
            select k, row_number() over () from jsonb_array_elements(t.boards) b, jsonb_array_elements(b -> 'tasks') k) x (k, row_number)
          where k ->> 'job' is not null group by 1) jobs))
        || case when with_content and may_edit then jsonb_build_object('content', t.boards, 'changed_at', t.updated_at) else '{}' end
        order by app.code_order(t.code) collate "C"), '[]')
      from public.templates t where t.entity_id = me.entity_id));
end $$;

-- The four every company starts with. Neutral on purpose: no trade, no country.
create function app.create_templates(customer uuid) returns void
language plpgsql volatile set search_path = '' as $$
declare
  task constant uuid := app.fixed_type(customer, 'Task');
  one record;
begin
  for one in
    select * from (values
      ('General project', '[["Agree the goal and the deadline", 1, 0, 1], ["List the work and who does it", 2, 1, 2],
        ["Do the work", 16, 2, 9], ["Check the result", 2, 9, 10], ["Fix what was found", 4, 10, 12],
        ["Hand over and close", 1, 12, 13]]'::jsonb),
      ('Recurring operations', '[["See what is due", 0.5, 0, 0], ["Collect the papers", 1, 0, 1], ["Do the routine work", 4, 1, 3],
        ["Check it", 1, 3, 4], ["File the papers", 0.5, 4, 4], ["Note what went wrong", 0.5, 4, 5]]'),
      ('Client work', '[["First call with the client", 1, 0, 0], ["Write down what they need", 1, 0, 1],
        ["Agree the price and the date", 1, 1, 3], ["Prepare the first version", 12, 3, 9], ["Get the client''s answer", 1, 9, 12],
        ["Deliver the work", 2, 12, 14], ["Ask how it went", 0.5, 14, 17]]'),
      ('Hiring', '[["Write the job description", 2, 0, 1], ["Publish the opening", 1, 1, 2], ["Sort the applications", 3, 9, 11],
        ["Hold the interviews", 6, 11, 16], ["Check references", 1, 16, 18], ["Make the offer", 1, 18, 19],
        ["Prepare the first day", 2, 19, 26]]')) t (name, tasks)
  loop
    insert into public.templates (entity_id, code, name, boards)
      values (customer, 'TP-' || app.padded(app.next_number(customer, 'template'), 2), one.name,
        jsonb_build_array(jsonb_build_object('name', 'Main', 'tasks', (
          select jsonb_agg(jsonb_build_object('title', k ->> 0, 'type_id', task, 'estimate_min', ((k ->> 1)::numeric * 60)::int,
            'starts_after', (k ->> 2)::int, 'due_after', (k ->> 3)::int, 'job', null) order by place)
          from jsonb_array_elements(one.tasks) with ordinality t (k, place)))));
  end loop;
end $$;
create function app.create_templates() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.create_templates(new.id);
  return null;
end $$;
-- Triggers run in the order of their names, so the task types are there already.
create trigger templates after insert on public.entities for each row execute function app.create_templates();
select app.create_templates(e.id) from public.entities e;

------------------------------------------------------------------------------------------------------- repeating tasks

create function app.month_day(in_month date, day int) returns date
language sql immutable set search_path = '' as $$
  select least(date_trunc('month', in_month)::date + day - 1, (date_trunc('month', in_month) + interval '1 month - 1 day')::date);
$$;

-- The first day after `after` on which a task repeats. A day that a month doesn't have becomes its last one.
create function app.next_day(repeats text, on_day int, from_on date, after date) returns date
language sql immutable set search_path = '' as $$
  select case repeats
    when 'daily' then after + 1
    when 'weekly' then after + 7 - (after - from_on + 7000000) % 7
    when 'monthly' then case when app.month_day(after, on_day) > after then app.month_day(after, on_day)
      else app.month_day((date_trunc('month', after) + interval '1 month')::date, on_day) end
    when 'yearly' then (
      select min(day)::date from generate_series(0, 1) more,
        lateral (select from_on + make_interval(years => (extract(year from after) - extract(year from from_on))::int + more) as day) d
      where day > after) end;
$$;

create function app.zone_of_task(task public.tasks) returns text
language sql stable set search_path = '' as $$
  select coalesce(app.zone_of(task.assignee_id, null), 'Asia/Kolkata');
$$;

-- The day in the row of repeats that a task itself stands for. Its copies lie as far from their days as it does from this.
create function app.own_day(task public.tasks, repeats text, on_day int) returns date
language sql stable set search_path = '' as $$
  select coalesce(task.start_on, case repeats
    when 'monthly' then case when app.month_day(task.due_on, on_day) <= task.due_on then app.month_day(task.due_on, on_day)
      else app.month_day((date_trunc('month', task.due_on) - interval '1 month')::date, on_day) end
    when 'after_done' then least(task.due_on, (task.created_at at time zone app.zone_of_task(task))::date)
    else task.due_on end);
$$;

create function app.repeat_words(one public.recurrences) returns text
language sql immutable set search_path = '' as $$
  select concat_ws(' ', one.repeats, coalesce(one.on_day, one.every_days));
$$;

-- The newest day that has its copy already.
create function app.last_copy(recurrence public.recurrences) returns date
language sql stable set search_path = '' as $$
  select max(t.copy_for) from public.tasks t where t.entity_id = recurrence.entity_id and t.recurrence_id = recurrence.id;
$$;

-- When a task that repeats after completion is completed, or taken back.
create function app.note_repeat() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.recurrences r set next_on = case when due.day <= coalesce(r.ends_on, due.day) then due.day end
    from (select r2.id, case when new.completed_at is not null then greatest(app.last_copy(r2) + 1,
        (new.completed_at at time zone app.zone_of_task(new))::date + r2.every_days) end as day
      from public.recurrences r2 where r2.id = new.recurrence_id) due
    where r.id = due.id and r.latest_id = new.id and r.repeats = 'after_done';
  return null;
end $$;
create trigger note_repeat after update of status, completed_at on public.tasks for each row
  when (new.recurrence_id is not null and new.completed_at is distinct from old.completed_at)
  execute function app.note_repeat();

-- Makes a task repeat, or changes how. A form that is sent twice does it once.
create function public.recurrence_save(recurrence_id uuid, typed jsonb, is_new boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  was public.recurrences;
  now_is public.recurrences;
  task public.tasks;
  latest public.tasks;
  today date;
begin
  perform app.need(recurrence_save.recurrence_id is not null, 'id');
  perform pg_advisory_xact_lock(hashtextextended('recurrence ' || recurrence_save.recurrence_id, 0));
  select r.* into was from public.recurrences r where r.id = recurrence_save.recurrence_id and r.entity_id = me.entity_id;
  if was.id is null and not is_new then
    raise exception 'not_found';
  end if;
  task := app.task_to_change(me, coalesce(was.task_id, app.typed_id('task', typed ->> 'task_id')), true);
  if was.id is null then
    perform app.need(task.parent_id is null and task.archived_at is null, 'task');
    if task.recurrence_id is not null then
      raise exception 'already_added';
    end if;
  else
    select r.* into was from public.recurrences r where r.id = was.id for no key update;
    if was.id is null then
      raise exception 'not_found';
    end if;
  end if;
  today := (now() at time zone app.zone_of_task(task))::date;

  now_is := was;
  now_is.repeats := typed ->> 'repeats';
  perform app.need(coalesce(now_is.repeats in ('daily', 'weekly', 'monthly', 'yearly', 'after_done'), false), 'repeats');
  if now_is.repeats = 'monthly' then
    perform app.need(coalesce(typed ->> 'on_day' ~ '^([1-9]|[12][0-9]|3[01])$', false), 'on_day');
  elsif now_is.repeats = 'after_done' then
    perform app.need(coalesce(typed ->> 'every_days' ~ '^[1-9][0-9]{0,2}$' and (typed ->> 'every_days')::int <= 365, false),
      'every_days');
  end if;
  now_is.on_day := case when now_is.repeats = 'monthly' then (typed ->> 'on_day')::int end;
  now_is.every_days := case when now_is.repeats = 'after_done' then (typed ->> 'every_days')::int end;
  now_is.ends_on := app.typed_date('ends_on', typed ->> 'ends_on');
  perform app.need(now_is.ends_on is null or now_is.ends_on >= today or now_is.ends_on is not distinct from was.ends_on, 'ends_on');
  now_is.from_on := coalesce(task.start_on, task.due_on, was.from_on, today);
  if now_is.repeats = 'after_done' then
    select t.* into latest from public.tasks t where t.id = coalesce(was.latest_id, task.id);
    now_is.next_on := case when latest.completed_at is not null then greatest(app.last_copy(was) + 1,
      (latest.completed_at at time zone app.zone_of_task(latest))::date + now_is.every_days) end;
  -- A copy that is due and not made yet must not be lost when only the end changes.
  elsif was.next_on is null or (was.repeats, was.on_day, was.from_on)
      is distinct from (now_is.repeats, now_is.on_day, now_is.from_on) then
    now_is.next_on := app.next_day(now_is.repeats, now_is.on_day, now_is.from_on,
      greatest(today, app.own_day(task, now_is.repeats, now_is.on_day), app.last_copy(was)));
  end if;
  now_is.try_after := null;
  if now_is.next_on > now_is.ends_on then
    now_is.next_on := null;
  end if;

  if was.id is null then
    insert into public.recurrences (id, entity_id, task_id, repeats, on_day, every_days, from_on, next_on, ends_on, latest_id,
        created_by)
      values (recurrence_save.recurrence_id, me.entity_id, task.id, now_is.repeats, now_is.on_day, now_is.every_days,
        now_is.from_on, now_is.next_on, now_is.ends_on, task.id, me.id);
    update public.tasks t set recurrence_id = recurrence_save.recurrence_id where t.id = task.id;
  elsif was is distinct from now_is then
    update public.recurrences r set repeats = now_is.repeats, on_day = now_is.on_day, every_days = now_is.every_days,
        from_on = now_is.from_on, next_on = now_is.next_on, ends_on = now_is.ends_on, try_after = null
      where r.id = was.id;
  else
    return;
  end if;
  perform app.write_history(me, task, 'recurring', nullif(app.repeat_words(was), ''), app.repeat_words(now_is));
  perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Repeating started' else 'Repeating changed' end,
    'task', task.id,
    case when was.id is not null then jsonb_build_object('repeats', app.repeat_words(was), 'ends_on', was.ends_on) end,
    jsonb_build_object('repeats', app.repeat_words(now_is), 'ends_on', now_is.ends_on), app.task_name(task));
exception when unique_violation then
  raise exception 'not_found';
end $$;

-- No more copies. Those that are there stay.
create function public.recurrence_stop(recurrence_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  gone public.recurrences;
  task public.tasks;
begin
  select r.* into gone from public.recurrences r where r.id = recurrence_stop.recurrence_id and r.entity_id = me.entity_id;
  if gone.id is null then
    raise exception 'not_found';
  end if;
  -- The copies lose their tie to it. Someone who completes one holds the copy first, then the recurrence.
  perform from public.tasks t where t.entity_id = me.entity_id and t.recurrence_id = gone.id order by t.id for no key update;
  task := app.task_to_change(me, gone.task_id, true);
  delete from public.recurrences r where r.id = gone.id;
  perform app.write_history(me, task, 'recurring', app.repeat_words(gone), null);
  perform app.write_audit(me.entity_id, me.id, 'Repeating stopped', 'task', task.id,
    jsonb_build_object('repeats', app.repeat_words(gone), 'ends_on', gone.ends_on), null, app.task_name(task));
end $$;

-- An open copy of a task: what was planned, not what happened to it.
create function app.copy_task(source public.tasks, repeating public.recurrences, day date, shift int, parent uuid, assignee uuid)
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
      priority, assignee_id, created_by, start_on, due_on, estimate_min, is_billable, recurrence_id, copy_for)
    values (copy.id, copy.entity_id, copy.project_id, copy.board_id, copy.parent_id, copy.sequence, copy.code, copy.type_id,
      copy.title, copy.description, copy.priority, assignee, repeating.created_by, source.start_on + shift,
      source.due_on + shift, copy.estimate_min, copy.is_billable, case when parent is null then repeating.id end,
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
  insert into public.task_history (entity_id, task_id, actor_name, field) values (copy.entity_id, copy.id, 'DayDesk', 'created');
  perform app.write_audit(copy.entity_id, null, 'Task added', 'task', copy.id, null, app.task_details(copy),
    app.task_name(copy) || ' · a copy of ' || source.code, 'system');
  return copy;
end $$;

-- Whoever has the task, else whoever made it repeat, else a Super Admin. Nobody when none of them has Work.
create function app.who_gets(source public.tasks, repeating public.recurrences) returns uuid
language sql stable set search_path = '' as $$
  select one.person from (
    values (1, source.assignee_id), (2, repeating.created_by), (3, (
      select u.id from public.users u join public.roles r on r.id = u.role_id
      where u.entity_id = source.entity_id and r.base = 'super_admin' and (app.work_person(u.id)).id is not null limit 1))
  ) one (turn, person)
  join public.users u on u.id = one.person
  where (app.work_person(one.person)).id is not null and not app.is_view_only(u)
  order by one.turn limit 1;
$$;

-- Makes one copy, with its subtasks. The caller holds the recurrence.
create function app.make_copy(repeating public.recurrences, at timestamptz) returns void
language plpgsql volatile set search_path = '' as $$
declare
  source public.tasks;
  part public.tasks;
  copy public.tasks;
  assignee uuid;
  whose uuid;
  told uuid[];
  shift int;
  today date;
  day date := repeating.next_on;
  following date;
begin
  select t.* into source from public.tasks t where t.id = repeating.task_id;
  today := (at at time zone app.zone_of_task(source) - interval '5 minutes')::date;
  if today > repeating.ends_on then
    update public.recurrences r set next_on = null where r.id = repeating.id;
    return;
  end if;
  assignee := app.who_gets(source, repeating);
  if assignee is null then
    return;
  end if;
  if repeating.repeats <> 'after_done' then
    following := app.next_day(repeating.repeats, repeating.on_day, repeating.from_on, day);
    while following <= today loop
      day := following;
      following := app.next_day(repeating.repeats, repeating.on_day, repeating.from_on, day);
    end loop;
  end if;

  shift := day - coalesce(app.own_day(source, repeating.repeats, repeating.on_day),
    (source.created_at at time zone app.zone_of_task(source))::date);
  copy := app.copy_task(source, repeating, day, shift, null, assignee);
  perform app.notify(assignee, 'task_assigned',
    jsonb_build_object('code', copy.code, 'title', copy.title, 'due_on', copy.due_on, 'by', 'DayDesk'), '/task-' || copy.code);
  told := array[assignee];
  update public.recurrences r set latest_id = copy.id, try_after = null,
      next_on = case when following <= coalesce(r.ends_on, following) then following end
    where r.id = repeating.id;
  for part in
    select t.* from public.tasks t
    where t.entity_id = source.entity_id and t.parent_id = source.id and t.archived_at is null order by t.sequence
  loop
    whose := coalesce((
      select (app.work_person(u.id)).id from public.users u where u.id = part.assignee_id and not app.is_view_only(u)), assignee);
    part := app.copy_task(part, repeating, day, shift, copy.id, whose);
    -- One note for each person, however many parts they get.
    if whose <> all (told) then
      perform app.notify(whose, 'task_assigned',
        jsonb_build_object('code', part.code, 'title', part.title, 'due_on', part.due_on, 'by', 'DayDesk'), '/task-' || part.code);
      told := told || whose;
    end if;
  end loop;
end $$;

-- The copies whose day has come: at 00:05 where the person who has the task works. After a pause there is one copy, for
-- the newest of the days that passed. A finished first task may be archived: its copies go on. One that fails is told of
-- and tried again an hour later, and the others go on.
create function app.make_copies(at timestamptz) returns text
language plpgsql volatile set search_path = '' as $$
declare
  due record;
  repeating public.recurrences;
  problem text;
begin
  for due in
    select r.id, t.project_id from public.recurrences r
    join public.tasks t on t.id = r.task_id
    join public.entities e on e.id = r.entity_id
    left join public.projects p on p.id = t.project_id
    where r.next_on <= at::date + 1 and coalesce(r.try_after <= at, true) and e.status = 'active' and p.archived_at is null
      and (r.next_on + time '00:05') at time zone app.zone_of_task(t) <= at
    order by r.id
  loop
    begin
      -- The project first, as in everything else that holds both. What someone holds now waits a minute.
      perform from public.projects p where p.id = due.project_id for no key update skip locked;
      continue when due.project_id is not null and not found;
      select r.* into repeating from public.recurrences r join public.tasks t on t.id = r.task_id
        where r.id = due.id and (r.next_on + time '00:05') at time zone app.zone_of_task(t) <= at
        for no key update of r skip locked;
      continue when repeating.id is null;
      perform app.make_copy(repeating, at);
    exception when others then
      problem := concat_ws(', ', problem, due.id || ' ' || sqlstate);
      update public.recurrences r set try_after = at + interval '1 hour' where r.id = due.id;
    end;
  end loop;
  return problem;
end $$;

create function app.job_recurring() returns text
language sql volatile set search_path = '' as $$
  select app.make_copies(now());
$$;
insert into app.jobs (name) values ('recurring');

create function app.recurrence_details(me public.users, one public.recurrences) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', one.id, 'repeats', one.repeats, 'on_day', one.on_day, 'every_days', one.every_days,
    'next_on', one.next_on, 'ends_on', one.ends_on, 'may_edit', one.task_id = any (app.tasks_i_edit(me,
      array(select app.task_ids_seen_by(me.id, one.task_id)))));
$$;

create function public.recurrences_page(page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  mine constant uuid[] := app.tasks_i_edit(me, array(select t.id from app.my_live_tasks(me) t));
  -- Also those whose first task is archived, as long as copies come of it.
  seen constant uuid[] := array(
    select t.id from public.recurrences r join public.tasks t on t.id = r.task_id
    left join public.projects p on p.id = t.project_id
    where r.entity_id = me.entity_id and p.archived_at is null and t.id in (select app.task_ids_seen_by(me.id))
      and (t.archived_at is null or coalesce(r.ends_on >= app.my_day(me), true)));
begin
  return jsonb_build_object('today', app.my_day(me), 'may_add', not app.is_view_only(me),
    'found', (select count(*) from public.recurrences r where r.entity_id = me.entity_id and r.task_id = any (seen)),
    'recurring', (
      select coalesce(jsonb_agg(app.recurrence_details(me, r) || jsonb_build_object('code', k.code, 'title', k.title)
        order by one.place), '[]')
      from (
        select r.id, row_number() over (order by p.id is null, app.code_order(p.code) collate "C", t.sequence) as place
        from public.recurrences r join public.tasks t on t.id = r.task_id left join public.projects p on p.id = t.project_id
        where r.entity_id = me.entity_id and r.task_id = any (seen)) one
      join public.recurrences r on r.id = one.id join public.tasks k on k.id = r.task_id
      where one.place > 50 * (greatest(page, 1) - 1) and one.place <= 50 * greatest(page, 1)),
    -- What "Make a task recurring" offers: the 500 newest that could.
    'can_repeat', (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title)
        order by app.code_order(t.code) collate "C", t.code), '[]')
      from (
        select k.* from public.tasks k
        where k.id = any (mine) and k.parent_id is null and k.recurrence_id is null and k.status <> 'done'
        order by k.created_at desc limit 500) t));
end $$;

----------------------------------------------------------------------------------------------------------- checklists

create function public.checklist_item_add(item_id uuid, task_id uuid, words text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  task constant public.tasks := app.task_to_change(me, checklist_item_add.task_id, true);
  said constant text := app.typed('words', words, 1, 200);
begin
  perform app.need(item_id is not null, 'id');
  if exists (select from public.checklists c where c.id = item_id and c.entity_id = me.entity_id and c.task_id = task.id) then
    return;
  end if;
  if (select count(*) from public.checklists c where c.entity_id = me.entity_id and c.task_id = task.id) >= 100 then
    raise exception 'limit_reached';
  end if;
  insert into public.checklists (id, entity_id, task_id, words, place)
    values (item_id, me.entity_id, task.id, said, 1 + coalesce((
      select max(c.place) from public.checklists c where c.entity_id = me.entity_id and c.task_id = task.id), 0));
  perform app.write_history(me, task, 'checklist', null, said);
  perform app.write_audit(me.entity_id, me.id, 'Checklist changed', 'task', task.id, null,
    jsonb_build_object('checklist', said), app.task_name(task));
exception when unique_violation then
  raise exception 'not_found';
end $$;

-- The task of an item, held, when the caller may change it.
create function app.task_of_item(me public.users, item uuid) returns public.tasks
language sql volatile set search_path = '' as $$
  select app.task_to_change(me, (select c.task_id from public.checklists c where c.id = item and c.entity_id = me.entity_id), true);
$$;

create function public.checklist_item_tick(item_id uuid, done boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  task constant public.tasks := app.task_of_item(me, item_id);
  item public.checklists;
begin
  update public.checklists c set is_done = done where c.id = item_id and c.is_done <> done returning c.* into item;
  if item.id is null then
    return;
  end if;
  perform app.write_history(me, task, 'checklist', item.words, case when done then 'done' else 'open' end);
  perform app.write_audit(me.entity_id, me.id, 'Checklist changed', 'task', task.id,
    jsonb_build_object('checklist', item.words, 'done', not done), jsonb_build_object('checklist', item.words, 'done', done),
    app.task_name(task));
end $$;

create function public.checklist_item_remove(item_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  task constant public.tasks := app.task_of_item(me, item_id);
  gone text;
begin
  delete from public.checklists c where c.id = item_id returning c.words into gone;
  if gone is null then
    return;
  end if;
  perform app.write_history(me, task, 'checklist', gone, null);
  perform app.write_audit(me.entity_id, me.id, 'Checklist changed', 'task', task.id, jsonb_build_object('checklist', gone),
    null, app.task_name(task));
end $$;

--------------------------------------------------------------------------------------------------- what a task waits for

create function public.dependency_add(task_id uuid, blocked_by_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  task public.tasks;
  blocker public.tasks;
begin
  -- Two that are added at the same moment could make a circle that neither of them sees.
  perform pg_advisory_xact_lock(hashtextextended('dependencies ' || me.entity_id, 0));
  task := app.task_to_change(me, dependency_add.task_id, true);
  select t.* into blocker from public.tasks t
    where t.id = dependency_add.blocked_by_id and t.id in (select app.task_ids_seen_by(me.id, dependency_add.blocked_by_id));
  perform app.need(blocker.id is not null, 'blocked_by');
  if exists (
    with recursive waits_for (id) as (
      select blocker.id
      union
      select d.blocked_by_id from waits_for w
      join public.task_dependencies d on d.entity_id = me.entity_id and d.task_id = w.id
    )
    select from waits_for w where w.id = task.id) then
    raise exception 'circle';
  end if;
  insert into public.task_dependencies (entity_id, task_id, blocked_by_id) values (me.entity_id, task.id, blocker.id)
    on conflict do nothing;
  if found then
    -- The row holds the ID, because the code is only for those who see that task.
    perform app.write_history(me, task, 'blocked_by', null, blocker.id::text);
    perform app.write_audit(me.entity_id, me.id, 'Dependency added', 'task', task.id, null,
      jsonb_build_object('blocked_by', blocker.code), app.task_name(task));
  end if;
end $$;

create function public.dependency_remove(task_id uuid, blocked_by_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  task constant public.tasks := app.task_to_change(me, dependency_remove.task_id, true);
  gone text;
begin
  delete from public.task_dependencies d using public.tasks t
    where d.entity_id = me.entity_id and d.task_id = task.id and d.blocked_by_id = dependency_remove.blocked_by_id
      and t.id = d.blocked_by_id and t.id in (select app.task_ids_seen_by(me.id, dependency_remove.blocked_by_id))
    returning t.code into gone;
  if gone is not null then
    perform app.write_history(me, task, 'blocked_by', dependency_remove.blocked_by_id::text, null);
    perform app.write_audit(me.entity_id, me.id, 'Dependency removed', 'task', task.id, jsonb_build_object('blocked_by', gone),
      null, app.task_name(task));
  end if;
end $$;

------------------------------------------------------------------------------------------------- fields, types and skills

-- Reads the lists: everyone who may open the Masters. An Employee may not.
create function public.fields_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.view');
  seen constant uuid[] := array(select app.project_ids_seen_by(me.id));
begin
  return jsonb_build_object('may_edit', app.can('masters.manage'),
    'fields', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'kind', f.kind, 'choices', f.choices,
        'is_everywhere', f.project_ids is null,
        'projects', (select coalesce(jsonb_agg(p.code order by app.code_order(p.code) collate "C"), '[]')
          from public.projects p where p.entity_id = me.entity_id and p.id = any (f.project_ids) and p.id = any (seen)),
        'other_projects', (select count(*) from unnest(f.project_ids) one (id) where one.id <> all (seen)),
        'tasks', (select count(*) from public.custom_values v where v.entity_id = me.entity_id and v.field_id = f.id))
        order by f.created_at, f.id), '[]')
      from public.custom_fields f where f.entity_id = me.entity_id),
    'types', (select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'is_fixed', t.is_fixed) order by t.place)
      from public.task_types t where t.entity_id = me.entity_id),
    'skills', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.created_at, s.id), '[]')
      from public.skills s where s.entity_id = me.entity_id),
    'company', (select e.short_name from public.entities e where e.id = me.entity_id));
end $$;

create function app.field_details(field public.custom_fields) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('name', field.name, 'kind', field.kind, 'choices', nullif(array_to_string(field.choices, ', '), ''),
    'projects', case when field.project_ids is null then 'all' else (
      select string_agg(p.code, ', ' order by p.code) from public.projects p where p.id = any (field.project_ids)) end);
$$;

-- Adds a field, or changes its name, its choices and where it is used. Its kind stays, because values depend on it.
create function public.field_save(field_id uuid, typed jsonb, is_new boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  was public.custom_fields;
  now_is public.custom_fields;
  codes text[];
  unseen uuid[];
begin
  perform app.need(field_save.field_id is not null, 'id');
  -- Held against someone who fills it in now, because a choice in use stays.
  select f.* into was from public.custom_fields f where f.id = field_save.field_id and f.entity_id = me.entity_id for update;
  if was.id is null and not is_new then
    raise exception 'not_found';
  end if;
  now_is := was;
  now_is.name := app.typed('name', typed ->> 'name', 1, 60);
  if was.id is null then
    now_is.kind := typed ->> 'kind';
    perform app.need(coalesce(now_is.kind in ('text', 'number', 'date', 'choice'), false), 'kind');
  end if;
  now_is.choices := '{}';
  if now_is.kind = 'choice' then
    perform app.need(jsonb_typeof(typed -> 'choices') = 'array' and jsonb_array_length(typed -> 'choices') between 1 and 100, 'choices');
    now_is.choices := array(
      select app.typed('choices', one, 1, 100) from jsonb_array_elements_text(typed -> 'choices') with ordinality c (one, place)
      order by place);
    perform app.need((select count(distinct lower(c)) = count(*) from unnest(now_is.choices) c), 'choices');
  end if;
  if exists (select from public.custom_values v
      where v.entity_id = me.entity_id and v.field_id = was.id and was.kind = 'choice'
        and v.value = any (was.choices) and v.value <> all (now_is.choices)) then
    raise exception 'in_use: choices';
  end if;
  -- Nothing stands for all projects, and a list for those with these codes.
  now_is.project_ids := null;
  if coalesce(jsonb_typeof(typed -> 'projects'), 'null') <> 'null' then
    perform app.need(jsonb_typeof(typed -> 'projects') = 'array', 'projects');
    codes := array(select distinct upper(trim(c)) from jsonb_array_elements_text(typed -> 'projects') c);
    now_is.project_ids := array(
      select p.id from public.projects p where p.entity_id = me.entity_id and p.code = any (codes) order by p.id);
    perform app.need(cardinality(now_is.project_ids) = cardinality(codes), 'projects');
    -- The form names those that the caller doesn't see only by their number, so they stay.
    unseen := array(select one from unnest(was.project_ids) one where one not in (select app.project_ids_seen_by(me.id)));
    -- One whose last project was deleted may stay without any.
    perform app.need(cardinality(codes) > 0 or cardinality(unseen) > 0 or coalesce(cardinality(was.project_ids) = 0, false),
      'projects');
    now_is.project_ids := array(select distinct one from unnest(now_is.project_ids || unseen) one order by one);
  end if;

  if was.id is null then
    if (select count(*) from public.custom_fields f where f.entity_id = me.entity_id) >= 50 then
      raise exception 'limit_reached';
    end if;
    insert into public.custom_fields (id, entity_id, name, kind, choices, project_ids)
      values (field_save.field_id, me.entity_id, now_is.name, now_is.kind, now_is.choices, now_is.project_ids)
      returning * into now_is;
  elsif was is distinct from now_is then
    update public.custom_fields f set name = now_is.name, choices = now_is.choices, project_ids = now_is.project_ids
      where f.id = was.id;
  else
    return;
  end if;
  perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Field added' else 'Field changed' end, 'field',
    now_is.id, case when was.id is not null then app.field_details(was) end, app.field_details(now_is), now_is.name);
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

create function public.field_remove(field_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  gone public.custom_fields;
begin
  delete from public.custom_fields f where f.id = field_remove.field_id and f.entity_id = me.entity_id returning f.* into gone;
  if gone.id is null then
    raise exception 'not_found';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Field removed', 'field', gone.id, app.field_details(gone), null, gone.name);
exception when foreign_key_violation then
  raise exception 'in_use';
end $$;

create function public.task_type_save(type_id uuid, name text, is_new boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  called constant text := app.typed('name', name, 1, 30);
  was public.task_types;
begin
  perform app.need(task_type_save.type_id is not null, 'id');
  select t.* into was from public.task_types t where t.id = task_type_save.type_id and t.entity_id = me.entity_id for no key update;
  if was.id is null and not is_new then
    raise exception 'not_found';
  end if;
  if was.is_fixed then
    raise exception 'fixed';
  end if;
  if was.id is null then
    if (select count(*) from public.task_types t where t.entity_id = me.entity_id) >= 50 then
      raise exception 'limit_reached';
    end if;
    insert into public.task_types (id, entity_id, name, place)
      values (task_type_save.type_id, me.entity_id, called,
        1 + (select max(t.place) from public.task_types t where t.entity_id = me.entity_id));
  elsif was.name <> called then
    update public.task_types t set name = called where t.id = was.id;
  else
    return;
  end if;
  perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Task type added' else 'Task type changed' end,
    'task_type', task_type_save.type_id, case when was.id is not null then jsonb_build_object('name', was.name) end,
    jsonb_build_object('name', called), called);
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

create function public.task_type_remove(type_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  gone public.task_types;
begin
  select t.* into gone from public.task_types t where t.id = task_type_remove.type_id and t.entity_id = me.entity_id for update;
  if gone.id is null then
    raise exception 'not_found';
  end if;
  if gone.is_fixed then
    raise exception 'fixed';
  end if;
  if exists (select from public.templates t, jsonb_array_elements(t.boards) b, jsonb_array_elements(b -> 'tasks') k
      where t.entity_id = me.entity_id and k ->> 'type_id' = gone.id::text) then
    raise exception 'in_use';
  end if;
  delete from public.task_types t where t.id = gone.id;
  perform app.write_audit(me.entity_id, me.id, 'Task type removed', 'task_type', gone.id,
    jsonb_build_object('name', gone.name), null, gone.name);
exception when foreign_key_violation then
  raise exception 'in_use';
end $$;

create function public.skill_save(skill_id uuid, name text, is_new boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  called constant text := app.typed('name', name, 1, 60);
  was public.skills;
begin
  perform app.need(skill_save.skill_id is not null, 'id');
  select s.* into was from public.skills s where s.id = skill_save.skill_id and s.entity_id = me.entity_id for no key update;
  if was.id is null and not is_new then
    raise exception 'not_found';
  end if;
  if was.id is null then
    if (select count(*) from public.skills s where s.entity_id = me.entity_id) >= 200 then
      raise exception 'limit_reached';
    end if;
    insert into public.skills (id, entity_id, name) values (skill_save.skill_id, me.entity_id, called);
  elsif was.name <> called then
    update public.skills s set name = called where s.id = was.id;
  else
    return;
  end if;
  perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Skill added' else 'Skill changed' end, 'skill',
    skill_save.skill_id, case when was.id is not null then jsonb_build_object('name', was.name) end,
    jsonb_build_object('name', called), called);
exception when unique_violation then
  raise exception 'duplicate: name';
end $$;

create function public.skill_remove(skill_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.manage');
  gone text;
begin
  delete from public.skills s where s.id = skill_remove.skill_id and s.entity_id = me.entity_id returning s.name into gone;
  if gone is null then
    raise exception 'not_found';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Skill removed', 'skill', skill_remove.skill_id, jsonb_build_object('name', gone),
    null, gone);
end $$;

-- Whether a value fits a field. An empty one always does.
create function app.fits(field public.custom_fields, value text) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  return case field.kind
    when 'text' then char_length(value) <= 500
    -- A comma with three digits after it can mean thousands, so it isn't taken for a point.
    when 'number' then value ~ '^-?[0-9]{1,12}([.,][0-9]{1,6})?$' and value !~ ',[0-9]{3}$'
    when 'choice' then value = any (field.choices)
    else app.typed_date('date', value) is not null end;
exception when raise_exception then
  return false;
end $$;

-- Fills in the company's own fields that a form sent for a task. A value that didn't change may stay, also when the field
-- no longer allows it.
create function app.save_own_fields(me public.users, task public.tasks, typed jsonb) returns void
language plpgsql volatile set search_path = '' as $$
declare
  field public.custom_fields;
  sent record;
  was text;
  now_is text;
begin
  perform app.need(jsonb_typeof(typed) = 'object', 'fields');
  for sent in select app.typed_id('fields', key) as id, nullif(trim(value), '') as value from jsonb_each_text(typed) order by key loop
    field := null;
    select f.* into field from public.custom_fields f where f.id = sent.id and f.entity_id = me.entity_id for key share;
    was := (select v.value from public.custom_values v
      where v.entity_id = me.entity_id and v.task_id = task.id and v.field_id = sent.id);
    perform app.need(field.id is not null and (was is not null or field.project_ids is null
      or coalesce(task.project_id = any (field.project_ids), false)), 'fields');
    now_is := case when field.kind = 'number' then replace(sent.value, ',', '.') else sent.value end;
    continue when now_is is not distinct from was;
    perform app.need(now_is is null or app.fits(field, sent.value), 'own ' || field.id);
    if now_is is null then
      delete from public.custom_values v where v.entity_id = me.entity_id and v.task_id = task.id and v.field_id = field.id;
    else
      insert into public.custom_values (entity_id, task_id, field_id, value) values (me.entity_id, task.id, field.id, now_is)
        on conflict (entity_id, task_id, field_id) do update set value = excluded.value;
    end if;
    perform app.write_history(me, task, 'own_field', field.name || ': ' || coalesce(was, '—'),
      field.name || ': ' || coalesce(now_is, '—'));
    perform app.write_audit(me.entity_id, me.id, 'Task changed', 'task', task.id, jsonb_build_object(field.name, was),
      jsonb_build_object(field.name, now_is), app.task_name(task));
  end loop;
end $$;

-- Saving a task is still what M20 made it, and fills in the company's own fields besides.
alter function public.task_save(uuid, jsonb, boolean) set schema app;
revoke execute on function app.task_save(uuid, jsonb, boolean) from authenticated;
create function public.task_save(task_id uuid, typed jsonb, is_new boolean) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  code constant text := app.task_save(task_id, typed - 'fields', is_new);
begin
  -- Its copies stand alone, so it can't become a part of another task.
  if typed ->> 'parent_id' is not null and exists (select from public.recurrences r where r.task_id = task_save.task_id) then
    raise exception 'repeats: parent';
  end if;
  if typed ? 'fields' then
    perform app.save_own_fields(app.need_work(), t, typed -> 'fields') from public.tasks t where t.id = task_save.task_id;
  end if;
  return code;
end $$;

------------------------------------------------------------------------------------------------------------- the task page

create function public.task_feedback(task_id uuid, score int) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  task constant public.tasks := app.task_to_change(me, task_feedback.task_id, false);
begin
  if task.status <> 'done' then
    raise exception 'not_done';
  end if;
  perform app.need(coalesce(score between 1 and 5, false), 'score');
  if task.feedback is not distinct from score then
    return;
  end if;
  update public.tasks t set feedback = score where t.id = task.id;
  perform app.write_history(me, task, 'feedback', task.feedback::text, score::text);
  perform app.write_audit(me.entity_id, me.id, 'Task feedback given', 'task', task.id,
    jsonb_build_object('feedback', task.feedback), jsonb_build_object('feedback', score), app.task_name(task));
end $$;

-- What history says of another task: its code, or nothing when the reader doesn't see it.
create function app.code_for(task text, seen uuid[]) returns text
language sql stable set search_path = '' as $$
  select case when task is not null then
    coalesce((select t.code from public.tasks t where t.id = task::uuid and t.id = any (seen)), '') end;
$$;

-- The page of a task is what M20 made it, with the rest that a task has since M22.
alter function public.task_page(text) set schema app;
revoke execute on function app.task_page(text) from authenticated;
create function public.task_page(called text) returns jsonb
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
  return page || jsonb_build_object('feedback', task.feedback,
    'checklist', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'words', c.words, 'is_done', c.is_done)
        order by c.place, c.created_at), '[]')
      from public.checklists c where c.entity_id = me.entity_id and c.task_id = task.id),
    'recurring', (select app.recurrence_details(me, r) from public.recurrences r where r.id = task.recurrence_id),
    'can_be_parent', case when exists (select from public.recurrences r where r.task_id = task.id) then '[]'
      else page -> 'can_be_parent' end,
    'history', (select coalesce(jsonb_agg(case when h ->> 'field' = 'blocked_by' then h || jsonb_build_object(
        'was', app.code_for(h ->> 'was', seen), 'now_is', app.code_for(h ->> 'now_is', seen)) else h end order by place), '[]')
      from jsonb_array_elements(page -> 'history') with ordinality one (h, place)),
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

----------------------------------------------------------------------------------------------- the archive and deleting

create function public.archive_page(page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
begin
  return (
    with items as materialized (
      select 'project' as kind, p.id, p.code, p.name, p.archived_at from public.projects p
      where p.entity_id = me.entity_id and p.archived_at is not null and p.id in (select app.project_ids_seen_by(me.id))
      union all
      select 'task', t.id, t.code, t.title, t.archived_at from public.tasks t
      where t.entity_id = me.entity_id and t.archived_at is not null and t.id in (select app.task_ids_seen_by(me.id))
    ),
    shown as (
      select * from items order by archived_at desc, code limit 50 offset 50 * (greatest(page, 1) - 1)
    )
    select jsonb_build_object('today', app.my_day(me), 'found', (select count(*) from items),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'id', s.id, 'code', s.code, 'name', s.name,
        'archived_on', (s.archived_at at time zone coalesce(app.zone_of(me.id, null), 'Asia/Kolkata'))::date,
        'may_restore', case s.kind when 'project' then app.runs_project(me, s.id)
          else s.id = any (app.tasks_i_edit(me, array[s.id])) end) order by s.archived_at desc, s.code), '[]') from shown s)));
end $$;

-- Deletes a project with everything in it. It can't be brought back, so one with logged time is only ever archived. A new
-- table that points at a task or a project belongs in here too.
create function public.project_delete(project_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  project public.projects;
  gone uuid[];
  codes text[];
begin
  if project_delete.project_id in (select app.project_ids_seen_by(me.id)) then
    select p.* into project from public.projects p where p.id = project_delete.project_id for update;
  end if;
  if project.id is null then
    raise exception 'not_found';
  end if;
  if not app.runs_project(me, project.id) then
    raise exception 'not_yours';
  end if;
  perform from public.tasks t where t.entity_id = me.entity_id and t.project_id = project.id order by t.id for update;
  select coalesce(array_agg(t.id), '{}'), coalesce(array_agg('/task-' || t.code), '{}') into gone, codes
    from public.tasks t where t.entity_id = me.entity_id and t.project_id = project.id;
  if exists (select from public.timer_entries e where e.entity_id = me.entity_id and e.task_id = any (gone)) then
    raise exception 'has_time';
  end if;
  if exists (select from public.projects p where p.entity_id = me.entity_id and p.parent_id = project.id) then
    raise exception 'has_children';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Project deleted', 'project', project.id,
    app.project_details(project) || jsonb_build_object('tasks', cardinality(gone)), null, project.code || ' ' || project.name);

  -- A link to put a file in its place can still be open for some minutes.
  insert into app.old_files (path, delete_after)
    select f.path, now() + interval '10 minutes' from public.task_files f
    where f.entity_id = me.entity_id and f.task_id = any (gone) on conflict do nothing;
  delete from public.task_files x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.recurrences x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.task_labels x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.task_watchers x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.task_favourites x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.task_comments x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.task_history x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.checklists x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.custom_values x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.task_dependencies x
    where x.entity_id = me.entity_id and (x.task_id = any (gone) or x.blocked_by_id = any (gone));
  delete from public.notifications x
    where x.entity_id = me.entity_id and x.link = any (codes || ('/project-' || project.code));
  delete from public.saved_views x where x.entity_id = me.entity_id and x.project_id = project.id;
  delete from public.tasks x where x.entity_id = me.entity_id and x.project_id = project.id;
  delete from public.boards x where x.entity_id = me.entity_id and x.project_id = project.id;
  update public.custom_fields f set project_ids = array_remove(f.project_ids, project.id)
    where f.entity_id = me.entity_id and project.id = any (f.project_ids);
  delete from public.projects p where p.id = project.id;
end $$;

---------------------------------------------------------------------------------------------------------- the org chart

-- Who reports to whom, for everyone with Work: names and job titles only. Whoever reported to a person who left stands
-- under the next one up who is still there.
create function public.org_chart() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
begin
  return (
    with recursive up (id, manager_id, steps) as (
      select u.id, u.reporting_manager_id, 0 from public.users u where u.entity_id = me.entity_id and u.status <> 'deactivated'
      union all
      select up.id, m.reporting_manager_id, up.steps + 1
      from up join public.users m on m.id = up.manager_id where m.status = 'deactivated' and up.steps < 50
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u), 'title', u.title,
      'manager', one.manager_id) order by one.manager_id is not null, app.full_name(u), u.id), '[]')
    from (select distinct on (up.id) up.id, up.manager_id from up order by up.id, up.steps desc) one
    join public.users u on u.id = one.id);
end $$;

-------------------------------------------------------------------------------------------------------- who may run what

grant execute on function
  public.template_save(uuid, jsonb, boolean), public.template_remove(uuid), public.template_from_project(uuid, uuid, text),
  public.template_apply(uuid, uuid, jsonb), public.templates_page(boolean), public.recurrence_save(uuid, jsonb, boolean),
  public.recurrence_stop(uuid), public.recurrences_page(int), public.checklist_item_add(uuid, uuid, text),
  public.checklist_item_tick(uuid, boolean), public.checklist_item_remove(uuid), public.dependency_add(uuid, uuid),
  public.dependency_remove(uuid, uuid), public.fields_page(), public.field_save(uuid, jsonb, boolean), public.field_remove(uuid),
  public.task_type_save(uuid, text, boolean), public.task_type_remove(uuid), public.skill_save(uuid, text, boolean),
  public.skill_remove(uuid), public.task_save(uuid, jsonb, boolean), public.task_feedback(uuid, int), public.task_page(text),
  public.archive_page(int), public.project_delete(uuid), public.org_chart()
  to authenticated;
