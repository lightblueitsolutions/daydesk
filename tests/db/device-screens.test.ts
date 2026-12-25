import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, refusal, trial, type Query, type Row } from "./client";
import { account, orgA } from "./device-data";
import { createCustomer, createTwoCustomers, keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => work(query, await createCustomer(query, "Customer A", orgA)));

type Card = Row & { number: string; doing: string | null; accountCount: number; unmatched: number };
type Page = {
  all: number;
  waiting: number;
  found: number;
  places: { location: string | null; count: number; devices: Card[] }[];
};
type Account = Row & { id: string; name: string; person: string | null };
type One = Card & { accounts: Account[]; hardware: Row | null; stopsToday: number; noticeAt: string | null };

const listFor = (query: Query, person: Person, show = "all", page = 1) =>
  as(
    query,
    person.signIn,
    async () => (await query<{ list: Page }>("select public.devices_page($1, $2) as list", [show, page]))[0]!.list,
  );
const numbers = ({ places }: Page) => places.flatMap(({ devices }) => devices.map(({ number }) => number));
const oneFor = (query: Query, person: Person, number: string) =>
  as(
    query,
    person.signIn,
    async () =>
      (
        await query<{ device: One | null }>("select public.device_page($1, date_trunc('day', now())) as device", [
          number,
        ])
      )[0]!.device,
  );
const online = (query: Query, device: string) =>
  query("update public.devices set last_seen_at = now() where id = $1", [device]);
const multiUser = (query: Query, device: string) =>
  query("update public.devices set device_use = 'multi_user', person_id = null where id = $1", [device]);

describe("the list of devices", () => {
  it("has a part for each location, with the devices that have no place first", async () => {
    await withCustomer(async (query, a) => {
      await online(query, a.devices.employee);
      const list = await listFor(query, a.people.admin);
      expect(list).toMatchObject({ all: 3, waiting: 0, found: 3 });
      expect(
        list.places.map(({ location, count, devices }) => [location, count, devices.map(({ number }) => number)]),
      ).toEqual([
        [null, 1, ["DEV-003"]],
        ["Head", 2, ["DEV-001", "DEV-002"]],
      ]);
      expect(list.places[1]!.devices[0]).toMatchObject({
        windowsName: "TEST-01",
        seat: "ok",
        use: "personal",
        ownership: "company",
        person: "employee Test",
        area: "Stores",
        accountCount: 0,
        doing: null,
      });
    });
  });

  it("filters by use, seat and contact", async () => {
    await withCustomer(async (query, a) => {
      await online(query, a.devices.employee);
      // With one paid seat, the second device waits.
      await query("update public.subscriptions set device_seats = 1 where entity_id = $1", [a.id]);
      const shown = async (show: string) => numbers(await listFor(query, a.people.admin, show));
      expect(await shown("personal")).toEqual(["DEV-001"]);
      expect(await shown("shared")).toEqual(["DEV-002"]);
      expect(await shown("multi_user")).toEqual([]);
      expect(await shown("waiting")).toEqual(["DEV-002"]);
      expect(await shown("unassigned")).toEqual(["DEV-003"]);
      expect(await shown("offline")).toEqual(["DEV-003"]);
      expect((await listFor(query, a.people.admin, "multi_user")).all).toBe(3);
      // Outside the work account, someone's own device counts as offline.
      await query("update public.devices set ownership = 'employee' where id = $1", [a.devices.employee]);
      expect(await shown("offline")).toEqual(["DEV-003", "DEV-001"]);
    });
  });

  it("comes 50 at a time, and still says how many each location has", async () => {
    await withCustomer(async (query, a) => {
      await query(
        `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, seat_state, device_use,
           ownership, location_id, area_id)
         select p.entity_id, 100 + n, 'MANY-' || n, '10.0', '0.1.0', 'ok', 'shared', 'company', p.location_id, p.area_id
         from public.devices p, generate_series(1, 60) n where p.id = $1`,
        [a.devices.stores],
      );
      const [first, second] = [await listFor(query, a.people.admin), await listFor(query, a.people.admin, "all", 2)];
      expect([first.found, numbers(first).length, numbers(second).length]).toEqual([63, 50, 13]);
      expect([first.places[1]!.count, second.places[0]!.count]).toEqual([62, 62]);
      expect(new Set([...numbers(first), ...numbers(second)]).size).toBe(63);
      expect(numbers(await listFor(query, a.people.admin, "all", 9))).toEqual([]);
    });
  });

  /** The device's only minute, some minutes ago. */
  const lastMinute = async (query: Query, device: string, state: string, ago = 2, person?: Person) => {
    await query("delete from public.activity_minutes where device_id = $1", [device]);
    await query(
      `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state)
       select entity_id, id, coalesce($4, person_id), location_id, area_id,
         date_trunc('minute', now()) - make_interval(mins => $3), $2 from public.devices where id = $1`,
      [device, state, ago, person?.id ?? null],
    );
  };

  it("tells whether a device in contact is idle, or outside its work account", async () => {
    await withCustomer(async (query, a) => {
      const device = a.devices.employee;
      const doing = async () => (await listFor(query, a.people.admin, "personal")).places[0]!.devices[0]!.doing;
      await online(query, device);
      for (const [state, ago, expected] of [
        ["idle", 2, "idle"],
        ["locked", 14, "idle"],
        ["idle", 17, null],
        ["active", 2, null],
      ] as const) {
        await lastMinute(query, device, state, ago);
        expect(await doing(), `${state}, ${ago} minutes ago`).toBe(expected);
      }
      // What the person before did says nothing about this one.
      await lastMinute(query, device, "idle", 2, a.people.outsider);
      expect(await doing()).toBeNull();
      await query("update public.devices set ownership = 'employee' where id = $1", [device]);
      expect(await doing()).toBe("not_in_account");
    });
  });

  it("doesn't tell a Manager that someone they don't see is idle", async () => {
    await withCustomer(async (query, a) => {
      await multiUser(query, a.devices.stores);
      await account(query, a, a.devices.stores, "mine", a.people.employee);
      const doing = async (person: Person) => (await oneFor(query, person, "DEV-002"))!.doing;
      await lastMinute(query, a.devices.stores, "idle", 2, a.people.outsider);
      expect([await doing(a.people.admin), await doing(a.people.lead)]).toEqual(["idle", null]);
      await lastMinute(query, a.devices.stores, "idle", 2, a.people.employee);
      expect(await doing(a.people.lead)).toBe("idle");
    });
  });

  it("counts on a multi-user device only the accounts whose people the reader sees, and the unmatched ones", async () => {
    await withCustomer(async (query, a) => {
      await multiUser(query, a.devices.stores);
      await account(query, a, a.devices.stores, "one", a.people.employee);
      await account(query, a, a.devices.stores, "two", a.people.outsider);
      await account(query, a, a.devices.stores, "three");
      const counts = async (person: Person) => {
        const device = (await listFor(query, person, "multi_user")).places[0]!.devices[0]!;
        return [device.accountCount, device.unmatched];
      };
      expect(await counts(a.people.admin)).toEqual([3, 1]);
      expect(await counts(a.people.lead)).toEqual([2, 1]);
      expect((await oneFor(query, a.people.lead, "DEV-002"))!.accounts.map(({ name }) => name).sort()).toEqual([
        "one",
        "three",
      ]);
    });
  });
});

