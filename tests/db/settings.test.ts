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
const roleOf = async (query: Query, customer: Customer, base: string) =>
  (
    await query<{ id: string }>("select id from public.roles where entity_id = $1 and base = $2 order by created_at", [
      customer.id,
      base,
    ])
  )[0]!.id;
const newestAudit = async (query: Query, customer: Customer) =>
  (
    await query<Row>(
      // Everything in a test has one time, so the order of the commands decides. A row's place (ctid) can be an old gap.
      "select action, detail, before_after from public.audit_log where entity_id = $1 order by created_at desc, cmin::text::int desc limit 1",
      [customer.id],
    )
  )[0]!;

const saveLocation = "public.location_save($1, $2, $3, $4, $5, $6, $7, $8)";
const location = (
  changes: Partial<Record<"id" | "name" | "short" | "code" | "zone" | "phone", string | null>> = {},
) => [
  changes.id ?? null,
  changes.name ?? "Chennai Branch",
  changes.short ?? null,
  changes.code ?? null,
  "Chennai",
  "12 Beach Road",
  changes.phone === undefined ? "+914400001234" : changes.phone,
  changes.zone ?? "Asia/Kolkata",
];

describe("a location", () => {
  it("is added with one area, a short name and an ID of its own", async () => {
    await start(async (query, a) => {
      const id = await asked<string>(query, a.people.admin, saveLocation, location());
      expect(
        await query("select name, short_name, code, city, phone, time_zone from public.locations where id = $1", [id]),
      ).toEqual([
        {
          name: "Chennai Branch",
          short_name: "Chennai Branch",
          code: "CHENNAIBRANCH",
          city: "Chennai",
          phone: "+914400001234",
          time_zone: "Asia/Kolkata",
        },
      ]);
      expect(await query("select name from public.areas where location_id = $1", [id])).toEqual([{ name: "General" }]);
      expect(await newestAudit(query, a)).toMatchObject({ action: "Location added", detail: "Chennai Branch" });

      const long = await asked<string>(query, a.people.admin, saveLocation, location({ name: "Chennai Branch Two" }));
      const next = await asked<string>(query, a.people.admin, saveLocation, location({ name: "Chennai Branch Three" }));
      expect(
        await query("select short_name, code from public.locations where id = any ($1) order by created_at, code", [
          [long, next],
        ]),
      ).toEqual([
        { short_name: "Chennai Branc 3", code: "CHENNAIBRANCHTH" },
        { short_name: "Chennai Branc 2", code: "CHENNAIBRANCHTW" },
      ]);
    });
  });

  it("refuses a name, short name or ID that another one has, a wrong time zone and a wrong phone number", async () => {
    await start(async (query, a, b) => {
      await asked(query, a.people.admin, saveLocation, location({ short: "CHN", code: "chn-1" }));
      const save = (changes: Parameters<typeof location>[0]) =>
        refused(query, a.people.admin, saveLocation, location(changes));
      expect(await save({ name: "chennai branch" })).toBe("duplicate: name");
      expect(await save({ name: "Other", short: "chn" })).toBe("duplicate: short");
      expect(await save({ name: "Other", code: "CHN-1" })).toBe("duplicate: code");
      expect(await save({ name: "Other", code: "no spaces" })).toBe("invalid: code");
      expect(await save({ name: "Other", zone: "Asia/Nowhere" })).toBe("invalid: zone");
      expect(await save({ name: "Other", phone: "0484 123" })).toBe("invalid: phone");
      expect(await save({ name: "O" })).toBe("invalid: name");
      expect(await save({ id: b.locations.head })).toBe("not_found");
    });
  });

  it("is renamed, and keeps its short name and ID", async () => {
    await start(async (query, a) => {
      await asked(
        query,
        a.people.admin,
        saveLocation,
        location({ id: a.locations.head, name: "Main Office", short: "Head", code: "HEAD" }),
      );
      expect(
        await query("select name, short_name, code from public.locations where id = $1", [a.locations.head]),
      ).toEqual([{ name: "Main Office", short_name: "Head", code: "HEAD" }]);
      expect(await newestAudit(query, a)).toMatchObject({
        action: "Location changed",
        before_after: { before: { name: "Head" }, after: { name: "Main Office" } },
      });
    });
  });

  it("with people or devices can't be deleted, and says how many to move first", async () => {
    await start(async (query, a) => {
      const remove = "public.location_deactivate($1)";
      expect(await asked(query, a.people.admin, remove, [a.locations.head])).toEqual({ devices: 2, people: 6 });
      expect(await asked(query, a.people.admin, remove, [a.locations.branch])).toEqual({ devices: 0, people: 1 });
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.outsider.id]);
      expect(await asked(query, a.people.admin, remove, [a.locations.branch])).toBeNull();
      expect(await newestAudit(query, a)).toMatchObject({ action: "Location deleted", detail: "Branch" });
      const places = await asked<{ name: string }[]>(query, a.people.admin, "public.places_list()");
      expect(places.map((place) => place.name)).toEqual(["Head"]);
      // Its name is free again, and nobody can be moved into it any more.
      await asked(query, a.people.admin, saveLocation, location({ name: "Branch", short: "Branch", code: "BRANCH" }));
      const move = "update public.users set home_location_id = $1, area_id = $2 where id = $3";
      const gone = [a.locations.branch, a.areas.branchSales];
      expect(await refusal(query, move, [...gone, a.people.employee.id])).toBe("invalid: place");
      expect(
        await refusal(query, "update public.devices set location_id = $1, area_id = $2 where id = $3", [
          ...gone,
          a.devices.stores,
        ]),
      ).toBe("invalid: place");
      expect(
        await refusal(query, "update public.users set status = 'active' where id = $1", [a.people.outsider.id]),
      ).toBe("invalid: place");
    });
  });

  it("gets areas, which can be renamed", async () => {
    await start(async (query, a, b) => {
      const save = "public.area_save($1, $2, $3)";
      const id = await asked(query, a.people.admin, save, [null, a.locations.branch, "Documentation"]);
      await asked(query, a.people.admin, save, [id, a.locations.branch, "Papers"]);
      expect(await query("select name from public.areas where id = $1", [id])).toEqual([{ name: "Papers" }]);
      expect(await refused(query, a.people.admin, save, [null, a.locations.branch, "papers"])).toBe("duplicate: name");
      expect(await refused(query, a.people.admin, save, [null, a.locations.branch, "P"])).toBe("invalid: name");
      expect(await refused(query, a.people.admin, save, [null, b.locations.branch, "Mine"])).toBe("not_found");
      expect(await refused(query, a.people.admin, save, [b.areas.sales, b.locations.head, "Mine"])).toBe("not_found");
    });
  });

  it("is listed with what a person may see in it", async () => {
    await start(async (query, a) => {
      type Place = {
        name: string;
        devices: number;
        people: number;
        areas: { name: string; devices: number; people: number }[];
      };
      const list = (person: Person) => asked<Place[]>(query, person, "public.places_list()");
      await query("update public.locations set created_at = created_at - interval '1 day' where id = $1", [
        a.locations.head,
      ]);
      const all = await list(a.people.admin);
      expect(all.map(({ name, devices, people }) => [name, devices, people])).toEqual([
        ["Head", 2, 6],
        ["Branch", 0, 1],
      ]);
      expect(all[0]!.areas).toMatchObject([
        { name: "Sales", devices: 0, people: 2 },
        { name: "Stores", devices: 2, people: 4 },
      ]);
      expect((await list(a.people.manager)).map(({ name }) => name)).toEqual(["Head"]);
      expect(await refused(query, a.people.employee, "public.places_list()")).toBe("forbidden");
    });
  });
});

