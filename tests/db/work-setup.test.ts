import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, type Query, type Row } from "./client";
import { addTask, asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const start = withTwoCustomers(pool);

const newest = async (query: Query, customer: Customer) =>
  (
    await query(
      "select action, detail, via from public.audit_log where entity_id = $1 order by created_at desc, cmin::text::bigint desc limit 1",
      [customer.id],
    )
  )[0]!;
const types = async (query: Query, a: Customer) =>
  Object.fromEntries(
    (
      await query<{ id: string; name: string }>("select id, name from public.task_types where entity_id = $1", [a.id])
    ).map(({ id, name }) => [name, id]),
  );
/** The moment a clock in India shows this. */
const inIndia = (moment: string) => `${moment}+05:30`;

describe("templates", () => {
  const save = "public.template_save($1, $2, $3)";
  const apply = "public.template_apply($1, $2, $3)";
  type Page = { may_edit: boolean; may_remove: boolean; may_use: boolean; templates: Row[] };
  const page = (query: Query, person: Person) => asked<Page>(query, person, "public.templates_page(true)");
  const order = (type: Record<string, string>) => ({
    name: "Print order",
    boards: [
      {
        name: "Design",
        tasks: [
          { title: "Draw it", type_id: type.Task, estimate_min: 120, starts_after: 0, due_after: 2, job: "Designer" },
          { title: "Choose the paper", type_id: type.Subtask, estimate_min: 30, starts_after: null, due_after: 1 },
        ],
      },
      { name: "Print", tasks: [{ title: "Print it", type_id: type.Milestone, due_after: 5 }] },
    ],
  });
  const make = async (query: Query, a: Customer) => {
    const id = randomUUID();
    const code = await asked<string>(query, a.people.admin, save, [id, order(await types(query, a)), true]);
    return { id, code };
  };
  const tasksOf = (query: Query, code: string) =>
    query(
      `select t.code, t.title, b.name as board, y.name as type, up.title as parent, t.estimate_min, t.status,
         t.start_on::text, t.due_on::text, t.assignee_id, t.is_billable
       from public.tasks t join public.projects p on p.id = t.project_id join public.boards b on b.id = t.board_id
       join public.task_types y on y.id = t.type_id left join public.tasks up on up.id = t.parent_id
       where p.code = $1 and t.archived_at is null order by t.sequence`,
      [code],
    );

  it("start with four neutral ones for every company", async () => {
    await start(async (query, a) => {
      const { templates } = await page(query, a.people.employee);
      expect(templates.map(({ code, name, from }) => [code, name, from])).toEqual([
        ["TP-01", "General project", null],
        ["TP-02", "Recurring operations", null],
        ["TP-03", "Client work", null],
        ["TP-04", "Hiring", null],
      ]);
      for (const one of templates) {
        expect(one.boards).toBe(1);
        expect(one.tasks).toBeGreaterThanOrEqual(5);
        expect(one.tasks).toBeLessThanOrEqual(8);
      }
    });
  });

  it("become a project of their own, which later changes of the template don't touch", async () => {
    await start(async (query, a) => {
      const { admin, lead, employee } = a.people;
      await query("update public.users set title = 'Designer' where id = $1", [employee.id]);
      const template = await make(query, a);
      expect(template.code).toBe("TP-05");
      const id = randomUUID();
      const typed = {
        name: "Spring catalogue",
        code: "SPRING",
        team_id: a.teams.desk,
        start_on: "2027-03-01",
        is_billable: true,
        first_task_after: 3,
      };
      expect(await asked(query, lead, apply, [id, template.id, typed])).toBe("SPRING");
      const copied = [
        {
          code: "SPRING-TSK-001",
          title: "Draw it",
          board: "Design",
          type: "Task",
          parent: null,
          estimate_min: 120,
          status: "todo",
          start_on: "2027-03-04",
          due_on: "2027-03-06",
          assignee_id: employee.id,
          is_billable: true,
        },
        {
          code: "SPRING-TSK-002",
          title: "Choose the paper",
          board: "Design",
          type: "Subtask",
          parent: "Draw it",
          estimate_min: 30,
          status: "todo",
          start_on: null,
          due_on: "2027-03-05",
          assignee_id: lead.id,
          is_billable: true,
        },
        {
          code: "SPRING-TSK-003",
          title: "Print it",
          board: "Print",
          type: "Milestone",
          parent: null,
          estimate_min: null,
          status: "todo",
          start_on: null,
          due_on: "2027-03-09",
          assignee_id: lead.id,
          is_billable: true,
        },
      ];
      expect(await tasksOf(query, "SPRING")).toEqual(copied);
      // The next task goes on from there.
      expect((await addTask(query, lead, { project_id: id })).code).toBe("SPRING-TSK-004");

      const type = await types(query, a);
      await asked(query, admin, save, [
        template.id,
        { name: "Other order", boards: [{ name: "One", tasks: [{ title: "Something else", type_id: type.Task }] }] },
        false,
      ]);
      expect((await tasksOf(query, "SPRING")).slice(0, 3)).toEqual(copied);
      expect(await query("select name from public.boards where project_id = $1 order by place", [id])).toEqual([
        { name: "Design" },
        { name: "Print" },
      ]);
      // Sent twice, it makes one project, and doesn't add the tasks again.
      expect(await asked(query, lead, apply, [id, template.id, typed])).toBe("SPRING");
      expect(await tasksOf(query, "SPRING")).toHaveLength(4);
      // One note for all of them, not one each.
      expect(
        await query(
          "select event, facts, link from public.notifications where person_id = $1 and event = 'tasks_assigned'",
          [employee.id],
        ),
      ).toEqual([
        {
          event: "tasks_assigned",
          facts: { count: 1, code: "SPRING", name: "Spring catalogue", by: "lead Test" },
          link: "/project-SPRING",
        },
      ]);
    });
  });

  it("give a task to someone of the project's team first, and never to someone out of reach", async () => {
    await start(async (query, a) => {
      const { admin, manager, lead, employee, outsider } = a.people;
      await query("update public.users set title = 'Designer' where id = any ($1)", [[employee.id, outsider.id]]);
      const template = await make(query, a);
      const gets = async (person: Person, team: string | null) => {
        const id = randomUUID();
        await asked(query, person, apply, [
          id,
          template.id,
          { name: "Leaflet", team_id: team, start_on: "2027-03-01" },
        ]);
        return (await query("select assignee_id from public.tasks where project_id = $1 and sequence = 1", [id]))[0]!
          .assignee_id;
      };
      expect(await gets(admin, a.teams.desk)).toBe(employee.id);
      await query("update public.users set title = null where id = $1", [employee.id]);
      expect(await gets(admin, a.teams.desk)).toBe(outsider.id);
      expect(await gets(lead, a.teams.desk)).toBe(lead.id);
      expect(await gets(manager, null)).toBe(manager.id);
    });
  });

  it("can be made from a project, with only what the person sees of it", async () => {
    await start(async (query, a) => {
      const { lead, employee, outsider } = a.people;
      await query("update public.projects set start_on = '2027-01-10' where id = $1", [a.projects.desk]);
      await query("update public.users set title = 'Packer' where id = $1", [employee.id]);
      await query(
        "update public.tasks set start_on = '2027-01-12', due_on = '2027-01-15', estimate_min = 90 where id = $1",
        [a.task],
      );
      await addTask(query, lead, { parent_id: a.task, title: "Count again" });
      const gone = await addTask(query, lead, { project_id: a.projects.desk, title: "Old one" });
      await asked(query, lead, "public.task_archive($1, true)", [gone.id]);
      const id = randomUUID();
      const code = await asked(query, lead, "public.template_from_project($1, $2, $3)", [
        id,
        a.projects.desk,
        "Stock count",
      ]);
      expect(code).toBe("TP-05");
      const type = await types(query, a);
      expect((await page(query, lead)).templates.at(-1)).toMatchObject({
        id,
        code: "TP-05",
        name: "Stock count",
        from: "lead Test",
        boards: 1,
        tasks: 2,
        jobs: ["Packer"],
        content: [
          {
            name: "Main",
            tasks: [
              {
                title: "Count the boxes",
                type_id: type.Task,
                estimate_min: 90,
                starts_after: 2,
                due_after: 5,
                job: "Packer",
              },
              {
                title: "Count again",
                type_id: type.Subtask,
                estimate_min: null,
                starts_after: null,
                due_after: null,
                job: null,
              },
            ],
          },
        ],
      });
      expect(await newest(query, a)).toMatchObject({ action: "Template added", detail: "TP-05 Stock count" });
      expect(
        await refused(query, outsider, "public.template_from_project($1, $2, 'X y')", [randomUUID(), a.projects.desk]),
      ).toBe("not_found");
      expect(
        await refused(query, employee, "public.template_from_project($1, $2, 'X y')", [randomUUID(), a.projects.desk]),
      ).toBe("not_yours");
    });
  });

  it("aren't overwritten by a form that was open while someone else changed them", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const template = await make(query, a);
      const opened = (await page(query, lead)).templates.at(-1)!;
      expect(opened.changed_at).toEqual(expect.any(String));
      const typed = { ...order(await types(query, a)), name: "Print order 2" };
      const change = (changed_at: unknown, changes: Row = {}) =>
        refused(query, admin, save, [template.id, { ...typed, ...changes, changed_at }, false]);
      expect(await change("2020-01-01T00:00:00+00:00")).toBe("changed");
      expect(await change(opened.changed_at)).toBeUndefined();
      // Sent again after a lost answer, it holds what is there already.
      expect(await change("2020-01-01T00:00:00+00:00")).toBeUndefined();
    });
  });

  it("show what is in them to those who may change them, also past the screen", async () => {
    await start(async (query, a) => {
      const seen = async (person: Person) =>
        (await as(query, person.signIn, () => query("select count(*)::int as found from public.templates")))[0]!.found;
      expect(await seen(a.people.lead)).toBe(4);
      expect(await seen(a.people.employee)).toBe(0);
    });
  });

  it("are changed by Managers and removed by Admins only", async () => {
    await start(async (query, a, b) => {
      const { admin, lead, employee, auditor } = a.people;
      const template = await make(query, a);
      const content = order(await types(query, a));
      const change = (person: Person, typed: Row = content, id = template.id) =>
        refused(query, person, save, [id, typed, false]);
      expect(await change(lead)).toBeUndefined();
      for (const person of [employee, auditor]) {
        expect(await change(person)).toBe("not_yours");
        expect(await page(query, person)).toMatchObject({ may_edit: false, may_remove: false, may_use: false });
        expect(await refused(query, person, apply, [randomUUID(), template.id, { name: "Mine" }])).toBe("not_yours");
      }
      expect((await page(query, employee)).templates[4]).not.toHaveProperty("content");
      expect(await page(query, lead)).toMatchObject({ may_edit: true, may_remove: false, may_use: true });
      expect(await change(b.people.admin)).toBe("not_found");
      expect(await refused(query, b.people.admin, apply, [randomUUID(), template.id, { name: "Theirs" }])).toBe(
        "not_found",
      );

      const [board] = content.boards;
      const first = board!.tasks[0]!;
      const wrong = async (boards: unknown) => change(lead, { ...content, boards });
      expect(await change(lead, { ...content, name: "X" })).toBe("invalid: name");
      expect(await wrong([])).toBe("invalid: boards");
      expect(await wrong([{ name: "", tasks: [] }])).toBe("invalid: boards");
      expect(await wrong([board, { ...board, name: "design" }])).toBe("duplicate: boards");
      expect(await wrong([{ name: "A", tasks: [{ ...first, title: " " }] }])).toBe("invalid: tasks");
      expect(await wrong([{ name: "A", tasks: [{ ...first, starts_after: 4 }] }])).toBe("invalid: tasks");
      expect(await wrong([{ name: "A", tasks: [{ ...first, due_after: 5000 }] }])).toBe("invalid: tasks");
      // A subtask needs a task above it.
      expect(await wrong([{ name: "A", tasks: [board!.tasks[1]] }])).toBe("invalid: tasks");
      expect(await wrong([{ name: "A", tasks: Array(201).fill(first) }])).toBe("invalid: tasks");

      expect(await refused(query, lead, "public.template_remove($1)", [template.id])).toBe("not_yours");
      expect(await refused(query, admin, "public.template_remove($1)", [template.id])).toBeUndefined();
      expect((await page(query, admin)).templates).toHaveLength(4);
    });
  });
});

