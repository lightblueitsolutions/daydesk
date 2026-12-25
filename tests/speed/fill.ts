import { letIn } from "../e2e/company";
import { pool } from "../e2e/people";
import type { Query, Row } from "../db/client";
import { createCustomer } from "../db/two-customers";
import { randomInt } from "node:crypto";

/** The size of a large company in its first five weeks: 500 devices, 25 working days, about 8 million rows. */
const devices = 500;
const days = 25;

/** Saves the company, and answers the usernames of three people in it and what there is to open. */
export async function largeCompany() {
  const client = await pool.connect();
  const query: Query = async <T extends Row>(words: string, values?: unknown[]) =>
    (await client.query<T>(words, values)).rows;
  try {
    await query("begin");
    await query("set local synchronous_commit = off");
    const company = await createCustomer(query, "Large Traders", String(randomInt(1e9, 9e9)));
    const { id, people, areas, locations, teams, task, client: customer } = company;
    const add = (into: string, values: unknown[] = []) => query(`insert into public.${into}`, [id, ...values]);
    await query("update public.roles set two_factor = 'off' where entity_id = $1", [id]);
    // What the product does for each new row would take an hour here, and it isn't what this measures.
    await query("set local session_replication_role = replica");
    await query("select app.make_slices(current_date - 70, current_date)");

    await add(
      `users (entity_id, user_number, first_name, last_name, title, role_id, home_location_id, area_id, status, has_work_login)
       select $1, app.new_user_number(), (array['Asha', 'Biju', 'Chitra', 'Dev', 'Elsa', 'Farhan', 'Gita', 'Hari'])[1 + n % 8],
         'Crowd ' || to_char(n, 'FM000'), 'Packer', role_id, case when n % 2 = 0 then $3::uuid else $4 end,
         case when n % 2 = 0 then $5::uuid else $6 end, 'active', true from public.users, generate_series(1, ${devices}) n where id = $2`,
      [people.employee.id, locations.head, locations.branch, areas.stores, areas.branchSales],
    );
    // The manager has one team of 50. The others belong to teams of the Super Admin.
    await add(
      `teams (entity_id, name, manager_id) select $1, 'Crowd team ' || n, $2 from generate_series(1, ${devices / 50 - 1}) n`,
      [people.owner.id],
    );
    await add(
      `team_members (entity_id, team_id, user_id)
       select $1, coalesce(t.id, $2), u.id from (select id, right(last_name, 3)::int % ${devices / 50} as part from public.users
         where entity_id = $1 and last_name like 'Crowd %') u left join public.teams t on t.entity_id = $1 and t.name = 'Crowd team ' || u.part`,
      [teams.sales],
    );
    await add(
      `devices (entity_id, sequence, number, windows_name, windows_version, program_version, seat_state, device_use, ownership, person_id, location_id,
         area_id, last_seen_at)
       select $1, 100 + right(last_name, 3)::int, 'DEV-' || 100 + right(last_name, 3)::int, 'CROWD-' || right(last_name, 3), '10.0', '0.1.0', 'ok', 'personal', 'company', id,
         home_location_id, area_id, now() from public.users where entity_id = $1 and last_name like 'Crowd %'`,
    );
    await add(
      `device_assignments (entity_id, device_id, device_use, ownership, person_id, location_id, area_id, starts_at)
       select entity_id, id, device_use, ownership, person_id, location_id, area_id, now() - interval '60 days'
       from public.devices where entity_id = $1 and windows_name like 'CROWD-%'`,
    );

    // Each of them with each working day: eight hours from 9:00 in India, and today until now.
    await query(
      `create temporary table shifts on commit drop as
       select p.entity_id, p.id as device_id, p.person_id, p.location_id, p.area_id, p.sequence as device, d.day, d.n as day_no,
         (d.day + time '09:00') at time zone 'Asia/Kolkata' as starts from public.devices p
       cross join (select day::date, row_number() over (order by day desc) as n
         from generate_series(current_date - 70, current_date, interval '1 day') day where extract(isodow from day) < 7 order by day desc limit ${days}) d
       where p.entity_id = $1 and p.windows_name like 'CROWD-%'`,
      [id],
    );
    await query("analyze shifts");
    await query("analyze public.users, public.devices, public.device_assignments, public.team_members");
    const spot = "s.entity_id, s.device_id, s.person_id, s.location_id, s.area_id";
    const spotIn = "entity_id, device_id, person_id, location_id, area_id";
    const each = (many: number, every: string) =>
      `from shifts s cross join lateral (select n, s.starts + n * interval '${every}' as at from generate_series(0, ${many - 1}) n) t where t.at < now()`;
    for (const row of [
      `activity_minutes (${spotIn}, minute_at, state, keys, clicks, mouse_active)
       select ${spot}, t.at, case when (n + device) % 9 = 0 then 'idle' else 'active' end,
         case when (n + device) % 9 = 0 then 0 else n % 60 end, n % 12, (n + device) % 9 <> 0 ${each(480, "1 minute")}`,
      `app_usage (id, ${spotIn}, app_name, window_title, site_host, started_at, ended_at)
       select gen_random_uuid(), ${spot}, 'App ' || (n + device) % 40, 'Window ' || n, case when n % 3 = 0 then 'site' || n % 25 || '.example' end,
         t.at, t.at + interval '4 minutes 40 seconds' ${each(100, "288 seconds")}`,
      `screenshots (id, ${spotIn}, taken_at, screen_no, file_path, thumb_path, bytes, reason, is_blurred, screen_text)
       select gen_random_uuid(), ${spot}, t.at, 1, 'made-up/' || device || '/' || day || '/' || n, 'made-up/small', 90000, 'schedule', false,
         case when n % 4 = 0 then 'Invoice ' || device || ' for order ' || n || ' at the counter' end ${each(48, "10 minutes")}`,
      `print_jobs (${spotIn}, sent_id, printed_at, document, printer, pages, copies, is_colour, has_images)
       select ${spot}, gen_random_uuid(), t.at, 'Order ' || n || '.pdf', 'Printer ' || device % 5, 1 + n, 1, false, false ${each(4, "2 hours")}`,
      `usb_events (${spotIn}, sent_id, happened_at, usb_device, is_plugged_in)
       select ${spot}, gen_random_uuid(), t.at, 'Storage stick', n % 2 = 0 ${each(4, "110 minutes")}`,
      `network_events (${spotIn}, sent_id, started_at, kind, name, ended_at)
       select ${spot}, gen_random_uuid(), t.at, 'cable', 'Office', t.at + interval '1 hour' ${each(4, "119 minutes")}`,
      `alerts (id, entity_id, type, device_id, person_id, fired_at, count, day, state, resolved_at, delivery)
       select gen_random_uuid(), s.entity_id, case n when 0 then 'over_break' else 'over_private' end, s.device_id, s.person_id, t.at, 1, s.day,
         case when n = 0 and day_no < 4 then 'new' else 'resolved' end,
         case when n = 0 and day_no < 4 then null else t.at end, 'instant' ${each(2, "3 hours")}`,
      `audit_log (entity_id, created_at, actor_id, actor_name, action, target_kind, target_id, detail, via)
       select s.entity_id, t.at, s.person_id, 'Someone', 'Device changed', 'device', s.device_id, 'Note ' || n, 'screen' ${each(8, "1 hour")}`,
      `ai_activity (entity_id, created_at, person_id, app_name, tool, kind, result)
       select s.entity_id, t.at, s.person_id, 'Desk Helper', 'list_tasks', 'viewed', 'done' ${each(16, "30 minutes")}`,
    ])
      await query(`insert into public.${row}`);

    // Work: a task for each person and day, with the time that was spent on it.
    const [like] = await query(
      `select t.project_id, t.board_id, t.type_id, t.created_by, t.idle_pause, (select max(sequence) from public.tasks where project_id = t.project_id) as last,
         (select code from public.projects where id = t.project_id) as project from public.tasks t where t.id = $1`,
      [task],
    );
    await query(
      `insert into public.tasks (id, entity_id, project_id, board_id, sequence, code, type_id, title, status, priority, assignee_id, created_by,
         due_on, estimate_min, is_billable, idle_pause, completed_at, created_at)
       select gen_random_uuid(), s.entity_id, $1, $2, s.n, $3 || '-TSK-' || to_char(s.n, 'FM00000'), $4, 'Pack order ' || s.n,
         case when day_no > 3 then 'done' else 'todo' end, 'normal', s.person_id, $5, s.day, 60, true, $6,
         case when day_no > 3 then s.starts + interval '3 hours' end, s.starts
       from (select *, row_number() over (order by day, device) + 1000 as n from shifts) s`,
      [like!.project_id, like!.board_id, like!.project, like!.type_id, like!.created_by, like!.idle_pause],
    );
    await query("update public.projects set last_task = 1000 + $2 where id = $1", [like!.project_id, devices * days]);
    await query(
      `with done as (insert into public.timer_entries (id, entity_id, task_id, person_id, started_at, ended_at, state, stop_reason)
         select gen_random_uuid(), entity_id, id, assignee_id, created_at + interval '1 hour', created_at + interval '3 hours', 'stopped', 'person'
         from public.tasks where entity_id = $1 and title like 'Pack order %' and status = 'done' returning entity_id, id, started_at, ended_at)
       insert into public.timer_segments (entity_id, timer_entry_id, from_at, to_at, kind)
       select entity_id, id, started_at, ended_at, 'work' from done`,
      [id],
    );
    await query("set local session_replication_role = origin");
    await query(
      "analyze public.activity_minutes, public.app_usage, public.tasks, public.timer_entries, public.timer_segments",
    );
    // The figures of the newest days are worked out as every night. The others are the same, so they are copied from yesterday's.
    await query("select app.sum_day(entity_id, person_id, null, day) from shifts where day_no <= 3");
    await query("set local session_replication_role = replica");
    const moved = (column: string) => `'${column}', d.${column} - (y.day - o.day) * interval '1 day'`;
    await query(
      `insert into public.daily_summaries select (copied.line).* from (
         select jsonb_populate_record(d, jsonb_build_object('id', gen_random_uuid(), 'day', o.day,
           ${["first_at", "last_at", "day_from", "day_to", "shift_from", "shift_to", "late_after"].map(moved).join(", ")})) as line
         from public.daily_summaries d join (select distinct day from shifts where day_no = 2) y on y.day = d.day
         cross join (select distinct day from shifts where day_no > 3) o
         where d.entity_id = $1 and d.person_id in (select person_id from shifts) offset 0) copied`,
      [id],
    );
    await query("set local session_replication_role = origin");
    await query("commit");
    await query("analyze");
    const [found] = await query<{ rows: number }>(
      `select (select count(*) from public.activity_minutes where entity_id = $1) + (select count(*) from public.app_usage where entity_id = $1)
         + (select count(*) from public.screenshots where entity_id = $1) as rows`,
      [id],
    );
    const [someone] = await query(
      `select u.id, u.user_number, p.number as device, (select code from public.tasks where assignee_id = u.id order by code limit 1) as task
       from public.users u join public.devices p on p.person_id = u.id join public.team_members m on m.user_id = u.id and m.team_id = $2
       where u.entity_id = $1 and u.last_name like 'Crowd %' order by u.user_number limit 1`,
      [id, teams.sales],
    );
    await query(
      `insert into public.user_logins (entity_id, user_id, username, email) values ($1, $2, $3, $3 || '@mail.test')`,
      [id, someone!.id, `large.${randomInt(1e8)}`],
    );
    return {
      rows: Number(found!.rows),
      admin: await letIn(people.owner),
      manager: await letIn(people.manager),
      employee: await letIn(someone as { id: string }),
      person: someone!.user_number as string,
      device: someone!.device as string,
      task: someone!.task as string,
      project: like!.project as string,
      place: locations.head,
      customer,
    };
  } catch (error) {
    await query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
