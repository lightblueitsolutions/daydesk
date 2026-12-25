import { afterAll, describe, expect, it } from "vitest";
import { actAs, actAsOwner, as, createPool, refusal, trial, type Query } from "./client";
import { brokenRules, customerTables } from "./table-rules";
import { createCustomer, createTwoCustomers, type Customer } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const customerColumn = (table: string) => (table === "entities" ? "id" : "entity_id");
const ids = (rows: { id: unknown }[]) => rows.map((row) => String(row.id)).sort();
const peopleSeenBy = (query: Query, signIn: string) =>
  as(query, signIn, async () => ids(await query<{ id: string }>("select id from public.users")));

describe("customers A and B", () => {
  it("nobody at A gets any row of B, from any table, and B's own Super Admin does", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      const tables = await customerTables(query);
      expect(tables).toContain("audit_log");
      // Every table in one question for each person: one for each table takes too long as tables are added.
      const counted = (which: string) =>
        tables
          .map(
            (table) =>
              `select '${table}' as name, count(*)::int as rows from public.${table} where ${customerColumn(table)} ${which}`,
          )
          .join(" union all ");
      const own = await as(query, b.people.owner.signIn, () => query(counted(`= '${b.id}'`)));
      expect(own).toHaveLength(tables.length);
      for (const { name, rows } of own)
        expect(rows, `${name} needs a row in tests/db/two-customers.ts`).toBeGreaterThan(0);
      for (const [who, person] of Object.entries(a.people))
        for (const [which, whose] of [
          [`= '${b.id}'`, "B"],
          [`<> '${a.id}'`, "anyone else"],
        ] as const) {
          const others = await as(query, person.signIn, () => query(counted(which)));
          expect(others).toHaveLength(tables.length);
          for (const { name, rows } of others) expect(rows, `${who} of A reads ${name} of ${whose}`).toBe(0);
        }
    });
  });

  it("asking for a row of B by its exact id finds nothing", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      const find = (person: string) => query("select id from public.users where id = $1", [person]);
      expect(await as(query, a.people.owner.signIn, () => find(b.people.employee.id))).toEqual([]);
      expect(await as(query, a.people.owner.signIn, () => find(a.people.employee.id))).toHaveLength(1);
    });
  });

  it("a row can't point at another customer's row", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      for (const [change, target] of [
        [
          "update public.users set role_id = $1 where id = $2",
          (await query("select role_id as id from public.users where id = $1", [b.people.owner.id]))[0]!.id,
        ],
        ["update public.users set reporting_manager_id = $1 where id = $2", b.people.owner.id],
        ["update public.users set scope_set_id = $1 where id = $2", b.managerScope],
        ["update public.teams set manager_id = $1 where manager_id = $2", b.people.owner.id],
      ] as const) {
        expect(await refusal(query, change, [target, a.people.manager.id]), change).toContain("foreign key");
      }
    });
  });

  it("a scope that names another customer's people and places matches nobody", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      const before = await peopleSeenBy(query, a.people.manager.signIn);
      await addToScope(query, a, "person", b.people.employee.id);
      await addToScope(query, a, "location", b.locations.head);
      await addToScope(query, a, "team", b.teams.desk);
      expect(await peopleSeenBy(query, a.people.manager.signIn)).toEqual(before);
    });
  });
});

const addToScope = (
  query: Query,
  customer: Customer,
  kind: string,
  target: string | null,
  side = "include",
  locations?: string[],
) =>
  query(
    `insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id, location_ids)
     values ($1, $2, $3, $4, $5, $6)`,
    [customer.id, customer.managerScope, side, kind, target, locations ?? null],
  );

