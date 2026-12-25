import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, hash, type Query, type Row } from "./client";
import { account, forSeveral, inScope, orgA, withDevicesOn } from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import { codeOf, createCustomer, keyOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) => withDevicesOn(pool, work);

/** What the program sends of the device's serial numbers. The numbers themselves never leave the device. */
const identity = (box: string, parts = ["system", "board", "serial", "network"]) =>
  Object.fromEntries(parts.map((part) => [part, hash(`${part} of ${box}`)]));
const uuid = "4C4C4544-0042-3510-8054-B7C04F4D3233";
const tower = { windows: "Windows 11 Pro", make: "Dell", model: "OptiPlex 7010", memoryMb: 16384 };
const tell = (query: Query, key: string, hardware: Row) =>
  as(query, null, () =>
    query("select public.device_upload_batch(device_key => $1, batch_id => $2, events => '[]', hardware => $3)", [
      key,
      randomUUID(),
      JSON.stringify(hardware),
    ]),
  );
const tellOf = (query: Query, device: string, box: string | null, more: Row = {}, org = orgA) =>
  tell(query, keyOf(org, device), { ...tower, ...(box && { identity: identity(box) }), ...more });

type Page = Row & {
  deviceNumber: string | null;
  hardware: Row | null;
  isNow: string | null;
  installedAgain: boolean;
  maybe: string | null;
};
const pageOf = (query: Query, person: Person, number: string) =>
  asked<Page | null>(query, person, "public.device_page($1, now())", [number]);
const idOf = async (query: Query, a: Customer, number: string) =>
  (await pageOf(query, a.people.admin, number))!.deviceNumber;

/** What is kept of its parts. */
const partsOf = async (query: Query, device: string) => {
  const [row] = await query<{ parts: (string | null)[] }>(
    "select d.parts from app.machines d join public.devices p on p.machine_id = d.id where p.id = $1",
    [device],
  );
  return row!.parts;
};

/** DayDesk is installed on a device. Nobody has set it up yet. */
async function install(query: Query, name: string, parts: Row | null = null, org = orgA) {
  const [joined] = await as(query, null, () =>
    query<{ reply: { device_key: string } }>(
      "select public.device_enrol($1, $2, $3, 'Windows 11 Pro', '0.1.12', $4) as reply",
      [randomUUID(), codeOf(org), name, parts && JSON.stringify(parts)],
    ),
  );
  const key = joined!.reply.device_key;
  const [device] = await query<{ id: string; number: string }>(
    `select p.id, p.number from public.devices p join public.device_keys k on k.device_id = p.id
     where k.key_hash = app.fingerprint($1)`,
    [key],
  );
  return { ...device!, key };
}
/** The same, set up for the front desk. */
async function join(query: Query, a: Customer, name: string, parts: Row | null = null) {
  const device = await install(query, name, parts);
  await query(
    `update public.devices set seat_state = 'ok', device_use = 'shared', ownership = 'company', location_id = $2, area_id = $3
     where id = $1`,
    [device.id, a.locations.head, a.areas.stores],
  );
  return device;
}
const checkIn = (query: Query, key: string) =>
  as(query, null, () =>
    query(
      "select public.device_check_in(device_key => $1, settings_version => null, program_version => '0.1.12', device_clock => now())",
      [key],
    ),
  );
const numberOf = async (query: Query, device: string) =>
  (await query<{ number: string }>("select number from public.devices where id = $1", [device]))[0]!.number;
const same = (query: Query, person: Person, device: string, answer: boolean | null) =>
  asked(query, person, "public.device_is_same($1, $2)", [device, answer]);
const listed = async (query: Query, person: Person) =>
  (await asked<{ places: { devices: Page[] }[] }>(query, person, "public.devices_page()")).places.flatMap(
    ({ devices }) => devices,
  );
const seen = (query: Query, device: string, ago = "0 minutes") =>
  query("update public.devices set last_seen_at = clock_timestamp() - $2::interval where id = $1", [device, ago]);
const remove = (query: Query, device: string) =>
  query("select app.retire_device(p) from public.devices p where p.id = $1", [device]);
/** All of this happens in one transaction, where time stands still. So a device joined some time ago. */
const joinedAgo = async (query: Query, device: string, ago: string) => {
  await query("update public.devices set created_at = now() - $2::interval where id = $1", [device, ago]);
  await query("update app.former_device_numbers set until_at = now() - $2::interval where device_id = $1", [
    device,
    ago,
  ]);
};

