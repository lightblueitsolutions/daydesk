import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import messages from "../../windows/messages/messages.json";
import { as, createPool, refusal, trial, type Query, type Row } from "./client";
import { at, minutes, orgA, piece, upload } from "./device-data";
import { asked } from "./people-ask";
import { createCustomer, keyOf, printOf, type Customer, type Person } from "./two-customers";

/**
 * Who owns a device and which of its Windows accounts are monitored are two questions (decision log, 25 December 2026).
 * A company's laptop that may be used privately: the company owns it, and only the selected accounts are monitored.
 */

const pool = createPool();
afterAll(() => pool.end());

const [work, family] = ["LAPTOP\\asha.work", "LAPTOP\\family"];

type SetUp = {
  use?: string;
  owner?: string;
  person?: string;
  area?: string;
  monitored?: string | null;
  typed?: string[] | null;
  known?: string[] | null;
};
const assignCall = `select public.device_assign(device_id => $1, device_use => $2, ownership => $3, person_id => $4, area_id => $5,
  work_accounts => $6, monitored_accounts => $7, known_accounts => $8) as reply`;
const assignValues = (device: string, set: SetUp) => [
  device,
  set.use ?? "personal",
  set.owner ?? "company",
  set.person ?? null,
  set.area ?? null,
  set.typed ?? null,
  set.monitored === undefined ? "selected" : set.monitored,
  set.known ?? null,
];
const assign = (query: Query, by: Person, device: string, set: SetUp) =>
  as(query, by.signIn, async () => (await query<{ reply: Row }>(assignCall, assignValues(device, set)))[0]!.reply);
const assignRefusal = (query: Query, by: Person, device: string, set: SetUp) =>
  as(query, by.signIn, () => refusal(query, assignCall, assignValues(device, set)));

type Told = Row & { accounts: (Row & { name: string })[]; otherAccounts: Row; record: boolean };
const checkIn = (query: Query, device: string, account?: string, tellsOwner: boolean | null = true, print = account) =>
  as(query, null, async () => {
    const [row] = await query<{ reply: { settings: Told } }>(
      "select public.device_check_in($1, 0, '9.9.9', now(), $3, null, $2) as reply",
      [
        keyOf(orgA, device),
        tellsOwner,
        account ? JSON.stringify({ name: account, fingerprint: printOf(print!) }) : null,
      ],
    );
    return row!.reply.settings;
  });

const deviceOf = async (query: Query, device: string) =>
  (await query("select * from public.devices where id = $1", [device]))[0]!;
const accountsOf = (query: Query, device: string) =>
  query<{ id: string; name: string; person_id: string | null; fingerprint: string | null }>(
    "select id, name, person_id, fingerprint from public.device_accounts where device_id = $1 order by name",
    [device],
  );
const page = (query: Query, by: Person, device: string) =>
  as(query, by.signIn, async () => {
    const [row] = await query<{ page: Row }>("select public.device_page($1, now()) as page", [device]);
    return row!.page;
  });
/** As if the set-up had been so for a month. */
const sinceLong = (query: Query, device: string) =>
  query(
    "with old as (delete from public.device_assignments where device_id = $1 and ends_at is not null) update public.device_assignments set starts_at = now() - interval '30 days' where device_id = $1 and ends_at is null",
    [device],
  );

const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => work(query, await createCustomer(query, "Customer A", orgA)));
/** The employee's device as a company's laptop: one account for work, everything else private. */
const withLaptop = (test: (query: Query, a: Customer) => Promise<void>, more: SetUp = {}) =>
  withCustomer(async (query, a) => {
    await assign(query, a.people.admin, a.devices.employee, {
      person: a.people.employee.id,
      typed: ["asha.work"],
      ...more,
    });
    await sinceLong(query, a.devices.employee);
    await checkIn(query, "employee", work);
    await test(query, a);
  });

