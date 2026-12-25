import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createPool, type Query, type Row } from "./client";
import { asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const start = withTwoCustomers(pool);

type Seen = { found: number; good: number; problems: { row: number; why: string }[] };
type Done = {
  found: number;
  good: number;
  problems: { row: number; why: string }[];
  invite: { at: number; email: string; first_name: string }[];
};
const preview = async (query: Query, person: Person, kind: string, rows: Row[], id: string = randomUUID()) => ({
  id,
  ...(await asked<Seen>(query, person, "public.import_preview($1, $2, $3::jsonb)", [
    id,
    kind,
    JSON.stringify(rows.map((row, n) => ({ row: n + 2, ...row }))),
  ])),
});
const commit = (query: Query, person: Person, id: string, links: string[] = []) =>
  asked<Done>(query, person, "public.import_commit($1, $2)", [id, links]);
const whys = (seen: Seen) => seen.problems.map((one) => `${one.row} ${one.why}`);

const user = (n: number, changes: Row = {}): Row => ({
  name: `Person Number${n}`,
  username: `person${n}.import`,
  email: `person${n}@import.example`,
  role: "Employee",
  location: "",
  area: "Stores",
  teams: "",
  mode: "",
  ...changes,
});
const usersOf = (query: Query, a: Customer) =>
  query<{ first_name: string; last_name: string; status: string }>(
    "select first_name, last_name, status from public.users where entity_id = $1 and first_name = 'Person' order by created_at, last_name",
    [a.id],
  );

describe("users", () => {
  it("shows 12 rows with problems of 100, keeps nothing, then imports the 88 good ones", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const [taken] = await query<{ username: string }>("select username from public.user_logins where user_id = $1", [
        lead.id,
      ]);
      const bad: Row[] = [
        { username: taken!.username },
        { username: "person1.import" },
        { location: "Kollam" },
        { area: "Attic" },
        { email: "not an email" },
        { email: "person2@import.example" },
        { role: "Emperor" },
        { role: "Super Admin" },
        { name: "" },
        { teams: "Sales; Rowers" },
        { mode: "loud" },
        { mobile: "12" },
      ];
      const rows = Array.from({ length: 100 }, (_, n) => user(n + 1, bad[n - 88] ?? {}));
      const seen = await preview(query, admin, "users", rows);
      expect(seen).toMatchObject({ found: 100, good: 88 });
      expect(whys(seen)).toEqual([
        "90 duplicate: username",
        "91 duplicate: username",
        "92 unknown: location",
        "93 unknown: area",
        "94 invalid: email",
        "95 duplicate: email",
        "96 unknown: role",
        "97 invalid: role",
        "98 invalid: name",
        "99 unknown: teams",
        "100 invalid: mode",
        "101 invalid: mobile",
      ]);
      expect(await usersOf(query, a)).toEqual([]);
      expect(
        await query("select 1 from public.audit_log where entity_id = $1 and action = 'User added'", [a.id]),
      ).toEqual([]);

      const links = rows.map((_, n) => `link ${n} ${a.id}`);
      const done = await commit(query, admin, seen.id, links);
      expect(done).toMatchObject({ found: 100, good: 88 });
      expect(done.invite).toHaveLength(88);
      expect(done.invite[0]).toEqual({ at: 1, email: "person1@import.example", first_name: "Person" });
      const made = await usersOf(query, a);
      expect(made).toHaveLength(88);
      expect(made[0]).toMatchObject({ status: "invited" });
      expect(
        await query(
          "select l.username from public.invitations i join public.user_logins l on l.user_id = i.user_id where i.token_hash = $1",
          [links[6]],
        ),
      ).toEqual([{ username: "person7.import" }]);
      expect(
        await query(
          "select detail, before_after -> 'after' as after from public.audit_log where entity_id = $1 and action = 'Spreadsheet imported'",
          [a.id],
        ),
      ).toEqual([{ detail: "users", after: { rows: 100, imported: 88 } }]);
      expect(await query("select rows from public.import_jobs where id = $1", [seen.id])).toEqual([{ rows: null }]);
      expect(await refused(query, admin, "public.import_commit($1, $2)", [seen.id, links])).toBe("already_added");
    });
  });

  it("finds places, teams and the reporting manager by name, however they are typed", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const [head] = await query<{ name: string }>("select name from public.locations where id = $1", [
        a.locations.head,
      ]);
      const typed = user(1, {
        location: ` ${head!.name.toUpperCase()} `,
        area: "sales",
        teams: "desk, Sales",
        manager: "LEAD test",
        mode: "Background",
        title: "Clerk",
      });
      const seen = await preview(query, admin, "users", [typed]);
      expect(seen.problems).toEqual([]);
      await commit(query, admin, seen.id, ["one"]);
      expect(
        await query(
          `select u.area_id, u.reporting_manager_id, u.mode_override, u.title, (select count(*)::int from public.team_members m where m.user_id = u.id) as teams
           from public.users u where u.entity_id = $1 and u.first_name = 'Person'`,
          [a.id],
        ),
      ).toEqual([
        {
          area_id: a.areas.sales,
          reporting_manager_id: lead.id,
          mode_override: "background",
          title: "Clerk",
          teams: 2,
        },
      ]);
      // Two places have a Sales, so the row must say which.
      expect(whys(await preview(query, admin, "users", [user(2, { area: "Sales" })]))).toEqual(["2 several: area"]);
    });
  });

  it("says which rows have no Work seat left", async () => {
    await start(async (query, a) => {
      const [seats] = await query<{ used: number }>(
        "select count(*)::int as used from public.users where entity_id = $1 and has_work_login and status <> 'deactivated'",
        [a.id],
      );
      await query("update public.subscriptions set work_seats = $2 where entity_id = $1", [a.id, seats!.used + 1]);
      const rows = [1, 2, 3].map((n) => user(n, { work_login: n < 3 ? "Yes" : "no" }));
      expect(whys(await preview(query, a.people.admin, "users", rows))).toEqual(["3 seat_needed"]);
    });
  });
});

