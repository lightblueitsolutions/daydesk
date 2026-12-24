import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, refusal, trial, type Query, type Row } from "./client";
import { createCustomer, createTwoCustomers, keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const orgA = "7302948156";
const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => work(query, await createCustomer(query, "Customer A", orgA)));

type SetUp = { use?: string | null; owner?: string | null; person?: string; area?: string; accounts?: string[] };
const assignCall = "select public.device_assign($1, $2, $3, $4, $5, $6) as reply";
const assignValues = (device: string, set: SetUp) => [
  device,
  set.use === undefined ? "personal" : set.use,
  set.owner === undefined ? "company" : set.owner,
  set.person ?? null,
  set.area ?? null,
  set.accounts ?? null,
];
const assign = (query: Query, by: Person, device: string, set: SetUp) =>
  as(query, by.signIn, async () => (await query<{ reply: Row }>(assignCall, assignValues(device, set)))[0]!.reply);
const assignRefusal = (query: Query, by: Person, device: string, set: SetUp) =>
  as(query, by.signIn, () => refusal(query, assignCall, assignValues(device, set)));

const matchCall = "select public.device_account_match($1, $2) as reply";
const match = (query: Query, by: Person, account: string, person: string | null) =>
  as(query, by.signIn, async () => (await query<{ reply: Row }>(matchCall, [account, person]))[0]!.reply);
const matchRefusal = (query: Query, by: Person, account: string, person: string | null) =>
  as(query, by.signIn, () => refusal(query, matchCall, [account, person]));

type Told = Row & { accounts: (Row & { fingerprint: string | null })[]; otherAccounts: Row; record: boolean };
const checkIn = (query: Query, device: string, account?: string | object) =>
  as(query, null, async () => {
    const sent = typeof account === "string" ? { name: account, fingerprint: printOf(account) } : account;
    const [row] = await query<{ reply: { settings: Told } }>(
      "select public.device_check_in($1, 0, '0.2.0', now(), $2) as reply",
      [keyOf(orgA, device), sent ? JSON.stringify(sent) : null],
    );
    return row!.reply.settings;
  });
const send = (query: Query, device: string, parts: { hardware?: unknown; notices?: unknown[] }) =>
  as(query, null, async () => {
    const [row] = await query<{ reply: { refused: string[] } }>(
      `select public.device_upload_batch(device_key => $1, batch_id => $2, events => '[]', hardware => $3, notices => $4)
        as reply`,
      [keyOf(orgA, device), randomUUID(), JSON.stringify(parts.hardware ?? null), JSON.stringify(parts.notices ?? [])],
    );
    return row!.reply;
  });

const deviceOf = async (query: Query, device: string) =>
  (await query("select * from public.devices where id = $1", [device]))[0]!;
const accountsOf = (query: Query, device: string) =>
  query<{ id: string; name: string; person_id: string | null }>(
    "select id, name, person_id from public.device_accounts where device_id = $1 order by name",
    [device],
  );
const audits = (query: Query, action: string) =>
  query(
    // Only this customer's lines: tests that commit leave Demo Exports' own behind, whichever file runs first.
    `select actor_name, target_id, detail, before_after -> 'after' as now from public.audit_log
     where action = $1 and entity_id = (select id from public.entities where org_id = $2)`,
    [action, orgA],
  );

