import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, call, createPool, refusal, trial, type Query, type Row } from "./client";
import { createTwoCustomers, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const start = (work: (query: Query, a: Customer, b: Customer) => Promise<void>) =>
  trial(pool, async (query) => {
    const { a, b } = await createTwoCustomers(query);
    await work(query, a, b);
  });
const asked = <T = unknown>(query: Query, person: Person, sql: string, values: unknown[] = []) =>
  as(query, person.signIn, () => call<T>(query, sql, values));
const refused = (query: Query, person: Person, sql: string, values: unknown[] = []) =>
  as(query, person.signIn, () => refusal(query, `select ${sql}`, values));
const newestAudit = async (query: Query, customer: Customer) =>
  (
    await query<Row>(
      "select action, detail, before_after from public.audit_log where entity_id = $1 order by created_at desc, cmin::text::bigint desc limit 1",
      [customer.id],
    )
  )[0]!;

const saveProject = "public.project_save($1, $2, $3)";
const saveTask = "public.task_save($1, $2, $3)";
const comment = "public.comment_add($1, $2, $3, $4)";

const newProject = (a: Customer, changes: Row = {}) => ({
  name: "Spring catalogue",
  code: "",
  parent_id: null,
  client_id: a.client,
  team_id: a.teams.sales,
  start_on: "2026-12-23",
  due_on: "2027-01-31",
  is_billable: true,
  ...changes,
});
const newTask = (person: Person, changes: Row = {}) => ({
  title: "Call the printer",
  assignee_id: person.id,
  ...changes,
});
const addProject = async (query: Query, a: Customer, person: Person, changes: Row = {}) => {
  const id = randomUUID();
  const code = await asked<string>(query, person, saveProject, [id, newProject(a, changes), true]);
  return { id, code };
};
const addTask = async (query: Query, person: Person, changes: Row = {}) => {
  const id = randomUUID();
  const code = await asked<string>(query, person, saveTask, [id, newTask(person, changes), true]);
  return { id, code };
};
const boardOf = async (query: Query, project: string) =>
  (await query<{ id: string }>("select id from public.boards where project_id = $1 order by place", [project]))[0]!.id;

/** Opens the whole company to a person who sees by scope. */
async function seesAll(query: Query, a: Customer, person: Person) {
  const [scope] = await query("insert into public.scope_sets (entity_id) values ($1) returning id", [a.id]);
  await query("update public.users set scope_set_id = $1 where id = $2", [scope!.id, person.id]);
  await query(
    "insert into public.scope_items (entity_id, scope_set_id, side, kind) values ($1, $2, 'include', 'all')",
    [a.id, scope!.id],
  );
}

type TasksPage = { found: number; tasks: { code: string }[] };
const tasksSeen = async (query: Query, person: Person, show = "all", project: string | null = null) =>
  (await asked<TasksPage>(query, person, "public.tasks_page($1, $2)", [show, project])).tasks.map((task) => task.code);
const projectsSeen = async (query: Query, person: Person) =>
  (await asked<{ projects: { code: string }[] }>(query, person, "public.projects_page(1)")).projects.map(
    (project) => project.code,
  );

describe("task IDs", () => {
  it("go on from the last one of the project", async () => {
    await start(async (query, a) => {
      await query("update public.projects set last_task = 18, code = 'P004' where id = $1", [a.projects.sales]);
      const { manager } = a.people;
      expect((await addTask(query, manager, { project_id: a.projects.sales })).code).toBe("P004-TSK-019");
      expect((await addTask(query, manager, { project_id: a.projects.sales })).code).toBe("P004-TSK-020");
      await query("update public.projects set last_task = 999 where id = $1", [a.projects.sales]);
      expect((await addTask(query, manager, { project_id: a.projects.sales })).code).toBe("P004-TSK-1000");
    });
  });

  it("have no project part when the task stands alone", async () => {
    await start(async (query, a) => {
      await query("insert into app.counters (entity_id, kind, last) values ($1, 'task', 18)", [a.id]);
      expect((await addTask(query, a.people.employee)).code).toBe("TSK-0019");
    });
  });

  it("are the same when the form is sent twice", async () => {
    await start(async (query, a) => {
      const { id, code } = await addTask(query, a.people.employee);
      expect(await asked(query, a.people.employee, saveTask, [id, newTask(a.people.employee), true])).toBe(code);
      expect(await query("select code from public.tasks where created_by = $1", [a.people.employee.id])).toEqual([
        { code },
      ]);
      const again = (changes: Row) => [id, newTask(a.people.employee, changes), true];
      expect(await asked(query, a.people.employee, saveTask, again({ title: "Call the other printer" }))).toBe(code);
      expect(await asked(query, a.people.employee, "public.task_page($1)", [code])).toMatchObject({
        title: "Call the other printer",
      });
      expect(await refused(query, a.people.employee, saveTask, again({ project_id: a.projects.desk }))).toBe(
        "already_added",
      );
      // Someone else can't find out that the number is taken.
      expect(await refused(query, a.people.outsider, saveTask, [id, newTask(a.people.outsider), true])).toBe(
        "not_found",
      );
    });
  });
});

describe("a project", () => {
  it("gets the next code, one board and an owner", async () => {
    await start(async (query, a) => {
      const { id, code } = await addProject(query, a, a.people.manager);
      expect(code).toBe("P003");
      expect(
        await query(
          "select p.name, p.owner_id, p.status, p.is_billable, b.name as board from public.projects p join public.boards b on b.project_id = p.id where p.id = $1",
          [id],
        ),
      ).toEqual([
        { name: "Spring catalogue", owner_id: a.people.manager.id, status: "active", is_billable: true, board: "Main" },
      ]);
      expect(await newestAudit(query, a)).toMatchObject({ action: "Project added", detail: "P003 Spring catalogue" });
      expect(await asked(query, a.people.manager, saveProject, [id, newProject(a), true])).toBe("P003");
      expect((await addProject(query, a, a.people.manager)).code).toBe("P004");
    });
  });

  it("can have a code of its own, which nobody uses twice", async () => {
    await start(async (query, a) => {
      expect((await addProject(query, a, a.people.admin, { code: "p010" })).code).toBe("P010");
      expect((await addProject(query, a, a.people.admin)).code).toBe("P003");
      const save = (changes: Row) =>
        refused(query, a.people.admin, saveProject, [randomUUID(), newProject(a, changes), true]);
      expect(await save({ code: "P010" })).toBe("duplicate: code");
      expect(await save({ code: "TSK" })).toBe("invalid: code");
      expect(await save({ code: "P 1" })).toBe("invalid: code");
      // The next number steps over a code that someone typed.
      await addProject(query, a, a.people.admin, { code: "P004" });
      expect((await addProject(query, a, a.people.admin)).code).toBe("P005");
    });
  });

  it("refuses what doesn't fit", async () => {
    await start(async (query, a, b) => {
      const save = (changes: Row) =>
        refused(query, a.people.admin, saveProject, [randomUUID(), newProject(a, changes), true]);
      expect(await save({ name: " " })).toBe("invalid: name");
      expect(await save({ client_id: b.client })).toBe("invalid: client");
      expect(await save({ team_id: b.teams.sales })).toBe("invalid: team");
      // A company may start without teams or clients.
      expect(await save({ team_id: null, client_id: null })).toBeUndefined();
      expect(await save({ parent_id: b.projects.sales })).toBe("invalid: parent");
      expect(await save({ due_on: "2026-12-01" })).toBe("invalid: due_on");
      expect(await save({ owner_id: a.people.employee.id })).toBe("invalid: owner");
      expect(await save({ start_on: "soon" })).toBe("invalid: start_on");
    });
  });

  it("sits under its parent, and never under itself", async () => {
    await start(async (query, a) => {
      const child = await addProject(query, a, a.people.admin, { parent_id: a.projects.desk });
      const grandchild = await addProject(query, a, a.people.admin, { parent_id: child.id });
      expect(await projectsSeen(query, a.people.admin)).toEqual(["P001", "P003", "P004", "P002"]);
      expect(await asked(query, a.people.admin, "public.project_page('P001')")).toMatchObject({
        children: [{ code: "P003" }],
      });
      for (const parent of [a.projects.desk, child.id, grandchild.id])
        expect(await refused(query, a.people.admin, saveProject, [a.projects.desk, { parent_id: parent }, false])).toBe(
          "invalid: parent",
        );
    });
  });

  it("is changed by the people who run it, and the audit trail says what changed", async () => {
    await start(async (query, a) => {
      await asked(query, a.people.lead, saveProject, [
        a.projects.desk,
        { name: "Desk move", status: "on_hold" },
        false,
      ]);
      expect(await newestAudit(query, a)).toMatchObject({
        action: "Project changed",
        detail: "P001 Desk move",
        before_after: {
          before: { name: "P001 work", status: "active" },
          after: { name: "Desk move", status: "on_hold" },
        },
      });
      const owner = (person: Person) => [a.projects.desk, { owner_id: person.id }, false];
      expect(await refused(query, a.people.admin, saveProject, owner(a.people.manager))).toBeUndefined();
      expect(await refused(query, a.people.lead, saveProject, owner(a.people.admin))).toBe("invalid: owner");
      expect(await refused(query, a.people.employee, saveProject, [a.projects.desk, { name: "Mine" }, false])).toBe(
        "not_yours",
      );
      expect(await refused(query, a.people.outsider, saveProject, [a.projects.desk, { name: "Mine" }, false])).toBe(
        "not_found",
      );
      expect(await refused(query, a.people.employee, saveProject, [randomUUID(), newProject(a), true])).toBe(
        "not_yours",
      );
    });
  });

  it("keeps its boards in order, and one that holds tasks stays", async () => {
    await start(async (query, a) => {
      const { desk } = a.projects;
      const boards = (list: Row[], removed: unknown[] = []) => [desk, { boards: list, boards_removed: removed }, false];
      await asked(
        query,
        a.people.lead,
        saveProject,
        boards([{ name: "First" }, { id: a.boards.desk, name: "Renamed" }]),
      );
      expect(await query("select name from public.boards where project_id = $1 order by place", [desk])).toEqual([
        { name: "First" },
        { name: "Renamed" },
      ]);
      const save = (list: Row[], removed?: unknown[]) =>
        refused(query, a.people.lead, saveProject, boards(list, removed));
      expect(await save([{ name: "Other" }], [a.boards.desk])).toBe("in_use: boards");
      expect(await save([])).toBe("invalid: boards");
      expect(await save([{ id: a.boards.desk, name: "Same" }, { name: "same" }])).toBe("duplicate: boards");
      expect(await save([{ id: a.boards.sales, name: "Not ours" }])).toBe("invalid: boards");
      const first = await boardOf(query, desk);
      await asked(query, a.people.lead, saveProject, boards([{ id: a.boards.desk, name: "Renamed" }], [first]));
      expect(await query("select name from public.boards where project_id = $1", [desk])).toEqual([
        { name: "Renamed" },
      ]);
    });
  });

  it("keeps a board that someone else added while the form was open", async () => {
    await start(async (query, a) => {
      const { desk } = a.projects;
      await query("insert into public.boards (entity_id, project_id, name, place) values ($1, $2, 'Theirs', 2)", [
        a.id,
        desk,
      ]);
      const save = (list: Row[]) => refused(query, a.people.lead, saveProject, [desk, { boards: list }, false]);
      const mine = { id: a.boards.desk, name: "Main" };
      expect(await save([mine, { name: "theirs" }])).toBe("duplicate: boards");
      expect(await save([{ name: "Mine" }, mine])).toBeUndefined();
      expect(await query("select name from public.boards where project_id = $1 order by place", [desk])).toEqual([
        { name: "Mine" },
        { name: "Main" },
        { name: "Theirs" },
      ]);
    });
  });

  it("says that it has a parent to someone who can't see that one, and keeps it", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const above = await addProject(query, a, admin, { team_id: null });
      await asked(query, admin, saveProject, [a.projects.desk, { parent_id: above.id }, false]);
      const page = (person: Person) => asked(query, person, "public.project_page('P001')");
      expect(await page(admin)).toMatchObject({ parent: { code: above.code }, has_hidden_parent: false });
      expect(await page(lead)).toMatchObject({ parent: null, has_hidden_parent: true });
      await asked(query, lead, saveProject, [a.projects.desk, { name: "Desk move" }, false]);
      expect(await page(admin)).toMatchObject({ name: "Desk move", parent: { code: above.code } });
    });
  });

  it("takes what was typed last when a form is sent again", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      const { id, code } = await addProject(query, a, admin);
      const again = (changes: Row) => [id, newProject(a, changes), true];
      expect(await asked(query, admin, saveProject, again({ code, name: "Summer catalogue" }))).toBe(code);
      expect(await asked(query, admin, "public.project_page($1)", [code])).toMatchObject({ name: "Summer catalogue" });
      expect(await refused(query, admin, saveProject, again({ code: "P099" }))).toBe("already_added");
      expect(await refused(query, a.people.manager, saveProject, again({}))).toBe("not_found");
    });
  });

  it("leaves the lists when it is archived, and comes back", async () => {
    await start(async (query, a) => {
      const archive = (person: Person, on: boolean) =>
        asked(query, person, "public.project_archive($1, $2)", [a.projects.desk, on]);
      await archive(a.people.lead, true);
      expect(await projectsSeen(query, a.people.lead)).toEqual(["P002"]);
      expect(await tasksSeen(query, a.people.employee)).toEqual([]);
      expect(await asked(query, a.people.employee, "public.task_page('P001-TSK-001')")).toMatchObject({
        code: "P001-TSK-001",
      });
      expect(await newestAudit(query, a)).toMatchObject({ action: "Project archived", detail: "P001 P001 work" });
      await archive(a.people.lead, false);
      expect(await projectsSeen(query, a.people.lead)).toEqual(["P001", "P002"]);
      expect(await refused(query, a.people.employee, "public.project_archive($1, true)", [a.projects.desk])).toBe(
        "not_yours",
      );
    });
  });
});

