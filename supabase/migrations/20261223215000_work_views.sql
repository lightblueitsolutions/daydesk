-- M21: the Work dashboard, My Work, four views of the same tasks, saved views and search.

-------------------------------------------------------------------------------------------------------- views to keep

-- How one person likes to look at tasks. It belongs to whoever made it, and holds no tasks itself.
create table public.saved_views (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  person_id uuid not null,
  name text not null check (char_length(trim(name)) between 1 and 60),
  layout text not null check (layout in ('list', 'board', 'table', 'gantt')),
  show text not null check (show in ('all', 'mine', 'week', 'overdue')),
  project_id uuid,
  board_id uuid,
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, project_id) references public.projects (entity_id, id),
  foreign key (entity_id, project_id, board_id) references public.boards (entity_id, project_id, id)
    on delete set null (board_id)
);
create unique index saved_views_name on public.saved_views (entity_id, person_id, lower(name));
create index saved_views_board on public.saved_views (entity_id, project_id, board_id);
create trigger touch before update on public.saved_views for each row execute function app.touch();

create table public.task_favourites (
  entity_id uuid not null references public.entities (id),
  task_id uuid not null,
  person_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (entity_id, task_id, person_id),
  foreign key (entity_id, task_id) references public.tasks (entity_id, id),
  foreign key (entity_id, person_id) references public.users (entity_id, id)
);
create index task_favourites_person on public.task_favourites (entity_id, person_id);

alter table public.saved_views enable row level security;
alter table public.task_favourites enable row level security;
create policy saved_views_read on public.saved_views for select to authenticated
  using (entity_id = (select app.my_entity_id()) and person_id = (select app.my_user_id()));
create policy task_favourites_read on public.task_favourites for select to authenticated
  using (entity_id = (select app.my_entity_id()) and person_id = (select app.my_user_id()));
grant select on public.saved_views, public.task_favourites to authenticated;

