-- M30: what was slow with millions of rows of activity.

-- The hours of the day are worked out once. Without "offset 0" Postgres asked for them again with each timer of the person.
create or replace function app.task_time_on(person uuid, on_day date) returns TABLE(entry_id uuid, task_id uuid, from_at timestamp with time zone, to_at timestamp with time zone, is_open boolean, minutes integer)
language plpgsql stable set search_path = '' as $$
begin
  return query
  select e.id, e.task_id, greatest(e.started_at, lower(d.hours)), least(coalesce(e.ended_at, app.clock()), upper(d.hours)),
      e.ended_at is null and app.clock() < upper(d.hours), round(app.timer_seconds(e.id, d.hours) / 60)::int
    from (select app.hours_of(person, null, on_day) as hours offset 0) d
    join public.users u on u.id = person
    join public.timer_entries e on e.entity_id = u.entity_id and e.person_id = u.id
      and e.started_at < upper(d.hours) and coalesce(e.ended_at, 'infinity') > lower(d.hours);
end $$;

-- Apps and websites read a quarter of a million lines for a week of 500 people, and put them all in order.
create or replace function app.report_apps(me users, f app.report_filter, skip integer, most integer)
 returns jsonb
 language plpgsql
 stable
 set search_path = ''
as $$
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
    -- One line for a person and an app first: that is a tenth of the lines to put in order for the count of people.
    used as materialized (
      select x.app, d.person_id, sum(x.minutes) as minutes from days d cross join lateral unnest(d.apps, d.app_min) x (app, minutes)
      group by x.app, d.person_id
    ),
    found as materialized (
      select n.name, n.kind, sum(x.minutes) as minutes, count(distinct x.person_id) as people, sum(sum(x.minutes)) over () as whole,
        row_number() over (order by sum(x.minutes) desc, lower(n.name), n.kind, n.name) as place
      from used x join app.apps_seen n on n.id = x.app
      group by n.name, n.kind
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'kind', o.kind, 'people', o.people, 'minutes', o.minutes,
        'share', round(100.0 * o.minutes / nullif(o.whole, 0), 1)) order by o.place), '[]')
      from found o where o.place > skip and o.place <= skip + most)));
end $$;

-- A report was made twice: once for its rows and once for the number that was found.
create or replace function public.report_run(report text, filters jsonb DEFAULT '{}'::jsonb, page integer DEFAULT 1, per_page integer DEFAULT 50, part_from date DEFAULT NULL::date, part_to date DEFAULT NULL::date, known_by timestamp with time zone DEFAULT NULL::timestamp with time zone) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('reports.view');
begin
  perform app.need(per_page between 1 and 25000, 'per_page');
  perform app.need(coalesce(part_from <= part_to, true), 'part_to');
  return (select r.answer || jsonb_build_object('large', (r.answer ->> 'found')::int > app.most_report_rows())
    from (select app.run_report(me, report, filters, (least(greatest(page, 1), 1000000) - 1) * per_page, per_page,
      daterange(part_from, part_to, '[]'), known_by) as answer offset 0) r);
end $$;

-- The place of a project in the order is worked out once, not again for each of its tasks. The same for one task below.
create or replace function public.tasks_page(show text DEFAULT 'all'::text, in_project uuid DEFAULT NULL::uuid, on_board uuid DEFAULT NULL::uuid, page integer DEFAULT 1, per_page integer DEFAULT 50, open_first boolean DEFAULT false) returns jsonb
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
    select t.id from public.tasks t left join (select o.id, o.archived_at, app.code_order(o.code) as place from public.projects o
      where o.entity_id = me.entity_id offset 0) p on p.id = t.project_id
    where t.entity_id = me.entity_id and t.id = any (seen) and t.archived_at is null
      and (in_project is null or t.project_id = in_project) and (in_project is not null or p.archived_at is null)
      and (on_board is null or t.board_id = on_board)
      and case show when 'mine' then t.assignee_id = me.id
        when 'week' then t.status <> 'done' and t.due_on between today and today + 6
        when 'overdue' then t.status <> 'done' and t.due_on < today
        else true end
    order by open_first and t.status = 'done', p.id is null, p.place collate "C", t.sequence);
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