describe("who sees what", () => {
  const all = ["P001-TSK-001", "P002-TSK-001", "TSK-0001"];
  /** A task in Sales for the lead, and one that stands alone for the outsider. */
  const withTasks = (work: (query: Query, a: Customer, b: Customer) => Promise<void>) =>
    start(async (query, a, b) => {
      await addTask(query, a.people.manager, { project_id: a.projects.sales });
      await addTask(query, a.people.outsider);
      await work(query, a, b);
    });

  it("follows role, team and viewing scope", async () => {
    await withTasks(async (query, a) => {
      const { owner, admin, manager, lead, employee, outsider, auditor } = a.people;
      expect(await tasksSeen(query, owner)).toEqual(all);
      expect(await tasksSeen(query, admin)).toEqual(all);
      expect(await tasksSeen(query, manager)).toEqual(all.slice(0, 2));
      expect(await tasksSeen(query, lead)).toEqual(all.slice(0, 2));
      expect(await tasksSeen(query, employee)).toEqual(["P001-TSK-001"]);
      expect(await tasksSeen(query, outsider)).toEqual(["TSK-0001"]);
      expect(await tasksSeen(query, auditor)).toEqual([]);
      expect(await projectsSeen(query, employee)).toEqual(["P001"]);
      expect(await projectsSeen(query, outsider)).toEqual([]);

      await seesAll(query, a, auditor);
      expect(await tasksSeen(query, auditor)).toEqual(all);
      expect(await projectsSeen(query, auditor)).toEqual(["P001", "P002"]);
    });
  });

  it("is the same for the tables as for the pages", async () => {
    await withTasks(async (query, a) => {
      for (const person of Object.values(a.people)) {
        const pages = await tasksSeen(query, person);
        const projects = await projectsSeen(query, person);
        const tables = await as(query, person.signIn, async () => ({
          tasks: (
            await query("select code from public.tasks where archived_at is null order by project_id is null, code")
          ).map((row) => row.code),
          projects: (await query("select code from public.projects order by code")).map((row) => row.code),
          comments: (await query("select id from public.task_comments")).length,
        }));
        expect(tables).toEqual({ tasks: pages, projects, comments: pages.includes("P001-TSK-001") ? 1 : 0 });
      }
    });
  });

  it("stops an Employee who types the address of someone else's work", async () => {
    await withTasks(async (query, a, b) => {
      const { employee, outsider } = a.people;
      expect(await asked(query, employee, "public.project_page('P002')")).toBeNull();
      expect(await asked(query, employee, "public.task_page('TSK-0001')")).toBeNull();
      expect(await asked(query, outsider, "public.project_page('P001')")).toBeNull();
      expect(await asked(query, b.people.employee, "public.task_page('TSK-0001')")).toBeNull();
      expect(await asked(query, employee, "public.project_page('p001')")).toMatchObject({
        code: "P001",
        may_edit: false,
      });
    });
  });

  it("counts only what the person sees", async () => {
    await withTasks(async (query, a) => {
      await addTask(query, a.people.lead, { project_id: a.projects.desk });
      const [mine] = (await asked<{ projects: Row[] }>(query, a.people.employee, "public.projects_page(1)")).projects;
      expect(mine).toMatchObject({ code: "P001", tasks: 1, boards: 1, team: "Desk" });
      const [theirs] = (await asked<{ projects: Row[] }>(query, a.people.lead, "public.projects_page(1)")).projects;
      expect(theirs).toMatchObject({ code: "P001", tasks: 2, client: "Buyer" });
    });
  });

  it("names the client only to people who run projects or may open clients", async () => {
    await withTasks(async (query, a) => {
      const { admin, lead, employee, auditor } = a.people;
      await seesAll(query, a, auditor);
      const seen = async (person: Person) => {
        const list = await asked<{ shows_clients: boolean; projects: Row[] }>(query, person, "public.projects_page(1)");
        const page = await asked<Row>(query, person, "public.project_page('P001')");
        return [list.shows_clients, list.projects[0]!.client, page.client && (page.client as Row).name];
      };
      for (const person of [admin, lead, auditor]) expect(await seen(person)).toEqual([true, "Buyer", "Buyer"]);
      expect(await seen(employee)).toEqual([false, null, null]);
    });
  });

  it("opens for the one who made the task, and for nobody because they watch it", async () => {
    await withTasks(async (query, a) => {
      const { admin, lead, employee, outsider } = a.people;
      await query("insert into public.task_watchers (entity_id, task_id, person_id) values ($1, $2, $3)", [
        a.id,
        a.task,
        outsider.id,
      ]);
      expect(await tasksSeen(query, outsider)).toEqual(["TSK-0001"]);
      expect(await refused(query, outsider, "public.task_watch($1, true)", [a.task])).toBe("not_found");
      // The page names only watchers who can still see it.
      await asked(query, employee, "public.task_watch($1, true)", [a.task]);
      const watchers = async () =>
        (await asked<{ watchers: Row[] }>(query, lead, "public.task_page('P001-TSK-001')")).watchers
          .map((one) => one.name)
          .sort();
      expect(await watchers()).toEqual(["employee Test", "lead Test"]);
      await asked(query, lead, saveTask, [a.task, { assignee_id: lead.id }, false]);
      expect(await watchers()).toEqual(["lead Test"]);
      const mine = await addTask(query, outsider);
      await asked(query, admin, saveTask, [mine.id, { assignee_id: a.people.employee.id }, false]);
      expect(await tasksSeen(query, outsider)).toEqual(["TSK-0001", "TSK-0002"]);
    });
  });

  it("ends without a Work login", async () => {
    await start(async (query, a) => {
      await query("update public.users set has_work_login = false where id = $1", [a.people.admin.id]);
      expect(await refused(query, a.people.admin, "public.projects_page(1)")).toBe("forbidden");
      expect(await asked(query, a.people.admin, "public.work_menu()")).toBeNull();
      expect(await as(query, a.people.admin.signIn, () => query("select from public.tasks"))).toEqual([]);
    });
  });

  it("gives a page of 50, and what is late, due this week or mine", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      await query(
        `insert into public.tasks (entity_id, project_id, board_id, sequence, code, type_id, title, assignee_id, created_by)
         select t.entity_id, t.project_id, t.board_id, n, 'P001-TSK-' || lpad(n::text, 3, '0'), t.type_id, 'Copy ' || n, t.assignee_id, t.created_by
         from public.tasks t, generate_series(2, 60) n where t.id = $1`,
        [a.task],
      );
      const page = (number: number) =>
        asked<TasksPage>(query, lead, "public.tasks_page('all', null, null, $1)", [number]);
      expect((await page(1)).tasks).toHaveLength(50);
      expect(await page(2)).toMatchObject({ found: 60, tasks: { length: 10 } });

      const today = "(now() at time zone 'Asia/Kolkata')::date";
      const set = (number: number, change: string) =>
        query(`update public.tasks set ${change} where entity_id = $1 and sequence = $2`, [a.id, number]);
      await set(2, `due_on = ${today} - 1`);
      await set(3, `due_on = ${today} - 1, status = 'done'`);
      await set(4, `due_on = ${today}`);
      await set(5, `due_on = ${today} + 6`);
      await set(6, `due_on = ${today} + 7`);
      await query("update public.tasks set assignee_id = $1 where entity_id = $2 and sequence = 7", [lead.id, a.id]);
      expect(await tasksSeen(query, employee, "overdue")).toEqual(["P001-TSK-002"]);
      expect(await tasksSeen(query, employee, "week")).toEqual(["P001-TSK-004", "P001-TSK-005"]);
      expect(await tasksSeen(query, lead, "mine")).toEqual(["P001-TSK-007"]);
    });
  });
});