describe("setting up a device", () => {
  it("Personal: it takes its person's Area, starts to record, and the audit trail says who did it", async () => {
    await withCustomer(async (query, a) => {
      const device = a.devices.unassigned;
      expect(await assign(query, a.people.admin, device, { person: a.people.lead.id, area: a.areas.stores })).toEqual({
        warning: null,
      });
      expect(await deviceOf(query, device)).toMatchObject({
        seat_state: "ok",
        device_use: "personal",
        ownership: "company",
        person_id: a.people.lead.id,
        location_id: a.locations.head,
        area_id: a.areas.sales,
      });
      const set = { person: a.people.lead.id };
      expect(await audits(query, "Device set up")).toMatchObject([
        { actor_name: "admin Test", target_id: device, now: { use: "personal", person_id: a.people.lead.id } },
      ]);
      await assign(query, a.people.admin, device, set); // The same again changes nothing.
      expect(await audits(query, "Device set up")).toHaveLength(1);
      expect(await checkIn(query, "unassigned")).toMatchObject({ record: true, company: "Customer A" });
    });
  });

  it("Shared and Multi-user stand in an Area, and belong to nobody", async () => {
    await withCustomer(async (query, a) => {
      for (const use of ["shared", "multi_user"]) {
        await assign(query, a.people.owner, a.devices.employee, { use, area: a.areas.branchSales });
        expect(await deviceOf(query, a.devices.employee)).toMatchObject({
          device_use: use,
          person_id: null,
          location_id: a.locations.branch,
          area_id: a.areas.branchSales,
        });
      }
    });
  });

  it.each<[string, (a: Customer) => SetUp, string]>([
    ["no use", () => ({ use: null }), "invalid: device_use"],
    ["an unknown use", () => ({ use: "secret" }), "invalid: device_use"],
    ["no owner", () => ({ owner: null }), "invalid: ownership"],
    ["a one-person device without a person", () => ({}), "invalid: person"],
    ["a shared device without an Area", () => ({ use: "shared" }), "invalid: area"],
    ["an unknown person", () => ({ person: randomUUID() }), "not_found: person"],
    [
      "an employee's own device without a work account",
      (a) => ({ owner: "employee", person: a.people.lead.id, accounts: [" "] }),
      "invalid: work_accounts",
    ],
  ])("is refused with %s", async (_what, set, problem) => {
    await withCustomer(async (query, a) => {
      expect(await assignRefusal(query, a.people.admin, a.devices.unassigned, set(a))).toBe(problem);
      expect(await deviceOf(query, a.devices.unassigned)).toMatchObject({ seat_state: "unassigned", device_use: null });
    });
  });

  it("is refused for a closed Area or location, and for a person who left", async () => {
    await withCustomer(async (query, a) => {
      const shared = { use: "shared", area: a.areas.branchSales };
      await query("update public.areas set is_active = false where id = $1", [a.areas.branchSales]);
      expect(await assignRefusal(query, a.people.admin, a.devices.unassigned, shared)).toBe("invalid: area");
      await query("update public.areas set is_active = true where id = $1", [a.areas.branchSales]);
      await query("update public.locations set is_active = false where id = $1", [a.locations.branch]);
      expect(await assignRefusal(query, a.people.admin, a.devices.unassigned, shared)).toBe("invalid: area");
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.lead.id]);
      expect(await assignRefusal(query, a.people.admin, a.devices.unassigned, { person: a.people.lead.id })).toBe(
        "not_found: person",
      );
    });
  });

  it("is for those who may manage devices, inside their own company", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      const set = { person: a.people.lead.id };
      for (const person of [a.people.manager, a.people.auditor, a.people.employee])
        expect(await assignRefusal(query, person, a.devices.employee, set)).toBe("forbidden");
      expect(await assignRefusal(query, a.people.owner, b.devices.employee, set)).toBe("not_found");
      expect(await assignRefusal(query, a.people.owner, a.devices.employee, { person: b.people.lead.id })).toBe(
        "not_found: person",
      );
      expect(
        await assignRefusal(query, a.people.owner, a.devices.stores, { use: "shared", area: b.areas.stores }),
      ).toBe("invalid: area");
    });
  });

  it("warns when the person isn't monitored, and the device then records for nobody", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.users set is_monitored = false where id = $1", [a.people.lead.id]);
      expect(await assign(query, a.people.admin, a.devices.unassigned, { person: a.people.lead.id })).toEqual({
        warning: "not_monitored",
      });
      expect((await checkIn(query, "unassigned", "PC\\lead")).otherAccounts).toEqual({ record: false });
    });
  });

  it("a device that waits for a seat stays waiting and records nothing", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.subscriptions set device_seats = 2 where entity_id = $1", [a.id]);
      await query(
        "update public.devices set seat_state = 'waiting', device_use = 'shared', ownership = 'company', location_id = $2, area_id = $3 where id = $1",
        [a.devices.unassigned, a.locations.head, a.areas.stores],
      );
      await assign(query, a.people.admin, a.devices.unassigned, { person: a.people.lead.id });
      expect(await deviceOf(query, a.devices.unassigned)).toMatchObject({
        seat_state: "waiting",
        device_use: "personal",
      });
      expect(await checkIn(query, "unassigned")).toMatchObject({ record: false });
    });
  });
});

