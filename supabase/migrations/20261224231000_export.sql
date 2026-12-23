-- M28: everything that a company has, in zip files (01-prd.md A10). A background job makes one part after another. Each lies in the
-- private file store for 24 hours. Only a Super Admin can ask for it, also when the company is locked for non-payment.
-- And the screenshots and recordings of one person's day, for whoever has the right to export them.

alter table public.export_jobs
  add kind text not null default 'report' check (kind in ('report', 'media', 'all_data')),
  -- How far the parts have come. Only the site reads it.
  add reached jsonb,
  drop constraint export_jobs_check,
  drop constraint export_jobs_format_check,
  add check ((state = 'ready') <= (bytes is not null and ends_at is not null and (kind = 'all_data' or file_path is not null))),
  add check (format in ('xlsx', 'pdf', 'zip') and (kind = 'media' or (format = 'zip') = (kind = 'all_data')));
create unique index export_jobs_one_of_all on public.export_jobs (entity_id) where kind = 'all_data' and state = 'waiting';

create table app.export_parts (
  job_id uuid not null references public.export_jobs (id) on delete cascade,
  part int not null,
  path text not null,
  bytes bigint not null check (bytes >= 0),
  created_at timestamptz not null default now(),
  primary key (job_id, part)
);
alter table app.export_parts enable row level security;

-- ---------- Asking for it ----------
-- The signed-in Super Admin. A locked company's one too, who can do nothing else.
create function app.need_super_admin() returns public.users
language plpgsql stable set search_path = '' as $$
declare
  me public.users;
begin
  select u.* into me from public.users u join public.roles r on r.entity_id = u.entity_id and r.id = u.role_id
    join public.user_logins l on l.user_id = u.id
    where u.id = app.signed_in_user_id() and u.status = 'active' and r.base = 'super_admin' and not l.force_password_reset
      and app.second_step(app.my_session()) is null;
  if me.id is null then
    raise exception 'forbidden';
  end if;
  return me;
end $$;

create function app.is_super_admin(person uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from public.users u join public.roles r on r.entity_id = u.entity_id and r.id = u.role_id
    where u.id = person and u.status = 'active' and r.base = 'super_admin');
$$;