describe("a task that repeats", () => {
  const save = "public.recurrence_save($1, $2, $3)";
  type Page = { found: number; recurring: Row[]; can_repeat: Row[] };
  const page = (query: Query, person: Person) => asked<Page>(query, person, "public.recurrences_page()");
  const copies = (query: Query, at: string) => query("select app.make_copies($1)", [inIndia(at)]);
  const made = (query: Query) =>
    query(
      `select t.id, t.code, t.title, t.status, t.start_on::text, t.due_on::text, t.copy_for::text, t.assignee_id, t.created_by
       from public.tasks t where t.copy_for is not null order by t.sequence`,
    );
  const repeat = async (query: Query, a: Customer, typed: Row, task = a.task) => {
    const id = randomUUID();
    await asked(query, a.people.lead, save, [id, { task_id: task, ...typed }, true]);
    return id;
  };
  const next = async (query: Query, id: string) =>
    (await query("select next_on::text from public.recurrences where id = $1", [id]))[0]!.next_on;
  const nextIs = (query: Query, id: string, day: string) =>
    query("update public.recurrences set next_on = $2 where id = $1", [id, day]);

  it("gets one copy at 00:05 on its day, even when the job runs twice", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      const id = await repeat(query, a, { repeats: "monthly", on_day: "1" });
      const [today] = await query<{ next: string }>(
        "select (date_trunc('month', now() at time zone 'Asia/Kolkata') + interval '1 month')::date::text as next",
      );
      expect(await next(query, id)).toBe(today!.next);
      await nextIs(query, id, "2027-02-01");
      await copies(query, "2027-02-01 00:04");
      expect(await made(query)).toEqual([]);
      await copies(query, "2027-02-01 00:05");
      await copies(query, "2027-02-01 00:06");
      await copies(query, "2027-02-01 23:59");
      expect(await made(query)).toMatchObject([
        {
          code: "P001-TSK-002",
          title: "Count the boxes",
          status: "todo",
          copy_for: "2027-02-01",
          assignee_id: employee.id,
          created_by: lead.id,
        },
      ]);
      expect(await next(query, id)).toBe("2027-03-01");
      expect(await newest(query, a)).toEqual({
        action: "Task added",
        detail: "P001-TSK-002 Count the boxes · a copy of P001-TSK-001",
        via: "system",
      });
      expect(
        await query(
          "select facts ->> 'code' as code from public.notifications where person_id = $1 order by created_at desc limit 1",
          [employee.id],
        ),
      ).toEqual([{ code: "P001-TSK-002" }]);
    });
  });

  it("follows the clock of the assignee's location", async () => {
    await start(async (query, a) => {
      await query("update public.locations set time_zone = 'Asia/Dubai' where id = $1", [a.locations.head]);
      const id = await repeat(query, a, { repeats: "daily" });
      await nextIs(query, id, "2027-02-01");
      await copies(query, "2027-02-01 01:34");
      expect(await made(query)).toEqual([]);
      await copies(query, "2027-02-01 01:35");
      expect(await made(query)).toHaveLength(1);
    });
  });

  it("comes back some days after it was completed", async () => {
    await start(async (query, a) => {
      const id = await repeat(query, a, { repeats: "after_done", every_days: "7" });
      expect(await next(query, id)).toBeNull();
      const done = (task: unknown, at: string) =>
        query("update public.tasks set status = 'done', completed_at = $2 where id = $1", [task, inIndia(at)]);
      await done(a.task, "2027-04-10 18:00");
      expect(await next(query, id)).toBe("2027-04-17");
      // Taken back, it isn't completed, so nothing comes.
      await query("update public.tasks set status = 'todo' where id = $1", [a.task]);
      expect(await next(query, id)).toBeNull();
      await done(a.task, "2027-04-10 23:59");
      expect(await next(query, id)).toBe("2027-04-17");
      await copies(query, "2027-04-17 00:05");
      const [copy] = await made(query);
      expect(copy).toMatchObject({ copy_for: "2027-04-17" });
      expect(await next(query, id)).toBeNull();
      // From now on the copy counts, not the first one.
      await query("update public.tasks set status = 'todo' where id = $1", [a.task]);
      await done(a.task, "2027-04-18 10:00");
      expect(await next(query, id)).toBeNull();
      await done(copy!.id, "2027-04-20 10:00");
      expect(await next(query, id)).toBe("2027-04-27");
    });
  });

  it("knows the next day of each way to repeat", async () => {
    await start(async (query) => {
      const after = async (repeats: string, on: number | null, from: string, day: string) =>
        (await query("select app.next_day($1, $2, $3, $4)::text as day", [repeats, on, from, day]))[0]!.day;
      expect(await after("daily", null, "2026-12-01", "2026-12-31")).toBe("2027-01-01");
      expect(await after("weekly", null, "2026-12-25", "2026-12-25")).toBe("2027-01-01");
      expect(await after("weekly", null, "2026-12-25", "2027-01-05")).toBe("2027-01-08");
      expect(await after("monthly", 1, "2026-12-25", "2026-12-23")).toBe("2027-01-01");
      expect(await after("monthly", 31, "2026-12-25", "2027-01-31")).toBe("2027-02-28");
      expect(await after("monthly", 31, "2026-12-25", "2027-02-28")).toBe("2027-03-31");
      expect(await after("yearly", null, "2024-02-29", "2026-12-23")).toBe("2027-02-28");
      expect(await after("yearly", null, "2024-02-29", "2027-02-28")).toBe("2028-02-29");
    });
  });

  it("copies the task with its checklist, labels, watchers, subtasks and own fields, all open again", async () => {
    await start(async (query, a) => {
      const { lead } = a.people;
      await query(
        `update public.tasks set status = 'done', start_on = '2027-01-01', due_on = '2027-01-05', estimate_min = 60,
           description = 'All of them', priority = 'high' where id = $1`,
        [a.task],
      );
      await query("delete from public.checklists where task_id = $1", [a.task]);
      await asked(query, lead, "public.checklist_item_add($1, $2, 'Shelf 1')", [randomUUID(), a.task]);
      await query("update public.checklists set is_done = true where task_id = $1", [a.task]);
      const sub = await addTask(query, lead, { parent_id: a.task, title: "Tell the office", status: "done" });
      await query("update public.tasks set due_on = '2027-01-06' where id = $1", [sub.id]);
      const id = await repeat(query, a, { repeats: "monthly", on_day: "1" });
      await nextIs(query, id, "2027-02-01");
      await copies(query, "2027-02-01 00:05");
      const [copy, subcopy] = await query(
        `select t.id, t.status, t.start_on::text, t.due_on::text, t.estimate_min, t.description, t.priority, t.parent_id,
           array(select c.words || ' ' || c.is_done from public.checklists c where c.task_id = t.id) as checklist,
           app.labels_of(t) as labels, array(select w.person_id from public.task_watchers w where w.task_id = t.id) as watchers,
           (select count(*)::int from public.custom_values v where v.task_id = t.id) as own
         from public.tasks t where t.sequence > 2 and t.project_id = $1 order by t.sequence`,
        [a.projects.desk],
      );
      expect(copy).toMatchObject({
        status: "todo",
        start_on: "2027-02-01",
        due_on: "2027-02-05",
        estimate_min: 60,
        description: "All of them",
        priority: "high",
        checklist: ["Shelf 1 false"],
        labels: ["stock"],
        watchers: [lead.id],
        own: 1,
      });
      expect(subcopy).toMatchObject({ parent_id: copy!.id, status: "todo", due_on: "2027-02-06" });
    });
  });

  it("makes one copy after a pause, not one for each day that passed", async () => {
    await start(async (query, a) => {
      const id = await repeat(query, a, { repeats: "daily" });
      await nextIs(query, id, "2027-02-01");
      await copies(query, "2027-02-04 09:00");
      expect(await made(query)).toMatchObject([{ copy_for: "2027-02-04" }]);
      expect(await next(query, id)).toBe("2027-02-05");
    });
  });

  it("goes on when the finished first one is archived", async () => {
    await start(async (query, a) => {
      const id = await repeat(query, a, { repeats: "daily" });
      await nextIs(query, id, "2027-02-01");
      await query("update public.tasks set status = 'done' where id = $1", [a.task]);
      await asked(query, a.people.lead, "public.task_archive($1, true)", [a.task]);
      await copies(query, "2027-02-01 09:00");
      expect(await made(query)).toMatchObject([{ copy_for: "2027-02-01", status: "todo" }]);
      expect((await page(query, a.people.lead)).recurring).toMatchObject([{ id, code: "P001-TSK-001" }]);
      expect(await refused(query, a.people.lead, "public.recurrence_stop($1)", [id])).toBeUndefined();
    });
  });

  it("leaves the others alone when one of them can't be copied", async () => {
    await start(async (query, a) => {
      const { lead } = a.people;
      const id = await repeat(query, a, { repeats: "daily" });
      const other = await addTask(query, lead, { title: "Water the plants" });
      const second = await repeat(query, a, { repeats: "daily" }, other.id);
      for (const one of [id, second]) await nextIs(query, one, "2027-02-01");
      // A copy for that day is there already, which the database refuses to have twice.
      const double = await addTask(query, lead);
      await query("update public.tasks set recurrence_id = $2, copy_for = '2027-02-01' where id = $1", [double.id, id]);
      const [answer] = await query("select app.make_copies($1) as problem", [inIndia("2027-02-01 09:00")]);
      expect(answer!.problem).toBe(`${id} 23505`);
      expect(await made(query)).toMatchObject([{ id: double.id }, { title: "Water the plants" }]);
      expect(await next(query, id)).toBe("2027-02-01");
      // It waits an hour before it tries again.
      const again = async (at: string) => (await query("select app.make_copies($1) as problem", [inIndia(at)]))[0];
      expect(await again("2027-02-01 09:59")).toEqual({ problem: null });
      await query("update public.tasks set copy_for = null where id = $1", [double.id]);
      expect(await again("2027-02-01 10:00")).toEqual({ problem: null });
      expect(await next(query, id)).toBe("2027-02-02");
    });
  });

  it("never comes back to a day that has its copy", async () => {
    await start(async (query, a) => {
      const { lead } = a.people;
      const id = await repeat(query, a, { repeats: "daily" });
      const [day] = await query<{ far: string; after: string }>(
        `select ((now() at time zone 'Asia/Kolkata')::date + 3)::text as far,
           ((now() at time zone 'Asia/Kolkata')::date + 4)::text as after`,
      );
      await nextIs(query, id, day!.far);
      await copies(query, `${day!.far} 09:00`);
      expect(await made(query)).toHaveLength(1);
      await asked(query, lead, save, [id, { repeats: "after_done", every_days: "1" }, false]);
      const [copy] = await made(query);
      await query("update public.tasks set status = 'done', completed_at = now() where id = $1", [copy!.id]);
      expect(await next(query, id)).toBe(day!.after);
      await asked(query, lead, save, [id, { repeats: "after_done", every_days: "2" }, false]);
      expect(await next(query, id)).toBe(day!.after);
      await asked(query, lead, save, [id, { repeats: "daily" }, false]);
      expect(await next(query, id)).toBe(day!.after);
    });
  });

  it("keeps a copy that is due when only its end is changed", async () => {
    await start(async (query, a) => {
      const id = await repeat(query, a, { repeats: "daily" });
      const [day] = await query<{ today: string }>("select (now() at time zone 'Asia/Kolkata')::date::text as today");
      await nextIs(query, id, day!.today);
      await asked(query, a.people.lead, save, [id, { repeats: "daily", ends_on: "2099-01-01" }, false]);
      expect(await next(query, id)).toBe(day!.today);
    });
  });

  it("tells everyone who gets a part of it, and notes each part in the audit trail", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      const sub = { parent_id: a.task, assignee_id: lead.id };
      await addTask(query, lead, { ...sub, title: "Tell the office" });
      await addTask(query, lead, { ...sub, title: "Tell the shop" });
      const id = await repeat(query, a, { repeats: "daily" });
      await nextIs(query, id, "2027-02-01");
      await query("delete from public.notifications where entity_id = $1", [a.id]);
      await copies(query, "2027-02-01 09:00");
      expect(
        await query(
          "select person_id, facts ->> 'title' as title from public.notifications where entity_id = $1 order by title",
          [a.id],
        ),
      ).toEqual([
        { person_id: employee.id, title: "Count the boxes" },
        { person_id: lead.id, title: "Tell the office" },
      ]);
      expect(
        await query(
          "select count(*)::int as rows from public.audit_log where entity_id = $1 and action = 'Task added' and via = 'system'",
          [a.id],
        ),
      ).toEqual([{ rows: 3 }]);
    });
  });

  it("can't go under another task while it repeats", async () => {
    await start(async (query, a) => {
      const { lead } = a.people;
      const id = await repeat(query, a, { repeats: "daily" });
      const above = await addTask(query, lead, { project_id: a.projects.desk });
      const put = () => refused(query, lead, "public.task_save($1, $2, false)", [a.task, { parent_id: above.id }]);
      const offered = async () =>
        (await asked<{ can_be_parent: Row[] }>(query, lead, "public.task_page('P001-TSK-001')")).can_be_parent.length;
      expect(await offered()).toBe(0);
      expect(await put()).toBe("repeats: parent");
      await asked(query, lead, "public.recurrence_stop($1)", [id]);
      expect(await offered()).toBe(1);
      expect(await put()).toBeUndefined();
    });
  });

  it("makes no copy after its end, of a task in an archived project, or for a locked company", async () => {
    await start(async (query, a) => {
      const id = await repeat(query, a, { repeats: "daily", ends_on: "2027-02-02" });
      await nextIs(query, id, "2027-02-01");
      const none = async (stop: string, back: string) => {
        await query(stop);
        await copies(query, "2027-02-01 09:00");
        expect(await made(query)).toEqual([]);
        await query(back);
      };
      await none("update public.projects set archived_at = now()", "update public.projects set archived_at = null");
      await none(
        "update public.entities set status = 'locked', locked_at = now()",
        "update public.entities set status = 'active', locked_at = null",
      );
      await copies(query, "2027-02-01 09:00");
      await copies(query, "2027-02-02 09:00");
      await copies(query, "2027-02-03 09:00");
      expect(await made(query)).toMatchObject([{ copy_for: "2027-02-01" }, { copy_for: "2027-02-02" }]);
      expect(await next(query, id)).toBeNull();
    });
  });

  it("goes to whoever set it up when its person has left", async () => {
    await start(async (query, a) => {
      const id = await repeat(query, a, { repeats: "daily" });
      await nextIs(query, id, "2027-02-01");
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.employee.id]);
      await copies(query, "2027-02-01 09:00");
      expect(await made(query)).toMatchObject([{ assignee_id: a.people.lead.id }]);
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.lead.id]);
      await copies(query, "2027-02-02 09:00");
      expect((await made(query))[1]).toMatchObject({ assignee_id: a.people.owner.id });
    });
  });

  it("is set up and stopped by those who may change the task", async () => {
    await start(async (query, a, b) => {
      const { lead, employee, outsider, auditor } = a.people;
      await query("delete from public.recurrences");
      const typed = { task_id: a.task, repeats: "weekly" };
      const add = (person: Person, changes: Row = {}, id: string = randomUUID()) =>
        refused(query, person, save, [id, { ...typed, ...changes }, true]);
      expect(await add(outsider)).toBe("not_found");
      expect(await add(b.people.admin)).toBe("not_found");
      expect(await add(auditor)).toBe("not_found");
      expect(await add(lead, { repeats: "hourly" })).toBe("invalid: repeats");
      expect(await add(lead, { repeats: "monthly", on_day: "32" })).toBe("invalid: on_day");
      expect(await add(lead, { repeats: "after_done", every_days: "0" })).toBe("invalid: every_days");
      expect(await add(lead, { ends_on: "2020-01-01" })).toBe("invalid: ends_on");
      const sub = await addTask(query, lead, { parent_id: a.task });
      expect(await add(lead, { task_id: sub.id })).toBe("invalid: task");
      expect((await page(query, lead)).can_repeat.map(({ code }) => code)).toEqual(["P001-TSK-001"]);

      const id = randomUUID();
      expect(await add(employee, {}, id)).toBeUndefined();
      expect(await add(employee, {}, id)).toBeUndefined();
      expect(await add(lead)).toBe("already_added");
      expect(await page(query, lead)).toMatchObject({
        found: 1,
        can_repeat: [],
        recurring: [
          { id, code: "P001-TSK-001", title: "Count the boxes", repeats: "weekly", ends_on: null, may_edit: true },
        ],
      });
      expect(await asked(query, lead, "public.task_page('P001-TSK-001')")).toMatchObject({
        recurring: { id, repeats: "weekly", may_edit: true },
      });
      expect((await page(query, outsider)).recurring).toEqual([]);
      expect(await refused(query, lead, save, [id, { repeats: "daily" }, false])).toBeUndefined();
      expect(await refused(query, outsider, save, [id, { repeats: "daily" }, false])).toBe("not_found");
      expect(await refused(query, outsider, "public.recurrence_stop($1)", [id])).toBe("not_found");
      expect(await refused(query, lead, "public.recurrence_stop($1)", [id])).toBeUndefined();
      expect((await page(query, lead)).found).toBe(0);
      expect(await query("select recurrence_id from public.tasks where id = $1", [a.task])).toEqual([
        { recurrence_id: null },
      ]);
    });
  });
});