describe("who sees whom inside one customer", () => {
  const seen = (
    work: (query: Query, a: Customer, see: (who: keyof Customer["people"]) => Promise<string[]>) => Promise<void>,
  ) =>
    trial(pool, async (query) => {
      const a = await createCustomer(query, "Customer A", "7302948156");
      const names = new Map(Object.entries(a.people).map(([name, person]) => [person.id, name]));
      await work(query, a, async (who) =>
        (await peopleSeenBy(query, a.people[who].signIn)).map((id) => names.get(id)!).sort(),
      );
    });
  const everyone = ["admin", "auditor", "employee", "lead", "manager", "outsider", "owner"];

  it("a Super Admin and an Admin see everyone, an Employee only themselves", async () => {
    await seen(async (_query, _a, see) => {
      expect(await see("owner")).toEqual(everyone);
      expect(await see("admin")).toEqual(everyone);
      expect(await see("employee")).toEqual(["employee"]);
      expect(await see("auditor")).toEqual(["auditor"]);
    });
  });

  it("a Manager with one team sees the whole chain below, or only direct reportees when the company says so", async () => {
    await seen(async (query, a, see) => {
      expect(await see("manager")).toEqual(["employee", "lead", "manager"]);
      await query("update public.entities set reporting_chain = 'direct' where id = $1", [a.id]);
      expect(await see("manager")).toEqual(["lead", "manager"]);
    });
  });

  it("only the Manager's places, teams and logins show too", async () => {
    await seen(async (query, a) => {
      await as(query, a.people.manager.signIn, async () => {
        expect(ids(await query<{ id: string }>("select id from public.locations"))).toEqual([a.locations.head]);
        expect(ids(await query<{ id: string }>("select id from public.areas"))).toEqual(
          [a.areas.sales, a.areas.stores].sort(),
        );
        expect(ids(await query<{ id: string }>("select id from public.teams"))).toEqual(
          [a.teams.sales, a.teams.desk].sort(),
        );
        expect(await query("select user_id from public.user_logins")).toHaveLength(3);
        for (const closed of ["entities", "roles", "role_permissions", "audit_log"])
          expect(await query(`select from public.${closed}`), closed).toEqual([]);
      });
    });
  });

  it.each([
    ["a person", (a: Customer) => ["person", a.people.outsider.id] as const, ["outsider"]],
    ["a location", (a: Customer) => ["location", a.locations.branch] as const, ["outsider"]],
    ["an area", (a: Customer) => ["area", a.areas.stores] as const, ["admin", "auditor", "owner"]],
    ["a team", (a: Customer) => ["team", a.teams.desk] as const, []],
    ["the whole company", () => ["all", null] as const, ["admin", "auditor", "outsider", "owner"]],
  ])("adding %s to the viewing scope adds exactly those people", async (_what, pick, added) => {
    await seen(async (query, a, see) => {
      await addToScope(query, a, ...(pick(a) as [string, string | null]));
      expect(await see("manager")).toEqual(["employee", "lead", "manager", ...added].sort());
    });
  });

  it("the same Area in several locations covers only the locations chosen", async () => {
    await seen(async (query, a, see) => {
      await addToScope(query, a, "same_area", a.areas.sales, "include", [a.locations.head]);
      expect(await see("manager")).not.toContain("outsider");
      await addToScope(query, a, "same_area", a.areas.sales, "include", [a.locations.branch]);
      expect(await see("manager")).toContain("outsider");
    });
  });

  it("an exception wins over teams and scope, but never hides a person from themselves", async () => {
    await seen(async (query, a, see) => {
      await addToScope(query, a, "all", null);
      await addToScope(query, a, "person", a.people.employee.id, "exclude");
      await addToScope(query, a, "location", a.locations.branch, "exclude");
      await addToScope(query, a, "area", a.areas.sales, "exclude");
      expect(await see("manager")).toEqual(["admin", "auditor", "manager", "owner"]);
    });
  });

  it("being someone's reporting manager opens nothing by itself", async () => {
    await seen(async (query, a, see) => {
      const before = await see("manager");
      await query("update public.users set reporting_manager_id = $1 where id = any ($2)", [
        a.people.manager.id,
        [a.people.outsider.id, a.people.owner.id],
      ]);
      expect(await see("manager")).toEqual(before);
    });
  });

  it("contact details show only to those who may open User Master, and one's own login always", async () => {
    await seen(async (query, a, see) => {
      const logins = () => as(query, a.people.manager.signIn, () => query("select user_id from public.user_logins"));
      expect(await logins()).toHaveLength(3);
      await query(`delete from public.role_permissions where entity_id = $1 and permission = 'masters.view'`, [a.id]);
      expect(await logins()).toEqual([{ user_id: a.people.manager.id }]);
      expect(await see("manager")).toEqual(["employee", "lead", "manager"]);
      for (const person of [a.people.owner, a.people.manager])
        expect(await as(query, person.signIn, () => refusal(query, "select mobile from public.users"))).toContain(
          "permission denied",
        );
    });
  });

  it("two managers who report to each other don't hang the check", async () => {
    await seen(async (query, a, see) => {
      await query("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
        a.id,
        a.teams.desk,
        a.people.manager.id,
      ]);
      expect(await see("lead")).toEqual(["employee", "lead", "manager"]);
    });
  });

  it("a person who is suspended or deactivated sees nothing at once", async () => {
    await seen(async (query, a, see) => {
      for (const status of ["suspended", "deactivated", "invited"]) {
        await query("update public.users set status = $1 where id = $2", [status, a.people.admin.id]);
        expect(await see("admin"), status).toEqual([]);
      }
    });
  });
});