create function public.export_start(id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_super_admin();
  first_day date;
begin
  perform app.need(export_start.id is not null, 'id');
  perform from public.entities e where e.id = me.entity_id for no key update;
  if exists (select from public.export_jobs j where j.id = export_start.id) then
    return;
  elsif exists (select from public.export_jobs j where j.entity_id = me.entity_id and j.kind = 'all_data' and j.state = 'waiting') then
    raise exception 'already_running';
  elsif (select count(*) from public.export_jobs j where j.entity_id = me.entity_id and j.kind = 'all_data'
      and j.created_at > now() - interval '1 day') >= 3 then
    raise exception 'too_many';
  end if;
  first_day := least((select min(d.day) from public.daily_summaries d where d.entity_id = me.entity_id),
    (select min(t.started_at)::date from public.timer_entries t where t.entity_id = me.entity_id), (select e.created_at::date - 1 from public.entities e where e.id = me.entity_id));
  insert into public.export_jobs (id, entity_id, asked_by, kind, report, format, filters)
    values (export_start.id, me.entity_id, me.id, 'all_data', 'all_data', 'zip', jsonb_build_object('from', first_day, 'to', app.my_day(me)));
  perform app.write_audit(me.entity_id, me.id, 'Export all data', 'company', me.entity_id, null, null, 'Started full company export');
end $$;

-- The export that runs, and the newest one whose files are still there.
create function public.export_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_super_admin();
begin
  return jsonb_build_object(
    'short_name', (select e.short_name from public.entities e where e.id = me.entity_id),
    'time_zone', coalesce(app.zone_of(me.id, null), 'Asia/Kolkata'),
    'today', app.my_day(me),
    'running', (select jsonb_build_object('started_at', j.created_at, 'failing', j.tries >= 3,
        'parts', (select count(*) from app.export_parts p where p.job_id = j.id))
      from public.export_jobs j where j.entity_id = me.entity_id and j.kind = 'all_data' and j.state = 'waiting'),
    'ready', (select jsonb_build_object('id', j.id, 'made_on', (j.created_at at time zone coalesce(app.zone_of(me.id, null), 'Asia/Kolkata'))::date, 'ends_at', j.ends_at,
        'parts', (select jsonb_agg(jsonb_build_object('part', p.part, 'bytes', p.bytes) order by p.part) from app.export_parts p where p.job_id = j.id))
      from public.export_jobs j where j.entity_id = me.entity_id and j.kind = 'all_data' and j.state = 'ready' and j.ends_at > now()
      order by j.ready_at desc limit 1));
end $$;

-- About how large it will be. Of a very large company it isn't known within a few seconds, and then there is no answer.
create function public.export_size() returns bigint
language plpgsql stable security definer set search_path = '' set statement_timeout = '7s' as $$
declare
  me constant public.users := app.need_super_admin();
begin
  return (select coalesce(sum(s.bytes), 0) from public.screenshots s where s.entity_id = me.entity_id and s.taken_at > app.kept_from('screenshot', me.entity_id))
    + (select coalesce(sum(r.bytes), 0) from public.recordings r where r.entity_id = me.entity_id and r.asked_at > app.kept_from('recording', me.entity_id))
    + (select coalesce(sum(g.bytes), 0) from public.print_pages g where g.entity_id = me.entity_id)
    + (select coalesce(sum(f.bytes), 0) from public.task_files f where f.entity_id = me.entity_id and f.ready_at is not null);
end $$;

create function public.export_part_open(job uuid, part int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_super_admin();
begin
  return (select jsonb_build_object('path', p.path, 'part', p.part, 'made_on', (j.created_at at time zone coalesce(app.zone_of(me.id, null), 'Asia/Kolkata'))::date,
      'short_name', (select e.short_name from public.entities e where e.id = me.entity_id))
    from public.export_jobs j join app.export_parts p on p.job_id = j.id and p.part = export_part_open.part
    where j.id = job and j.entity_id = me.entity_id and j.kind = 'all_data' and j.state = 'ready' and j.ends_at > now());
end $$;

-- ---------- Making it ----------
-- The next part to make. A part that didn't come within 6 minutes is made again: twice, and from then on once an hour.
create function public.export_part_take() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  job public.export_jobs;
begin
  select j.* into job from public.export_jobs j where j.kind = 'all_data' and j.state = 'waiting' and coalesce(j.busy_until < now(), true) and j.tries < 24
      and app.is_super_admin(j.asked_by)
    order by j.busy_until nulls first, j.created_at limit 1 for update skip locked;
  if job.id is null then
    return null;
  end if;
  insert into app.old_files (path, delete_after) select job.file_path, now() + interval '10 minutes' where job.file_path is not null
    on conflict do nothing;
  update public.export_jobs j set tries = j.tries + 1, busy_until = now() + case when j.tries < 2 then interval '6 minutes' else interval '1 hour' end,
      file_path = format('%s/exports/%s.zip', j.entity_id, gen_random_uuid())
    where j.id = job.id returning j.* into job;
  return jsonb_build_object('id', job.id, 'path', job.file_path, 'tries', job.tries, 'reached', job.reached, 'from', job.filters -> 'from', 'to', job.filters -> 'to',
    'started_at', job.created_at, 'time_zone', coalesce(app.zone_of(job.asked_by, null), 'Asia/Kolkata'),
    'reports', (select to_jsonb(app.reports_of(u)) from public.users u where u.id = job.asked_by),
    'company', (select e.name from public.entities e where e.id = job.entity_id),
    'words', (select coalesce(jsonb_agg(jsonb_build_object('word', t.word, 'singular', t.singular, 'plural', t.plural)), '[]')
      from public.terminology t where t.entity_id = job.entity_id));
end $$;

-- The job that a part is being made for. Anything else is refused.
create function app.need_export(job uuid) returns public.export_jobs
language plpgsql stable set search_path = '' as $$
declare
  asked public.export_jobs;
begin
  select j.* into asked from public.export_jobs j where j.id = job and j.kind = 'all_data' and j.state = 'waiting' and j.busy_until > now();
  if asked.id is null then
    raise exception 'not_found';
  end if;
  return asked;
end $$;

create function public.export_report(job uuid, report text, page int, per_page int, from_day date, to_day date, part_from date, part_to date)
returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '60s' as $$
declare
  asked constant public.export_jobs := app.need_export(job);
begin
  return (select app.run_report(u, export_report.report, jsonb_build_object('from', from_day, 'to', to_day), (page - 1) * per_page, per_page,
    daterange(part_from, part_to, '[]'), asked.created_at) from public.users u where u.id = asked.asked_by);
end $$;

-- One list of what the company has, a page after another, the oldest first. Moments are in the time zone $5, and $6 asked for it.
create function app.export_list(list text) returns text
language sql immutable set search_path = '' as $$
  select case list
    when 'people' then $q$ select u.created_at as at, u.id, jsonb_build_array(u.user_number, u.first_name, u.last_name, u.employee_id, u.title,
        l.username, l.email, u.mobile, r.name, h.name, a.name, app.full_name(m), u.status) as cells
      from public.users u join public.roles r on r.id = u.role_id left join public.locations h on h.id = u.home_location_id
        left join public.areas a on a.id = u.area_id left join public.user_logins l on l.user_id = u.id
        left join public.users m on m.id = u.reporting_manager_id where u.entity_id = $1 $q$
    when 'places' then $q$ select a.created_at as at, a.id, jsonb_build_array(l.name, a.name, l.city, l.address, l.phone, l.time_zone, a.is_active) as cells
      from public.areas a join public.locations l on l.id = a.location_id where a.entity_id = $1 $q$
    when 'clients' then $q$ select c.created_at as at, c.id, jsonb_build_array(c.code, c.name, c.country, c.city, c.currency, c.payment_terms, c.tax_id,
        c.contact_name, c.phone, c.email, c.archived_at is not null) as cells from public.clients c where c.entity_id = $1 $q$
    when 'projects' then $q$ select p.created_at as at, p.id, jsonb_build_array(p.code, p.name, b.code, c.name, t.name, app.full_name(o), p.status, p.start_on, p.due_on,
        p.is_billable, p.archived_at is not null) as cells
      from public.projects p left join public.projects b on b.id = p.parent_id left join public.clients c on c.id = p.client_id
        left join public.teams t on t.id = p.team_id left join public.users o on o.id = p.owner_id where p.entity_id = $1 $q$
    when 'tasks' then $q$ select t.created_at as at, t.id, jsonb_build_array(t.code, t.title, p.code, b.code, t.description, t.status, t.priority, app.full_name(a), app.full_name(c),
        t.start_on, t.due_on, t.estimate_min, t.is_billable, to_char(t.completed_at at time zone $5, 'YYYY-MM-DD HH24:MI'), t.archived_at is not null) as cells
      from public.tasks t left join public.projects p on p.id = t.project_id left join public.tasks b on b.id = t.parent_id
        left join public.users a on a.id = t.assignee_id left join public.users c on c.id = t.created_by where t.entity_id = $1 $q$
    when 'comments' then $q$ select c.created_at as at, c.id, jsonb_build_array(to_char(c.created_at at time zone $5, 'YYYY-MM-DD HH24:MI'), t.code, app.full_name(u), c.words) as cells
      from public.task_comments c join public.tasks t on t.id = c.task_id left join public.users u on u.id = c.author_id where c.entity_id = $1 $q$
    when 'timers' then $q$ select e.started_at as at, e.id, jsonb_build_array(app.full_name(u), t.code, to_char(e.started_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'),
        to_char(e.ended_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), e.stop_reason, e.edit_reason) as cells
      from public.timer_entries e join public.tasks t on t.id = e.task_id join public.users u on u.id = e.person_id where e.entity_id = $1 $q$
    when 'self_reports' then $q$ select r.created_at as at, r.id, jsonb_build_array(r.day, app.full_name(u), r.finished, r.blocked, r.plan) as cells
      from public.self_reports r join public.users u on u.id = r.person_id where r.entity_id = $1 $q$
    when 'rates' then $q$ select r.created_at as at, r.id, jsonb_build_array(r.level, app.full_name(u), r.job_title, p.code, c.name, r.amount, r.currency, r.starts_on) as cells
      from public.rates r left join public.users u on u.id = r.person_id left join public.projects p on p.id = r.project_id
        left join public.clients c on c.id = r.client_id where r.entity_id = $1 $q$
    when 'timesheets' then $q$ select s.created_at as at, s.id, jsonb_build_array(app.full_name(u), s.week_start, s.state,
        to_char(s.submitted_at at time zone $5, 'YYYY-MM-DD HH24:MI'), app.full_name(a), to_char(s.decided_at at time zone $5, 'YYYY-MM-DD HH24:MI'), s.note) as cells
      from public.timesheets s join public.users u on u.id = s.person_id left join public.users a on a.id = s.approver_id where s.entity_id = $1 $q$
    when 'timesheet_days' then $q$ select s.created_at as at, l.id, jsonb_build_array(app.full_name(u), l.day, l.words, l.activity_min, l.task_min, l.typed_min,
        l.typed_as, l.confirmed_min) as cells
      from public.timesheet_lines l join public.timesheets s on s.id = l.timesheet_id join public.users u on u.id = s.person_id where l.entity_id = $1 $q$
    when 'checks' then $q$ select c.created_at as at, c.id, jsonb_build_array(c.day, app.full_name(u), t.code, c.app_or_site, c.minutes, c.tier, c.state, app.full_name(b)) as cells
      from public.task_checks c join public.tasks t on t.id = c.task_id join public.users u on u.id = c.person_id left join public.users b on b.id = c.decided_by
      -- Nobody sees a flag about themselves, whatever their role.
      where c.entity_id = $1 and c.person_id <> $6 $q$
    when 'budgets' then $q$ select b.created_at as at, b.id, jsonb_build_array(p.code, p.name, round(b.minutes / 60.0, 2), b.amount, c.currency) as cells
      from public.budgets b join public.projects p on p.id = b.project_id left join public.clients c on c.id = p.client_id where b.entity_id = $1 $q$
    when 'fields' then $q$ select t.created_at as at, md5(v.task_id::text || v.field_id)::uuid as id, jsonb_build_array(t.code, f.name, v.value) as cells
      from public.custom_values v join public.tasks t on t.id = v.task_id join public.custom_fields f on f.id = v.field_id where v.entity_id = $1 $q$
    when 'history' then $q$ select h.created_at as at, h.id, jsonb_build_array(to_char(h.created_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), t.code, h.actor_name, h.field, h.was, h.now_is) as cells
      from public.task_history h join public.tasks t on t.id = h.task_id where h.entity_id = $1 $q$
    when 'disputes' then $q$ select d.created_at as at, d.id, jsonb_build_array(d.number, to_char(d.created_at at time zone $5, 'YYYY-MM-DD HH24:MI'), app.full_name(u), a.type, a.day, d.comment,
        d.state, app.full_name(b), to_char(d.decided_at at time zone $5, 'YYYY-MM-DD HH24:MI')) as cells
      from public.alert_disputes d join public.alerts a on a.id = d.alert_id left join public.users u on u.id = a.person_id left join public.users b on b.id = d.decided_by
      where d.entity_id = $1 $q$
    when 'checklists' then $q$ select c.created_at as at, c.id, jsonb_build_array(t.code, c.words, c.is_done) as cells
      from public.checklists c join public.tasks t on t.id = c.task_id where c.entity_id = $1 $q$
    when 'teams' then $q$ select t.created_at as at, md5(t.id::text || coalesce(m.user_id::text, ''))::uuid as id, jsonb_build_array(t.name, t.about, app.full_name(l), app.full_name(u)) as cells
      from public.teams t left join public.users l on l.id = t.manager_id left join public.team_members m on m.team_id = t.id
        left join public.users u on u.id = m.user_id where t.entity_id = $1 $q$
    when 'rules' then $q$ select r.created_at as at, r.id, jsonb_build_array(r.number, r.name, r.type, r.trigger::text, r.actions::text, r.is_on,
        to_char(r.created_at at time zone $5, 'YYYY-MM-DD HH24:MI'), to_char(r.deleted_at at time zone $5, 'YYYY-MM-DD HH24:MI')) as cells
      from public.rules r where r.entity_id = $1 $q$
    when 'notices' then $q$ select n.confirmed_at as at, n.id, jsonb_build_array(to_char(n.confirmed_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), p.number, app.full_name(u), n.account_name, n.notice_version) as cells
      from public.notice_confirmations n join public.pcs p on p.id = n.pc_id left join public.users u on u.id = n.person_id where n.entity_id = $1 $q$
    when 'live_views' then $q$ select v.started_at as at, v.id, jsonb_build_array(to_char(v.started_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'),
        to_char(v.ended_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), app.full_name(w), p.number, app.full_name(u), v.kind, v.sound) as cells
      from public.live_view_sessions v join public.pcs p on p.id = v.pc_id left join public.users w on w.id = v.viewer_id
        left join public.users u on u.id = v.person_id where v.entity_id = $1 $q$
    when 'clipboard' then $q$ select e.happened_at as at, e.id, jsonb_build_array(to_char(e.happened_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), app.full_name(u), p.number, e.copied_text) as cells
      from public.clipboard_events e join public.pcs p on p.id = e.pc_id left join public.users u on u.id = e.person_id
      where e.entity_id = $1 and e.happened_at > app.kept_from('clipboard', $1) $q$
    when 'network' then $q$ select e.started_at as at, e.id, jsonb_build_array(to_char(e.started_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'),
        to_char(e.ended_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), app.full_name(u), p.number, e.kind, e.name) as cells
      from public.network_events e join public.pcs p on p.id = e.pc_id left join public.users u on u.id = e.person_id
      where e.entity_id = $1 and e.started_at > app.kept_from('log', $1) $q$
    when 'signins' then $q$ select e.happened_at as at, e.id, jsonb_build_array(to_char(e.happened_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), p.number, e.account_name, app.full_name(u)) as cells
      from public.failed_signins e join public.pcs p on p.id = e.pc_id left join public.users u on u.id = e.person_id
      where e.entity_id = $1 and e.happened_at > app.kept_from('log', $1) $q$
    when 'places_seen' then $q$ select e.happened_at as at, e.id, jsonb_build_array(to_char(e.happened_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), p.number, app.full_name(u), e.place) as cells
      from public.location_snapshots e join public.pcs p on p.id = e.pc_id left join public.users u on u.id = e.person_id
      where e.entity_id = $1 and e.happened_at > app.kept_from('log', $1) $q$
    when 'audit' then $q$ select e.created_at as at, e.id, jsonb_build_array(to_char(e.created_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), e.actor_name, e.action, e.detail, e.before_after::text) as cells
      from public.audit_log e where e.entity_id = $1 $q$
  end;
$$;

create function public.export_rows_of(job uuid, list text, after jsonb, most int) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '60s' set plan_cache_mode = 'force_custom_plan' as $$
declare
  asked constant public.export_jobs := app.need_export(job);
  query constant text := app.export_list(list);
  answer jsonb;
begin
  if query is null then
    raise exception 'invalid: list';
  end if;
  execute format('select jsonb_build_object(''rows'', coalesce(jsonb_agg(p.cells order by p.at, p.id), ''[]''),
      ''after'', (array_agg(jsonb_build_object(''at'', p.at, ''id'', p.id) order by p.at desc, p.id desc))[1])
    from (select * from (%s) q where (q.at, q.id) > ($2, $3) order by q.at, q.id limit $4) p', query)
    into answer using asked.entity_id, coalesce((after ->> 'at')::timestamptz, '-infinity'),
      coalesce((after ->> 'id')::uuid, '00000000-0000-0000-0000-000000000000'), least(most, 20000), coalesce(app.zone_of(asked.asked_by, null), 'Asia/Kolkata'), asked.asked_by;
  return answer;
end $$;

-- The files themselves, PC by PC, each with the name that it gets. What came after the export was asked for isn't in it.
create function public.export_files(job uuid, kind text, after jsonb, most int) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '60s' set plan_cache_mode = 'force_custom_plan' as $$
declare
  asked constant public.export_jobs := app.need_export(job);
  customer constant uuid := asked.entity_id;
  nobody constant uuid := '00000000-0000-0000-0000-000000000000';
  in_group constant uuid := coalesce((after ->> 'group')::uuid, nobody);
  since constant timestamptz := coalesce((after ->> 'at')::timestamptz, '-infinity');
  last_id constant uuid := coalesce((after ->> 'id')::uuid, nobody);
  kept constant timestamptz := app.kept_from('screenshot', asked.entity_id);
begin
  if kind = 'screenshots' then
    return (select coalesce(jsonb_agg(jsonb_build_object('path', s.file_path, 'bytes', s.bytes, 'text', s.screen_text,
        'name', format('Screenshots/%s/%s/%s screen %s', to_char(s.taken_at at time zone l.time_zone, 'YYYY-MM-DD'), p.number,
          to_char(s.taken_at at time zone l.time_zone, 'HH24-MI-SS'), s.screen_no),
        'key', jsonb_build_object('group', s.pc_id, 'at', s.taken_at, 'id', s.id)) order by s.pc_id, s.taken_at, s.id), '[]')
      -- One PC at a time: over all of them at once each page would sort everything that is still to come.
      from (select c.* from (select g.id from public.pcs g where g.entity_id = customer and g.id >= in_group order by g.id) g
        cross join lateral (select * from public.screenshots o where o.entity_id = customer and o.pc_id = g.id
            and (g.id > in_group or (o.taken_at, o.id) > (since, last_id))
            and o.taken_at >= case when g.id = in_group then since else '-infinity' end
            and o.taken_at > kept and o.created_at <= asked.created_at and not app.is_private(o.pc_id, customer, o.taken_at)
          order by o.taken_at, o.id limit most) c
        order by g.id, c.taken_at, c.id limit most) s
      join public.pcs p on p.id = s.pc_id join public.locations l on l.id = s.location_id);
  elsif kind = 'recordings' then
    return (select coalesce(jsonb_agg(jsonb_build_object('path', r.file_path, 'bytes', r.bytes, 'text', r.screen_text, 'name', 'Recordings/' || r.number,
        'key', jsonb_build_object('at', r.asked_at, 'id', r.id)) order by r.asked_at, r.id), '[]')
      from (select * from public.recordings c where c.entity_id = customer and (c.asked_at, c.id) > (since, last_id) and c.file_path is not null
          and c.state = 'saved' and c.asked_at > app.kept_from('recording', customer) and c.created_at <= asked.created_at
        order by c.asked_at, c.id limit most) r);
  elsif kind = 'pages' then
    return (select coalesce(jsonb_agg(jsonb_build_object('path', g.file_path, 'bytes', g.bytes,
        'name', format('Printed pages/%s/%s/%s page %s', to_char(g.printed_at at time zone l.time_zone, 'YYYY-MM-DD'), p.number,
          to_char(g.printed_at at time zone l.time_zone, 'HH24-MI-SS'), g.page_no),
        'key', jsonb_build_object('at', g.printed_at, 'id', g.id, 'page', g.page_no)) order by g.printed_at, g.id, g.page_no), '[]')
      from (select j.id, j.printed_at, j.pc_id, j.location_id, c.page_no, c.file_path, c.bytes
          from public.print_jobs j join public.print_pages c on c.entity_id = j.entity_id and c.print_job_id = j.id
          where j.entity_id = customer and (j.printed_at, j.id, c.page_no) > (since, last_id, coalesce((after ->> 'page')::int, 0))
            and j.printed_at > app.kept_from('page', customer) and c.created_at <= asked.created_at
          order by j.printed_at, j.id, c.page_no limit most) g
      join public.pcs p on p.id = g.pc_id join public.locations l on l.id = g.location_id);
  elsif kind = 'attachments' then
    return (select coalesce(jsonb_agg(jsonb_build_object('path', f.path, 'bytes', f.bytes, 'name', format('Work data/Files/%s/', t.code), 'file', f.name,
        'nth', (select count(*) from public.task_files o where o.task_id = f.task_id and lower(o.name) = lower(f.name) and o.ready_at is not null
          and (o.created_at, o.id) < (f.created_at, f.id)),
        'key', jsonb_build_object('at', f.created_at, 'id', f.id)) order by f.created_at, f.id), '[]')
      from (select * from public.task_files c where c.entity_id = customer and (c.created_at, c.id) > (since, last_id) and c.ready_at is not null
          and c.created_at <= asked.created_at order by c.created_at, c.id limit most) f
      join public.tasks t on t.id = f.task_id);
  end if;
  raise exception 'invalid: kind';
end $$;

-- A part lies in the store. `reached` is where the next one goes on, and nothing after the last.
create function public.export_part_done(job uuid, path text, bytes bigint, reached jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  done public.export_jobs;
begin
  select j.* into done from public.export_jobs j where j.id = job and j.kind = 'all_data' and j.state = 'waiting' and j.file_path = export_part_done.path for update;
  if done.id is null then
    return;
  end if;
  insert into app.export_parts (job_id, part, path, bytes)
    select done.id, count(*) + 1, export_part_done.path, export_part_done.bytes from app.export_parts p where p.job_id = done.id;
  update public.export_jobs j set file_path = null, busy_until = null, tries = 0, reached = export_part_done.reached where j.id = done.id;
  if export_part_done.reached is null then
    update public.export_jobs j set state = 'ready', ready_at = now(), ends_at = now() + interval '24 hours',
        bytes = (select sum(p.bytes) from app.export_parts p where p.job_id = done.id) where j.id = done.id;
    perform app.notify(done.asked_by, 'export_ready', '{}', '/set-export');
  end if;
end $$;

-- ---------- What the reports' own functions change ----------
create or replace function public.export_take() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  job public.export_jobs;
begin
  select j.* into job from public.export_jobs j where j.kind <> 'all_data' and j.state = 'waiting' and coalesce(j.busy_until < now(), true) and j.tries < 3
    order by j.is_scheduled, j.created_at limit 1 for update skip locked;
  if job.id is null then
    return null;
  end if;
  -- A file that an earlier try left is deleted.
  insert into app.old_files (path, delete_after) select job.file_path, now() + interval '10 minutes' where job.file_path is not null
    on conflict do nothing;
  update public.export_jobs j set tries = j.tries + 1, busy_until = now() + interval '5 minutes',
      file_path = format('%s/exports/%s.%s', j.entity_id, gen_random_uuid(), j.format)
    where j.id = job.id returning j.* into job;
  return jsonb_build_object('id', job.id, 'kind', job.kind, 'filters', job.filters, 'report', job.report, 'format', job.format, 'path', job.file_path, 'rows', job.row_count,
    'from', job.filters -> 'from', 'to', job.filters -> 'to', 'now', clock_timestamp(),
    'time_zone', coalesce(app.zone_of(job.asked_by, null), 'Asia/Kolkata'),
    'company', (select e.name from public.entities e where e.id = job.entity_id),
    'words', (select coalesce(jsonb_agg(jsonb_build_object('word', t.word, 'singular', t.singular, 'plural', t.plural)), '[]')
      from public.terminology t where t.entity_id = job.entity_id));
end $$;

create or replace function public.export_done(job uuid, path text, bytes bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  done public.export_jobs;
  reader record;
  token text;
  about jsonb;
begin
  update public.export_jobs j set state = 'ready', bytes = export_done.bytes, ready_at = now(), busy_until = null,
      ends_at = now() + case when j.is_scheduled then interval '7 days' else interval '24 hours' end,
      readers = array(select r.user_id from public.email_recipients r where r.report_schedule_id = j.schedule_id and r.user_id is not null)
    where j.id = export_done.job and j.state = 'waiting' and j.file_path = export_done.path returning j.* into done;
  if done.id is null then
    return;
  end if;
  if done.kind = 'media' then
    perform app.notify(done.asked_by, 'export_ready', '{}', '/rep-file-' || done.id);
    return;
  end if;
  about := jsonb_build_object('name', done.report);
  if not done.is_scheduled then
    perform app.notify(done.asked_by, 'report_ready', about, '/rep-file-' || done.id);
    return;
  end if;
  about := about || jsonb_build_object('days', 7, 'from', done.filters -> 'from', 'to', done.filters -> 'to');
  for reader in select r.id, r.user_id, r.outside_email from public.email_recipients r where r.report_schedule_id = done.schedule_id order by r.created_at, r.id loop
    if reader.user_id is not null then
      perform app.notify(reader.user_id, 'report_ready', about, '/rep-file-' || done.id);
    elsif app.message_is_on(done.entity_id, 'report.scheduled', 'email') then
      token := encode(extensions.gen_random_bytes(32), 'hex');
      insert into app.file_links (token_hash, recipient_id, job_id, ends_at) values (app.fingerprint(token), reader.id, done.id, done.ends_at);
      perform app.send_outside(done.entity_id, reader.outside_email, 'report_ready', about, '/shared/' || token);
      perform app.write_audit(done.entity_id, done.asked_by, 'Report sent outside', 'report', done.id, null,
        jsonb_build_object('format', done.format, 'from', done.filters -> 'from', 'to', done.filters -> 'to',
          'outside_domain', split_part(reader.outside_email, '@', 2)), done.report);
    end if;
  end loop;
end $$;

-- Whether someone may still see what they once exported: with the rights and the scope that they have now.
create function app.may_open_media(me public.users, f jsonb) returns boolean
language sql stable set search_path = '' as $$
  select app.can('media.export') and app.can('monitoring.view') and app.can('screenshots.view')
    and ((f -> 'clips')::boolean is not true or app.can('recordings.view'))
    and case when f ->> 'person' is not null then (f ->> 'person')::uuid = any (app.my_person_ids())
      else array(select jsonb_array_elements_text(f -> 'places')::uuid) <@ app.my_scope_area_ids() end;
$$;

-- Without a path when an export of screenshots was theirs and doesn't open any more, so that the site can say so.
create or replace function public.export_open(id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.users;
  made public.export_jobs;
  opens boolean;
begin
  select u.* into me from public.users u where u.id = app.my_user_id();
  select j.* into made from public.export_jobs j where j.id = export_open.id and j.entity_id = me.entity_id and j.kind <> 'all_data'
    and (j.asked_by = me.id or me.id = any (j.readers));
  opens := made.state = 'ready' and made.ends_at > now() and case
    when made.kind = 'media' then app.may_open_media(me, made.filters)
    else me.id = any (made.readers) or made.report = any (app.reports_of(me)) end;
  return case when opens or made.kind = 'media' then jsonb_build_object('path', case when opens then made.file_path end, 'report', made.report,
    'format', made.format, 'made_on', (made.ready_at at time zone coalesce(app.zone_of(me.id, null), 'Asia/Kolkata'))::date) end;
end $$;

create or replace function app.job_exports() returns text
language plpgsql set search_path = '' as $$
declare
  one public.export_jobs;
begin
  for one in select j.* from public.export_jobs j
    where (j.state = 'ready' and j.ends_at <= now())
      or (j.state = 'waiting' and j.busy_until < now() and j.tries >= case j.kind when 'all_data' then 24 else 3 end)
      -- Handed over meanwhile. The new Super Admin can begin one of their own at once.
      or (j.state = 'waiting' and j.kind = 'all_data' and not app.is_super_admin(j.asked_by))
    order by j.id limit 100 for update skip locked
  loop
    insert into app.old_files (path, delete_after)
      -- A part that is being made just now is saved within a few minutes.
      select one.file_path, now() + case when one.busy_until > now() then interval '10 minutes' else interval '0' end where one.file_path is not null
      union all select p.path, now() from app.export_parts p where p.job_id = one.id on conflict do nothing;
    delete from app.export_parts p where p.job_id = one.id;
    update public.export_jobs j set state = case when one.state = 'ready' then 'ended' else 'failed' end, busy_until = null, reached = null
      where j.id = one.id;
    if one.state = 'waiting' and (one.kind <> 'all_data' or app.is_super_admin(one.asked_by)) then
      perform app.notify(one.asked_by, case one.kind when 'report' then 'report_failed' else 'export_failed' end,
        case one.kind when 'report' then jsonb_build_object('name', one.report) else '{}' end,
        case one.kind when 'report' then '/report-' || one.report when 'media' then '/mon-shots' else '/set-export' end);
    end if;
  end loop;
  delete from app.file_links k where k.ends_at < now();
  -- What was typed into a spreadsheet and never imported.
  delete from public.import_jobs i where i.state = 'previewed' and i.created_at < now() - interval '1 day';
  return null;
end $$;

-- ---------- Screenshots and recordings of one day ----------
-- What is asked for: whose, between which moments, and which hour of the wall clock. A PC that nobody owns has places instead of a person.
create function app.media_shots(customer uuid, f jsonb) returns setof public.screenshots
language sql stable set search_path = '' as $$
  select s.* from (
      select a.* from public.screenshots a where f ->> 'person' is not null and a.entity_id = customer and a.person_id = (f ->> 'person')::uuid
        and a.taken_at >= (f ->> 'from_at')::timestamptz and a.taken_at < (f ->> 'to_at')::timestamptz
      union all
      select a.* from public.screenshots a where f ->> 'person' is null and a.entity_id = customer and a.pc_id = (f ->> 'pc')::uuid and a.person_id is null
        and a.area_id = any (array(select jsonb_array_elements_text(f -> 'places')::uuid))
        and a.taken_at >= (f ->> 'from_at')::timestamptz and a.taken_at < (f ->> 'to_at')::timestamptz) s
  where s.taken_at > app.kept_from('screenshot', customer) and not app.is_private(s.pc_id, customer, s.taken_at)
    and (f ->> 'hour' is null or extract(hour from s.taken_at at time zone (f ->> 'zone')) = (f ->> 'hour')::int);
$$;

create function app.media_clips(customer uuid, f jsonb) returns setof public.recordings
language sql stable set search_path = '' as $$
  select r.* from public.recordings r where (f ->> 'clips')::boolean and r.entity_id = customer and r.state = 'saved' and r.file_path is not null
    and r.asked_at >= (f ->> 'from_at')::timestamptz and r.asked_at < (f ->> 'to_at')::timestamptz and r.asked_at > app.kept_from('recording', customer)
    and case when f ->> 'person' is not null then r.person_id = (f ->> 'person')::uuid
      else r.pc_id = (f ->> 'pc')::uuid and r.person_id is null and r.area_id = any (array(select jsonb_array_elements_text(f -> 'places')::uuid)) end;
$$;

create function public.media_export(id uuid, who text, on_day date, hour int, recordings boolean, format text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('media.export');
  person public.users;
  pc public.pcs;
  hours tstzrange;
  asked jsonb;
  shots int;
  clips int;
begin
  if not (app.can('monitoring.view') and app.can('screenshots.view') and (recordings is false or app.can('recordings.view'))) then
    raise exception 'forbidden';
  end if;
  perform app.need(media_export.id is not null, 'id');
  perform app.need(on_day is not null, 'on_day');
  perform app.need(coalesce(hour between 0 and 23, true), 'hour');
  perform app.need(coalesce(format in ('zip', 'pdf'), false), 'format');
  select u.* into person from public.users u where u.entity_id = me.entity_id and u.user_number = who and u.id = any (app.my_person_ids());
  if person.id is null then
    select p.* into pc from public.pcs p where p.entity_id = me.entity_id and p.number = who;
    if pc.id is null then
      raise exception 'not_found';
    end if;
  end if;
  hours := app.hours_of(person.id, pc.id, on_day);
  asked := jsonb_build_object('person', person.id, 'pc', pc.id, 'places', case when pc.id is not null then to_jsonb(app.my_scope_area_ids()) end,
    'from_at', lower(hours), 'to_at', upper(hours), 'day', on_day, 'hour', hour, 'clips', recordings,
    'zone', coalesce(app.zone_of(person.id, pc.id), 'Asia/Kolkata'), 'name', coalesce(app.full_name(person), pc.number || ' · ' || pc.windows_name));
  perform pg_advisory_xact_lock(hashtextextended('export ' || me.id, 0));
  if exists (select from public.export_jobs j where j.id = media_export.id) then
    return;
  elsif (select count(*) from public.export_jobs j where j.entity_id = me.entity_id and j.asked_by = me.id and j.kind = 'media' and j.state = 'waiting') >= 3 then
    raise exception 'too_many';
  end if;
  shots := (select count(*) from app.media_shots(me.entity_id, asked));
  clips := (select count(*) from app.media_clips(me.entity_id, asked));
  if shots + clips = 0 then
    raise exception 'nothing';
  end if;
  insert into public.export_jobs (id, entity_id, asked_by, kind, report, format, row_count, filters)
    values (media_export.id, me.entity_id, me.id, 'media', 'screenshots', case when recordings then 'zip' else media_export.format end, shots,
      asked || jsonb_build_object('sheet', media_export.format = 'pdf'));
  perform app.write_audit(me.entity_id, me.id, 'Media export', case when pc.id is null then 'user' else 'pc' end, coalesce(person.id, pc.id), null, null,
    format('Exported %s screenshot%s%s of %s (%s%s) as a %s', shots, case when shots <> 1 then 's' end,
      case when recordings then format(' and %s recording%s', clips, case when clips <> 1 then 's' end) end, asked ->> 'name', to_char(on_day, 'FMDD Mon YYYY'),
      case when hour is not null then format(', %s:00–%s:00', lpad(hour::text, 2, '0'), lpad((hour + 1)::text, 2, '0')) end,
      case media_export.format when 'pdf' then 'PDF contact sheet' else 'zip of images' end));
end $$;

-- The files of such an export, for the server that makes it.
create function public.media_files(job uuid) returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '60s' as $$
declare
  asked public.export_jobs;
  zone text;
begin
  select j.* into asked from public.export_jobs j where j.id = job and j.kind = 'media' and j.state = 'waiting' and j.busy_until > now();
  if asked.id is null then
    raise exception 'not_found';
  end if;
  zone := asked.filters ->> 'zone';
  return jsonb_build_object('name', asked.filters -> 'name', 'day', asked.filters -> 'day', 'hour', asked.filters -> 'hour', 'sheet', asked.filters -> 'sheet',
    'shots', (select coalesce(jsonb_agg(jsonb_build_object('key', s.id, 'path', s.file_path, 'small', s.thumb_path, 'bytes', s.bytes, 'pc', p.number, 'screen', s.screen_no,
        'time', to_char(s.taken_at at time zone zone, 'HH24:MI'), 'name', format('Screenshots/%s/%s/%s screen %s', to_char(s.taken_at at time zone zone, 'YYYY-MM-DD'),
          p.number, to_char(s.taken_at at time zone zone, 'HH24-MI-SS'), s.screen_no)) order by s.taken_at, p.number, s.screen_no), '[]')
      from app.media_shots(asked.entity_id, asked.filters) s join public.pcs p on p.id = s.pc_id),
    'clips', (select coalesce(jsonb_agg(jsonb_build_object('key', r.id, 'path', r.file_path, 'bytes', r.bytes, 'name', 'Recordings/' || r.number) order by r.asked_at, r.sequence), '[]')
      from app.media_clips(asked.entity_id, asked.filters) r));
end $$;

-- One clip as it is, for whoever may watch it and has the right to export.
create function public.recording_export(recording uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('media.export');
  clip public.recordings;
begin
  if not (app.can('monitoring.view') and app.can('recordings.view')) then
    raise exception 'forbidden';
  end if;
  select r.* into clip from public.recordings r where r.entity_id = me.entity_id and r.id = recording and r.state = 'saved'
    and r.asked_at > (select app.kept_from('recording'))
    and case when r.person_id is null then r.area_id = any (app.my_scope_area_ids()) else r.person_id = any (app.my_person_ids()) end;
  if clip.id is null then
    raise exception 'not_found';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Media export', 'recording', clip.id, null, null, 'Exported recording ' || clip.number);
  return jsonb_build_object('path', clip.file_path, 'number', clip.number);
end $$;

grant execute on function public.export_start(uuid), public.export_page(), public.export_size(), public.export_part_open(uuid, int),
  public.media_export(uuid, text, date, int, boolean, text), public.recording_export(uuid) to authenticated;
grant execute on function public.export_part_take(), public.export_report(uuid, text, int, int, date, date, date, date), public.export_rows_of(uuid, text, jsonb, int),
  public.export_files(uuid, text, jsonb, int), public.export_part_done(uuid, text, bigint, jsonb), public.media_files(uuid) to service_role;

-- ---------- The Alerts report ----------
-- As before, but without the alerts about the reader: nobody sees those anywhere but under My alerts.
create or replace function app.report_alerts(me public.users, f app.report_filter, skip int, most int) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    with rights as materialized (
      select app.role_may(app.role_of(me.id), 'clients.view') as knows_rates, app.budget_project_ids(me) as projects
    ),
    mine as (
      select a.type, a.detail ->> 'rule' as rule, a.person_id, coalesce(p.location_id, u.home_location_id) as location_id, coalesce(p.area_id, u.area_id) as area_id,
        a.fired_at, coalesce(a.count, 1) as times
      from public.alerts a left join public.users u on u.id = a.person_id left join public.pcs p on p.id = a.pc_id, rights r
      where a.entity_id = me.entity_id
        and a.fired_at > f.from_day::timestamptz - interval '1 day' and a.fired_at < f.to_day::timestamptz + interval '2 days'
        and coalesce(a.day, (a.fired_at at time zone coalesce(app.zone_of(a.person_id, a.pc_id), f.zone))::date) between f.from_day and f.to_day
        and case when a.person_id is not null then a.person_id = any (f.anywhere) and a.person_id <> me.id
          when f.narrowed and not (f.only_project and a.type = 'over_budget') then false
          when a.pc_id is not null then p.area_id = any (f.places) or (p.area_id is null and app.sees_all(me))
          else a.type = 'over_budget' and (a.detail ->> 'project_id')::uuid = any (r.projects)
            and (f.project_id is null or (a.detail ->> 'project_id')::uuid = f.project_id)
            and (r.knows_rates or a.detail ->> 'by' = 'hours') end
    ),
    found as materialized (
      select m.type, m.rule, m.person_id, m.location_id, m.area_id, sum(m.times) as times, max(m.fired_at) as latest,
        row_number() over (order by sum(m.times) desc, max(m.fired_at) desc, m.type, m.rule, m.person_id, m.area_id) as place
      from mine m where (f.location_id is null or m.location_id = f.location_id) and (f.area_id is null or m.area_id = f.area_id)
      group by m.type, m.rule, m.person_id, m.location_id, m.area_id
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('type', o.type, 'rule', o.rule, 'person', app.full_name(u), 'number', u.user_number, 'location', l.name,
        'area', a.name, 'times', o.times, 'latest', o.latest, 'zone', coalesce(l.time_zone, f.zone)) order by o.place), '[]')
      from found o left join public.users u on u.id = o.person_id left join public.locations l on l.id = o.location_id
      left join public.areas a on a.id = o.area_id where o.place > skip and o.place <= skip + most)));
end $$;