describe("the device ID of a device", () => {
  it("is 16 digits, given once with the first news of its hardware, and stays", async () => {
    await withDevices(async (query, a) => {
      expect(await idOf(query, a, "DEV-001")).toBeNull();
      await tellOf(query, "employee", null);
      const first = await idOf(query, a, "DEV-001");
      expect(first).toMatch(/^[1-9]\d{15}$/);
      await tellOf(query, "employee", null, { memoryMb: 32768 });
      // A newer version of the program tells more, and the device is still the same.
      await tellOf(query, "employee", "box 1");
      await tellOf(query, "employee", "box 1", { model: "OptiPlex 7020" });
      expect(await idOf(query, a, "DEV-001")).toBe(first);
      await tellOf(query, "stores", "box 2");
      expect(await idOf(query, a, "DEV-002")).not.toBe(first);
      expect(await idOf(query, a, "DEV-003")).toBeNull();
    });
  });

  it("comes back when the same device is connected again, after a removal and without one", async () => {
    await withDevices(async (query, a) => {
      await joinedAgo(query, a.devices.stores, "3 days");
      await tellOf(query, "stores", "box 2");
      const first = await idOf(query, a, "DEV-002");
      await remove(query, a.devices.stores);
      const again = await join(query, a, "FRONT-DESK");
      expect(again.number).toBe("DEV-004");
      await tell(query, again.key, { ...tower, identity: identity("box 2") });
      expect(await numberOf(query, again.id)).toBe("DEV-002");
      expect(await idOf(query, a, "DEV-002")).toBe(first);
      // Windows was put on it afresh, and nobody removed DayDesk before.
      await joinedAgo(query, again.id, "2 days");
      await seen(query, again.id, "1 day");
      const third = await join(query, a, "DESKTOP-NEW");
      await tell(query, third.key, { ...tower, identity: identity("box 2") });
      expect(await numberOf(query, third.id)).toBe("DEV-002");
      expect(await idOf(query, a, "DEV-002")).toBe(first);
      const [{ detail }] = (await query(
        "select detail from public.audit_log where target_id = $1 and action = 'Device recognised'",
        [third.id],
      )) as [{ detail: string }];
      expect(detail).toBe("DEV-002 is the device that was DEV-002-OLD, DEV-002-OLD2");
    });
  });

  it("comes back at the install, before anyone sets the device up, and there is one device with one history", async () => {
    // Someone works on a device for three years and leaves. Windows is put on it afresh, and someone else gets it.
    await withDevices(async (query, a) => {
      const { admin, employee, outsider } = a.people;
      const device = a.devices.employee;
      await query("delete from public.device_assignments where device_id = $1", [device]);
      await query(
        `insert into public.device_assignments (entity_id, device_id, device_use, ownership, person_id, location_id, area_id, starts_at)
         select entity_id, id, device_use, ownership, person_id, location_id, area_id, now() - interval '3 years'
         from public.devices where id = $1`,
        [device],
      );
      await joinedAgo(query, device, "3 years");
      await tellOf(query, "employee", "box 1", { form: "laptop" });
      const first = await idOf(query, a, "DEV-001");
      await seen(query, device, "9 days");
      const before = (await listed(query, admin)).length;

      const again = await install(query, "LAPTOP-NEW", identity("box 1"));
      expect(again.number).toBe("DEV-001");
      expect(await pageOf(query, admin, "DEV-001")).toMatchObject({ deviceNumber: first, isNow: null, maybe: null });
      const numbers = (await listed(query, admin)).map(({ number }) => number);
      expect(numbers).toContain("DEV-001");
      expect(numbers).not.toContain("DEV-001-OLD");
      expect(numbers).toHaveLength(before);
      expect(await pageOf(query, admin, "DEV-001-OLD")).toMatchObject({
        ...{ deviceNumber: first, isNow: "DEV-001", installedAgain: true, keyCancelled: false },
      });

      await asked(query, admin, "public.device_assign($1, 'personal', 'company', $2, null, null)", [
        again.id,
        outsider.id,
      ]);
      await tell(query, again.key, { ...tower, form: "laptop", identity: identity("box 1") });
      expect(await idOf(query, a, "DEV-001")).toBe(first);
      type Spell = Row & { person: string; from: string; to: string | null };
      const { people } = await asked<{ people: Spell[] }>(query, admin, "public.device_history('DEV-001')");
      expect(people.map(({ person, device, to }) => [person, device, to === null])).toEqual([
        ["outsider Test", "DEV-001", true],
        ["employee Test", "DEV-001-OLD", false],
      ]);
      const days = (moment: string) => Math.round((Date.now() - Date.parse(moment)) / 86_400_000);
      expect(days(people[1]!.from)).toBeGreaterThan(1090);
      // Until it was last in contact, not until the day of the new install.
      expect(days(people[1]!.to!)).toBe(9);
      expect(days(people[0]!.from)).toBe(0);
      expect(employee.id).not.toBe(outsider.id);
    });
  });

  it("is a new one at the install when nothing is the same, and its codes aren't kept before the set-up", async () => {
    await withDevices(async (query, a) => {
      await tellOf(query, "stores", "box 2");
      const other = await install(query, "OTHER", identity("box 3"));
      expect(await pageOf(query, a.people.admin, other.number)).toMatchObject({
        ...{ deviceNumber: expect.stringMatching(/^\d{16}$/), maybe: null },
      });
      expect(await idOf(query, a, other.number)).not.toBe(await idOf(query, a, "DEV-002"));
      expect(await partsOf(query, other.id)).toEqual([null, null, null, null]);
      // A program that says nothing of itself waits for its set-up.
      const silent = await install(query, "SILENT");
      expect(await idOf(query, a, silent.number)).toBeNull();
    });
  });

  it("is an Admin's to say when one part is the same and another isn't, as after a new main board", async () => {
    await withDevices(async (query, a) => {
      const { admin, lead } = a.people;
      await joinedAgo(query, a.devices.stores, "3 days");
      await tellOf(query, "stores", "box 2");
      await seen(query, a.devices.stores, "2 days");
      const first = await idOf(query, a, "DEV-002");
      const board = { ...identity("box 9"), network: identity("box 2").network };
      const mended = await install(query, "MENDED", board);
      const made = (await pageOf(query, admin, mended.number))!;
      expect(made.maybe).toBe("DEV-002");
      expect(made.deviceNumber).not.toBe(first);
      // The earlier one stays as it is until someone answers.
      expect((await pageOf(query, admin, "DEV-002"))!.removedAt).toBeNull();

      expect(await refused(query, lead, "public.device_is_same($1, true)", [mended.id])).toContain("forbidden");
      expect(await refused(query, admin, "public.device_is_same($1, null)", [mended.id])).toContain("invalid");
      await same(query, admin, mended.id, true);
      // It has its number again. The one that it had for a while still leads to it.
      for (const number of ["DEV-002", mended.number])
        expect(await pageOf(query, admin, number)).toMatchObject({
          ...{ id: mended.id, number: "DEV-002", deviceNumber: first, maybe: null },
        });
      expect(await pageOf(query, admin, "DEV-002-OLD")).toMatchObject({ isNow: "DEV-002", installedAgain: true });
      expect(await query("select from app.machines where number = $1", [made.deviceNumber])).toEqual([]);
      expect(await refused(query, admin, "public.device_is_same($1, true)", [mended.id])).toContain("not_found");
    });
  });

  it("isn't asked about again once an Admin said that it is another device", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      await joinedAgo(query, a.devices.stores, "3 days");
      await tellOf(query, "stores", "box 2");
      await seen(query, a.devices.stores, "2 days");
      const board = { serial: identity("box 2").serial };
      const other = await join(query, a, "OTHER", board);
      expect((await pageOf(query, admin, other.number))!.maybe).toBe("DEV-002");
      const made = await idOf(query, a, other.number);
      await same(query, admin, other.id, false);
      await tell(query, other.key, { ...tower, identity: board });
      expect(await pageOf(query, admin, other.number)).toMatchObject({ maybe: null, deviceNumber: made });
      expect((await pageOf(query, admin, "DEV-002"))!.removedAt).toBeNull();
    });
  });

  it("is never another device's that is in contact, whatever its maker wrote into both", async () => {
    await withDevices(async (query, a) => {
      await joinedAgo(query, a.devices.stores, "3 days");
      await tellOf(query, "stores", "box 2");
      await seen(query, a.devices.stores);
      const twin = await join(query, a, "TWIN", identity("box 2"));
      await tell(query, twin.key, { ...tower, identity: identity("box 2") });
      const one = await idOf(query, a, "DEV-002");
      const page = (await pageOf(query, a.people.admin, twin.number))!;
      expect(page).toMatchObject({ deviceNumber: expect.stringMatching(/^\d{16}$/), maybe: null });
      expect(page.deviceNumber).not.toBe(one);
      await tellOf(query, "stores", "box 2", { memoryMb: 8192 });
      expect(await idOf(query, a, "DEV-002")).toBe(one);
      expect(await idOf(query, a, twin.number)).toBe(page.deviceNumber);
    });
  });

  it("goes back to the earlier device, with its set-up, when that one turns out to be on as well", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      await joinedAgo(query, a.devices.employee, "3 days");
      await tellOf(query, "employee", "box 1");
      const was = (await pageOf(query, admin, "DEV-001"))!;
      await seen(query, a.devices.employee, "2 days");
      const twin = await join(query, a, "TWIN", identity("box 1"));
      expect(await idOf(query, a, twin.number)).toBe(was.deviceNumber);
      expect((await pageOf(query, admin, "DEV-001-OLD"))!.removedAt).not.toBeNull();
      await checkIn(query, keyOf(orgA, "employee"));
      expect(await pageOf(query, admin, "DEV-001")).toMatchObject({
        ...{ deviceNumber: was.deviceNumber, removedAt: null, isNow: null, seat: "ok" },
        ...{ person: was.person, area: was.area, use: was.use, ownership: was.ownership },
      });
      await tell(query, twin.key, { ...tower, identity: identity("box 1") });
      const page = (await pageOf(query, admin, await numberOf(query, twin.id)))!;
      expect(page.maybe).toBeNull();
      expect(page.deviceNumber).toMatch(/^\d{16}$/);
      expect(page.deviceNumber).not.toBe(was.deviceNumber);
    });
  });

  it("comes back with its seat, and the later one waits, when there is no seat for both", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      await joinedAgo(query, a.devices.employee, "3 days");
      await tellOf(query, "employee", "box 1");
      await seen(query, a.devices.employee, "2 days");
      const twin = await install(query, "TWIN", identity("box 1"));
      await asked(query, admin, "public.device_assign($1, 'shared', 'company', null, $2, null)", [
        twin.id,
        a.areas.stores,
      ]);
      // Exactly as many as are in use now, with the later one.
      await query(
        `update public.subscriptions s set device_seats = (select count(*) from public.devices p
           where p.entity_id = s.entity_id and p.seat_state = 'ok') where s.entity_id = $1`,
        [a.id],
      );
      await checkIn(query, keyOf(orgA, "employee"));
      expect(await pageOf(query, admin, "DEV-001")).toMatchObject({ seat: "ok", person: "employee Test" });
      expect(await pageOf(query, admin, await numberOf(query, twin.id))).toMatchObject({
        ...{ seat: "waiting", use: "shared" },
      });
      const open = await query(
        "select person_id, starts_at <= now() - interval '1 day' as since from public.device_assignments where device_id = $1 and ends_at is null",
        [a.devices.employee],
      );
      // What it kept while it was out of contact is still that person's.
      expect(open).toEqual([{ person_id: a.people.employee.id, since: true }]);
    });
  });

  it("comes back with its private accounts, which the later one doesn't have", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await joinedAgo(query, a.devices.employee, "3 days");
      await tellOf(query, "employee", "box 1");
      await asked(query, admin, "public.device_assign($1, 'personal', 'company', $2, null, $3, 'selected')", [
        a.devices.employee,
        employee.id,
        ["asha.work"],
      ]);
      await seen(query, a.devices.employee, "2 days");
      await query("delete from public.device_assignments where device_id = $1 and ends_at is not null", [
        a.devices.employee,
      ]);
      await query("update public.device_assignments set starts_at = now() - interval '3 days' where device_id = $1", [
        a.devices.employee,
      ]);
      const twin = await install(query, "TWIN", identity("box 1"));
      expect(await pageOf(query, admin, await numberOf(query, twin.id))).toMatchObject({ onlySelected: false });
      await checkIn(query, keyOf(orgA, "employee"));
      expect(await pageOf(query, admin, "DEV-001")).toMatchObject({ ownership: "company", onlySelected: true });
    });
  });

  it("comes back and waits when only the other kind of seat is left, so that no third device stops", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      await joinedAgo(query, a.devices.employee, "3 days");
      await tellOf(query, "employee", "box 1");
      await seen(query, a.devices.employee, "2 days");
      const twin = await install(query, "TWIN", identity("box 1"));
      const third = await install(query, "THIRD");
      await asked(query, admin, "public.device_assign($1, 'personal', 'company', $2, null, null)", [
        third.id,
        a.people.lead.id,
      ]);
      await asked(query, admin, "public.device_assign($1, 'shared', 'company', null, $2, null)", [
        twin.id,
        a.areas.stores,
      ]);
      const count = (kind: string) =>
        `(select count(*) from public.devices p where p.entity_id = s.entity_id and p.seat_state = 'ok' and p.device_use ${kind})`;
      // Exactly as many of each kind as are in use now.
      const pay = (more: number) =>
        query(
          `update public.subscriptions s set device_seats = ${count("<> 'shared'")} + $2, shared_seats = ${count("= 'shared'")}
           where s.entity_id = $1`,
          [a.id, more],
        );
      await pay(0);
      const states = async () =>
        (
          await query<{ seat_state: string }>(
            "select seat_state from public.devices where id = any ($1) order by array_position($1, id)",
            [[a.devices.employee, twin.id, third.id]],
          )
        ).map(({ seat_state }) => seat_state);
      expect(await states()).toEqual(["unassigned", "ok", "ok"]);
      await checkIn(query, keyOf(orgA, "employee"));
      expect(await states()).toEqual(["waiting", "ok", "ok"]);
      expect(await pageOf(query, admin, "DEV-001")).toMatchObject({ person: "employee Test", use: "personal" });
      await pay(1);
      expect(await states()).toEqual(["ok", "ok", "ok"]);
    });
  });

  it("stays when only one part is read, or read differently", async () => {
    await withDevices(async (query, a) => {
      await tellOf(query, "stores", "box 2");
      const first = await idOf(query, a, "DEV-002");
      const kept = await partsOf(query, a.devices.stores);
      await tellOf(query, "stores", null, { identity: { network: hash("a new card") } });
      expect(await idOf(query, a, "DEV-002")).toBe(first);
      expect(await partsOf(query, a.devices.stores)).toEqual(kept);
      // With the others beside it, the new card is believed.
      await tellOf(query, "stores", null, { identity: { ...identity("box 2"), network: hash("a new card") } });
      expect(await idOf(query, a, "DEV-002")).toBe(first);
      const now = await partsOf(query, a.devices.stores);
      expect([now.slice(0, 3), now[3] === kept[3]]).toEqual([kept.slice(0, 3), false]);
    });
  });

  it("closes a removal that was asked for on the device before it was installed again", async () => {
    await withDevices(async (query, a) => {
      await joinedAgo(query, a.devices.stores, "3 days");
      await tellOf(query, "stores", "box 2");
      await seen(query, a.devices.stores, "2 days");
      const [asking] = await query<{ id: string }>(
        `insert into public.uninstall_requests (id, entity_id, sequence, device_id, typed_number, approver_id, state, approved_at)
         values (gen_random_uuid(), $1, 900, $2, '1', $3, 'approved', now()) returning id`,
        [a.id, a.devices.stores, a.people.admin.id],
      );
      await install(query, "AGAIN", identity("box 2"));
      expect(await query("select state from public.uninstall_requests where id = $1", [asking!.id])).toEqual([
        { state: "refused" },
      ]);
    });
  });

  it("is another one when the disk with DayDesk moves into another device", async () => {
    await withDevices(async (query, a) => {
      await tellOf(query, "stores", "box 2");
      const first = await idOf(query, a, "DEV-002");
      await tellOf(query, "stores", "box 9");
      expect(await idOf(query, a, "DEV-002")).not.toBe(first);
      await tellOf(query, "stores", "box 2");
      expect(await idOf(query, a, "DEV-002")).toBe(first);
    });
  });

  it("tells one company nothing about a device that another company had", async () => {
    await withTwoCustomers(pool)(async (query, a, b) => {
      const [first, second] = await Promise.all(
        [a, b].map(
          async ({ id }) => (await query("select org_id from public.entities where id = $1", [id]))[0]!.org_id,
        ),
      );
      await tellOf(query, "stores", "box 2", {}, first as string);
      await remove(query, a.devices.stores);
      await tellOf(query, "stores", "box 2", {}, second as string);
      const [mine, theirs] = [await idOf(query, a, "DEV-002"), await idOf(query, b, "DEV-002")];
      expect(mine).toMatch(/^\d{16}$/);
      expect(theirs).toMatch(/^\d{16}$/);
      expect(theirs).not.toBe(mine);
      // What is kept of the serial numbers can't be compared either.
      const [ours, others] = [await partsOf(query, a.devices.stores), await partsOf(query, b.devices.stores)];
      expect(ours).toHaveLength(4);
      for (const part of [...ours, ...Object.values(identity("box 2"))]) expect(others).not.toContain(part);
    });
  });

  it("knows nothing of the hardware of an employee's own device, which only keeps its number", async () => {
    await withDevices(async (query, a) => {
      await tellOf(query, "employee", "box 1", { form: "laptop", uuid });
      const number = await idOf(query, a, "DEV-001");
      const prints = () => partsOf(query, a.devices.employee);
      const nothing = [null, null, null, null];
      expect(await prints()).not.toEqual(nothing);
      await query("update public.devices set ownership = 'employee' where id = $1", [a.devices.employee]);
      expect(await prints()).toEqual(nothing);
      await tellOf(query, "employee", "box 1", { form: "laptop" });
      expect(await prints()).toEqual(nothing);
      const page = (await pageOf(query, a.people.admin, "DEV-001"))!;
      const { form, make, uuid: kept } = page.hardware!;
      expect([page.deviceNumber, form, make, kept]).toEqual([number, null, null, null]);
      expect(
        await query("select from public.device_hardware where device_id = $1 and uuid is not null", [
          a.devices.employee,
        ]),
      ).toEqual([]);
    });
  });

  it("isn't stopped by an identity that makes no sense", async () => {
    await withDevices(async (query, a) => {
      for (const nonsense of ["x", [], null, 7, { system: "PF3XYZ12", board: 5, serial: null }]) {
        await tellOf(query, "stores", null, { identity: nonsense });
        expect(await partsOf(query, a.devices.stores)).toEqual([null, null, null, null]);
      }
      expect(await idOf(query, a, "DEV-002")).toMatch(/^\d{16}$/);
    });
  });

  it("is shown on the device's own page alone, and the search finds the device by it", async () => {
    await withDevices(async (query, a) => {
      await tellOf(query, "stores", "box 2", { form: "desktop", uuid });
      const { admin } = a.people;
      const number = (await idOf(query, a, "DEV-002"))!;
      const report = await asked<{ rows: Row[] }>(query, admin, "public.report_run('devices', '{}')");
      expect(report.rows.find(({ device }) => device === "DEV-002")).toMatchObject({ form: "desktop" });
      const elsewhere = [
        report,
        await listed(query, admin),
        await asked(query, admin, "public.network_log()"),
        await asked(query, admin, "public.device_history('DEV-002')"),
        await asked(query, admin, "public.search_all('DEV-002')"),
      ];
      expect(JSON.stringify(elsewhere)).toContain("DEV-002");
      expect(JSON.stringify(elsewhere)).not.toContain(number);
      expect(JSON.stringify(elsewhere)).not.toContain(uuid);
      const grouped = number.replace(/(\d{4})(?=\d)/g, "$1 ");
      for (const words of [number, grouped, number.slice(-6)])
        expect(await asked(query, admin, "public.search_all($1)", [words]), words).toMatchObject({
          devices: { listed: [{ number: "DEV-002" }] },
        });
      expect(await asked(query, admin, "public.search_all($1)", [number.slice(2, 10)])).toMatchObject({
        devices: { found: 0 },
      });
    });
  });
});

