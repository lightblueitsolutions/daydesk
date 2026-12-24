import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, call, createPool, hash, refusal, trial, type Query, type Row } from "./client";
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
const one = async <T = string>(query: Query, sql: string, values: unknown[] = []) =>
  Object.values((await query(sql, values))[0]!)[0] as T;
const roleOf = (query: Query, customer: Customer, base: string) =>
  one(query, "select id from public.roles where entity_id = $1 and base = $2 order by created_at", [customer.id, base]);
const newestAudit = async (query: Query, customer: Customer) =>
  (
    await query<Row>(
      "select action, detail, before_after from public.audit_log where entity_id = $1 order by created_at desc, cmin::text::bigint desc limit 1",
      [customer.id],
    )
  )[0]!;

const create = "public.user_create($1, $2)";
const update = "public.user_update($1, $2)";
const link = hash("a link");
type Made = { id: string; user_number: string };

/** What the form for a new person sends. */
const newPerson = async (query: Query, customer: Customer, changes: Row = {}) => ({
  first_name: "Lakshmi",
  last_name: "Rao",
  preferred_name: "",
  username: "lakshmi.rao",
  email: "lakshmi@example.com",
  mobile: "+919845000000",
  employee_id: "T-77",
  title: "Clerk",
  role_id: await roleOf(query, customer, "employee"),
  manager_id: customer.people.manager.id,
  area_id: customer.areas.branchSales,
  has_work_login: false,
  ...changes,
});

/** What the form for someone who is there already sends, with everything as it is. */
const asTheyAre = async (query: Query, person: Person, changes: Row = {}) => ({
  ...(await one<Row>(
    query,
    `select to_jsonb(p) from (
       select u.first_name, u.last_name, u.preferred_name, l.username, l.email, u.mobile, u.employee_id, u.title, u.role_id,
         u.reporting_manager_id as manager_id, u.area_id, u.has_work_login, u.mode_override as mode, u.is_monitored,
         u.task_check_on, u.private_time_allowed,
         coalesce((select jsonb_agg(m.team_id) from public.team_members m where m.user_id = u.id), '[]') as team_ids,
         coalesce((select jsonb_agg(jsonb_build_object('side', i.side, 'kind', i.kind, 'target_id', i.target_id,
           'location_ids', i.location_ids)) from public.scope_items i where i.scope_set_id = u.scope_set_id), '[]') as scope
       from public.users u left join public.user_logins l on l.user_id = u.id where u.id = $1) p`,
    [person.id],
  )),
  ...changes,
});

describe("User Master", () => {
  type Listed = { id: string; name: string; status: string; teams: string[]; username: string; location: string };
  const names = async (query: Query, person: Person) =>
    (await asked<Listed[]>(query, person, "public.users_list()")).map((row) => row.name).sort();

  it("shows an Admin everyone in the company, and nobody of another company", async () => {
    await start(async (query, a) => {
      const everyone = await asked<Listed[]>(query, a.people.admin, "public.users_list()");
      expect(everyone).toHaveLength(7);
      expect(everyone.find((row) => row.id === a.people.lead.id)).toMatchObject({
        name: "lead Test",
        username: expect.stringMatching(/^lead\./),
        role: "Manager",
        location: "Head",
        area: "Sales",
        teams: ["Sales"],
        mode: "interactive",
        own_mode: false,
        is_monitored: true,
        has_work_login: true,
        task_check_on: true,
        status: "active",
        user_number: expect.stringMatching(/^[1-9][0-9]{7}$/),
      });
    });
  });

  it("doesn't show a Manager who is limited to one location the people elsewhere", async () => {
    await start(async (query, a) => {
      const auditors = "update public.users set scope_set_id = $1, role_id = $2 where id = $3";
      const head = await one(query, "insert into public.scope_sets (entity_id) values ($1) returning id", [a.id]);
      await query(
        "insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id) values ($1, $2, 'include', 'location', $3)",
        [a.id, head, a.locations.head],
      );
      await query(auditors, [head, await roleOf(query, a, "manager"), a.people.auditor.id]);
      const seen = await names(query, a.people.auditor);
      expect(seen).toContain("employee Test");
      expect(seen).not.toContain("outsider Test");
      expect(await refused(query, a.people.auditor, "public.user_details($1)", [a.people.outsider.id])).toBe(
        "not_found",
      );
    });
  });

  it("stays closed to an Employee", async () => {
    await start(async (query, a) => {
      expect(await refused(query, a.people.employee, "public.users_list()")).toBe("forbidden");
      expect(await refused(query, a.people.employee, "public.user_details($1)", [a.people.employee.id])).toBe(
        "forbidden",
      );
    });
  });

  it("gives the details of one person, and names only the places that the reader sees", async () => {
    await start(async (query, a) => {
      const items = [
        { side: "include", kind: "location", target_id: a.locations.branch },
        { side: "exclude", kind: "person", target_id: a.people.outsider.id },
      ];
      await asked(query, a.people.admin, update, [
        a.people.lead.id,
        await asTheyAre(query, a.people.lead, { scope: items, mobile: "+919845000001", title: "Team lead" }),
      ]);
      const details = await asked<Row>(query, a.people.admin, "public.user_details($1)", [a.people.lead.id]);
      expect(details).toMatchObject({
        first_name: "lead",
        mobile: "+919845000001",
        title: "Team lead",
        team_ids: [a.teams.sales],
        signs_in: true,
        scope: [
          { side: "include", kind: "location", target_id: a.locations.branch, label: "Branch" },
          { side: "exclude", kind: "person", target_id: a.people.outsider.id, label: "outsider Test" },
        ],
      });
      const seen = await asked<{ scope: Row[] }>(query, a.people.manager, "public.user_details($1)", [
        a.people.lead.id,
      ]);
      expect(seen.scope.map((item) => item.label)).toEqual([null, null]);

      await asked(query, a.people.admin, update, [
        a.people.lead.id,
        await asTheyAre(query, a.people.lead, {
          scope: [{ side: "include", kind: "same_area", target_id: a.areas.sales, location_ids: [a.locations.branch] }],
        }),
      ]);
      const places = async (reader: Person) =>
        (await asked<{ scope: Row[] }>(query, reader, "public.user_details($1)", [a.people.lead.id])).scope;
      expect(await places(a.people.admin)).toMatchObject([{ label: "Sales", places: ["Branch"] }]);
      expect(await places(a.people.manager)).toMatchObject([{ label: null, places: null }]);
    });
  });
});