describe("a company's device with private accounts", () => {
  it("records the selected accounts, and the program hears of no other one", async () => {
    await withLaptop(
      async (query) => {
        const told = await checkIn(query, "employee", work);
        expect(told).toMatchObject({
          record: true,
          owner: "company",
          wholePcSignals: false,
          otherAccounts: { record: false },
        });
        expect(told.accounts).toMatchObject([
          { name: "asha.sales", fingerprint: null, record: true, mode: "interactive" },
          { name: work, fingerprint: printOf(work), record: true, mode: "interactive" },
        ]);
        // The program's own test reads that example.
        const example = messages.checkIn.settingsWithPrivateAccounts;
        expect(Object.keys(told).sort()).toEqual(Object.keys(example).sort());
        expect(Object.keys(told.accounts[0]!).sort()).toEqual(Object.keys(example.accounts[0]!).sort());
      },
      { typed: ["asha.work", "asha.sales"] },
    );
  });

  it("a private account leaves no trace: no name, no minute, no app, and it isn't said to be in use", async () => {
    await withLaptop(async (query, a) => {
      await checkIn(query, "employee", family);
      expect((await accountsOf(query, a.devices.employee)).map(({ name }) => name)).toEqual([work]);
      expect(await deviceOf(query, a.devices.employee)).toMatchObject({ signed_in_account_id: null });
      const [mine, theirs] = [
        piece("10:00:00", "10:01:00", "Tally", { account: printOf(work) }),
        piece("11:00:00", "11:01:00", "Netflix", { account: printOf(family) }),
      ];
      const sent = await upload(query, "employee", {
        minutes: [...minutes("10:00:00", "k", work), ...minutes("11:00:00", "kk", family)],
        apps: [mine, theirs],
      });
      expect(sent.refused).toEqual([theirs.id]);
      expect(sent.refused_minutes).toHaveLength(2);
    });
  });

  it("nothing of the whole computer is kept, not even while the work account is in use", async () => {
    const log = (more: Row) => ({
      id: randomUUID(),
      account: printOf(work),
      at: at("10:00:00").toISOString(),
      ...more,
    });
    const { at: from, ...wifi } = log({ kind: "wifi", name: "HOME" });
    const logs = {
      usb: [log({ device: "Stick", event: "plugged_in" })],
      scans: [log({ scanner: "Scanner", app: "Scan" })],
      network: [{ ...wifi, from }],
      signIns: [log({ name: family })],
      prints: [log({ document: "Letter", printer: "HP", pages: 1, copies: 1, colour: false, app: "Word" })],
    };
    const ids = Object.values(logs).map(([one]) => one!.id);
    await withLaptop(async (query) => {
      expect((await upload(query, "employee", { logs })).refused.sort()).toEqual([...ids].sort());
    });
    // The same is kept where all accounts are monitored, so it isn't refused for being wrong.
    await withLaptop(
      async (query) => {
        expect((await upload(query, "employee", { logs })).refused).toEqual([]);
      },
      { monitored: "all" },
    );
  });

  it("keeps its hardware and its device ID, because the device is the company's", async () => {
    await withCustomer(async (query, a) => {
      const hardware = { windows: "Windows 11 Pro 24H2", make: "Dell", model: "Latitude", memoryMb: 8192 };
      const send = () =>
        as(query, null, () =>
          query("select public.device_upload_batch(device_key => $1, batch_id => $2, events => '[]', hardware => $3)", [
            keyOf(orgA, "employee"),
            randomUUID(),
            JSON.stringify(hardware),
          ]),
        );
      const kept = () =>
        query("select make, model, memory_mb from public.device_hardware where device_id = $1 and make is not null", [
          a.devices.employee,
        ]);
      await checkIn(query, "employee", work);
      await send();
      const { machine_id: machine } = await deviceOf(query, a.devices.employee);
      expect(machine).toBeTruthy();
      await assign(query, a.people.admin, a.devices.employee, { person: a.people.employee.id, typed: ["asha.work"] });
      expect(await kept()).toEqual([{ make: "Dell", model: "Latitude", memory_mb: 8192 }]);
      hardware.memoryMb = 16384;
      await send();
      expect(await kept()).toHaveLength(2);
      expect(await deviceOf(query, a.devices.employee)).toMatchObject({ machine_id: machine });
    });
  });

  it("nobody can watch it, ask for a clip or see who uses it while a private account is in use", async () => {
    await withLaptop(async (query, a) => {
      const watch = () =>
        as(query, a.people.owner.signIn, () => refusal(query, "select public.live_start($1)", [[a.devices.employee]]));
      await query("update public.entities set live_sound = true where id = $1", [a.id]);
      expect(await watch()).toBeUndefined();
      // The sound of the computer could be that of a private account.
      expect(
        await query("select sound from public.live_view_sessions where device_id = $1 and ended_at is null", [
          a.devices.employee,
        ]),
      ).toEqual([{ sound: false }]);
      await checkIn(query, "employee", family);
      expect(await watch()).toBe("not_found");
      const seen = await page(query, a.people.admin, "DEV-001");
      expect(seen).toMatchObject({ doing: "not_in_account", signedIn: null, onlySelected: true, ownership: "company" });
      expect(JSON.stringify(seen)).not.toContain("family");
    });
  });

  it("counts as offline in the lists while a private account is in use", async () => {
    await withLaptop(async (query, a) => {
      const offline = () =>
        as(query, a.people.admin.signIn, async () => {
          const [row] = await query<{ list: { places: { devices: { number: string }[] }[] } }>(
            "select public.devices_page('offline') as list",
          );
          return row!.list.places.flatMap(({ devices }) => devices.map(({ number }) => number));
        });
      const state = async () =>
        (await query("select state from app.states_of($1, $2)", [a.id, [a.people.employee.id]]))[0]!.state;
      expect(await offline()).not.toContain("DEV-001");
      expect(await state()).not.toBe("not_in_account");
      await checkIn(query, "employee", family);
      expect(await offline()).toContain("DEV-001");
      expect(await state()).toBe("not_in_account");
    });
  });

  it("isn't told of rules about the whole computer", async () => {
    await withLaptop(async (query) => {
      const [row] = await query<{ usb: boolean; signin: boolean; web: boolean }>(
        `select app.is_for_device(jsonb_populate_record(null::public.rules, '{"type": "usb"}'), p) as usb,
           app.is_for_device(jsonb_populate_record(null::public.rules, '{"type": "signin"}'), p) as signin,
           app.is_for_device(jsonb_populate_record(null::public.rules, '{"type": "web"}'), p) as web
         from public.devices p where p.only_selected`,
      );
      expect(row).toEqual({ usb: false, signin: false, web: true });
    });
  });
});