describe("a big customer", () => {
  /** How often the statements inside ask what somebody sees. Most of a page's time went there. */
  const asks = async (query: Query, work: () => Promise<unknown>) => {
    const count = async () =>
      Number(
        (
          await query<{ calls: string }>(
            `select coalesce(sum(calls), 0) as calls from pg_stat_xact_user_functions
             where schemaname = 'app' and funcname in ('task_ids_seen_by', 'people_seen_by', 'work_person')`,
          )
        )[0]!.calls,
      );
    const before = await count();
    await work();
    return (await count()) - before;
  };

  // The time itself, with 12,500 tasks, is measured in tests/speed.
  it("costs a page no more questions when it has 300 people more", async () => {
    await start(async (query, a) => {
      const { admin, manager, employee } = a.people;
      const { code } = await addTask(query, manager, { project_id: a.projects.sales, assignee_id: employee.id });
      const project = await call<string>(query, "(select code from public.projects where id = $1)", [a.projects.sales]);
      await query("set local track_functions = 'all'");
      const pages: [string, unknown[]][] = [
        ["public.task_page($1)", [code]],
        ["public.project_page($1)", [project]],
        ["public.tasks_page('all', $1)", [a.projects.sales]],
        ["public.work_choices()", []],
      ];
      const counts = async () => {
        const all: Row = {};
        for (const person of [admin, manager])
          for (const [sql, values] of pages) {
            const name = `${person === admin ? "admin" : "manager"} ${sql}`;
            all[name] = await asks(query, async () =>
              expect(await asked(query, person, sql, values), name).toBeTruthy(),
            );
          }
        return all;
      };
      const few = await counts();
      expect(Object.values(few).every((calls) => Number(calls) > 0)).toBe(true);
      await query(
        `insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id,
           status, has_work_login)
         select u.entity_id, app.new_user_number(), 'Person', n::text, u.role_id, u.home_location_id, u.area_id, 'active', true
         from public.users u, generate_series(1, 300) n where u.id = $1`,
        [employee.id],
      );
      expect(await counts()).toEqual(few);
    });
  });
});

