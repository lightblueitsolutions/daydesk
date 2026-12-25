import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { reportModules } from "@/modules/ai/tools";
import { reportNames } from "@/modules/reports/reports";
import { as, createPool, type Query, type Row } from "./client";
import { asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";
import { used, yesterday } from "./worked";

// Ibrahim, 24 Dec 2026: "whichever modules are enabled, they can just see that". Someone sees a module only when their
// company has bought it and their role allows it. tests/db/attack.test.ts tries every function; this is about the answers.
const pool = createPool();
afterAll(() => pool.end());
const start = withTwoCustomers(pool);

type Plan = "monitoring" | "work" | "both";
const buy = (query: Query, { id }: Customer, plan: Plan) =>
  query(
    `update public.subscriptions set plan = $2, device_seats = case $2 when 'work' then 0 else 10 end,
       work_seats = case $2 when 'monitoring' then 0 else 20 end where entity_id = $1`,
    [id, plan],
  );
type Me = { rights: string[]; modules: Row; my_day: boolean; oversees: boolean };
const me = (query: Query, person: Person) => asked<Me>(query, person, "public.me()");

const ofMonitoring =
  /^(monitoring|screenshots|live|recordings|screen_text|media|alerts|devices|program|uninstall|rules|profiles|capture|retention)\./;
const ofWork = /^(work|templates|timesheets|clients|budgets)\./;
const ofBoth = /^checks\./;

describe("what a person may do", () => {
  it("leaves out the module that the company hasn't bought, for every role", async () => {
    await start(async (query, a, b) => {
      for (const person of Object.values(a.people)) {
        const all = (await me(query, person)).rights;
        await buy(query, a, "work");
        expect((await me(query, person)).rights).toEqual(
          all.filter((right) => !ofMonitoring.test(right) && !ofBoth.test(right)),
        );
        await buy(query, a, "monitoring");
        expect((await me(query, person)).rights).toEqual(
          all.filter((right) => !ofWork.test(right) && !ofBoth.test(right)),
        );
        await buy(query, a, "both");
        expect((await me(query, person)).rights).toEqual(all);
      }
      // Another company's plan is its own.
      await buy(query, a, "work");
      expect((await me(query, b.people.owner)).modules).toEqual({ monitoring: true, work: true });
    });
  });

  it("says which modules there are, and closes a person's own day with Monitoring", async () => {
    await start(async (query, a) => {
      const { employee, manager } = a.people;
      expect(await me(query, employee)).toMatchObject({ my_day: true, oversees: false });
      await buy(query, a, "work");
      expect(await me(query, employee)).toMatchObject({ my_day: false, modules: { monitoring: false, work: true } });
      expect(await me(query, manager)).toMatchObject({ oversees: true });
      await buy(query, a, "monitoring");
      expect(await me(query, employee)).toMatchObject({ my_day: true, modules: { monitoring: true, work: false } });
    });
  });

  it("follows the plan of today, also when the next one is already written down", async () => {
    await start(async (query, a) => {
      await query("update public.subscriptions set term_end = current_date + 10 where entity_id = $1", [a.id]);
      await query(
        `insert into public.subscriptions (entity_id, plan, device_seats, work_seats, device_price, work_price, price, currency, term_start, term_end)
         values ($1, 'work', 0, 20, 500, 100, 'custom', 'INR', current_date + 10, current_date + 300)`,
        [a.id],
      );
      expect((await me(query, a.people.owner)).modules).toEqual({ monitoring: true, work: true });
    });
  });

  it("is everything for a company whose plan isn't written down yet", async () => {
    await start(async (query, a) => {
      await query("delete from public.payments where entity_id = $1", [a.id]);
      await query("delete from public.subscriptions where entity_id = $1", [a.id]);
      expect((await me(query, a.people.owner)).modules).toEqual({ monitoring: true, work: true });
    });
  });
});

it("the first page is in the module that there is", async () => {
  await start(async (query, a) => {
    const { owner, manager, auditor, employee } = a.people;
    const starts = (person: Person) => asked<string>(query, person, "public.starts_at()");
    await buy(query, a, "work");
    // The dashboard for whoever looks after others, and My Work for the rest.
    for (const person of [owner, manager, auditor]) expect(await starts(person)).toBe("dashboard");
    expect(await starts(employee)).toBe("work");
    expect(await asked(query, owner, "public.starts_in_work()")).toBe(true);
    await buy(query, a, "monitoring");
    for (const person of [owner, manager, auditor]) expect(await starts(person)).toBe("monitor");
    expect(await starts(employee)).toBe("profile");
  });
});

describe("the tables themselves", () => {
  const readable = async (query: Query, a: Customer) => {
    const tables = await query<{ name: string }>(
      `select c.relname as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
         and not c.relispartition and has_any_column_privilege('authenticated', c.oid, 'select')
         and exists (select from pg_attribute e where e.attrelid = c.oid and e.attname = 'entity_id') order by 1`,
    );
    const open: string[] = [];
    for (const { name } of tables)
      for (const person of [a.people.owner, a.people.employee])
        if (
          !open.includes(name) &&
          (await as(query, person.signIn, () => query(`select from public.${name} limit 1`))).length
        )
          open.push(name);
    return open;
  };

  it("show no row of a module that isn't bought, and lose none", async () => {
    await start(async (query, a) => {
      const all = await readable(query, a);
      const lost = async (plan: Plan) => {
        await buy(query, a, plan);
        const left = await readable(query, a);
        return all.filter((name) => !left.includes(name));
      };
      expect(await lost("work")).toEqual([
        "activity_minutes",
        "alert_disputes",
        "alert_rules",
        "alert_silences",
        "alerts",
        "allowed_input_apps",
        "anomaly_flags",
        "app_usage",
        "break_policies",
        "capture_settings",
        "check_limits",
        "clipboard_events",
        "daily_summaries",
        "device_accounts",
        "device_assignments",
        "device_events",
        "device_hardware",
        "device_keys",
        "devices",
        "email_recipients",
        "enrolment_codes",
        "expected_apps",
        "export_jobs",
        "failed_signins",
        "idle_answers",
        "live_view_sessions",
        "location_snapshots",
        "lunch_windows",
        "network_events",
        "notice_confirmations",
        "print_jobs",
        "print_pages",
        "private_time",
        "productivity_groups",
        "productivity_items",
        "productivity_profile_people",
        "productivity_profiles",
        "profile_requests",
        "recordings",
        "report_schedules",
        "retention_settings",
        "risk_scores",
        "rule_fires",
        "rules",
        "scan_events",
        "screenshots",
        "shifts",
        "targets",
        "task_checks",
        "uninstall_requests",
        "usb_events",
      ]);
      expect(await lost("monitoring")).toEqual([
        "boards",
        "budgets",
        "check_limits",
        "checklists",
        "clients",
        "custom_fields",
        "custom_values",
        "exchange_rates",
        "expected_apps",
        "projects",
        "rates",
        "recurrences",
        "saved_views",
        "self_reports",
        "skills",
        "task_checks",
        "task_comments",
        "task_dependencies",
        "task_favourites",
        "task_files",
        "task_history",
        "task_labels",
        "task_types",
        "task_watchers",
        "tasks",
        "templates",
        "timer_entries",
        "timer_segments",
        "timesheet_lines",
        "timesheets",
      ]);
      expect(await lost("both")).toEqual([]);
    });
  });
});

describe("a company that drops a module", () => {
  const counted = async (query: Query, { id }: Customer) => {
    const tables = await query<{ name: string }>(
      `select c.relname as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
         and not c.relispartition and exists (select from pg_attribute e where e.attrelid = c.oid and e.attname = 'entity_id') order by 1`,
    );
    return Object.fromEntries(
      await Promise.all(
        tables.map(async ({ name }) => [
          name,
          Number(
            (await query<{ n: string }>(`select count(*) as n from public.${name} where entity_id = $1`, [id]))[0]!.n,
          ),
        ]),
      ),
    );
  };

  it.each(["work", "monitoring"] as const)(
    "and keeps %s: what was recorded stays, and is there again when it comes back",
    async (plan) => {
      await start(async (query, a) => {
        await used(query, a, "10:00", "Tally 30");
        const everyJob = async () => {
          for (const { name } of await query<{ name: string }>("select name from app.jobs order by name"))
            await query(`select app.job_${name}()`);
          // The files that the night would delete, and whatever a job itself noted as gone wrong.
          expect(await query("select name, last_problem from app.jobs where last_problem is not null")).toEqual([]);
        };
        await everyJob();
        const before = await counted(query, a);
        const day = [
          (await query("select user_number from public.users where id = $1", [a.people.employee.id]))[0]!.user_number,
          yesterday,
        ];
        const seen = () => asked(query, a.people.owner, "public.person_day($1, $2) - 'devices'", day);
        const [was, task] = [await seen(), await asked(query, a.people.owner, "public.task_page('P001-TSK-001')")];
        await buy(query, a, plan);
        await everyJob();
        expect(await counted(query, a)).toEqual(before);
        await buy(query, a, "both");
        expect(await seen()).toEqual(was);
        expect(await asked(query, a.people.owner, "public.task_page('P001-TSK-001')")).toEqual(task);
      });
    },
  );

  it("captures nothing without Monitoring, and tells nobody that devices wait for a seat", async () => {
    await start(async (query, a) => {
      await query("delete from public.notifications where entity_id = $1", [a.id]);
      await query("delete from public.alerts where entity_id = $1", [a.id]);
      const records = () =>
        query("select app.may_record(p) as records from public.devices p where p.id = $1", [a.devices.employee]);
      expect(await records()).toEqual([{ records: true }]);
      await buy(query, a, "work");
      expect(await records()).toEqual([{ records: false }]);
      expect(await query("select type from public.alerts where entity_id = $1", [a.id])).toEqual([]);
      expect(await query("select event from public.notifications where entity_id = $1", [a.id])).toEqual([]);
      await buy(query, a, "both");
      expect(await records()).toEqual([{ records: true }]);
    });
  });

  it("says nothing of idle time, or of devices that wait, without Monitoring", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      const [task] = await query<{ code: string }>(
        "select code from public.tasks where entity_id = $1 and archived_at is null order by code limit 1",
        [a.id],
      );
      const tellsIdle = async () =>
        (await asked<{ tells_idle: boolean }>(query, owner, "public.task_page($1)", [task!.code])).tells_idle;
      expect(await tellsIdle()).toBe(true);
      await buy(query, a, "work");
      expect(await tellsIdle()).toBe(false);
      const waiting = "select from public.devices where entity_id = $1 and seat_state = 'waiting'";
      expect((await query(waiting, [a.id])).length).toBeGreaterThan(0);
      expect(await asked(query, owner, "public.subscription()")).toMatchObject({ devices_waiting: 0 });
    });
  });

  it("isn't held up by Private time that a device never ended", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await query("update public.devices set last_seen_at = now() where id = $1", [a.devices.employee]);
      await query(
        `insert into public.private_time (entity_id, device_id, sent_id, person_id, location_id, area_id, started_at)
         values ($1, $2, $3, $4, $5, $6, now() - interval '5 minutes')`,
        [a.id, a.devices.employee, randomUUID(), employee.id, a.locations.head, a.areas.stores],
      );
      expect(await asked(query, employee, "public.my_private_time()")).toHaveLength(1);
      expect(await refused(query, employee, "public.timer_start($1)", [a.task])).toBe("private_time");
      await buy(query, a, "work");
      expect(await asked(query, employee, "public.my_private_time()")).toEqual([]);
      expect(await refused(query, employee, "public.timer_start($1)", [a.task])).toBeUndefined();
    });
  });

  it("keeps the Private time in a timer that runs when Monitoring goes", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await query("delete from public.timer_segments where entity_id = $1", [a.id]);
      await query("delete from public.timer_entries where entity_id = $1", [a.id]);
      const pieces = async () =>
        (
          await query<{ kind: string; ended: boolean }>(
            "select kind, to_at is not null as ended from public.timer_segments where entity_id = $1 order by from_at",
            [a.id],
          )
        ).map(({ kind, ended }) => `${kind}${ended ? "" : " still"}`);
      const [entry] = await query<{ id: string }>(
        `insert into public.timer_entries (entity_id, person_id, task_id, started_at, checked_at, state)
           values ($1, $2, $3, now() - interval '3 hours', now() - interval '1 minute', 'running') returning id`,
        [a.id, employee.id, a.task],
      );
      await query(
        "insert into public.timer_segments (entity_id, timer_entry_id, from_at, kind) values ($1, $2, now() - interval '3 hours', 'work')",
        [a.id, entry!.id],
      );
      await query(
        `insert into public.private_time (entity_id, device_id, sent_id, person_id, location_id, area_id, started_at)
         values ($1, $2, $3, $4, $5, $6, now() - interval '2 hours')`,
        [a.id, a.devices.employee, randomUUID(), employee.id, a.locations.head, a.areas.stores],
      );
      const settle = () =>
        query("select app.settle_timer(e, now()) from public.timer_entries e where e.id = $1", [entry!.id]);
      await settle();
      expect(await pieces()).toEqual(["work", "private still"]);
      await buy(query, a, "work");
      // Twice: what the first look ended, the next one leaves.
      for (const _ of [1, 2]) {
        await settle();
        expect((await pieces()).slice(0, 2)).toEqual(["work", "private"]);
        const [{ minutes }] = (await query<{ minutes: number }>(
          "select round(extract(epoch from sum(to_at - from_at)) / 60)::int as minutes from public.timer_segments where entity_id = $1 and kind = 'private'",
          [a.id],
        )) as [{ minutes: number }];
        expect(minutes).toBeGreaterThanOrEqual(119);
      }
    });
  });

  it("captures nothing from the first moment of a plan that begins without Monitoring", async () => {
    await start(async (query, a) => {
      // As when a plan begins at midnight: the seats settle in the morning.
      await query("alter table public.subscriptions disable trigger user");
      await query(
        "update public.subscriptions set plan = 'work', device_seats = 0, work_seats = 20 where entity_id = $1",
        [a.id],
      );
      expect(
        await query("select seat_state, app.may_record(p) as records from public.devices p where p.id = $1", [
          a.devices.employee,
        ]),
      ).toEqual([{ seat_state: "ok", records: false }]);
    });
  });

  it("stops a timer that runs when Work goes", async () => {
    await start(async (query, a) => {
      await asked(query, a.people.employee, "public.timer_start($1)", [a.task]);
      await buy(query, a, "monitoring");
      await query("select app.job_work_timers()");
      expect(
        await query("select state from public.timer_entries where entity_id = $1 and state <> 'stopped'", [a.id]),
      ).toEqual([]);
    });
  });
});

