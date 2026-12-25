import { createHash } from "node:crypto";
import type { Query } from "./client";

export type Person = { id: string; signIn: string };
export type Customer = {
  id: string;
  people: Record<"owner" | "admin" | "manager" | "lead" | "employee" | "outsider" | "auditor", Person>;
  areas: Record<"sales" | "stores" | "branchSales", string>;
  locations: Record<"head" | "branch", string>;
  teams: Record<"sales" | "desk", string>;
  managerScope: string;
  /** One belongs to the employee, one is shared and stands in Stores, one has just joined. */
  devices: Record<"employee" | "stores" | "unassigned", string>;
  /** Desk is P001, run by the lead's team; Sales is P002, run by the manager's. */
  projects: Record<"desk" | "sales", string>;
  boards: Record<"desk" | "sales", string>;
  /** P001-TSK-001, which the lead gave to the employee. */
  task: string;
  client: string;
};

/** Made-up secrets for the tests, one for each customer and device. */
export const codeOf = (orgId: string) => `code-of-${orgId}`;
export const keyOf = (orgId: string, device: string) => `key-of-${device}-${orgId}`;
/** What the Windows program calls a Windows account. */
export const printOf = (account: string) => createHash("sha256").update(account).digest("hex");

/**
 * One customer with a row in every customer table. The manager runs the Sales team, where the lead is a member; the lead
 * runs the Desk team, where the employee is a member. The outsider is in no team and works in the branch.
 *
 * A new customer table needs a row here. The database rules test fails until it has one.
 */