describe("what a role may do", () => {
  const may = (query: Query, signIn: string | null, right: string) =>
    as(query, signIn, async () => (await query<{ yes: boolean }>("select app.can($1) as yes", [right]))[0]!.yes);

  it("follows Role Master, with sensitive rights off until they are switched on", async () => {
    await trial(pool, async (query) => {
      const a = await createCustomer(query, "Customer A", "7302948156");
      const { owner, admin, manager, auditor, employee } = a.people;
      expect(await may(query, owner.signIn, "screenshots.view")).toBe(true);
      expect(await may(query, admin.signIn, "screenshots.view")).toBe(false);
      expect(await may(query, manager.signIn, "alerts.decide")).toBe(true);
      expect(await may(query, auditor.signIn, "alerts.view")).toBe(true);
      expect(await may(query, auditor.signIn, "alerts.decide")).toBe(false);
      expect(await may(query, employee.signIn, "monitoring.view")).toBe(false);
      await query(
        `insert into public.role_permissions (entity_id, role_id, permission)
         select entity_id, id, 'screenshots.view' from public.roles where entity_id = $1 and base = 'admin'`,
        [a.id],
      );
      expect(await may(query, admin.signIn, "screenshots.view")).toBe(true);
    });
  });

  it("an unknown right is an error, never a yes, even for a Super Admin", async () => {
    await trial(pool, async (query) => {
      const a = await createCustomer(query, "Customer A", "7302948156");
      expect(await as(query, a.people.owner.signIn, () => refusal(query, "select app.can('no.such')"))).toContain(
        "invalid",
      );
    });
  });

  it("a right can't be given to a kind of role that may never have it", async () => {
    await trial(pool, async (query) => {
      const a = await createCustomer(query, "Customer A", "7302948156");
      for (const [base, right] of [
        ["view_only", "screenshots.view"],
        ["employee", "monitoring.view"],
        ["manager", "audit.view"],
        ["super_admin", "audit.view"],
      ])
        expect(
          await refusal(
            query,
            `insert into public.role_permissions (entity_id, role_id, permission)
             select entity_id, id, $3 from public.roles where entity_id = $1 and base = $2`,
            [a.id, base, right],
          ),
          `${base} ${right}`,
        ).toContain("invalid: This kind of role");
    });
  });
});

describe("a role's kind", () => {
  it("never changes, so a role can't keep a right its new kind may never have", async () => {
    await trial(pool, async (query) => {
      const a = await createCustomer(query, "Customer A", "7302948156");
      expect(
        await refusal(query, "update public.roles set base = 'employee' where entity_id = $1 and base = 'manager'", [
          a.id,
        ]),
      ).toContain("never changes");
    });
  });
});