describe("an employee's own device", () => {
  const own = (a: Customer) => ({
    owner: "employee",
    person: a.people.employee.id,
    accounts: ["HOME\\Work", " work "],
  });

  it("records only the chosen work account, and nothing about the device as a whole", async () => {
    await withCustomer(async (query, a) => {
      await assign(query, a.people.admin, a.devices.employee, own(a));
      const told = await checkIn(query, "employee", "HOME\\Work");
      expect(told).toMatchObject({ record: true, wholePcSignals: false, otherAccounts: { record: false } });
      expect(told.accounts).toEqual([
        {
          name: "HOME\\Work",
          fingerprint: printOf("HOME\\Work"),
          record: true,
          mode: "interactive",
          privateTime: true,
          screenshots: { everyMinutes: 5, blur: false },
        },
      ]);
    });
  });

  it("a private account leaves no trace, not even its name", async () => {
    await withCustomer(async (query, a) => {
      await checkIn(query, "employee", "HOME\\family"); // While it was still a company device.
      await assign(query, a.people.admin, a.devices.employee, own(a));
      await checkIn(query, "employee", "HOME\\children");
      expect((await accountsOf(query, a.devices.employee)).map((account) => account.name)).toEqual(["home\\work"]);
      expect(await deviceOf(query, a.devices.employee)).toMatchObject({ signed_in_account_id: null });
      const kept = [
        ...(await query("select * from public.audit_log where entity_id = $1", [a.id])),
        ...(await query("select * from public.devices where entity_id = $1", [a.id])),
      ];
      expect(JSON.stringify(kept)).not.toMatch(/family|children/);
    });
  });

  it("two accounts with the same short name: the Admin has to say which one is for work", async () => {
    await withCustomer(async (query, a) => {
      await checkIn(query, "employee", "DEMO\\asha");
      await checkIn(query, "employee", "HOMEPC\\asha");
      const set = (typed: string) => ({ ...own(a), accounts: [typed] });
      expect(await assignRefusal(query, a.people.admin, a.devices.employee, set("asha"))).toBe(
        "invalid: work_accounts",
      );
      await assign(query, a.people.admin, a.devices.employee, set("demo\\Asha"));
      expect((await accountsOf(query, a.devices.employee)).map((account) => account.name)).toEqual(["DEMO\\asha"]);
      await checkIn(query, "employee", "HOMEPC\\asha");
      expect(await accountsOf(query, a.devices.employee)).toHaveLength(1);
    });
  });

  it("keeps that a notice was read, without a private account's name", async () => {
    await withCustomer(async (query, a) => {
      await checkIn(query, "employee", "HOME\\family");
      const notice = { id: randomUUID(), account: printOf("HOME\\family"), version: 1, at: new Date().toISOString() };
      await send(query, "employee", { notices: [notice] });
      await assign(query, a.people.admin, a.devices.employee, own(a));
      expect(await query("select account_name from public.notice_confirmations where id = $1", [notice.id])).toEqual([
        { account_name: "Private account" },
      ]);
    });
  });

  it("gives its Windows version and no other hardware, also when it was a company device before", async () => {
    await withCustomer(async (query, a) => {
      const hardware = { windows: "Windows 11 Pro 23H2", make: "Dell", model: "OptiPlex", memoryMb: 8192 };
      const known = () =>
        query("select windows, make, model, memory_mb from public.device_hardware where device_id = $1", [
          a.devices.employee,
        ]);
      await send(query, "employee", { hardware });
      expect(await known()).toHaveLength(2);
      await assign(query, a.people.admin, a.devices.employee, own(a));
      const only = { make: null, model: null, memory_mb: null };
      expect(await known()).toEqual([{ windows: "Windows 11 Pro 23H2", ...only }]);
      await send(query, "employee", { hardware: { ...hardware, windows: "Windows 11 Pro 24H2" } });
      expect(await known()).toContainEqual({ windows: "Windows 11 Pro 24H2", ...only });
      expect(JSON.stringify(await known())).not.toContain("Dell");
    });
  });
});

