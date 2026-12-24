-- What was slow on a project's page, a task's page and the list of tasks in a company with many tasks and people. Every
-- answer stays as it was. Who sees a task is still decided in app.task_ids_seen_by alone. What changes is how its answer
-- is used: joined as rows. As a list of 12,500 IDs, Postgres weighed each of them again for every step it planned.

-- The projects of a person's teams, when it is known already whom they see. That was worked out twice for each question
-- about a manager's tasks.
create function app.team_project_ids(person public.users, people uuid[]) returns uuid[]
language plpgsql stable set search_path = '' as $$
begin
  return array(
    select p.id from public.projects p left join public.teams t on t.id = p.team_id
    where p.entity_id = person.entity_id and (p.owner_id = person.id or t.manager_id = any (people)
      or exists (
        select from public.team_members m
        where m.entity_id = p.entity_id and m.team_id = p.team_id and m.user_id = person.id)));
end $$;

create or replace function app.team_project_ids(person public.users) returns uuid[]
language plpgsql stable set search_path = '' as $$
begin
  if (select r.base = 'employee' from public.roles r where r.id = person.role_id) then
    return array(select p.id from public.projects p where p.entity_id = person.entity_id and p.owner_id = person.id);
  end if;
  return app.team_project_ids(person, app.people_seen_by(person.id));
end $$;

create or replace function app.task_ids_seen_by(person uuid, only_task uuid default null) returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.work_person(person);
  base text;
  people uuid[];
  projects uuid[];
begin
  if me.id is null then
    return;
  end if;
  base := (select r.base from public.roles r where r.id = me.role_id);
  if base in ('super_admin', 'admin') then
    return query select t.id from public.tasks t
      where t.entity_id = me.entity_id and (only_task is null or t.id = only_task);
    return;
  end if;
  people := app.people_seen_by(me.id);
  projects := case when base = 'employee' then app.team_project_ids(me) else app.team_project_ids(me, people) end;
  return query select t.id from public.tasks t
    where t.entity_id = me.entity_id and (only_task is null or t.id = only_task) and (
      t.assignee_id = any (people) or t.created_by = me.id or t.project_id = any (projects));
end $$;

create or replace function app.project_ids_seen_by(person uuid) returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.work_person(person);
  mine uuid[];
begin
  if me.id is null then
    return;
  end if;
  if (select r.base from public.roles r where r.id = me.role_id) in ('super_admin', 'admin') then
    return query select p.id from public.projects p where p.entity_id = me.entity_id;
    return;
  end if;
  mine := app.team_project_ids(me);
  return query
    select unnest(mine)
    union
    select t.project_id from (select app.task_ids_seen_by(me.id) as id offset 0) s
    join public.tasks t on t.id = s.id where t.entity_id = me.entity_id and t.project_id is not null;
end $$;

-- Who may read a task. The few who could are picked first. Postgres asked for everyone in the company.
create or replace function app.viewers_of(task public.tasks) returns setof uuid
language plpgsql stable set search_path = '' as $$
begin
  return query
    select one.id from (
      select u.id from public.users u join public.roles r on r.id = u.role_id
      where u.entity_id = task.entity_id and u.status = 'active' and u.has_work_login
        and (r.base <> 'employee' or u.id in (task.assignee_id, task.created_by)
          or u.id = (select p.owner_id from public.projects p where p.id = task.project_id)) offset 0) one
    where exists (select from app.task_ids_seen_by(one.id, task.id));
end $$;

-- The roles that open Work, looked up once for a company. app.work_person says the same about one person's role.
create function app.work_roles(customer uuid) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select r.id from public.roles r where r.entity_id = customer and app.role_may(r, 'work.view'));
$$;

create or replace function public.work_choices() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  manages constant boolean := app.role_may(app.role_of(me.id), 'work.manage');
  people constant uuid[] := app.my_person_ids();
  teams constant uuid[] := app.my_team_ids();
  with_work constant uuid[] := app.work_roles(me.entity_id);