describe("a team", () => {
  const save = "public.team_save($1, $2, $3, $4)";
  it("has a name and a manager who may be one", async () => {
    await start(async (query, a, b) => {
      const id = await asked(query, a.people.admin, save, [null, "Night desk", "Late calls", a.people.lead.id]);
      expect(await newestAudit(query, a)).toMatchObject({ action: "Team added", detail: "Night desk" });
      await asked(query, a.people.admin, save, [id, "Late desk", null, a.people.admin.id]);
      expect(await query("select name, about, manager_id from public.teams where id = $1", [id])).toEqual([
        { name: "Late desk", about: null, manager_id: a.people.admin.id },
      ]);
      const wrong = (values: unknown[]) => refused(query, a.people.admin, save, values);
      expect(await wrong([null, "sales", null, a.people.lead.id])).toBe("duplicate: name");
      expect(await wrong([null, "S", null, a.people.lead.id])).toBe("invalid: name");
      expect(await wrong([null, "New", "x".repeat(201), a.people.lead.id])).toBe("invalid: about");
      for (const manager of [a.people.employee.id, a.people.auditor.id, b.people.manager.id, null])
        expect(await wrong([null, "New", null, manager])).toBe("invalid: manager");
      expect(await wrong([b.teams.sales, "New", null, a.people.lead.id])).toBe("not_found");
    });
  });

  it("is listed with its manager, members and locations", async () => {
    await start(async (query, a) => {
      expect(await asked(query, a.people.auditor, "public.teams_list()")).toEqual([]);
      expect(await asked(query, a.people.admin, "public.teams_list()")).toMatchObject([
        { name: "Desk", manager: "lead Test", manager_id: a.people.lead.id, members: 1, locations: ["Head"] },
        { name: "Sales", manager: "manager Test", members: 1, locations: ["Head"] },
      ]);
      expect(await refused(query, a.people.employee, "public.teams_list()")).toBe("forbidden");
    });
  });
});