-- Keeps a view under a name. The same name again replaces it, so that one name never means two views.
create function public.saved_view_save(view_id uuid, typed jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  view public.saved_views;
begin
  view.name := app.typed('name', typed ->> 'name', 1, 60);
  view.layout := typed ->> 'layout';
  view.show := typed ->> 'show';
  view.project_id := app.typed_id('project', typed ->> 'project_id');
  view.board_id := app.typed_id('board', typed ->> 'board_id');
  perform app.need(coalesce(view.layout in ('list', 'board', 'table', 'gantt'), false), 'layout');
  perform app.need(coalesce(view.show in ('all', 'mine', 'week', 'overdue'), false), 'show');
  perform app.need(view_id is not null, 'id');
  perform app.need(view.project_id is null or view.project_id in (select app.project_ids_seen_by(me.id)), 'project');
  perform app.need(view.board_id is null or exists (
    select from public.boards b
    where b.entity_id = me.entity_id and b.project_id = view.project_id and b.id = view.board_id), 'board');
  perform pg_advisory_xact_lock(hashtextextended('saved views ' || me.id, 0));
  -- The same form again, or the same name, takes the place of what was there.
  delete from public.saved_views v
    where v.entity_id = me.entity_id and v.person_id = me.id and (v.id = view_id or lower(v.name) = lower(view.name));
  -- Only those the person sees count, because only those can be removed to make room.
  if (select count(*) from public.saved_views v where v.entity_id = me.entity_id and v.person_id = me.id
      and (v.project_id is null or v.project_id in (select app.project_ids_seen_by(me.id)))) >= 30 then
    raise exception 'limit_reached';
  end if;
  insert into public.saved_views (id, entity_id, person_id, name, layout, show, project_id, board_id)
    values (view_id, me.entity_id, me.id, view.name, view.layout, view.show, view.project_id, view.board_id);
  perform app.write_audit(me.entity_id, me.id, 'View saved', 'user', me.id, null, null, view.name);
exception when unique_violation then
  raise exception 'not_found';
end $$;

create function public.saved_view_remove(view_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  removed text;
begin
  delete from public.saved_views v where v.id = view_id and v.entity_id = me.entity_id and v.person_id = me.id
    returning v.name into removed;
  if removed is not null then
    perform app.write_audit(me.entity_id, me.id, 'View removed', 'user', me.id, null, null, removed);
  end if;
end $$;

create function public.task_favourite(task_id uuid, favourite boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  task public.tasks;
begin
  select t.* into task from public.tasks t where t.id in (select app.task_ids_seen_by(me.id, task_favourite.task_id));
  if task.id is null then
    raise exception 'not_found';
  end if;
  if favourite then
    insert into public.task_favourites (entity_id, task_id, person_id) values (me.entity_id, task.id, me.id)
      on conflict do nothing;
  else
    delete from public.task_favourites f
      where f.entity_id = me.entity_id and f.task_id = task.id and f.person_id = me.id;
  end if;
  if found then
    perform app.write_audit(me.entity_id, me.id,
      case when favourite then 'Task added to favourites' else 'Task removed from favourites' end,
      'task', task.id, null, null, app.task_name(task));
  end if;
end $$;

------------------------------------------------------------------------------------------------------ who may change what

-- Which of these tasks, all of which the person sees, they may change: their own, and those of the projects they run. A
-- Manager also changes the standalone tasks of the people they see. This is the one place that says so.
create function app.tasks_i_edit(me public.users, tasks uuid[]) returns uuid[]
language plpgsql stable set search_path = '' as $$
declare
  manages constant boolean := app.role_may(app.role_of(me.id), 'work.manage');
  everywhere constant boolean := manages and app.sees_everyone();
  projects constant uuid[] := case when manages and not everywhere then app.team_project_ids(me) end;
begin
  if app.is_view_only(me) then
    return '{}';
  end if;
  return array(
    select t.id from public.tasks t
    where t.id = any (tasks) and (t.assignee_id = me.id or t.created_by = me.id or everywhere
      or (manages and (t.project_id is null or t.project_id = any (projects)))));
end $$;
create or replace function app.edits_task(me public.users, task public.tasks) returns boolean
language sql stable set search_path = '' as $$
  select task.id = any (app.tasks_i_edit(me, array[task.id]));
$$;

---------------------------------------------------------------------------------------------------------- the pages

create or replace function app.task_line(task public.tasks) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', task.id, 'code', task.code, 'title', task.title,
    'type', (select t.name from public.task_types t where t.id = task.type_id),
    'assignee', (select app.full_name(u) from public.users u where u.id = task.assignee_id),
    'status', task.status, 'priority', task.priority, 'start_on', task.start_on, 'due_on', task.due_on,
    'estimate_min', task.estimate_min, 'labels', to_jsonb(app.labels_of(task)),
    'comments', (select count(*) from public.task_comments c where c.entity_id = task.entity_id and c.task_id = task.id));
$$;

-- The tasks the caller sees that count as work now: not archived, and not of an archived project.
create function app.my_live_tasks(me public.users) returns setof public.tasks
language sql stable rows 1000 set search_path = '' as $$
  select t.* from public.tasks t
  where t.entity_id = me.entity_id and t.archived_at is null and t.id in (select app.task_ids_seen_by(me.id))
    and not exists (select from public.projects p where p.id = t.project_id and p.archived_at is not null);
$$;

-- A page of the tasks the caller sees, for each of the four views, with how many there are of each status on all pages.
-- The board and the Gantt view ask for the open ones first, so that years of finished tasks don't push them away.
drop function public.tasks_page(text, uuid, uuid, int);
create function public.tasks_page(show text default 'all', in_project uuid default null, on_board uuid default null,
  page int default 1, per_page int default 50, open_first boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  today constant date := app.my_day(me);
  seen constant uuid[] := array(select app.task_ids_seen_by(me.id));
  chosen uuid[];
  shown uuid[];
  mine uuid[];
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
        'subtasks', (select count(*) from public.tasks s where s.entity_id = me.entity_id and s.parent_id = t.id
          and s.archived_at is null and s.id = any (seen)),
        'subtasks_done', (select count(*) from public.tasks s where s.entity_id = me.entity_id and s.parent_id = t.id
          and s.archived_at is null and s.status = 'done' and s.id = any (seen))) order by one.place), '[]')
      from unnest(shown) with ordinality one (id, place)
      join public.tasks t on t.id = one.id));