it("the search finds a device by its number of before 25 December 2026, whole or in part", async () => {
  await withDevices(async (query, a) => {
    for (const words of ["PC-002", "pc-002", "PC-00", "DEV-002", "dev-00"]) {
      const { devices } = await asked<{ devices: { listed: Row[] } }>(query, a.people.admin, "public.search_all($1)", [
        words,
      ]);
      expect(
        devices.listed.map(({ number }) => number),
        words,
      ).toContain("DEV-002");
    }
  });
});

it("nothing of its parts is kept when an Admin says that an employee's own device was the company's before", async () => {
  await withDevices(async (query, a) => {
    const { admin, employee } = a.people;
    await joinedAgo(query, a.devices.stores, "3 days");
    await tellOf(query, "stores", "box 2", { form: "laptop", uuid });
    await seen(query, a.devices.stores, "2 days");
    const sold = await install(query, "SOLD", { serial: identity("box 2").serial });
    await asked(query, admin, "public.device_assign($1, 'personal', 'employee', $2, null, array['asha'])", [
      ...[sold.id, employee.id],
    ]);
    await same(query, admin, sold.id, true);
    expect(await partsOf(query, sold.id)).toEqual([null, null, null, null]);
    expect(
      await query("select from public.device_hardware where device_id = any ($1) and num_nonnulls(uuid, form) > 0", [
        [sold.id, a.devices.stores],
      ]),
    ).toEqual([]);
  });
});