begin
  return jsonb_build_object('me', me.id, 'may_create_projects', manages,
    'may_add', not app.is_view_only(me), 'today', app.my_day(me),
    'projects', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'boards', (
        select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.place)
        from public.boards b where b.entity_id = me.entity_id and b.project_id = p.id)) order by app.code_order(p.code)), '[]')
      from public.projects p where p.archived_at is null and p.id in (select app.project_ids_seen_by(me.id))),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u)) order by app.full_name(u)), '[]')
      from public.users u join public.roles r on r.id = u.role_id
      where u.entity_id = me.entity_id and u.id = any (people) and r.base <> 'view_only'
        and u.status = 'active' and u.has_work_login and u.role_id = any (with_work)),
    'types', (select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.place)
      from public.task_types t where t.entity_id = me.entity_id),
    'clients', case when manages then (
      select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.code), '[]')
      from public.clients c where c.entity_id = me.entity_id and c.archived_at is null) else '[]' end,
    'teams', case when manages then (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name)), '[]')
      from public.teams t where t.entity_id = me.entity_id and t.id = any (teams)) else '[]' end,
    'owners', case when manages then (
      select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u)) order by app.full_name(u)), '[]')
      from app.leaders(me.entity_id) one join public.users u on u.id = one.person_id
      where u.id = any (people) and u.status = 'active' and u.has_work_login and u.role_id = any (with_work)) else '[]' end,
    'next_code', case when manages then 'P' || app.padded(app.free_project_number(me.entity_id, coalesce(
      (select c.last from app.counters c where c.entity_id = me.entity_id and c.kind = 'project'), 0)), 3) end);
end $$;

create or replace function public.tasks_page(show text DEFAULT 'all'::text, in_project uuid DEFAULT NULL::uuid, on_board uuid DEFAULT NULL::uuid, page integer DEFAULT 1, per_page integer DEFAULT 50, open_first boolean DEFAULT false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  today constant date := app.my_day(me);
  readable constant uuid[] := app.my_person_ids();
begin
  perform app.need(show in ('all', 'mine', 'week', 'overdue'), 'show');
  perform app.need(per_page between 1 and 200, 'per_page');
  return (
    with seen as materialized (select app.task_ids_seen_by(me.id) as id),
    chosen as materialized (
      select t.id, t.status, open_first and t.status = 'done' as later, p.id is null as alone, p.place collate "C" as project_place, t.sequence
      from seen s join public.tasks t on t.id = s.id
      left join (select o.id, o.archived_at, app.code_order(o.code) as place from public.projects o
        where o.entity_id = me.entity_id offset 0) p on p.id = t.project_id
      where t.entity_id = me.entity_id and t.archived_at is null
        and (in_project is null or t.project_id = in_project) and (in_project is not null or p.archived_at is null)
        and (on_board is null or t.board_id = on_board)
        and case show when 'mine' then t.assignee_id = me.id
          when 'week' then t.status <> 'done' and t.due_on between today and today + 6
          when 'overdue' then t.status <> 'done' and t.due_on < today
          else true end),
    shown as materialized (
      select one.id, row_number() over () as place from (
        select c.id from chosen c order by c.later, c.alone, c.project_place, c.sequence
        limit per_page offset per_page * (greatest(page, 1) - 1)) one),
    mine as materialized (select app.tasks_i_edit(me, array(select o.id from shown o)) as ids),
    parts as materialized (
      select k.parent_id, count(*) as found, count(*) filter (where k.status = 'done') as done
      from public.tasks k join seen s on s.id = k.id
      where k.entity_id = me.entity_id and k.parent_id in (select o.id from shown o) and k.archived_at is null group by k.parent_id)
    select jsonb_build_object('found', (select count(*) from chosen), 'today', today,
      'counts', (select jsonb_build_object('todo', count(*) filter (where c.status = 'todo'),
          'in_progress', count(*) filter (where c.status = 'in_progress'), 'in_review', count(*) filter (where c.status = 'in_review'),
          'done', count(*) filter (where c.status = 'done')) from chosen c),
      'views', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'layout', v.layout, 'show', v.show,
          'project', p.code, 'board', v.board_id) order by lower(v.name)), '[]')
        from public.saved_views v left join public.projects p on p.id = v.project_id
        where v.entity_id = me.entity_id and v.person_id = me.id and (in_project is null or v.project_id = in_project)
          and (v.project_id is null or v.project_id in (select app.project_ids_seen_by(me.id)))),
      'tasks', (
        select coalesce(jsonb_agg(app.task_line(t) || jsonb_build_object('may_edit', t.id = any (m.ids),
          'logged_min', app.logged_on(t, readable),
          'checks', (select count(*) from public.checklists c where c.entity_id = me.entity_id and c.task_id = t.id),
          'checks_done', (select count(*) from public.checklists c
            where c.entity_id = me.entity_id and c.task_id = t.id and c.is_done),
          'subtasks', coalesce(k.found, 0), 'subtasks_done', coalesce(k.done, 0)) order by one.place), '[]')
        from shown one cross join mine m
        join public.tasks t on t.id = one.id left join parts k on k.parent_id = t.id)));
