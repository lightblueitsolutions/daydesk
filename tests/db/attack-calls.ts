/**
 * A working call of each checked function that takes the ID or the number of a record, or an answer that can hold one.
 * `{tasks}` is the ID of a task of one company, `{tasks:code}` its number, `{new}` a fresh ID, `{key}` a device's own key.
 * tests/db/attack.test.ts first makes each call with what is the caller's own, which has to work, and then again and
 * again with what is another company's. A new function that takes a record needs a call here, or the test fails.
 */
export type Attack = {
  call: string;
  /** Who makes the call when it has to work. A Super Admin, unless it is about the caller's own things. */
  by?: "employee" | "lead" | "device" | "assistant";
  /** What has to be so in both companies before it works. $1 is the company. */
  first?: string[];
  /**
   * The website makes the ID of what is saved here. One that is in use at another company is refused or ignored, so
   * that can't look the same as a fresh one. It tells nobody anything: such an ID has 122 random bits.
   */
  makesId?: true;
  /** What it says even to a right call, where the rest can't be had in a test of one call. */
  says?: string;
};

const everyone = `[{"side": "include", "kind": "all", "target_id": null}]`;
const scopes = [
  `[{"side": "include", "kind": "person", "target_id": "{users}"}]`,
  `[{"side": "include", "kind": "team", "target_id": "{teams}"}]`,
  `[{"side": "include", "kind": "location", "target_id": "{locations}"}]`,
  `[{"side": "include", "kind": "area", "target_id": "{areas}"}]`,
  `[{"side": "include", "kind": "same_area", "target_id": "{areas}", "location_ids": ["{locations}"]}]`,
  `[{"side": "include", "kind": "all", "target_id": null}, {"side": "exclude", "kind": "person", "target_id": "{users}"}]`,
];
const ofDevice = `[{"side": "include", "kind": "device", "target_id": "{devices}"}]`;
const rule = (scope: string, actions = `{"shot1": true}`) =>
  `{"name": "Shopping", "type": "web", "trigger": {"what": "youtube.com", "minutes": 2}, "scope": ${scope}, "valid_mode": "always", "actions": ${actions}}`;
const person = `"first_name": "Lakshmi", "last_name": "Rao", "preferred_name": "", "username": "lakshmi.rao", "email": "lakshmi@example.com", "mobile": "", "employee_id": "T-77", "title": "Clerk", "role_id": "{roles}", "manager_id": "{managers}", "area_id": "{areas}", "has_work_login": false`;
const waiting = [
  "update public.uninstall_requests set state = 'waiting', reason = null, approver_id = (select u.id from public.users u join public.roles r on r.id = u.role_id where u.entity_id = $1 and r.base = 'super_admin'), asked_at = now() where entity_id = $1",
];
const range = `"from": "2026-01-01", "to": "2026-01-31"`;

/** An assistant's calls. It is the person's, so it is tried for every role. */
const assistant = (tool: string, asked: string): Attack => ({
  call: `ai_use('{key:assistant}', '${tool}', '${asked}')`,
  by: "assistant",
});

/** The rule that held back what was asked for goes by a profile. */
const byProfile = [
  `update public.rules set type = 'profile', trigger = jsonb_build_object('part', 'outside', 'minutes', 0, 'profile',
         (select p.id from public.productivity_profiles p where p.entity_id = $1 order by p.id limit 1)) where entity_id = $1`,
];