describe("the audit trail", () => {
  it("nobody can edit, delete or empty it, not even the database owner or the server key", async () => {
    await trial(pool, async (query) => {
      const a = await createCustomer(query, "Customer A", "7302948156");
      const changes = [
        "update public.audit_log set action = 'x' where true",
        "delete from public.audit_log where true",
        "truncate public.audit_log",
      ];
      // Not even when the owner tells the database to skip its ordinary checks.
      await query("set local session_replication_role = replica");
      for (const change of changes) expect(await refusal(query, change), change).toContain("audit trail");
      await query("set local session_replication_role = origin");
      for (const change of changes) {
        expect(await refusal(query, change), `owner: ${change}`).toContain("audit trail");
        await actAs(query, "service_role");
        expect(await refusal(query, change), `server key: ${change}`).toContain("permission denied");
        await actAsOwner(query);
        expect(await as(query, a.people.owner.signIn, () => refusal(query, change)), change).toContain(
          "permission denied",
        );
      }
      expect(await as(query, a.people.owner.signIn, () => query("select id from public.audit_log"))).toHaveLength(1);
    });
  });

  it("people can't write to it themselves", async () => {
    await trial(pool, async (query) => {
      const a = await createCustomer(query, "Customer A", "7302948156");
      const calls = [
        `insert into public.audit_log (entity_id, actor_name, action, target_kind, via) values ('${a.id}', 'x', 'x', 'x', 'screen')`,
        `select app.write_audit('${a.id}', null, 'x', 'x', null, null, null)`,
      ];
      for (const call of calls) {
        expect(await as(query, a.people.owner.signIn, () => refusal(query, call))).toContain("permission denied");
        await actAs(query, "service_role");
        expect(await refusal(query, call), "the server key").toContain("permission denied");
        await actAsOwner(query);
      }
    });
  });

  it("keeps the person's name as it was, and never keeps contact details", async () => {
    await trial(pool, async (query) => {
      const a = await createCustomer(query, "Customer A", "7302948156");
      await query("select app.write_audit($1, $2, 'Person changed', 'user', $3, $4, $5)", [
        a.id,
        a.people.admin.id,
        a.people.employee.id,
        { title: "Clerk", mobile: "+910000000001", login: { email: "old@example.com" } },
        { title: "Head clerk", mobile: "+910000000002", login: { email: "new@example.com" } },
      ]);
      await query("update public.users set first_name = 'Renamed' where id = $1", [a.people.admin.id]);
      const [row] = await query(
        "select actor_name, before_after from public.audit_log where action = 'Person changed'",
      );
      expect(row).toEqual({
        actor_name: "admin Test",
        before_after: {
          before: { title: "Clerk", mobile: "changed", login: { email: "changed" } },
          after: { title: "Head clerk", mobile: "changed", login: { email: "changed" } },
        },
      });
    });
  });

  it("says a contact detail changed only when it did, and hides one typed into the note", async () => {
    await trial(pool, async (query) => {
      const a = await createCustomer(query, "Customer A", "7302948156");
      await query("select app.write_audit($1, $2, 'Person changed', 'user', $3, $4, $5, $6)", [
        a.id,
        a.people.admin.id,
        a.people.employee.id,
        { title: "Clerk", mobile: "+910000000001", email: null, people: [{ phone: "1" }, { phone: "2" }] },
        {
          title: "Head clerk",
          mobile: "+910000000001",
          email: "new@example.com",
          people: [{ phone: "1" }, { phone: "3" }],
        },
        "Asked by old.name@example.com and +91 00000 00001 on DEV-016 at 10:05",
      ]);
      const [row] = await query("select detail, before_after from public.audit_log where action = 'Person changed'");
      expect(row).toEqual({
        detail: "Asked by [email] and [phone] on DEV-016 at 10:05",
        before_after: {
          before: { title: "Clerk", email: null, people: [{}, { phone: "changed" }] },
          after: { title: "Head clerk", email: "changed", people: [{}, { phone: "changed" }] },
        },
      });
    });
  });
});

describe("numbers that identify a customer or a person", () => {
  it("are random, never look chosen, and never start with 0", async () => {
    await trial(pool, async (query) => {
      const numbers = await query<{ org: string; person: string }>(
        "select app.new_org_id() as org, app.new_user_number() as person from generate_series(1, 300)",
      );
      for (const { org, person } of numbers) {
        expect(org).toMatch(/^[1-9]\d{9}$/);
        expect(person).toMatch(/^[1-9]\d{7}$/);
      }
      expect(new Set(numbers.map((row) => row.org)).size).toBe(300);
      const fancy = async (number: string) =>
        (await query<{ yes: boolean }>("select app.looks_chosen($1) as yes", [number]))[0]!.yes;
      for (const number of ["5111182937", "7212345908", "9198765402", "1234554321", "12344321"])
        expect(await fancy(number), number).toBe(true);
      for (const number of ["4820193756", "7302948156", "40128301"]) expect(await fancy(number), number).toBe(false);
    });
  });

  it("can't be changed, and are never used again after a deletion", async () => {
    await trial(pool, async (query) => {
      const a = await createCustomer(query, "Customer A", "7302948156");
      expect(await refusal(query, "update public.entities set org_id = '7302948157' where id = $1", [a.id])).toContain(
        "never changes",
      );
      expect(
        await refusal(query, "update public.users set user_number = '40990017' where id = $1", [a.people.owner.id]),
      ).toContain("never changes");
      const [gone] = await query<{ id: string; org_id: string }>(
        `insert into public.entities (org_id, name, short_name, support_name, support_email, support_phone)
         values (app.new_org_id(), 'Gone', 'Gone', 'Help', 'help@example.com', '+910000000000') returning id, org_id`,
      );
      await query("delete from public.entities where id = $1", [gone!.id]);
      expect(
        await refusal(
          query,
          `insert into public.entities (org_id, name, short_name, support_name, support_email, support_phone)
           values ($1, 'Again', 'Again', 'Help', 'help@example.com', '+910000000000')`,
          [gone!.org_id],
        ),
      ).toContain("used before");
    });
  });
});