it("One device says that the notice is confirmed only for the text that the device shows now", async () => {
  await withDevices(async (query, a) => {
    const confirmed = async () => (await pageOf(query, a.people.admin, "DEV-001"))!.noticeAt;
    const confirm = (version: number) =>
      query(
        `insert into public.notice_confirmations (entity_id, device_id, id, person_id, account_name, notice_version, confirmed_at)
         values ($1, $2, gen_random_uuid(), $3, 'asha', $4, now())`,
        [a.id, a.devices.employee, a.people.employee.id, version],
      );
    await query("delete from public.notice_confirmations where device_id = $1", [a.devices.employee]);
    await query("update public.devices set program_version = '0.1.11' where id = $1", [a.devices.employee]);
    await confirm(1);
    expect(await confirmed()).not.toBeNull();
    await query("update public.devices set program_version = '0.1.12' where id = $1", [a.devices.employee]);
    expect(await confirmed()).toBeNull();
    await confirm(2);
    expect(await confirmed()).not.toBeNull();
  });
});

describe("the UUID of a device", () => {
  it("is kept as its maker gave it, without looking like a change, and not when it was never filled in", async () => {
    await withDevices(async (query, a) => {
      await query("delete from public.device_hardware where device_id = $1", [a.devices.stores]);
      const hardware = async () => (await pageOf(query, a.people.admin, "DEV-002"))!.hardware!;
      await tellOf(query, "stores", null);
      expect((await hardware()).uuid).toBeNull();
      await tellOf(query, "stores", null, { uuid: uuid.toLowerCase() });
      expect(await hardware()).toMatchObject({ uuid, changedAt: null });
      for (const filler of [
        "00000000-0000-0000-0000-000000000000",
        "FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF",
        "none",
        7,
      ]) {
        await query("delete from public.device_hardware where device_id = $1", [a.devices.stores]);
        await tellOf(query, "stores", null, { uuid: filler });
        expect((await hardware()).uuid, String(filler)).toBeNull();
      }
    });
  });
});

