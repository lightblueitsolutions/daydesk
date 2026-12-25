import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, hash, type Query, type Row } from "./client";
import { orgA, withDevicesOn } from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import { codeOf, keyOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) => withDevicesOn(pool, work);

const renumber = (query: Query, person: Person, device: string, number: string | null) =>
  asked<string>(query, person, "public.device_describe($1, $2, null, null)", [device, number]);
const refusedNumber = (query: Query, person: Person, device: string, number: string | null) =>
  refused(query, person, "public.device_describe($1, $2, null, null)", [device, number]);
type Page = Row & { id: string; number: string };
const pageOf = (query: Query, person: Person, number: string) =>
  asked<Page | null>(query, person, "public.device_page($1, now())", [number]);
/** Whose page opens at this number. */
const opens = async (query: Query, person: Person, number: string) => (await pageOf(query, person, number))?.id;
const numberOf = async (query: Query, device: string) =>
  (await query<Page>("select number from public.devices where id = $1", [device]))[0]!.number;
const end = (query: Query, device: string) =>
  query("select app.retire_device(p) from public.devices p where p.id = $1", [device]);

const identity = (box: string) =>
  Object.fromEntries(["system", "board", "serial", "network"].map((part) => [part, hash(`${part} of ${box}`)]));
const tell = (query: Query, key: string, box: string) =>
  as(query, null, () =>
    query("select public.device_upload_batch(device_key => $1, batch_id => $2, events => '[]', hardware => $3)", [
      key,
      randomUUID(),
      JSON.stringify({ windows: "Windows 11 Pro", identity: identity(box) }),
    ]),
  );
/** DayDesk is installed on a device. */
async function install(query: Query, box: string | Record<string, string> | null = null) {
  const [joined] = await as(query, null, () =>
    query<{ reply: { device_key: string } }>(
      "select public.device_enrol($1, $2, 'NEW-ONE', 'Windows 11 Pro', '0.1.17', $3) as reply",
      [randomUUID(), codeOf(orgA), box && JSON.stringify(typeof box === "string" ? identity(box) : box)],
    ),
  );
  const key = joined!.reply.device_key;
  const [device] = await query<Page>(
    `select p.id, p.number from public.devices p join public.device_keys k on k.device_id = p.id
     where k.key_hash = app.fingerprint($1)`,
    [key],
  );
  return { id: device!.id, number: device!.number, key };
}