describe("a task", () => {
  it("is saved with everything typed", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      const { code } = await addTask(query, lead, {
        title: "  Pack the samples ",
        description: "Two boxes",
        project_id: a.projects.desk,
        assignee_id: employee.id,
        priority: "high",
        due_on: "2027-01-05",
        estimate_min: 90,
        labels: ["samples", " Export ", "samples"],
      });
      expect(await asked(query, employee, "public.task_page($1)", [code])).toMatchObject({
        code: "P001-TSK-002",
        title: "Pack the samples",
        description: "Two boxes",
        project: { code: "P001", name: "P001 work" },
        board: { name: "Main" },
        type: "Task",
        status: "todo",
        priority: "high",
        due_on: "2027-01-05",
        estimate_min: 90,
        is_billable: false,
        labels: ["Export", "samples"],
        assignee: { id: employee.id, name: "employee Test" },
        may_edit: true,
        // Whoever makes a task watches it.
        watchers: [{ id: lead.id, name: "lead Test" }],
      });
      expect(await newestAudit(query, a)).toMatchObject({
        action: "Task added",
        detail: "P001-TSK-002 Pack the samples",
      });
    });
  });

  it("can be due in a number of days, counted where the person is", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      const save = (due_in: unknown) =>
        refused(query, employee, saveTask, [randomUUID(), newTask(employee, { due_in }), true]);
      expect(await save("soon")).toBe("invalid: due_in");
      expect(await save("1000")).toBe("invalid: due_in");
      const { id } = await addTask(query, employee, { due_in: "3" });
      expect(
        await query(
          "select due_on = (now() at time zone 'Asia/Kolkata')::date + 3 as is_right from public.tasks where id = $1",
          [id],
        ),
      ).toEqual([{ is_right: true }]);
    });
  });

  it("says that it is a subtask to someone who can't see its parent", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      const above = await addTask(query, lead, { project_id: a.projects.desk });
      await asked(query, lead, saveTask, [a.task, { parent_id: above.id }, false]);
      const page = (person: Person) => asked(query, person, "public.task_page('P001-TSK-001')");
      expect(await page(lead)).toMatchObject({ parent: { code: above.code }, has_hidden_parent: false });
      expect(await page(employee)).toMatchObject({ parent: null, has_hidden_parent: true, can_be_parent: [] });
      expect(await asked(query, lead, "public.task_page($1)", [above.code])).toMatchObject({
        has_hidden_parent: false,
      });
    });
  });

  it("takes Billable from its project", async () => {
    await start(async (query, a) => {
      const { id } = await addProject(query, a, a.people.manager);
      const task = await addTask(query, a.people.manager, { project_id: id });
      expect(await query("select is_billable from public.tasks where id = $1", [task.id])).toEqual([
        { is_billable: true },
      ]);
    });
  });

  it("refuses what doesn't fit", async () => {
    await start(async (query, a, b) => {
      const save = (changes: Row, person = a.people.lead) =>
        refused(query, person, saveTask, [randomUUID(), newTask(person, changes), true]);
      expect(await save({ title: "" })).toBe("invalid: title");
      expect(await save({ title: "x".repeat(201) })).toBe("invalid: title");
      expect(await save({ priority: "asap" })).toBe("invalid: priority");
      expect(await save({ status: "blocked" })).toBe("invalid: status");
      expect(await save({ estimate_min: -1 })).toBe("invalid: estimate");
      expect(await save({ due_on: "2026-13-01" })).toBe("invalid: due_on");
      expect(await save({ start_on: "2027-01-02", due_on: "2027-01-01" })).toBe("invalid: due_on");
      expect(await save({ project_id: b.projects.desk })).toBe("invalid: project");
      expect(await save({ project_id: a.projects.desk, board_id: a.boards.sales })).toBe("invalid: board");
      expect(await save({ type_id: randomUUID() })).toBe("invalid: type");
      expect(await save({ assignee_id: a.people.outsider.id })).toBe("invalid: assignee");
      expect(await save({ assignee_id: null })).toBe("invalid: assignee");
      expect(await save({ assignee_id: b.people.lead.id })).toBe("invalid: assignee");
      // Someone who may only look could never finish it.
      expect(await save({ assignee_id: a.people.auditor.id }, a.people.admin)).toBe("invalid: assignee");
      expect(await save({ labels: ["x".repeat(31)] })).toBe("invalid: labels");
      expect(await save({ assignee_id: a.people.lead.id }, a.people.employee)).toBe("invalid: assignee");
      expect(await save({ project_id: a.projects.sales }, a.people.employee)).toBe("invalid: project");
      await query("update public.projects set archived_at = now() where id = $1", [a.projects.desk]);
      expect(await save({ project_id: a.projects.desk })).toBe("invalid: project");
    });
  });

  it("is changed by its own people and the managers of its project, and by nobody else", async () => {
    await start(async (query, a) => {
      const change = (person: Person, changes: Row = { priority: "low" }) =>
        refused(query, person, saveTask, [a.task, changes, false]);
      const { owner, admin, manager, lead, employee, outsider, auditor } = a.people;
      for (const person of [owner, admin, manager, lead, employee]) expect(await change(person)).toBeUndefined();
      expect(await change(outsider)).toBe("not_found");
      await seesAll(query, a, auditor);
      expect(await change(auditor)).toBe("not_yours");
      expect(await refused(query, auditor, saveTask, [randomUUID(), newTask(auditor), true])).toBe("not_yours");
      expect(await refused(query, auditor, comment, [randomUUID(), a.task, "Hello", []])).toBe("not_yours");
      expect(await refused(query, auditor, "public.task_move($1, 'done')", [a.task])).toBe("not_yours");
      // A person who left keeps the task until someone gives it away. Other changes don't ask for that first.
      await query("update public.users set status = 'deactivated' where id = $1", [employee.id]);
      expect(await change(lead)).toBeUndefined();
      expect(await change(lead, { assignee_id: employee.id, title: "Still there" })).toBeUndefined();
      expect(await change(lead, { project_id: a.projects.sales })).toBe("invalid: project");
    });
  });

  it("keeps who changed what, from what to what", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      await asked(query, employee, "public.task_move($1, 'in_progress')", [a.task]);
      await asked(query, lead, saveTask, [
        a.task,
        { assignee_id: lead.id, due_on: "2027-01-05", description: "New words", labels: ["stock", "north"] },
        false,
      ]);
      const page = await asked<{ history: Row[]; history_count: number }>(
        query,
        lead,
        "public.task_page('P001-TSK-001')",
      );
      expect(page.history).toMatchObject([
        { by: "lead Test", field: "labels", was: "stock", now_is: "north, stock" },
        { by: "lead Test", field: "due_on", was: null, now_is: "2027-01-05" },
        { by: "lead Test", field: "assignee", was: "employee Test", now_is: "lead Test" },
        { by: "lead Test", field: "description", was: null, now_is: null },
        { by: "employee Test", field: "status", was: "todo", now_is: "in_progress" },
        { by: "lead Test", field: "created" },
      ]);
      expect(page.history[0]!.at).toBeTruthy();
      expect(await newestAudit(query, a)).toMatchObject({
        action: "Task changed",
        detail: "P001-TSK-001 Count the boxes",
        before_after: { before: { assignee: "employee Test" }, after: { assignee: "lead Test" } },
      });
      const before = await query("select count(*)::int as n from public.audit_log where entity_id = $1", [a.id]);
      await asked(query, lead, saveTask, [a.task, { due_on: "2027-01-05", title: "Count the boxes" }, false]);
      expect(await query("select count(*)::int as n from public.audit_log where entity_id = $1", [a.id])).toEqual(
        before,
      );
    });
  });

  it("says when it was finished, and forgets that when it opens again", async () => {
    await start(async (query, a) => {
      const move = (to: string) => asked(query, a.people.employee, "public.task_move($1, $2)", [a.task, to]);
      const finished = () => query("select completed_at is not null as done from public.tasks where id = $1", [a.task]);
      await move("done");
      expect(await finished()).toEqual([{ done: true }]);
      await move("in_review");
      expect(await finished()).toEqual([{ done: false }]);
    });
  });

  it("can have subtasks, one level deep and in the same project", async () => {
    await start(async (query, a) => {
      const { lead } = a.people;
      const sub = await addTask(query, lead, { parent_id: a.task });
      expect(sub.code).toBe("P001-TSK-002");
      expect(await asked(query, lead, "public.task_page($1)", [sub.code])).toMatchObject({
        type: "Subtask",
        project: { code: "P001" },
        parent: { code: "P001-TSK-001", title: "Count the boxes" },
      });
      expect(await asked(query, lead, "public.task_page('P001-TSK-001')")).toMatchObject({
        subtasks: [{ code: "P001-TSK-002", title: "Call the printer", status: "todo" }],
      });
      const other = await addTask(query, lead, { project_id: a.projects.desk });
      const elsewhere = await addTask(query, lead, { project_id: a.projects.sales });
      const under = (task: string, parent: string) =>
        refused(query, lead, saveTask, [task, { parent_id: parent }, false]);
      expect(await under(other.id, sub.id)).toBe("invalid: parent");
      expect(await under(a.task, other.id)).toBe("invalid: parent");
      expect(await under(other.id, other.id)).toBe("invalid: parent");
      expect(await under(other.id, elsewhere.id)).toBe("invalid: parent");
      expect(await under(other.id, a.task)).toBeUndefined();
      expect(await asked(query, lead, "public.task_page($1)", [other.code])).toMatchObject({ type: "Subtask" });
      await asked(query, lead, saveTask, [other.id, { parent_id: null }, false]);
      expect(await asked(query, lead, "public.task_page($1)", [other.code])).toMatchObject({
        type: "Task",
        parent: null,
      });
      const [row] = (await asked<{ tasks: Row[] }>(query, lead, "public.tasks_page('all')")).tasks;
      expect(row).toMatchObject({ subtasks: 1, subtasks_done: 0, comments: 1 });
    });
  });

  it("can be archived and come back", async () => {
    await start(async (query, a) => {
      const archive = (on: boolean) => asked(query, a.people.employee, "public.task_archive($1, $2)", [a.task, on]);
      await archive(true);
      expect(await tasksSeen(query, a.people.lead)).toEqual([]);
      expect(await newestAudit(query, a)).toMatchObject({ action: "Task archived" });
      await archive(false);
      expect(await tasksSeen(query, a.people.lead)).toEqual(["P001-TSK-001"]);
    });
  });
});

