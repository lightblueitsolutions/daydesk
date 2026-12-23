-- M29. An export of all data also has the patterns that M19 found.

create or replace function app.export_list(list text) returns text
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
    -- As on the page of patterns: not those of an allowed app, and nobody reads what was noticed about themselves.
    when 'patterns' then $q$ select f.started_at as at, f.id, jsonb_build_array(f.day, app.full_name(u), p.number, f.kind,
        to_char(f.started_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), to_char(f.ended_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), f.app, f.detail::text) as cells
      from public.anomaly_flags f join public.users u on u.id = f.person_id left join public.pcs p on p.id = f.pc_id
      where f.entity_id = $1 and f.person_id <> $6 and not app.is_allowed_input(f) and f.day > (app.kept_from('activity', $1) at time zone $5)::date $q$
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