describe("a program that doesn't know of private accounts on a company's device", () => {
  // Its notice would say that the computer is the employee's own.
  it("records nothing there until it is the newer one, and the page says so", async () => {
    await withLaptop(async (query, a) => {
      // The program says it itself. Its number is no sign, because one may be left out or given to a build without this.
      expect(await checkIn(query, "employee", work)).toMatchObject({ record: true });
      for (const old of [null, false]) {
        expect(await checkIn(query, "employee", work, old)).toMatchObject({ record: false });
        // The selected account is in use, so it doesn't say that a private one is.
        expect(await page(query, a.people.admin, "DEV-001")).toMatchObject({ tellsOwner: false, doing: null });
        expect(await query("select state from app.states_of($1, $2)", [a.id, [a.people.employee.id]])).not.toEqual([
          { state: "not_in_account" },
        ]);
      }
      expect(await checkIn(query, "employee", work)).toMatchObject({ record: true });
      expect(await page(query, a.people.admin, "DEV-001")).toMatchObject({ tellsOwner: true });
    });
  });

  it("goes on as before on every other device", async () => {
    await withCustomer(async (query, a) => {
      expect(await checkIn(query, "employee", work, null)).toMatchObject({ record: true, wholePcSignals: true });
      expect(await checkIn(query, "stores", work, null)).toMatchObject({ record: true, wholePcSignals: true });
      await assign(query, a.people.admin, a.devices.employee, {
        owner: "employee",
        person: a.people.employee.id,
        typed: ["asha.work"],
      });
      expect(await checkIn(query, "employee", work, null)).toMatchObject({ record: true, wholePcSignals: false });
    });
  });
});