describe("reports", () => {
  type Reports = { reports: string[] };
  const reports = async (query: Query, person: Person) =>
    (await asked<Reports>(query, person, "public.report_choices()")).reports;

  it("are those of the module that there is", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      await buy(query, a, "work");
      expect(await reports(query, owner)).toEqual(["tasktime", "timesheets", "estimates", "budgets", "completion"]);
      await buy(query, a, "monitoring");
      expect(await reports(query, owner)).toEqual([
        "attendance",
        "worked",
        "productivity",
        "apps",
        "input",
        "alerts",
        "targets",
        "prints",
        "usb",
        "live",
        "private",
        "devices",
      ]);
      const filters = JSON.stringify({ from: yesterday, to: yesterday });
      expect(await refused(query, owner, "public.report_run('tasktime', $1)", [filters])).toBe("forbidden");
      expect(await refused(query, owner, "public.report_run('worked', $1)", [filters])).toBeUndefined();
    });
  });

  it("that are sent by email wait while their module is gone, and go on when it is back", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      await query("delete from public.report_schedules where entity_id = $1", [a.id]);
      await query("delete from public.export_jobs where entity_id = $1", [a.id]);
      const add = (report: string) =>
        asked(query, owner, "public.schedule_save($1, $2, 'daily', 'xlsx', $3::jsonb)", [
          randomUUID(),
          report,
          JSON.stringify([{ user: owner.id }]),
        ]);
      for (const report of ["worked", "tasktime"]) await add(report);
      const run = async () => {
        await query(
          "update public.report_schedules set next_at = now() - interval '1 minute', sent_to = null where entity_id = $1",
          [a.id],
        );
        await query("select app.job_report_schedules()");
        return (await query("delete from public.export_jobs where entity_id = $1 returning report", [a.id])).map(
          (job) => job.report,
        );
      };
      type Page = { reports: string[]; schedules: { report: string }[] };
      const listed = async () =>
        (await asked<Page>(query, owner, "public.schedules_page()")).schedules.map(({ report }) => report);
      await buy(query, a, "work");
      expect(await run()).toEqual(["tasktime"]);
      expect(await listed()).toEqual(["tasktime"]);
      expect(
        await query("select from public.report_schedules where entity_id = $1 and next_at > now()", [a.id]),
      ).toHaveLength(2);
      await buy(query, a, "both");
      expect((await listed()).sort()).toEqual(["tasktime", "worked"]);
      expect((await run()).sort()).toEqual(["tasktime", "worked"]);
    });
  });
});

