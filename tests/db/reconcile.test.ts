import { afterAll, describe, expect, it } from "vitest";
import { createPool, type Query, type Row } from "./client";
import { addTask, asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";
import { after, at, dayFromNow, timed, used, yesterday } from "./worked";

const pool = createPool();
afterAll(() => pool.end());
/** Two customers. The lead is the reporting manager of the employee, and managers see only their own reportees. */
const start: ReturnType<typeof withTwoCustomers> = (work) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await query("update public.entities set reporting_chain = 'direct'");
    // The times of these tests only.
    await query("delete from public.timer_segments; delete from public.timer_entries");
    for (const one of [a, b])
      await query("update public.users set reporting_manager_id = $2 where id = $1", [
        one.people.employee.id,
        one.people.lead.id,
      ]);
    await work(query, a, b);
  });

/** Monday of last week, and the days from there. */
const weekday = new Date(`${dayFromNow(0)}T12:00:00Z`).getUTCDay() || 7;
const inWeek = (day: number) => dayFromNow(1 - weekday - 7 + day);
const week = inWeek(0);

const background = (query: Query, person: Person) =>
  query("update public.users set mode_override = 'background' where id = $1", [person.id]);
const told = (query: Query, person: Person, event: string) =>
  query<{ facts: Row; link: string }>(
    "select facts, link from public.notifications where person_id = $1 and event = $2 order by created_at",
    [person.id, event],
  );
const audited = async (query: Query, a: Customer, action: string) =>
  query<{ actor_name: string; detail: string | null; before_after: Row | null }>(
    "select actor_name, detail, before_after from public.audit_log where entity_id = $1 and action = $2 order by created_at",
    [a.id, action],
  );

describe("estimates", () => {
  type Line = { code: string; assignee: string; estimate_min: number | null; actual_min: number };
  type Page = { over_percent: number; found: number; tasks: Line[]; projects: Row[] };
  const page = (query: Query, person: Person) => asked<Page>(query, person, "public.estimates_page(1)");
  const estimate = (query: Query, a: Customer, minutes: number | null) =>
    query("update public.tasks set estimate_min = $2 where id = $1", [a.task, minutes]);
  const job = (query: Query) => query("select app.job_estimates()");

  it("tell the reporting manager once, when a 10-hour task has taken 11 hours", async () => {
    await start(async (query, a) => {
      await estimate(query, a, 600);
      await timed(query, a, "06:00", "w600");
      await job(query);
      await timed(query, a, "16:00", "w59");
      await job(query);
      expect(await told(query, a.people.lead, "task_over_estimate")).toEqual([]);
      await timed(query, a, "17:00", "w1");
      await job(query);
      await timed(query, a, "18:00", "w200");
      await job(query);
      await job(query);
      expect(await told(query, a.people.lead, "task_over_estimate")).toEqual([
        {
          facts: { code: "P001-TSK-001", title: expect.any(String), estimate_min: 600, percent: 10 },
          link: "/task-P001-TSK-001",
        },
      ]);
      for (const person of [a.people.employee, a.people.manager, a.people.admin, a.people.owner])
        expect(await told(query, person, "task_over_estimate")).toEqual([]);
      const alerts = await query(
        "select person_id, delivery, detail from public.alerts where entity_id = $1 and type = 'over_estimate'",
        [a.id],
      );
      expect(alerts).toEqual([
        { person_id: a.people.employee.id, delivery: "digest", detail: { task_id: a.task, estimate_min: 600 } },
      ]);
    });
  });

  it("tell nobody without an estimate, and again only after it was changed and passed again", async () => {
    await start(async (query, a) => {
      await estimate(query, a, null);
      await timed(query, a, "06:00", "w600");
      await job(query);
      expect(await told(query, a.people.lead, "task_over_estimate")).toHaveLength(0);
      expect((await page(query, a.people.employee)).tasks).toMatchObject([
        { code: "P001-TSK-001", estimate_min: null, actual_min: 600 },
      ]);
      await estimate(query, a, 60);
      await timed(query, a, "16:00", "w10");
      await job(query);
      await estimate(query, a, 700);
      await timed(query, a, "17:00", "w10");
      await job(query);
      expect(await told(query, a.people.lead, "task_over_estimate")).toHaveLength(1);
      await timed(query, a, "18:00", "w200");
      await job(query);
      expect(await told(query, a.people.lead, "task_over_estimate")).toHaveLength(2);
    });
  });

  it("tell when the estimate itself falls below the time that is there", async () => {
    await start(async (query, a) => {
      await estimate(query, a, null);
      await timed(query, a, "06:00", "w600");
      await job(query);
      await estimate(query, a, 60);
      await job(query);
      expect(await told(query, a.people.lead, "task_over_estimate")).toHaveLength(1);
    });
  });

  it("look at a task again when telling failed", async () => {
    await start(async (query, a) => {
      await estimate(query, a, 60);
      await timed(query, a, "06:00", "w100");
      await query("alter table public.alerts add constraint broken check (type <> 'over_estimate') not valid");
      const [said] = await query<{ job_estimates: string }>("select app.job_estimates()");
      expect(said!.job_estimates).toContain("broken");
      await query("alter table public.alerts drop constraint broken");
      await job(query);
      expect(await told(query, a.people.lead, "task_over_estimate")).toHaveLength(1);
    });
  });

  it("count a timer that is still running, for whoever works on the task", async () => {
    await start(async (query, a) => {
      await estimate(query, a, 30);
      const [entry] = await query<{ id: string }>(
        `insert into public.timer_entries (entity_id, task_id, person_id, started_at, state)
         values ($1, $2, $3, now() - interval '40 minutes', 'running') returning id`,
        [a.id, a.task, a.people.employee.id],
      );
      await query(
        `insert into public.timer_segments (entity_id, timer_entry_id, from_at, kind)
         values ($1, $2, now() - interval '40 minutes', 'work')`,
        [a.id, entry!.id],
      );
      await job(query);
      expect(await told(query, a.people.lead, "task_over_estimate")).toHaveLength(1);
    });
  });

  it("tell the Admins when there is no reporting manager, and leave the title out for who can't open the task", async () => {
    await start(async (query, a) => {
      await estimate(query, a, 60);
      await timed(query, a, "06:00", "w100");
      await query("update public.users set reporting_manager_id = null where id = $1", [a.people.employee.id]);
      await job(query);
      expect(await told(query, a.people.admin, "task_over_estimate")).toHaveLength(1);
      expect(await told(query, a.people.owner, "task_over_estimate")).toHaveLength(1);

      // Someone of the branch sees nothing of the Desk project.
      await query("update public.users set reporting_manager_id = $2 where id = $1", [
        a.people.employee.id,
        a.people.outsider.id,
      ]);
      await estimate(query, a, 70);
      await timed(query, a, "08:00", "w1");
      await job(query);
      expect(await told(query, a.people.outsider, "task_over_estimate")).toEqual([
        { facts: { code: "P001-TSK-001", title: null, estimate_min: 70, percent: 10 }, link: "/work-estimates" },
      ]);
    });
  });

  it("show each person the tasks and hours they may see, the furthest over first", async () => {
    await start(async (query, a, b) => {
      await estimate(query, a, 60);
      const own = await addTask(query, a.people.lead, { title: "Count the boxes", estimate_min: 100 });
      await timed(query, a, "06:00", "w30");
      await timed(query, a, "08:00", "w90", { task: own.id, who: a.people.lead });
      await timed(query, b, "08:00", "w90");
      const codes = async (person: Person) => (await page(query, person)).tasks.map(({ code }) => code);
      expect(await codes(a.people.employee)).toEqual(["P001-TSK-001"]);
      expect(await codes(a.people.lead)).toEqual([own.code, "P001-TSK-001"]);
      expect(await codes(a.people.outsider)).toEqual([]);
      const all = await page(query, a.people.admin);
      expect(all).toMatchObject({ over_percent: 10, found: 2 });
      expect(all.projects).toEqual([
        expect.objectContaining({ code: "P001", estimate_min: 60, actual_min: 30, tasks: 1, without: 0 }),
      ]);
    });
  });
});