describe("a checklist", () => {
  it("is written and ticked by those who may change the task", async () => {
    await start(async (query, a) => {
      const { lead, employee, outsider } = a.people;
      await query("delete from public.checklists");
      const id = randomUUID();
      const add = "public.checklist_item_add($1, $2, $3)";
      expect(await refused(query, employee, add, [id, a.task, "Shelf 1"])).toBeUndefined();
      expect(await refused(query, employee, add, [id, a.task, "Shelf 1"])).toBeUndefined();
      expect(await refused(query, lead, add, [randomUUID(), a.task, "Shelf 2"])).toBeUndefined();
      expect(await refused(query, lead, add, [randomUUID(), a.task, " "])).toBe("invalid: words");
      expect(await refused(query, outsider, add, [randomUUID(), a.task, "Shelf 3"])).toBe("not_found");
      expect(await refused(query, outsider, "public.checklist_item_tick($1, true)", [id])).toBe("not_found");
      expect(await refused(query, employee, "public.checklist_item_tick($1, true)", [id])).toBeUndefined();
      const items = async () =>
        (await asked<{ checklist: Row[] }>(query, lead, "public.task_page('P001-TSK-001')")).checklist;
      expect(await items()).toMatchObject([
        { id, words: "Shelf 1", is_done: true },
        { words: "Shelf 2", is_done: false },
      ]);
      expect(await newest(query, a)).toMatchObject({ action: "Checklist changed" });
      expect(await refused(query, outsider, "public.checklist_item_remove($1)", [id])).toBe("not_found");
      expect(await refused(query, employee, "public.checklist_item_remove($1)", [id])).toBeUndefined();
      expect(await items()).toMatchObject([{ words: "Shelf 2" }]);
      expect(
        await query(
          "select was, now_is from public.task_history where task_id = $1 and field = 'checklist' order by created_at",
          [a.task],
        ),
      ).toEqual([
        { was: null, now_is: "Shelf 1" },
        { was: null, now_is: "Shelf 2" },
        { was: "Shelf 1", now_is: "done" },
        { was: "Shelf 1", now_is: null },
      ]);
      await query(
        `insert into public.checklists (entity_id, task_id, words, place)
         select $1, $2, 'Shelf ' || n, n from generate_series(3, 101) n`,
        [a.id, a.task],
      );
      expect(await refused(query, employee, add, [randomUUID(), a.task, "One more"])).toBe("limit_reached");
    });
  });
});