describe("the bell and the messages", () => {
  type Bell = { waiting: number; notices: { event: string }[] };
  const bell = async (query: Query, person: Person) => {
    const { waiting, notices } = await asked<Bell>(query, person, "public.bell()");
    return [waiting, notices.map(({ event }) => event).sort()];
  };
  const tell = (query: Query, person: Person, event: string) =>
    query("select app.notify($1, $2, '{}', '/me-profile')", [person.id, event]);

  it("are only about the module that there is", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      await query("delete from public.notifications where entity_id = $1; ".replace("$1", `'${a.id}'`));
      const events = ["alert_raised", "my_alert", "task_assigned", "export_ready"];
      for (const event of events) await tell(query, owner, event);
      expect(await bell(query, owner)).toEqual([4, [...events].sort()]);
      await buy(query, a, "work");
      expect(await bell(query, owner)).toEqual([2, ["export_ready", "task_assigned"]]);
      await buy(query, a, "monitoring");
      expect(await bell(query, owner)).toEqual([3, ["alert_raised", "export_ready", "my_alert"]]);
      // Nothing new comes either, not even for when the module is back.
      for (const event of ["task_assigned", "timesheet_waiting", "over_budget"]) await tell(query, owner, event);
      await buy(query, a, "both");
      expect((await bell(query, owner))[0]).toBe(4);
    });
  });

  it("are listed in Settings by module", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      const events = async () =>
        (await asked<{ events: { key: string }[] }>(query, owner, "public.messages_page()")).events.map(
          ({ key }) => key,
        );
      const alerts = async () =>
        (await asked<{ alerts: { type: string }[] }>(query, owner, "public.notifications_page()")).alerts.map(
          ({ type }) => type,
        );
      const [allEvents, allAlerts] = [await events(), await alerts()];
      const [taskEvents, taskAlerts] = [/^(task|comment|project|timesheet)\./, /^over_(estimate|budget)$/];
      const seenEvents = /^(alert|uninstall|digest\.daily|dispute|seat\.limit|rule|app\.requested)/;
      await buy(query, a, "work");
      expect(await events()).toEqual(allEvents.filter((key) => !seenEvents.test(key)));
      expect(await alerts()).toEqual(["over_estimate", "over_budget"]);
      await buy(query, a, "monitoring");
      expect(await events()).toEqual(allEvents.filter((key) => !taskEvents.test(key)));
      expect(await alerts()).toEqual(allAlerts.filter((type) => !taskAlerts.test(type)));
    });
  });

  it("the delivery log leaves out the other module", async () => {
    await start(async (query, a) => {
      await query("delete from public.message_log where entity_id = $1", [a.id]);
      for (const event of ["alert.raised", "task.assigned", "user.invited", "rule.R001"])
        await query("select app.log_message($1, $2, 'email', $3, 'sent')", [a.id, event, a.people.employee.id]);
      const log = async () => {
        const page = await asked<{ found: number; rows: { event: string }[] }>(
          query,
          a.people.owner,
          "public.deliveries_page(1)",
        );
        expect(page.found).toBe(page.rows.length);
        return page.rows.map(({ event }) => event).sort();
      };
      expect(await log()).toHaveLength(4);
      await buy(query, a, "work");
      expect(await log()).toEqual(["task.assigned", "user.invited"]);
      await buy(query, a, "monitoring");
      expect(await log()).toEqual(["alert.raised", "rule.R001", "user.invited"]);
    });
  });

  it("an email of the day tells of tasks alone, and leads to Work", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      await query("delete from public.alerts where entity_id = $1", [a.id]);
      await query("update public.users set reporting_manager_id = $1 where id = $2", [lead.id, employee.id]);
      await query("delete from app.digest_lines; delete from app.outbox");
      for (const type of ["late_login", "over_estimate"])
        await query("insert into public.alerts (entity_id, person_id, type, fired_at) values ($1, $2, $3, now())", [
          a.id,
          employee.id,
          type,
        ]);
      await buy(query, a, "work");
      await query("select app.send_digests(now() + interval '2 days')");
      const sent = await query<{ facts: { count: number; alerts: { type: string }[] }; link: string }>(
        "select facts, link from app.outbox where event = 'alerts_digest' and user_id = $1 and channel = 'email'",
        [lead.id],
      );
      expect(sent).toMatchObject([{ facts: { count: 1, alerts: [{ type: "over_estimate" }] }, link: "/work-home" }]);
    });
  });

  it("a person's own choices are about what they have", async () => {
    await start(async (query, a) => {
      const mine = () => asked<Row>(query, a.people.manager, "public.my_notifications()");
      expect(await mine()).toMatchObject({ may_have_summary: true });
      await buy(query, a, "work");
      expect(await mine()).toMatchObject({ may_have_summary: false });
      expect(await refused(query, a.people.manager, "public.notification_save('summary', true)")).toBe("forbidden");
    });
  });
});