describe("the check that every new table is kept apart", () => {
  it("finds nothing wrong today", async () => {
    await trial(pool, async (query) => expect(await brokenRules(query)).toEqual([]));
  });

  const table = "create table public.visits (id uuid primary key, entity_id uuid not null references public.entities)";
  const index = "create index on public.visits (entity_id)";
  const lock = "alter table public.visits enable row level security";
  const rule = (words: string) =>
    `create policy visits_read on public.visits for select to authenticated using (${words})`;
  const customer = "entity_id = (select app.my_entity_id())";
  const mine = `${customer} and (select app.can('audit.view'))`;

  it.each<[string, string[], string]>([
    ["no row security", [table, index], "visits: row security is off"],
    ["no rule", [table, index, lock], "visits: needs one read rule, has 0"],
    [
      "a rule without the customer",
      [table, index, lock, rule("true")],
      "visits: the read rule does not check the customer first",
    ],
    [
      "the customer as one of two choices",
      [table, index, lock, rule(`${customer} or true`)],
      "visits: the read rule does not check the customer first",
    ],
    [
      "a second rule that lets more in",
      [table, index, lock, rule(mine), rule("true").replace("visits_read", "more")],
      "visits: needs one read rule, has 2",
    ],
    [
      "a check for every row",
      [table, index, lock, rule(`${customer} and app.can('audit.view')`)],
      'visits: the rule "visits_read" runs a function for every row',
    ],
    [
      "a right that doesn't exist",
      [table, index, lock, rule(`${customer} and (select app.can('visits.view'))`)],
      'visits: the rule "visits_read" names the unknown right visits.view',
    ],
    ["no index", [table, lock, rule(mine)], "visits: no index that starts with entity_id"],
    [
      "no customer column",
      ["create table public.visits (id uuid primary key)", lock],
      "visits: no required entity_id column",
    ],
    [
      "direct writing",
      [table, index, lock, rule(mine), "grant insert on public.visits to authenticated"],
      "visits: authenticated may insert",
    ],
    [
      "visitors reading",
      [table, index, lock, rule(mine), "grant select on public.visits to anon"],
      "visits: anon may select",
    ],
    [
      "a view",
      ["create view public.visits as select id from public.users"],
      "visits: views are not allowed, because they skip row security",
    ],
    [
      "a link that could cross customers",
      [table, index, lock, rule(mine), "alter table public.visits add user_id uuid references public.users (id)"],
      "visits: visits_user_id_fkey could point at another customer",
    ],
    [
      "an unsafe function",
      ["create function app.risky() returns int language sql security definer as 'select 1'"],
      "app.risky(): runs with full rights but no fixed search path",
    ],
    [
      "only the customer checked",
      [table, index, lock, rule(customer)],
      "visits: the read rule checks neither a role nor a scope",
    ],
    [
      "a function that hands out everyone's rows",
      [
        `create function public.everybody() returns setof public.users language sql security definer set search_path = ''
         as 'select * from public.users'`,
        "grant execute on function public.everybody() to authenticated",
      ],
      "everybody(): signed-in people can run it",
    ],
    [
      "an internal helper opened to people",
      ["grant execute on function app.scope_person_ids(uuid, uuid) to authenticated"],
      "app.scope_person_ids(uuid,uuid): signed-in people can run it",
    ],
    [
      "an open table in the app schema",
      ["create table app.visits (id int)", "grant select on app.visits to authenticated"],
      "app.visits: only tables in the public schema may be opened to people",
    ],
    [
      "an open table in a new schema",
      ["create schema extra", "create table extra.visits (id int)", "grant select on extra.visits to anon"],
      "extra.visits: only tables in the public schema may be opened to people",
    ],
    [
      "direct reach for the server key",
      [table, index, lock, rule(mine), "grant select on public.visits to service_role"],
      "visits: the server key can reach it directly",
    ],
  ])("a new table or function with %s turns the checks red", async (_what, steps, problem) => {
    await trial(pool, async (query) => {
      for (const step of steps) await query(step);
      expect(await brokenRules(query)).toContain(problem);
    });
  });

  it("a new table that follows every rule is still missing from the A-against-B test until it has a row", async () => {
    await trial(pool, async (query) => {
      for (const step of [table, index, lock, rule(mine), "grant select on public.visits to authenticated"])
        await query(step);
      expect(await brokenRules(query)).toEqual([]);
      expect(await customerTables(query)).toContain("visits");
      const { b } = await createTwoCustomers(query);
      const rows = await as(query, b.people.owner.signIn, () => query("select id from public.visits"));
      expect(rows).toEqual([]);
    });
  });
});