describe("one device", () => {
  it("has its set-up, its hardware with the date it changed, today's stops and the notice", async () => {
    await withCustomer(async (query, a) => {
      await query(
        "insert into public.device_events (entity_id, device_id, id, kind, happened_at) values ($1, $2, gen_random_uuid(), 'tamper', now())",
        [a.id, a.devices.employee],
      );
      const before = await oneFor(query, a.people.admin, "DEV-001");
      expect(before).toMatchObject({
        id: a.devices.employee,
        personId: a.people.employee.id,
        mode: "interactive",
        stopsToday: 1,
        signedIn: null,
        hardware: { windows: "10.0.19045", changedAt: null },
      });
      expect(before!.noticeAt).not.toBeNull();
      await query(
        "insert into public.device_hardware (entity_id, device_id, windows, memory_mb, seen_from) values ($1, $2, 'Windows 11 Pro', 8192, now() + interval '1 minute')",
        [a.id, a.devices.employee],
      );
      const { hardware } = (await oneFor(query, a.people.admin, "DEV-001"))!;
      expect(hardware).toMatchObject({ windows: "Windows 11 Pro", memoryMb: 8192 });
      // Nothing but the Windows version was known before, so that isn't a change.
      expect(hardware!.changedAt).toBeNull();
      await query(
        "insert into public.device_hardware (entity_id, device_id, windows, memory_mb, seen_from) values ($1, $2, 'Windows 11 Pro', 16384, now() + interval '2 minutes')",
        [a.id, a.devices.employee],
      );
      expect((await oneFor(query, a.people.admin, "DEV-001"))!.hardware!.changedAt).not.toBeNull();
    });
  });

  it("forgets the notice of the person who had the device before", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.devices set person_id = $2 where id = $1", [a.devices.employee, a.people.auditor.id]);
      expect((await oneFor(query, a.people.admin, "DEV-001"))!.noticeAt).toBeNull();
    });
  });

  it("keeps the notice with the Windows account it was confirmed in, whoever is matched to it later", async () => {
    await withCustomer(async (query, a) => {
      await multiUser(query, a.devices.stores);
      const [one, two] = [
        await account(query, a, a.devices.stores, "one"),
        await account(query, a, a.devices.stores, "two"),
      ];
      const upload = await as(
        query,
        null,
        async () =>
          (
            await query<{ reply: { refused: string[] } }>(
              `select public.device_upload_batch(device_key => $1, batch_id => gen_random_uuid(), events => '[]',
                 notices => jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'account', $2::text, 'version', 1,
                   'at', now()))) as reply`,
              [keyOf(orgA, "stores"), printOf("one")],
            )
          )[0]!.reply,
      );
      expect(upload.refused).toEqual([]);
      const confirmed = async () =>
        Object.fromEntries(
          (await oneFor(query, a.people.admin, "DEV-002"))!.accounts.map(({ name, noticeAt }) => [
            name,
            noticeAt !== null,
          ]),
        );
      const match = (id: string, person: Person) =>
        query("update public.device_accounts set person_id = $2 where id = $1", [id, person.id]);
      expect(await confirmed()).toEqual({ one: true, two: false });
      await match(one, a.people.employee);
      await match(two, a.people.outsider);
      expect(await confirmed()).toEqual({ one: true, two: false });
      // Someone else confirmed what this person was never shown.
      await query("update public.notice_confirmations set person_id = $2 where account_id = $1", [
        one,
        a.people.employee.id,
      ]);
      await match(one, a.people.auditor);
      expect(await confirmed()).toEqual({ one: false, two: false });
    });
  });

  it("names each account's person, mode and notice, and which one is in use", async () => {
    await withCustomer(async (query, a) => {
      await multiUser(query, a.devices.employee);
      const known = await account(query, a, a.devices.employee, "work", a.people.employee);
      await query("update public.devices set signed_in_account_id = $2 where id = $1", [a.devices.employee, known]);
      const device = (await oneFor(query, a.people.admin, "DEV-001"))!;
      expect(device.signedIn).toBe("work");
      expect(device.noticeAt).toBeNull();
      const [unmatched, matched] = ["TEST-01\\employee", "work"].map((name) =>
        device.accounts.find((one) => one.name === name),
      );
      expect(unmatched).toMatchObject({ person: null, mode: null, inUse: false, noticeAt: null });
      expect(matched).toMatchObject({ person: "employee Test", mode: "interactive", monitored: true, inUse: true });
    });
  });

  it("gives nothing for a device that the reader may not see, and names nobody they don't see", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      await query("update public.devices set windows_name = 'THEIRS' where id = $1", [b.devices.employee]);
      expect((await oneFor(query, a.people.admin, "DEV-001"))!.windowsName).toBe("TEST-01");
      expect(await oneFor(query, a.people.admin, "DEV-999")).toBeNull();
      await multiUser(query, a.devices.stores);
      await account(query, a, a.devices.stores, "mine", a.people.employee);
      const other = await account(query, a, a.devices.stores, "hidden", a.people.outsider);
      await query("update public.devices set signed_in_account_id = $2 where id = $1", [a.devices.stores, other]);
      expect((await oneFor(query, a.people.lead, "DEV-002"))!.signedIn).toBeNull();
      await query("update public.devices set person_id = $2 where id = $1", [a.devices.employee, a.people.outsider.id]);
      expect(await oneFor(query, a.people.lead, "DEV-001")).toBeNull();
    });
  });
});

