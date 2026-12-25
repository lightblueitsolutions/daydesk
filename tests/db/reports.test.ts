import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { asServer, call, createPool, refusal, type Query, type Row } from "./client";
import { asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";
import { at, dayFromNow, timed, yesterday } from "./worked";

const pool = createPool();
afterAll(() => pool.end());
/** Two customers without anything that happened, but what the test adds. */
const start: ReturnType<typeof withTwoCustomers> = (work) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await query(`delete from public.targets; delete from public.daily_summaries; delete from public.task_checks;
      delete from public.timer_segments; delete from public.timer_entries; delete from public.alerts;
      delete from public.print_pages; delete from public.print_jobs; delete from public.usb_events; delete from public.scan_events;
      delete from public.live_view_sessions; delete from public.timesheet_lines; delete from public.timesheets;
      delete from public.budgets; delete from public.rates; delete from public.export_jobs`);
    await work(query, a, b);
  });

type Report = {
  found: number;
  large: boolean;
  from: string;
  to: string;
  has_target?: boolean;
  knows_rates?: boolean;
  rows: Row[];
};
const report = (query: Query, person: Person, name: string, filters: Row = {}, page = 1, size = 50) =>
  asked<Report>(query, person, "public.report_run($1, $2, $3, $4)", [name, filters, page, size]);
const rows = async (query: Query, person: Person, name: string, filters: Row = {}) =>
  (await report(query, person, name, filters)).rows;
const no = (query: Query, person: Person, name: string, filters: Row = {}) =>
  refused(query, person, "public.report_run($1, $2)", [name, filters]);
const reportsOf = async (query: Query, person: Person) =>
  (await asked<{ reports: string[] }>(query, person, "public.report_choices()")).reports;
const numberOf = async (query: Query, person: Person) =>
  (await query<{ user_number: string }>("select user_number from public.users where id = $1", [person.id]))[0]!
    .user_number;

const all18 = [
  "attendance",
  "worked",
  "productivity",
  "apps",
  "input",
  "alerts",
  "tasktime",
  "recon",
  "timesheets",
  "estimates",
  "budgets",
  "targets",
  "completion",
  "prints",
  "usb",
  "live",
  "private",
  "devices",
];

/** A day of someone. The rest of the time worked is neutral. */
async function day(query: Query, a: Customer, who: Person, more: Row = {}) {
  const { on = yesterday, worked = 480, productive = 300, ...given } = more;
  const known: Row = {
    entity_id: a.id,
    person_id: who.id,
    day: on,
    state: "complete",
    first_at: at("09:00", on as string),
    last_at: at("18:00", on as string),
    worked_min: worked,
    productive_min: productive,
    neutral_min: Number(worked) - Number(productive),
    ...given,
  };
  const names = Object.keys(known);
  await query(
    `insert into public.daily_summaries (${names.join(", ")}) values (${names.map((_, place) => `$${place + 1}`).join(", ")})`,
    Object.values(known),
  );
}
const noData = { state: "no_data", first_at: null, last_at: null, worked: 0, productive: 0 };

/** Something of a device, where the device stands: the employee's own, or the shared one in Stores. */
const happened = (query: Query, a: Customer, table: string, own: Row, more: Row = {}) => {
  const known: Row = {
    entity_id: a.id,
    device_id: a.devices.employee,
    person_id: a.people.employee.id,
    location_id: a.locations.head,
    area_id: a.areas.stores,
    ...own,
    ...more,
  };
  const names = Object.keys(known);
  return query(
    `insert into public.${table} (${names.join(", ")}) values (${names.map((_, place) => `$${place + 1}`).join(", ")})`,
    Object.values(known),
  );
};
const printed = (query: Query, a: Customer, more: Row = {}) =>
  happened(
    query,
    a,
    "print_jobs",
    {
      sent_id: randomUUID(),
      printed_at: at("10:00"),
      document: "Price list",
      printer: "Office",
      pages: 3,
      copies: 2,
      is_colour: false,
      has_images: false,
    },
    more,
  );
const onShared = (a: Customer) => ({ device_id: a.devices.stores, person_id: null });

describe("which reports someone has", () => {
  it("are those about what their role can see", async () => {
    await start(async (query, a) => {
      const { owner, admin, lead, auditor, employee } = a.people;
      expect(await reportsOf(query, owner)).toEqual(all18);
      expect(await reportsOf(query, admin)).toEqual(all18);
      expect(await reportsOf(query, lead)).toEqual(all18.filter((name) => name !== "live"));
      expect(await reportsOf(query, auditor)).toEqual(all18.filter((name) => name !== "live"));
      expect(await refused(query, employee, "public.report_choices()")).toBe("forbidden");
      expect(await no(query, employee, "attendance")).toBe("forbidden");
      expect(await no(query, lead, "live")).toBe("forbidden");
      expect(await no(query, admin, "nothing")).toBe("forbidden");
    });
  });

  it("leave out those of Work for someone without a Work login", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      await query("update public.users set has_work_login = false where id = $1", [admin.id]);
      const work = ["tasktime", "recon", "timesheets", "estimates", "budgets"];
      expect(await reportsOf(query, admin)).toEqual(all18.filter((name) => !work.includes(name)));
      expect(await no(query, admin, "tasktime")).toBe("forbidden");
    });
  });

  it("all run for each role, on the demo company too", async () => {
    await start(async (query, a) => {
      for (const person of [a.people.admin, a.people.lead, a.people.auditor])
        for (const name of await reportsOf(query, person))
          expect((await report(query, person, name)).found, name).toBeGreaterThanOrEqual(0);
      await query(`with made as (insert into auth.users (id, email) select gen_random_uuid(), gen_random_uuid() || '@sign-in.example'
          from public.user_logins where auth_user_id is null returning id), numbered as (select id, row_number() over () as n from made)
        update public.user_logins l set auth_user_id = m.id from numbered m, (select user_id, row_number() over () as n
          from public.user_logins where auth_user_id is null) w where w.user_id = l.user_id and w.n = m.n`);
      const demo = await query<Person>(
        `select u.id, l.auth_user_id as "signIn" from public.users u join public.user_logins l on l.user_id = u.id
         join public.roles r on r.id = u.role_id join public.entities e on e.id = u.entity_id
         where e.is_demo and r.base in ('super_admin', 'manager') and u.status = 'active' order by r.base desc limit 2`,
      );
      expect(demo).toHaveLength(2);
      for (const person of demo) {
        await query("insert into auth.sessions (id, user_id) values ($1, $1) on conflict do nothing", [person.signIn]);
        await query(
          `insert into public.sessions (entity_id, user_id, auth_session_id, second_step_at, second_step_method)
           select entity_id, id, $2, now(), 'app' from public.users where id = $1`,
          [person.id, person.signIn],
        );
        for (const name of await reportsOf(query, person)) {
          const { found, rows: lines } = await report(query, person, name, { from: "2026-12-15", to: "2026-12-21" });
          expect(lines, name).toHaveLength(Math.min(found, 50));
        }
      }
    });
  });
});