describe("untagged time", () => {
  type Line = {
    person_id: string;
    who: string;
    is_mine: boolean;
    from: string;
    to: string;
    minutes: number;
    apps: { name: string; detail: string | null }[] | null;
    guess: { id: string; code: string } | null;
    may_confirm: boolean;
  };
  type Page = { found: number; is_own: boolean; lines: Line[] };
  const page = (query: Query, person: Person, day = yesterday) =>
    asked<Page>(query, person, "public.untagged_page($1, 1)", [day]);
  const confirm = (
    person: Person,
    line: Pick<Line, "person_id" | "from" | "to">,
    task: string,
  ): [Person, string, unknown[]] => [
    person,
    "public.untagged_confirm($1, $2, $3, $4)",
    [line.person_id, line.from, line.to, task],
  ];
  const expect_ = (query: Query, a: Customer, task: string, ...names: string[]) =>
    query("insert into public.expected_apps (entity_id, task_id, name) select $1, $2, unnest($3::text[])", [
      a.id,
      task,
      names,
    ]);

  it("is worked time without a timer, with the task that most of its apps belong to", async () => {
    await start(async (query, a) => {
      await expect_(query, a, a.task, "Tally Prime", "gst.gov.in");
      await used(
        query,
        a,
        "10:00",
        "Tally Prime 20, Solitaire 15, gst.gov.in 5, private 30, Solitaire 21, Tally Prime 19",
      );
      await used(query, a, "14:00", "Tally Prime 30");
      await timed(query, a, "14:00", "w30");
      const { lines } = await page(query, a.people.employee);
      expect(lines.map(({ from, to, minutes, guess }) => [new Date(from), new Date(to), minutes, guess?.code])).toEqual(
        [
          [at("10:00"), after("10:00", 40), 40, "P001-TSK-001"],
          [after("10:00", 70), after("10:00", 110), 40, undefined],
        ],
      );
    });
  });

  it("suggests nothing at exactly half, and prefers the better match", async () => {
    await start(async (query, a) => {
      const other = await addTask(query, a.people.employee, { title: "File the return" });
      await expect_(query, a, a.task, "Tally Prime");
      await expect_(query, a, other.id, "Tally Prime", "gst.gov.in");
      await used(query, a, "10:00", "Tally Prime 20, Solitaire 20");
      await used(query, a, "12:00", "Tally Prime 25, gst.gov.in 5, Solitaire 10");
      const { lines } = await page(query, a.people.employee);
      expect(lines.map(({ guess }) => guess?.code)).toEqual([undefined, other.code]);
    });
  });

  it("joins what is less than 5 minutes apart, and leaves out less than 5 minutes", async () => {
    await start(async (query, a) => {
      await used(query, a, "10:00", "Tally 10");
      await used(query, a, "10:14", "Tally 10");
      await used(query, a, "11:00", "Tally 4");
      const { lines } = await page(query, a.people.employee);
      expect(lines).toMatchObject([{ minutes: 20 }]);
      expect(new Date(lines[0]!.to)).toEqual(after("10:14", 10));
    });
  });

  it("becomes time of the task with one click, once", async () => {
    await start(async (query, a) => {
      await used(query, a, "10:00", "Tally 10");
      await used(query, a, "10:13", "Tally 10");
      const [line] = (await page(query, a.people.employee)).lines;
      await asked(query, ...confirm(a.people.employee, line!, a.task));
      expect((await page(query, a.people.employee)).lines).toEqual([]);
      const [entry] = await query<{ id: string }>(
        `select id, started_at, ended_at, state, confirmed_by, round(app.timer_seconds(id) / 60)::int as minutes
         from public.timer_entries where entity_id = $1 and confirmed_by is not null`,
        [a.id],
      );
      expect(entry).toMatchObject({
        started_at: at("10:00"),
        ended_at: after("10:13", 10),
        state: "stopped",
        confirmed_by: a.people.employee.id,
        minutes: 20,
      });
      expect(await refused(query, ...confirm(a.people.employee, line!, a.task))).toContain("changed");
      expect(await audited(query, a, "Untagged time added")).toMatchObject([
        { actor_name: "employee Test", before_after: { after: { minutes: 20 } } },
      ]);
    });
  });

  it("goes to a task that the person can see, and only to one that is still there", async () => {
    await start(async (query, a, b) => {
      await used(query, a, "10:00", "Tally 10");
      const [line] = (await page(query, a.people.employee)).lines;
      const others = await addTask(query, a.people.admin, { title: "Not for the employee" });
      for (const task of [others.id, b.task])
        expect(await refused(query, ...confirm(a.people.employee, line!, task))).toContain("not_found");
      await query("update public.tasks set archived_at = now() where id = $1", [a.task]);
      expect(await refused(query, ...confirm(a.people.employee, line!, a.task))).toContain("not_open");
    });
  });

  it("shows apps to managers and never to the person", async () => {
    await start(async (query, a, b) => {
      await used(query, a, "10:00", "Tally 20, gst.gov.in 12, Solitaire 2");
      const mine = await page(query, a.people.employee);
      expect(mine).toMatchObject({ is_own: true, lines: [{ apps: null, may_confirm: true }] });
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      const theirs = await page(query, a.people.lead);
      expect(theirs).toMatchObject({ is_own: false, lines: [{ who: "employee Test", may_confirm: true }] });
      expect(theirs.lines[0]!.apps!.map(({ name }) => name)).toEqual(["Tally", "gst.gov.in"]);
      expect((await page(query, a.people.auditor)).lines).toEqual([]);
      for (const person of [a.people.manager, a.people.outsider, b.people.owner])
        expect((await page(query, person)).lines).toEqual([]);
      const line = theirs.lines[0]!;
      expect(await refused(query, ...confirm(a.people.manager, line, a.task))).toContain("not_found");
      expect(await refused(query, ...confirm(b.people.owner, line, b.task))).toContain("not_found");
      await asked(query, ...confirm(a.people.lead, line, a.task));
      expect((await audited(query, a, "Untagged time added"))[0]).toMatchObject({
        actor_name: "lead Test",
        detail: expect.stringContaining("employee Test"),
      });
    });
  });

  it("doesn't exist for someone in Background mode, or for who isn't monitored", async () => {
    await start(async (query, a) => {
      await used(query, a, "10:00", "Tally 20");
      const [line] = (await page(query, a.people.employee)).lines;
      await background(query, a.people.employee);
      expect(await refused(query, a.people.employee, "public.untagged_page($1, 1)", [yesterday])).toContain(
        "not_yours",
      );
      expect(await refused(query, ...confirm(a.people.employee, line!, a.task))).toContain("not_yours");
      // Their manager doesn't tag it for them: they would find time that they never entered.
      expect((await page(query, a.people.lead)).lines).toEqual([]);
      const menu = await asked<{ untagged: boolean }>(query, a.people.employee, "public.work_menu()");
      expect(menu.untagged).toBe(false);
      await query("update public.users set mode_override = 'interactive', is_monitored = false where id = $1", [
        a.people.employee.id,
      ]);
      expect(await refused(query, a.people.employee, "public.untagged_page($1, 1)", [yesterday])).toContain(
        "not_yours",
      );
    });
  });

  it("stays the only time of its minutes when a timer beside it is corrected", async () => {
    await start(async (query, a) => {
      const { employee, lead } = a.people;
      await used(query, a, "10:00", "Tally 60");
      const short = await timed(query, a, "10:20", "w3");
      const [line] = (await page(query, employee)).lines;
      await asked(query, ...confirm(employee, line!, a.task));
      const total = async () =>
        Number(
          (
            await query<{ minutes: string }>("select sum(minutes) as minutes from app.task_time_on($1, $2)", [
              employee.id,
              yesterday,
            ])
          )[0]!.minutes,
        );
      expect(await total()).toBe(60);
      const edit = "public.timer_edit($1, $2, 'Forgot to press Start')";
      expect(await refused(query, lead, edit, [short, 20])).toContain("overlaps");
      const [{ id }] = (await query<{ id: string }>(
        "select id from public.timer_entries where confirmed_by is not null",
      )) as [{ id: string }];
      // The timer inside it doesn't stand in its way: it is longer at its end.
      await asked(query, lead, edit, [id, 67]);
      expect(await total()).toBe(70);
    });
  });

  it("isn't for someone who may only look, nor for a task of somebody else", async () => {
    await start(async (query, a) => {
      const { employee, auditor } = a.people;
      await used(query, a, "10:00", "Tally 10");
      const [line] = (await page(query, employee)).lines;
      // Owning the project shows them everything in it.
      const others = await addTask(query, a.people.admin, { title: "Somebody else's", project_id: a.projects.desk });
      await query("update public.projects set owner_id = $2 where id = $1", [a.projects.desk, employee.id]);
      expect(await refused(query, ...confirm(employee, line!, others.id))).toContain("not_yours");

      await query("update public.users set is_monitored = true, mode_override = 'interactive' where id = $1", [
        auditor.id,
      ]);
      await query("update public.activity_minutes set person_id = $2 where person_id = $1", [employee.id, auditor.id]);
      const theirs = (await page(query, auditor)).lines.find(({ is_mine }) => is_mine)!;
      expect(theirs.may_confirm).toBe(false);
      await query("update public.tasks set assignee_id = $2 where id = $1", [a.task, auditor.id]);
      expect(await refused(query, ...confirm(auditor, theirs, a.task))).toContain("not_yours");
    });
  });

  it("offers the tasks of the person to pick from", async () => {
    await start(async (query, a) => {
      const own = await addTask(query, a.people.employee, { title: "File the return" });
      const pick = (person: Person) =>
        asked<{ code: string }[]>(query, person, "public.tasks_to_tag($1)", [a.people.employee.id]);
      expect((await pick(a.people.employee)).map(({ code }) => code)).toEqual(
        expect.arrayContaining(["P001-TSK-001", own.code]),
      );
      expect((await pick(a.people.lead)).length).toBeGreaterThan(1);
      expect(await refused(query, a.people.manager, "public.tasks_to_tag($1)", [a.people.employee.id])).toContain(
        "not_found",
      );
    });
  });
});