describe("the type of a device", () => {
  it("is kept when the device tells it, without looking like a change of its hardware", async () => {
    await withDevices(async (query, a) => {
      await query("delete from public.device_hardware where device_id = $1", [a.devices.stores]);
      const hardware = async () => (await pageOf(query, a.people.admin, "DEV-002"))!.hardware!;
      await tellOf(query, "stores", null);
      expect((await hardware()).form).toBeNull();
      await tellOf(query, "stores", null, { form: "all_in_one" });
      expect(await hardware()).toMatchObject({ form: "all_in_one", changedAt: null });
      // Once it can't say it, or says nonsense, it is still what it was.
      await tellOf(query, "stores", null, { form: "spaceship" });
      expect(await hardware()).toMatchObject({ form: "all_in_one", changedAt: null });
      await tellOf(query, "stores", null, { form: "spaceship", model: "Another" });
      expect((await hardware()).form).toBeNull();
    });
  });
});

describe("the history of a device", () => {
  type Spell = Row & { person: string | null; device: string; to: string | null; active: number };
  type History = { joins: Row[]; people: Spell[]; more: boolean; since: string; counted_from: string | null };
  const history = (query: Query, person: Person, number: string) =>
    asked<History | null>(query, person, "public.device_history($1)", [number]);
  const began = Date.now();
  const hoursAgo = (hours: number) => new Date(began - hours * 3_600_000).toISOString();
  /** Who had the device, from and to how many hours ago. */
  const had = (query: Query, a: Customer, device: string, person: Person | null, from: number, to: number | null) =>
    query(
      `insert into public.device_assignments (entity_id, device_id, device_use, ownership, person_id, location_id, area_id, starts_at, ends_at)
       values ($1, $2, $3, 'company', $4, $5, $6, $7, $8)`,
      [
        ...[a.id, device, person ? "personal" : "shared", person?.id ?? null, a.locations.head, a.areas.stores],
        hoursAgo(from),
        to === null ? null : hoursAgo(to),
      ],
    );
  const worked = (query: Query, a: Customer, device: string, person: Person | null, ago: number, minutes: number) =>
    query(
      `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state)
       select $1, $2, $3, $4, $5, date_trunc('minute', $6::timestamptz) + n * interval '1 minute',
         case when n % 5 = 4 then 'idle' else 'active' end from generate_series(0, $7::int - 1) n`,
      [a.id, device, person?.id ?? null, a.locations.head, a.areas.stores, hoursAgo(ago), minutes],
    );

  it("names who had it, from when to when, how long they worked on it and when last", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee, outsider } = a.people;
      await query("delete from public.activity_minutes where device_id = $1", [a.devices.employee]);
      await query("delete from public.device_assignments where device_id = $1", [a.devices.employee]);
      await had(query, a, a.devices.employee, outsider, 90, 60);
      await had(query, a, a.devices.employee, null, 60, 50);
      // Moved to another Area in between, which makes no second line.
      await had(query, a, a.devices.employee, employee, 50, 20);
      await had(query, a, a.devices.employee, employee, 20, null);
      await worked(query, a, a.devices.employee, outsider, 80, 10);
      await worked(query, a, a.devices.employee, employee, 30, 15);
      await worked(query, a, a.devices.employee, employee, 3, 5);
      const { people, joins, more, counted_from } = (await history(query, admin, "DEV-001"))!;
      expect(more).toBe(false);
      expect(people).toMatchObject([
        { person: "employee Test", kind: "person", device: "DEV-001", to: null, active: 16 },
        { person: null, kind: "shared", active: 0, last: null },
        { person: "outsider Test", active: 8 },
      ]);
      expect(Date.parse(people[0]!.from as string)).toBeCloseTo(Date.parse(hoursAgo(50)), -5);
      expect(Date.parse(people[2]!.to as string)).toBeCloseTo(Date.parse(hoursAgo(60)), -5);
      expect(Date.parse(people[0]!.last as string)).toBeGreaterThan(Date.parse(hoursAgo(3)));
      expect(Math.abs(Date.parse(counted_from!) - Date.parse(hoursAgo(80)))).toBeLessThan(90_000);
      expect(joins).toMatchObject([{ device: "DEV-001", name: "TEST-01", removed_at: null }]);
    });
  });

  it("names each Windows account's person on a multi-user device", async () => {
    await withDevices(async (query, a) => {
      await forSeveral(query, a);
      await account(query, a, a.devices.stores, "asha", a.people.employee);
      const { people } = (await history(query, a.people.admin, "DEV-002"))!;
      expect(people).toMatchObject([{ kind: "account", account: "asha", person: "employee Test", to: null }]);
    });
  });

  it("goes back to when the same device joined before", async () => {
    await withDevices(async (query, a) => {
      await joinedAgo(query, a.devices.employee, "40 days");
      await tellOf(query, "employee", "box 1");
      await remove(query, a.devices.employee);
      const again = await join(query, a, "FRONT-DESK");
      await tell(query, again.key, { ...tower, identity: identity("box 1") });
      const { joins, people, since } = (await history(query, a.people.admin, again.number))!;
      expect(joins).toMatchObject([
        { device: "DEV-001", name: "FRONT-DESK", removed_at: null },
        { device: "DEV-001-OLD", name: "TEST-01", removed_at: expect.any(String) },
      ]);
      expect(people.map(({ device, person }) => [device, person])).toEqual([
        ["DEV-001", null],
        ["DEV-001-OLD", "employee Test"],
      ]);
      expect(since).toBe(joins[1]!.joined_at);
    });
  });

  it("names nobody whom the reader doesn't see, and says nothing about a device they don't see", async () => {
    await withDevices(async (query, a) => {
      const { lead, manager, employee, outsider } = a.people;
      await query("delete from public.device_assignments where device_id = $1", [a.devices.employee]);
      await had(query, a, a.devices.employee, outsider, 90, 60);
      await had(query, a, a.devices.employee, employee, 60, null);
      await joinedAgo(query, a.devices.employee, "10 days");
      const { people } = (await history(query, lead, "DEV-001"))!;
      expect(people.map(({ person }) => person)).toEqual(["employee Test"]);
      expect(await history(query, lead, "DEV-002")).toBeNull();
      await inScope(query, a, lead, a.areas.stores);
      expect((await history(query, lead, "DEV-002"))!.people).toMatchObject([{ kind: "shared" }]);
      expect(await refused(query, employee, "public.device_history('DEV-001')")).toContain("forbidden");
      expect(await history(query, manager, "DEV-404")).toBeNull();
    });
  });

  it("opens quickly for a device of three years", async () => {
    await withDevices(async (query, a) => {
      await query("select app.make_slices((now() - interval '37 months')::date, now()::date)");
      await query("set local session_replication_role = replica");
      await query("delete from public.device_assignments where device_id = $1", [a.devices.employee]);
      await had(query, a, a.devices.employee, a.people.employee, 3 * 365 * 24, null);
      await query("delete from public.activity_minutes where device_id = $1", [a.devices.employee]);
      await query(
        `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state)
         select $1, $2, $3, $4, $5, date_trunc('day', now()) - day * interval '1 day' + n * interval '1 minute', 'active'
         from generate_series(1, 1050) day, generate_series(1, 300) n`,
        [a.id, a.devices.employee, a.people.employee.id, a.locations.head, a.areas.stores],
      );
      await query("set local session_replication_role = origin");
      await query("analyze public.activity_minutes");
      const start = performance.now();
      const { people } = (await history(query, a.people.admin, "DEV-001"))!;
      expect(performance.now() - start).toBeLessThan(600);
      expect(people).toMatchObject([{ active: 315_000 }]);
    });
  }, 60_000);
});