describe("roles", () => {
  type Listed = { id: string; name: string; base: string; rights: string[]; can_have: string[] };
  const list = async (query: Query, person: Person) => asked<Listed[]>(query, person, "public.roles_list()");

  it("show the rights of the module that there is", async () => {
    await start(async (query, a) => {
      await buy(query, a, "work");
      const roles = await list(query, a.people.admin);
      expect(roles).toHaveLength(5);
      for (const { rights, can_have } of roles)
        expect([...rights, ...can_have].filter((right) => ofMonitoring.test(right) || ofBoth.test(right))).toEqual([]);
      expect(roles.find(({ base }) => base === "manager")!.rights).toContain("work.manage");
    });
  });

  it("are still given by an Admin, who holds their sleeping rights too", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await buy(query, a, "work");
      const roles = await list(query, admin);
      const manager = roles.find(({ base }) => base === "manager")!;
      type Given = { id: string; may_give: boolean }[];
      const mayGive = async () =>
        (await asked<Given>(query, admin, "public.roles_to_give()")).find(({ id }) => id === manager.id)!.may_give;
      expect(await mayGive()).toBe(true);
      expect(await refused(query, admin, "public.role_duplicate($1, 'Second manager')", [manager.id])).toBeUndefined();
      const [copy] = await query<{ id: string }>("select id from public.roles where name = 'Second manager'");
      const stored = async (id: string) =>
        (await query("select permission from public.role_permissions where role_id = $1 order by 1", [id])).map(
          (one) => one.permission,
        );
      expect(await stored(copy!.id)).toEqual(await stored(manager.id));

      // A sleeping right that the Admin doesn't hold would wake up when Monitoring is bought.
      await query(
        "insert into public.role_permissions (entity_id, role_id, permission) values ($1, $2, 'screenshots.view')",
        [a.id, manager.id],
      );
      expect(await mayGive()).toBe(false);
      expect(await refused(query, admin, "public.role_duplicate($1, 'Third manager')", [manager.id])).toBe("not_held");
      const typed = JSON.stringify({ role_id: manager.id });
      expect(
        await refused(query, admin, "public.user_update($1, public.user_details($1) || $2::jsonb)", [
          employee.id,
          typed,
        ]),
      ).toMatch(/not_held/);
    });
  });

  it("can't be given a right of a module that isn't there", async () => {
    await start(async (query, a) => {
      await buy(query, a, "work");
      const { owner, admin } = a.people;
      const manager = (await list(query, owner)).find(({ base }) => base === "manager")!.id;
      for (const person of [owner, admin])
        expect(await refused(query, person, "public.role_rights_save($1, '{alerts.view}', false)", [manager])).toBe(
          "not_held",
        );
      expect(
        await refused(query, admin, "public.role_rights_save($1, '{work.manage}', false)", [manager]),
      ).toBeUndefined();
    });
  });
});