describe("adding a person", () => {
  it("gives them a User ID and an invitation, and writes it down without their contact details", async () => {
    await start(async (query, a) => {
      const made = await asked<Made>(query, a.people.admin, create, [await newPerson(query, a), link]);
      expect(made.user_number).toMatch(/^[1-9][0-9]{7}$/);
      expect(
        await query(
          `select u.first_name, u.status, u.home_location_id, u.mobile, l.username, l.email, l.auth_user_id, i.invited_by
           from public.users u join public.user_logins l on l.user_id = u.id join public.invitations i on i.user_id = u.id
           where u.id = $1 and i.token_hash = $2`,
          [made.id, link],
        ),
      ).toEqual([
        {
          first_name: "Lakshmi",
          status: "invited",
          home_location_id: a.locations.branch,
          mobile: "+919845000000",
          username: "lakshmi.rao",
          email: "lakshmi@example.com",
          auth_user_id: null,
          invited_by: a.people.admin.id,
        },
      ]);
      const audit = await newestAudit(query, a);
      expect(audit).toMatchObject({ action: "User added", detail: "Lakshmi Rao" });
      expect(JSON.stringify(audit)).not.toMatch(/lakshmi@|98450/);
    });
  });

  it("without a username and an email makes someone who is only monitored", async () => {
    await start(async (query, a) => {
      const typed = await newPerson(query, a, { username: "", email: "" });
      const { id } = await asked<Made>(query, a.people.admin, create, [typed, link]);
      expect(await one(query, "select status from public.users where id = $1", [id])).toBe("active");
      expect(await query("select 1 from public.user_logins where user_id = $1", [id])).toEqual([]);
      expect(await query("select 1 from public.invitations where user_id = $1", [id])).toEqual([]);
    });
  });

  it("says which box is wrong", async () => {
    await start(async (query, a, b) => {
      const taken = await one(query, "select username from public.user_logins where user_id = $1", [
        b.people.employee.id,
      ]);
      const email = await one(query, "select email from public.user_logins where user_id = $1", [b.people.employee.id]);
      await query("update public.users set employee_id = 'T-1' where id = $1", [a.people.lead.id]);
      for (const [changes, answer] of [
        [{ first_name: " " }, "invalid: name"],
        [{ last_name: "x".repeat(51) }, "invalid: name"],
        [{ username: taken.toUpperCase() }, "duplicate: username"],
        [{ username: "a b" }, "invalid: username"],
        [{ username: "" }, "invalid: username"],
        [{ email }, "duplicate: email"],
        [{ email: "nobody" }, "invalid: email"],
        [{ email: "" }, "invalid: email"],
        [{ username: "", email: "", has_work_login: true }, "invalid: username"],
        [{ mobile: "12" }, "invalid: mobile"],
        [{ employee_id: "t-1" }, "duplicate: employee_id"],
        [{ role_id: await roleOf(query, b, "employee") }, "invalid: role"],
        [{ role_id: await roleOf(query, a, "super_admin") }, "invalid: role"],
        [{ manager_id: b.people.manager.id }, "invalid: manager"],
        [{ area_id: b.areas.sales }, "invalid: area"],
        [{ area_id: null }, "invalid: area"],
      ] as const)
        expect(
          await refused(query, a.people.admin, create, [await newPerson(query, a, changes), link]),
          JSON.stringify(changes),
        ).toBe(answer);
    });
  });

  it("is for people who may change the Masters, and never gives a role more than they hold themselves", async () => {
    await start(async (query, a) => {
      expect(await refused(query, a.people.manager, create, [await newPerson(query, a), link])).toBe("forbidden");
      const manager = await roleOf(query, a, "manager");
      await query(
        "insert into public.role_permissions (entity_id, role_id, permission) values ($1, $2, 'screenshots.view')",
        [a.id, manager],
      );
      const typed = await newPerson(query, a, { role_id: manager });
      expect(await refused(query, a.people.admin, create, [typed, link])).toBe("not_held");
      expect(await refused(query, a.people.owner, create, [typed, link])).toBeUndefined();
    });
  });

  it("with a password lets them in at once, and only DayDesk's server can do that", async () => {
    await start(async (query, a) => {
      const { id } = await asked<Made>(query, a.people.admin, create, [await newPerson(query, a), link]);
      const signIn = await one(
        query,
        "insert into auth.users (id, email) values (gen_random_uuid(), 'x@y.z') returning id",
      );
      const finish = "public.user_first_password($1, $2, $3)";
      expect(await refused(query, a.people.admin, finish, [link, signIn, true])).toMatch(/permission denied/);
      await asServer(query, () => call(query, finish, [link, signIn, true]));
      expect(
        await query(
          `select u.status, l.auth_user_id, l.password_set_by, l.force_password_reset
           from public.users u join public.user_logins l on l.user_id = u.id where u.id = $1`,
          [id],
        ),
      ).toEqual([{ status: "active", auth_user_id: signIn, password_set_by: "admin", force_password_reset: true }]);
      expect(await newestAudit(query, a)).toMatchObject({ action: "Password chosen by an Admin" });
      expect(await asServer(query, () => refusal(query, `select ${finish}`, [link, signIn, false]))).toBe("expired");
    });
  });
});