describe("Devices", () => {
  it("sets up devices that have joined, found by number or Windows name", async () => {
    await start(async (query, a, b) => {
      const { admin, employee } = a.people;
      const devices = await query<{ id: string; number: string; windows_name: string }>(
        "select id, number, windows_name from public.devices where entity_id = $1 order by sequence",
        [a.id],
      );
      const one = devices.find((device) => device.id === a.devices.stores)!;
      const [other] = await query<{ windows_name: string }>(
        "update public.devices set windows_name = 'ONLY-THEIRS' where id = $1 returning windows_name",
        [b.devices.stores],
      );
      const seen = await preview(query, admin, "devices", [
        { name: one.number, use: "One person", person: "employee test", ownership: "" },
        { name: "NOT-HERE", use: "Shared", area: "Stores" },
        { name: one.number, use: "Kiosk" },
        { name: one.number, use: "Personal" },
        { name: one.number, use: "Shared", area: "" },
        { name: one.number, use: "Shared", area: "Stores", ownership: "Employee" },
        { name: other!.windows_name, use: "Shared", area: "Stores" },
        // The number of before 25 December 2026 finds it too.
        { name: one.number.replace("DEV-", "PC-"), use: "Kiosk" },
      ]);
      expect(whys(seen)).toEqual([
        "3 unknown: name",
        "4 invalid: use",
        "5 invalid: person",
        "6 invalid: area",
        "7 invalid: work_accounts",
        "8 unknown: name",
        "9 invalid: use",
      ]);
      await commit(query, admin, seen.id);
      expect(
        await query("select device_use, person_id, ownership from public.devices where id = $1", [one.id]),
      ).toEqual([{ device_use: "personal", person_id: employee.id, ownership: "company" }]);
    });
  });
});

describe("a device of an employee's own", () => {
  it("stays theirs, with its work accounts, when the cells about that are empty", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      const [device] = await query<{ number: string }>("select number from public.devices where id = $1", [
        a.devices.stores,
      ]);
      const row = { name: device!.number, use: "Personal", person: "employee test" };
      const set = async (changes: Row) =>
        commit(query, admin, (await preview(query, admin, "devices", [{ ...row, ...changes }])).id);
      await set({ ownership: "Employee", work_accounts: "asha.office" });
      expect(await set({})).toMatchObject({ good: 1 });
      expect(
        await query(
          `select p.ownership, p.person_id, array(select a.name from public.device_accounts a where a.device_id = p.id and a.is_work_account) as accounts
           from public.devices p where p.id = $1`,
          [a.devices.stores],
        ),
      ).toEqual([{ ownership: "employee", person_id: employee.id, accounts: ["asha.office"] }]);
      await set({ ownership: "Company" });
      expect(await query("select ownership from public.devices where id = $1", [a.devices.stores])).toEqual([
        { ownership: "company" },
      ]);
    });
  });
});