type Day = {
  day: string;
  activity_min: number | null;
  task_min: number;
  added_min: number | null;
  confirmed_min: number;
  note: string | null;
  is_typed: boolean;
};
type Sheet = {
  week: string;
  state: string;
  note: string | null;
  with_activity: boolean;
  may_change: boolean;
  approvers: string[];
  days: Day[];
};
type Sheets = {
  waiting: number;
  elsewhere: { week: string; waiting: number }[];
  found: number;
  may_decide: boolean;
  lines: {
    id: string | null;
    person_id: string;
    who: string;
    state: string;
    hours: number[];
    approver: string | null;
    may_decide: boolean;
  }[];
};
const sheet = (query: Query, person: Person, who?: Person) =>
  asked<Sheet>(query, person, "public.timesheet_page($1, $2)", [week, who?.id ?? null]);
const sheets = (query: Query, person: Person) => asked<Sheets>(query, person, "public.timesheets_page($1, 1)", [week]);
const type = (query: Query, person: Person, day: number, minutes: number | null, note = "") =>
  asked(query, person, "public.timesheet_day_save($1, $2, $3)", [inWeek(day), minutes, note]);
const submit = (query: Query, person: Person) => asked<number>(query, person, "public.timesheet_submit($1)", [week]);
const decide = [
  "public.timesheet_decide($1, $2, $3)",
  (id: string | null, yes: boolean, note = "") => [[id], yes, note],
] as const;
/** A week of eight-hour days on the task. */
const worked = async (query: Query, a: Customer, days = [0, 1, 2, 3, 4], who?: Person) => {
  for (const day of days) await timed(query, a, "09:00", "w480", { day: inWeek(day), ...(who ? { who } : {}) });
};
const idOf = async (query: Query, person: Person) =>
  (
    await query<{ id: string }>("select id from public.timesheets where person_id = $1 and week_start = $2", [
      person.id,
      week,
    ])
  )[0]!.id;