end $$;

create or replace function app.project_page(called text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  seen constant uuid[] := array(select app.project_ids_seen_by(me.id));
  project public.projects;
begin
  select p.* into project from public.projects p
    where p.entity_id = me.entity_id and p.code = upper(called) and p.id = any (seen);
  if project.id is null then
    return null;
  end if;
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
    'boards', (
      with on_boards as materialized (
        select k.board_id, count(*) as tasks from (select app.task_ids_seen_by(me.id) as id offset 0) s
        join public.tasks k on k.id = s.id
        where k.entity_id = me.entity_id and k.project_id = project.id and k.archived_at is null group by k.board_id)
      select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'tasks', coalesce(o.tasks, 0)) order by b.place), '[]')
      from public.boards b left join on_boards o on o.board_id = b.id
      where b.entity_id = me.entity_id and b.project_id = project.id),
    'tells_idle', app.tells_idle(me), 'idle_pause', case when app.tells_idle(me) then project.idle_pause end,
    'company_pauses', (select e.timer_idle_pause from public.entities e where e.id = me.entity_id and app.tells_idle(me)),
    'may_edit', app.runs_project(me, project.id), 'may_add', not app.is_view_only(me) and project.archived_at is null);
end $$;

create or replace function app.task_page(called text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  task public.tasks;
  may_edit boolean;
begin
  select t.* into task from public.tasks t where t.entity_id = me.entity_id and t.code = upper(called);
  if task.id is null or not exists (select from app.task_ids_seen_by(me.id, task.id)) then
    return null;
  end if;
  may_edit := app.edits_task(me, task);
  return app.task_line(task) || jsonb_build_object('description', task.description, 'start_on', task.start_on,
    'today', app.my_day(me), 'is_billable', task.is_billable, 'is_archived', task.archived_at is not null,
    'type_id', task.type_id,
    'project', (select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name) from public.projects p
      where p.id = task.project_id),
    'board', (select jsonb_build_object('id', b.id, 'name', b.name) from public.boards b where b.id = task.board_id),
    'parent', (select jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title) from public.tasks t
      where t.id = task.parent_id and exists (select from app.task_ids_seen_by(me.id, t.id))),
    'has_hidden_parent', task.parent_id is not null and not exists (select from app.task_ids_seen_by(me.id, task.parent_id)),
    'assignee', (select jsonb_build_object('id', u.id, 'name', app.full_name(u), 'title', u.title)
      from public.users u where u.id = task.assignee_id),
    'watchers', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u)) order by w.created_at, u.id), '[]')
      from public.task_watchers w join public.users u on u.id = w.person_id
      where w.entity_id = me.entity_id and w.task_id = task.id
        and exists (select from app.task_ids_seen_by(w.person_id, task.id))),
    'subtasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title,
        'status', t.status, 'may_edit', app.edits_task(me, t)) order by t.sequence), '[]')
      from public.tasks t
      where t.entity_id = me.entity_id and t.parent_id = task.id and t.archived_at is null
        and exists (select from app.task_ids_seen_by(me.id, t.id))),
    'comments', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'by', app.full_name(u), 'at', c.created_at,
        'words', c.words, 'mentions', c.mentions) order by c.created_at), '[]')
      from public.task_comments c join public.users u on u.id = c.author_id
      where c.entity_id = me.entity_id and c.task_id = task.id),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'bytes', f.bytes,
        'by', app.full_name(u), 'at', f.ready_at) order by f.created_at), '[]')
      from public.task_files f join public.users u on u.id = f.added_by
      where f.entity_id = me.entity_id and f.task_id = task.id and f.ready_at is not null),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('at', h.created_at, 'by', h.actor_name, 'field', h.field,
        'was', h.was, 'now_is', h.now_is) order by h.created_at desc), '[]')
      from (
        select * from public.task_history one where one.entity_id = me.entity_id and one.task_id = task.id
        order by one.created_at desc limit 200) h),
    'may_edit', may_edit, 'may_comment', not app.is_view_only(me), 'i_watch', exists (
      select from public.task_watchers w
      where w.entity_id = me.entity_id and w.task_id = task.id and w.person_id = me.id),
    -- Only a person who can write a comment needs to know whom it could tell.
    'can_be_mentioned', case when app.is_view_only(me) then '[]' else (
      select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u),
        'first', coalesce(u.preferred_name, u.first_name), 'title', u.title) order by app.full_name(u)), '[]')
      from public.users u where u.id <> me.id and u.id in (select app.viewers_of(task))) end,
    -- What "Set parent" offers.
    'can_be_parent', case when not may_edit or exists (
        select from public.tasks t where t.entity_id = me.entity_id and t.parent_id = task.id) then '[]' else (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title) order by t.sequence), '[]')
      from (
        select k.id, k.code, k.title, k.sequence from (select app.task_ids_seen_by(me.id) as id offset 0) s
        join public.tasks k on k.id = s.id
        where k.entity_id = me.entity_id and k.project_id is not distinct from task.project_id and k.id <> task.id
          and k.parent_id is null and k.archived_at is null
        order by k.sequence desc limit 500) t) end);