describe("tasks", () => {
  const task = (title: string, changes: Row = {}): Row => ({
    project: "P001",
    title,
    assignee: "",
    due: "",
    estimate: "",
    ...changes,
  });

  it("makes them, and tells each person once", async () => {
    await start(async (query, a) => {
      const { admin, employee, lead } = a.people;
      await query("delete from public.notifications");
      const seen = await preview(query, admin, "tasks", [
        task("Count the shelves", { assignee: "employee test", due: "2027-01-15", estimate: "1.5" }),
        task("Count the doors", { assignee: "employee test" }),
        task("Paint the door", { assignee: "lead Test" }),
        task("Nobody's yet", { project: "p001" }),
        task("", {}),
        task("Elsewhere", { project: "P999" }),
        task("Late", { due: "soon" }),
        task("Long", { estimate: "two" }),
        task("Whose", { assignee: "Nobody Here" }),
      ]);
      // Every task has someone who does it.
      expect(whys(seen)).toEqual([
        "5 invalid: assignee",
        "6 invalid: title",
        "7 unknown: project",
        "8 invalid: due_on",
        "9 invalid: estimate",
        "10 unknown: assignee",
      ]);
      expect(await query("select 1 from public.notifications")).toEqual([]);
      expect(await commit(query, admin, seen.id)).toMatchObject({ good: 3 });
      expect(
        await query(
          "select title, estimate_min, due_on::text as due_on, assignee_id from public.tasks where title = 'Count the shelves'",
        ),
      ).toEqual([{ title: "Count the shelves", estimate_min: 90, due_on: "2027-01-15", assignee_id: employee.id }]);
      expect(
        await query("select person_id, event, facts ->> 'count' as many from public.notifications order by event"),
      ).toEqual([
        { person_id: lead.id, event: "task_assigned", many: null },
        { person_id: employee.id, event: "tasks_assigned", many: "2" },
      ]);
    });
  });
});

describe("app lists", () => {
  it("puts apps and sites on the company's list", async () => {
    await start(async (query, a) => {
      const seen = await preview(query, a.people.admin, "apps", [
        { name: "Abacus", group: "Productive" },
        { name: "games.example", group: "unproductive" },
        { name: "Solitaire", group: "Fun" },
        { name: "", group: "Neutral" },
      ]);
      expect(seen).toMatchObject({ found: 4, good: 2 });
      expect(whys(seen)).toEqual(["4 invalid: group", "5 invalid: name"]);
      expect(
        await query("select 1 from public.productivity_items where entity_id = $1 and name = 'Abacus'", [a.id]),
      ).toEqual([]);
      await commit(query, a.people.admin, seen.id);
      expect(
        await query("select 1 from public.productivity_items where entity_id = $1 and name = 'Abacus'", [a.id]),
      ).toHaveLength(1);
    });
  });
});

it("puts them on the list of a company that has no team, too", async () => {
  await start(async (query, a) => {
    await query(
      "create or replace function app.my_team_ids() returns uuid[] language sql stable set search_path = '' as $$ select '{}'::uuid[] $$",
    );
    const seen = await preview(query, a.people.admin, "apps", [{ name: "Abacus", group: "Productive" }]);
    expect(seen).toMatchObject({ good: 1, problems: [] });
  });
});