describe("changing a person", () => {
  it("saves every box at once and writes down what changed", async () => {
    await start(async (query, a) => {
      const was = await one(query, "select user_number from public.users where id = $1", [a.people.employee.id]);
      const typed = await asTheyAre(query, a.people.employee, {
        preferred_name: "Emmy",
        area_id: a.areas.branchSales,
        mode: "background",
        is_monitored: false,
        task_check_on: false,
        private_time_allowed: false,
        has_work_login: false,
        team_ids: [a.teams.sales],
        scope: [{ side: "include", kind: "all" }],
      });
      await asked(query, a.people.admin, update, [a.people.employee.id, typed]);
      expect(await asTheyAre(query, a.people.employee)).toEqual({
        ...typed,
        scope: [{ side: "include", kind: "all", target_id: null, location_ids: null }],
      });
      expect(await one(query, "select user_number from public.users where id = $1", [a.people.employee.id])).toBe(was);
      const audits = await query<{ action: string; before_after: { before: Row; after: Row } }>(
        "select action, before_after from public.audit_log where entity_id = $1 and target_id = $2",
        [a.id, a.people.employee.id],
      );
      expect(audits.map((row) => row.action).sort()).toEqual(["Task check switched", "User changed"]);
      expect(audits.find((row) => row.action === "User changed")!.before_after).toEqual({
        before: {
          preferred_name: null,
          area: "Head › Stores",
          mode: null,
          is_monitored: true,
          private_time_allowed: true,
          has_work_login: true,
          teams: ["Desk"],
          scope: [],
        },
        after: {
          preferred_name: "Emmy",
          area: "Branch › Sales",
          mode: "background",
          is_monitored: false,
          private_time_allowed: false,
          has_work_login: false,
          teams: ["Sales"],
          scope: ["include all"],
        },
      });
    });
  });

  it("changes nothing in the audit trail when nothing changed", async () => {
    await start(async (query, a) => {
      await asked(query, a.people.admin, update, [a.people.employee.id, await asTheyAre(query, a.people.employee)]);
      expect(await query("select 1 from public.audit_log where target_id = $1", [a.people.employee.id])).toEqual([]);
    });
  });

  it("reaches nobody in another company, by person, team or scope", async () => {
    await start(async (query, a, b) => {
      const { admin, employee } = a.people;
      expect(
        await refused(query, admin, update, [b.people.employee.id, await asTheyAre(query, b.people.employee)]),
      ).toBe("not_found");
      for (const changes of [
        { team_ids: [b.teams.sales] },
        { scope: [{ side: "include", kind: "location", target_id: b.locations.head }] },
        { scope: [{ side: "include", kind: "person", target_id: b.people.lead.id }] },
        { scope: [{ side: "include", kind: "team", target_id: b.teams.sales }] },
        { scope: [{ side: "include", kind: "same_area", target_id: a.areas.sales, location_ids: [b.locations.head] }] },
        { scope: [{ side: "exclude", kind: "all" }] },
        { scope: [{ side: "include", kind: "nonsense" }] },
      ])
        expect(
          await refused(query, admin, update, [employee.id, await asTheyAre(query, employee, changes)]),
          JSON.stringify(changes),
        ).toMatch(/^invalid: (teams|scope)$/);
    });
  });

  it("opens the chosen places, teams and people, and closes the exceptions", async () => {
    await start(async (query, a) => {
      const sees = async () =>
        (await asked<Row[]>(query, a.people.lead, "public.users_list()")).map((row) => row.name).sort();
      const scope = async (items: Row[]) =>
        asked(query, a.people.admin, update, [
          a.people.lead.id,
          await asTheyAre(query, a.people.lead, { scope: items }),
        ]);
      // The lead runs the Desk team, where the employee is a member.
      expect(await sees()).toEqual(["employee Test", "lead Test"]);
      await scope([
        { side: "include", kind: "same_area", target_id: a.areas.sales, location_ids: [a.locations.branch] },
        { side: "include", kind: "person", target_id: a.people.auditor.id },
        { side: "exclude", kind: "person", target_id: a.people.employee.id },
      ]);
      expect(await sees()).toEqual(["auditor Test", "lead Test", "outsider Test"]);
      await scope([]);
      expect(await sees()).toEqual(["employee Test", "lead Test"]);
      expect(
        await query("select 1 from public.users where id = $1 and scope_set_id is null", [a.people.lead.id]),
      ).toHaveLength(1);
    });
  });

  it("never lets someone change their own role or monitoring", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      for (const changes of [
        { role_id: await roleOf(query, a, "manager") },
        { mode: "background" },
        { is_monitored: false },
        { task_check_on: false },
        { private_time_allowed: false },
      ])
        expect(
          await refused(query, admin, update, [admin.id, await asTheyAre(query, admin, changes)]),
          JSON.stringify(changes),
        ).toBe("own_settings");
      expect(
        await refused(query, admin, update, [admin.id, await asTheyAre(query, admin, { title: "Head of admin" })]),
      ).toBeUndefined();
    });
  });

  it("keeps what the form leaves out, because a box that can't be changed isn't sent", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      await query("update public.users set mode_override = 'background' where id = $1", [admin.id]);
      const facts = "select role_id, mode_override, is_monitored, title from public.users where id = $1";
      const [was] = await query(facts, [admin.id]);
      const {
        role_id: _role,
        mode: _mode,
        is_monitored: _on,
        ...sent
      } = await asTheyAre(query, admin, { title: "Head" });
      expect(await refused(query, admin, update, [admin.id, sent])).toBeUndefined();
      expect(await query(facts, [admin.id])).toEqual([{ ...was, title: "Head" }]);
    });
  });

  it("leaves the Super Admin to the Super Admin, and gives and takes that role by a hand-over only", async () => {
    await start(async (query, a) => {
      const { owner, admin, manager } = a.people;
      const change = async (as: Person, person: Person, changes: Row) =>
        refused(query, as, update, [person.id, await asTheyAre(query, person, changes)]);
      expect(await change(admin, owner, { title: "Boss" })).toBe("super_admin");
      expect(await change(owner, owner, { title: "Boss" })).toBeUndefined();
      expect(await change(owner, owner, { role_id: await roleOf(query, a, "admin") })).toBe("own_settings");
      expect(await change(owner, manager, { role_id: await roleOf(query, a, "super_admin") })).toBe("invalid: role");
    });
  });

  it("switches the task check only with the right to do so", async () => {
    await start(async (query, a) => {
      await query("delete from public.role_permissions where entity_id = $1 and permission = 'checks.switch'", [a.id]);
      const { admin, employee } = a.people;
      expect(
        await refused(query, admin, update, [employee.id, await asTheyAre(query, employee, { task_check_on: false })]),
      ).toBe("not_held");
      expect(await refused(query, admin, update, [employee.id, await asTheyAre(query, employee)])).toBeUndefined();
    });
  });

  it("gives someone who was only monitored a sign-in of their own later", async () => {
    await start(async (query, a) => {
      const typed = await newPerson(query, a, { username: "", email: "" });
      const { id } = await asked<Made>(query, a.people.admin, create, [typed, link]);
      const person = { id, signIn: "" };
      const changes = { username: "lakshmi.rao", email: "lakshmi@example.com" };
      const invited = await asked<Row>(query, a.people.admin, "public.user_update($1, $2, $3)", [
        id,
        await asTheyAre(query, person, changes),
        link,
      ]);
      expect(await one(query, "select status from public.users where id = $1", [id])).toBe("active");
      expect(invited).toEqual({ email: "lakshmi@example.com", first_name: "Lakshmi", company: expect.any(String) });
    });
  });
});