-- What can block a task.
create or replace function app.task_page_with_time(called text) returns jsonb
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
          k.status = 'done', coalesce(p.place, app.code_order('TSK')) collate "C", k.sequence) as place
        from public.tasks k left join (select o.id, app.code_order(o.code) as place from public.projects o
          where o.entity_id = me.entity_id offset 0) p on p.id = k.project_id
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

-- The hours of a day are only worked out for days with a timer near them, which leaves out the days to come.
create or replace function app.sheet_days(person users, sheet timesheets, week date, measured boolean) returns TABLE(day date, activity_min integer, task_min integer, added_min integer, confirmed_min integer, words text, is_typed boolean)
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
        case when exists (select from public.timer_entries e where e.entity_id = person.entity_id and e.person_id = person.id
            and e.started_at < (week + n + 3)::timestamptz and coalesce(e.ended_at, 'infinity') > (week + n - 2)::timestamptz)
          then (select coalesce(sum(t.minutes), 0)::int from app.task_time_on(person.id, week + n) t) else 0 end as task
      from generate_series(0, 6) n) d
    left join public.timesheet_lines l on l.entity_id = sheet.entity_id and l.timesheet_id = sheet.id and l.day = d.day
    order by d.day;
end $$;

-- Who has a timesheet depends on the role and two marks of the person. The roles are looked up once for a whole company.
create function app.timesheet_roles(customer uuid) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select r.id from public.roles r
    where r.entity_id = customer and r.base not in ('super_admin', 'view_only') and app.role_may(r, 'work.view'));
$$;
create or replace function app.has_timesheet(person public.users) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(person.status = 'active' and person.has_work_login and person.role_id = any (app.timesheet_roles(person.entity_id)), false);
$$;

-- The list of all timesheets.
create or replace function public.timesheets_page(week date, page integer, per_page integer DEFAULT 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  readable constant uuid[] := app.my_person_ids();
  decides constant boolean := app.can('timesheets.decide');
  measures constant boolean := app.can('monitoring.view');
  with_sheet constant uuid[] := app.timesheet_roles(me.entity_id);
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
        and (s.id is not null or u.status = 'active' and u.has_work_login and u.role_id = any (with_sheet))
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

-- Asked for each timer of each day. In plpgsql the way to find the answer is worked out once for a connection, not each time.
create or replace function app.timer_seconds(entry uuid, during tstzrange DEFAULT '(,)'::tstzrange) returns numeric
language plpgsql stable set search_path = '' as $$
begin
  return (
    select coalesce(sum(greatest(0, extract(epoch from
        least(coalesce(s.to_at, app.clock()), coalesce(upper(during), 'infinity'))
          - greatest(s.from_at, coalesce(lower(during), '-infinity'))))), 0)
    from public.timer_segments s join public.timer_entries e on e.entity_id = s.entity_id and e.id = s.timer_entry_id
    where e.id = entry and s.kind = 'work');
end $$;

-- User Master. Whom the reader sees is worked out once, not for each person.
create or replace function public.users_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('masters.view');
  readable constant uuid[] := app.my_person_ids();
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'user_number', u.user_number, 'name', app.full_name(u), 'username', l.username,
      'employee_id', u.employee_id, 'title', u.title, 'role', r.name, 'location', place.name, 'area', a.name,
      'teams', coalesce((
        select jsonb_agg(t.name order by t.name) from public.team_members m join public.teams t on t.id = m.team_id
        where m.user_id = u.id), '[]'),
      'mode', coalesce(u.mode_override, r.default_mode), 'own_mode', u.mode_override is not null,
      'is_monitored', u.is_monitored, 'has_work_login', u.has_work_login, 'task_check_on', u.task_check_on,
      'status', u.status,
      'is_super_admin', r.base = 'super_admin') order by u.created_at, u.user_number), '[]')
    from public.users u
    join public.roles r on r.id = u.role_id
    join public.locations place on place.id = u.home_location_id
    join public.areas a on a.id = u.area_id
    left join public.user_logins l on l.user_id = u.id
    where u.entity_id = me.entity_id and u.id = any (readable));
end $$;