describe("the filters", () => {
  /** The employee and the outsider had a day each, and the employee a timer on Desk's task. */
  const twoDays = async (query: Query, a: Customer) => {
    await day(query, a, a.people.employee);
    await day(query, a, a.people.outsider);
    await day(query, a, a.people.lead, { on: dayFromNow(-20) });
    await timed(query, a, "10:00", "w60");
  };
  const who = async (query: Query, person: Person, filters: Row, name = "productivity") =>
    (await rows(query, person, name, filters)).map((row) => row.person);

  it("let through one person, a team, a location, an Area, a project, a task and some days", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await twoDays(query, a);
      const [mine, both] = [["employee Test"], ["employee Test", "outsider Test"]];
      expect(await who(query, admin, {})).toEqual(both);
      expect(await who(query, admin, { person: await numberOf(query, employee) })).toEqual(mine);
      expect(await who(query, admin, { team: a.teams.desk })).toEqual(mine);
      expect(await who(query, admin, { location: a.locations.branch })).toEqual(["outsider Test"]);
      expect(await who(query, admin, { area: a.areas.stores })).toEqual(mine);
      expect(await who(query, admin, { project: "P001" })).toEqual(mine);
      expect(await who(query, admin, { project: "P002" })).toEqual([]);
      expect(await who(query, admin, { task: "P001-TSK-001" })).toEqual(mine);
      expect(await who(query, admin, { from: dayFromNow(-21), to: dayFromNow(-19) })).toEqual(["lead Test"]);
      expect(await who(query, admin, { from: dayFromNow(-21), to: yesterday })).toHaveLength(3);
      // All of them at once.
      const everything = { team: a.teams.desk, location: a.locations.head, area: a.areas.stores, project: "P001" };
      expect(await who(query, admin, { ...everything, from: yesterday, to: yesterday })).toEqual(mine);
      expect(await who(query, admin, { ...everything, location: a.locations.branch })).toEqual([]);
    });
  });

  it("come back with their names, and each person with their title", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await twoDays(query, a);
      await query("update public.users set title = 'Stores Lead' where id = $1", [employee.id]);
      type Named = { chosen: Row; rows: Row[] };
      const seen = async (filters: Row) => (await report(query, admin, "worked", filters)) as unknown as Named;
      expect((await seen({})).chosen).toEqual({});
      const answer = await seen({
        person: await numberOf(query, employee),
        team: a.teams.desk,
        location: a.locations.head,
        area: a.areas.stores,
        project: "P001",
        task: "P001-TSK-001",
      });
      expect(Object.keys(answer.chosen).sort()).toEqual(["area", "location", "person", "project", "task", "team"]);
      expect(answer.chosen).toMatchObject({ person: "employee Test", project: expect.stringMatching(/^P001 ./) });
      expect(answer.rows[0]).toMatchObject({ person: "employee Test", title: "Stores Lead" });
    });
  });

  it("go by where something happened for what happened at a device, and leave out what is nobody's with a person", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await timed(query, a, "10:00", "w60");
      await printed(query, a, { document: "In stores" });
      await printed(query, a, { document: "In sales", area_id: a.areas.sales });
      await printed(query, a, { document: "On the shared one", ...onShared(a) });
      const names = async (filters: Row) =>
        (await rows(query, admin, "prints", filters)).map((row) => row.document).sort();
      expect(await names({})).toEqual(["In sales", "In stores", "On the shared one"]);
      expect(await names({ area: a.areas.sales })).toEqual(["In sales"]);
      expect(await names({ area: a.areas.stores })).toEqual(["In stores", "On the shared one"]);
      expect(await names({ person: await numberOf(query, employee) })).toEqual(["In sales", "In stores"]);
      expect(await names({ team: a.teams.desk })).toEqual(["In sales", "In stores"]);
      expect(await names({ project: "P001" })).toEqual(["In sales", "In stores"]);
      expect(await names({ location: a.locations.branch })).toEqual([]);
    });
  });

  it("start with the 7 days up to yesterday, and refuse what can't be", async () => {
    await start(async (query, a, b) => {
      const { admin, lead, outsider } = a.people;
      expect(await report(query, admin, "attendance")).toMatchObject({ from: dayFromNow(-7), to: yesterday });
      expect(await no(query, admin, "attendance", { from: yesterday, to: dayFromNow(-3) })).toBe("invalid: to");
      expect(await no(query, admin, "attendance", { to: dayFromNow(9) })).toBe("invalid: to");
      expect(await no(query, admin, "attendance", { from: dayFromNow(-400) })).toBe("invalid: from");
      expect(await no(query, admin, "attendance", { from: "soon" })).toBe("invalid: from");
      expect(await no(query, admin, "attendance", { team: b.teams.desk })).toBe("invalid: team");
      expect(await no(query, admin, "attendance", { location: b.locations.head })).toBe("invalid: location");
      expect(await no(query, admin, "attendance", { area: "x" })).toBe("invalid: area");
      expect(await no(query, admin, "attendance", { person: await numberOf(query, b.people.employee) })).toBe(
        "invalid: person",
      );
      // Someone out of view, and a project that isn't theirs to see, answer like ones that don't exist.
      expect(await no(query, lead, "attendance", { person: await numberOf(query, outsider) })).toBe("invalid: person");
      expect(await no(query, a.people.manager, "attendance", { project: "P999" })).toBe("invalid: project");
      expect(await no(query, admin, "attendance", { project: "P002", task: "P001-TSK-001" })).toBe("invalid: task");
    });
  });

  it("take a team, a location or an Area only from someone who sees anybody there", async () => {
    await start(async (query, a) => {
      const { admin, lead, outsider } = a.people;
      const [far] = await query<{ id: string }>(
        "insert into public.teams (entity_id, name, manager_id) values ($1, 'Far', $2) returning id",
        [a.id, outsider.id],
      );
      const chosen: Row[] = [{ team: far!.id }, { location: a.locations.branch }, { area: a.areas.branchSales }];
      for (const filters of chosen) {
        expect(await no(query, admin, "attendance", filters)).toBeUndefined();
        expect(await no(query, lead, "attendance", filters)).toBe(`invalid: ${Object.keys(filters)[0]}`);
      }
      for (const filters of [{ team: a.teams.desk }, { location: a.locations.head }, { area: a.areas.stores }])
        expect(await no(query, lead, "attendance", filters)).toBeUndefined();
    });
  });

  it("hold for every report: nobody but the one who is chosen", async () => {
    await start(async (query, a) => {
      const { admin, employee, outsider } = a.people;
      const [tally] = await query<{ id: number }>(
        "insert into app.apps_seen (entity_id, kind, name, is_used) values ($1, 'app', 'Tally', false) returning id",
        [a.id],
      );
      for (const who of [employee, outsider]) {
        await day(query, a, who, { apps: [tally!.id], app_min: [who === employee ? 300 : 100] });
        const timer = await timed(query, a, "10:00", "w60", { who });
        await query(
          `insert into public.task_checks (entity_id, timer_entry_id, task_id, person_id, day, app_or_site, minutes, tier, state)
           values ($1, $2, $3, $4, $5, 'Solitaire', 5, 'not_allowed', 'open')`,
          [a.id, timer, a.task, who.id, yesterday],
        );
        await asked(query, admin, "public.target_save($1)", [{ for: "person", who: who.id, tasks: "2 tasks a month" }]);
        await happened(query, a, "live_view_sessions", {
          ...{ person_id: who.id, viewer_id: a.people.owner.id, kind: "video" },
          ...{ started_at: at("10:00"), ends_at: at("10:05"), ended_at: at("10:02"), end_reason: "viewer" },
        });
      }
      const person = await numberOf(query, employee);
      const names = async (name: string, filters: Row) =>
        (await rows(query, admin, name, filters)).map((row) => row.person ?? row.who);
      for (const name of ["completion", "recon", "live"]) {
        expect([...(await names(name, {}))].sort(), name).toEqual(["employee Test", "outsider Test"]);
        expect(await names(name, { person }), name).toEqual(["employee Test"]);
        expect(await names(name, { team: a.teams.desk }), name).toEqual(["employee Test"]);
      }
      for (const name of ["devices", "timesheets", "worked", "input", "productivity", "tasktime"])
        expect(new Set(await names(name, { person })), name).toEqual(new Set(["employee Test"]));
      expect(await rows(query, admin, "apps", { person })).toMatchObject([{ name: "Tally", people: 1, minutes: 300 }]);
      expect(await names("recon", { project: "P002" })).toEqual([]);
    });
  });

  it("offer only what the reader sees", async () => {
    await start(async (query, a) => {
      type Choices = Record<"people" | "teams" | "places" | "projects" | "tasks", { id: string; name: string }[]>;
      const choices = (person: Person, project?: string) =>
        asked<Choices>(query, person, "public.report_choices($1)", [project ?? null]);
      const forLead = await choices(a.people.lead, "P001");
      expect(forLead.people.map(({ name }) => name)).toEqual(["employee Test", "lead Test"]);
      expect(forLead.tasks).toEqual([{ id: "P001-TSK-001", name: "Count the boxes" }]);
      const forAdmin = await choices(a.people.admin);
      expect(forAdmin.people).toHaveLength(7);
      expect(forAdmin.projects.map(({ id }) => id)).toEqual(["P001", "P002"]);
      expect(forAdmin.tasks).toEqual([]);
      expect(forAdmin.places).toHaveLength(2);
    });
  });
});