describe("Windows accounts on a multi-user device", () => {
  const multi = (query: Query, a: Customer) =>
    assign(query, a.people.admin, a.devices.stores, { use: "multi_user", area: a.areas.stores });
  const alerts = (query: Query, a: Customer) =>
    query("select type, count from public.alerts where device_id = $1 and type = 'unmatched_account'", [
      a.devices.stores,
    ]);

  it("a new one is noted as unmatched, still recorded, and raises one alert", async () => {
    await withCustomer(async (query, a) => {
      await multi(query, a);
      const told = await checkIn(query, "stores", "PC\\night");
      await checkIn(query, "stores", "PC\\night");
      expect(await accountsOf(query, a.devices.stores)).toMatchObject([{ name: "PC\\night", person_id: null }]);
      expect(await alerts(query, a)).toEqual([{ type: "unmatched_account", count: 1 }]);
      expect(told).toMatchObject({ accounts: [], otherAccounts: { record: true, mode: "background" } });
    });
  });

  it("each follows its own person: their mode, private time and whether they are monitored", async () => {
    await withCustomer(async (query, a) => {
      await multi(query, a);
      await checkIn(query, "stores", "PC\\one");
      await checkIn(query, "stores", "PC\\two");
      const [one, two] = await accountsOf(query, a.devices.stores);
      await match(query, a.people.admin, one!.id, a.people.employee.id);
      await match(query, a.people.admin, two!.id, a.people.lead.id);
      await query("update public.users set mode_override = 'background' where id = $1", [a.people.employee.id]);
      const told = await checkIn(query, "stores", "PC\\one");
      expect(told.accounts).toMatchObject([
        { fingerprint: printOf("PC\\one"), record: true, mode: "background", privateTime: false },
        { fingerprint: printOf("PC\\two"), record: true, mode: "interactive" },
      ]);
      await query("update public.users set is_monitored = false where id = $1", [a.people.lead.id]);
      expect((await checkIn(query, "stores")).accounts[1]).toMatchObject({ record: false });
      expect(await audits(query, "Windows account matched")).toHaveLength(2);
    });
  });

  it("one person has one account on a device, and can have others elsewhere", async () => {
    await withCustomer(async (query, a) => {
      await multi(query, a);
      await checkIn(query, "stores", "PC\\one");
      await checkIn(query, "stores", "PC\\two");
      const [one, two] = await accountsOf(query, a.devices.stores);
      await match(query, a.people.admin, one!.id, a.people.employee.id);
      expect(await matchRefusal(query, a.people.admin, two!.id, a.people.employee.id)).toBe("duplicate");
      await match(query, a.people.admin, one!.id, null);
      await match(query, a.people.admin, two!.id, a.people.employee.id);
      expect((await accountsOf(query, a.devices.stores)).map((account) => account.person_id)).toEqual([
        null,
        a.people.employee.id,
      ]);
    });
  });

  it("can't be matched on another kind of device, by a Manager, or across companies", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      const [personal] = await accountsOf(query, a.devices.employee);
      expect(await matchRefusal(query, a.people.admin, personal!.id, a.people.lead.id)).toBe("invalid");
      expect(await matchRefusal(query, b.people.admin, personal!.id, b.people.lead.id)).toBe("not_found");
      expect(await matchRefusal(query, a.people.admin, randomUUID(), null)).toBe("not_found");
      await multi(query, a);
      await checkIn(query, "stores", "PC\\one");
      const [one] = await accountsOf(query, a.devices.stores);
      expect(await matchRefusal(query, a.people.manager, one!.id, a.people.lead.id)).toBe("forbidden");
      expect(await matchRefusal(query, a.people.admin, one!.id, b.people.lead.id)).toBe("not_found: person");
    });
  });

  it("the matches go when the device gets another use", async () => {
    await withCustomer(async (query, a) => {
      await multi(query, a);
      await checkIn(query, "stores", "PC\\one");
      const [one] = await accountsOf(query, a.devices.stores);
      await match(query, a.people.admin, one!.id, a.people.employee.id);
      await assign(query, a.people.admin, a.devices.stores, { use: "shared", area: a.areas.stores });
      expect(await accountsOf(query, a.devices.stores)).toMatchObject([{ person_id: null }]);
      expect(
        await query("select from public.device_assignments where account_id = $1 and ends_at is null", [one!.id]),
      ).toEqual([]);
    });
  });

  it("a Manager sees the device through their person's account, and no other person's account there", async () => {
    await withCustomer(async (query, a) => {
      await multi(query, a);
      for (const name of ["PC\\one", "PC\\two"]) await checkIn(query, "stores", name);
      const [one, two] = await accountsOf(query, a.devices.stores);
      const seen = () =>
        as(query, a.people.manager.signIn, () =>
          query(
            "select a.name from public.devices p join public.device_accounts a on a.device_id = p.id where p.id = $1",
            [a.devices.stores],
          ),
        );
      expect(await seen()).toEqual([]);
      await match(query, a.people.admin, one!.id, a.people.employee.id);
      await match(query, a.people.admin, two!.id, a.people.outsider.id);
      expect(await seen()).toEqual([{ name: "PC\\one" }]);
      expect(
        await as(query, a.people.manager.signIn, () => refusal(query, "select settings from public.devices")),
      ).toContain("permission denied");
    });
  });

  it("a badly named account is refused, and one device can't fill the list", async () => {
    await withCustomer(async (query, a) => {
      const attempt = (account: object) =>
        as(query, null, () =>
          refusal(query, "select public.device_check_in($1, 0, '1', now(), $2)", [
            keyOf(orgA, "stores"),
            JSON.stringify(account),
          ]),
        );
      expect(await attempt({ name: "x", fingerprint: "S-1-5-21" })).toBe("invalid");
      expect(await attempt({ fingerprint: printOf("x") })).toBe("invalid");
      expect(await attempt([])).toBe("invalid");
      await query(
        "insert into public.device_accounts (entity_id, device_id, name) select $1, $2, 'n' || n from generate_series(1, 200) n",
        [a.id, a.devices.stores],
      );
      expect(await attempt({ name: "one more", fingerprint: printOf("one more") })).toBeUndefined();
      expect(await accountsOf(query, a.devices.stores)).toHaveLength(200);
    });
  });
});