it("the notice names the new code only to a program that sends it", async () => {
  await withDevices(async (query, a) => {
    const version = async (program: string) => {
      await query("update public.devices set program_version = $2 where id = $1", [a.devices.stores, program]);
      const [row] = await query<{ told: { noticeVersion: number } }>(
        "select app.device_settings(p) as told from public.devices p where p.id = $1",
        [a.devices.stores],
      );
      return row!.told.noticeVersion;
    };
    expect([await version("0.1.11"), await version("0.1.12"), await version("0.2.0"), await version("odd")]).toEqual([
      1, 2, 2, 1,
    ]);
  });
});

it("a program that has just updated itself hears of the new notice at its first check-in", async () => {
  await withDevices(async (query) => {
    const told = async (program: string) => {
      const [row] = await as(query, null, () =>
        query<{ reply: { settings: { noticeVersion: number } } }>(
          "select public.device_check_in(device_key => $1, settings_version => null, program_version => $2, device_clock => now()) as reply",
          [keyOf(orgA, "stores"), program],
        ),
      );
      return row!.reply.settings.noticeVersion;
    };
    expect([await told("0.1.11"), await told("0.1.12"), await told("0.1.12")]).toEqual([1, 2, 2]);
  });
});

it("a customer that leaves takes its device IDs along", async () => {
  await withTwoCustomers(pool)(async (query, a, b) => {
    const c = await createCustomer(query, "Customer C", "5550001112");
    await tellOf(query, "stores", "box 2", {}, "5550001112");
    expect(await query("select from app.machines where entity_id = $1", [c.id])).toHaveLength(1);
    expect(a.id).not.toBe(b.id);
    await query("update public.entities set status = 'cancelled' where id = $1", [c.id]);
    await query("update public.entities set cancelled_at = now() - interval '91 days' where id = $1", [c.id]);
    await query("select app.delete_customer_data($1)", [c.id]);
    expect(await query("select from app.machines where entity_id = $1", [c.id])).toEqual([]);
  });
});