-- The same in the other lists that ask this for each row.
create or replace function public.leaders_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.users;
begin
  if not (app.can('masters.manage') or app.can('roles.manage')) then
    raise exception 'forbidden';
  end if;
  select * into me from public.users where id = app.my_user_id();
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', trim(u.first_name || ' ' || u.last_name),
      'role', r.name) order by u.first_name, u.last_name), '[]')
    from app.leaders(me.entity_id) one
    join public.users u on u.id = one.person_id join public.roles r on r.id = one.role_id
    where u.id = any ((select app.my_person_ids())::uuid[]));
end $$;


create or replace function public.roles_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('roles.view');
begin
  return (
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'base', r.base, 'default_mode', r.default_mode, 'mine', r.id = me.role_id,
      'rights', case when r.base = 'super_admin' then (select jsonb_agg(p.key) from app.permissions p)
        else coalesce((select jsonb_agg(g.permission) from public.role_permissions g where g.role_id = r.id), '[]') end,
      'can_have', coalesce((select jsonb_agg(p.key) from app.permissions p where r.base = any (p.may_have)), '[]'),
      'approver', (
        select jsonb_build_object('kind', s.kind, 'person_id', s.person_id,
          'person', (select trim(u.first_name || ' ' || u.last_name) || ' (' || pr.name || ')'
            from public.users u join public.roles pr on pr.id = u.role_id where u.id = s.person_id))
        from public.approver_settings s where s.entity_id = r.entity_id and s.role_id = r.id),
      'people_count', (select count(*) from public.users u
        where u.entity_id = r.entity_id and u.role_id = r.id and u.status <> 'deactivated'),
      -- Enough to recognise the group. The full list is in User Master.
      'people', coalesce((select jsonb_agg(first_ones.name) from (
        select trim(u.first_name || ' ' || u.last_name) as name from public.users u
        where u.entity_id = r.entity_id and u.role_id = r.id and u.status <> 'deactivated'
          and u.id = any ((select app.my_person_ids())::uuid[])
        order by 1 limit 20) first_ones), '[]'))
      order by array_position(array['super_admin', 'admin', 'manager', 'employee', 'view_only'], r.base), r.created_at, r.name)
    from public.roles r where r.entity_id = me.entity_id);
end $$;


create or replace function app.target_people(me users) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select u.id from public.users u where u.entity_id = me.entity_id and u.id = any ((select app.my_person_ids())::uuid[]) and u.id <> me.id
    and u.status <> 'deactivated' and u.is_monitored);
$$;


create or replace function app.target_teams(me users) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select t.id from public.teams t where t.entity_id = me.entity_id
    and (app.sees_everyone() or t.manager_id = any ((select app.my_person_ids())::uuid[])));
$$;


create or replace function public.report_choices(in_project text DEFAULT NULL::text) returns jsonb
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
      from public.teams t where t.entity_id = me.entity_id and t.id = any ((select app.my_team_ids())::uuid[])),
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'areas', (
        select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name) order by lower(a.name)), '[]')
        from public.areas a where a.entity_id = me.entity_id and a.location_id = l.id and a.id = any ((select app.my_area_ids())::uuid[]))) order by lower(l.name)), '[]')
      from public.locations l where l.entity_id = me.entity_id and l.id = any ((select app.my_location_ids())::uuid[])),
    'projects', (select coalesce(jsonb_agg(jsonb_build_object('id', p.code, 'name', p.name) order by app.code_order(p.code) collate "C"), '[]')
      from public.projects p where p.entity_id = me.entity_id and p.id in (select app.project_ids_seen_by(me.id))),
    -- Of the chosen project alone, or else those without a project: a company can have a hundred thousand.
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.code, 'name', t.title) order by app.code_order(t.code) collate "C"), '[]')
      from (select t.code, t.title from public.tasks t where t.entity_id = me.entity_id and t.project_id is not distinct from project and t.archived_at is null
        and t.id in (select app.task_ids_seen_by(me.id)) order by t.sequence desc limit 1000) t));
end $$;


