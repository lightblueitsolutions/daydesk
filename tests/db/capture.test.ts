import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, refusal, trial, type Query, type Row } from "./client";
import { createCustomer, createTwoCustomers, keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const orgA = "7302948156";
const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => work(query, await createCustomer(query, "Customer A", orgA)));

/** `adding`: true for a new one, false to change one that is there. Left out where a test doesn't mind. */
type How = { minutes?: number | null; blur?: boolean; off?: boolean; adding?: boolean };
const saveCall = "select public.capture_save($1, $2, $3, $4, $5, $6)";
const saveValues = (level: string, target: string, { minutes = 10, blur = false, off = false, adding }: How) => [
  level,
  target,
  minutes,
  blur,
  off,
  adding ?? null,
];
const save = (query: Query, by: Person, level: string, target: string, how: How = {}) =>
  as(query, by.signIn, () => query(saveCall, saveValues(level, target, how)));
const saveRefusal = (query: Query, by: Person, level: string, target: string, how: How = {}) =>
  as(query, by.signIn, () => refusal(query, saveCall, saveValues(level, target, how)));

const removeCall = "select public.capture_remove($1, $2)";
const remove = (query: Query, by: Person, level: string, target: string) =>
  as(query, by.signIn, () => query(removeCall, [level, target]));
const removeRefusal = (query: Query, by: Person, level: string, target: string) =>
  as(query, by.signIn, () => refusal(query, removeCall, [level, target]));

type Listed = {
  settings: {
    level: string;
    target: string;
    name: string | null;
    more: string | null;
    minutes: number;
    blur: boolean;
    off: boolean;
    own: boolean;
  }[];
  choices: { level: string; target: string; name: string }[] | null;
};
const list = (query: Query, by: Person) =>
  as(query, by.signIn, async () => (await query<{ reply: Listed }>("select public.capture_list() as reply"))[0]!.reply);

type Told = {
  settings: null | {
    version: number;
    record: boolean;
    accounts: (Row & { name: string; screenshots?: Row | null })[];
    otherAccounts: Row & { screenshots?: Row | null };
  };
};
const checkIn = (query: Query, device: string, account?: string) =>
  as(query, null, async () => {
    const [row] = await query<{ reply: Told }>("select public.device_check_in($1, 0, '0.2.0', now(), $2) as reply", [
      keyOf(orgA, device),
      account ? JSON.stringify({ name: account, fingerprint: printOf(account) }) : null,
    ]);
    return row!.reply.settings!;
  });
/** How the employee's own device is told to take screenshots. */
const shotsOf = async (query: Query, device = "employee") => (await checkIn(query, device)).otherAccounts.screenshots;

const roleOf = async (query: Query, person: Person) =>
  (await query<{ role_id: string }>("select role_id from public.users where id = $1", [person.id]))[0]!.role_id;