describe("what a report shows", () => {
  it("attendance: a row for each person, never zero for a device that was offline", async () => {
    await start(async (query, a) => {
      const { admin, employee, outsider } = a.people;
      await day(query, a, employee);
      await day(query, a, employee, { on: dayFromNow(-2), worked: 420, productive: 210 });
      await day(query, a, outsider, noData);
      const lines = await rows(query, admin, "attendance");
      expect(lines).toHaveLength(7);
      expect(lines.find((line) => line.person === "employee Test")).toMatchObject({
        location: "Head",
        days: 2,
        silent: 0,
        worked: 900,
        productive: 510,
      });
      expect(lines.find((line) => line.person === "outsider Test")).toMatchObject({
        days: 0,
        silent: 1,
        worked: null,
        productive: null,
      });
    });
  });

  it("attendance of one person: each day with its first and last activity, late and missing", async () => {
    await start(async (query, a) => {
      const { admin, employee, outsider } = a.people;
      const person = await numberOf(query, employee);
      await day(query, a, employee, { is_late: true, shift_from: at("08:00"), shift_to: at("17:00") });
      await day(query, a, employee, { on: dayFromNow(-2), ...noData });
      // Others worked on the third day, and nobody on the fourth.
      await day(query, a, outsider, { on: dayFromNow(-3) });
      const lines = await rows(query, admin, "attendance", { person });
      expect(lines.map((line) => [line.day, line.status])).toEqual([
        [yesterday, "late"],
        [dayFromNow(-2), "no_data"],
        [dayFromNow(-3), "missing"],
      ]);
      expect(lines[0]).toMatchObject({ worked: 480, productive: 300, zone: "Asia/Kolkata" });
      expect(lines[1]).toMatchObject({ worked: null, first: null });
    });
  });

  it("a column for the target only when there is one", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await day(query, a, employee);
      for (const name of ["attendance", "productivity"])
        expect(await report(query, admin, name), name).toMatchObject({ has_target: false });
      await asked(query, admin, "public.target_save($1)", [
        { for: "person", who: employee.id, worked: "42", productive: "35" },
      ]);
      const attendance = await report(query, admin, "attendance");
      expect(attendance.has_target).toBe(true);
      expect(attendance.rows.find((line) => line.person === "employee Test")).toMatchObject({ target: 2520 });
      expect(attendance.rows.find((line) => line.person === "outsider Test")).toMatchObject({ target: null });
      // Two days expect two sevenths of a week.
      expect(await rows(query, admin, "productivity", { from: dayFromNow(-2) })).toMatchObject([{ target: 600 }]);
      // Nobody with a target is in this one.
      expect(await report(query, admin, "attendance", { location: a.locations.branch })).toMatchObject({
        has_target: false,
      });
    });
  });

  it("worked and idle time: a row for each day of each person", async () => {
    await start(async (query, a) => {
      const { admin, employee, outsider } = a.people;
      await day(query, a, employee, { idle_min: 30, break_min: 20 });
      await day(query, a, employee, { on: dayFromNow(-2), idle_min: 5, idle_discarded: true });
      await day(query, a, outsider, noData);
      expect(await rows(query, admin, "worked")).toMatchObject([
        { person: "employee Test", day: yesterday, worked: 480, idle: 30, break: 20, silent: false },
        { person: "outsider Test", day: yesterday, silent: true },
        { person: "employee Test", day: dayFromNow(-2), worked: 480, idle: null },
      ]);
    });
  });

  it("apps, typing and private time", async () => {
    await start(async (query, a) => {
      const { admin, employee, outsider } = a.people;
      const [tally, site] = await query<{ id: number }>(
        `insert into app.apps_seen (entity_id, kind, name, is_used) values ($1, 'app', 'Tally', false), ($1, 'site', 'example.com', false) returning id`,
        [a.id],
      );
      await day(query, a, employee, {
        apps: [tally!.id, site!.id],
        app_min: [300, 100],
        keys: 5000,
        typing_keys: 4000,
        typing_min: 20,
        clicks: 300,
        mouse_min: 60,
        private_min: 75,
      });
      await day(query, a, outsider, { apps: [tally!.id], app_min: [100] });
      expect(await rows(query, admin, "apps")).toEqual([
        { name: "Tally", kind: "app", people: 2, minutes: 400, share: 80 },
        { name: "example.com", kind: "site", people: 1, minutes: 100, share: 20 },
      ]);
      expect(await rows(query, admin, "input", { team: a.teams.desk })).toMatchObject([
        { person: "employee Test", keys: 5000, typing_keys: 4000, typing: 20, clicks: 300, mouse: 60 },
      ]);
      expect(await rows(query, admin, "private")).toMatchObject([
        { person: "employee Test", day: yesterday, private: 75, limit: 60 },
      ]);
    });
  });

  it("time on tasks, and what it says beside the estimates", async () => {
    await start(async (query, a) => {
      const { admin, lead, employee } = a.people;
      await query("update public.tasks set estimate_min = 60 where id = $1", [a.task]);
      await timed(query, a, "10:00", "w40 p10 w20");
      await timed(query, a, "10:00", "w30", { day: dayFromNow(-20) });
      await timed(query, a, "11:00", "w15", { who: lead });
      expect(await rows(query, admin, "tasktime")).toEqual([
        {
          task: "P001-TSK-001",
          title: "Count the boxes",
          project: "P001 work",
          person: "employee Test",
          estimate: 60,
          tracked: 60,
        },
        expect.objectContaining({ person: "lead Test", tracked: 15 }),
      ]);
      expect(await rows(query, admin, "tasktime", { person: await numberOf(query, employee) })).toHaveLength(1);
      // An estimate is for the whole task, so all of its time counts.
      expect(await rows(query, admin, "estimates")).toMatchObject([
        { task: "P001-TSK-001", person: "employee Test", estimate: 60, tracked: 105 },
      ]);
      expect(await rows(query, admin, "estimates", { from: dayFromNow(-5), to: dayFromNow(-4) })).toEqual([]);
    });
  });

  it("what the task check found, never to the person it is about", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const mine = await timed(query, a, "10:00", "w60");
      const leads = await timed(query, a, "12:00", "w60", { who: lead });
      for (const [timer, who] of [
        [mine, a.people.employee],
        [leads, lead],
      ] as const)
        await query(
          `insert into public.task_checks (entity_id, timer_entry_id, task_id, person_id, day, app_or_site, minutes, tier, state)
           values ($1, $2, $3, $4, $5, 'Solitaire', 5, 'not_allowed', 'open')`,
          [a.id, timer, a.task, who.id, yesterday],
        );
      expect(await rows(query, lead, "recon")).toMatchObject([
        { person: "employee Test", app: "Solitaire", minutes: 5, tier: "not_allowed", state: "open", day: yesterday },
      ]);
      expect(await rows(query, admin, "recon")).toHaveLength(2);
      await query("update public.timer_entries set stop_reason = 'safety', safety_hours = 8 where id = $1", [mine]);
      expect(await rows(query, lead, "recon")).toHaveLength(2);
    });
  });

  it("timesheets with their status and hours, week by week", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await query("update public.users set reporting_manager_id = $1 where id = $2", [a.people.lead.id, employee.id]);
      await timed(query, a, "10:00", "w90");
      const lines = await rows(query, admin, "timesheets", {
        person: await numberOf(query, employee),
        from: yesterday,
      });
      expect(lines).toMatchObject([{ person: "employee Test", minutes: 90, state: "draft", approver: "lead Test" }]);
      expect((lines[0] as { week: string }).week <= yesterday).toBe(true);
    });
  });

  it("budgets without a word about money for those who don't read rates", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      await asked(query, admin, "public.rate_save($1, $2, true)", [
        randomUUID(),
        { level: "person", target: a.people.employee.id, amount: "600", currency: "INR", starts_on: "2026-01-01" },
      ]);
      await asked(query, admin, "public.budget_save($1, '10', '500')", [a.projects.desk]);
      await timed(query, a, "10:00", "w60");
      const seen = await report(query, admin, "budgets");
      expect(seen).toMatchObject({ knows_rates: true, found: 1 });
      expect(seen.rows).toMatchObject([
        { project: "P001", used_min: 60, period_min: 60, budget_min: 600, used_amount: 600, is_over: true },
      ]);
      const [line] = await rows(query, lead, "budgets");
      expect(line).toMatchObject({ used_min: 60, budget_min: 600, is_over: false });
      expect(line).not.toHaveProperty("used_amount");
      expect(line).not.toHaveProperty("unpriced_min");
      expect(await rows(query, admin, "budgets", { location: a.locations.branch })).toEqual([]);
      expect(await rows(query, admin, "budgets", { location: a.locations.head })).toHaveLength(1);
    });
  });

  it("alerts by type, person and place, without one that says that money ran out", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const alert = (more: Row) => {
        const known: Row = { entity_id: a.id, type: "tamper", fired_at: at("10:00"), ...more };
        const names = Object.keys(known);
        return query(
          `insert into public.alerts (${names.join(", ")}) values (${names.map((_, place) => `$${place + 1}`).join(", ")})`,
          Object.values(known),
        );
      };
      await alert({ device_id: a.devices.employee, person_id: a.people.employee.id });
      await alert({ device_id: a.devices.employee, person_id: a.people.employee.id });
      await alert({ device_id: a.devices.stores });
      for (const by of ["money", "hours"])
        await alert({ type: "over_budget", detail: { project_id: a.projects.desk, budget_id: randomUUID(), by } });
      const seen = await rows(query, admin, "alerts");
      expect(seen).toHaveLength(3);
      expect(seen).toContainEqual(
        expect.objectContaining({ type: "tamper", person: "employee Test", area: "Stores", times: 2 }),
      );
      expect(seen).toContainEqual(expect.objectContaining({ type: "over_budget", person: null, times: 2 }));
      const forLead = await rows(query, lead, "alerts");
      expect(forLead).toContainEqual(expect.objectContaining({ type: "over_budget", times: 1 }));
      expect(forLead).toHaveLength(2);
      expect(await rows(query, admin, "alerts", { team: a.teams.desk })).toHaveLength(1);
    });
  });

  it("alerts about other people only, whoever reads them", async () => {
    await start(async (query, a) => {
      const { admin, lead, employee } = a.people;
      for (const { id } of [admin, lead, employee])
        await query(
          "insert into public.alerts (entity_id, device_id, person_id, type, fired_at) values ($1, $2, $3, 'tamper', $4)",
          [a.id, a.devices.employee, id, at("10:00")],
        );
      const about = async (person: Person, filters: Row = {}) =>
        (await rows(query, person, "alerts", filters)).map((row) => row.number).sort();
      const [me, boss, worker] = await Promise.all([admin, lead, employee].map((person) => numberOf(query, person)));
      expect(await about(admin)).toEqual([boss, worker].sort());
      expect(await about(admin, { person: me })).toEqual([]);
      expect(await about(lead)).not.toContain(boss);
      expect(await about(lead)).toContain(worker);
    });
  });

  it("alerts of the place where the device stands, and the project's own when only the project is chosen", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await query("update public.devices set location_id = $1, area_id = $2 where id = $3", [
        a.locations.branch,
        a.areas.branchSales,
        a.devices.employee,
      ]);
      await query(
        `insert into public.alerts (entity_id, device_id, person_id, type, fired_at) values ($1, $2, $3, 'tamper', $4)`,
        [a.id, a.devices.employee, employee.id, at("10:00")],
      );
      await query(`insert into public.alerts (entity_id, type, fired_at, detail) values ($1, 'over_budget', $2, $3)`, [
        a.id,
        at("10:00"),
        { project_id: a.projects.desk, budget_id: randomUUID(), by: "hours" },
      ]);
      const types = async (filters: Row) =>
        (await rows(query, admin, "alerts", filters)).map((row) => [row.type, row.area]);
      expect(await types({ location: a.locations.branch })).toEqual([["tamper", "Sales"]]);
      expect(await types({ location: a.locations.head })).toEqual([]);
      expect(await types({ project: "P001" })).toEqual([["over_budget", null]]);
      expect(await types({ project: "P002" })).toEqual([]);
      expect(await types({ project: "P001", person: await numberOf(query, employee) })).toEqual([]);
    });
  });

  it("the hours of a week as the timesheet itself has them", async () => {
    await start(async (query, a) => {
      const { admin, employee, lead } = a.people;
      await query("update public.users set reporting_manager_id = $1 where id = $2", [lead.id, employee.id]);
      await day(query, a, employee, { worked: 480 });
      await day(query, a, employee, { on: dayFromNow(-2), worked: 45 });
      await timed(query, a, "09:00", "w90 p30 w600");
      await timed(query, a, "22:30", "w180", { day: dayFromNow(-2) });
      await timed(query, a, "10:00", "w33", { day: dayFromNow(-8) });
      await timed(query, a, "11:00", "w77", { who: lead });
      const lines = await rows(query, admin, "timesheets", { from: dayFromNow(-9) });
      expect(lines.length).toBeGreaterThan(3);
      const own = await query<{ number: string; week: string; minutes: number }>(
        `select u.user_number as number, w.week::text, (select sum(d.confirmed_min)::int from public.timesheets t
             right join (select 1) x on t.person_id = u.id and t.week_start = w.week, app.sheet_days(u, t, w.week, true) d) as minutes
         from public.users u, (select distinct (l ->> 'week')::date as week from unnest($2::jsonb[]) l) w
         where u.entity_id = $1`,
        [a.id, lines.map((line) => JSON.stringify(line))],
      );
      for (const line of lines)
        expect(line.minutes, `${line.person} ${line.week}`).toBe(
          own.find(({ number, week }) => number === line.number && week === line.week)!.minutes,
        );
      expect(lines.filter((line) => Number(line.minutes) > 0).length).toBeGreaterThan(1);
    });
  });

  it("a night shift's timer on the day that the shift began", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      const before = dayFromNow(-2);
      const morning = new Date(at("06:00"));
      await day(query, a, employee, {
        on: before,
        day_from: at("18:00", before),
        day_to: morning,
        shift_from: at("22:00", before),
        shift_to: morning,
      });
      // It ran at 02:00 on the next date, inside the shift.
      await timed(query, a, "02:00", "w60");
      const chosen = { project: "P001", from: before, to: before };
      expect(await rows(query, admin, "tasktime", chosen)).toMatchObject([{ person: "employee Test", tracked: 60 }]);
      expect(await rows(query, admin, "worked", chosen)).toMatchObject([{ person: "employee Test", day: before }]);
      expect(await rows(query, admin, "tasktime", { ...chosen, from: yesterday, to: yesterday })).toEqual([]);
    });
  });

  it("USB devices, and scans only with the right to screen text", async () => {
    await start(async (query, a) => {
      const { owner, lead } = a.people;
      const moment = { sent_id: randomUUID(), happened_at: at("10:00") };
      await happened(query, a, "usb_events", { ...moment, usb_device: "Stick", is_plugged_in: true });
      await happened(query, a, "scan_events", { ...moment, scanner: "Flatbed", file_name: "letter.pdf" });
      expect(await rows(query, owner, "usb")).toHaveLength(2);
      const forLead = await report(query, lead, "usb");
      expect(forLead).toMatchObject({ found: 1, scans: false, rows: [{ kind: "usb", usb_device: "Stick" }] });
    });
  });

  it("live views with who watched, whom and how long", async () => {
    await start(async (query, a) => {
      const from = at("10:00");
      await happened(query, a, "live_view_sessions", {
        viewer_id: a.people.owner.id,
        kind: "video",
        started_at: from,
        ends_at: at("10:05"),
        ended_at: at("10:02"),
        end_reason: "viewer",
      });
      expect(await rows(query, a.people.admin, "live")).toMatchObject([
        { viewer: "owner Test", person: "employee Test", seconds: 120 },
      ]);
    });
  });

  it("Devices with their state and hardware, those of the reader's people and places", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const seen = await rows(query, admin, "devices");
      expect(seen).toHaveLength(3);
      expect(seen[0]).toMatchObject({ person: "employee Test", windows_name: "TEST-01", seat: "ok", location: "Head" });
      expect(await rows(query, lead, "devices")).toHaveLength(1);
      expect(await rows(query, admin, "devices", { person: await numberOf(query, a.people.employee) })).toHaveLength(1);
    });
  });

  it("only people and places that the reader sees, and nothing of another customer", async () => {
    await start(async (query, a, b) => {
      for (const customer of [a, b])
        for (const who of [customer.people.employee, customer.people.outsider]) {
          await day(query, customer, who, { private_min: 5 });
          await printed(query, customer, {
            person_id: who.id,
            area_id: customer.areas.branchSales,
            location_id: customer.locations.branch,
          });
          await timed(query, customer, "10:00", "w60", { who, task: customer.task });
        }
      await printed(query, a, onShared(a));
      const names = async (person: Person, name: string) =>
        [...new Set((await rows(query, person, name)).map((row) => row.person))].sort();
      const everyday = ["productivity", "worked", "input", "private", "tasktime", "prints"];
      for (const name of everyday) expect(await names(a.people.lead, name), name).toEqual(["employee Test"]);
      for (const name of everyday)
        expect((await names(a.people.admin, name)).filter(Boolean), name).toEqual(["employee Test", "outsider Test"]);
      expect((await rows(query, a.people.admin, "prints")).length).toBe(3);
      expect((await rows(query, a.people.auditor, "prints")).length).toBe(0);
    });
  });
});