end $$;

create or replace function app.task_page_with_time(called text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  page constant jsonb := app.task_page(called);
  me constant public.users := app.need_work();
  task public.tasks;
  linked uuid[];
begin
  if page is null then
    return null;
  end if;
  select t.* into task from public.tasks t where t.id = (page ->> 'id')::uuid;
  -- The tasks that this page may name because of a dependency, now or in its history.
  linked := array(
    select d.blocked_by_id from public.task_dependencies d where d.entity_id = me.entity_id and d.task_id = task.id
    union
    select named.id::uuid from jsonb_array_elements(page -> 'history') h
      cross join lateral (values (h ->> 'was'), (h ->> 'now_is')) named (id)
      where h ->> 'field' = 'blocked_by' and named.id is not null);
  return (
  with seen as materialized (select app.task_ids_seen_by(me.id) as id),
  named as materialized (select array(select s.id from seen s where s.id = any (linked)) as ids)
  select page || app.time_of_task(me, task) || jsonb_build_object('feedback', task.feedback,
    'checklist', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'words', c.words, 'is_done', c.is_done)
        order by c.place, c.created_at), '[]')
      from public.checklists c where c.entity_id = me.entity_id and c.task_id = task.id),
    'recurring', (select app.recurrence_details(me, r) from public.recurrences r where r.id = task.recurrence_id),
    'can_be_parent', case when exists (select from public.recurrences r where r.task_id = task.id) then '[]'
      else page -> 'can_be_parent' end,
    'history', (select coalesce(jsonb_agg(case when h ->> 'field' = 'blocked_by' then h || jsonb_build_object(
        'was', app.code_for(h ->> 'was', named.ids), 'now_is', app.code_for(h ->> 'now_is', named.ids)) else h end order by place), '[]')
      from jsonb_array_elements(page -> 'history') with ordinality one (h, place)
      where h ->> 'field' <> 'idle_pause' or app.tells_idle(me)),
    'blocked_by', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title,
        'status', t.status) order by d.created_at), '[]')
      from public.task_dependencies d join public.tasks t on t.id = d.blocked_by_id
      where d.entity_id = me.entity_id and d.task_id = task.id and t.id = any (named.ids)),
    'hidden_blockers', (select count(*) from public.task_dependencies d
      where d.entity_id = me.entity_id and d.task_id = task.id and d.blocked_by_id <> all (named.ids)),
    -- What "Add dependency" offers: those of the same project first.
    'can_block', case when not (page ->> 'may_edit')::boolean then '[]' else (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title) order by t.place), '[]')
      from (
        select one.id, one.code, one.title, row_number() over () as place from (
        select k.id, k.code, k.title from seen s join public.tasks k on k.id = s.id left join (select o.id, app.code_order(o.code) as place from public.projects o
          where o.entity_id = me.entity_id offset 0) p on p.id = k.project_id
        where k.entity_id = me.entity_id and k.id <> task.id and k.archived_at is null and not exists (
          select from public.task_dependencies d
          where d.entity_id = me.entity_id and d.task_id = task.id and d.blocked_by_id = k.id)
        order by k.project_id is not distinct from task.project_id desc, k.status = 'done',
          coalesce(p.place, app.code_order('TSK')) collate "C", k.sequence limit 500) one) t) end,
    'fields', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'kind', f.kind, 'choices', f.choices,
        'value', v.value) order by lower(f.name)), '[]')
      from public.custom_fields f
      left join public.custom_values v on v.entity_id = me.entity_id and v.task_id = task.id and v.field_id = f.id
      where f.entity_id = me.entity_id and (v.value is not null or f.project_ids is null
        or task.project_id = any (f.project_ids)))) from named);
end $$;