describe("which accounts are monitored", () => {
  it("never all of them on an employee's own device, whoever asks", async () => {
    await withCustomer(async (query, a) => {
      const own = { owner: "employee", person: a.people.employee.id, typed: ["asha.work"] };
      expect(await assignRefusal(query, a.people.owner, a.devices.employee, { ...own, monitored: "all" })).toBe(
        "invalid: monitored_accounts",
      );
      await assign(query, a.people.owner, a.devices.employee, own);
      expect(await deviceOf(query, a.devices.employee)).toMatchObject({ only_selected: true });
      // Not by hand in the database either: it follows from the owner.
      for (const change of ["only_selected = false", "private_accounts = true"])
        expect(
          await refusal(query, `update public.devices set ${change} where id = $1`, [a.devices.employee]),
        ).toBeTruthy();
    });
  });

  it("always all of them on a company's shared device", async () => {
    await withCustomer(async (query, a) => {
      const shared = { use: "shared", area: a.areas.stores };
      expect(await assignRefusal(query, a.people.admin, a.devices.stores, { ...shared, typed: ["counter"] })).toBe(
        "invalid: monitored_accounts",
      );
      await assign(query, a.people.admin, a.devices.stores, { ...shared, monitored: "all" });
      expect(await deviceOf(query, a.devices.stores)).toMatchObject({ only_selected: false });
      expect(
        await refusal(query, "update public.devices set private_accounts = true where id = $1", [a.devices.stores]),
      ).toContain("private_accounts");
    });
  });

  it.each<[string, SetUp, string]>([
    ["an unknown choice", { monitored: "some" }, "invalid: monitored_accounts"],
    ["selected accounts without one", { typed: [" "] }, "invalid: work_accounts"],
    ["an account of another device", { known: [randomUUID()] }, "invalid: work_accounts"],
  ])("is refused with %s", async (_what, set, problem) => {
    await withCustomer(async (query, a) => {
      expect(
        await assignRefusal(query, a.people.admin, a.devices.employee, { person: a.people.employee.id, ...set }),
      ).toBe(problem);
    });
  });

  it("an account that was ticked stays the same one, whatever it is called now", async () => {
    await withCustomer(async (query, a) => {
      const set = { person: a.people.employee.id };
      await checkIn(query, "employee", "LAPTOP\\asha", true, "asha's");
      await checkIn(query, "employee", "LAPTOP\\ravi", true, "ravi's");
      const known = (await accountsOf(query, a.devices.employee)).filter(({ name }) => name === "LAPTOP\\asha");
      // Someone gives it another name in Windows, and another account gets the old one.
      await checkIn(query, "employee", "LAPTOP\\asha.new", true, "asha's");
      await assign(query, a.people.admin, a.devices.employee, { ...set, known: known.map(({ id }) => id) });
      expect(await accountsOf(query, a.devices.employee)).toMatchObject([
        { name: "LAPTOP\\asha.new", fingerprint: printOf("asha's") },
      ]);
      await checkIn(query, "employee", "LAPTOP\\asha", true, "ravi's");
      expect(await accountsOf(query, a.devices.employee)).toHaveLength(1);
    });
  });

  it("a ticked account and a typed one go together, and one that isn't ticked is forgotten", async () => {
    await withCustomer(async (query, a) => {
      await checkIn(query, "employee", work);
      await checkIn(query, "employee", family);
      const [mine] = (await accountsOf(query, a.devices.employee)).filter(({ name }) => name === work);
      await assign(query, a.people.admin, a.devices.employee, {
        person: a.people.employee.id,
        known: [mine!.id],
        typed: ["Night.Desk"],
      });
      expect((await accountsOf(query, a.devices.employee)).map(({ name }) => name)).toEqual([work, "night.desk"]);
    });
  });

  it("from all to selected: the other names go, and what was recorded stays", async () => {
    await withCustomer(async (query, a) => {
      await checkIn(query, "employee", family);
      const read = (name: string) => ({
        id: randomUUID(),
        account: printOf(name),
        version: 2,
        at: new Date().toISOString(),
      });
      await checkIn(query, "employee", work);
      const notices = [read(work), read(family)];
      await as(query, null, () =>
        query("select public.device_upload_batch(device_key => $1, batch_id => $2, events => '[]', notices => $3)", [
          keyOf(orgA, "employee"),
          randomUUID(),
          JSON.stringify(notices),
        ]),
      );
      const before = await query("select count(*) from public.app_usage where device_id = $1", [a.devices.employee]);
      await assign(query, a.people.admin, a.devices.employee, { person: a.people.employee.id, typed: ["asha.work"] });
      expect((await accountsOf(query, a.devices.employee)).map(({ name }) => name)).toEqual([work]);
      expect(
        await query(
          "select id, account_name from public.notice_confirmations where id = any ($1) order by account_name",
          [notices.map(({ id }) => id)],
        ),
      ).toEqual([
        { id: notices[0]!.id, account_name: work },
        { id: notices[1]!.id, account_name: "Private account" },
      ]);
      expect(await query("select count(*) from public.app_usage where device_id = $1", [a.devices.employee])).toEqual(
        before,
      );
      const audit = await query("select before_after from public.audit_log where entity_id = $1", [a.id]);
      expect(JSON.stringify(audit)).not.toContain("family");
      expect(JSON.stringify(audit)).toContain('"monitored_accounts":"selected"');
    });
  });

  it("what was going on ends with the change: a live view, a place that a rule waits for, and the notice that was read", async () => {
    await withCustomer(async (query, a) => {
      const { owner, admin, employee } = a.people;
      const device = a.devices.employee;
      await sinceLong(query, device);
      await checkIn(query, "employee", work);
      await as(query, null, () =>
        query("select public.device_upload_batch(device_key => $1, batch_id => $2, events => '[]', notices => $3)", [
          keyOf(orgA, "employee"),
          randomUUID(),
          JSON.stringify([
            { id: randomUUID(), account: printOf(work), version: 2, at: new Date(Date.now() - 60_000).toISOString() },
          ]),
        ]),
      );
      const read = async () => {
        const { noticeAt, accounts } = await page(query, admin, "DEV-001");
        return [noticeAt, (accounts as Row[]).find(({ name }) => name === work)!.noticeAt].map(Boolean);
      };
      expect(await read()).toEqual([true, true]);
      await as(query, owner.signIn, () => query("select public.live_start($1)", [[device]]));
      await query(
        `insert into public.rule_fires (entity_id, rule_id, device_id, sent_id, person_id, location_id, area_id, fired_at, place_wanted)
         select p.entity_id, r.id, p.id, gen_random_uuid(), p.person_id, p.location_id, p.area_id, now(), true
         from public.devices p join public.rules r on r.entity_id = p.entity_id where p.id = $1`,
        [device],
      );
      await assign(query, admin, device, { person: employee.id, typed: ["asha.work"] });
      expect(
        await query(
          "select end_reason from public.live_view_sessions where device_id = $1 and end_reason is distinct from 'viewer'",
          [device],
        ),
      ).toEqual([{ end_reason: "person" }]);
      expect(await query("select from public.rule_fires where device_id = $1 and place_wanted", [device])).toEqual([]);
      // The program shows the other notice now, and records nothing until someone reads that.
      expect(await read()).toEqual([false, false]);
    });
  });

  it("what happened before the change is judged as it was then, and what comes after as it is now", async () => {
    await withCustomer(async (query, a) => {
      await checkIn(query, "employee", family);
      await query("update public.device_assignments set starts_at = now() - interval '30 days' where device_id = $1", [
        a.devices.employee,
      ]);
      await assign(query, a.people.admin, a.devices.employee, { person: a.people.employee.id, typed: ["asha.work"] });
      await query("update public.device_assignments set starts_at = $2 where device_id = $1 and ends_at is null", [
        a.devices.employee,
        at("12:00:00"),
      ]);
      await query(
        "update public.device_assignments set ends_at = $2 where device_id = $1 and ends_at is not null and private_accounts is false",
        [a.devices.employee, at("12:00:00")],
      );
      const sent = await upload(query, "employee", {
        minutes: [...minutes("11:00:00", "k", family), ...minutes("13:00:00", "k", family)],
      });
      expect(sent.refused_minutes.map((moment) => Date.parse(moment))).toEqual([at("13:00:00").getTime()]);
    });
  });

  it("on a device of several people the matched accounts are recorded, and an unknown one raises no alert", async () => {
    await withCustomer(async (query, a) => {
      const set = { use: "multi_user", area: a.areas.stores, typed: ["one", "two"] };
      await assign(query, a.people.admin, a.devices.stores, set);
      await checkIn(query, "stores", "PC\\one");
      const [one] = (await accountsOf(query, a.devices.stores)).filter(({ name }) => name === "PC\\one");
      await as(query, a.people.admin.signIn, () =>
        query("select public.device_account_match($1, $2)", [one!.id, a.people.employee.id]),
      );
      const told = await checkIn(query, "stores", "PC\\three");
      expect(told.otherAccounts).toEqual({ record: false });
      expect(told.accounts).toMatchObject([
        { name: "PC\\one", record: true },
        { name: "two", record: false },
      ]);
      expect(await accountsOf(query, a.devices.stores)).toHaveLength(2);
      expect(
        await query("select from public.alerts where device_id = $1 and type = 'unmatched_account'", [
          a.devices.stores,
        ]),
      ).toEqual([]);
      // The same set-up again keeps who has which account.
      await assign(query, a.people.admin, a.devices.stores, set);
      expect((await accountsOf(query, a.devices.stores))[0]).toMatchObject({ person_id: a.people.employee.id });
    });
  });

  it("a page from before this change changes nothing about private accounts", async () => {
    await withLaptop(async (query, a) => {
      const old = (owner: string) =>
        as(query, a.people.admin.signIn, () =>
          refusal(query, "select public.device_assign($1, 'personal', $2, $3, null, null)", [
            a.devices.employee,
            owner,
            a.people.employee.id,
          ]),
        );
      expect(await old("company")).toBeUndefined();
      expect(await deviceOf(query, a.devices.employee)).toMatchObject({ only_selected: true });
      expect(await accountsOf(query, a.devices.employee)).toMatchObject([{ name: work }]);
      // Nor does it open them when the device becomes the company's, or a shared one.
      expect(await old("employee")).toBe("invalid: work_accounts");
      const set = { person: a.people.employee.id };
      await assign(query, a.people.admin, a.devices.employee, { ...set, owner: "employee", typed: ["asha.work"] });
      expect(
        await assignRefusal(query, a.people.admin, a.devices.employee, {
          ...{ use: "shared", area: a.areas.stores, monitored: null },
        }),
      ).toBe("invalid: monitored_accounts");
      expect(await old("company")).toBeUndefined();
      expect(await deviceOf(query, a.devices.employee)).toMatchObject({ ownership: "company", only_selected: true });
      await assign(query, a.people.admin, a.devices.employee, { ...set, monitored: "all" });
      expect(await old("company")).toBeUndefined();
      expect(await deviceOf(query, a.devices.employee)).toMatchObject({ only_selected: false });
    });
  });

  it("goes when the device gets free, and nobody's private accounts are held for the next person", async () => {
    await withLaptop(async (query, a) => {
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.employee.id]);
      expect(await deviceOf(query, a.devices.employee)).toMatchObject({
        seat_state: "unassigned",
        private_accounts: false,
        only_selected: false,
      });
      expect(await checkIn(query, "employee", family)).toMatchObject({ record: false });
      expect((await accountsOf(query, a.devices.employee)).map(({ name }) => name)).toEqual([work]);
    });
    await withLaptop(async (query, a) => {
      await as(query, a.people.admin.signIn, () => query("select public.device_key_cancel($1)", [a.devices.employee]));
      expect(await deviceOf(query, a.devices.employee)).toMatchObject({ ownership: null, private_accounts: false });
    });
  });
});