describe("a task that waits for another", () => {
  it("can't end up waiting for itself", async () => {
    await start(async (query, a, b) => {
      const { lead, employee, outsider } = a.people;
      await query("delete from public.task_dependencies where entity_id = $1", [a.id]);
      const add = "public.dependency_add($1, $2)";
      const task = async () => (await addTask(query, lead, { project_id: a.projects.desk })).id;
      const [second, third] = [await task(), await task()];
      expect(await refused(query, lead, add, [a.task, second])).toBeUndefined();
      expect(await refused(query, lead, add, [a.task, second])).toBeUndefined();
      expect(await refused(query, lead, add, [second, a.task])).toBe("circle");
      expect(await refused(query, lead, add, [second, third])).toBeUndefined();
      expect(await refused(query, lead, add, [third, a.task])).toBe("circle");
      expect(await refused(query, lead, add, [third, third])).toBe("circle");
      expect(await refused(query, lead, add, [third, b.task])).toBe("invalid: blocked_by");
      expect(await refused(query, outsider, add, [a.task, third])).toBe("not_found");
      type Page = { blocked_by: Row[]; hidden_blockers: number; can_block: Row[] };
      const page = (person: Person) => asked<Page>(query, person, "public.task_page('P001-TSK-001')");
      expect(await page(lead)).toMatchObject({
        blocked_by: [{ id: second, code: "P001-TSK-002", status: "todo" }],
        hidden_blockers: 0,
      });
      expect((await page(lead)).can_block.map(({ code }) => code)).toEqual(["P001-TSK-003"]);
      // The employee has only the first one, and hears of the other no more than that it exists.
      expect(await page(employee)).toMatchObject({ blocked_by: [], hidden_blockers: 1 });
      const said = async (person: Person) =>
        (await asked<{ history: Row[] }>(query, person, "public.task_page('P001-TSK-001')")).history.filter(
          ({ field }) => field === "blocked_by",
        );
      expect(await said(lead)).toMatchObject([{ was: null, now_is: "P001-TSK-002" }]);
      expect(await said(employee)).toMatchObject([{ was: null, now_is: "" }]);
      expect(
        await query("select now_is from public.task_history where task_id = $1 and field = 'blocked_by'", [a.task]),
      ).toEqual([{ now_is: second }]);
      expect(await refused(query, lead, "public.dependency_remove($1, $2)", [a.task, second])).toBeUndefined();
      expect((await page(lead)).blocked_by).toEqual([]);
    });
  });
});

