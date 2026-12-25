import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, type Query, type Row } from "./client";
import { addTask, asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const start = withTwoCustomers(pool);

const codes = (list: Row[]) => list.map((one) => one.code);
/** A day before or after today, where the made-up companies are. */
const day = async (query: Query, away: number) =>
  (
    await query<{ day: string }>("select ((now() at time zone 'Asia/Kolkata')::date + $1::int)::text as day", [away])
  )[0]!.day;

describe("the four views", () => {
  type Page = { found: number; counts: Row; tasks: Row[]; views: Row[] };
  const page = (query: Query, person: Person, ...values: unknown[]) =>
    asked<Page>(query, person, `public.tasks_page(${values.map((_, place) => `$${place + 1}`).join(", ")})`, values);

  it("get the same tasks, with how many of each status there are on all pages", async () => {
    await start(async (query, a) => {
      const { lead } = a.people;
      for (const status of ["todo", "todo", "in_review", "done"])
        await addTask(query, lead, { project_id: a.projects.desk, status });
      const first = await page(query, lead, "all", null, null, 1, 2);
      expect(first).toMatchObject({ found: 5, counts: { todo: 3, in_progress: 0, in_review: 1, done: 1 } });
      expect(first.tasks).toHaveLength(2);
      expect(codes((await page(query, lead, "all", null, null, 3, 2)).tasks)).toEqual(["P001-TSK-005"]);
      await asked(query, a.people.employee, "public.task_move($1, 'done')", [a.task]);
      expect(codes((await page(query, lead, "all", null, null, 1, 3, true)).tasks)).toEqual([
        "P001-TSK-002",
        "P001-TSK-003",
        "P001-TSK-004",
      ]);
      expect(await refused(query, lead, "public.tasks_page('all', null, null, 1, 201)")).toBe("invalid: per_page");
    });
  });

  it("say which tasks the person may move", async () => {
    await start(async (query, a) => {
      const { lead, employee, manager, auditor } = a.people;
      await query("update public.projects set owner_id = $1 where id = $2", [employee.id, a.projects.sales]);
      await addTask(query, manager, { project_id: a.projects.sales });
      const may = async (person: Person) => (await page(query, person)).tasks.map((task) => task.may_edit);
      expect(await may(lead)).toEqual([true, true]);
      // The Employee owns the second project, which opens its tasks and changes none.
      expect(await may(employee)).toEqual([true, false]);
      const [scope] = await query("insert into public.scope_sets (entity_id) values ($1) returning id", [a.id]);
      await query("update public.users set scope_set_id = $1 where id = $2", [scope!.id, auditor.id]);
      await query(
        "insert into public.scope_items (entity_id, scope_set_id, side, kind) values ($1, $2, 'include', 'all')",
        [a.id, scope!.id],
      );
      expect(await may(auditor)).toEqual([false, false]);
      expect(await refused(query, auditor, "public.task_move($1, 'done')", [a.task])).toBe("not_yours");
      expect(await query("select status from public.tasks where id = $1", [a.task])).toEqual([{ status: "todo" }]);
    });
  });

  it("show a card that someone moved to everyone else", async () => {
    await start(async (query, a) => {
      await asked(query, a.people.employee, "public.task_move($1, 'done')", [a.task]);
      expect((await page(query, a.people.lead)).tasks).toMatchObject([{ code: "P001-TSK-001", status: "done" }]);
    });
  });

  it("can be saved under a name, for their maker only", async () => {
    await start(async (query, a, b) => {
      const { lead, employee, manager } = a.people;
      const view = {
        name: "Desk board",
        layout: "board",
        show: "week",
        project_id: a.projects.desk,
        board_id: a.boards.desk,
      };
      const id = randomUUID();
      const save = (person: Person, values: Row, own: string = randomUUID()) =>
        refused(query, person, "public.saved_view_save($1, $2)", [own, values]);
      expect(await save(lead, view, id)).toBeUndefined();
      expect(await save(lead, view, id)).toBeUndefined();
      expect((await page(query, lead)).views).toEqual([
        { id, name: "Desk board", layout: "board", show: "week", project: "P001", board: a.boards.desk },
      ]);
      expect((await page(query, lead, "all", a.projects.sales)).views).toEqual([]);
      expect((await page(query, employee)).views).toMatchObject([{ name: "Late ones" }]);
      expect((await page(query, manager)).views).toEqual([]);
      // The same name again means the newer view.
      expect(await save(lead, { ...view, name: "desk BOARD", layout: "gantt" })).toBeUndefined();
      expect((await page(query, lead)).views).toMatchObject([{ name: "desk BOARD", layout: "gantt" }]);

      expect(await save(lead, { ...view, name: " " })).toBe("invalid: name");
      expect(await save(lead, { ...view, layout: "wall" })).toBe("invalid: layout");
      expect(await save(lead, { ...view, show: null })).toBe("invalid: show");
      expect(await save(lead, { ...view, project_id: b.projects.desk })).toBe("invalid: project");
      expect(await save(lead, { ...view, board_id: a.boards.sales })).toBe("invalid: board");
      const [theirs] = await query("select id from public.saved_views where person_id = $1", [employee.id]);
      expect(await save(lead, view, theirs!.id as string)).toBe("not_found");
      await asked(query, lead, "public.saved_view_remove($1)", [theirs!.id]);
      expect((await page(query, employee)).views).toHaveLength(1);
      await asked(query, employee, "public.saved_view_remove($1)", [theirs!.id]);
      expect((await page(query, employee)).views).toEqual([]);
    });
  });

  it("can be 30 for each person", async () => {
    await start(async (query, a) => {
      const { outsider } = a.people;
      await query(
        `insert into public.saved_views (entity_id, person_id, name, layout, show)
         select $1, $2, 'View ' || n, 'list', 'all' from generate_series(1, 30) n`,
        [a.id, outsider.id],
      );
      const save = (name: string) =>
        refused(query, outsider, "public.saved_view_save($1, $2)", [
          randomUUID(),
          { name, layout: "list", show: "all" },
        ]);
      expect(await save("One more")).toBe("limit_reached");
      expect(await save("View 7")).toBeUndefined();
      // Views of a project that is out of sight aren't shown, so they can't stand in the way.
      await query("update public.saved_views set project_id = $1 where person_id = $2 and name <> 'View 7'", [
        a.projects.sales,
        outsider.id,
      ]);
      expect((await page(query, outsider)).views).toHaveLength(1);
      expect(await save("One more")).toBeUndefined();
    });
  });
});

describe("the dashboard", () => {
  it("counts only the projects and tasks the person sees", async () => {
    await start(async (query, a) => {
      const { admin, lead, outsider } = a.people;
      const type = "(select id from public.task_types where entity_id = $1 and name = 'Task')";
      // Ten projects that the lead sees, and one that they don't. Three of the ten are late, and so is the other one.
      for (const [number, team, away] of [
        ...[3, 4, 5, 6, 7, 8, 9, 10].map((n) => [n, a.teams.desk, n < 6 ? -n : n]),
        [11, null, -1],
      ] as [number, string | null, number][])
        await query(
          `with project as (
             insert into public.projects (entity_id, code, name, team_id, owner_id, last_task)
             values ($1, 'P0' || lpad($2::text, 2, '0'), 'Project ' || $2, $3, $4, 1) returning *),
           board as (
             insert into public.boards (entity_id, project_id, name, place) select $1, id, 'Main', 1 from project returning *)
           insert into public.tasks (entity_id, project_id, board_id, sequence, code, type_id, title, assignee_id, due_on)
           select $1, b.project_id, b.id, 1, p.code || '-TSK-001', ${type}, 'Late or not', $4, $5::date
           from board b join project p on p.id = b.project_id`,
          [a.id, number, team, admin.id, await day(query, away)],
        );
      const home = await asked<Row & { listed: Row[]; upcoming: Row[]; late: Row[] }>(
        query,
        lead,
        "public.work_home()",
      );
      expect(home).toMatchObject({
        projects: 10,
        active: 10,
        completed: 0,
        on_hold: 0,
        overdue_projects: 3,
        tasks: 9,
        done: 0,
        people: 2,
        overdue: 3,
        due_this_week: 1,
        may_create: true,
      });
      expect(home.listed).toHaveLength(10);
      expect(codes(home.late)).toEqual(["P005-TSK-001", "P004-TSK-001", "P003-TSK-001"]);
      expect(home.upcoming).toMatchObject([{ code: "P006-TSK-001", title: "Late or not", assignee: "admin Test" }]);
      expect(await asked(query, outsider, "public.work_home()")).toMatchObject({
        projects: 0,
        tasks: 0,
        listed: [],
        may_create: false,
      });
    });
  });

  it("shows how far each project is, and leaves out what is finished or archived", async () => {
    await start(async (query, a) => {
      const { lead } = a.people;
      const due_on = await day(query, -2);
      const task = await addTask(query, lead, { project_id: a.projects.desk, due_on });
      const home = () => asked<Row & { listed: Row[] }>(query, lead, "public.work_home()");
      expect(await home()).toMatchObject({ overdue_projects: 1, overdue: 1 });
      await asked(query, lead, "public.task_move($1, 'done')", [task.id]);
      expect(await home()).toMatchObject({ overdue_projects: 0, overdue: 0, tasks: 2, done: 1 });
      expect((await home()).listed[0]).toMatchObject({ code: "P001", tasks: 2, done: 1, owner: "lead Test" });
      await asked(query, lead, "public.project_archive($1, true)", [a.projects.desk]);
      expect(await home()).toMatchObject({ projects: 1, tasks: 0 });
    });
  });
});

describe("My Work", () => {
  type Mine = { found: number; counts: Row; tasks: Row[]; projects: Row[] };
  const mine = (query: Query, person: Person, tab = "open") => asked<Mine>(query, person, "public.my_work($1)", [tab]);

  it("has the person's own tasks, the soonest first, and what they watch or marked", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      await addTask(query, employee, { title: "Later", due_on: await day(query, 5) });
      await addTask(query, employee, { title: "Sooner", due_on: await day(query, 1), project_id: a.projects.desk });
      const finished = await addTask(query, employee, { title: "Finished", status: "done" });
      const open = await mine(query, employee);
      expect(open).toMatchObject({ found: 3, counts: { open: 3, watching: 0, favourites: 1, done: 1 } });
      expect(open.tasks).toMatchObject([
        { title: "Sooner", project: "P001 work", is_favourite: false },
        { title: "Later", project: null },
        { title: "Count the boxes", is_favourite: true },
      ]);
      expect(open.projects).toEqual([{ code: "P001", name: "P001 work" }]);
      expect(codes((await mine(query, employee, "done")).tasks)).toEqual([finished.code]);
      expect(await mine(query, lead)).toMatchObject({ found: 0, counts: { open: 0, watching: 1 } });
      expect(codes((await mine(query, lead, "watching")).tasks)).toEqual(["P001-TSK-001"]);
      expect(await refused(query, lead, "public.my_work('all')")).toBe("invalid: tab");
    });
  });

  it("marks a task that the person sees, and no other", async () => {
    await start(async (query, a) => {
      const { lead, employee, outsider } = a.people;
      const mark = (person: Person, on: boolean) =>
        refused(query, person, "public.task_favourite($1, $2)", [a.task, on]);
      expect(await mark(outsider, true)).toBe("not_found");
      expect(await mark(lead, true)).toBeUndefined();
      expect(await mark(lead, true)).toBeUndefined();
      expect(codes((await mine(query, lead, "favourites")).tasks)).toEqual(["P001-TSK-001"]);
      expect(await mark(employee, false)).toBeUndefined();
      expect((await mine(query, employee, "favourites")).tasks).toEqual([]);
      expect((await mine(query, lead, "favourites")).tasks).toHaveLength(1);
      // Once it is out of sight, the mark shows nothing.
      await query("delete from public.team_members where user_id = $1", [employee.id]);
      await query("update public.projects set team_id = null, owner_id = $1 where id = $2", [
        a.people.admin.id,
        a.projects.desk,
      ]);
      await query("update public.tasks set created_by = null where id = $1", [a.task]);
      expect((await mine(query, lead, "favourites")).counts).toMatchObject({ favourites: 0 });
    });
  });
});