describe("an email address", () => {
  const begin = "public.user_email_start($1, $2, $3)";
  const finish = "public.user_email_finish($1, $2)";
  const mail = (query: Query, person: Person) =>
    one(query, "select email from public.user_logins where user_id = $1", [person.id]);

  it("of someone who has signed in is changed by a Super Admin, with a code sent to the new address", async () => {
    await start(async (query, a) => {
      const { owner, admin, employee } = a.people;
      const was = await mail(query, employee);
      expect(
        await refused(query, owner, update, [
          employee.id,
          await asTheyAre(query, employee, { email: "new@example.com" }),
        ]),
      ).toBe("invalid: email");
      expect(await refused(query, admin, begin, [employee.id, "new@example.com", hash("123456")])).toBe("not_held");
      expect(await refused(query, owner, begin, [owner.id, "new@example.com", hash("123456")])).toBe("super_admin");
      expect(await asked<Row>(query, owner, begin, [employee.id, " New@Example.com", hash("123456")])).toEqual({
        first_name: "employee",
        email: "new@example.com",
      });
      expect(await mail(query, employee)).toBe(was);
      expect(await asked(query, owner, finish, [employee.id, hash("000000")])).toBeNull();
      expect(await asked(query, owner, finish, [employee.id, hash("123456")])).not.toBeNull();
      expect(await mail(query, employee)).toBe("new@example.com");
      expect(await newestAudit(query, a)).toMatchObject({ action: "Email changed", detail: "employee Test" });
      expect(await asked(query, owner, finish, [employee.id, hash("123456")])).toBeNull();
    });
  });

  it("that changes ends the codes that went to the old one", async () => {
    await start(async (query, a) => {
      const { owner, employee } = a.people;
      const open = () =>
        one(query, "select count(*)::int from public.sign_in_codes where user_id = $1 and used_at is null", [
          employee.id,
        ]);
      await query(
        `insert into public.sign_in_codes (entity_id, user_id, purpose, code_hash)
         select entity_id, id, 'reset', $2 from public.users where id = $1`,
        [employee.id, hash("old")],
      );
      await asked(query, owner, begin, [employee.id, "new@example.com", hash("123456")]);
      expect(await open()).toBe(2);
      expect(await asked(query, owner, finish, [employee.id, hash("123456")])).not.toBeNull();
      expect(await open()).toBe(0);
    });
  });

  it("isn't guessed: 3 wrong codes end it, and a taken address is refused", async () => {
    await start(async (query, a, b) => {
      const { owner, employee } = a.people;
      expect(await refused(query, owner, begin, [employee.id, await mail(query, b.people.lead), hash("1")])).toBe(
        "duplicate: email",
      );
      expect(await refused(query, owner, begin, [employee.id, "nobody", hash("1")])).toBe("invalid: email");
      await asked(query, owner, begin, [employee.id, "new@example.com", hash("123456")]);
      for (const code of ["1", "2", "3", "123456"])
        expect(await asked(query, owner, finish, [employee.id, hash(code)])).toBeNull();
    });
  });

  it("that changes tells the old one, and ends an invitation that went there", async () => {
    await start(async (query, a) => {
      const { owner, employee } = a.people;
      const was = await mail(query, employee);
      await query("select app.create_invitation($1, $2, $3)", [employee.id, link, owner.id]);
      await asked(query, owner, begin, [employee.id, "new@example.com", hash("123456")]);
      expect(await asked(query, owner, finish, [employee.id, hash("123456")])).toEqual({
        old_email: was,
        first_name: "employee",
      });
      expect(
        await query("select 1 from public.invitations where user_id = $1 and cancelled_at is null", [employee.id]),
      ).toEqual([]);
    });
  });

  it("of someone who never signed in is simply changed: the old link stops, and a new one goes out", async () => {
    await start(async (query, a) => {
      const { id } = await asked<Made>(query, a.people.admin, create, [await newPerson(query, a), link]);
      const typed = await asTheyAre(query, { id, signIn: "" }, { email: "right@example.com" });
      const opens = (code: string) => asServer(query, () => call(query, "public.invite_open($1)", [code]));
      expect(await refused(query, a.people.admin, update, [id, typed])).toBe("invalid: link");
      expect(await asked(query, a.people.admin, "public.user_update($1, $2, $3)", [id, typed, hash("next")])).toEqual({
        email: "right@example.com",
        first_name: "Lakshmi",
        company: "Customer A",
      });
      expect(await mail(query, { id, signIn: "" })).toBe("right@example.com");
      expect(await opens(link)).toBeNull();
      expect(await opens(hash("next"))).not.toBeNull();
      // Nothing goes out when the address stays.
      expect(await asked(query, a.people.admin, "public.user_update($1, $2, $3)", [id, typed, hash("x")])).toBeNull();
      expect(await opens(hash("next"))).not.toBeNull();
    });
  });
});