describe("devices that were set up before", () => {
  it("are told exactly what they were told", async () => {
    await withCustomer(async (query, a) => {
      const keys = [
        ...["accounts", "clipboard", "company", "idleAfterMinutes", "noticeVersion", "otherAccounts"],
        ...["privateMinutes", "record", "version", "wholePcSignals"],
      ];
      for (const device of ["employee", "stores"]) {
        const told = await checkIn(query, device, work);
        expect(Object.keys(told).sort()).toEqual(keys);
        expect(told).toMatchObject({ record: true, wholePcSignals: true, noticeVersion: 2, accounts: [] });
      }
      await assign(query, a.people.admin, a.devices.employee, {
        owner: "employee",
        person: a.people.employee.id,
        typed: ["asha.work"],
      });
      const own = await checkIn(query, "employee", work);
      expect(Object.keys(own).sort()).toEqual(keys);
      expect(own).toMatchObject({ wholePcSignals: false, noticeVersion: 2, otherAccounts: { record: false } });
    });
  });
});

describe("the import", () => {
  it("leaves private accounts private when the cells about them are empty, and named accounts mean only those", async () => {
    await withLaptop(async (query, a) => {
      const { admin } = a.people;
      const apply = async (cells: Row) => {
        const id = randomUUID();
        const row = { row: 2, name: "DEV-001", use: "One person", person: "employee test", ...cells };
        await asked(query, admin, "public.import_preview($1, 'devices', $2::jsonb)", [id, JSON.stringify([row])]);
        expect(await asked(query, admin, "public.import_commit($1, '{}')", [id])).toMatchObject({ good: 1 });
      };
      const now = async () => ({
        ...(await deviceOf(query, a.devices.employee)),
        accounts: (await accountsOf(query, a.devices.employee)).map(({ name }) => name),
      });
      await apply({});
      expect(await now()).toMatchObject({ ownership: "company", only_selected: true, accounts: [work] });
      await apply({ ownership: "Employee" });
      await apply({ ownership: "Company" });
      expect(await now()).toMatchObject({ ownership: "company", only_selected: true, accounts: [work] });
      await assign(query, admin, a.devices.employee, { person: a.people.employee.id, monitored: "all" });
      await apply({});
      expect(await now()).toMatchObject({ only_selected: false });
      await apply({ work_accounts: "asha.work" });
      expect(await now()).toMatchObject({ ownership: "company", only_selected: true, accounts: [work] });
      // As a shared device of the company it would have all of them monitored, so a file can't say that.
      const shared = { row: 2, name: "DEV-001", use: "Shared", location: "Head Office", area: "Stores" };
      for (const [cells, problem] of [
        [{ work_accounts: "asha.work" }, "work_accounts"],
        [{}, "use"],
      ] as const) {
        const preview = await asked(query, admin, "public.import_preview($1, 'devices', $2::jsonb)", [
          randomUUID(),
          JSON.stringify([{ ...shared, ...cells }]),
        ]);
        expect(JSON.stringify(preview)).toContain(problem);
        expect(preview).toMatchObject({ good: 0 });
      }
      expect(await now()).toMatchObject({ only_selected: true, accounts: [work] });
    });
  });
});