end $$;

-- One line for the short lists of the dashboard.
create function app.task_brief(task public.tasks) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('code', task.code, 'title', task.title, 'due_on', task.due_on,
    'assignee', (select app.full_name(u) from public.users u where u.id = task.assignee_id));
$$;

-- What the first page of Work counts. Only what the caller sees is in it.
create function public.work_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  today constant date := app.my_day(me);
begin
  return (
    with tasks as materialized (
      select t.* from app.my_live_tasks(me) t
    ),
    projects as materialized (
      select p.*, coalesce(k.tasks, 0) as tasks, coalesce(k.done, 0) as done, coalesce(k.late, false) as late
      from public.projects p
      left join (
        select t.project_id, count(*) as tasks, count(*) filter (where t.status = 'done') as done,
          bool_or(t.status <> 'done' and t.due_on < today) as late
        from tasks t group by t.project_id) k on k.project_id = p.id
      where p.archived_at is null and p.id in (select app.project_ids_seen_by(me.id))
    ),
    open_tasks as (
      select t.*, row_number() over (partition by t.due_on < today order by t.due_on, t.code) as turn
      from tasks t where t.status <> 'done' and t.due_on < today + 7
    )
    select jsonb_build_object('today', today, 'may_create', app.role_may(app.role_of(me.id), 'work.manage'),
      'projects', (select count(*) from projects),
      'active', (select count(*) from projects p where p.status = 'active'),
      'completed', (select count(*) from projects p where p.status = 'completed'),
      'on_hold', (select count(*) from projects p where p.status = 'on_hold'),
      'overdue_projects', (select count(*) from projects p where p.status = 'active' and p.late),
      'tasks', (select count(*) from tasks),
      'done', (select count(*) from tasks t where t.status = 'done'),
      'people', (select count(distinct t.assignee_id) from tasks t),
      'due_this_week', (select count(*) from open_tasks t where t.due_on >= today),
      'overdue', (select count(*) from open_tasks t where t.due_on < today),
      'listed', (select coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name,
          'is_sub', p.parent_id is not null, 'owner', (select app.full_name(u) from public.users u where u.id = p.owner_id),
          'status', p.status, 'tasks', p.tasks, 'done', p.done, 'due_on', p.due_on)
          order by app.code_order(p.code) collate "C"), '[]')
        from (select * from projects order by app.code_order(code) collate "C" limit 50) p),
      'upcoming', (select coalesce(jsonb_agg(app.task_brief(k) order by o.due_on, o.code), '[]')
        from open_tasks o join public.tasks k on k.id = o.id where o.due_on >= today and o.turn <= 8),
      'late', (select coalesce(jsonb_agg(app.task_brief(k) order by o.due_on, o.code), '[]')
        from open_tasks o join public.tasks k on k.id = o.id where o.due_on < today and o.turn <= 8)));
end $$;

-- People who monitor start on what they monitor, everyone else with Work on My Work. Nothing when nobody is signed in.
create function public.starts_in_work() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
begin
  return case when me is not null then
    (app.work_person(me)).id is not null and not app.role_may(app.role_of(me), 'monitoring.view') end;
end $$;