describe("a person's changes", () => {
  it("leaving frees their device and their Windows accounts, and the audit trail says why", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.employee.id]);
      expect(await deviceOf(query, a.devices.employee)).toMatchObject({
        seat_state: "unassigned",
        person_id: null,
        device_use: null,
      });
      expect(await audits(query, "Device unassigned")).toMatchObject([{ target_id: a.devices.employee }]);
      expect(await checkIn(query, "employee")).toMatchObject({ record: false });
    });
  });

  it("moving to another Area moves their device", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.users set home_location_id = $2, area_id = $3 where id = $1", [
        a.people.employee.id,
        a.locations.branch,
        a.areas.branchSales,
      ]);
      expect(await deviceOf(query, a.devices.employee)).toMatchObject({ area_id: a.areas.branchSales });
    });
  });
});

describe("hardware", () => {
  it("is kept once, and again only when something changed", async () => {
    await withCustomer(async (query, a) => {
      const hardware = {
        windows: "Windows 11 Pro 23H2",
        make: "Dell Inc.",
        model: "OptiPlex 7010",
        processor: "Intel Core i5-13500",
        memoryMb: 16384,
        disks: [{ gb: 512, kind: "SSD", serial: "never kept" }],
        graphics: "Intel UHD 770",
        displays: [{ inches: 24, width: 1920, height: 1080 }],
      };
      const rows = () =>
        query("select * from public.device_hardware where device_id = $1 order by seen_from", [a.devices.stores]);
      await send(query, "stores", { hardware });
      await send(query, "stores", { hardware });
      expect(await rows()).toMatchObject([
        { make: "Dell Inc.", memory_mb: 16384, disks: [{ gb: 512, kind: "SSD" }], displays: [{ inches: 24 }] },
      ]);
      expect(JSON.stringify(await rows())).not.toContain("never kept");
      await send(query, "stores", { hardware: { ...hardware, memoryMb: 32768 } });
      expect((await rows()).map((row) => row.memory_mb)).toEqual([16384, 32768]);
      await send(query, "stores", { hardware: { memoryMb: "lots" } }); // Without Windows it says nothing.
      expect(await rows()).toHaveLength(2);
    });
  });
});

describe("the monitoring notice", () => {
  const read = (change: object = {}) => ({
    id: randomUUID(),
    account: printOf("employee"),
    version: 1,
    at: new Date().toISOString(),
    ...change,
  });
  const kept = (query: Query, device: string) =>
    query(
      "select id, person_id, notice_version from public.notice_confirmations where device_id = $1 and confirmed_at > now() - interval '1 day'",
      [device],
    );

  it("is kept once for each reading, with the person who read it", async () => {
    await withCustomer(async (query, a) => {
      const notice = read();
      expect((await send(query, "employee", { notices: [notice] })).refused).toEqual([]);
      expect((await send(query, "employee", { notices: [notice] })).refused).toEqual([]);
      expect(await kept(query, a.devices.employee)).toEqual([
        { id: notice.id, person_id: a.people.employee.id, notice_version: 1 },
      ]);
    });
  });

  it("is refused for an unknown account, without a version or without a time", async () => {
    await withCustomer(async (query, a) => {
      const wrong = [read({ account: printOf("stranger") }), read({ version: "one" }), read({ at: "yesterday-ish" })];
      const { refused } = await send(query, "employee", { notices: wrong });
      expect(refused.sort()).toEqual(wrong.map((notice) => notice.id).sort());
      expect(await kept(query, a.devices.employee)).toEqual([]);
    });
  });
});