describe("people", () => {
  it("who is picked says nothing of devices without Monitoring", async () => {
    await start(async (query, a) => {
      const all = `public.scope_preview('[{"side": "include", "kind": "all"}]')`;
      type Picked = { devices: number | null; people: { mode: string | null }[] };
      expect((await asked<Picked>(query, a.people.owner, all)).devices).toBeGreaterThan(0);
      await buy(query, a, "work");
      const { devices, people } = await asked<Picked>(query, a.people.owner, all);
      expect([devices, [...new Set(people.map(({ mode }) => mode))]]).toEqual([null, [null]]);
    });
  });

  it("someone with a Work login comes back without a seat when there is no Work", async () => {
    await start(async (query, a) => {
      const { owner, employee } = a.people;
      await query("update public.users set status = 'deactivated', has_work_login = true where id = $1", [employee.id]);
      await buy(query, a, "monitoring");
      expect(await refused(query, owner, "public.user_reactivate($1)", [employee.id])).toBeUndefined();
    });
  });
});

describe("what was made before", () => {
  it("the file of a report of the other module doesn't open, and the bell doesn't name it", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      await query("delete from public.notifications where entity_id = $1", [a.id]);
      const files: Record<string, string> = {};
      for (const report of ["attendance", "timesheets"]) {
        files[report] = randomUUID();
        await query(
          `insert into public.export_jobs (id, entity_id, asked_by, report, state, file_path, bytes, ready_at, ends_at, readers)
             values ($1, $2, $3, $4, 'ready', 'a/' || $4, 1, now(), now() + interval '1 day', array[$3::uuid])`,
          [files[report], a.id, owner.id, report],
        );
        await query(
          `insert into app.file_links (job_id, recipient_id, token_hash, ends_at)
             select $1, r.id, app.fingerprint($2), now() + interval '1 day' from public.email_recipients r where r.entity_id = $3 limit 1`,
          [files[report], `link-${report}`, a.id],
        );
        for (const event of ["report_ready", "report_failed"])
          await query(
            "insert into public.notifications (entity_id, person_id, event, facts, link) values ($1, $2, $3, jsonb_build_object('name', $4::text), '/rep-list')",
            [a.id, owner.id, event, report],
          );
      }
      const opened = async () => {
        const found: string[] = [];
        for (const [report, id] of Object.entries(files)) {
          if (await asked(query, owner, "public.export_open($1)", [id])) found.push(report);
          const [{ shared }] = (await query("select public.export_shared($1) as shared", [`link-${report}`])) as [Row];
          if (shared) found.push(`${report} by its link`);
        }
        type Bell = { waiting: number; notices: { facts: { name: string } }[] };
        const { waiting, notices } = await asked<Bell>(query, owner, "public.bell()");
        const read = await as(query, owner.signIn, () =>
          query("select facts ->> 'name' as name from public.notifications"),
        );
        return { found, waiting, named: notices.map(({ facts }) => facts.name), read: read.map(({ name }) => name) };
      };
      const one = (report: string) => ({
        found: [report, `${report} by its link`],
        waiting: 2,
        named: [report, report],
        read: [report, report],
      });
      await buy(query, a, "work");
      expect(await opened()).toEqual(one("timesheets"));
      await buy(query, a, "monitoring");
      expect(await opened()).toEqual(one("attendance"));
      await buy(query, a, "both");
      expect((await opened()).waiting).toBe(4);
    });
  });

  it("disputes about alerts of the other module wait unseen", async () => {
    await start(async (query, a) => {
      const { owner, employee } = a.people;
      await query("delete from public.alert_disputes where entity_id = $1", [a.id]);
      await query("delete from public.notifications where entity_id = $1", [a.id]);
      const [alert] = await query<{ id: string }>(
        "insert into public.alerts (entity_id, person_id, type, fired_at) values ($1, $2, 'over_estimate', now()) returning id",
        [a.id, employee.id],
      );
      expect(await refused(query, employee, "public.dispute_open($1, 'Not so')", [alert!.id])).toBeUndefined();
      const [dispute] = await query<{ id: string }>("select id from public.alert_disputes where entity_id = $1", [
        a.id,
      ]);
      type Page = { counts: { disputes: number } };
      const waiting = async () =>
        (await asked<Page>(query, owner, "public.alerts_page('disputes', 1)")).counts.disputes;
      const told = async () => (await asked<{ waiting: number }>(query, owner, "public.bell()")).waiting;
      expect(await waiting()).toBe(1);
      const before = await told();
      await buy(query, a, "monitoring");
      expect(await waiting()).toBe(0);
      expect(await told()).toBe(before === 0 ? 0 : before - 1);
      expect(await refused(query, owner, "public.dispute_decide($1, true)", [dispute!.id])).toBe("not_found");
      await buy(query, a, "both");
      expect(await waiting()).toBe(1);
    });
  });

  it("the raw lists of messages leave out the other module", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      for (const table of ["message_log", "message_templates", "notification_settings"])
        await query(`delete from public.${table} where entity_id = $1`, [a.id]);
      for (const event of ["alert.raised", "task.assigned", "rule.RL-01"]) {
        await query(
          "insert into public.message_log (entity_id, event, channel, sent_to, result) values ($1, $2, 'email', 'a@b.test', 'sent')",
          [a.id, event],
        );
        await query(
          "insert into public.message_templates (entity_id, event, channel, title, body) values ($1, $2, 'email', 'T', 'B')",
          [a.id, event],
        );
        await query(
          "insert into public.notification_settings (entity_id, event, channel, is_on) values ($1, $2, 'email', false)",
          [a.id, event],
        );
      }
      const read = async () => {
        const lists: string[][] = [];
        for (const table of ["message_log", "message_templates", "notification_settings"])
          lists.push(
            (await as(query, owner.signIn, () => query(`select event from public.${table} order by event`))).map(
              ({ event }) => event as string,
            ),
          );
        return lists;
      };
      await buy(query, a, "work");
      expect(await read()).toEqual(Array(3).fill(["task.assigned"]));
      await buy(query, a, "monitoring");
      expect(await read()).toEqual(Array(3).fill(["alert.raised", "rule.RL-01"]));
    });
  });

  it("schedules that sleep don't count towards the 20", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      await query("delete from public.report_schedules where entity_id = $1", [a.id]);
      await query(
        `insert into public.report_schedules (id, entity_id, owner_id, report, format, repeats, next_at)
           select gen_random_uuid(), $1, $2, 'attendance', 'pdf', 'daily', now() + interval '1 day' from generate_series(1, 20)`,
        [a.id, owner.id],
      );
      const save = () =>
        refused(query, owner, "public.schedule_save(gen_random_uuid(), 'timesheets', 'weekly', 'pdf', $1)", [
          JSON.stringify([{ person: owner.id }]),
        ]);
      expect(await save()).toBe("too_many");
      await buy(query, a, "work");
      expect(await save()).not.toBe("too_many");
    });
  });
});