-- The caller's own tasks, those they watch, and those they marked.
create function public.my_work(tab text default 'open', page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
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
    select jsonb_build_object('today', app.my_day(me), 'found', (select count(*) from in_tab),
      'counts', (select jsonb_build_object('open', count(*) filter (where t.is_mine and t.status <> 'done'),
          'done', count(*) filter (where t.is_mine and t.status = 'done'),
          'watching', count(*) filter (where t.is_watched and t.is_mine is not true),
          'favourites', count(*) filter (where t.is_favourite)) from tasks t),
      'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'code', k.code, 'title', k.title,
          'project', (select p.name from public.projects p where p.id = k.project_id), 'status', k.status,
          'priority', k.priority, 'due_on', k.due_on, 'is_favourite', one.is_favourite) order by one.place), '[]')
        from in_tab one join public.tasks k on k.id = one.id
        where one.place > 50 * (greatest(page, 1) - 1) and one.place <= 50 * greatest(page, 1)),
      'projects', (select coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name)
          order by app.code_order(p.code) collate "C"), '[]')
        from (select p.code, p.name from public.projects p where p.id in (select t.project_id from tasks t where t.is_mine)
          order by app.code_order(p.code) collate "C" limit 50) p)));
end $$;

---------------------------------------------------------------------------------------------------------------- search

-- What the caller sees that has these words in it, 12 of each kind. Nothing here says that anything else exists. A kind
-- that isn't theirs to search is null. An Employee gets tasks only.
create function public.search_all(words text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.users;
  asked constant text := lower(trim(left(words, 100)));
  worker constant boolean := (app.work_person(app.my_user_id())).id is not null;
  is_employee boolean;
  people constant uuid[] := app.my_person_ids();
  -- Who may read usernames in User Master may also find a person by one.
  knows_usernames constant boolean := app.can('masters.view');
  pcs uuid[];
begin
  select u.* into me from public.users u where u.id = app.my_user_id();
  if me.id is null then
    raise exception 'forbidden';
  end if;
  is_employee := (select r.base = 'employee' from public.roles r where r.id = me.role_id);
  if app.can('monitoring.view') and app.can('pcs.view') then
    pcs := app.my_pc_ids();
  end if;
  return jsonb_build_object(
    'people', case when not is_employee then (
      select jsonb_build_object('found', count(*), 'listed', coalesce(jsonb_agg(jsonb_build_object('name', f.name,
        'number', f.user_number, 'title', f.title, 'is_monitored', f.is_monitored) order by f.turn) filter (where f.turn <= 12), '[]'))
      from (
        select app.full_name(u) as name, u.user_number, u.title, u.is_monitored,
          row_number() over (order by lower(app.full_name(u)), u.id) as turn
        from public.users u left join public.user_logins l on l.entity_id = u.entity_id and l.user_id = u.id
        where u.entity_id = me.entity_id and u.id = any (people) and u.status <> 'deactivated' and asked <> ''
          and strpos(lower(concat_ws(' ', app.full_name(u), case when knows_usernames then l.username end, u.user_number, u.title)), asked) > 0) f) end,
    'pcs', case when pcs is not null and not is_employee then (
      select jsonb_build_object('found', count(*), 'listed', coalesce(jsonb_agg(jsonb_build_object('number', f.number,
        'name', f.windows_name, 'place', f.place) order by f.turn) filter (where f.turn <= 12), '[]'))
      from (
        select p.number, p.windows_name, app.area_words(p.area_id) as place, row_number() over (order by p.number) as turn
        from public.pcs p
        where p.entity_id = me.entity_id and p.id = any (pcs) and asked <> ''
          and strpos(lower(concat_ws(' ', p.number, p.windows_name)), asked) > 0) f) end,
    'tasks', case when worker then (
      select jsonb_build_object('found', count(*), 'listed', coalesce(jsonb_agg(jsonb_build_object('code', f.code,
        'title', f.title) order by f.turn) filter (where f.turn <= 12), '[]'))
      from (
        select t.code, t.title, row_number() over (order by lower(t.code) <> asked, t.status = 'done', t.code) as turn
        from app.my_live_tasks(me) t
        where asked <> '' and strpos(lower(t.code || ' ' || t.title), asked) > 0) f) end);
end $$;

grant execute on function public.saved_view_save(uuid, jsonb), public.saved_view_remove(uuid),
  public.task_favourite(uuid, boolean), public.tasks_page(text, uuid, uuid, int, int, boolean), public.work_home(), public.starts_in_work(),
  public.my_work(text, int), public.search_all(text)
  to authenticated;