describe("a large report", () => {
  const manyPrints = (query: Query, a: Customer, many: number) =>
    query(
      `insert into public.print_jobs (entity_id, device_id, person_id, location_id, area_id, sent_id, printed_at, document, printer, pages,
         copies, is_colour, has_images)
       select $1, $2, $3, $4, $5, gen_random_uuid(), $6::timestamptz + n * interval '0.1 second', 'Page ' || n, 'Office', 1, 1, false, false
       from generate_series(1, $7::int) n`,
      [a.id, a.devices.employee, a.people.employee.id, a.locations.head, a.areas.stores, at("00:00"), many],
    );
  const take = (query: Query) =>
    asServer(query, () => call<{ id: string; report: string; path: string } | null>(query, "public.export_take()"));
  const make = (query: Query, person: Person, id = randomUUID(), name = "prints") =>
    asked(query, person, "public.report_make($1, $2, '{}')", [id, name]).then(() => id);

  it("is one of over 100,000 rows", async () => {
    await start(async (query, a) => {
      await manyPrints(query, a, 100_000);
      expect(await report(query, a.people.admin, "prints")).toMatchObject({ found: 100_000, large: false });
      await printed(query, a);
      const seen = await report(query, a.people.admin, "prints");
      expect(seen).toMatchObject({ found: 100_001, large: true });
      expect(seen.rows).toHaveLength(50);
    });
  }, 60_000);

  it("comes page by page, each row once", async () => {
    await start(async (query, a) => {
      await manyPrints(query, a, 25);
      const pages = [];
      for (const page of [1, 2, 3, 4])
        pages.push((await report(query, a.people.admin, "prints", {}, page, 10)).rows.map((row) => row.document));
      expect(pages.map((page) => page.length)).toEqual([10, 10, 5, 0]);
      expect(new Set(pages.flat()).size).toBe(25);
      expect(await refused(query, a.people.admin, "public.report_run('prints', '{}', 1, 25001)")).toBe(
        "invalid: per_page",
      );
    });
  });

  it("can be read some days at a time, as it was when the file was begun", async () => {
    await start(async (query, a) => {
      const { admin, employee, outsider } = a.people;
      for (const days of [1, 2, 3, 4]) await day(query, a, employee, { on: dayFromNow(-days) });
      const { now } = (await query<{ now: string }>("select clock_timestamp()::text as now"))[0]!;
      const part = async (from: number, to: number, known: string | null) =>
        (
          await asked<Report>(query, admin, "public.report_run('worked', $1, 1, 20000, $2, $3, $4)", [
            { from: dayFromNow(-4) },
            dayFromNow(from),
            dayFromNow(to),
            known,
          ])
        ).rows.map((row) => row.day);
      expect(await part(-2, -1, null)).toEqual([yesterday, dayFromNow(-2)]);
      // Never a day outside what was asked for.
      expect(await part(-9, -3, null)).toEqual([dayFromNow(-3), dayFromNow(-4)]);
      await day(query, a, outsider);
      await query(
        "update public.daily_summaries set created_at = clock_timestamp() + interval '1 second' where person_id = $1",
        [outsider.id],
      );
      expect(await part(-2, -1, null)).toHaveLength(3);
      expect(await part(-2, -1, now)).toEqual([yesterday, dayFromNow(-2)]);
      expect(
        await refused(query, admin, "public.report_run('worked', '{}', 1, 50, $1, $2)", [yesterday, dayFromNow(-3)]),
      ).toBe("invalid: part_to");
    });
  });

  it("isn't begun with more rows than a file can take", async () => {
    await start(async (query, a) => {
      await printed(query, a);
      await printed(query, a);
      await query(
        "create or replace function app.most_file_rows() returns int language sql immutable set search_path = '' as 'select 1'",
      );
      const tried = refused(query, a.people.admin, "public.report_make($1, 'prints', '{}')", [randomUUID()]);
      expect(await tried).toBe("too_many_rows");
      expect(
        await refused(query, a.people.admin, "public.report_make($1, 'prints', $2)", [
          randomUUID(),
          { from: yesterday, find: "x".repeat(2000) },
        ]),
      ).toBe("invalid: filters");
      expect(await query("select 1 from public.export_jobs")).toEqual([]);
    });
  });

  it("is made for the person who asked, who then hears that it is there", async () => {
    await start(async (query, a) => {
      const { lead, admin } = a.people;
      await printed(query, a);
      await printed(query, a, { person_id: a.people.outsider.id });
      const id = await make(query, lead);
      await make(query, lead, id);
      const job = (await take(query))!;
      expect(job).toMatchObject({ id, report: "prints" });
      expect(await take(query)).toBeNull();
      const lines = await asServer(query, () =>
        call<Report>(query, "public.export_rows($1, 1, 10000, null, null, null)", [id]),
      );
      expect(lines.rows).toHaveLength(1);
      const open = (person: Person) => asked<Row | null>(query, person, "public.export_open($1)", [id]);
      expect(await open(lead)).toBeNull();
      await asServer(query, () => call(query, "public.export_done($1, $2, 1234)", [id, job.path]));
      expect(await open(lead)).toMatchObject({ path: job.path, report: "prints" });
      expect(await open(admin)).toBeNull();
      expect(
        await query("select event, facts, link from public.notifications where person_id = $1", [lead.id]),
      ).toEqual([{ event: "report_ready", facts: { name: "prints" }, link: `/rep-file-${id}` }]);
      expect(await query("select channel, message, link from app.outbox where user_id = $1", [lead.id])).toEqual([
        { channel: "email", message: "report.scheduled", link: `/rep-file-${id}` },
      ]);
      expect(await query("select action, detail from public.audit_log where actor_id = $1", [lead.id])).toEqual([
        { action: "Report downloaded", detail: "prints · xlsx" },
      ]);
    });
  });

  it("can be opened for 24 hours, and its file goes after that", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      const id = await make(query, admin);
      const job = (await take(query))!;
      await asServer(query, () => call(query, "public.export_done($1, $2, 1234)", [id, job.path]));
      const files = () => query("select path from app.old_files where path = $1", [job.path]);
      await query("select app.job_exports()");
      expect(await files()).toEqual([]);
      await query("update public.export_jobs set ends_at = now() - interval '1 second' where id = $1", [id]);
      expect(await asked(query, admin, "public.export_open($1)", [id])).toBeNull();
      await query("select app.job_exports()");
      expect(await files()).toHaveLength(1);
    });
  });

  it("isn't made for someone who lost the right meanwhile, and is given up after 3 tries", async () => {
    await start(async (query, a) => {
      const { lead } = a.people;
      const id = await make(query, lead);
      await take(query);
      await query("update public.users set status = 'deactivated' where id = $1", [lead.id]);
      const tried = await asServer(query, () =>
        refusal(query, "select public.export_rows($1, 1, 10000, null, null, null)", [id]),
      );
      expect(tried).toBe("forbidden");
      await query("update public.users set status = 'active' where id = $1", [lead.id]);
      for (const more of [true, true, false]) {
        await query("update public.export_jobs set busy_until = now() - interval '1 second' where id = $1", [id]);
        expect(Boolean(await take(query))).toBe(more);
      }
      await query("select app.job_exports()");
      expect(await query("select state from public.export_jobs where id = $1", [id])).toEqual([{ state: "failed" }]);
      expect(await query("select event from public.notifications where person_id = $1", [lead.id])).toEqual([
        { event: "report_failed" },
      ]);
    });
  });

  it("is refused for a report that isn't theirs, and after three that still wait", async () => {
    await start(async (query, a) => {
      const { lead } = a.people;
      const tried = (name: string) => refused(query, lead, "public.report_make($1, $2, '{}')", [randomUUID(), name]);
      expect(await tried("live")).toBe("forbidden");
      for (let more = 0; more < 3; more++) await make(query, lead);
      expect(await tried("prints")).toBe("too_many");
    });
  });
});