describe("a Work seat", () => {
  it("is needed for a Work login, for someone new, someone changed and someone who comes back", async () => {
    await start(async (query, a) => {
      const { owner, employee } = a.people;
      const seats = (count: string) =>
        query(`update public.subscriptions set work_seats = ${count} where entity_id = $1`, [a.id]);
      const work = async (on: boolean) => [employee.id, await asTheyAre(query, employee, { has_work_login: on })];
      await asked(query, owner, update, await work(true));
      await seats("app.work_seats_used(entity_id)");
      // The seat they have already.
      await asked(query, owner, update, await work(true));
      expect(await refused(query, owner, create, [await newPerson(query, a, { has_work_login: true }), link])).toBe(
        "seat_needed",
      );
      await asked(query, owner, "public.user_deactivate($1)", [employee.id]);
      await seats("app.work_seats_used(entity_id)");
      expect(await refused(query, owner, "public.user_reactivate($1)", [employee.id])).toBe("seat_needed");
      await seats("app.work_seats_used(entity_id) + 1");
      await asked(query, owner, "public.user_reactivate($1)", [employee.id]);
      await asked(query, owner, update, await work(false));
      await seats("app.work_seats_used(entity_id)");
      expect(await refused(query, owner, update, await work(true))).toBe("seat_needed");
    });
  });
});