describe("fields, types and skills", () => {
  type Page = { may_edit: boolean; fields: Row[]; types: Row[]; skills: Row[] };
  const page = (query: Query, person: Person) => asked<Page>(query, person, "public.fields_page()");

  it("are read by everyone but Employees, and changed by Admins", async () => {
    await start(async (query, a, b) => {
      const { admin, lead, employee, auditor } = a.people;
      await query("delete from public.custom_values");
      await query("delete from public.custom_fields");
      await query("delete from public.skills");
      expect(await refused(query, employee, "public.fields_page()")).toBe("forbidden");
      expect(await page(query, auditor)).toMatchObject({ may_edit: false });
      expect(await page(query, lead)).toMatchObject({ may_edit: false });
      const field = { name: "Container no.", kind: "text", projects: ["P001"] };
      const save = (person: Person, typed: Row, id: string = randomUUID(), isNew = true) =>
        refused(query, person, "public.field_save($1, $2, $3)", [id, typed, isNew]);
      expect(await save(lead, field)).toBe("forbidden");
      const id = randomUUID();
      expect(await save(admin, field, id)).toBeUndefined();
      expect(await save(admin, field, id)).toBeUndefined();
      expect(await save(admin, { ...field, name: "container NO." })).toBe("duplicate: name");
      expect(await save(admin, { ...field, name: "" })).toBe("invalid: name");
      expect(await save(admin, { ...field, name: "Port", kind: "colour" })).toBe("invalid: kind");
      expect(await save(admin, { ...field, name: "Port", kind: "choice", choices: [] })).toBe("invalid: choices");
      expect(await save(admin, { ...field, name: "Port", projects: ["P099"] })).toBe("invalid: projects");
      expect(await save(admin, { ...field, name: "Port", projects: [] })).toBe("invalid: projects");
      expect(await save(b.people.admin, field, id, false)).toBe("not_found");
      expect(
        await save(admin, { name: "Port", kind: "choice", choices: ["Mumbai", "Kochi"], projects: null }),
      ).toBeUndefined();
      expect((await page(query, lead)).fields).toMatchObject([
        { id, name: "Container no.", kind: "text", projects: ["P001"], tasks: 0 },
        { name: "Port", kind: "choice", choices: ["Mumbai", "Kochi"], projects: [] },
      ]);

      const type = "public.task_type_save($1, $2, $3)";
      const shipment = randomUUID();
      expect(await refused(query, lead, type, [shipment, "Shipment", true])).toBe("forbidden");
      expect(await refused(query, admin, type, [shipment, "Shipment", true])).toBeUndefined();
      expect(await refused(query, admin, type, [randomUUID(), "TASK", true])).toBe("duplicate: name");
      const { Task } = await types(query, a);
      expect(await refused(query, admin, type, [Task, "Job", false])).toBe("fixed");
      expect((await page(query, admin)).types).toMatchObject([
        { name: "Task", is_fixed: true },
        { name: "Subtask", is_fixed: true },
        { name: "Milestone", is_fixed: true },
        { name: "Shipment", is_fixed: false },
      ]);

      const skill = "public.skill_save($1, $2, $3)";
      const tally = randomUUID();
      expect(await refused(query, lead, skill, [tally, "Tally", true])).toBe("forbidden");
      expect(await refused(query, admin, skill, [tally, "Tally", true])).toBeUndefined();
      expect(await refused(query, admin, skill, [randomUUID(), "tally", true])).toBe("duplicate: name");
      expect((await page(query, admin)).skills).toEqual([{ id: tally, name: "Tally" }]);
      expect(await refused(query, lead, "public.skill_remove($1)", [tally])).toBe("forbidden");
      expect(await refused(query, admin, "public.skill_remove($1)", [tally])).toBeUndefined();
      expect((await page(query, admin)).skills).toEqual([]);
    });
  });

  it("stay on the projects that an Admin without Work can't see", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      const id = randomUUID();
      const save = (projects: string[], isNew = false) =>
        asked(query, admin, "public.field_save($1, $2, $3)", [id, { name: "Seal no.", kind: "text", projects }, isNew]);
      await save(["P001"], true);
      await query("update public.users set has_work_login = false where id = $1", [admin.id]);
      const shown = (await page(query, admin)).fields.find((field) => field.id === id);
      expect(shown).toMatchObject({ is_everywhere: false, projects: [], other_projects: 1 });
      await save([]);
      expect(
        await query(
          "select p.code from public.custom_fields f join public.projects p on p.id = any (f.project_ids) where f.id = $1",
          [id],
        ),
      ).toEqual([{ code: "P001" }]);
    });
  });

  it("belong to no project after the last one was deleted, until someone chooses all", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      const id = randomUUID();
      const save = (projects: string[] | null, isNew = false) =>
        asked(query, admin, "public.field_save($1, $2, $3)", [id, { name: "Seal no.", kind: "text", projects }, isNew]);
      const extra = randomUUID();
      const code = await asked<string>(query, admin, "public.project_save($1, $2, true)", [extra, { name: "Extra" }]);
      await save([code], true);
      await asked(query, admin, "public.project_delete($1)", [extra]);
      const used = async () =>
        (await query("select project_ids from public.custom_fields where id = $1", [id]))[0]!.project_ids;
      await save([]);
      expect(await used()).toEqual([]);
      await save(null);
      expect(await used()).toBeNull();
    });
  });

  it("keep Task, Subtask and Milestone, and whatever is in use", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const remove = (id: unknown) => refused(query, admin, "public.task_type_remove($1)", [id]);
      const known = await types(query, a);
      for (const name of ["Task", "Subtask", "Milestone"]) expect(await remove(known[name])).toBe("fixed");
      const id = randomUUID();
      await asked(query, admin, "public.task_type_save($1, 'Shipment', true)", [id]);
      expect(await refused(query, lead, "public.task_type_remove($1)", [id])).toBe("forbidden");
      await query("update public.tasks set type_id = $1 where id = $2", [id, a.task]);
      expect(await remove(id)).toBe("in_use");
      await query("update public.tasks set type_id = $1 where id = $2", [known.Task, a.task]);
      const template = randomUUID();
      const boards = [{ name: "Main", tasks: [{ title: "Load it", type_id: id }] }];
      await asked(query, admin, "public.template_save($1, $2, true)", [template, { name: "Shipping", boards }]);
      expect(await remove(id)).toBe("in_use");
      await asked(query, admin, "public.template_remove($1)", [template]);
      expect(await remove(id)).toBeUndefined();

      const [field] = await query("select id from public.custom_fields where entity_id = $1", [a.id]);
      expect(await refused(query, lead, "public.field_remove($1)", [field!.id])).toBe("forbidden");
      expect(await refused(query, admin, "public.field_remove($1)", [field!.id])).toBe("in_use");
      await query("delete from public.custom_values where entity_id = $1", [a.id]);
      expect(await refused(query, admin, "public.field_remove($1)", [field!.id])).toBeUndefined();
    });
  });

  it("are filled in on the tasks they are meant for", async () => {
    await start(async (query, a, b) => {
      const { admin, lead } = a.people;
      await query("delete from public.custom_values where entity_id = $1", [a.id]);
      await query("delete from public.custom_fields where entity_id = $1", [a.id]);
      const add = async (typed: Row) => {
        const id = randomUUID();
        await asked(query, admin, "public.field_save($1, $2, true)", [id, { projects: null, ...typed }]);
        return id;
      };
      const container = await add({ name: "Container no.", kind: "text", projects: ["P001"] });
      const port = await add({ name: "Port", kind: "choice", choices: ["Mumbai", "Kochi"] });
      const weight = await add({ name: "Weight", kind: "number" });
      const sails = await add({ name: "Sails on", kind: "date" });
      const elsewhere = await add({ name: "Elsewhere", kind: "text", projects: ["P002"] });
      const fill = (fields: Row, id = a.task) =>
        refused(query, lead, "public.task_save($1, $2, false)", [id, { fields }]);
      expect(
        await fill({ [container]: "TGHU 1", [port]: "Kochi", [weight]: "12.5", [sails]: "2027-01-05" }),
      ).toBeUndefined();
      const own = async () =>
        (await asked<{ fields: Row[] }>(query, lead, "public.task_page('P001-TSK-001')")).fields.map(
          ({ name, value }) => [name, value],
        );
      expect(await own()).toEqual([
        ["Container no.", "TGHU 1"],
        ["Port", "Kochi"],
        ["Sails on", "2027-01-05"],
        ["Weight", "12.5"],
      ]);
      expect(await fill({ [port]: "Atlantis" })).toBe(`invalid: own ${port}`);
      expect(await fill({ [weight]: "heavy" })).toBe(`invalid: own ${weight}`);
      expect(await fill({ [sails]: "soon" })).toBe(`invalid: own ${sails}`);
      expect(await fill({ [container]: "x".repeat(501) })).toBe(`invalid: own ${container}`);
      expect(await fill({ [elsewhere]: "Here" })).toBe("invalid: fields");
      const [theirs] = await query("select id from public.custom_fields where entity_id = $1", [b.id]);
      expect(await fill({ [theirs!.id as string]: "Here" })).toBe("invalid: fields");
      const offer = (...choices: string[]) =>
        refused(query, admin, "public.field_save($1, $2, false)", [port, { name: "Port", choices, projects: null }]);
      expect(await offer("Mumbai", "Cochin")).toBe("in_use: choices");
      expect(await offer("Kochi", "Tuticorin")).toBeUndefined();
      // A comma stands for the point only where it can't mean thousands.
      expect(await fill({ [weight]: "1,250" })).toBe(`invalid: own ${weight}`);
      expect(await fill({ [weight]: "12,75" })).toBeUndefined();
      expect(await own()).toContainEqual(["Weight", "12.75"]);
      expect(await fill({ [container]: null })).toBeUndefined();
      expect(await own()).toContainEqual(["Container no.", null]);
      expect(
        await query(
          "select was, now_is from public.task_history where task_id = $1 and field = 'own_field' and was like '%TGHU%'",
          [a.task],
        ),
      ).toEqual([{ was: "Container no.: TGHU 1", now_is: "Container no.: —" }]);
      const alone = await addTask(query, lead);
      expect(await fill({ [container]: "X" }, alone.id)).toBe("invalid: fields");
      expect(await fill({ [port]: "Tuticorin" }, alone.id)).toBeUndefined();
    });
  });
});