describe("a comment", () => {
  type Page = { comments: Row[]; can_be_mentioned: { id: string; name: string }[] };
  const page = (query: Query, person: Person) => asked<Page>(query, person, "public.task_page('P001-TSK-001')");

  it("offers only the people who can see the task", async () => {
    await start(async (query, a) => {
      const { can_be_mentioned: offered } = await page(query, a.people.employee);
      expect(offered.map((one) => one.name)).toEqual(["admin Test", "lead Test", "manager Test", "owner Test"]);
    });
  });

  it("tells the people it mentions, once, and leaves out those who can't see the task", async () => {
    await start(async (query, a, b) => {
      const { lead, employee, outsider } = a.people;
      const id = randomUUID();
      const words = "@lead please look, @outsider and @employee too";
      const values = [id, a.task, words, [lead.id, outsider.id, b.people.lead.id, employee.id]];
      expect(await asked(query, employee, comment, values)).toBe(1);
      expect(await asked(query, employee, comment, values)).toBe(1);
      const told = await query(
        "select person_id, event, facts, link from public.notifications where event = 'mentioned'",
      );
      expect(told).toEqual([
        {
          person_id: lead.id,
          event: "mentioned",
          facts: { code: "P001-TSK-001", by: "employee Test", words },
          link: "/task-P001-TSK-001",
        },
      ]);
      expect((await page(query, lead)).comments).toMatchObject([
        { by: "lead Test", words: "Start here", mentions: [] },
        { by: "employee Test", words, mentions: [{ id: lead.id, name: "lead Test" }, { id: employee.id }] },
      ]);
      expect(await newestAudit(query, a)).toMatchObject({
        action: "Comment added",
        detail: "P001-TSK-001 Count the boxes",
      });
    });
  });

  it("ignores a mention whose name isn't in the words", async () => {
    await start(async (query, a) => {
      const { employee, lead } = a.people;
      expect(await asked(query, employee, comment, [randomUUID(), a.task, "Nothing here", [lead.id]])).toBe(0);
      expect(await query("select from public.notifications where event = 'mentioned'")).toEqual([]);
    });
  });

  it("finds a first name that was typed by hand", async () => {
    await start(async (query, a) => {
      const { employee, manager } = a.people;
      await asked(query, employee, comment, [randomUUID(), a.task, "Ask @Manager, not name@manager.example", []]);
      expect(await query("select person_id from public.notifications where event = 'mentioned'")).toEqual([
        { person_id: manager.id },
      ]);
    });
  });

  it("tells nobody when a name could mean two people, unless one was picked", async () => {
    await start(async (query, a) => {
      const { employee, lead, outsider } = a.people;
      const name = (person: Person, first: string, last: string) =>
        query("update public.users set first_name = $2, last_name = $3 where id = $1", [person.id, first, last]);
      await name(lead, "Meera", "Nair");
      await name(outsider, "Meera", "Das");
      const told = async (words: string, picked: string[] = []) => {
        await query("delete from public.notifications");
        await asked(query, employee, comment, [randomUUID(), a.task, words, picked]);
        return (await query("select person_id from public.notifications")).map((row) => row.person_id);
      };
      expect(await told("@Meera please look")).toEqual([]);
      expect(await told("@Meera please look", [lead.id])).toEqual([lead.id]);
      expect(await told("@meera nair please look")).toEqual([lead.id]);
      // The full name is someone who can't see the task. The other Meera isn't meant.
      expect(await told("@Meera Das please look")).toEqual([]);
      expect(await told("@Meera Das please look", [lead.id])).toEqual([]);
      expect(await told("@Meera Nairobi office")).toEqual([]);
      expect(await told("(@Meera Nair) and @manager's team")).toHaveLength(2);
    });
  });

  it("takes the words that were sent last, and tells only the people they add", async () => {
    await start(async (query, a) => {
      const { employee, manager } = a.people;
      const id = randomUUID();
      await asked(query, employee, comment, [id, a.task, "Ask @manager", []]);
      expect(await asked(query, employee, comment, [id, a.task, "Ask @manager and @lead", []])).toBe(2);
      expect((await page(query, employee)).comments.map((one) => one.words)).toEqual([
        "Start here",
        "Ask @manager and @lead",
      ]);
      const toManager = await query("select from public.notifications where event = 'mentioned' and person_id = $1", [
        manager.id,
      ]);
      expect(toManager).toHaveLength(1);
      expect(await refused(query, a.people.lead, comment, [id, a.task, "Not mine", []])).toBe("not_found");
    });
  });

  it("can't be empty or endless, or go to a task that isn't seen", async () => {
    await start(async (query, a) => {
      const add = (person: Person, words: string) => refused(query, person, comment, [randomUUID(), a.task, words, []]);
      expect(await add(a.people.employee, "  ")).toBe("invalid: words");
      expect(await add(a.people.employee, "x".repeat(5001))).toBe("invalid: words");
      expect(await add(a.people.outsider, "Hello")).toBe("not_found");
    });
  });
});