describe("the person's own alerts and the assistant", () => {
  it("someone's own alerts leave out the other module's", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await query("delete from public.alert_disputes where entity_id = $1", [a.id]);
      await query("delete from public.alerts where entity_id = $1", [a.id]);
      const raised = await query<{ id: string }>(
        "insert into public.alerts (entity_id, person_id, type, fired_at) select $1, $2, unnest($3::text[]), now() returning id",
        [a.id, employee.id, ["late_login", "over_estimate"]],
      );
      const [late, over] = raised.map(({ id }) => id);
      type Mine = { found: number; alerts: { id: string }[] };
      const mine = () => asked<Mine>(query, employee, "public.my_alerts(1)");
      const counted = async () => (await asked<{ mine: number }>(query, employee, "public.alert_counts()")).mine;
      expect([(await mine()).found, await counted()]).toEqual([2, 2]);
      await buy(query, a, "monitoring");
      expect((await mine()).alerts.map(({ id }) => id)).toEqual([late]);
      expect(await counted()).toBe(1);
      expect(await refused(query, employee, "public.dispute_open($1, 'Not so')", [over])).toBe("not_found");
    });
  });

  it("the website knows the module of each report as the database does", async () => {
    await start(async (query) => {
      const rows = await query("select r as name, app.report_modules(r) as modules from unnest($1::text[]) r", [
        reportNames,
      ]);
      expect(Object.fromEntries(rows.map(({ name, modules }) => [name, modules]))).toEqual(reportModules);
    });
  });
});