describe("the setting that holds on a device", () => {
  it("without any setting: every 5 minutes, and every 15 on a shared device", async () => {
    await withCustomer(async (query) => {
      expect(await shotsOf(query)).toEqual({ everyMinutes: 5, blur: false });
      expect(await shotsOf(query, "stores")).toEqual({ everyMinutes: 15, blur: false });
    });
  });

  it("goes by person, device, role, Location, and last the company's for that kind of device", async () => {
    await withCustomer(async (query, a) => {
      const { owner, employee } = a.people;
      const steps: [string, string, number][] = [
        ["company", "personal", 240],
        ["location", a.locations.head, 60],
        ["role", await roleOf(query, employee), 30],
        ["device", a.devices.employee, 20],
        ["person", employee.id, 1],
      ];
      for (const [level, target, minutes] of steps) {
        await save(query, owner, level, target, { minutes });
        expect(await shotsOf(query), level).toEqual({ everyMinutes: minutes, blur: false });
      }
      // Taken away one by one, the next in the order holds again.
      for (const [at, [level, target]] of [...steps.entries()].slice(1).reverse()) {
        await remove(query, owner, level, target);
        expect(await shotsOf(query), level).toEqual({ everyMinutes: steps[at - 1]![2], blur: false });
      }
    });
  });

  it("another person, device, role, Location or kind of device changes nothing", async () => {
    await withCustomer(async (query, a) => {
      const { owner, outsider, manager } = a.people;
      await save(query, owner, "company", "shared", { minutes: 1 });
      await save(query, owner, "location", a.locations.branch, { minutes: 1 });
      await save(query, owner, "role", await roleOf(query, manager), { minutes: 1 });
      await save(query, owner, "device", a.devices.stores, { minutes: 1 });
      await save(query, owner, "person", outsider.id, { minutes: 1 });
      expect(await shotsOf(query)).toEqual({ everyMinutes: 5, blur: false });
    });
  });

  it("the whole setting holds: blur doesn't come through from a lower level, and off is off", async () => {
    await withCustomer(async (query, a) => {
      const { owner, employee } = a.people;
      await save(query, owner, "location", a.locations.head, { minutes: 10, blur: true });
      expect(await shotsOf(query)).toEqual({ everyMinutes: 10, blur: true });
      await save(query, owner, "person", employee.id, { minutes: 10 });
      expect(await shotsOf(query)).toEqual({ everyMinutes: 10, blur: false });
      await save(query, owner, "person", employee.id, { minutes: 10, off: true });
      expect(await shotsOf(query)).toBeNull();
    });
  });

  it("on a multi-user device each account goes by its own person", async () => {
    await withCustomer(async (query, a) => {
      const { owner, employee, lead } = a.people;
      const device = a.devices.stores;
      await as(query, owner.signIn, () =>
        query("select public.device_assign($1, 'multi_user', 'company', null, $2, null)", [device, a.areas.stores]),
      );
      for (const [name, person] of [
        ["TEST-02\\one", employee],
        ["TEST-02\\two", lead],
      ] as const)
        await query(
          "insert into public.device_accounts (entity_id, device_id, name, fingerprint, person_id) values ($1, $2, $3, $4, $5)",
          [a.id, device, name, printOf(name), person.id],
        );
      await save(query, owner, "device", device, { minutes: 45 });
      await save(query, owner, "person", employee.id, { minutes: 2, blur: true });
      const { accounts } = await checkIn(query, "stores");
      expect(accounts.map(({ name, screenshots }) => [name, screenshots])).toEqual([
        ["TEST-02\\one", { everyMinutes: 2, blur: true }],
        ["TEST-02\\two", { everyMinutes: 45, blur: false }],
      ]);
    });
  });

  it("says nothing about screenshots in an account that isn't recorded", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.users set is_monitored = false where id = $1", [a.people.employee.id]);
      expect((await checkIn(query, "employee")).otherAccounts).toEqual({ record: false });
    });
  });

  it("a change gives the device a new version of its settings, so that it takes it", async () => {
    await withCustomer(async (query, a) => {
      const { version } = await checkIn(query, "employee");
      expect((await checkIn(query, "employee")).version).toBe(version);
      await save(query, a.people.owner, "company", "personal", { minutes: 30 });
      expect((await checkIn(query, "employee")).version).toBe(version + 1);
    });
  });
});