describe("a file on a task", () => {
  const begin = "public.file_start($1, $2, $3, $4, $5)";
  const file = (task: string, bytes: number, name = "plan.pdf") => [randomUUID(), task, name, bytes, "application/pdf"];

  it("of 26 MB is refused", async () => {
    await start(async (query, a) => {
      const add = (bytes: number) => refused(query, a.people.employee, begin, file(a.task, bytes));
      expect(await add(26 * 1024 * 1024)).toBe("too_large");
      expect(await add(25 * 1024 * 1024 + 1)).toBe("too_large");
      expect(await add(25 * 1024 * 1024)).toBeUndefined();
      expect(await add(0)).toBe("invalid: file");
    });
  });

  it("shows once it has arrived, and opens only for those who see the task", async () => {
    await start(async (query, a) => {
      const { employee, lead, outsider } = a.people;
      const values = file(a.task, 2000);
      const path = await asked<string>(query, employee, begin, values);
      expect(path).toMatch(new RegExp(`^${a.id}/tasks/\\d{4}-\\d{2}/[0-9a-f-]{36}$`));
      expect(await asked(query, employee, begin, values)).toBe(path);
      const files = async () =>
        (await asked<{ files: Row[] }>(query, lead, "public.task_page('P001-TSK-001')")).files.map((one) => one.name);
      expect(await files()).toEqual(["list.pdf"]);
      const open = (person: Person) => asked(query, person, "public.file_open($1)", [values[0]]);
      expect(await open(lead)).toBeNull();
      expect(await refused(query, lead, "public.file_arrived($1)", [values[0]])).toBe("not_found");
      await asked(query, employee, "public.file_arrived($1)", [values[0]]);
      expect(await files()).toEqual(["list.pdf", "plan.pdf"]);
      expect(await open(lead)).toEqual({ path, name: "plan.pdf" });
      expect(await open(outsider)).toBeNull();
      expect(await query("select field, now_is from public.task_history where field = 'file'")).toEqual([
        { field: "file", now_is: "plan.pdf" },
      ]);
      expect(await newestAudit(query, a)).toMatchObject({ action: "File attached" });
    });
  });

  it("is added only by people who may comment", async () => {
    await start(async (query, a) => {
      expect(await refused(query, a.people.outsider, begin, file(a.task, 10))).toBe("not_found");
      expect(await refused(query, a.people.employee, begin, file(a.task, 10, " "))).toBe("invalid: file");
    });
  });
});