describe("settings", () => {
  const save = (query: Query, person: Person, changes: Row) =>
    refused(query, person, "public.defaults_save($1)", [JSON.stringify(changes)]);

  it("take a change of the module that there is, and refuse one of the other", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      const [monitoring, work, both, general] = [
        { idle_after: 9, discard_idle: true, rounding: 5, private_limit: 90 },
        { timer_safety: 9, self_report: true, day_report: true },
        { timer_pause: false, check_on: false, check_long: 40, check_short: 9 },
        { reporting_chain: "direct" },
      ];
      const each = (boxes: Row) => Object.entries(boxes).map(([box, value]) => ({ [box]: value }));
      await buy(query, a, "work");
      for (const change of [...each(monitoring), ...each(both)])
        expect(await save(query, owner, change)).toBe(`invalid: ${Object.keys(change)[0]}`);
      for (const change of [...each(work), ...each(general)]) expect(await save(query, owner, change)).toBeUndefined();
      await buy(query, a, "monitoring");
      for (const change of [...each(work), ...each(both)])
        expect(await save(query, owner, change)).toBe(`invalid: ${Object.keys(change)[0]}`);
      for (const change of each(monitoring)) expect(await save(query, owner, change)).toBeUndefined();
      await buy(query, a, "both");
      for (const change of each(both)) expect(await save(query, owner, change)).toBeUndefined();
    });
  });

  it("alert rules are about the alerts that there are", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      type Page = { rules: { type: string }[] };
      const types = async () =>
        (await asked<Page>(query, owner, "public.alert_rules_page()")).rules.map(({ type }) => type);
      expect(await types()).toEqual(expect.arrayContaining(["over_estimate", "over_budget"]));
      await buy(query, a, "monitoring");
      expect(await types()).not.toContain("over_estimate");
      expect(await types()).not.toContain("over_budget");
      expect(await refused(query, owner, "public.alert_rule_switch('over_budget', false)")).toBe("not_found");
      expect(await refused(query, owner, `public.alert_rule_save('over_estimate', '{"limit": 20}')`)).toBe("not_found");
      expect(await refused(query, owner, "public.alert_rule_switch('long_idle', false)")).toBeUndefined();
    });
  });

  it("a target of hours leaves the one about tasks as it was, which nobody sees without Work", async () => {
    await start(async (query, a) => {
      const { owner, employee } = a.people;
      const save = (hours: string, tasks: string) =>
        refused(query, owner, "public.target_save($1)", [
          JSON.stringify({ for: "person", who: employee.id, worked: hours, productive: "", tasks }),
        ]);
      type Page = { goals_found: number; now: Row[]; choices: { role: Row[] } };
      const page = () => asked<Page>(query, owner, "public.targets_page()");
      const goal = "12 tasks a month";
      const [title] = await query("update public.users set title = 'Packer' where id = $1 returning title", [
        employee.id,
      ]).then((rows) => rows.map((row) => row.title as string));
      expect(await save("40", goal)).toBeUndefined();
      const now = (list: Page) => list.now.find(({ who }) => who === employee.id);
      expect(now(await page())).toMatchObject({ worked_hours: 40, tasks: goal });
      expect((await page()).goals_found).toBeGreaterThan(0);
      await buy(query, a, "monitoring");
      const without = await page();
      expect([without.goals_found, now(without)!.tasks, without.choices.role]).toEqual([0, null, []]);
      expect(await save("38", "9 tasks a month")).toBe("invalid: tasks");
      expect(
        await refused(query, owner, "public.target_save($1)", [
          JSON.stringify({ for: "role", who: title, worked: "", productive: "", tasks: "" }),
        ]),
      ).toBe("invalid: for");
      expect(await save("38", "")).toBeUndefined();
      await buy(query, a, "both");
      expect(now(await page())).toMatchObject({ worked_hours: 38, tasks: goal });
    });
  });

  it("a report asks for no project or task without Work", async () => {
    await start(async (query, a) => {
      type Choices = { projects: Row[]; tasks: Row[] };
      const choices = () => asked<Choices>(query, a.people.owner, "public.report_choices()");
      expect((await choices()).projects.length).toBeGreaterThan(0);
      await buy(query, a, "monitoring");
      expect(await choices()).toMatchObject({ projects: [], tasks: [] });
    });
  });

  it("support is let in to media only where there is Monitoring, and shut out anywhere", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      expect(await refused(query, owner, "public.support_access_open()")).toBeUndefined();
      await buy(query, a, "work");
      expect(await refused(query, owner, "public.support_access_close()")).toBeUndefined();
      expect(await refused(query, owner, "public.support_access_open()")).toBe("forbidden");
    });
  });

  it("the first-login checklist has no step about devices without Monitoring", async () => {
    await start(async (query, a) => {
      const steps = async () => Object.keys(await asked<Row>(query, a.people.owner, "public.checklist()")).sort();
      await buy(query, a, "work");
      expect(await steps()).toEqual(["areas", "locations", "teams", "users"]);
      expect(await refused(query, a.people.owner, "public.checklist_tick('program')")).toBe("invalid");
      await buy(query, a, "monitoring");
      expect(await steps()).toEqual(["areas", "locations", "profile", "program", "teams", "users"]);
    });
  });

  it("imports, places and search are about what there is", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;

      type Place = { devices: number };
      type Found = Record<"people" | "devices" | "tasks", { found: number } | null>;
      const look = async () => ({
        kinds: await asked<string[]>(query, owner, "public.import_choices()"),
        devices: (await asked<Place[]>(query, owner, "public.places_list()")).reduce(
          (sum, { devices }) => sum + Number(devices),
          0,
        ),
        found: await asked<Found>(query, owner, "public.search_all('t')"),
      });
      await buy(query, a, "work");
      expect(await look()).toMatchObject({
        kinds: ["users", "tasks"],
        devices: 0,
        found: { devices: null, tasks: { found: 1 } },
      });
      await buy(query, a, "monitoring");
      expect(await look()).toMatchObject({
        kinds: ["users", "devices", "apps"],
        devices: 2,
        found: { devices: { found: 3 }, tasks: null },
      });
    });
  });
});