describe("My projects on My Work", () => {
  it("has 50 at most", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await query(
        `with project as (
           insert into public.projects (entity_id, code, name, team_id, owner_id, last_task)
           select $1, 'P' || n, 'Project ' || n, $2, $3, 1 from generate_series(100, 159) n returning *),
         board as (
           insert into public.boards (entity_id, project_id, name, place) select $1, id, 'Main', 1 from project returning *)
         insert into public.tasks (entity_id, project_id, board_id, sequence, code, type_id, title, assignee_id)
         select $1, b.project_id, b.id, 1, p.code || '-TSK-001',
           (select id from public.task_types where entity_id = $1 and name = 'Task'), 'One of many', $3
         from board b join project p on p.id = b.project_id`,
        [a.id, a.teams.desk, employee.id],
      );
      const { projects } = await asked<{ projects: Row[] }>(query, employee, "public.my_work()");
      expect(projects).toHaveLength(50);
    });
  });
});

describe("the page a person starts on", () => {
  it("is the summary for those who monitor, My Work for others who have Work, and else their profile", async () => {
    await start(async (query, a) => {
      const starts = async (person: Person) => [
        await asked<string | null>(query, person, "public.starts_at()"),
        // For the website that is live while this one arrives.
        await asked<boolean | null>(query, person, "public.starts_in_work()"),
      ];
      expect(await starts(a.people.employee)).toEqual(["work", true]);
      for (const who of ["owner", "manager", "auditor"] as const)
        expect(await starts(a.people[who])).toEqual(["monitor", false]);
      await query("update public.users set has_work_login = false where id = $1", [a.people.employee.id]);
      expect(await starts(a.people.employee)).toEqual(["profile", false]);
    });
  });
});