describe("a company's own number for a device", () => {
  it("is on every page from then on, and its earlier numbers still find it", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const { stores } = a.devices;
      expect(await renumber(query, admin, stores, " front-1 ")).toBe("FRONT-1");
      await renumber(query, admin, stores, "FRONT-2");
      for (const typed of ["FRONT-2", "front-2", "FRONT-1", "DEV-002", "PC-002"])
        expect(await pageOf(query, admin, typed), typed).toMatchObject({ id: stores, number: "FRONT-2" });
      expect(await pageOf(query, admin, "DEV-900")).toBeNull();
      for (const words of ["front-2", "dev-002", "pc-002"]) {
        const found = await asked<{ devices: { listed: Row[] } }>(query, admin, "public.search_all($1)", [words]);
        expect(found.devices.listed, words).toMatchObject([{ number: "FRONT-2" }]);
      }
      expect(await asked(query, admin, "public.device_history('DEV-002')")).not.toBeNull();
      expect(await asked(query, admin, "public.device_logs('DEV-002')")).not.toBeNull();
      expect(await asked(query, admin, "public.network_log(device_number => 'DEV-002')")).not.toBeNull();
      const report = await asked<{ rows: Row[] }>(query, admin, "public.report_run('devices', '{}')");
      expect(report.rows.map(({ device }) => device)).toContain("FRONT-2");
    });
  });

  it("can close a gap, one device after the other, and a new device follows them", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const rows = await query<Page>("select id, number from public.devices where entity_id = $1 order by sequence", [
        a.id,
      ]);
      const [, second, ...later] = rows;
      const records = await query("select count(*) from public.device_assignments where device_id = $1", [second!.id]);
      await end(query, second!.id);
      for (const [place, { id }] of later.entries())
        await renumber(query, admin, id, `DEV-${String(place + 2).padStart(3, "0")}`);
      expect(await numberOf(query, second!.id)).toBe("DEV-002-OLD");
      expect(await opens(query, admin, "DEV-002-OLD")).toBe(second!.id);
      expect(await opens(query, admin, "DEV-002")).toBe(later[0]!.id);
      // The last one's earlier number is free, and still leads to it until somebody else has it.
      const last = later.at(-1)!;
      expect(await opens(query, admin, last.number)).toBe(last.id);
      expect(await query("select count(*) from public.device_assignments where device_id = $1", [second!.id])).toEqual(
        records,
      );
      const added = await install(query);
      expect(added.number).toBe(last.number);
      expect(await opens(query, admin, last.number)).toBe(added.id);
      // An address from before 25 December 2026 means the device that had joined in that turn.
      expect(await opens(query, admin, "PC-003")).toBe(later[0]!.id);
    });
  });

  it("belongs to one device in use, also when two are renamed to it", async () => {
    await withTwoCustomers(pool)(async (query, a, b) => {
      const { admin } = a.people;
      const { stores, employee } = a.devices;
      expect(await refusedNumber(query, admin, stores, "dev-001")).toContain("duplicate");
      await renumber(query, admin, employee, "BOSS");
      await renumber(query, admin, stores, "DEV-001");
      expect(await opens(query, admin, "DEV-001")).toBe(stores);
      // Every company numbers its own.
      expect(await renumber(query, b.people.admin, b.devices.stores, "BOSS")).toBe("BOSS");
      // One that ended twice under the same number.
      await end(query, stores);
      const next = await install(query);
      await renumber(query, admin, next.id, "DEV-001");
      await end(query, next.id);
      const third = await install(query);
      await renumber(query, admin, third.id, "DEV-001");
      expect([await numberOf(query, stores), await numberOf(query, next.id)]).toEqual(["DEV-001-OLD", "DEV-001-OLD2"]);
    });
  });

  it("has at most 12 letters, digits and hyphens, with a letter, and needs the right to manage devices", async () => {
    await withDevices(async (query, a) => {
      const { admin, lead } = a.people;
      const { stores } = a.devices;
      for (const number of ["", "FRONT-DESK-01", "12345678", "31", "FRONT 1", "-A", "A-", "A--B", "É1", "A/B"])
        expect(await refusedNumber(query, admin, stores, number), `${number}`).toContain("invalid");
      for (const number of ["A", "FRONT-DESK-1", "PC-7", "7B"])
        expect(await renumber(query, admin, stores, number)).toBe(number);
      expect(await refusedNumber(query, lead, stores, "MINE")).toContain("forbidden");
      await end(query, stores);
      expect(await refusedNumber(query, admin, stores, "GONE")).toContain("not_found");
    });
  });

  it("stays when only something else is saved, whatever it has become meanwhile", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      await renumber(query, admin, a.devices.stores, "TILL-1");
      expect(await renumber(query, admin, a.devices.stores, null)).toBe("TILL-1");
    });
  });

  it("finds its screenshots too, and an import finds the device by every number", async () => {
    await withDevices(async (query, a) => {
      const { owner, admin } = a.people;
      const { stores } = a.devices;
      const devices = await query<Page & { sequence: number }>(
        "select id, number, sequence from public.devices where entity_id = $1 and id <> $2 order by sequence",
        [a.id, stores],
      );
      const theirs = devices.at(-1)!;
      // The company's own number is also what the last one was called before 25 December 2026.
      const own = theirs.number.replace("DEV-", "PC-");
      await renumber(query, owner, stores, own);
      for (const who of [own, "DEV-002", "PC-002"])
        expect(await asked<Row>(query, owner, "public.shots_day($1, current_date)", [who]), who).toMatchObject({
          key: own,
        });
      expect(await asked(query, owner, "public.shots_day('PC-900', current_date)")).toBeNull();
      for (const name of [own, "dev-002", "PC-002"]) {
        const id = randomUUID();
        const rows = JSON.stringify([{ row: 2, name, use: "Shared", area: "Stores" }]);
        const seen = await asked<Row>(query, admin, "public.import_preview($1, 'devices', $2::jsonb)", [id, rows]);
        expect(seen, name).toMatchObject({ good: 1, problems: [] });
      }
    });
  });

  it("puts the devices in its order wherever they are listed", async () => {
    await withDevices(async (query, a) => {
      const { owner } = a.people;
      const added = await install(query);
      await query(
        `update public.devices set last_seen_at = null, seat_state = 'ok', device_use = 'shared', ownership = 'company',
           location_id = $2, area_id = $3 where id = any ($1)`,
        [[a.devices.stores, added.id], a.locations.head, a.areas.stores],
      );
      await renumber(query, owner, a.devices.stores, "TILL-10");
      await renumber(query, owner, added.id, "TILL-9");
      const tills = (list: Row[]) =>
        list.map(({ number }) => number).filter((number) => `${number}`.startsWith("TILL"));
      const wall = await asked<{ devices: Row[] }>(query, owner, "public.live_wall()");
      expect(tills(wall.devices)).toEqual(["TILL-9", "TILL-10"]);
      const place = await asked<{ areas: { devices: Row[] }[] }>(query, owner, "public.place_page($1)", [
        a.locations.head,
      ]);
      expect(tills(place.areas.flatMap(({ devices }) => devices))).toEqual(["TILL-9", "TILL-10"]);
    });
  });

  it("stands in the audit trail, with who changed it, and saving the same one again doesn't", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      await renumber(query, admin, a.devices.stores, "TILL-1");
      await renumber(query, admin, a.devices.stores, "TILL-1");
      expect(
        await query("select actor_id, detail, before_after, via from public.audit_log where action = $1", [
          "Device name changed",
        ]),
      ).toEqual([
        {
          actor_id: admin.id,
          detail: "DEV-002 → TILL-1",
          before_after: { before: { device_name: "DEV-002" }, after: { device_name: "TILL-1" } },
          via: "screen",
        },
      ]);
    });
  });
});