describe("time that both modules know about", () => {
  it("a timesheet counts task time alone without Monitoring", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      const monday = `(date_trunc('week', now() at time zone 'Asia/Kolkata'))::date`;
      type Sheet = { with_activity: boolean };
      const sheet = () => asked<Sheet>(query, employee, `public.timesheet_page(${monday})`);
      expect((await sheet()).with_activity).toBe(true);
      await buy(query, a, "work");
      expect((await sheet()).with_activity).toBe(false);
      expect(await asked<Row>(query, employee, "public.work_menu()")).toMatchObject({ untagged: false, flags: null });
    });
  });

  it("the check of tasks against activity rests while one of them is missing", async () => {
    await start(async (query, a) => {
      const checked = async () =>
        (await query("select app.is_checked(u) as is from public.users u where u.id = $1", [a.people.employee.id]))[0]!
          .is;
      expect(await checked()).toBe(true);
      for (const plan of ["work", "monitoring"] as const) {
        await buy(query, a, plan);
        expect(await checked()).toBe(false);
      }
    });
  });

  it("an old alert about a task or a budget isn't shown without Work", async () => {
    await start(async (query, a) => {
      const { owner, employee } = a.people;
      await query("delete from public.alerts where entity_id = $1", [a.id]);
      const [alert] = await query<{ id: string }>(
        "insert into public.alerts (entity_id, person_id, type, fired_at) values ($1, $2, 'over_estimate', now()) returning id",
        [a.id, employee.id],
      );
      type Page = { counts: Row; alerts: Row[]; open: Row | null };
      const page = () => asked<Page>(query, owner, "public.alerts_page('all', 1, $1)", [alert!.id]);
      expect(await page()).toMatchObject({ counts: { all: 1 }, open: { type: "over_estimate" } });
      await buy(query, a, "monitoring");
      expect(await page()).toMatchObject({ counts: { all: 0 }, alerts: [], open: null });
      expect(await asked(query, owner, "public.alert_counts()")).toMatchObject({ new: 0 });
      expect(
        await as(query, owner.signIn, () => query("select from public.alerts where id = $1", [alert!.id])),
      ).toEqual([]);
    });
  });
});