it("writes each download to the audit trail", async () => {
  await start(async (query, a) => {
    const { lead, employee } = a.people;
    const down = "public.report_downloaded($1, $2, $3)";
    await asked(query, lead, down, ["attendance", { team: "x" }, "pdf"]);
    expect(await refused(query, lead, down, ["live", {}, "pdf"])).toBe("forbidden");
    expect(await refused(query, employee, down, ["people", {}, "pdf"])).toBe("forbidden");
    expect(await refused(query, lead, down, ["attendance", {}, "exe"])).toBe("invalid: format");
    const written = await query(
      "select action, detail, before_after -> 'after' as after from public.audit_log where actor_id = $1",
      [lead.id],
    );
    expect(written).toEqual([{ action: "Report downloaded", detail: "attendance · pdf", after: { team: "x" } }]);
  });
});

describe("the weekly scorecard", () => {
  const monday = (() => {
    const today = new Date(dayFromNow(0));
    return dayFromNow(-((today.getUTCDay() + 6) % 7) - 7);
  })();
  type Card = { week: string; found: number; rows: Row[] };
  const card = (query: Query, person: Person) => asked<Card>(query, person, "public.scorecard_page()");

  it("has a row for each person with last week's days, tasks and flags", async () => {
    await start(async (query, a) => {
      const { lead, admin, employee, auditor } = a.people;
      await day(query, a, employee, {
        on: monday,
        is_late: true,
        shift_from: at("08:00", monday),
        shift_to: at("17:00", monday),
      });
      await query("update public.tasks set status = 'done', due_on = $2, completed_at = $3 where id = $1", [
        a.task,
        monday,
        at("12:00", monday),
      ]);
      const timer = await timed(query, a, "10:00", "w60", { day: monday });
      await query(
        `insert into public.task_checks (entity_id, timer_entry_id, task_id, person_id, day, app_or_site, minutes, tier, state)
         values ($1, $2, $3, $4, $5, 'Solitaire', 5, 'not_allowed', 'open')`,
        [a.id, timer, a.task, employee.id, monday],
      );
      const { rows: lines, week, found } = await card(query, lead);
      expect({ week, found }).toEqual({ week: monday, found: 2 });
      expect(lines).toMatchObject([
        { person: "employee Test", days: 1, worked: 480, productive: 300, late: 1, done: 1, on_time: 1, flags: 1 },
        { person: "lead Test", days: 0, worked: null, late: null, done: 0, flags: null },
      ]);
      await query("update public.users set has_work_login = false where id = $1", [admin.id]);
      expect((await card(query, admin)).rows.find((row) => row.person === "employee Test")).toMatchObject({
        days: 1,
        done: null,
        flags: null,
      });
      expect(await refused(query, employee, "public.scorecard_page()")).toBe("forbidden");
      expect((await card(query, auditor)).rows).toHaveLength(1);
      expect(
        await refused(query, lead, "public.scorecard_page($1)", [
          yesterday === monday ? dayFromNow(-2) : dayFromNow(1),
        ]),
      ).toBe("invalid: week");
    });
  });
});