describe("Demo Exports Private Limited", () => {
  it("exists, is marked demo, and is left out of the customers that totals count", async () => {
    await trial(pool, async (query) => {
      const [demo] = await query("select id, name, is_demo from public.entities where org_id = '4820193756'");
      expect(demo).toMatchObject({ name: "Demo Exports Private Limited", is_demo: true });
      const a = await createCustomer(query, "Customer A", "7302948156");
      const counted = (await query("select app.counted_customers() as id")).map((row) => row.id);
      expect(counted).toContain(a.id);
      expect(counted).not.toContain(demo!.id);
    });
  });

  it("has the prototype's made-up people, places and teams, and sample audit rows", async () => {
    await trial(pool, async (query) => {
      const [counts] = await query(
        `select (select count(*)::int from public.users u where u.entity_id = e.id) as people,
                (select count(*)::int from public.locations l where l.entity_id = e.id) as locations,
                (select count(*)::int from public.areas a where a.entity_id = e.id) as areas,
                (select count(*)::int from public.teams t where t.entity_id = e.id) as teams,
                (select count(*)::int from public.roles r where r.entity_id = e.id) as roles,
                (select count(*)::int from public.audit_log l where l.entity_id = e.id) as audit
         from public.entities e where e.is_demo`,
      );
      expect(counts).toEqual({ people: 31, locations: 4, areas: 14, teams: 7, roles: 6, audit: 9 });
    });
  });

  it("can't receive a real message: every address ends in .example and no mobile number is stored", async () => {
    await trial(pool, async (query) => {
      expect(
        await query(
          `select username from public.user_logins l join public.entities e on e.id = l.entity_id
           where e.is_demo and email not like '%@demoexports.example'`,
        ),
      ).toEqual([]);
      expect(
        await query(
          "select from public.users u join public.entities e on e.id = u.entity_id where e.is_demo and u.mobile is not null",
        ),
      ).toEqual([]);
    });
  });

  it("shows only phone numbers that nobody can have", async () => {
    await trial(pool, async (query) => {
      const numbers = await query<{ phone: string }>(
        `select l.phone from public.locations l join public.entities e on e.id = l.entity_id where e.is_demo
         union all select support_phone from public.entities where is_demo`,
      );
      expect(numbers).toHaveLength(5);
      // No Indian landline starts with 0 after its area code.
      for (const { phone } of numbers) expect(phone.replaceAll(" ", "")).toMatch(/^\+91(484|22)0/);
    });
  });

  it("the demo mark can't be taken off or put on later", async () => {
    await trial(pool, async (query) => {
      expect(await refusal(query, "update public.entities set is_demo = false where is_demo")).toContain(
        "never changes",
      );
    });
  });
});

it("the helpers behind every page work out who asks once, not again for each person in the list", async () => {
  await trial(pool, async (query) => {
    const again = await query(
      `select p.proname from pg_proc p where p.pronamespace = 'app'::regnamespace
         and p.proname in ('my_entity_id', 'my_role_base', 'my_scope_area_ids', 'can', 'need_right')
         and p.prosrc not like '%= (select app.my_user_id())%'`,
    );
    expect(again).toEqual([]);
  });
});