it("everyone in a company knows its name, its reporting chain and its words", async () => {
  await start(async (query, a, b) => {
    await query("delete from public.terminology");
    await query("update public.entities set name = 'Alpha Traders', reporting_chain = 'direct' where id = $1", [a.id]);
    await asked(query, a.people.admin, "public.terms_save($1)", [
      JSON.stringify({ task: { singular: "Step", plural: "Steps" } }),
    ]);
    expect(await asked(query, a.people.employee, "public.my_company()")).toEqual({
      name: "Alpha Traders",
      reporting_chain: "direct",
      words: [{ word: "task", singular: "Step", plural: "Steps" }],
    });
    expect(await asked(query, b.people.employee, "public.my_company()")).toMatchObject({ words: [] });
    await query("update public.sessions set ended_at = now()");
    expect(await asked(query, a.people.employee, "public.my_company()")).toBeNull();
  });
});

describe("the customer's own words", () => {
  const save = "public.terms_save($1)";
  it("are saved with a plural, read by everyone in the company, and cleared by an empty box", async () => {
    await start(async (query, a, b) => {
      const own = () => query("select word, singular, plural from public.terminology order by word");
      await query("delete from public.terminology");
      await asked(query, a.people.admin, save, [
        JSON.stringify({ project: { singular: " Job ", plural: "Jobs" }, area: { singular: "", plural: "" } }),
      ]);
      expect(await as(query, a.people.employee.signIn, own)).toEqual([
        { word: "project", singular: "Job", plural: "Jobs" },
      ]);
      expect(await as(query, b.people.employee.signIn, own)).toEqual([]);
      expect(await newestAudit(query, a)).toMatchObject({ action: "Words changed" });
      await asked(query, a.people.admin, save, [JSON.stringify({ project: { singular: "", plural: "" } })]);
      expect(await own()).toEqual([]);
    });
  });

  it("have 1 to 30 letters", async () => {
    await start(async (query, a) => {
      const project = (singular: string, plural = "Jobs") => [JSON.stringify({ project: { singular, plural } })];
      await asked(query, a.people.admin, save, project("x".repeat(30)));
      expect(await refused(query, a.people.admin, save, project("x".repeat(31)))).toBe("invalid: project");
      expect(await refused(query, a.people.admin, save, project("Job", "x".repeat(31)))).toBe("invalid: project");
      expect(await refused(query, a.people.admin, save, project("Job", " "))).toBe("invalid: project");
      expect(await refused(query, a.people.admin, save, ['{"invoice": {"singular": "Bill", "plural": "Bills"}}'])).toBe(
        "invalid: invoice",
      );
    });
  });
});