describe("who may ask", () => {
  it("an Employee gets a refusal, and only those who set devices up get the choices", async () => {
    await withCustomer(async (query, a) => {
      for (const call of ["public.devices_page()", "public.device_page('DEV-001', now())", "public.device_choices()"])
        expect(await as(query, a.people.employee.signIn, () => refusal(query, `select ${call}`)), call).toContain(
          "forbidden",
        );
      expect(
        await as(query, a.people.manager.signIn, () => refusal(query, "select public.device_choices()")),
      ).toContain("forbidden");
    });
  });

  it("the choices are the company's people who are still here and its areas in use", async () => {
    await trial(pool, async (query) => {
      const { a } = await createTwoCustomers(query);
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.outsider.id]);
      await query("update public.users set is_monitored = false where id = $1", [a.people.auditor.id]);
      await query("update public.areas set is_active = false where entity_id = $1 and name = 'Sales'", [a.id]);
      const { people, areas } = await as(
        query,
        a.people.admin.signIn,
        async () =>
          (await query<{ choices: { people: Row[]; areas: Row[] } }>("select public.device_choices() as choices"))[0]!
            .choices,
      );
      expect(people.map(({ name }) => name)).toEqual(
        ["admin", "auditor", "employee", "lead", "manager", "owner"].map((name) => `${name} Test`),
      );
      expect(people.filter(({ monitored }) => !monitored)).toHaveLength(1);
      expect(areas.map(({ name }) => name)).toEqual(["Head › Stores"]);
    });
  });
});