describe("a sign-in", () => {
  it("gets a new invitation while it isn't used, and the link before it stops", async () => {
    await start(async (query, a) => {
      const send = "public.invite_send($1, $2)";
      const { id } = await asked<Made>(query, a.people.admin, create, [await newPerson(query, a), link]);
      await asked(query, a.people.admin, send, [id, hash("second")]);
      expect(await asServer(query, () => call(query, "public.invite_open($1)", [link]))).toBeNull();
      expect(await asServer(query, () => call(query, "public.invite_open($1)", [hash("second")]))).not.toBeNull();
      expect(await newestAudit(query, a)).toMatchObject({ action: "Invitation sent", detail: "Lakshmi Rao" });
      expect(await refused(query, a.people.admin, send, [a.people.employee.id, link])).toBe("in_use");
      expect(await refused(query, a.people.manager, send, [id, link])).toBe("forbidden");
    });
  });

  it("loses its two-factor, its backup codes, its computers and its open sessions when an Admin resets it", async () => {
    await start(async (query, a, b) => {
      const reset = "public.two_factor_reset($1)";
      const { admin, employee, owner } = a.people;
      const left = () =>
        query(
          `select 1 from public.two_factor_methods where user_id = $1
           union all select 1 from public.backup_codes where user_id = $1
           union all select 1 from public.remembered_computers where user_id = $1
           union all select 1 from public.sessions where user_id = $1 and ended_at is null`,
          [employee.id],
        );
      await query("insert into public.two_factor_methods (entity_id, user_id, kind) values ($1, $2, 'email')", [
        a.id,
        employee.id,
      ]);
      await query("insert into public.backup_codes (entity_id, user_id, code_hash) values ($1, $2, 'x')", [
        a.id,
        employee.id,
      ]);
      await query(
        `insert into public.remembered_computers (entity_id, user_id, session_id, token_hash, expires_at)
         select $1, $2, id, 'y', now() from public.sessions where user_id = $2`,
        [a.id, employee.id],
      );
      expect(await left()).toHaveLength(4);
      expect(await asked<Row>(query, admin, reset, [employee.id])).toMatchObject({ first_name: "employee" });
      expect(await left()).toEqual([]);
      expect(await newestAudit(query, a)).toMatchObject({ action: "Two-factor reset", detail: "employee Test" });
      expect(await refused(query, admin, reset, [admin.id])).toBe("own_settings");
      expect(await refused(query, admin, reset, [owner.id])).toBe("super_admin");
      expect(await refused(query, admin, reset, [b.people.employee.id])).toBe("not_found");
      expect(await refused(query, a.people.manager, reset, [employee.id])).toBe("forbidden");
    });
  });

  it("of someone with more rights than the Admin isn't theirs to open", async () => {
    await start(async (query, a) => {
      const { admin, manager } = a.people;
      await query(
        "insert into public.role_permissions (entity_id, role_id, permission) values ($1, $2, 'screenshots.view')",
        [a.id, await roleOf(query, a, "manager")],
      );
      for (const sql of ["public.two_factor_reset($1)", "public.user_new_password($1)"])
        expect(await refused(query, admin, sql, [manager.id])).toBe("not_held");
      // Their other details still are.
      expect(
        await refused(query, admin, update, [manager.id, await asTheyAre(query, manager, { title: "Head" })]),
      ).toBe(undefined);
    });
  });

  it("has its two-factor choices changed only by someone who may reset it, and never by themselves", async () => {
    await start(async (query, a) => {
      const { admin, manager, employee, owner } = a.people;
      const choices = async (person: Person, on: boolean) => [
        person.id,
        await asTheyAre(query, person, { two_factor_on: on, two_factor_locked: on }),
      ];
      await query(
        "insert into public.role_permissions (entity_id, role_id, permission) values ($1, $2, 'screenshots.view')",
        [a.id, await roleOf(query, a, "manager")],
      );
      await query("update public.user_logins set two_factor_on = true, two_factor_locked = true where entity_id = $1", [
        a.id,
      ]);
      expect(await refused(query, admin, update, await choices(manager, false))).toBe("not_held");
      expect(await refused(query, admin, update, await choices(admin, false))).toBe("own_settings");
      expect(await refused(query, owner, update, await choices(owner, false))).toBe("own_settings");
      expect(await refused(query, admin, update, await choices(manager, true))).toBe(undefined);
      expect(await refused(query, admin, update, await choices(employee, false))).toBe(undefined);
    });
  });

  it("isn't left open to a copied one while a new password is asked for", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      const open = () => query("select 1 from auth.sessions where user_id = $1", [employee.signIn]);
      await query("insert into auth.sessions (id, user_id) values (gen_random_uuid(), $1)", [employee.signIn]);
      expect(await open()).not.toEqual([]);
      await asked(query, admin, "public.user_new_password($1)", [employee.id]);
      // Without this, whoever holds it could choose the new password at the sign-in service.
      expect(await open()).toEqual([]);
    });
  });

  it("can be won back with an emailed code for a day after an Admin asked, whoever chose the password", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      const username = await one(query, "select username from public.user_logins where user_id = $1", [employee.id]);
      const codeSent = async () => {
        await query("delete from app.limits");
        return asServer(query, () =>
          call<Row | null>(query, "public.code_request($1, 'reset', $2, null)", [username, hash("1")]),
        );
      };
      await query("update public.user_logins set password_set_by = 'admin' where user_id = $1", [employee.id]);
      expect(await codeSent()).toBeNull();
      await asked(query, admin, "public.user_new_password($1)", [employee.id]);
      expect(await codeSent()).not.toBeNull();

      // The mailbox alone opens an account with emailed codes only because an Admin has just said so.
      await query(
        "update public.roles set two_factor = 'mandatory', two_factor_from = now(), two_factor_app = false where id = $1",
        [await roleOf(query, a, "employee")],
      );
      await query("insert into public.two_factor_methods (entity_id, user_id, kind) values ($1, $2, 'email')", [
        a.id,
        employee.id,
      ]);
      expect(await codeSent()).not.toBeNull();
      await query("update public.user_logins set reset_until = now() where user_id = $1", [employee.id]);
      expect(await codeSent()).toBeNull();

      await asked(query, admin, "public.user_new_password($1)", [employee.id]);
      await query("update auth.users set encrypted_password = 'new' where id = $1", [employee.signIn]);
      expect(await codeSent()).toBeNull();
    });
  });

  it("asks for a new password next time, without anyone else learning it", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await asked(query, admin, "public.user_new_password($1)", [employee.id]);
      expect(
        await one(query, "select force_password_reset from public.user_logins where user_id = $1", [employee.id]),
      ).toBe(true);
      expect(
        await query("select 1 from public.sessions where user_id = $1 and ended_at is null", [employee.id]),
      ).toEqual([]);
      expect(await newestAudit(query, a)).toMatchObject({ action: "New password asked for" });
    });
  });
});