describe("changing a setting", () => {
  it("the audit trail says who changed what, from what and to what", async () => {
    await withCustomer(async (query, a) => {
      const { admin, employee } = a.people;
      await save(query, admin, "person", employee.id, { minutes: 20 });
      await save(query, admin, "person", employee.id, { minutes: 30, blur: true });
      await save(query, admin, "person", employee.id, { minutes: 30, blur: true }); // The same again changes nothing.
      await remove(query, admin, "person", employee.id);
      const rows = await query(
        "select actor_name, action, detail, before_after from public.audit_log where action like 'Capture setting%'",
      );
      const twenty = { every_minutes: 20, blur: false, off: false };
      const thirty = { every_minutes: 30, blur: true, off: false };
      expect(rows).toHaveLength(3);
      expect(rows).toEqual(
        expect.arrayContaining([
          {
            actor_name: "admin Test",
            action: "Capture setting changed",
            detail: "employee Test",
            before_after: { before: null, after: twenty },
          },
          {
            actor_name: "admin Test",
            action: "Capture setting changed",
            detail: "employee Test",
            before_after: { before: twenty, after: thirty },
          },
          {
            actor_name: "admin Test",
            action: "Capture setting removed",
            detail: "employee Test",
            before_after: { before: thirty, after: null },
          },
        ]),
      );
    });
  });

  it("only with the right to change them", async () => {
    await withCustomer(async (query, a) => {
      for (const who of ["manager", "auditor", "employee"] as const) {
        expect(await saveRefusal(query, a.people[who], "company", "personal"), who).toBe("forbidden");
        expect(await removeRefusal(query, a.people[who], "person", a.people.employee.id), who).toBe("forbidden");
      }
    });
  });

  it("nobody changes how they are monitored themselves", async () => {
    await withCustomer(async (query, a) => {
      const { admin, owner } = a.people;
      await query("update public.devices set person_id = $1 where id = $2", [admin.id, a.devices.employee]);
      expect(await saveRefusal(query, admin, "person", admin.id, { off: true })).toBe("own_monitoring");
      expect(await saveRefusal(query, admin, "device", a.devices.employee, { off: true })).toBe("own_monitoring");
      expect(await saveRefusal(query, admin, "role", await roleOf(query, admin))).toBe("own_monitoring");
      await query(
        "insert into public.device_accounts (entity_id, device_id, name, person_id) values ($1, $2, 'mine', $3)",
        [a.id, a.devices.stores, admin.id],
      );
      expect(await saveRefusal(query, admin, "device", a.devices.stores, { off: true })).toBe("own_monitoring");
      await save(query, owner, "person", admin.id);
      const own = (by: Person) =>
        list(query, by).then(({ settings }) => settings.filter((s) => s.own).map((s) => s.target));
      expect(await own(admin)).toEqual([admin.id]);
      expect(await own(owner)).toEqual([]);
      expect(await removeRefusal(query, admin, "person", admin.id)).toBe("own_monitoring");
    });
  });

  it("nor by way of a device that they give themselves", async () => {
    await withCustomer(async (query, a) => {
      const { admin, owner } = a.people;
      const device = a.devices.employee;
      const assign = (use: string, person: string | null, area: string | null) =>
        as(query, admin.signIn, () =>
          query("select public.device_assign($1, $2, 'company', $3, $4, null)", [device, use, person, area]),
        );
      await save(query, admin, "device", device, { off: true });
      await assign("personal", admin.id, null);
      expect(await shotsOf(query)).toEqual({ everyMinutes: 5, blur: false });

      await assign("multi_user", null, a.areas.stores);
      await save(query, admin, "device", device, { off: true });
      const [account] = await query<{ id: string }>("select id from public.device_accounts where device_id = $1", [
        device,
      ]);
      const match = "select public.device_account_match($1, $2)";
      const values = [account!.id, admin.id];
      expect(await as(query, admin.signIn, () => refusal(query, match, values))).toBe("own_monitoring");
      await as(query, owner.signIn, () => query(match, values));
    });
  });

  it("a device's setting ends when its person or its use changes, and the audit trail says so", async () => {
    await withCustomer(async (query, a) => {
      const { owner, employee, lead, manager } = a.people;
      const device = a.devices.employee;
      const left = () => query("select id from public.capture_settings where device_id = $1", [device]);
      await save(query, owner, "device", device, { minutes: 1 });
      await query("update public.users set status = 'deactivated' where id = $1", [employee.id]);
      expect(await left()).toEqual([]);
      const [row] = await query(
        "select detail, before_after -> 'before' as was from public.audit_log where action = 'Capture setting removed'",
      );
      expect(row).toEqual({ detail: "DEV-001", was: { every_minutes: 1, blur: false, off: false } });

      const give = (person: Person) =>
        as(query, owner.signIn, () =>
          query("select public.device_assign($1, 'personal', 'company', $2, null, null)", [device, person.id]),
        );
      await give(lead);
      await save(query, owner, "device", device, { minutes: 1 });
      await give(lead);
      expect(await left()).toHaveLength(1);
      await give(manager);
      expect(await left()).toEqual([]);
    });
  });

  it("adding one that is there already, or changing one that is gone, says so", async () => {
    await withCustomer(async (query, a) => {
      const { owner, employee } = a.people;
      expect(await saveRefusal(query, owner, "person", employee.id, { adding: false })).toBe("not_found");
      await save(query, owner, "person", employee.id, { adding: true });
      expect(await saveRefusal(query, owner, "person", employee.id, { adding: true })).toBe("duplicate");
      await save(query, owner, "person", employee.id, { adding: false });
      await save(query, owner, "company", "personal", { adding: false }); // Always there, with or without a row.
    });
  });

  it.each([null, 0, 3, 25, 241, -5])("not every %s minutes", async (minutes) => {
    await withCustomer(async (query, a) => {
      expect(await saveRefusal(query, a.people.owner, "company", "personal", { minutes })).toBe("invalid: minutes");
    });
  });

  it("not for something that isn't there, and the company's own can't be taken away", async () => {
    await withCustomer(async (query, a) => {
      const { owner, employee } = a.people;
      expect(await saveRefusal(query, owner, "team", a.teams.desk)).toBe("invalid: level");
      expect(await saveRefusal(query, owner, "company", "tablet")).toBe("not_found");
      expect(await saveRefusal(query, owner, "person", "nobody")).toBe("not_found");
      expect(await saveRefusal(query, owner, "device", a.devices.unassigned)).toBe("not_found");
      expect(await removeRefusal(query, owner, "person", employee.id)).toBe("not_found");
      expect(await removeRefusal(query, owner, "company", "personal")).toBe("invalid: level");
    });
  });

  it("not for another customer's people, devices, Locations and roles", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      for (const [level, target] of [
        ["person", b.people.employee.id],
        ["device", b.devices.employee],
        ["location", b.locations.head],
        ["role", await roleOf(query, b.people.employee)],
      ] as const)
        expect(await saveRefusal(query, a.people.owner, level, target), level).toBe("not_found");
    });
  });
});