describe("feedback on a finished task", () => {
  it("is 1 to 5, once it is done", async () => {
    await start(async (query, a) => {
      const { lead, outsider } = a.people;
      const give = (person: Person, score: number) =>
        refused(query, person, "public.task_feedback($1, $2)", [a.task, score]);
      expect(await give(lead, 4)).toBe("not_done");
      await query("update public.tasks set status = 'done' where id = $1", [a.task]);
      expect(await give(lead, 6)).toBe("invalid: score");
      expect(await give(outsider, 4)).toBe("not_found");
      expect(await give(lead, 4)).toBeUndefined();
      expect(await asked(query, lead, "public.task_page('P001-TSK-001')")).toMatchObject({ feedback: 4 });
      expect(await newest(query, a)).toMatchObject({ action: "Task feedback given" });
    });
  });
});

describe("old work", () => {
  it("moves aside and comes back", async () => {
    await start(async (query, a) => {
      const { lead, employee, outsider } = a.people;
      await query("update public.tasks set archived_at = null");
      await query("update public.tasks set archived_at = now() - interval '1 day' where id = $1", [a.task]);
      await query("update public.projects set archived_at = now() where id = $1", [a.projects.desk]);
      type Page = { found: number; items: Row[] };
      const page = (person: Person) => asked<Page>(query, person, "public.archive_page()");
      expect(await page(lead)).toMatchObject({
        found: 2,
        items: [
          { kind: "project", code: "P001", name: "P001 work", may_restore: true },
          { kind: "task", code: "P001-TSK-001", name: "Count the boxes", may_restore: true },
        ],
      });
      expect((await page(employee)).items).toMatchObject([
        { kind: "project", may_restore: false },
        { kind: "task", may_restore: true },
      ]);
      expect(await page(outsider)).toEqual({ found: 0, items: [], today: expect.any(String) });
    });
  });

  it("can be deleted only when nobody logged time on it", async () => {
    await start(async (query, a) => {
      const { admin, lead, employee, outsider } = a.people;
      const remove = (person: Person, id = a.projects.desk) =>
        refused(query, person, "public.project_delete($1)", [id]);
      expect(await remove(employee)).toBe("not_yours");
      expect(await remove(outsider)).toBe("not_found");
      expect(await remove(lead)).toBe("has_time");
      await query("delete from public.timer_segments where entity_id = $1", [a.id]);
      await query("delete from public.timer_entries where entity_id = $1", [a.id]);
      const child = randomUUID();
      await asked(query, admin, "public.project_save($1, $2, true)", [
        child,
        { name: "Part of it", parent_id: a.projects.desk },
      ]);
      expect(await remove(lead)).toBe("has_children");
      expect(await remove(admin, child)).toBeUndefined();
      const [file] = await query("select path from public.task_files where task_id = $1", [a.task]);
      await query(
        "insert into public.saved_views (entity_id, person_id, name, layout, show, project_id, board_id) values ($1, $2, 'Desk', 'board', 'all', $3, $4)",
        [a.id, lead.id, a.projects.desk, a.boards.desk],
      );
      expect(await remove(lead)).toBeUndefined();
      expect(await query("select from public.tasks where project_id = $1", [a.projects.desk])).toEqual([]);
      expect(await query("select from public.projects where id = $1", [a.projects.desk])).toEqual([]);
      expect(await query("select path from app.old_files where path = $1", [file!.path])).toHaveLength(1);
      expect(
        await query("select from public.notifications where entity_id = $1 and link = '/task-P001-TSK-001'", [a.id]),
      ).toEqual([]);
      expect(await newest(query, a)).toMatchObject({ action: "Project deleted", detail: "P001 P001 work" });
      expect(await query("select code from public.projects where entity_id = $1", [a.id])).toEqual([{ code: "P002" }]);
    });
  });
});