describe("a role", () => {
  const copy = "public.role_duplicate($1, $2)";
  const rights = "public.role_rights_save($1, $2, $3)";
  const held = async (query: Query, role: string) =>
    (
      await query<{ permission: string }>(
        "select permission from public.role_permissions where role_id = $1 order by permission",
        [role],
      )
    ).map((row) => row.permission);

  it("starts as a copy of another", async () => {
    await start(async (query, a) => {
      const manager = await roleOf(query, a, "manager");
      await query(
        "insert into public.role_permissions (entity_id, role_id, permission) values ($1, $2, 'screenshots.view')",
        [a.id, manager],
      );
      await query(
        `update public.roles set default_mode = 'background', two_factor = 'optional', two_factor_email = false,
           remember_days = 3 where id = $1`,
        [manager],
      );
      const id = await asked<string>(query, a.people.owner, copy, [manager, "Team Lead"]);
      expect(await held(query, id)).toEqual(await held(query, manager));
      const settings = (role: string) =>
        query(
          `select base, default_mode, two_factor, two_factor_app, two_factor_email, remember_days, is_locked, s.kind
           from public.roles r left join public.approver_settings s on s.role_id = r.id where r.id = $1`,
          [role],
        );
      expect(await settings(id)).toEqual(await settings(manager));
      expect(await newestAudit(query, a)).toMatchObject({
        action: "Role added",
        detail: "Team Lead, a copy of Manager",
      });
      expect(await refused(query, a.people.owner, copy, [manager, "team lead"])).toBe("duplicate: name");
      expect(await refused(query, a.people.owner, copy, [manager, "T"])).toBe("invalid: name");
    });
  });

  it("can't be copied from Super Admin, from another customer, or by someone who lacks one of its rights", async () => {
    await start(async (query, a, b) => {
      expect(await refused(query, a.people.owner, copy, [await roleOf(query, a, "super_admin"), "Boss"])).toBe(
        "invalid: from",
      );
      expect(await refused(query, a.people.owner, copy, [await roleOf(query, b, "manager"), "Lead"])).toBe("not_found");
      const manager = await roleOf(query, a, "manager");
      await asked(query, a.people.owner, rights, [manager, ["live.start"], true]);
      expect(await refused(query, a.people.admin, copy, [manager, "Lead"])).toBe("not_held");
    });
  });

  it("gets a right only from someone who holds it", async () => {
    await start(async (query, a) => {
      const manager = await roleOf(query, a, "manager");
      expect(await refused(query, a.people.admin, rights, [manager, ["screenshots.view"], true])).toBe("not_held");
      expect(await held(query, manager)).not.toContain("screenshots.view");
      await asked(query, a.people.owner, rights, [await roleOf(query, a, "admin"), ["screenshots.view"], true]);
      await asked(query, a.people.admin, rights, [manager, ["screenshots.view"], true]);
      expect(await held(query, manager)).toContain("screenshots.view");
      expect(await newestAudit(query, a)).toMatchObject({
        action: "Role changed",
        detail: "Manager",
        before_after: { before: { "screenshots.view": false }, after: { "screenshots.view": true } },
      });
      await asked(query, a.people.admin, rights, [manager, ["screenshots.view", "alerts.decide"], false]);
      expect(await held(query, manager)).not.toContain("alerts.decide");
      // What a Super Admin gave, an Admin without the right can't take away and then not give back.
      await asked(query, a.people.owner, rights, [manager, ["live.start"], true]);
      expect(await refused(query, a.people.admin, rights, [manager, ["live.start"], false])).toBe("not_held");
    });
  });

  it("never gets a right that its kind can't have", async () => {
    await start(async (query, a) => {
      const employee = await roleOf(query, a, "employee");
      expect(await refused(query, a.people.owner, rights, [employee, ["screenshots.view"], true])).toMatch(/^invalid/);
      expect(await refused(query, a.people.owner, rights, [employee, ["no.such"], true])).toMatch(/^invalid/);
    });
  });

  it("is renamed, and deleted once nobody has it", async () => {
    await start(async (query, a) => {
      const manager = await roleOf(query, a, "manager");
      const lead = await asked<string>(query, a.people.admin, copy, [manager, "Lead"]);
      await asked(query, a.people.admin, "public.role_rename($1, $2)", [lead, "Team Lead"]);
      expect(await query("select name from public.roles where id = $1", [lead])).toEqual([{ name: "Team Lead" }]);
      expect(await refused(query, a.people.admin, "public.role_rename($1, $2)", [lead, "manager"])).toBe(
        "duplicate: name",
      );
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.lead.id]);
      expect(await asked(query, a.people.admin, "public.role_delete($1)", [manager])).toEqual({
        people: 2,
        deactivated: 1,
      });
      expect(await asked(query, a.people.admin, "public.role_delete($1)", [lead])).toBeNull();
      expect(await query("select from public.roles where id = $1", [lead])).toEqual([]);
      expect(await newestAudit(query, a)).toMatchObject({ action: "Role deleted", detail: "Team Lead" });
    });
  });

  it("Super Admin can't be edited, renamed or deleted, by its own people either", async () => {
    await start(async (query, a) => {
      const top = await roleOf(query, a, "super_admin");
      for (const [does, values] of [
        ["public.role_rename($1, $2)", [top, "Owner"]],
        ["public.role_delete($1)", [top]],
        ["public.role_mode_save($1, $2)", [top, "interactive"]],
        ["public.approver_save($1, $2, $3)", [top, "admin", null]],
        [rights, [top, ["screenshots.view"], true]],
      ] as const)
        expect(await refused(query, a.people.owner, does, [...values]), does).toBe("invalid: super_admin");
    });
  });

  it("starts with its sensitive rights off", async () => {
    await start(async (query, a) => {
      expect(
        await query(
          `select g.permission from public.role_permissions g join public.roles r on r.id = g.role_id
           join app.permissions p on p.key = g.permission where r.entity_id = $1 and r.base <> all (p.starts_with)`,
          [a.id],
        ),
      ).toEqual([]);
      expect(await asked(query, a.people.owner, "app.can('screenshots.view')")).toBe(true);
    });
  });

  it("has a mode, which nobody changes for their own role", async () => {
    await start(async (query, a) => {
      const mode = "public.role_mode_save($1, $2)";
      const manager = await roleOf(query, a, "manager");
      const admin = await roleOf(query, a, "admin");
      await asked(query, a.people.admin, mode, [manager, "background"]);
      expect(await query("select default_mode from public.roles where id = $1", [manager])).toEqual([
        { default_mode: "background" },
      ]);
      expect(await refused(query, a.people.admin, mode, [admin, "background"])).toBe("own_role");
      await asked(query, a.people.owner, mode, [admin, "background"]);
      expect(await refused(query, a.people.admin, mode, [manager, "hidden"])).toBe("invalid: mode");
    });
  });

  it("is listed with its people, its approver and what it can have", async () => {
    await start(async (query, a) => {
      const roles = await asked<Row[]>(query, a.people.admin, "public.roles_list()");
      expect(roles.map((role) => role.base)).toEqual(["super_admin", "admin", "manager", "employee", "view_only"]);
      expect(roles[2]).toMatchObject({
        name: "Manager",
        default_mode: "interactive",
        people: ["lead Test", "manager Test"],
        people_count: 2,
        approver: { kind: "reporting_manager" },
      });
      expect(roles[2]!.rights).toContain("alerts.decide");
      expect(roles[2]!.can_have).toContain("screenshots.view");
      expect(roles[4]!.approver).toBeNull();
      const leaders = await asked<Row[]>(query, a.people.admin, "public.leaders_list()");
      expect(leaders.map((person) => person.name)).toEqual(["admin Test", "lead Test", "manager Test", "owner Test"]);
      expect(await refused(query, a.people.manager, "public.roles_list()")).toBe("forbidden");
    });
  });
});