describe("the list of settings", () => {
  it("shows each in the order in which it wins, and the three kinds of device with their defaults", async () => {
    await withCustomer(async (query, a) => {
      const { owner, employee } = a.people;
      const role = await roleOf(query, employee);
      await save(query, owner, "location", a.locations.head, { minutes: 60, blur: true });
      await save(query, owner, "role", role, { minutes: 30 });
      await save(query, owner, "device", a.devices.stores, { minutes: 5 });
      await save(query, owner, "person", employee.id, { off: true });
      await save(query, owner, "company", "shared", { minutes: 45 });
      const { settings } = await list(query, owner);
      expect(settings[0]!.more).toMatch(/^\d{8}$/); // Their number, for when two have the same name.
      expect(settings.map((s) => [s.level, s.name ?? s.target, s.minutes, s.blur, s.off])).toEqual([
        ["person", "employee Test", 10, false, true],
        ["device", "DEV-002 · TEST-02", 5, false, false],
        ["role", "Employee", 30, false, false],
        ["location", "Head", 60, true, false],
        ["company", "personal", 5, false, false],
        ["company", "multi_user", 5, false, false],
        ["company", "shared", 45, false, false],
      ]);
    });
  });

  it("names what else can have one only to those who may change them, and never the caller", async () => {
    await withCustomer(async (query, a) => {
      const { owner, admin, manager, employee } = a.people;
      await save(query, owner, "person", employee.id);
      const { choices } = await list(query, admin);
      const named = (level: string) => choices!.filter((c) => c.level === level).map((c) => c.target);
      expect(named("person")).toContain(manager.id);
      expect(named("person")).not.toContain(employee.id); // It has one already.
      expect(named("person")).not.toContain(admin.id);
      expect(named("role")).not.toContain(await roleOf(query, admin));
      expect(named("device").sort()).toEqual([a.devices.employee, a.devices.stores].sort()); // The new one isn't set up.
      expect(named("location").sort()).toEqual(Object.values(a.locations).sort());
      expect((await list(query, manager)).choices).toBeNull();
    });
  });

  it("shows a Manager only the people, devices and Locations in their view", async () => {
    await withCustomer(async (query, a) => {
      const { owner, manager, employee, outsider } = a.people;
      await save(query, owner, "person", employee.id);
      await save(query, owner, "person", outsider.id);
      await save(query, owner, "location", a.locations.branch);
      const listed = (await list(query, manager)).settings.filter((s) => s.level !== "company");
      const direct = await as(query, manager.signIn, () =>
        query<{ target: string }>(
          "select coalesce(person_id, location_id) as target from public.capture_settings where level <> 'company'",
        ),
      );
      expect(listed.map((s) => s.target)).toEqual([employee.id]);
      expect(direct.map((s) => s.target)).toEqual([employee.id]);
    });
  });

  it("isn't for an Employee", async () => {
    await withCustomer(async (query, a) => {
      expect(await as(query, a.people.employee.signIn, () => refusal(query, "select public.capture_list()", []))).toBe(
        "forbidden",
      );
    });
  });
});

describe("One device", () => {
  it("says which setting holds, and where it comes from", async () => {
    await withCustomer(async (query, a) => {
      const shots = (by = a.people.owner) =>
        as(query, by.signIn, async () => {
          const [row] = await query<{ page: Row }>("select public.device_page('DEV-001', now()) as page");
          return row!.page.screenshots;
        });
      expect(await shots()).toEqual({ level: "default", minutes: 5, blur: false, off: false });
      await save(query, a.people.owner, "location", a.locations.head, { minutes: 15 });
      expect(await shots()).toEqual({ level: "location", minutes: 15, blur: false, off: false });
      await query("update public.users set is_monitored = false where id = $1", [a.people.employee.id]);
      expect(await shots()).toBeNull();
      // View Only may open the device, but not the capture settings.
      await query("update public.devices set person_id = $1 where id = $2", [a.people.auditor.id, a.devices.employee]);
      expect(await shots(a.people.auditor)).toBeNull();
    });
  });
});