describe("the org chart", () => {
  it("follows the reporting manager, without the people who left", async () => {
    await start(async (query, a) => {
      const { owner, admin, manager, lead, employee, outsider, auditor } = a.people;
      const reports = (person: Person, to: Person) =>
        query("update public.users set reporting_manager_id = $2 where id = $1", [person.id, to.id]);
      for (const person of [admin, manager, outsider, auditor]) await reports(person, owner);
      await reports(lead, manager);
      await reports(employee, lead);
      type One = { id: string; manager: string | null };
      const chart = () => asked<One[]>(query, employee, "public.org_chart()");
      const above = async () => Object.fromEntries((await chart()).map((one) => [one.id, one.manager]));
      expect(await above()).toEqual({
        [owner.id]: null,
        [admin.id]: owner.id,
        [manager.id]: owner.id,
        [outsider.id]: owner.id,
        [auditor.id]: owner.id,
        [lead.id]: manager.id,
        [employee.id]: lead.id,
      });
      expect((await chart())[0]).toEqual({
        id: expect.any(String),
        name: expect.any(String),
        title: null,
        manager: null,
      });
      // Whoever reported to someone who left stands under the next one up.
      await query("update public.users set status = 'deactivated' where id = $1", [lead.id]);
      expect(await above()).toMatchObject({ [employee.id]: manager.id });
      expect(await above()).not.toHaveProperty(lead.id);
    });
  });
});