describe("a timesheet", () => {
  it("is filled from the device and the task timers for someone in Interactive mode", async () => {
    await start(async (query, a) => {
      await used(query, a, "10:00", "Tally 60, Tally 30", inWeek(0));
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, inWeek(0)]);
      await timed(query, a, "10:00", "w60", { day: inWeek(0) });
      await timed(query, a, "10:00", "w40 p20 w5", { day: inWeek(1) });
      const mine = await sheet(query, a.people.employee);
      expect(mine).toMatchObject({ week, state: "draft", with_activity: true, may_change: true });
      expect(mine.approvers).toEqual(["lead Test"]);
      expect(mine.days.map(({ day }) => day)).toEqual([0, 1, 2, 3, 4, 5, 6].map(inWeek));
      // What the device saw counts, or the timers where they have more, such as a phone call.
      expect(mine.days.slice(0, 3)).toMatchObject([
        { activity_min: 90, task_min: 60, confirmed_min: 90, is_typed: false },
        { task_min: 45, confirmed_min: 45 },
        { task_min: 0, confirmed_min: 0 },
      ]);
      await type(query, a.people.employee, 0, 75, "Fifteen minutes were for myself");
      expect((await sheet(query, a.people.employee)).days[0]).toMatchObject({
        activity_min: 90,
        confirmed_min: 75,
        note: "Fifteen minutes were for myself",
        is_typed: true,
      });
      await type(query, a.people.employee, 0, null);
      expect((await sheet(query, a.people.employee)).days[0]).toMatchObject({ confirmed_min: 90, is_typed: false });
    });
  });

  it("holds task timers and typed time only for someone in Background mode", async () => {
    await start(async (query, a) => {
      await background(query, a.people.employee);
      await used(query, a, "10:00", "Tally 60, Tally 30", inWeek(0));
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, inWeek(0)]);
      await timed(query, a, "10:00", "w60", { day: inWeek(0) });
      await type(query, a.people.employee, 0, 30, "Phone calls");
      for (const reader of [a.people.employee, a.people.lead]) {
        const theirs = await sheet(query, reader, a.people.employee);
        expect(theirs.with_activity).toBe(false);
        expect(theirs.days[0]).toMatchObject({ activity_min: null, task_min: 60, added_min: 30, confirmed_min: 90 });
      }
    });
  });

  it("isn't submitted while two working days have nothing", async () => {
    await start(async (query, a) => {
      await worked(query, a, [0, 1, 2]);
      expect(await submit(query, a.people.employee)).toBe(2);
      expect((await sheet(query, a.people.employee)).state).toBe("draft");
      expect(await told(query, a.people.lead, "timesheet_waiting")).toEqual([]);
      // A day off is an entry of nothing, with the reason.
      await type(query, a.people.employee, 3, 0, "Leave");
      expect(await submit(query, a.people.employee)).toBe(0);
      expect((await sheet(query, a.people.employee)).state).toBe("submitted");
      expect(await told(query, a.people.lead, "timesheet_waiting")).toEqual([
        { facts: { who: "employee Test", week }, link: `/work-timesheets?week=${week}` },
      ]);
      expect(await audited(query, a, "Timesheet submitted")).toHaveLength(1);
    });
  });

  it("keeps what was confirmed, whatever happens to the timers later", async () => {
    await start(async (query, a) => {
      await worked(query, a);
      await submit(query, a.people.employee);
      await timed(query, a, "19:00", "w60", { day: inWeek(0) });
      expect((await sheet(query, a.people.employee)).days[0]).toMatchObject({ task_min: 480, confirmed_min: 480 });
      expect(await refused(query, a.people.employee, "public.timesheet_day_save($1, 5, '')", [inWeek(0)])).toContain(
        "submitted_already",
      );
      expect(await refused(query, a.people.employee, "public.timesheet_submit($1)", [week])).toContain(
        "submitted_already",
      );
    });
  });

  it("comes back with the approver's note, and can be sent again", async () => {
    await start(async (query, a) => {
      await worked(query, a);
      await submit(query, a.people.employee);
      const id = await idOf(query, a.people.employee);
      expect(await refused(query, a.people.lead, decide[0], decide[1](id, false))).toContain("invalid: note");
      await asked(query, a.people.lead, decide[0], decide[1](id, false, "Saturday hours missing task notes"));
      expect(await sheet(query, a.people.employee)).toMatchObject({
        state: "returned",
        note: "Saturday hours missing task notes",
        may_change: true,
      });
      expect(await told(query, a.people.employee, "timesheet_decided")).toEqual([
        {
          facts: { state: "returned", week, note: "Saturday hours missing task notes" },
          link: `/work-timesheets?week=${week}&tab=mine`,
        },
      ]);
      await type(query, a.people.employee, 5, 60, "Stock count");
      await submit(query, a.people.employee);
      await asked(query, a.people.lead, decide[0], decide[1](id, true));
      expect(await sheet(query, a.people.employee)).toMatchObject({ state: "approved", note: null, may_change: false });
      expect(await refused(query, a.people.lead, decide[0], decide[1](id, false, "Too late"))).toContain("changed");
    });
  });

  it("is approved by someone else in the role while the approver is away, and the audit names them", async () => {
    await start(async (query, a) => {
      await worked(query, a);
      await submit(query, a.people.employee);
      const id = await idOf(query, a.people.employee);
      // Another Manager who doesn't see the employee can't.
      expect(await refused(query, a.people.manager, decide[0], decide[1](id, true))).toContain("not_found");
      await query(
        "insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id) values ($1, $2, 'include', 'person', $3)",
        [a.id, a.managerScope, a.people.employee.id],
      );
      // An Admin sees it, but this role's timesheets go to Managers.
      expect(await refused(query, a.people.admin, decide[0], decide[1](id, true))).toContain("not_yours");
      expect(await asked(query, a.people.manager, decide[0], decide[1](id, true))).toBe(1);
      expect(await audited(query, a, "Timesheet approved")).toMatchObject([
        { actor_name: "manager Test", detail: expect.stringContaining("employee Test") },
      ]);
      expect((await sheets(query, a.people.lead)).lines[0]).toMatchObject({
        state: "approved",
        approver: "manager Test",
        may_decide: false,
      });
    });
  });

  it("goes to everyone in the role when its approver has left, and to nobody else", async () => {
    await start(async (query, a) => {
      await worked(query, a);
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.lead.id]);
      await submit(query, a.people.employee);
      expect(await told(query, a.people.manager, "timesheet_waiting")).toHaveLength(1);
      expect(await told(query, a.people.admin, "timesheet_waiting")).toHaveLength(0);
      expect((await sheets(query, a.people.manager)).lines).toMatchObject([{ state: "submitted", may_decide: true }]);
    });
  });

  it("says so when nobody approves for the role", async () => {
    await start(async (query, a) => {
      await worked(query, a);
      await query("update public.users set reporting_manager_id = null where id = $1", [a.people.employee.id]);
      expect(await refused(query, a.people.employee, "public.timesheet_submit($1)", [week])).toContain("no_approver");
      expect((await sheet(query, a.people.employee)).approvers).toEqual([]);
    });
  });

  it("is never approved by its own person", async () => {
    await start(async (query, a) => {
      await query("update public.approver_settings set kind = 'manager' where entity_id = $1", [a.id]);
      await worked(query, a, [0, 1, 2, 3, 4], a.people.lead);
      await submit(query, a.people.lead);
      const id = await idOf(query, a.people.lead);
      expect(await refused(query, a.people.lead, decide[0], decide[1](id, true))).toContain("not_yours");
      expect(await asked(query, a.people.manager, decide[0], decide[1](id, true))).toBe(1);
    });
  });

  it("stands in the list of whoever sees the person or approves for them, and is counted in the menu", async () => {
    await start(async (query, a, b) => {
      await worked(query, a);
      await worked(query, b);
      await submit(query, a.people.employee);
      await submit(query, b.people.employee);
      const theirs = await sheets(query, a.people.lead);
      expect(theirs).toMatchObject({ waiting: 1, may_decide: true });
      expect(theirs.lines.filter(({ state }) => state === "submitted")).toEqual([
        expect.objectContaining({
          who: "employee Test",
          hours: [480, 480, 480, 480, 480, 0, 0],
          approver: "lead Test",
        }),
      ]);
      const menu = (person: Person) => asked<{ sheets: number | null }>(query, person, "public.work_menu()");
      expect((await menu(a.people.lead)).sheets).toBe(1);
      expect((await menu(a.people.manager)).sheets).toBe(0);
      expect((await menu(a.people.employee)).sheets).toBeNull();
      expect(await refused(query, a.people.employee, "public.timesheets_page($1, 1)", [week])).toContain("not_yours");
      expect(
        await refused(query, a.people.outsider, "public.timesheet_page($1, $2)", [week, a.people.employee.id]),
      ).toContain("not_found");
      expect(
        await refused(query, b.people.owner, "public.timesheet_page($1, $2)", [week, a.people.employee.id]),
      ).toContain("not_found");
      const seen = await sheets(query, a.people.owner);
      expect(seen.lines.map(({ who }) => who)).toEqual(expect.arrayContaining(["employee Test", "lead Test"]));
      expect(seen.lines.map(({ who }) => who)).not.toContain("auditor Test");
      const looks = await sheets(query, a.people.auditor);
      expect(looks.may_decide).toBe(false);
      expect(looks.lines.some(({ may_decide }) => may_decide)).toBe(false);
    });
  });

  it("the list for a role answers the same as the rule for one person", async () => {
    await start(async (query, a) => {
      const { employee, outsider, lead, admin } = a.people;
      const change: Record<string, [string, unknown[]]> = {
        "as it was": ["select 1", []],
        "without a Work login": ["update public.users set has_work_login = false where id = $1", [lead.id]],
        "has left": ["update public.users set status = 'deactivated' where id = $1", [lead.id]],
      };
      for (const [now, [sql, values]] of Object.entries(change)) {
        await query(sql, values);
        for (const kind of ["reporting_manager", "manager", "admin", "super_admin", "person"]) {
          await query("update public.approver_settings set kind = $2, person_id = $3 where entity_id = $1", [
            a.id,
            kind,
            kind === "person" ? lead.id : null,
          ]);
          for (const person of [employee, outsider, lead, admin]) {
            const one = await query(
              `select s.approver_id || ' ' || s.goes_to as words
               from public.users u cross join lateral app.sheet_approvers(u) s where u.id = $1 order by 1`,
              [person.id],
            );
            const list = await query(
              `select me.id || ' ' || s.goes_to as words from public.users me cross join lateral app.approves_for(me) s
               where me.entity_id = $2 and s.person_id = $1 order by 1`,
              [person.id, a.id],
            );
            expect(list, `${kind}, ${now}`).toEqual(one);
          }
        }
      }
    });
  });

  it("reaches someone who can approve it when its approver has no Work login", async () => {
    await start(async (query, a) => {
      const { employee, lead, manager } = a.people;
      await query("update public.users set has_work_login = false where id = $1", [lead.id]);
      await worked(query, a);
      await submit(query, employee);
      expect(await told(query, lead, "timesheet_waiting")).toHaveLength(0);
      expect(await told(query, manager, "timesheet_waiting")).toHaveLength(1);
      expect(await asked(query, manager, "public.work_menu()")).toMatchObject({ sheets: 1 });
      expect(await sheet(query, manager, employee)).toMatchObject({ may_decide: true });
      expect(await asked(query, manager, decide[0], decide[1](await idOf(query, employee), true))).toBe(1);
    });
  });

  it("shows an approver who doesn't see the person only what was sent, and nothing measured", async () => {
    await start(async (query, a) => {
      const { employee, outsider } = a.people;
      await query("update public.users set reporting_manager_id = $2 where id = $1", [employee.id, outsider.id]);
      await query("update public.users set role_id = (select role_id from public.users where id = $2) where id = $1", [
        outsider.id,
        a.people.manager.id,
      ]);
      await used(query, a, "10:00", "Tally 60, Tally 30", inWeek(0));
      await query("select app.sum_day($1, $2, null, $3)", [a.id, employee.id, inWeek(0)]);
      await worked(query, a, [1, 2, 3, 4]);
      await query(
        "delete from public.scope_items where scope_set_id = (select scope_set_id from public.users where id = $1)",
        [outsider.id],
      );
      const read = () => refused(query, outsider, "public.timesheet_page($1, $2)", [week, employee.id]);
      expect(await read()).toContain("not_found");
      const names = async () => (await sheets(query, outsider)).lines.map(({ who }) => who);
      expect(await names()).not.toContain("employee Test");
      await submit(query, employee);
      expect(await names()).toContain("employee Test");
      const sent = await sheet(query, outsider, employee);
      expect(sent).toMatchObject({ with_activity: false, may_decide: true });
      expect(sent.days[0]).toMatchObject({ activity_min: null, confirmed_min: 90 });
      await asked(query, outsider, decide[0], decide[1](await idOf(query, employee), false, "Friday"));
      expect(await read()).toContain("not_found");
    });
  });

  it("holds nothing measured for a reader without the right to monitoring", async () => {
    await start(async (query, a) => {
      const { employee, lead } = a.people;
      await query(
        `delete from public.role_permissions where permission = 'monitoring.view'
           and role_id = (select role_id from public.users where id = $1)`,
        [lead.id],
      );
      await used(query, a, "10:00", "Tally 60, Tally 30", inWeek(0));
      await query("select app.sum_day($1, $2, null, $3)", [a.id, employee.id, inWeek(0)]);
      await timed(query, a, "10:00", "w60", { day: inWeek(0) });
      const theirs = await sheet(query, lead, employee);
      expect(theirs.with_activity).toBe(false);
      expect(theirs.days[0]).toMatchObject({ activity_min: null, task_min: 60, confirmed_min: 60 });
      expect((await sheets(query, lead)).lines.find(({ who }) => who === "employee Test")!.hours[0]).toBe(60);
    });
  });

  it("says nothing measured to someone who is in Background mode by now", async () => {
    await start(async (query, a) => {
      const { employee, lead } = a.people;
      await used(query, a, "10:00", "Tally 60, Tally 30", inWeek(0));
      await query("select app.sum_day($1, $2, null, $3)", [a.id, employee.id, inWeek(0)]);
      await worked(query, a, [1, 2, 3, 4]);
      await submit(query, employee);
      expect((await sheet(query, employee)).days[0]).toMatchObject({ activity_min: 90 });
      await background(query, employee);
      const mine = await sheet(query, employee);
      expect(mine.with_activity).toBe(false);
      expect(mine.days[0]).toMatchObject({ activity_min: null, confirmed_min: 90 });
      expect(await sheet(query, lead, employee)).toMatchObject({ with_activity: true });
      // The table itself doesn't tell it to anyone.
      const [right] = await query(
        "select has_column_privilege('authenticated', 'public.timesheet_lines', 'activity_min', 'select') as may",
      );
      expect(right).toEqual({ may: false });
    });
  });

  it("names the other weeks in which one waits", async () => {
    await start(async (query, a) => {
      const older = dayFromNow(1 - weekday - 35);
      await query(
        `insert into public.timesheets (entity_id, person_id, week_start, state, submitted_at)
         values ($1, $2, $3, 'submitted', now()), ($1, $2, $4, 'submitted', now())`,
        // The second one is so old that its page can't be opened any more.
        [a.id, a.people.employee.id, older, dayFromNow(1 - weekday - 420)],
      );
      expect(await asked(query, a.people.lead, "public.work_menu()")).toMatchObject({ sheets: 1 });
      expect(await sheets(query, a.people.lead)).toMatchObject({
        waiting: 0,
        elsewhere: [{ week: older, waiting: 1 }],
      });
      expect(await sheets(query, a.people.auditor)).toMatchObject({ elsewhere: [] });
    });
  });

  it("can't be sent before the last working day of its week", async () => {
    await start(async (query, a) => {
      const done = async (today: string) =>
        (await query<{ done: boolean }>("select app.week_is_done('2026-12-14', $1) as done", [today]))[0]!.done;
      expect([await done("2026-12-14"), await done("2026-12-17")]).toEqual([false, false]);
      expect([await done("2026-12-18"), await done("2026-12-20"), await done("2027-01-04")]).toEqual([
        true,
        true,
        true,
      ]);
      for (let day = 0; day < weekday; day++) await type(query, a.people.employee, 7 + day, 480);
      const send = "public.timesheet_submit($1)";
      if (weekday < 5) expect(await refused(query, a.people.employee, send, [inWeek(7)])).toContain("not_over");
      else expect(await asked(query, a.people.employee, send, [inWeek(7)])).toBe(0);
    });
  });

  it("takes 0 to 24 hours a day, in a week that has begun", async () => {
    await start(async (query, a) => {
      const save = (day: string, minutes: number) =>
        refused(query, a.people.employee, "public.timesheet_day_save($1, $2, '')", [day, minutes]);
      expect(await save(inWeek(0), -1)).toContain("invalid: minutes");
      expect(await save(inWeek(0), 1441)).toContain("invalid: minutes");
      expect(await save(dayFromNow(1), 60)).toContain("invalid: day");
      expect(await refused(query, a.people.employee, "public.timesheet_page($1, null)", [inWeek(1)])).toContain(
        "invalid: week",
      );
      expect(await refused(query, a.people.auditor, "public.timesheet_submit($1)", [week])).toContain("not_yours");
    });
  });
});