it("a role that a hand-over in progress names is not deleted", async () => {
  await start(async (query, a) => {
    const manager = await roleOf(query, a, "manager");
    const next = await asked<string>(query, a.people.owner, "public.role_duplicate($1, 'Adviser')", [manager]);
    await query(
      `insert into public.handovers (entity_id, from_user_id, to_user_id, next_role_id, from_code_hash, to_code_hash)
       values ($1, $2, $3, $4, 'a', 'b')`,
      [a.id, a.people.owner.id, a.people.admin.id, next],
    );
    expect(await refused(query, a.people.owner, "public.role_delete($1)", [next])).toBe("in_handover");
    await query("update public.handovers set cancelled_at = now()");
    expect(await asked(query, a.people.owner, "public.role_delete($1)", [next])).toBeNull();
  });
});

describe("an approver", () => {
  const save = "public.approver_save($1, $2, $3)";
  const approvers = async (query: Query, person: Person) =>
    query<{ approver_id: string; goes_to: boolean }>("select * from app.approvers_for($1) order by goes_to desc", [
      person.id,
    ]);
  const ids = (rows: { approver_id: string }[]) => rows.map((row) => row.approver_id).sort();

  it("who is a chosen person gets the request, and anyone else in that role can act when they are gone", async () => {
    await start(async (query, a) => {
      await asked(query, a.people.admin, save, [await roleOf(query, a, "employee"), "person", a.people.manager.id]);
      const before = await approvers(query, a.people.employee);
      expect(before.filter((one) => one.goes_to)).toEqual([{ approver_id: a.people.manager.id, goes_to: true }]);
      expect(ids(before)).toEqual([a.people.manager.id, a.people.lead.id].sort());
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.manager.id]);
      expect(await approvers(query, a.people.employee)).toEqual([{ approver_id: a.people.lead.id, goes_to: true }]);
      // Someone who moved to another role doesn't take the request with them, nor open it to that role.
      await query("update public.users set status = 'active', role_id = $2 where id = $1", [
        a.people.manager.id,
        await roleOf(query, a, "employee"),
      ]);
      expect(await approvers(query, a.people.employee)).toEqual([{ approver_id: a.people.lead.id, goes_to: true }]);
    });
  });

  it("who moves to another role that can approve goes on, and deleting their old role changes nothing", async () => {
    await start(async (query, a) => {
      const manager = await roleOf(query, a, "manager");
      const lead = await asked<string>(query, a.people.owner, "public.role_duplicate($1, 'Shift Lead')", [manager]);
      const employee = await roleOf(query, a, "employee");
      await query("update public.users set role_id = $2 where id = $1", [a.people.lead.id, lead]);
      await asked(query, a.people.admin, save, [employee, "person", a.people.lead.id]);
      await query("update public.users set role_id = $2 where id = $1", [a.people.lead.id, manager]);
      const now = await approvers(query, a.people.employee);
      expect(now.filter((one) => one.goes_to)).toEqual([{ approver_id: a.people.lead.id, goes_to: true }]);
      expect(ids(now)).toEqual([a.people.manager.id, a.people.lead.id].sort());

      expect(await asked(query, a.people.owner, "public.role_delete($1)", [lead])).toBeNull();
      expect(await approvers(query, a.people.employee)).toEqual(now);
    });
  });

  it("who is the reporting manager works the same way", async () => {
    await start(async (query, a) => {
      await query("update public.users set reporting_manager_id = $2 where id = $1", [
        a.people.employee.id,
        a.people.lead.id,
      ]);
      expect((await approvers(query, a.people.employee))[0]).toEqual({ approver_id: a.people.lead.id, goes_to: true });
      await query("update public.users set status = 'suspended' where id = $1", [a.people.lead.id]);
      expect(await approvers(query, a.people.employee)).toEqual([{ approver_id: a.people.manager.id, goes_to: true }]);
      expect(await refusal(query, "select * from app.approvers_for($1)", [a.people.outsider.id])).toBe("no_approver");
    });
  });

  it("can be any Super Admin, Admin or Manager, but never the person themselves", async () => {
    await start(async (query, a, b) => {
      const admin = await roleOf(query, a, "admin");
      const employee = await roleOf(query, a, "employee");
      for (const [kind, people] of [
        ["super_admin", [a.people.owner.id]],
        ["admin", [a.people.admin.id]],
        ["manager", [a.people.manager.id, a.people.lead.id].sort()],
      ] as const) {
        await asked(query, a.people.admin, save, [employee, kind, null]);
        expect(ids(await approvers(query, a.people.employee)), kind).toEqual(people);
      }
      await asked(query, a.people.admin, save, [admin, "admin", null]);
      expect(await refusal(query, "select * from app.approvers_for($1)", [a.people.admin.id])).toBe("no_approver");
      for (const [kind, person] of [
        ["person", a.people.employee.id],
        ["person", b.people.manager.id],
        ["person", null],
        ["nobody", null],
        ["admin", a.people.admin.id],
      ])
        expect(await refused(query, a.people.admin, save, [employee, kind, person])).toBe("invalid: approver");
    });
  });

  it("is missing where none is set", async () => {
    await start(async (query, a) => {
      expect(await refusal(query, "select * from app.approvers_for($1)", [a.people.auditor.id])).toBe("no_approver");
    });
  });
});