/** What the database says to someone who changes rows by hand, also from inside Supabase. */
const refusal = async (query: Query, text: string, values: unknown[]) => {
  await query("savepoint before");
  const said = await query(text, values).then(
    () => "done",
    (problem: Error & { detail?: string }) => `${problem.message}: ${problem.detail}`,
  );
  await query("rollback to savepoint before");
  return said;
};

describe("the lock on the device ID", () => {
  it("it can't be changed, and other changes go on", async () => {
    await withDevices(async (query, a) => {
      await tellOf(query, "stores", "box 1");
      const [device] = await query<Row & { machine_id: string }>(
        "select machine_id from public.devices where entity_id = $1 and number = 'DEV-002'",
        [a.id],
      );
      for (const change of ["number = '4000300020001000'", "entity_id = gen_random_uuid()"])
        expect(
          await refusal(query, `update app.machines set ${change} where id = $1`, [device!.machine_id]),
          change,
        ).toContain("never changes");
      await query("update app.machines set updated_at = now() where id = $1", [device!.machine_id]);
    });
  });

  it("it isn't used again after a deletion, by any customer", async () => {
    await withTwoCustomers(pool)(async (query, a, b) => {
      const [machine] = await query<{ id: string; number: string }>("select id, number from app.new_machine($1)", [
        a.id,
      ]);
      await query("delete from app.machines where id = $1", [machine!.id]);
      const again = "insert into app.machines (entity_id, number) values ($1, $2)";
      for (const { id } of [a, b]) expect(await refusal(query, again, [id, machine!.number])).toContain("used before");
    });
  });
});