export const attacks: Attack[] = [
  // AI assistants
  { call: "ai_disconnect('{ai_connections}')" },
  { call: "ai_activity_page(true, 1, null, '{ai_connections}')" },
  { call: "role_ai_save('{roles}', false)" },
  assistant("read_project", `{"project": "{projects:code}"}`),
  assistant("list_tasks", `{"project": "{projects:code}"}`),
  assistant("read_task", `{"task": "{tasks:code}"}`),
  assistant("person_on_day", `{"person": "{users:user_number}", "day": "2026-01-05"}`),
  assistant("people_on_day", `{"find": "{users:first_name}", "day": "2026-01-05"}`),
  assistant("run_report", `{"report": "worked", "person": "{users:user_number}", ${range}}`),
  assistant("run_report", `{"report": "tasktime", "project": "{projects:code}", ${range}}`),
  assistant("add_task", `{"title": "Count", "project": "{projects:code}", "assignee": "{users:user_number}"}`),
  assistant("change_task", `{"task": "{tasks:code}", "title": "Count", "assignee": "{users:user_number}"}`),
  assistant("add_comment", `{"task": "{tasks:code}", "words": "Done"}`),
  assistant("start_timer", `{"task": "{tasks:code}"}`),

  // Alerts, rules and what was noticed
  {
    call: "alert_review('{alerts}', true, 'Seen')",
    first: ["update public.alerts set state = 'new' where entity_id = $1"],
  },
  { call: "alerts_page('new', 1, '{alerts}')" },
  { call: "alerts_silence_today('{locations}')" },
  { call: "alerts_silence_undo('{locations}')" },
  { call: "dispute_decide('{alert_disputes}', true)" },
  {
    call: "dispute_open('{alerts}', 'I was at the bank')",
    by: "employee",
    first: [
      "delete from public.alert_disputes where entity_id = $1",
      "update public.alerts set state = 'new', shown_at = now() where entity_id = $1",
    ],
  },
  {
    call: "input_app_allow('{anomaly_flags}')",
    first: [
      "delete from public.allowed_input_apps where entity_id = $1",
      "update public.anomaly_flags set day = current_date, started_at = now() - interval '1 hour' where entity_id = $1",
    ],
  },
  { call: "input_app_disallow('{allowed_input_apps}')" },
  { call: "rule_delete('{rules}')" },
  { call: "rule_toggle('{rules}', false)" },
  { call: "rule_page('{rules:number}')" },
  { call: `rule_save('{rules}', '${rule(everyone)}')` },
  ...scopes.map((scope) => ({ call: `rule_save(null, '${rule(scope)}')` })),
  { call: `rule_save(null, '${rule(everyone, `{"push_users": ["{users}"]}`)}')` },
  { call: `rule_save(null, '${rule(everyone, `{"email_to": [{"user": "{users}"}]}`)}')` },
  ...scopes.map((scope) => ({ call: `rule_preview('web', '{"what": "youtube.com", "minutes": 2}', '${scope}')` })),
  ...scopes.map((scope) => ({ call: `scope_preview('${scope}', false)` })),

  // What is captured on the devices
  { call: "capture_save('person', '{users}', 10, false, false, true)" },
  { call: "capture_save('device', '{devices}', 10, false, false, true)" },
  { call: "capture_save('role', '{roles}', 10, false, false, true)" },
  { call: "capture_save('location', '{locations}', 10, false, false, true)" },
  {
    call: "capture_remove('person', '{users}')",
    first: [
      "insert into public.capture_settings (entity_id, level, person_id, shot_minutes) select $1, 'person', id, 5 from public.users where entity_id = $1",
    ],
  },
  { call: "media_link('screenshot', '{{screenshots}}')" },
  { call: "shots_day('{users:user_number}', current_date - 9, null)" },
  {
    call: "screen_text_of('screenshot', '{screenshots}')",
    first: ["update public.screenshots set screen_text = 'Price list' where entity_id = $1"],
  },
  {
    call: "screen_text_of('recording', '{recordings}')",
    first: ["update public.recordings set screen_text = 'Price list' where entity_id = $1"],
  },
  { call: "screenshot_blur('{screenshots}', 'A bank page')" },
  {
    call: "media_export('{new}', '{users:user_number}', (now() at time zone 'Asia/Kolkata' - interval '9 days')::date, null, false, 'zip')",
  },
  {
    call: "media_export('{new}', '{devices:number}', (now() at time zone 'Asia/Kolkata' - interval '9 days')::date, null, false, 'zip')",
    says: "nothing",
  },
  { call: "recording_open('{recordings}')" },
  { call: "recording_export('{recordings}')" },
  { call: "record_start('{devices}', 1, 60)" },
  { call: "record_stop('{recordings}')" },
  { call: "live_start('{{devices}}', false)" },
  { call: "live_start('{{devices}}', true)" },
  { call: "live_wall('{locations}', 1)" },
  { call: "live_wall('{areas}', 1)" },
  { call: "live_offer('{live_view_sessions}', 'v=0 made up')" },
  { call: "live_show('{live_view_sessions}', 1, true)" },
  { call: "live_look('{{live_view_sessions}}')" },
  { call: "live_extend('{{live_view_sessions}}')" },
  { call: "live_end('{{live_view_sessions}}')" },
  { call: "capture_now('{live_view_sessions}')" },
  { call: "print_pages_of('{print_jobs}')" },
  { call: "person_day('{users:user_number}', current_date - 9)" },
  { call: "now_board('{locations}', 1)" },
  { call: "summary_day(current_date - 9, '{teams}', 1)" },
  { call: "place_page('{locations}', null, 1)" },
  { call: "place_page(null, '{areas}', 1)" },

  // Devices
  { call: "device_page('{devices:number}', now())" },
  { call: "device_logs('{devices:number}')" },
  { call: "device_history('{devices:number}')" },
  { call: "network_log(1, 'all', null, null, '{devices:number}')" },
  { call: "device_assign('{devices}', 'personal', 'company', '{users}', null, null)" },
  { call: "device_assign('{devices}', 'shared', 'company', null, '{areas}', null)" },
  {
    call: "device_assign('{devices}', 'personal', 'employee', '{users}', null, array[(select name from public.device_accounts where id = '{device_accounts}')])",
  },
  {
    call: "device_assign('{devices}', 'personal', 'company', '{users}', null, null, 'selected', array['{device_accounts}'::uuid])",
  },
  {
    call: "device_account_match('{device_accounts}', '{users}')",
    first: [
      "update public.devices set device_use = 'multi_user', person_id = null where entity_id = $1 and device_use = 'personal'",
    ],
  },
  { call: "device_key_cancel('{devices}')" },
  { call: "device_describe('{devices}', 'MINE-NOW', 'Mine now', 'laptop')" },
  {
    call: "device_is_same('{devices}', false)",
    first: ["update public.devices p set maybe_machine_id = (app.new_machine(p.entity_id)).id where p.entity_id = $1"],
  },
  { call: "uninstall_approve('{uninstall_requests}', 'a code')", first: waiting },
  { call: "uninstall_new_code('{uninstall_requests}', repeat('a', 64))", first: waiting },

  // The company, its people and places
  { call: "audit_list('all', '{audit_log}', 50)" },
  { call: "location_save('{locations}', 'Head', 'Head', null, 'Kochi', '1 Road', null, 'Asia/Kolkata')" },
  { call: "location_deactivate('{empty_locations}')" },
  { call: "area_save('{areas}', '{locations}', 'Papers')" },
  { call: "area_save(null, '{locations}', 'Papers')" },
  { call: "team_save('{teams}', 'Packing', null, '{managers}')" },
  { call: "team_save(null, 'Packing', null, '{managers}')" },
  { call: "role_rename('{own_roles}', 'Adviser')" },
  { call: "role_duplicate('{roles}', 'Adviser')" },
  { call: "role_delete('{own_roles}')" },
  { call: "role_mode_save('{roles}', 'background')" },
  { call: "role_rights_save('{roles}', '{alerts.decide}', false)" },
  { call: "role_two_factor_save('{roles}', 'mandatory', true, true, 0, false, 0)" },
  { call: "approver_save('{roles}', 'admin', null)" },
  { call: "approver_save('{roles}', 'person', '{managers}')" },
  { call: `user_create('{${person}}', 'a link')` },
  { call: `user_create('{${person}, "team_ids": ["{teams}"], "scope": ${scopes[0]}}', 'a link')` },
  {
    call: `user_update('{users}', '{${person.replace("lakshmi@example.com", "{logins:email}")}, "team_ids": ["{teams}"], "scope": ${scopes[0]}}', 'a link')`,
  },
  {
    call: `user_update('{users}', '{"profile_id": "{productivity_profiles}", ${person.replace("lakshmi@example.com", "{logins:email}")}}', 'a link')`,
  },
  { call: "user_details('{users}')" },
  { call: "user_deactivate('{users}')" },
  {
    call: "user_reactivate('{users}', '{areas}')",
    first: [
      "update public.users set status = 'deactivated' where id = (select person_id from public.daily_summaries where entity_id = $1)",
    ],
  },
  { call: "user_new_password('{users}')" },
  { call: "user_email_start('{users}', 'new@example.com', 'a code')" },
  { call: "user_email_finish('{users}', 'a code')" },
  { call: "two_factor_reset('{users}')" },
  {
    call: "invite_send('{users}', 'a link')",
    first: [
      "update public.user_logins set auth_user_id = null where user_id = (select person_id from public.daily_summaries where entity_id = $1)",
    ],
  },
  { call: "sessions_end_others('{{sessions}}')" },
  { call: "sessions_list(true, '{users:first_name}')" },
  { call: "handover_confirm('a code')" },
  { call: "email_people('test', '{{users}}')" },
  { call: "seats_request('{new}', 1, 0)" },

  // Shifts, app lists, targets
  { call: "shift_save('{shifts}', '{teams}', 'Day', '09:00', '17:00', 10)" },
  { call: "shift_save(null, '{teams}', 'Day', '09:00', '17:00', 10)" },
  { call: "shift_remove('{shifts}')" },
  { call: "profile_read('{productivity_profiles}')" },
  {
    call: `profile_put('{productivity_profiles}', '{"changes": [{"name": "Tally", "verdict": "productive"}]}', 'all')`,
  },
  ...scopes.map((scope) => ({ call: `profile_put('new', '{"name": "Another", "scope": ${scope}}')` })),
  { call: `profile_put('new', '{"name": "Another", "scope": ${ofDevice}}')` },
  ...scopes.map((scope) => ({ call: `profile_preview('${scope}')` })),
  { call: `profile_preview('${ofDevice}')` },
  { call: "profile_end('{productivity_profiles}')" },
  {
    call: "profile_request_answer('{profile_requests}', true, '{productivity_profiles}', 'neutral')",
    first: byProfile,
  },
  { call: "profile_request_answer('{profile_requests}', false)", first: byProfile },
  {
    // The sheet names things by their names, so this one asks for the short name of a device, which has to be one's own.
    call: `profiles_upload('[{"row": 1, "profile": "Another", "covers": "device: {devices:number}", "name": "Tally", "group": "neutral"}]')`,
  },
  { call: "profile_decides('{users}', null, 'Tally')" },
  { call: "profile_decides(null, '{devices}', 'Tally')" },
  { call: "profile_decides(null, null, 'Tally', '{areas}')" },
  { call: "profile_decides(null, null, 'Tally', null, '{teams}')" },
  { call: "profile_used('{productivity_profiles}')" },
  ...scopes.map((scope) => ({ call: `profile_used('new', '${scope}')` })),
  { call: `profiles_set_up('[{"which": "{productivity_profiles}", "typed": {"name": "Another"}}]')` },
  ...scopes.map((scope) => ({
    call: `profiles_set_up('[{"which": "new", "moves": true, "typed": {"name": "Another", "scope": ${scope}}}]')`,
  })),
  { call: `target_save('{"for": "person", "who": "{users}", "worked": "40"}')` },
  { call: `target_save('{"for": "team", "who": "{teams}", "worked": "40"}')` },

  // Reports, schedules, imports and exports
  {
    call: "export_open('{export_jobs}')",
    first: [
      "update public.export_jobs set state = 'ready', bytes = 1, file_path = 'a/b', ready_at = now(), ends_at = now() + interval '1 day' where entity_id = $1",
    ],
  },
  { call: "export_part_open('{export_jobs}', 1)" },
  { call: "export_start('{new}')" },
  { call: `report_make('{new}', 'worked', '{${range}, "person": "{users:user_number}"}')` },
  { call: `report_downloaded('worked', '{${range}, "person": "{users:user_number}"}', 'xlsx')` },
  ...["person", "team", "location", "area"].map((by) => ({
    call: `report_run('worked', '{${range}, "${by}": "{${by === "person" ? "users:user_number" : `${by}s`}}"}', 1, 50)`,
  })),
  { call: `report_run('tasktime', '{${range}, "project": "{projects:code}"}', 1, 50)` },
  { call: `report_run('tasktime', '{${range}, "task": "{tasks:code}"}', 1, 50)` },
  { call: "report_choices('{projects}')" },
  { call: `schedule_save('{report_schedules}', 'worked', 'daily', 'xlsx', '[{"user": "{users}"}]')`, makesId: true },
  { call: `schedule_save('{new}', 'worked', 'daily', 'xlsx', '[{"user": "{users}"}]')` },
  { call: "schedule_remove('{report_schedules}')" },
  { call: `import_preview('{new}', 'tasks', '[{"Project": "{projects:code}", "Title": "Call"}]')` },
  {
    call: "import_commit('{import_jobs}', null)",
    first: ["update public.import_jobs set state = 'previewed', rows = '[]' where entity_id = $1"],
  },

  // Projects and tasks
  { call: `project_save('{projects}', '{"name": "Boxes"}', false)` },
  {
    call: `project_save('{new}', '{"name": "Boxes", "client_id": "{clients}", "team_id": "{teams}", "owner_id": "{managers}"}', true)`,
  },
  { call: `project_save('{new}', '{"name": "Boxes", "parent_id": "{projects}"}', true)` },
  { call: "project_page('{projects:code}')" },
  { call: "project_budget('{projects:code}')" },
  { call: "project_archive('{projects}', true)" },
  { call: "project_delete('{empty_projects}')" },
  { call: "budget_save('{projects}', '10', '500')" },
  { call: "budgets_page(1, '{projects:code}')" },
  { call: `task_save('{tasks}', '{"title": "Boxes"}', false)` },
  {
    call: `task_save('{new}', '{"title": "Boxes", "project_id": "{projects}", "board_id": "{boards}", "assignee_id": "{users}", "type_id": "{task_types}"}', true)`,
  },
  { call: `task_save('{new}', '{"title": "Boxes", "parent_id": "{tasks}", "assignee_id": "{users}"}', true)` },
  { call: `task_save('{tasks}', '{"fields": {"{custom_fields}": "B 13"}}', false)` },
  { call: "task_page('{tasks:code}')" },
  { call: "tasks_page('all', '{projects}', '{boards}', 1, 50, false)" },
  { call: "tasks_to_tag('{users}')" },
  { call: "task_move('{tasks}', 'in_progress')" },
  { call: "task_archive('{tasks}', true)" },
  { call: "task_watch('{tasks}', true)" },
  { call: "task_favourite('{tasks}', true)" },
  {
    call: "task_feedback('{tasks}', 4)",
    first: ["update public.tasks set status = 'done', completed_at = now() where entity_id = $1"],
  },
  { call: "comment_add('{new}', '{tasks}', 'Hello', '{{managers}}')" },
  { call: "checklist_item_add('{new}', '{tasks}', 'Bring a pen')" },
  { call: "checklist_item_tick('{checklists}', true)" },
  { call: "checklist_item_remove('{checklists}')" },
  {
    call: "dependency_add('{tasks}', '{other_tasks}')",
    first: [
      "delete from public.task_dependencies where entity_id = $1",
      "update public.tasks set archived_at = null where entity_id = $1",
    ],
  },
  { call: "dependency_remove('{tasks}', '{other_tasks}')" },
  { call: "file_start('{new}', '{tasks}', 'list.pdf', 1000, 'application/pdf')" },
  { call: "file_arrived('{task_files}')", by: "lead" },
  { call: "file_open('{task_files}')" },
  { call: `recurrence_save('{new}', '{"task_id": "{tasks}", "repeats": "weekly"}', true)` },
  {
    call: `recurrence_save('{recurrences}', '{"repeats": "daily"}', false)`,
    first: [
      "update public.tasks set archived_at = null where entity_id = $1",
      "update public.recurrences set ends_on = null where entity_id = $1",
    ],
  },
  { call: "recurrence_stop('{recurrences}')" },
  {
    call: `template_save('{own_templates}', '{"name": "Boxes", "boards": [{"name": "Main", "tasks": [{"title": "Count", "type_id": "{task_types}"}]}]}', false)`,
  },
  { call: "template_remove('{own_templates}')" },
  { call: `template_apply('{new}', '{own_templates}', '{"name": "From a template"}')` },
  { call: "template_from_project('{new}', '{projects}', 'As before')" },
  { call: `field_save('{custom_fields}', '{"name": "Rack", "projects": ["{projects:code}"]}', false)` },
  { call: "field_remove('{custom_fields}')", first: ["delete from public.custom_values where entity_id = $1"] },
  { call: "task_type_save('{own_task_types}', 'Shipment', false)" },
  { call: "task_type_remove('{own_task_types}')" },
  { call: "skill_save('{skills}', 'Packing', false)" },
  { call: "skill_remove('{skills}')" },
  {
    call: `saved_view_save('{new}', '{"name": "Mine", "layout": "list", "show": "all", "project_id": "{projects}", "board_id": "{boards}"}')`,
  },
  { call: `saved_view_save('{saved_views}', '{"name": "Mine", "layout": "list", "show": "all"}')`, makesId: true },
  { call: "saved_view_remove('{saved_views}')" },
  { call: "search_all('{tasks:title}')" },
  { call: "search_all('{projects:name}')" },
  { call: "search_all('{tasks:code}')" },

  // Time
  { call: "timer_start('{tasks}')", by: "employee" },
  { call: "timer_pause('{running_timers}')", by: "employee" },
  { call: "timer_resume('{running_timers}')", by: "employee" },
  { call: "timer_seen('{running_timers}')", by: "employee" },
  { call: "timer_stop('{running_timers}')", by: "employee" },
  { call: "timer_edit('{timer_entries}', 30, 'Forgot to stop it')" },
  { call: "idle_pause_save('task', '{tasks}', 'off')" },
  { call: "idle_pause_save('project', '{projects}', 'off')" },
  { call: "check_decide('{task_checks}', 'accept_once')" },
  { call: "check_limits_save('team', '{teams}', 30, 5)" },
  { call: "check_limits_save('person', '{users}', 30, 5)" },
  { call: "check_limits_save('task', '{tasks}', 30, 5)" },
  { call: "expected_change('{tasks}', 'Acrobat', true)" },
  { call: "expected_save('{projects}', '{Acrobat}')" },
  {
    call: "untagged_confirm('{users}', now() - interval '9 days 1 minute', now() - interval '9 days' + interval '2 minutes', '{tasks}')",
    says: "changed",
  },
  { call: "timesheet_page((select week_start from public.timesheets where id = '{timesheets}'), '{users}')" },
  {
    call: "timesheet_decide('{{timesheets}}', true, '')",
    first: [
      "update public.approver_settings set kind = 'super_admin' where entity_id = $1",
      "update public.timesheets set state = 'submitted', submitted_at = now() where entity_id = $1",
    ],
  },

  // Clients and money
  { call: `client_save('{clients}', '{"name": "Buyer Two", "country": "India", "currency": "INR"}', false)` },
  { call: "client_archive('{clients}', true)" },
  { call: "client_delete('{empty_clients}')" },
  { call: `rate_save('{rates}', '{"amount": "1000", "currency": "INR", "starts_on": "2026-01-01"}', false)` },
  ...[
    ["person", "users"],
    ["role", "users:title"],
    ["project", "projects"],
    ["client", "clients"],
  ].map(([level, table]) => ({
    call: `rate_save('{new}', '{"level": "${level}", "target": "{${table}}", "amount": "1000", "currency": "INR", "starts_on": "2026-01-01"}', true)`,
  })),
  { call: "rate_delete('{rates}')" },

  // What a device sends with its own key
  {
    by: "device",
    call: "device_upload_link('{key}', '{new}', 'screenshot', now() - interval '1 minute', '{key:account}', 1, 1000, 100, false, 'schedule', null)",
  },
  {
    by: "device",
    call: "device_clip_link('{key}', '{asked_recordings}', now() - interval '1 minute', '{key:account}', 60, 1, 1000)",
  },
  {
    by: "device",
    call: "device_page_link('{key}', '{new}', '{print_jobs:sent_id}', 1, 1000)",
    first: ["delete from public.print_pages where entity_id = $1"],
  },
  { by: "device", call: "device_media_done('{key}', '{uploads}', 'Words')" },
  { by: "device", call: "device_live_answer('{key}', '{live_view_sessions}', '{key:account}', 1, 'v=0 made up')" },
  {
    by: "device",
    call: "device_live_pictures('{key}', '{live_view_sessions}', '{key:account}', '[]', '[{\"screen\": 1, \"bytes\": 1000}]')",
  },
  { by: "device", call: "device_uninstall_request('{key}', '{new}', '{managers:user_number}')" },
  { by: "device", call: "device_uninstall_code('{key}', '{uninstall_requests}', 'a code')", first: waiting },
  {
    by: "device",
    call: "device_uninstall_done('{key}', '{uninstall_requests}')",
    first: [
      "update public.uninstall_requests set state = 'approved', reason = null, approved_at = now(), approver_id = (select user_id from public.backup_codes where entity_id = $1) where entity_id = $1",
    ],
  },
  {
    by: "device",
    call: 'device_check_in(\'{key}\', null, \'0.2.0\', now(), \'{"fingerprint": "{key:account}", "name": "employee"}\')',
  },
  { by: "device", call: "device_judge('{key}', '{key:account}', '[{\"app\": \"Tally\"}]')" },
  { by: "device", call: "device_upload_batch('{key}', '{new}', '[]')" },
  {
    by: "device",
    call: "device_update_link('{key}', '9.9.9')",
    first: [
      `with v as (insert into public.program_versions (version, file_hash)
         select '9.9.9', repeat('a', 64) from public.entities where id = $1 on conflict do nothing returning version)
       insert into public.program_rollouts (version, share) select version, 100 from v`,
    ],
  },
];

/** Functions that take answers, but never one that names a record. */
export const namesNoRecord = [
  "ai_allow", // an AI app belongs to no company
  "ai_asks",
  "alert_rule_save", // the kind of an alert, roles and limits
  "break_save",
  "defaults_save",
  "device_enrol", // an ID that the device made up for this one request
  "session_start",
  "template_message_save", // the name of an event and its words
  "terms_save",
];

/** They take a word, and none that names a record: a kind, a tab, what to look for, or something of the caller's own. */
export const onlyWords = [
  "sign_in_start", // a username, which may be anyone's: it answers the same for an unknown one
  "alert_rule_switch",
  "audit_download",
  "channel_switch",
  "checklist_tick",
  "checks_page",
  "company_update",
  "peripherals_log",
  "exchange_rate_save",
  "kept_for",
  "log_switch_save",
  "my_work",
  "notification_save",
  "devices_page",
  "people_day",
  "push_allow",
  "push_here",
  "push_remove",
  "retention_effect",
  "retention_set",
  "screen_text_search",
  "self_report_save",
  "template_message_reset",
  "timesheet_day_save",
  "username_change",
  "username_free",
];