describe("the company's own details", () => {
  it("are changed by those who may, and the Organisation ID never is", async () => {
    await start(async (query, a) => {
      const save = "public.company_update($1, $2, $3)";
      await asked(query, a.people.admin, save, ["Traders Private Limited", "Traders", "32abcde1234f1z5"]);
      expect(await query("select name, short_name, gstin, org_id from public.entities where id = $1", [a.id])).toEqual([
        { name: "Traders Private Limited", short_name: "Traders", gstin: "32ABCDE1234F1Z5", org_id: "7302948156" },
      ]);
      expect(await newestAudit(query, a)).toMatchObject({ action: "Organisation Profile changed" });
      await asked(query, a.people.admin, save, ["Traders Private Limited", "Traders", ""]);
      expect(await query("select gstin from public.entities where id = $1", [a.id])).toEqual([{ gstin: null }]);
      expect(await refused(query, a.people.admin, save, ["T", "Traders", null])).toBe("invalid: name");
      expect(await refused(query, a.people.admin, save, ["Traders", "T", null])).toBe("invalid: short");
      expect(await refused(query, a.people.admin, save, ["Traders", "Traders", "32ABC"])).toBe("invalid: gstin");
    });
  });
});

it("nobody without the right changes any of it", async () => {
  await start(async (query, a) => {
    const manager = await roleOf(query, a, "manager");
    for (const [does, values] of [
      ["public.company_update($1, $2, $3)", ["Traders", "Traders", null]],
      [saveLocation, location()],
      ["public.location_deactivate($1)", [a.locations.branch]],
      ["public.area_save($1, $2, $3)", [null, a.locations.branch, "Papers"]],
      ["public.team_save($1, $2, $3, $4)", [null, "New", null, a.people.lead.id]],
      ["public.terms_save($1)", ["{}"]],
      ["public.role_duplicate($1, $2)", [manager, "Lead"]],
      ["public.role_rename($1, $2)", [manager, "Lead"]],
      ["public.role_delete($1)", [manager]],
      ["public.role_mode_save($1, $2)", [manager, "background"]],
      ["public.role_rights_save($1, $2, $3)", [manager, ["alerts.view"], false]],
      ["public.approver_save($1, $2, $3)", [manager, "admin", null]],
      ["public.leaders_list()", []],
    ] as const)
      for (const person of [a.people.manager, a.people.employee, a.people.auditor])
        expect(await refused(query, person, does, [...values]), does).toBe("forbidden");
  });
});