create or replace function public.alerts_page(tab text, page integer, open_alert uuid DEFAULT NULL::uuid) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  me constant public.users := app.need_right('alerts.view');
  on_a_page constant int := 50;
  skipped constant bigint := (greatest(coalesce(page, 1), 1)::bigint - 1) * on_a_page;
  opened public.alerts;
  -- Known before the lists are planned, because someone who sees everyone needs another plan than someone who sees ten people.
  people constant uuid[] := array_remove(app.my_person_ids(), me.id);
  pcs constant uuid[] := app.my_pc_ids();
  budgets constant uuid[] := app.my_budget_project_ids();
  sees_money constant boolean := app.can('clients.view');
begin
  select a.* into opened from app.alerts_i_see a where a.id = open_alert;
  return (
    -- The same three parts as app.alerts_i_see.
    with seen as not materialized (
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id = any (people)
      union all
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id is null and a.pc_id = any (pcs)
      union all
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id is null and a.pc_id is null
        and (a.detail ->> 'project_id')::uuid = any (budgets) and (a.detail ->> 'by' = 'hours' or sees_money)
    ),
    counted as materialized (select s.state, count(*) as many from seen s group by s.state),
    disputes as materialized (select d.* from app.disputes_i_see(me) d),
    shown as (select s.id, s.fired_at from seen s where tab = 'all' or s.state = tab order by s.fired_at desc, s.id limit on_a_page offset skipped)
    select jsonb_build_object(
      'counts', (select jsonb_build_object('new', coalesce(sum(c.many) filter (where c.state = 'new'), 0),
        'disputed', coalesce(sum(c.many) filter (where c.state = 'disputed'), 0), 'resolved', coalesce(sum(c.many) filter (where c.state = 'resolved'), 0),
        'all', coalesce(sum(c.many), 0), 'disputes', (select count(*) from disputes)) from counted c),
      'alerts', (select coalesce(jsonb_agg(app.alert_line(a) order by s.fired_at desc, s.id), '[]') from shown s join public.alerts a on a.id = s.id),
      'disputes', case when tab = 'disputes' then (
        select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'number', d.number, 'comment', d.comment, 'state', d.state,
            'who', app.full_name(u), 'type', a.type,
            'detail', case when a.type = 'rule' then jsonb_build_object('rule', a.detail -> 'rule') end) order by d.state = 'waiting' desc, d.created_at desc, d.id), '[]')
          from (select x.* from disputes x order by x.state = 'waiting' desc, x.created_at desc, x.id limit on_a_page offset skipped) d
          join public.alerts a on a.id = d.alert_id join public.users u on u.id = a.person_id) else '[]' end,
      'open', case when opened.id is not null then app.alert_line(opened) || jsonb_build_object(
        'number', (select u.user_number from public.users u where u.id = opened.person_id),
        -- The day of a night shift is the one on which it began.
        'day', coalesce(opened.day, app.day_of(opened.person_id, opened.pc_id, opened.fired_at)),
        'mode', app.mode_of(opened.person_id),
        'own_mode', (select u.mode_override is not null from public.users u where u.id = opened.person_id),
        'place', (select l.name || ' › ' || r.name from public.pcs p join public.locations l on l.id = p.location_id
          join public.areas r on r.id = p.area_id where p.id = opened.pc_id),
        'may_open_pc', opened.pc_id = any ((select app.my_pc_ids())::uuid[]) and app.can('pcs.view'),
        'send_to', (app.alert_rule(me.entity_id, opened.type)).send_to,
        'resolved_by', (select app.full_name(u) from public.users u where u.id = opened.resolved_by),
        'notes', (select coalesce(jsonb_agg(jsonb_build_object('by', app.full_name(u), 'at', n.value ->> 'at', 'text', n.value ->> 'text')
          order by n.ordinality), '[]') from jsonb_array_elements(opened.notes) with ordinality n
          join public.users u on u.entity_id = opened.entity_id and u.id = (n.value ->> 'by')::uuid)) end,
      'silences', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name), '[]')
        from public.alert_silences s join public.locations l on l.id = s.location_id
        where s.entity_id = me.entity_id and s.undone_at is null and s.day = app.today_at(l.id)
          and (l.id = me.home_location_id or l.id = any ((select app.my_location_ids())::uuid[]))),
      'home', (select jsonb_build_object('id', l.id, 'name', l.name) from public.locations l where l.id = me.home_location_id),
      'may_decide', app.can('alerts.decide')));
end $$;