describe("the daily report", () => {
  type Reports = {
    self: boolean;
    day: boolean;
    mine: Row | null;
    past: Row[];
    team: (Row & { who: string })[] | null;
    may_write: boolean;
  };
  const save = "public.self_report_save($1, $2, $3)";
  const page = (query: Query, person: Person, day = dayFromNow(0)) =>
    asked<Reports>(query, person, "public.reports_page($1)", [day]);

  it("is written once a day, can be corrected, and is read by the person's managers", async () => {
    await start(async (query, a, b) => {
      await asked(query, a.people.employee, save, ["Booked two containers", "", "Confirm the date"]);
      await asked(query, a.people.employee, save, ["Booked three containers", "", "Confirm the date"]);
      expect((await page(query, a.people.employee)).mine).toMatchObject({
        finished: "Booked three containers",
        blocked: null,
        plan: "Confirm the date",
      });
      expect((await page(query, a.people.employee)).team).toBeNull();
      const theirs = await page(query, a.people.lead);
      expect(theirs.team).toMatchObject([{ who: "employee Test", finished: "Booked three containers" }]);
      expect((await page(query, a.people.manager)).team!.some(({ who }) => who === "employee Test")).toBe(false);
      expect((await page(query, b.people.owner)).team!.filter(({ finished }) => finished)).toEqual([]);
      const [said] = await audited(query, a, "Daily report sent");
      expect(JSON.stringify(said)).not.toContain("containers");
    });
  });

  it("needs something in it, and someone who works", async () => {
    await start(async (query, a) => {
      expect(await refused(query, a.people.employee, save, [" ", "", ""])).toContain("empty");
      expect(await refused(query, a.people.employee, save, ["x".repeat(2001), "", ""])).toContain("invalid: finished");
      expect(await refused(query, a.people.auditor, save, ["Looked", "", ""])).toContain("not_yours");
    });
  });

  it("belongs to the day on which it was opened, also just after midnight", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      const on = "public.self_report_save($1, '', '', $2)";
      await asked(query, employee, on, ["Late work", yesterday]);
      const now = await page(query, employee);
      expect(now.mine).toBeNull();
      expect(now.past[0]).toMatchObject({ day: yesterday, finished: "Late work" });
      for (const day of [dayFromNow(-2), dayFromNow(1)])
        expect(await refused(query, employee, on, ["Too late", day])).toContain("invalid: day");
    });
  });

  it("keeps what was written in a box that was switched off since", async () => {
    await start(async (query, a) => {
      const { employee, admin } = a.people;
      await asked(query, employee, save, ["Booked", "Nobody answers", "Call again"]);
      await asked(query, admin, "public.defaults_save($1)", [{ self_report: false }]);
      await asked(query, employee, save, ["Booked two", "", "Call again"]);
      expect((await page(query, employee)).mine).toMatchObject({ finished: "Booked two", blocked: "Nobody answers" });
    });
  });

  it("goes away when the company switches both reports off", async () => {
    await start(async (query, a) => {
      const menu = async () =>
        (await asked<{ reports: boolean }>(query, a.people.employee, "public.work_menu()")).reports;
      const change = (changes: Row) => asked(query, a.people.admin, "public.defaults_save($1)", [changes]);
      expect(await menu()).toBe(true);
      await change({ self_report: false });
      expect(await menu()).toBe(true);
      await asked(query, a.people.employee, save, ["Booked", "Nobody answers", "Call again"]);
      // Without the self-report nobody is asked what blocks them.
      expect((await page(query, a.people.employee)).mine).toMatchObject({ blocked: null, plan: "Call again" });
      await change({ day_report: false });
      expect(await menu()).toBe(false);
      expect(await refused(query, a.people.employee, save, ["Booked", "", ""])).toContain("switched_off");
      expect(await refused(query, a.people.employee, "public.reports_page($1)", [dayFromNow(0)])).toContain(
        "switched_off",
      );
    });
  });
});