describe("the number of a device that is installed again", () => {
  it("is the one it had, so the company's list has no gap", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const before = await query<Page>("select number from public.devices where entity_id = $1", [a.id]);
      await tell(query, keyOf(orgA, "stores"), "box 1");
      await query("update public.devices set last_seen_at = clock_timestamp() - interval '1 hour' where id = $1", [
        a.devices.stores,
      ]);
      const again = await install(query, "box 1");
      expect(again.number).toBe("DEV-002");
      expect(await numberOf(query, a.devices.stores)).toBe("DEV-002-OLD");
      const history = await asked<{ joins: { device: string }[] }>(query, admin, "public.device_history('DEV-002')");
      expect(history.joins.map(({ device }) => device).sort()).toEqual(["DEV-002", "DEV-002-OLD"]);
      // The number that it had for a moment goes to the next one.
      expect((await install(query)).number).toBe(`DEV-${String(before.length + 1).padStart(3, "0")}`);
    });
  });

  it("stays the company's own choice when someone has chosen one since", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const again = await install(query);
      await tell(query, keyOf(orgA, "stores"), "box 1");
      await query("update public.devices set last_seen_at = clock_timestamp() - interval '1 hour' where id = $1", [
        a.devices.stores,
      ]);
      await renumber(query, admin, again.id, "TILL-1");
      const machine = await query<{ id: string }>("select machine_id as id from public.devices where id = $1", [
        a.devices.stores,
      ]);
      await query("select app.is_machine(p, $2, null) from public.devices p where p.id = $1", [
        again.id,
        machine[0]!.id,
      ]);
      expect(await numberOf(query, again.id)).toBe("TILL-1");
      expect(await numberOf(query, a.devices.stores)).toBe("DEV-002");
    });
  });

  it("stays with another device that got it meanwhile", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const { stores, employee } = a.devices;
      await tell(query, keyOf(orgA, "stores"), "box 1");
      await query("update public.devices set last_seen_at = clock_timestamp() - interval '1 hour' where id = $1", [
        stores,
      ]);
      await end(query, stores);
      await renumber(query, admin, employee, "DEV-002");
      const again = await install(query, "box 1");
      expect(again.number).toMatch(/^DEV-0\d\d$/);
      expect(await opens(query, admin, "DEV-002")).toBe(employee);
      expect(await opens(query, admin, "DEV-002-OLD")).toBe(stores);
      // And when the earlier one is on after all, neither may take it.
      await tell(query, keyOf(orgA, "stores"), "box 1");
      expect(await numberOf(query, employee)).toBe("DEV-002");
      expect(await numberOf(query, again.id)).toBe(again.number);
      expect(await numberOf(query, stores)).toMatch(/^DEV-0\d\d$/);
    });
  });

  it("is the company's own number too, also when it got that while the new one was there already", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      await tell(query, keyOf(orgA, "stores"), "box 2");
      await query("update public.devices set last_seen_at = clock_timestamp() - interval '2 days' where id = $1", [
        a.devices.stores,
      ]);
      // A new main board: only an Admin can say that it is the same.
      const mended = await install(query, { ...identity("box 9"), network: identity("box 2").network! });
      await renumber(query, admin, a.devices.stores, "FRONT-1");
      expect((await pageOf(query, admin, mended.number))!.maybe).toBe("FRONT-1");
      await asked(query, admin, "public.device_is_same($1, true)", [mended.id]);
      expect(await numberOf(query, mended.id)).toBe("FRONT-1");
      expect(await numberOf(query, a.devices.stores)).toBe("FRONT-1-OLD");
    });
  });

  it("goes back to the earlier one when both turn out to be on", async () => {
    await withDevices(async (query, a) => {
      await tell(query, keyOf(orgA, "stores"), "box 1");
      await query("update public.devices set last_seen_at = clock_timestamp() - interval '1 hour' where id = $1", [
        a.devices.stores,
      ]);
      const again = await install(query, "box 1");
      await tell(query, keyOf(orgA, "stores"), "box 1");
      expect(await numberOf(query, a.devices.stores)).toBe("DEV-002");
      expect(await numberOf(query, again.id)).toMatch(/^DEV-00[4-9]$/);
    });
  });
});