describe("the bell", () => {
  type Bell = { waiting: number; notices: Row[] };
  const bell = (query: Query, person: Person) => asked<Bell>(query, person, "public.bell()");

  it("tells a person about a task that someone else gave them", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      await query("delete from public.notifications");
      const { code } = await addTask(query, lead, { assignee_id: employee.id, due_on: "2027-01-05" });
      expect(await bell(query, employee)).toMatchObject({
        waiting: 1,
        notices: [
          {
            event: "task_assigned",
            facts: { code, title: "Call the printer", due_on: "2027-01-05" },
            link: `/task-${code}`,
          },
        ],
      });
      await addTask(query, employee);
      expect((await bell(query, employee)).waiting).toBe(1);
      expect(await bell(query, lead)).toEqual({ waiting: 0, notices: [] });
      // One that came after the page last looked stays new.
      const [{ at }] = (await bell(query, employee)).notices as [{ at: string }];
      await addTask(query, lead, { assignee_id: employee.id, title: "Came later" });
      await asked(query, employee, "public.bell_seen($1)", [at]);
      expect(await bell(query, employee)).toMatchObject({ waiting: 1, notices: [{ seen: false }, { seen: true }] });
      const [newest] = (await bell(query, employee)).notices as [{ at: string }];
      await asked(query, employee, "public.bell_seen($1)", [newest.at]);
      expect(await bell(query, employee)).toMatchObject({
        waiting: 0,
        notices: [{ seen: true }, { event: "task_assigned" }],
      });
    });
  });

  it("says that the session ended, instead of showing nothing", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await query("delete from public.sessions where user_id = $1", [employee.id]);
      expect(await refused(query, employee, "public.bell()")).toBe("forbidden");
    });
  });

  it("forgets after 90 days", async () => {
    await start(async (query, a) => {
      await query("update public.notifications set created_at = now() - interval '91 days'");
      expect((await bell(query, a.people.employee)).notices).toEqual([]);
      await query("select app.job_notifications()");
      expect(await query("select from public.notifications")).toEqual([]);
    });
  });
});