describe("an import", () => {
  it("is for those who manage the company's lists, and only their own preview", async () => {
    await start(async (query, a, b) => {
      const { admin, owner, manager, employee } = a.people;
      expect(await asked(query, admin, "public.import_choices()")).toEqual(["users", "devices", "tasks", "apps"]);
      for (const person of [manager, employee]) {
        expect(await refused(query, person, "public.import_choices()")).toBe("forbidden");
        expect(await refused(query, person, "public.import_preview($1, 'users', '[{}]')", [randomUUID()])).toBe(
          "forbidden",
        );
      }
      const seen = await preview(query, admin, "users", [user(1)]);
      for (const person of [owner, b.people.admin])
        expect(await refused(query, person, "public.import_commit($1, '{x}')", [seen.id])).toBe("not_found");
      expect(await refused(query, admin, "public.import_commit($1)", [seen.id])).toBe("invalid: links");
      expect(await refused(query, admin, "public.import_preview($1, 'cats', '[{}]')", [randomUUID()])).toBe(
        "forbidden",
      );
    });
  });

  it("takes 500 rows at most, and the newest preview only", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      const tried = (rows: unknown) =>
        refused(query, admin, "public.import_preview($1, 'apps', $2::jsonb)", [randomUUID(), JSON.stringify(rows)]);
      expect(await tried([])).toBe("invalid: rows");
      expect(await tried({})).toBe("invalid: rows");
      expect(await tried(Array.from({ length: 501 }, () => ({ name: "x" })))).toBe("too_many_rows");
      const first = await preview(query, admin, "users", [user(1)]);
      await preview(query, admin, "users", [user(2)]);
      expect(await refused(query, admin, "public.import_commit($1, '{x}')", [first.id])).toBe("not_found");
    });
  });

  it("forgets rows that nobody imported after a day", async () => {
    await start(async (query, a) => {
      const seen = await preview(query, a.people.admin, "users", [user(1)]);
      await query("select app.job_exports()");
      expect(await query("select 1 from public.import_jobs where id = $1", [seen.id])).toHaveLength(1);
      await query("update public.import_jobs set created_at = now() - interval '25 hours' where id = $1", [seen.id]);
      await query("select app.job_exports()");
      expect(await query("select 1 from public.import_jobs where id = $1", [seen.id])).toEqual([]);
    });
  });

  it("names the rows that are refused only at the import", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const seen = await preview(query, admin, "users", [user(1), user(2)]);
      await query("update public.user_logins set username = 'person2.import' where user_id = $1", [lead.id]);
      const done = await commit(query, admin, seen.id, ["a".repeat(64), "b".repeat(64)]);
      expect(done).toMatchObject({ good: 1, problems: [{ row: 3, why: "duplicate: username" }] });
    });
  });

  it("notes each check of users in the audit trail, and takes 20 files in 10 minutes", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      const one = [JSON.stringify([{ row: 2, ...user(1) }])];
      const check = "public.import_preview(gen_random_uuid(), 'users', $1::jsonb)";
      for (let n = 0; n < 20; n++) await asked(query, admin, check, one);
      expect(await refused(query, admin, check, one)).toBe("too_many_tries");
      expect(
        await query(
          "select count(*)::int as times, min(before_after -> 'after' ->> 'rows') as rows from public.audit_log where entity_id = $1 and action = 'Spreadsheet checked'",
          [a.id],
        ),
      ).toEqual([{ times: 20, rows: "1" }]);
      await query("update app.limits set locked_until = locked_until - interval '9 minutes' where key like 'import %'");
      expect(await refused(query, admin, check, one)).toBe("too_many_tries");
    });
  });

  it("takes 500 users of a company of 2,000, with teams and managers by name", async () => {
    await start(async (query, a) => {
      await query(
        `insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status)
         select entity_id, app.new_user_number(), 'Colleague', n::text, role_id, home_location_id, area_id, 'active'
         from public.users cross join generate_series(1, 2000) n where id = $1`,
        [a.people.employee.id],
      );
      await query("analyze public.users");
      const rows = Array.from({ length: 500 }, (_, n) =>
        user(n + 1, { manager: `Colleague ${n + 1}`, teams: "Sales" }),
      );
      const began = Date.now();
      const seen = await preview(query, a.people.admin, "users", rows);
      expect(seen).toMatchObject({ good: 500, problems: [] });
      const links = rows.map((_, n) => n.toString(16).padStart(64, "0"));
      expect((await commit(query, a.people.admin, seen.id, links)).good).toBe(500);
      // Each of the two may take 60 seconds. This one says when they get much slower.
      expect(Date.now() - began).toBeLessThan(25_000);
    });
  }, 60_000);

  it("may take longer than a page's other questions", async () => {
    const { rows } = await pool.query(
      "select proname, proconfig from pg_proc where proname in ('import_preview', 'import_commit') order by 1",
    );
    for (const { proname, proconfig } of rows) expect(proconfig, proname).toContain("statement_timeout=60s");
  });
});