describe("search", () => {
  type Found = Record<"people" | "devices" | "tasks", { found: number; listed: Row[] } | null>;
  const search = (query: Query, person: Person, words: string) =>
    asked<Found>(query, person, "public.search_all($1)", [words]);

  it("finds people, devices and tasks by name and by number", async () => {
    await start(async (query, a: Customer) => {
      const { admin } = a.people;
      expect(await search(query, admin, " COUNT the ")).toMatchObject({
        people: { found: 0, listed: [] },
        devices: { found: 0, listed: [] },
        tasks: { found: 1, listed: [{ code: "P001-TSK-001", title: "Count the boxes" }] },
      });
      expect((await search(query, admin, "tsk-001")).tasks!.found).toBe(1);
      expect((await search(query, admin, "employee t")).people!.listed).toMatchObject([{ name: "employee Test" }]);
      expect((await search(query, admin, "DEV-")).devices!.found).toBeGreaterThan(0);
      // Letters that mean something in a pattern mean themselves.
      expect((await search(query, admin, "%")).tasks!.found).toBe(0);
      expect((await search(query, admin, "  ")).people!.found).toBe(0);
    });
  });

  it("looks at usernames only for those who may read them", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      await query("update public.user_logins set username = 'zq.secret' where user_id = $1", [employee.id]);
      const change = (what: string) => query(what, [a.id, lead.id]).then(() => search(query, lead, "zq.secret"));
      const role = "(select role_id from public.users where id = $2)";
      const without = await change(
        `delete from public.role_permissions where entity_id = $1 and role_id = ${role} and permission = 'masters.view'`,
      );
      expect(without.people!.found).toBe(0);
      const having = await change(
        `insert into public.role_permissions (entity_id, role_id, permission) values ($1, ${role}, 'masters.view')`,
      );
      expect(having.people!.listed).toMatchObject([{ name: "employee Test" }]);
    });
  });

  it("gives no hint of what the person can't see", async () => {
    await start(async (query, a, b) => {
      const { employee, outsider, lead } = a.people;
      const nothing = await search(query, outsider, "no such thing");
      expect(await search(query, outsider, "Count the boxes")).toEqual(nothing);
      expect(await search(query, outsider, "P001-TSK-001")).toEqual(nothing);
      expect((await search(query, employee, "Count")).tasks!.found).toBe(1);
      // An Employee gets tasks only.
      expect(await search(query, employee, "Test")).toMatchObject({ people: null, devices: null });
      const seen = (await search(query, lead, "Test")).people!.listed.map((one) => one.name);
      expect(seen).toEqual(["employee Test", "lead Test"]);
      expect((await search(query, b.people.admin, "Count")).tasks!.found).toBe(1);
    });
  });

  it("leaves tasks out for someone without a Work login", async () => {
    await start(async (query, a) => {
      await query("update public.users set has_work_login = false where id = $1", [a.people.admin.id]);
      expect(await search(query, a.people.admin, "Count")).toMatchObject({ tasks: null, people: { found: 0 } });
      expect(await as(query, a.people.admin.signIn, () => query("select from public.saved_views"))).toEqual([]);
    });
  });
});