describe("what the pop-ups offer", () => {
  type Choices = Record<"projects" | "people" | "types" | "clients" | "teams" | "owners", Row[]> & Row;
  const choices = (query: Query, person: Person) => asked<Choices>(query, person, "public.work_choices()");
  const names = (list: Row[]) => list.map((one) => one.name);

  it("an Employee may give work only to themselves", async () => {
    await start(async (query, a) => {
      const offered = await choices(query, a.people.employee);
      expect(names(offered.people)).toEqual(["employee Test"]);
      expect(offered.projects).toMatchObject([{ code: "P001", boards: [{ name: "Main" }] }]);
      expect(names(offered.types)).toEqual(["Task", "Subtask", "Milestone"]);
      expect([offered.clients, offered.teams, offered.owners]).toEqual([[], [], []]);
      expect(offered).toMatchObject({ may_create_projects: false, may_add: true });
    });
  });

  it("a person who may only look is offered nothing to add", async () => {
    await start(async (query, a) => {
      expect(await choices(query, a.people.auditor)).toMatchObject({ may_create_projects: false, may_add: false });
    });
  });

  it("a Manager gets their own people and teams, and the next code", async () => {
    await start(async (query, a) => {
      expect(names((await choices(query, a.people.admin)).people)).not.toContain("auditor Test");
      const offered = await choices(query, a.people.lead);
      expect(names(offered.people)).toEqual(["employee Test", "lead Test"]);
      expect(names(offered.teams)).toEqual(["Desk", "Sales"]);
      expect(names(offered.clients)).toEqual(["Buyer"]);
      expect(offered).toMatchObject({ may_create_projects: true, next_code: "P003" });
      expect(names(offered.owners)).toEqual(["lead Test"]);
    });
  });
});

it("the menu lists the projects the person sees, and how much of their own work is open", async () => {
  await start(async (query, a) => {
    await query("update public.projects set status = 'completed' where id = $1", [a.projects.sales]);
    expect(await asked(query, a.people.lead, "public.work_menu()")).toEqual({
      timer: { safety_hours: 10, tells_idle: true, timer: null, stopped: null },
      projects: 2,
      my_open_tasks: 0,
      flags: 0,
      sheets: 0,
      untagged: true,
      reports: true,
      totals: { active: 1, on_hold: 0, completed: 1 },
      listed: [
        { code: "P001", name: "P001 work", status: "active" },
        { code: "P002", name: "P002 work", status: "completed" },
      ],
    });
    expect(await asked(query, a.people.employee, "public.work_menu()")).toMatchObject({
      projects: 1,
      my_open_tasks: 1,
    });
  });
});

it("a board belongs to its own project", async () => {
  await start(async (query, a) => {
    expect(await boardOf(query, a.projects.desk)).toBe(a.boards.desk);
    expect(
      await refusal(query, "update public.tasks set board_id = $1 where id = $2", [a.boards.sales, a.task]),
    ).toMatch(/foreign key/);
  });
});