export async function createCustomer(query: Query, name: string, orgId: string): Promise<Customer> {
  const one = async (sql: string, values: unknown[]) => (await query<{ id: string }>(sql, values))[0]!.id;
  const id = await one(
    `insert into public.entities (org_id, name, short_name, support_name, support_email, support_phone)
     values ($1, $2, $2, 'Help desk', 'help@example.com', '+910000000000') returning id`,
    [orgId, name],
  );
  await query("select app.create_default_roles($1)", [id]);
  const role = (base: string) => one("select id from public.roles where entity_id = $1 and base = $2", [id, base]);
  const location = (place: string) =>
    one("insert into public.locations (entity_id, name, short_name) values ($1, $2, $2) returning id", [id, place]);
  const area = (at: string, place: string) =>
    one("insert into public.areas (entity_id, location_id, name) values ($1, $2, $3) returning id", [id, at, place]);

  const locations = { head: await location("Head"), branch: await location("Branch") };
  const areas = {
    sales: await area(locations.head, "Sales"),
    stores: await area(locations.head, "Stores"),
    branchSales: await area(locations.branch, "Sales"),
  };

  const person = async (first: string, base: string, at: keyof typeof locations, inside: keyof typeof areas) => {
    const username = `${first}.${orgId}`;
    const user = await one(
      `insert into public.users
         (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status, has_work_login)
       values ($1, app.new_user_number(), $2, 'Test', $3, $4, $5, 'active', true) returning id`,
      [id, first, await role(base), locations[at], areas[inside]],
    );
    // The sign-in service never learns the person's email address: it knows them by one that nobody else knows.
    const signIn = await one("insert into auth.users (id, email) values (gen_random_uuid(), $1) returning id", [
      `${username}@sign-in.example`,
    ]);
    await query("insert into auth.sessions (id, user_id) values ($1, $1)", [signIn]);
    await query(
      "insert into public.user_logins (entity_id, user_id, auth_user_id, username, email) values ($1, $2, $3, $4, $5)",
      [id, user, signIn, username, `${username}@example.com`],
    );
    // Signed in, with the second step done, so that a test about something else can start at once.
    await query(
      `insert into public.sessions (entity_id, user_id, auth_session_id, second_step_at, second_step_method)
       values ($1, $2, $3, now(), 'app')`,
      [id, user, signIn],
    );
    return { id: user, signIn };
  };
  const people = {
    owner: await person("owner", "super_admin", "head", "stores"),
    admin: await person("admin", "admin", "head", "stores"),
    manager: await person("manager", "manager", "head", "sales"),
    lead: await person("lead", "manager", "head", "sales"),
    employee: await person("employee", "employee", "head", "stores"),
    outsider: await person("outsider", "employee", "branch", "branchSales"),
    auditor: await person("auditor", "view_only", "head", "stores"),
  };

  const team = async (called: string, manager: Person, member: Person) => {
    const made = await one("insert into public.teams (entity_id, name, manager_id) values ($1, $2, $3) returning id", [
      id,
      called,
      manager.id,
    ]);
    await query("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
      id,
      made,
      member.id,
    ]);
    return made;
  };
  const teams = {
    sales: await team("Sales", people.manager, people.lead),
    desk: await team("Desk", people.lead, people.employee),
  };

  const managerScope = await one("insert into public.scope_sets (entity_id) values ($1) returning id", [id]);
  await query("update public.users set scope_set_id = $1 where id = $2", [managerScope, people.manager.id]);
  // The manager's own area, which adds nobody new, so tests can add to the scope and see the difference.
  await query(
    "insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id) values ($1, $2, 'include', 'area', $3)",
    [id, managerScope, areas.sales],
  );

  const subscription = await one(
    `insert into public.subscriptions
       (entity_id, plan, device_seats, work_seats, device_price, work_price, price, currency, term_start, term_end)
     values ($1, 'both', 10, 20, 500, 100, 'custom', 'INR', current_date - 40, current_date + 324) returning id`,
    [id],
  );

  const device = (called: string, seat: string, person: string | null, at: string | null, inside: string | null) =>
    one(
      `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, seat_state, device_use,
         ownership, person_id, location_id, area_id)
       values ($1, app.next_number($1, 'device'), $2, '10.0.19045', '0.1.0', $3, $4, 'company', $5, $6, $7) returning id`,
      [id, called, seat, seat === "ok" ? (person ? "personal" : "shared") : null, person, at, inside],
    );
  const devices = {
    employee: await device("TEST-01", "ok", people.employee.id, locations.head, areas.stores),
    stores: await device("TEST-02", "ok", null, locations.head, areas.stores),
    unassigned: await device("TEST-03", "unassigned", null, null, null),
  };
  await query(
    "insert into public.enrolment_codes (entity_id, code_hash, issued_by) values ($1, app.fingerprint($2), $3)",
    [id, codeOf(orgId), people.owner.id],
  );
  for (const [name, made] of Object.entries(devices)) {
    await query(
      "insert into public.device_keys (entity_id, device_id, key_hash) values ($1, $2, app.fingerprint($3))",
      [id, made, keyOf(orgId, name)],
    );
    await query(
      "insert into public.device_events (entity_id, device_id, id, kind, happened_at) values ($1, $2, gen_random_uuid(), 'tamper', now() - interval '1 day')",
      [id, made],
    );
    await query(
      `insert into public.alerts (entity_id, device_id, person_id, type, fired_at)
       select entity_id, id, person_id, 'tamper', now() - interval '1 day' from public.devices where id = $1`,
      [made],
    );
  }
  await query(
    `with wrong as (update public.alerts set state = 'disputed' where entity_id = $1 and person_id = $2 returning entity_id, id)
     insert into public.alert_disputes (entity_id, sequence, alert_id, comment) select entity_id, 900, id, 'I was at the bank' from wrong`,
    [id, people.employee.id],
  );
  await query(
    "insert into public.alert_silences (entity_id, location_id, day, silenced_by) values ($1, $2, current_date - 30, $3)",
    [id, locations.head, people.admin.id],
  );
  await query(
    `insert into public.payments
       (entity_id, subscription_id, invoice_number, amount, currency, due_on, covers_until, status, paid_on, reference)
     values ($1, $2, 'TEST-1', 5500, 'INR', current_date - 33, current_date + 20, 'paid', current_date - 35, 'NEFT 1')`,
    [id, subscription],
  );
  await query("insert into public.usage_events (entity_id, day, devices_reporting) values ($1, current_date - 1, 2)", [
    id,
  ]);
  await query(
    `insert into public.seat_requests (id, entity_id, sequence, requested_by, device_seats, work_seats, state, decided_at)
     values (gen_random_uuid(), $1, 900, $2, 1, 0, 'declined', now())`,
    [id, people.owner.id],
  );
  await query(
    `insert into public.support_access (entity_id, opened_by, opened_at, ends_at)
     values ($1, $2, now() - interval '3 days', now() - interval '2 days')`,
    [id, people.owner.id],
  );
  // What the employee's device sent nine days ago, and what was worked out from it.
  const [ofEmployee, inStores] = [
    [id, devices.employee, people.employee.id],
    [locations.head, areas.stores],
  ];
  await query("update public.device_assignments set starts_at = now() - interval '30 days' where entity_id = $1", [id]);
  await query(
    `insert into public.device_accounts (entity_id, device_id, name, fingerprint) values ($1, $2, 'TEST-01\\employee', $3)`,
    [id, devices.employee, printOf("employee")],
  );
  await query("insert into public.device_hardware (entity_id, device_id, windows) values ($1, $2, '10.0.19045')", [
    id,
    devices.employee,
  ]);
  await query(
    `insert into public.notice_confirmations (entity_id, device_id, person_id, id, account_name, notice_version, confirmed_at)
     values ($1, $2, $3, gen_random_uuid(), 'employee', 1, now() - interval '9 days')`,
    ofEmployee,
  );
  await query(
    `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state)
     values ($1, $2, $3, $4, $5, date_trunc('minute', now()) - interval '9 days', 'locked')`,
    [...ofEmployee, ...inStores],
  );
  await query(
    `insert into public.app_usage (entity_id, device_id, person_id, location_id, area_id, id, started_at, ended_at, app_name)
     values ($1, $2, $3, $4, $5, gen_random_uuid(), now() - interval '9 days', now() - interval '215 hours', 'Notepad')`,
    [...ofEmployee, ...inStores],
  );
  await query(
    `insert into public.screenshots (entity_id, device_id, person_id, location_id, area_id, taken_at, screen_no, file_path,
       thumb_path, bytes, reason)
     values ($1, $2, $3, $4, $5, now() - interval '9 days', 1, $6 || '/1.jpg', $6 || '/2.jpg', 1000, 'schedule')`,
    [...ofEmployee, ...inStores, orgId],
  );
  await query(
    `insert into public.recordings (entity_id, device_id, person_id, location_id, area_id, sequence, screen_no, asked_at,
       wanted_seconds, state, reason, started_at, seconds, file_path, bytes)
     values ($1, $2, $3, $4, $5, 901, 1, now() - interval '9 days', 120, 'saved', 'rule', now() - interval '9 days', 118,
       $6 || '/1.mp4', 1000)`,
    [...ofEmployee, ...inStores, orgId],
  );
  await query(
    `with job as (
       insert into public.print_jobs (entity_id, device_id, person_id, location_id, area_id, sent_id, printed_at, document, printer,
         pages, copies, is_colour, app_name, has_images)
       values ($1, $2, $3, $4, $5, gen_random_uuid(), now() - interval '9 days', 'Test page', 'Printer', 1, 1, false, 'Notepad', true)
       returning entity_id, id)
     insert into public.print_pages (entity_id, print_job_id, page_no, file_path, bytes)
     select entity_id, id, 1, $6 || '/1.webp', 1000 from job`,
    [...ofEmployee, ...inStores, orgId],
  );
  for (const [table, moment, own, value] of [
    ["usb_events", "happened_at", "usb_device, is_plugged_in", "'Test', true"],
    ["scan_events", "happened_at", "scanner", "'Test'"],
    ["clipboard_events", "happened_at", "copied_text", "'Test'"],
    ["network_events", "started_at", "kind, name, ended_at", "'cable', 'Test', now() - interval '8 days'"],
    ["failed_signins", "happened_at", "account_name", "'Test'"],
    ["private_time", "started_at", "ended_at", "now() - interval '9 days'"],
  ])
    await query(
      `insert into public.${table} (entity_id, device_id, person_id, location_id, area_id, sent_id, ${moment}, ${own})
       values ($1, $2, $3, $4, $5, gen_random_uuid(), now() - interval '9 days', ${value})`,
      [...ofEmployee, ...inStores],
    );
  await query(
    `insert into public.idle_answers (entity_id, device_id, person_id, location_id, area_id, sent_id, started_at, ended_at, answer)
     values ($1, $2, $3, $4, $5, gen_random_uuid(), now() - interval '9 days', now() - interval '8 days 23 hours', 'meeting')`,
    [...ofEmployee, ...inStores],
  );
  await query(
    `insert into public.location_snapshots (entity_id, device_id, person_id, location_id, area_id, happened_at, place)
     values ($1, $2, $3, $4, $5, now() - interval '9 days', 'Test')`,
    [...ofEmployee, ...inStores],
  );
  await query(
    `insert into public.live_view_sessions (entity_id, device_id, person_id, location_id, area_id, viewer_id, kind, started_at,
       ends_at, ended_at, end_reason)
     values ($1, $2, $3, $4, $5, $6, 'video', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days',
       'viewer')`,
    [...ofEmployee, ...inStores, people.owner.id],
  );
  await query(
    `insert into public.uninstall_requests (id, entity_id, sequence, device_id, asked_at, typed_number, state, reason)
     values (gen_random_uuid(), $1, 901, $2, now() - interval '9 days', '40128999', 'refused', 'unknown')`,
    ofEmployee.slice(0, 2),
  );
  await query(
    `insert into public.daily_summaries (entity_id, person_id, day, state) values ($1, $2, current_date - 9, 'complete')`,
    [id, people.employee.id],
  );
  const group = await one(
    "insert into public.productivity_groups (entity_id, verdict) values ($1, 'productive') returning id",
    [id],
  );
  await query(
    "insert into public.productivity_items (entity_id, group_id, kind, name) values ($1, $2, 'app', 'Tally')",
    [id, group],
  );
  const profile = await one(
    "insert into public.productivity_profiles (entity_id, name) values ($1, 'Night desk') returning id",
    [id],
  );
  await query(
    `insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id)
     select entity_id, scope_set_id, 'include', 'person', $2 from public.productivity_profiles where id = $1`,
    [profile, people.auditor.id],
  );
  await query("insert into public.productivity_profile_people (entity_id, profile_id, user_id) values ($1, $2, $3)", [
    id,
    profile,
    people.auditor.id,
  ]);
  await query("select app.create_invitation($1, $2, null)", [people.owner.id, `invitation of ${orgId}`]);
  await query(
    `insert into public.sign_in_codes (entity_id, user_id, purpose, code_hash, expires_at)
     values ($1, $2, 'sign_in', 'not a real one', now())`,
    [id, people.owner.id],
  );
  const { owner, admin } = people;
  await query(
    "insert into public.two_factor_methods (entity_id, user_id, kind, secret) values ($1, $2, 'app', 'not a real one')",
    [id, owner.id],
  );
  await query("insert into public.backup_codes (entity_id, user_id, code_hash) values ($1, $2, $3)", [
    id,
    owner.id,
    `backup code of ${orgId}`,
  ]);
  await query(
    `insert into public.remembered_computers (entity_id, user_id, session_id, token_hash, expires_at)
     select $1, $2, id, $3, now() from public.sessions where user_id = $2`,
    [id, owner.id, `computer of ${orgId}`],
  );
  await query(
    `insert into public.handovers (entity_id, from_user_id, to_user_id, next_role_id, from_code_hash, to_code_hash, cancelled_at)
     select $1, $2, $3, role_id, 'not a real one', 'not a real one', now() from public.users where id = $3`,
    [id, owner.id, admin.id],
  );
  await query(
    "insert into public.terminology (entity_id, word, singular, plural) values ($1, 'area', 'Desk', 'Desks')",
    [id],
  );
  // The same as without a row, so that it changes nothing for a test.
  await query(
    "insert into public.time_rules (entity_id, set_at, discard_idle, rounding_minutes) values ($1, now() - interval '40 days', false, 0)",
    [id],
  );
  await query("insert into public.break_policies (entity_id, set_at) values ($1, now() - interval '40 days')", [id]);
  await query(
    "insert into public.shifts (entity_id, team_id, name, starts, ends) values ($1, $2, 'Any time', '00:00', '23:59')",
    [id, teams.sales],
  );
  // Nobody's lunch is at that place at night, so it finds no break.
  await query(
    "insert into public.lunch_windows (entity_id, location_id, from_minute, to_minute) values ($1, $2, 180, 185)",
    [id, locations.head],
  );
  await query(
    "insert into public.capture_settings (entity_id, level, device_use, shot_minutes) values ($1, 'company', 'multi_user', 5)",
    [id],
  );
  const client = await one(
    `insert into public.clients (entity_id, code, name, country, currency) values ($1, 'CL-01', 'Buyer', 'India', 'INR')
     returning id`,
    [id],
  );
  const project = (code: string, team: string, owner: Person) =>
    one(
      `insert into public.projects (entity_id, code, name, client_id, team_id, owner_id, last_task)
       values ($1, $2, $2 || ' work', $3, $4, $5, 0) returning id`,
      [id, code, client, team, owner.id],
    );
  const projects = {
    desk: await project("P001", teams.desk, people.lead),
    sales: await project("P002", teams.sales, people.manager),
  };
  await query("insert into app.counters (entity_id, kind, last) values ($1, 'project', 2)", [id]);
  const board = (project: string) =>
    one("insert into public.boards (entity_id, project_id, name, place) values ($1, $2, 'Main', 1) returning id", [
      id,
      project,
    ]);
  const boards = { desk: await board(projects.desk), sales: await board(projects.sales) };
  const task = await one(
    `insert into public.tasks (entity_id, project_id, board_id, sequence, code, type_id, title, assignee_id, created_by)
     select $1, $2, $3, 1, 'P001-TSK-001', t.id, 'Count the boxes', $4, $5
     from public.task_types t where t.entity_id = $1 and t.name = 'Task' returning id`,
    [id, projects.desk, boards.desk, people.employee.id, people.lead.id],
  );
  await query("update public.projects set last_task = 1 where id = $1", [projects.desk]);
  await query("insert into public.task_labels (entity_id, task_id, label) values ($1, $2, 'stock')", [id, task]);
  await query("insert into public.task_watchers (entity_id, task_id, person_id) values ($1, $2, $3)", [
    id,
    task,
    people.lead.id,
  ]);
  await query(
    "insert into public.task_comments (entity_id, task_id, author_id, words) values ($1, $2, $3, 'Start here')",
    [id, task, people.lead.id],
  );
  await query(
    `insert into public.task_files (entity_id, task_id, added_by, name, kind, bytes, path, ready_at)
     values ($1, $2, $3, 'list.pdf', 'application/pdf', 1000, 'test/' || gen_random_uuid(), now())`,
    [id, task, people.lead.id],
  );
  await query(
    "insert into public.task_history (entity_id, task_id, actor_id, actor_name, field) values ($1, $2, $3, 'lead Test', 'created')",
    [id, task, people.lead.id],
  );
  // An archived one that the first waits for, out of the way of the lists.
  const other = await one(
    `insert into public.tasks (entity_id, project_id, board_id, sequence, code, type_id, title, assignee_id, created_by,
       archived_at)
     select $1, $2, $3, 900, 'P002-TSK-900', t.id, 'Order the boxes', $4, $4, now()
     from public.task_types t where t.entity_id = $1 and t.name = 'Task' returning id`,
    [id, projects.sales, boards.sales, people.manager.id],
  );
  await query("insert into public.task_dependencies (entity_id, task_id, blocked_by_id) values ($1, $2, $3)", [
    id,
    task,
    other,
  ]);
  await query("insert into public.checklists (entity_id, task_id, words, place) values ($1, $2, 'Bring a pen', 1)", [
    id,
    task,
  ]);
  // Over already, so no copy comes of it.
  const recurrence = await one(
    `insert into public.recurrences (entity_id, task_id, repeats, from_on, ends_on, latest_id, created_by)
     values ($1, $2, 'weekly', '2026-01-05', '2026-02-01', $2, $3) returning id`,
    [id, other, people.manager.id],
  );
  await query("update public.tasks set recurrence_id = $1 where id = $2", [recurrence, other]);
  const field = await one(
    "insert into public.custom_fields (entity_id, name, kind) values ($1, 'Shelf', 'text') returning id",
    [id],
  );
  await query("insert into public.custom_values (entity_id, task_id, field_id, value) values ($1, $2, $3, 'B 12')", [
    id,
    task,
    field,
  ]);
  await query("insert into public.skills (entity_id, name) values ($1, 'Counting')", [id]);
  const timer = await one(
    `insert into public.timer_entries (entity_id, task_id, person_id, started_at, ended_at, state, stop_reason)
     values ($1, $2, $3, now() - interval '9 days', now() - interval '215 hours', 'stopped', 'person') returning id`,
    [id, task, people.employee.id],
  );
  await query(
    `insert into public.timer_segments (entity_id, timer_entry_id, from_at, to_at, kind)
     select entity_id, id, started_at, ended_at, 'work' from public.timer_entries where id = $1`,
    [timer],
  );
  await query("insert into public.expected_apps (entity_id, task_id, name) values ($1, $2, 'Abacus')", [id, other]);
  await query("insert into public.check_limits (entity_id, task_id, long_minutes) values ($1, $2, 30)", [id, other]);
  await query(
    `insert into public.task_checks (entity_id, timer_entry_id, task_id, person_id, day, app_or_site, minutes, tier, state)
     values ($1, $2, $3, $4, current_date - 9, 'Solitaire', 5, 'not_allowed', 'open')`,
    [id, timer, task, people.employee.id],
  );
  const sheet = await one(
    `insert into public.timesheets (entity_id, person_id, week_start) values ($1, $2, date_trunc('week', current_date)::date - 21)
     returning id`,
    [id, people.employee.id],
  );
  await query(
    `insert into public.timesheet_lines (entity_id, timesheet_id, day, typed_min, typed_as)
     values ($1, $2, date_trunc('week', current_date)::date - 21, 60, 'added')`,
    [id, sheet],
  );
  await query(
    "insert into public.self_reports (entity_id, person_id, day, finished) values ($1, $2, current_date - 9, 'All')",
    [id, people.employee.id],
  );
  await query(
    `insert into public.rates (entity_id, level, client_id, amount, currency, starts_on, created_by)
     values ($1, 'client', $2, 900, 'INR', '2020-01-01', $3)`,
    [id, client, people.owner.id],
  );
  await query(
    `insert into public.exchange_rates (entity_id, currency, per_unit, starts_on, created_by)
     values ($1, 'USD', 80, '2020-01-01', $2)`,
    [id, people.owner.id],
  );
  await query(
    "insert into public.budgets (entity_id, project_id, place, minutes, created_by) values ($1, $2, 1, 60000, $3)",
    [id, projects.desk, people.owner.id],
  );
  await query(
    `insert into public.targets (entity_id, level, person_id, worked_min, starts_on, created_by)
     values ($1, 'person', $2, 2400, current_date - 9, $3)`,
    [id, people.outsider.id, people.owner.id],
  );
  await query(
    `insert into public.export_jobs (id, entity_id, asked_by, report, state)
     values (gen_random_uuid(), $1, $2, 'prints', 'ended')`,
    [id, people.owner.id],
  );
  await query(
    `with schedule as (
       insert into public.report_schedules (id, entity_id, owner_id, report, format, repeats, next_at)
       values (gen_random_uuid(), $1, $2, 'prints', 'xlsx', 'monthly', now() + interval '20 days') returning id)
     insert into public.email_recipients (entity_id, report_schedule_id, user_id) select $1, id, $2 from schedule`,
    [id, people.owner.id],
  );
  await query("insert into public.retention_settings (entity_id, kind, months) values ($1, 'screenshot', 36)", [id]);
  await query(
    "insert into public.import_jobs (id, entity_id, asked_by, kind, state, found, good) values (gen_random_uuid(), $1, $2, 'apps', 'done', 1, 1)",
    [id, people.owner.id],
  );
  // Each says the same as without it, so that it changes nothing for a test.
  await query(
    "insert into public.notification_settings (entity_id, user_id, event, channel, is_on) values ($1, $2, 'summary', 'email', false), ($1, null, 'export.ready', 'push', true)",
    [id, people.auditor.id],
  );
  await query(
    `insert into public.message_templates (entity_id, event, channel, title, body)
     values ($1, 'export.ready', 'push', 'Data export ready', 'Open DayDesk to download it.')`,
    [id],
  );
  await query(
    "insert into public.alert_rules (entity_id, type, send_to, delivery) values ($1, 'over_private', '{manager}', 'digest')",
    [id],
  );
  await query(
    `insert into public.message_log (entity_id, happened_at, event, channel, user_id, result)
     values ($1, now() - interval '9 days', 'task.assigned', 'push', $2, 'not_allowed')`,
    [id, people.employee.id],
  );
  const scope = await one("insert into public.scope_sets (entity_id) values ($1) returning id", [id]);
  await query(
    "insert into public.scope_items (entity_id, scope_set_id, side, kind) values ($1, $2, 'include', 'all')",
    [id, scope],
  );
  const rule = await one(
    `insert into public.rules (entity_id, sequence, name, type, trigger, scope_set_id, valid_mode, valid_until, actions)
     values ($1, 1, 'USB drives', 'usb', '{"kinds": ["storage"]}', $2, 'until', current_date - 30, '{"email_to": true}') returning id`,
    [id, scope],
  );
  await query("insert into public.email_recipients (entity_id, rule_id, outside_email) values ($1, $2, $3)", [
    id,
    rule,
    `audit@${orgId}.example.com`,
  ]);
  await query(
    `insert into public.rule_fires (entity_id, rule_id, device_id, sent_id, location_id, area_id, fired_at)
     values ($1, $2, $3, gen_random_uuid(), $4, $5, now() - interval '40 days')`,
    [id, rule, devices.stores, locations.head, areas.stores],
  );
  await query(
    `insert into public.profile_requests (entity_id, rule_id, device_id, person_id, location_id, area_id, kind, name, note, asked_at)
     select $1, $2, d.id, d.person_id, d.location_id, d.area_id, 'app', 'Stamp Album', 'For the parcels', now() - interval '40 days'
     from public.devices d where d.id = $3`,
    [id, rule, devices.employee],
  );
  await query(
    `insert into public.anomaly_flags (entity_id, person_id, device_id, kind, day, started_at, app)
     values ($1, $2, $3, 'steady_input', current_date - 40, now() - interval '40 days', 'Dwell Clicker')`,
    [id, people.employee.id, devices.employee],
  );
  await query("insert into public.allowed_input_apps (entity_id, name, allowed_by) values ($1, 'Dwell Clicker', $2)", [
    id,
    people.owner.id,
  ]);
  for (const person of [people.employee, people.owner]) {
    await query(
      `insert into public.saved_views (entity_id, person_id, name, layout, show)
       values ($1, $2, 'Late ones', 'table', 'overdue')`,
      [id, person.id],
    );
    await query("insert into public.task_favourites (entity_id, task_id, person_id) values ($1, $2, $3)", [
      id,
      task,
      person.id,
    ]);
  }
  for (const person of [people.employee, people.owner])
    await query(
      `insert into public.notifications (entity_id, person_id, event, facts, link)
       values ($1, $2, 'task_assigned', '{"code":"P001-TSK-001","title":"Count the boxes"}', '/task-P001-TSK-001')`,
      [id, person.id],
    );
  // An assistant that was connected once. Every role but the Super Admin's starts without.
  await query(
    `with app as (insert into app.ai_apps (name, return_to) values ('Made-up AI', '{https://ai.example/back}') returning id),
       connection as (insert into public.ai_connections (entity_id, person_id, app_id, app_name, second_step, ended_at, ended_why)
         select $1, $2, id, 'Made-up AI', true, now() - interval '1 day', 'role' from app returning id)
     insert into public.ai_activity (entity_id, person_id, connection_id, app_name, tool, kind, about, result)
       select $1, $2, id, 'Made-up AI', 'read_task', 'viewed', 'P001-TSK-001', 'done' from connection`,
    [id, people.employee.id],
  );
  await query("select app.write_audit($1, $2, 'Setting changed', 'entity', $1, null, null)", [id, people.owner.id]);
  return { id, people, areas, locations, teams, managerScope, devices, projects, boards, task, client };
}

export const createTwoCustomers = async (query: Query) => ({
  a: await createCustomer(query, "Customer A", "7302948156"),
  b: await createCustomer(query, "Customer B", "9180573624"),
});