describe("a person who leaves", () => {
  const leave = "public.user_deactivate($1)";
  const back = "public.user_reactivate($1)";

  it("is signed out at once, frees their device, and keeps their name, number and history", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await asked(query, admin, "public.user_deactivate($1)", [employee.id]);
      expect(await query("select status, first_name from public.users where id = $1", [employee.id])).toEqual([
        { status: "deactivated", first_name: "employee" },
      ]);
      expect(
        await query("select 1 from public.sessions where user_id = $1 and ended_at is null", [employee.id]),
      ).toEqual([]);
      expect(await query("select 1 from public.remembered_computers where user_id = $1", [employee.id])).toEqual([]);
      expect(await one(query, "select seat_state from public.devices where id = $1", [a.devices.employee])).toBe(
        "unassigned",
      );
      expect(await query("select 1 from public.device_assignments where person_id = $1", [employee.id])).not.toEqual(
        [],
      );
      const [audit] = await query(
        "select detail from public.audit_log where action = 'User deactivated' and entity_id = $1",
        [a.id],
      );
      expect(audit).toEqual({ detail: "employee Test" });
      const listed = await asked<Row[]>(query, admin, "public.users_list()");
      expect(listed.find((row) => row.id === employee.id)).toMatchObject({ status: "deactivated" });
      expect(await refused(query, admin, leave, [employee.id])).toBe("not_found");
    });
  });

  it("can't be the only Super Admin, nor the one who asks", async () => {
    await start(async (query, a, b) => {
      const { owner, admin } = a.people;
      expect(await refused(query, owner, leave, [owner.id])).toBe("last_super_admin");
      expect(await refused(query, admin, leave, [owner.id])).toBe("last_super_admin");
      expect(await refused(query, admin, leave, [admin.id])).toBe("own_settings");
      expect(await refused(query, admin, leave, [b.people.employee.id])).toBe("not_found");
      expect(await refused(query, a.people.manager, leave, [a.people.employee.id])).toBe("forbidden");
    });
  });

  it("who was only invited can't use the link any more, and needs a new one when they come back", async () => {
    await start(async (query, a) => {
      const { id } = await asked<Made>(query, a.people.admin, create, [await newPerson(query, a), link]);
      await asked(query, a.people.admin, leave, [id]);
      await asked(query, a.people.admin, back, [id]);
      expect(await one(query, "select status from public.users where id = $1", [id])).toBe("invited");
      expect(await asServer(query, () => call(query, "public.invite_open($1)", [link]))).toBeNull();
    });
  });

  it("comes back as they were, and picks another place when theirs is gone", async () => {
    await start(async (query, a, b) => {
      const { admin, employee, outsider } = a.people;
      await asked(query, admin, leave, [employee.id]);
      await asked(query, admin, back, [employee.id]);
      expect(await one(query, "select status from public.users where id = $1", [employee.id])).toBe("active");
      expect(await newestAudit(query, a)).toMatchObject({ action: "User reactivated", detail: "employee Test" });
      expect(await refused(query, admin, back, [employee.id])).toBe("not_found");
      await asked(query, admin, leave, [outsider.id]);
      await query("update public.locations set is_active = false where id = $1", [a.locations.branch]);
      expect(await refused(query, admin, back, [outsider.id])).toBe("invalid: place");
      const elsewhere = "public.user_reactivate($1, $2)";
      expect(await refused(query, admin, elsewhere, [outsider.id, b.areas.sales])).toBe("invalid: area");
      await asked(query, admin, elsewhere, [outsider.id, a.areas.stores]);
      expect(
        await query("select status, area_id, home_location_id from public.users where id = $1", [outsider.id]),
      ).toEqual([{ status: "active", area_id: a.areas.stores, home_location_id: a.locations.head }]);
    });
  });
});

describe("the scope picker", () => {
  type Preview = { people: { id: string; name: string }[]; devices: number };
  const preview = "public.scope_preview($1)";

  it("counts the active people and devices that a choice covers, before it is saved", async () => {
    await start(async (query, a) => {
      const count = async (items: Row[]) => {
        const { people, devices } = await asked<Preview>(query, a.people.admin, preview, [JSON.stringify(items)]);
        return [people.map((row) => row.name).join(", "), devices];
      };
      const branch = { side: "include", kind: "location", target_id: a.locations.branch };
      const stores = { side: "include", kind: "area", target_id: a.areas.stores };
      expect(await count([])).toEqual(["", 0]);
      expect(await count([branch])).toEqual(["outsider Test", 0]);
      // The employee's own device, and the shared one that stands in Stores.
      expect(await count([stores])).toEqual(["admin Test, auditor Test, employee Test, owner Test", 2]);
      expect(await count([stores, { side: "exclude", kind: "team", target_id: a.teams.desk }])).toEqual([
        "admin Test, auditor Test, owner Test",
        1,
      ]);
      expect((await count([{ side: "include", kind: "all" }]))[0]).toContain("outsider Test");
      await asked(query, a.people.admin, "public.user_deactivate($1)", [a.people.outsider.id]);
      expect(await count([branch])).toEqual(["", 0]);
    });
  });

  it("answers nothing about another company, and only people who may change the Masters", async () => {
    await start(async (query, a, b) => {
      const items = JSON.stringify([{ side: "include", kind: "location", target_id: b.locations.head }]);
      expect(await refused(query, a.people.admin, preview, [items])).toBe("invalid: scope");
      expect(await refused(query, a.people.manager, preview, ["[]"])).toBe("forbidden");
    });
  });
});

describe("the set-up checklist", () => {
  type Steps = Record<"locations" | "areas" | "teams" | "users" | "profile" | "program", boolean>;
  const steps = "public.checklist()";

  it("ticks each step when it is done, or when someone says so", async () => {
    await start(async (query, a) => {
      await query("delete from public.productivity_items where entity_id = $1", [a.id]);
      expect(await asked<Steps>(query, a.people.admin, steps)).toEqual({
        locations: true,
        areas: true,
        teams: true,
        users: true,
        profile: false,
        program: true,
      });
      await asked(query, a.people.admin, "public.checklist_tick($1)", ["profile"]);
      expect((await asked<Steps>(query, a.people.admin, steps)).profile).toBe(true);
      expect(await newestAudit(query, a)).toMatchObject({ action: "Checklist step ticked", detail: "profile" });
      expect(await refused(query, a.people.admin, "public.checklist_tick($1)", ["nonsense"])).toBe("invalid");
      expect(await refused(query, a.people.manager, steps)).toBe("forbidden");
      expect(await refused(query, a.people.manager, "public.checklist_tick($1)", ["profile"])).toBe("forbidden");
    });
  });

  it("starts empty for a new company, and the first location ticks its step", async () => {
    await start(async (query, a) => {
      await query("update public.locations set is_active = false where entity_id = $1", [a.id]);
      expect(await asked<Steps>(query, a.people.admin, steps)).toMatchObject({ locations: false, areas: false });
      await asked(
        query,
        a.people.admin,
        "public.location_save(null, 'First Office', null, null, 'Kochi', '1 Road', null, 'Asia/Kolkata')",
      );
      expect(await asked<Steps>(query, a.people.admin, steps)).toMatchObject({ locations: true, areas: true });
    });
  });
});

describe("the audit trail", () => {
  type Entry = {
    id: string;
    at: string;
    who: string;
    what: string;
    detail: string | null;
    before: Row | null;
    after: Row | null;
  };
  const list = "public.audit_list($1, $2, $3)";

  it("shows the newest first, page by page, and only this company's", async () => {
    await start(async (query, a) => {
      // Entries of one test share a time, so these two get their own.
      for (const [action, later] of [
        ["Team added", "1 minute"],
        ["Team changed", "2 minutes"],
      ])
        await query(
          `insert into public.audit_log (entity_id, actor_id, actor_name, action, target_kind, created_at)
           values ($1, $2, 'admin Test', $3, 'team', now() + $4::interval)`,
          [a.id, a.people.admin.id, action, later],
        );
      const all = await asked<Entry[]>(query, a.people.admin, list, ["all", null, 500]);
      expect(all.slice(0, 2).map((row) => row.what)).toEqual(["Team changed", "Team added"]);
      expect(all[0]).toMatchObject({ who: "admin Test" });
      expect(all).toHaveLength(
        await one<number>(query, "select count(*)::int from public.audit_log where entity_id = $1", [a.id]),
      );
      const first = await asked<Entry[]>(query, a.people.admin, list, ["all", null, 1]);
      const second = await asked<Entry[]>(query, a.people.admin, list, ["all", first[0]!.id, 1]);
      expect([first[0]!.id, second[0]!.id]).toEqual(all.slice(0, 2).map((row) => row.id));
    });
  });

  it("filters by kind", async () => {
    await start(async (query, a) => {
      for (const action of ["Live view", "Media export", "Support access", "Blur", "Password changed"])
        await query("select app.write_audit($1, $2, $3, 'user', null, null, null)", [a.id, a.people.owner.id, action]);
      await query("select app.write_audit($1, $2, 'Role changed', 'role', null, null, null)", [
        a.id,
        a.people.owner.id,
      ]);
      const kinds = async (kind: string) => [
        ...new Set((await asked<Entry[]>(query, a.people.owner, list, [kind, null, 500])).map((row) => row.what)),
      ];
      expect(await kinds("live")).toEqual(["Live view"]);
      expect(await kinds("export")).toEqual(["Media export"]);
      expect(await kinds("support")).toEqual(["Support access"]);
      expect(await kinds("blur")).toEqual(["Blur"]);
      const settings = await kinds("settings");
      expect(settings).toContain("Role changed");
      expect(settings).not.toContain("Password changed");
      expect(settings).not.toContain("Live view");
      expect(await refused(query, a.people.owner, list, ["nonsense", null, 10])).toBe("invalid");
    });
  });

  it("opens to those with the right, and a download is written down too", async () => {
    await start(async (query, a) => {
      expect(await refused(query, a.people.employee, list, ["all", null, 10])).toBe("forbidden");
      expect(await refused(query, a.people.manager, list, ["all", null, 10])).toBe("forbidden");
      await asked(query, a.people.admin, "public.audit_download($1)", ["live"]);
      expect(await newestAudit(query, a)).toMatchObject({ action: "Audit trail downloaded", detail: "live" });
      await query("delete from public.role_permissions where entity_id = $1 and permission = 'audit.export'", [a.id]);
      expect(await refused(query, a.people.admin, "public.audit_download($1)", ["all"])).toBe("forbidden");
    });
  });
});
