import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, refusal, trial, type Query, type Row } from "./client";
import {
  account,
  allow,
  at,
  dayBefore,
  forSeveral,
  inScope,
  minutes,
  upload,
  uploadCall,
  uploadValues,
  withDevicesOn,
  yesterday,
  type Minute,
} from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import { createCustomer, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) => withDevicesOn(pool, work);

const kept = { refused: [], refused_minutes: [] };
const noted = (time: string, more: Row, name = "someone") => ({
  id: randomUUID(),
  account: printOf(name),
  at: at(time).toISOString(),
  ...more,
});
const plugged = (time = "11:12:00", more: Row = {}, name?: string) =>
  noted(time, { device: "SanDisk Ultra 64 GB", event: "plugged_in", ...more }, name);
const scanned = (time = "10:02:00", more: Row = {}, name?: string) =>
  noted(time, { scanner: "Port-Laser-01", app: "Windows Scan", file: "Scan_BL_draft_0001.pdf", ...more }, name);
const copied = (time = "11:31:00", more: Row = {}, name?: string) =>
  noted(time, { text: "Consignee: Gulf Harbour Foods", ...more }, name);
const connected = (time = "09:02:00", to: string | null = null, more: Row = {}, name?: string) => {
  const { at: from, ...rest } = noted(
    time,
    { kind: "wifi", name: "DEX-OFFICE", ...(to && { to: at(to).toISOString() }) },
    name,
  );
  return { ...rest, from, ...more };
};
const wrong = (time = "09:14:00", more: Row = {}, name?: string) =>
  noted(time, { name: "TEST\\biju.g", ...more }, name);
const send = (query: Query, device: string, logs: Row, sent: { minutes?: unknown[] } = {}) =>
  upload(query, device, { logs, ...sent });

/** The company's switch, as if it had been set two days ago. */
const switchOn = (query: Query, a: Customer, log: "clipboard" | "location", since = "2 days") =>
  query(`update public.entities set ${log}_since = now() - $2::interval where id = $1`, [a.id, since]);

type Log = { found: number; more: boolean; rows: Row[] | null };
type Peripherals = Log & { counts: Record<string, number | null>; clipboard_on: boolean };
const old = "Test";
/** A list, without what every made-up customer has from nine days ago. */
const without = <L extends Log>(log: L): L => ({
  ...log,
  rows:
    log.rows?.filter(({ usb_device, scanner, text, place }) => ![usb_device, scanner, text, place].includes(old)) ??
    log.rows,
});
const devices = async (query: Query, by: Person, show: string, page = 1) =>
  without(await asked<Peripherals>(query, by, "public.peripherals_log($1, $2)", [show, page]));
const places = async (query: Query, by: Person) =>
  without(await asked<Log & { on: boolean }>(query, by, "public.location_log()"));
const now = (days = 0) => new Date(Date.now() + 5.5 * 3_600_000 - days * 86_400_000).toISOString().slice(0, 10);
type Today = Record<"cable" | "wifi" | "drops" | "drop_devices" | "drop_seconds" | "networks", number>;
/** The connections of today, unless something else is asked for. */
const network = (query: Query, by: Person, show = "all", from: string | null = now(), to = from, device?: string) =>
  asked<Log & { today: Today }>(query, by, "public.network_log(1, $1, $2, $3, $4)", [show, from, to, device ?? null]);
const signIns = async (query: Query, by: Person) => {
  const log = await asked<Log>(query, by, "public.sign_in_log()");
  return log.rows!.filter(({ account: name }) => name !== old);
};
const alerts = (query: Query, a: Customer, type: string) =>
  query<{ fired_at: Date; count: number; detail: Row; delivery: string }>(
    "select fired_at, count, detail, delivery from public.alerts where entity_id = $1 and type = $2 order by fired_at",
    [a.id, type],
  );
const ownDevice = async (query: Query, a: Customer) => {
  await query("update public.devices set ownership = 'employee' where id = $1", [a.devices.employee]);
  await query("delete from public.device_assignments where device_id = $1 and ends_at is not null", [
    a.devices.employee,
  ]);
};

describe("USB, scans and the clipboard", () => {
  it("a USB device keeps who, which device, when, the device and whether it came or went", async () => {
    await withDevices(async (query, a) => {
      const went = plugged("11:58:00", { event: "removed" });
      expect(await send(query, "employee", { usb: [plugged(), went] })).toEqual(kept);
      expect(await devices(query, a.people.admin, "usb")).toMatchObject({
        more: false,
        counts: { usb: 3 },
        rows: [
          {
            at: at("11:58:00").toISOString().replace("Z", "+00:00").replace(".000", ""),
            time_zone: "Asia/Kolkata",
            device: "DEV-001",
            use: "personal",
            person: "employee Test",
            usb_device: "SanDisk Ultra 64 GB",
            event: "removed",
          },
          { usb_device: "SanDisk Ultra 64 GB", event: "plugged_in" },
        ],
      });
    });
  });

  it("a scan keeps the scanner, the app and the saved file, for those who may see scans", async () => {
    await withDevices(async (query, a) => {
      await allow(query, a.people.admin, "screen_text.view");
      expect(
        await send(query, "employee", { scans: [scanned(), scanned("10:09:00", { app: null, file: "" })] }),
      ).toEqual(kept);
      expect((await devices(query, a.people.admin, "scans")).rows).toMatchObject([
        { scanner: "Port-Laser-01", app: null, file: null },
        {
          person: "employee Test",
          device: "DEV-001",
          scanner: "Port-Laser-01",
          app: "Windows Scan",
          file: "Scan_BL_draft_0001.pdf",
        },
      ]);
    });
  });

  it("nothing copied is logged while the company's switch is off", async () => {
    await withDevices(async (query, a) => {
      await allow(query, a.people.admin, "screen_text.view");
      const text = copied();
      expect((await send(query, "employee", { clipboard: [text] })).refused).toEqual([text.id]);
      expect(await devices(query, a.people.admin, "clipboard")).toMatchObject({ clipboard_on: false, rows: [] });
    });
  });

  it("while it is on, a copy keeps when, who, the device and up to 1,000 characters, and a picture only that it was one", async () => {
    await withDevices(async (query, a) => {
      await allow(query, a.people.admin, "screen_text.view");
      await switchOn(query, a, "clipboard");
      const long = copied("11:40:00", { text: `  ${"க".repeat(1200)}` });
      const image = copied("11:50:00", { text: null, image: true });
      const nothing = copied("11:55:00", { text: " \n " });
      expect((await send(query, "employee", { clipboard: [copied(), long, image, nothing] })).refused).toEqual([
        nothing.id,
      ]);
      const { rows, clipboard_on } = await devices(query, a.people.admin, "clipboard");
      expect(clipboard_on).toBe(true);
      expect(rows).toMatchObject([
        { image: true, text: null },
        { image: false, text: `  ${"க".repeat(998)}` },
        { image: false, text: "Consignee: Gulf Harbour Foods", person: "employee Test", device: "DEV-001" },
      ]);
    });
  });

  it("what was copied before the switch was turned on is never logged, however late it comes", async () => {
    await withDevices(async (query, a) => {
      await switchOn(query, a, "clipboard", "1 minute");
      const text = copied();
      expect((await send(query, "employee", { clipboard: [text] })).refused).toEqual([text.id]);
    });
  });

  it("what is sent twice is saved once, as it was", async () => {
    await withDevices(async (query, a) => {
      const usb = plugged();
      await send(query, "employee", { usb: [usb, usb] });
      expect(await send(query, "employee", { usb: [{ ...usb, device: "Another" }] })).toEqual(kept);
      expect((await devices(query, a.people.admin, "usb")).rows).toMatchObject([{ usb_device: "SanDisk Ultra 64 GB" }]);
    });
  });

  it("on a shared device it is the device's, and nobody's", async () => {
    await withDevices(async (query, a) => {
      await send(query, "stores", { usb: [plugged("11:12:00", {}, "counter")] });
      expect((await devices(query, a.people.admin, "usb")).rows).toMatchObject([
        { person: null, device: "DEV-002", use: "shared" },
      ]);
    });
  });

  it("what isn't right is refused by its id, and the rest is kept", async () => {
    await withDevices(async (query, a) => {
      await switchOn(query, a, "clipboard");
      const bad = {
        usb: [
          plugged("11:12:00", { device: " " }),
          plugged("11:12:00", { event: "burnt" }),
          plugged("11:12:00", { at: "x" }),
        ],
        scans: [scanned("10:02:00", { scanner: null })],
        network: [
          connected("09:00:00", null, { kind: "satellite" }),
          connected("09:00:00", "08:00:00"),
          connected("09:00:00", null, { kind: "drop" }),
          connected("09:00:00", null, { name: null }),
        ],
        privateTimes: [{ id: randomUUID(), account: printOf("someone"), from: "x" }],
      };
      const good = plugged();
      const old = plugged("11:12:00", { at: at("11:12:00", dayBefore(12)).toISOString() });
      const reply = await send(query, "employee", { ...bad, usb: [...bad.usb, good, old] });
      expect(reply.refused.sort()).toEqual([...Object.values(bad).flat(), old].map(({ id }) => id).sort());
      expect((await devices(query, a.people.admin, "usb")).rows).toHaveLength(1);
    });
  });

  it("a list that isn't one, or is too long, is refused whole", async () => {
    await withDevices(async (query) => {
      for (const logs of [
        { usb: {} },
        { scans: Array.from({ length: 501 }, () => scanned()) },
        { clipboard: [{ text: "no id" }] },
        { network: "x" },
      ])
        expect(await as(query, null, () => refusal(query, uploadCall, uploadValues("employee", { logs })))).toBe(
          "invalid",
        );
    });
  });

  it("a copied key can't fill the database: 2,000 an hour, and then the device has to wait", async () => {
    await withDevices(async (query, a) => {
      await query(
        `insert into public.usb_events (entity_id, device_id, person_id, location_id, area_id, sent_id, happened_at, usb_device, is_plugged_in)
         select $1, $2, null, $3, $4, gen_random_uuid(), now(), 'x', true from generate_series(1, 2000)`,
        [a.id, a.devices.employee, a.locations.head, a.areas.stores],
      );
      expect(
        await as(query, null, () =>
          refusal(query, uploadCall, uploadValues("employee", { logs: { scans: [scanned()] } })),
        ),
      ).toBe("limit_reached");
      expect(await send(query, "stores", { usb: [plugged("11:12:00", {}, "counter")] })).toEqual(kept);
    });
  });
});

describe("a device that is the employee's own", () => {
  it("sends nothing that belongs to the whole device", async () => {
    await withDevices(async (query, a) => {
      await ownDevice(query, a);
      await account(query, a, a.devices.employee, "work", undefined, true);
      const logs = {
        usb: [plugged("11:12:00", {}, "work")],
        scans: [scanned("11:12:00", {}, "work")],
        network: [connected("09:00:00", null, {}, "work")],
        signIns: [wrong("09:14:00", {}, "work")],
      };
      expect((await send(query, "employee", logs)).refused.sort()).toEqual(
        Object.values(logs)
          .flat()
          .map(({ id }) => id)
          .sort(),
      );
    });
  });

  it("logs the clipboard in the work account only, and never where the device is", async () => {
    await withDevices(async (query, a) => {
      await allow(query, a.people.admin, "screen_text.view");
      await ownDevice(query, a);
      await account(query, a, a.devices.employee, "work", undefined, true);
      await switchOn(query, a, "clipboard");
      await switchOn(query, a, "location");
      const mine = copied("11:31:00", { text: "private" });
      const reply = await send(
        query,
        "employee",
        { clipboard: [mine, copied("11:32:00", {}, "work")] },
        { minutes: minutes("11:30", "kkkk", "work") },
      );
      expect(reply).toEqual({ refused: [mine.id], refused_minutes: [] });
      expect((await devices(query, a.people.admin, "clipboard")).rows).toMatchObject([
        { text: "Consignee: Gulf Harbour Foods" },
      ]);
      expect((await places(query, a.people.admin)).rows).toEqual([]);
    });
  });
});

describe("Private time", () => {
  const everything = (time: string) => ({
    usb: [plugged(time)],
    scans: [scanned(time)],
    clipboard: [copied(time)],
    network: [connected(time)],
    signIns: [wrong(time)],
  });
  const left = async (query: Query, a: Customer) => {
    const counts: Row = {};
    for (const table of ["usb_events", "scan_events", "clipboard_events", "network_events", "failed_signins"])
      counts[table] = (
        await query(
          `select 1 from public.${table} e where device_id = $1 and coalesce(to_jsonb(e) ->> 'happened_at', to_jsonb(e) ->> 'started_at')::timestamptz > now() - interval '3 days'`,
          [a.devices.employee],
        )
      ).length;
    return Object.values(counts);
  };

  it("refuses all that is noted in it", async () => {
    await withDevices(async (query, a) => {
      await switchOn(query, a, "clipboard");
      const logs = everything("11:01:30");
      const { refused: no } = await send(query, "employee", logs, { minutes: minutes("11:00", "kpk") });
      expect(no.sort()).toEqual(
        Object.values(logs)
          .flat()
          .map(({ id }) => id)
          .sort(),
      );
      expect(await send(query, "employee", everything("11:02:00"))).toEqual(kept);
    });
  });

  it("takes away what was noted before its minute told that it was private", async () => {
    await withDevices(async (query, a) => {
      await switchOn(query, a, "clipboard");
      await send(query, "employee", everything("11:01:30"));
      await send(query, "employee", everything("11:02:00"));
      expect(await left(query, a)).toEqual([2, 2, 2, 2, 2]);
      await send(query, "employee", {}, { minutes: minutes("11:01", "p") });
      expect(await left(query, a)).toEqual([1, 1, 1, 1, 1]);
    });
  });

  it("counts from when it began until it ended too, when its minutes never come", async () => {
    await withDevices(async (query, a) => {
      await switchOn(query, a, "clipboard");
      const time = (from: string, to: string) => ({
        id: randomUUID(),
        account: printOf("someone"),
        from: at(from).toISOString(),
        to: at(to).toISOString(),
      });
      await send(query, "employee", everything("11:01:30"));
      await send(query, "employee", everything("12:10:00"));
      const inIt = everything("12:01:30");
      const { refused: no } = await send(query, "employee", { ...inIt, privateTimes: [time("12:00:00", "12:05:00")] });
      expect(no).toHaveLength(5);
      await send(query, "employee", { privateTimes: [time("11:00:00", "11:05:00")] });
      expect(await left(query, a)).toEqual([1, 1, 1, 1, 1]);
      expect((await send(query, "employee", everything("11:02:00"))).refused).toHaveLength(5);
      expect(await send(query, "employee", everything("11:05:00"))).toEqual(kept);
    });
  });

  it("takes back the alert that sign-ins in it raised, and counts only the others", async () => {
    await withDevices(async (query, a) => {
      await send(query, "employee", { signIns: ["10:05:01", "10:05:02", "10:05:03"].map((time) => wrong(time)) });
      await send(query, "employee", {
        signIns: ["12:00:00", "12:01:00", "12:02:00", "12:03:00"].map((time) => wrong(time)),
      });
      expect((await alerts(query, a, "failed_signins")).map(({ count }) => count)).toEqual([3, 4]);
      await send(query, "employee", {}, { minutes: [...minutes("10:05", "p"), ...minutes("12:01", "p")] });
      expect(await alerts(query, a, "failed_signins")).toMatchObject([{ fired_at: at("12:03:00"), count: 3 }]);
      await send(query, "employee", {}, { minutes: minutes("12:02", "p") });
      expect(await alerts(query, a, "failed_signins")).toEqual([]);
    });
  });

  it("hides when a connection ended in it: the end is where the private minutes began", async () => {
    await withDevices(async (query, a) => {
      const ends = async () =>
        (
          await query<{ ended_at: Date | null }>(
            "select ended_at from public.network_events where device_id = $1 and created_at = now() and started_at > now() - interval '3 days' order by started_at",
            [a.devices.employee],
          )
        ).map((row) => row.ended_at);
      const [first, second] = [connected("10:00:00"), connected("10:30:00", "11:03:20")];
      await send(query, "employee", { network: [first, second] });
      await send(query, "employee", {}, { minutes: minutes("11:00", "kkppk") });
      expect(await ends()).toEqual([null, at("11:02:00")]);
      await send(query, "employee", { network: [{ ...first, to: at("11:03:40").toISOString() }] });
      expect(await ends()).toEqual([at("11:02:00"), at("11:02:00")]);
    });
  });

  it("keeps when it began, and when it ended once that is known, and no more", async () => {
    await withDevices(async (query, a) => {
      const time = { id: randomUUID(), account: printOf("someone"), from: at("13:00:00").toISOString() };
      const times = () =>
        query(
          "select person_id, started_at, ended_at from public.private_time where device_id = $1 and created_at = now() and started_at > now() - interval '3 days'",
          [a.devices.employee],
        );
      expect(await send(query, "employee", { privateTimes: [time] })).toEqual(kept);
      expect(await times()).toEqual([{ person_id: a.people.employee.id, started_at: at("13:00:00"), ended_at: null }]);
      const over = { ...time, to: at("13:20:00").toISOString() };
      await send(query, "employee", { privateTimes: [over] });
      await send(query, "employee", { privateTimes: [{ ...time, to: at("15:00:00").toISOString() }] });
      expect(await times()).toEqual([
        { person_id: a.people.employee.id, started_at: at("13:00:00"), ended_at: at("13:20:00") },
      ]);
    });
  });

  it("over the company's limit in a day tells the manager once, and counts on", async () => {
    await withDevices(async (query, a) => {
      await query("update public.entities set private_limit_minutes = 10 where id = $1", [a.id]);
      const spend = async (from: string, long: number) => {
        await send(query, "employee", {}, { minutes: minutes(from, "p".repeat(long)) });
        await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      };
      await spend("10:00", 6);
      await spend("12:00", 4);
      expect(await alerts(query, a, "over_private")).toEqual([]);
      await spend("14:00", 1);
      await spend("14:01", 4);
      expect(await alerts(query, a, "over_private")).toEqual([
        { fired_at: at("14:01:00"), count: 1, detail: { minutes: 15, limit: 10 }, delivery: "digest" },
      ]);
      const [own] = await query(
        "select person_id, day::text from public.alerts where type = 'over_private' and entity_id = $1",
        [a.id],
      );
      expect(own).toEqual({ person_id: a.people.employee.id, day: yesterday });
      // A higher limit from now on doesn't undo what was over it then.
      await query("update public.entities set private_limit_minutes = 60 where id = $1", [a.id]);
      await spend("16:00", 1);
      expect(await alerts(query, a, "over_private")).toHaveLength(1);
    });
  });

  it("shows as Private on the person's day, with the company's limit", async () => {
    await withDevices(async (query, a) => {
      const [employee] = await query(
        "update public.users set mode_override = 'interactive' where id = $1 returning user_number",
        [a.people.employee.id],
      );
      await send(query, "employee", {}, { minutes: minutes("10:00", "kkppk") });
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      expect(
        await asked(query, a.people.admin, "public.person_day($1, $2)", [employee!.user_number, yesterday]),
      ).toMatchObject({ private_limit: 60, day: { private: 2, idle: 0 } });
    });
  });
});

describe("failed Windows sign-ins", () => {
  it("are not tracked on a shared device", async () => {
    await withDevices(async (query, a) => {
      const tries = ["09:12:00", "09:13:00", "09:14:00"].map((time) => wrong(time));
      expect((await send(query, "stores", { signIns: tries })).refused).toHaveLength(3);
      expect(await signIns(query, a.people.admin)).toEqual([]);
      expect(await alerts(query, a, "failed_signins")).toEqual([]);
    });
  });

  it("3 in 10 minutes on one device raise an alert at once, which counts what follows", async () => {
    await withDevices(async (query, a) => {
      await send(query, "employee", { signIns: [wrong("09:05:00"), wrong("09:12:00")] });
      expect(await alerts(query, a, "failed_signins")).toEqual([]);
      await send(query, "employee", { signIns: [wrong("09:14:00", { name: "TEST\\asha" })] });
      const alert = { fired_at: at("09:14:00"), detail: null, delivery: "instant" };
      expect(await alerts(query, a, "failed_signins")).toEqual([{ ...alert, count: 3 }]);
      await send(query, "employee", { signIns: [wrong("09:15:00"), wrong("09:16:00")] });
      expect(await alerts(query, a, "failed_signins")).toEqual([{ ...alert, count: 5 }]);
    });
  });

  it("3 in more than 10 minutes don't, and sending one again counts nothing", async () => {
    await withDevices(async (query, a) => {
      const tries = [wrong("09:00:00"), wrong("09:06:00"), wrong("09:10:01")];
      await send(query, "employee", { signIns: tries });
      await send(query, "employee", { signIns: tries });
      expect(await alerts(query, a, "failed_signins")).toEqual([]);
    });
  });

  it("are counted alike in whatever order they come, also in the same second", async () => {
    await withDevices(async (query, a) => {
      const say = (...times: string[]) => send(query, "employee", { signIns: times.map((time) => wrong(time)) });
      await say("09:05:00", "09:12:00", "09:14:00");
      await say("09:13:00");
      expect(await alerts(query, a, "failed_signins")).toMatchObject([{ fired_at: at("09:14:00"), count: 4 }]);
      await say("10:02:00");
      await say("10:00:00", "10:01:00");
      await say("11:00:00", "11:00:00", "11:00:00");
      expect((await alerts(query, a, "failed_signins")).slice(1)).toMatchObject([
        { fired_at: at("10:02:00"), count: 3 },
        { fired_at: at("11:00:00"), count: 3 },
      ]);
    });
  });

  it("raise their alert about whoever had the device at that time", async () => {
    await withDevices(async (query, a) => {
      await query("update public.devices set person_id = $2 where id = $1", [a.devices.employee, a.people.manager.id]);
      await query("delete from public.device_assignments where device_id = $1", [a.devices.employee]);
      await query(
        `insert into public.device_assignments (entity_id, device_id, person_id, location_id, area_id, device_use, ownership, starts_at, ends_at)
         select p.entity_id, p.id, w.who, p.location_id, p.area_id, p.device_use, p.ownership, w.since, w.until from public.devices p,
           (values ($2::uuid, now() - interval '30 days', $4::timestamptz), ($3::uuid, $4, null)) w (who, since, until)
         where p.id = $1`,
        [a.devices.employee, a.people.employee.id, a.people.manager.id, at("12:00:00")],
      );
      await send(query, "employee", { signIns: ["09:12:00", "09:13:00", "09:14:00"].map((time) => wrong(time)) });
      expect(
        await query("select person_id from public.alerts where entity_id = $1 and type = 'failed_signins'", [a.id]),
      ).toEqual([{ person_id: a.people.employee.id }]);
    });
  });

  it("lose every name but the work account's when the device becomes the employee's own", async () => {
    await withDevices(async (query, a) => {
      const tries = [
        wrong("09:00:00", { name: "HOME\\wife" }),
        wrong("09:30:00", { name: "HOME\\asha" }),
        wrong("10:00:00", { name: "HOME\\son" }),
      ];
      await send(query, "employee", { signIns: tries.slice(0, 2) });
      await asked(query, a.people.owner, "public.device_assign($1, 'personal', 'employee', $2, null, $3)", [
        a.devices.employee,
        a.people.employee.id,
        ["HOME\\asha"],
      ]);
      await send(query, "employee", { signIns: tries.slice(2) });
      const names = await query(
        `select account_name from public.failed_signins where device_id = $1 and created_at = now()
           and happened_at > now() - interval '3 days' order by happened_at`,
        [a.devices.employee],
      );
      expect(names).toEqual([{ account_name: null }, { account_name: "HOME\\asha" }, { account_name: null }]);
    });
  });

  it("are listed as attempts in a row at one account, without a name that no account has", async () => {
    await withDevices(async (query, a) => {
      await forSeveral(query, a);
      await account(query, a, a.devices.stores, "asha", a.people.employee);
      await send(query, "employee", {
        signIns: [wrong("09:10:00"), wrong("09:12:00"), wrong("09:14:00"), wrong("22:31:00")],
      });
      await send(query, "stores", { signIns: [wrong("12:00:00", { name: null, account: null })] });
      expect(await signIns(query, a.people.admin)).toMatchObject([
        { device: "DEV-001", account: "TEST\\biju.g", attempts: 1 },
        { device: "DEV-002", account: null, attempts: 1 },
        { device: "DEV-001", account: "TEST\\biju.g", attempts: 3, at: expect.stringContaining("T03:44:00") },
      ]);
    });
  });

  it("on a multi-user device belong to the account's person", async () => {
    await withDevices(async (query, a) => {
      await forSeveral(query, a);
      await account(query, a, a.devices.stores, "asha", a.people.employee);
      await send(query, "stores", { signIns: [wrong("09:00:00", {}, "asha"), wrong("09:20:00", {}, "nobody yet")] });
      expect(
        await query("select person_id from public.failed_signins where device_id = $1 order by happened_at", [
          a.devices.stores,
        ]),
      ).toEqual([{ person_id: a.people.employee.id }, { person_id: null }]);
    });
  });
});

describe("where the device is", () => {
  const taken = async (query: Query, a: Customer, by = a.people.admin) =>
    (await places(query, by)).rows!.map((row) => [
      new Date(Date.parse(row.at as string) + 5.5 * 3_600_000).toISOString().slice(11, 16),
      row.person,
      row.place,
    ]);
  const work = (query: Query, device: string, marks: Minute[], place: string | null = "Thane, Maharashtra") =>
    send(query, device, { place }, { minutes: marks });

  it("is noted at the first activity and every 4 hours after it, and not after midnight for that day", async () => {
    await withDevices(async (query, a) => {
      await switchOn(query, a, "location");
      await work(query, "employee", [
        ...minutes("09:28", "lllkkk"),
        ...minutes("13:20", "k".repeat(20)),
        ...minutes("17:30", "k"),
        ...minutes("21:00", "k"),
        ...minutes("21:45", "kk"),
      ]);
      expect((await taken(query, a)).reverse()).toEqual(
        ["09:31", "13:31", "21:00"].map((time) => [time, "employee Test", null]),
      );
    });
  });

  it("isn't noted twice when things come late or again, or for a person with two devices", async () => {
    await withDevices(async (query, a) => {
      await switchOn(query, a, "location");
      await query("update public.devices set device_use = 'personal', person_id = $2 where id = $1", [
        a.devices.stores,
        a.people.employee.id,
      ]);
      await query("delete from public.device_assignments where device_id = $1 and ends_at is not null", [
        a.devices.stores,
      ]);
      await query("update public.device_assignments set starts_at = now() - interval '30 days' where device_id = $1", [
        a.devices.stores,
      ]);
      const later = minutes("11:00", "kk");
      await work(query, "employee", later);
      await work(query, "employee", later);
      await work(query, "employee", minutes("10:00", "kk"));
      await work(query, "stores", minutes("12:00", "kk", "counter"));
      expect(await taken(query, a)).toEqual([["11:00", "employee Test", null]]);
      // Two devices that send at the same moment wait for each other.
      expect(
        await query(
          `select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()
             and (classid::bigint << 32) | objid::bigint = hashtextextended('place ' || $1, 0)`,
          [a.people.employee.id],
        ),
      ).not.toEqual([]);
    });
  });

  it("says the place only when it is known now, and Unknown for what comes late or without one", async () => {
    await withDevices(async (query, a) => {
      await switchOn(query, a, "location");
      const now = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 120_000).toISOString();
      const minute = (name: string) => [{ ...minutes("10:00", "k", name)[0]!, at: now }];
      await work(query, "employee", minute("someone"));
      await work(query, "stores", minute("counter"), null);
      const rows = (await places(query, a.people.admin)).rows!;
      expect(rows.map(({ person, device, place }) => [person, device, place]).sort()).toEqual([
        [null, "DEV-002", null],
        ["employee Test", "DEV-001", "Thane, Maharashtra"],
      ]);
    });
  });

  it("isn't noted while the switch is off, for the time before it, or in Private time", async () => {
    await withDevices(async (query, a) => {
      await work(query, "employee", minutes("09:00", "kk"));
      await switchOn(query, a, "location", "1 minute");
      await work(query, "employee", minutes("09:10", "kk"));
      await switchOn(query, a, "location");
      await work(query, "employee", minutes("09:20", "pp"));
      expect(await places(query, a.people.admin)).toMatchObject({ on: true, rows: [] });
    });
  });
});

describe("the network", () => {
  const ago = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

  it("lists today's connections and drops of each device, and an end that comes later", async () => {
    await withDevices(async (query, a) => {
      // Soon after midnight the day is still short, and then all of it happens closer together.
      const soFar = ((Date.now() + 5.5 * 3_600_000) % 86_400_000) / 60_000;
      const today = (minutesAgo: number) => ago(minutesAgo * Math.min(1, soFar / 41));
      const cable = connected("09:00:00", null, { kind: "cable", name: "DEX-OFFICE", from: today(30) });
      const drop = connected("09:00:00", null, { kind: "drop", name: null, from: today(40), to: today(38) });
      const before = connected("09:00:00", "10:00:00");
      expect(await send(query, "employee", { network: [cable, drop, before] })).toEqual(kept);
      const rows = async () => (await network(query, a.people.admin)).rows!;
      expect(await rows()).toMatchObject([
        { device: "DEV-001", kind: "cable", name: "DEX-OFFICE", to: null, state: "on" },
        { device: "DEV-001", kind: "drop", name: null, to: expect.any(String), state: "ended" },
      ]);
      await send(query, "employee", { network: [{ ...cable, to: today(5) }] });
      await send(query, "employee", { network: [{ ...cable, to: today(1) }] });
      expect(Date.parse((await rows())[0]!.to as string)).toBeLessThan(Date.parse(today(4)));
    });
  });

  it("knows that a connection without an end is over once the device has a later one of its kind", async () => {
    await withDevices(async (query, a) => {
      const lost = connected("09:00:00", null, { from: ago(300) });
      const cable = connected("09:00:00", null, { kind: "cable", name: "DESK", from: ago(200) });
      await send(query, "employee", { network: [lost, cable, connected("09:00:00", null, { from: ago(10) })] });
      const shown = (await network(query, a.people.admin)).rows!;
      expect(shown.map(({ kind, state, until }) => [kind, state, until !== null])).toEqual([
        ["wifi", "on", true],
        ["cable", "on", true],
        // It isn't on, and nobody knows since when. So no time is given for it.
        ["wifi", "lost", false],
      ]);
      const on = await network(query, a.people.admin, "now", null);
      expect([on.found, on.rows!.map(({ kind }) => kind)]).toEqual([2, ["wifi", "cable"]]);
    });
  });

  it("takes the end of a connection that began weeks ago", async () => {
    await withDevices(async (query, a) => {
      const cable = connected();
      await send(query, "employee", { network: [cable] });
      await query("update public.network_events set started_at = now() - interval '20 days' where sent_id = $1", [
        cable.id,
      ]);
      expect(await send(query, "employee", { network: [{ ...cable, from: ago(20 * 1440), to: ago(3) }] })).toEqual(
        kept,
      );
      expect((await network(query, a.people.admin)).rows).toMatchObject([{ to: expect.any(String) }]);
    });
  });

  it("leaves out a connection without an end when the device hasn't been in contact today", async () => {
    await withDevices(async (query, a) => {
      await send(query, "employee", { network: [connected()] });
      expect((await network(query, a.people.admin)).rows).toHaveLength(1);
      await query("update public.devices set last_seen_at = now() - interval '2 days' where id = $1", [
        a.devices.employee,
      ]);
      expect((await network(query, a.people.admin)).rows).toEqual([]);
      // It counts until the device was last heard from.
      const [row] = (await network(query, a.people.admin, "all", null, null, "DEV-001")).rows!;
      const { last_seen_at } = (
        await query<{ last_seen_at: Date }>("select last_seen_at from public.devices where id = $1", [
          a.devices.employee,
        ])
      )[0]!;
      expect(row).toMatchObject({ state: "offline", to: null });
      expect(Date.parse(row!.until as string)).toBe(Math.max(last_seen_at.getTime(), Date.parse(row!.at as string)));
    });
  });

  it("says which device it was, what kind, where it stands and who had it", async () => {
    await withDevices(async (query, a) => {
      await query("delete from public.device_hardware where device_id = $1", [a.devices.employee]);
      await query(
        "insert into public.device_hardware (entity_id, device_id, windows, form, make, model) values ($1, $2, 'Windows 11 Pro', 'laptop', 'Lenovo', 'ThinkPad E14')",
        [a.id, a.devices.employee],
      );
      await send(query, "employee", { network: [connected()] });
      await send(query, "stores", { network: [connected("09:05:00", null, {}, "counter")] });
      expect((await network(query, a.people.admin, "now")).rows).toMatchObject([
        { device: "DEV-002", device_name: "TEST-02", use: "shared", person: null, area: "Stores" },
        {
          ...{
            device: "DEV-001",
            device_name: "TEST-01",
            use: "personal",
            ownership: "company",
            person: "employee Test",
          },
          ...{ form: "laptop", make: "Lenovo", model: "ThinkPad E14", location: "Head", area: "Stores" },
        },
      ]);
    });
  });

  it("shows all that is kept, or a period, one kind or one device", async () => {
    await withDevices(async (query, a) => {
      await query("delete from public.network_events where entity_id = $1", [a.id]);
      await send(query, "employee", {
        network: [
          connected("08:00:00", "09:00:00"),
          connected("09:00:00", "09:10:00", { kind: "drop", name: null }),
          connected("09:10:00", null, { kind: "cable", name: "DESK" }),
        ],
      });
      await send(query, "stores", { network: [connected("10:00:00", "11:00:00", {}, "counter")] });
      const kinds = async (...asking: [show?: string, from?: string | null, to?: string | null, device?: string]) => {
        const { found, rows } = await network(query, a.people.admin, ...asking);
        expect(found).toBe(rows!.length);
        return rows!.map(({ device, kind }) => `${String(device).slice(-1)} ${kind}`);
      };
      expect(await kinds("all", null)).toEqual(["2 wifi", "1 cable", "1 drop", "1 wifi"]);
      expect(await kinds("all", now(1))).toEqual(["2 wifi", "1 cable", "1 drop", "1 wifi"]);
      // Of yesterday's, one still goes on.
      expect(await kinds("all", now())).toEqual(["1 cable"]);
      expect(await kinds("all", now(9), now(2))).toEqual([]);
      expect(await kinds("wifi", null)).toEqual(["2 wifi", "1 wifi"]);
      expect(await kinds("drop", now(1))).toEqual(["1 drop"]);
      expect(await kinds("all", null, null, "DEV-002")).toEqual(["2 wifi"]);
      expect(await kinds("all", null, null, "DEV-404")).toEqual([]);
      expect(await refused(query, a.people.admin, "public.network_log(1, 'x')")).toContain("invalid");
    });
  });

  it("counts today's: which devices are on, over what, and how long the internet was gone", async () => {
    await withDevices(async (query, a) => {
      await query("delete from public.network_events where entity_id = $1", [a.id]);
      const { admin } = a.people;
      const nothing = { cable: 0, wifi: 0, drops: 0, drop_devices: 0, drop_seconds: 0, networks: 0 };
      expect((await network(query, admin)).today).toEqual(nothing);
      const soFar = ((Date.now() + 5.5 * 3_600_000) % 86_400_000) / 60_000;
      const share = Math.min(1, soFar / 41);
      const today = (minutesAgo: number) => ago(minutesAgo * share);
      await send(query, "employee", {
        network: [
          connected("09:00:00", null, { kind: "cable", name: "DESK" }),
          connected("09:00:00", null),
          connected("09:00:00", null, { kind: "drop", name: null, from: today(40), to: today(38) }),
          connected("09:00:00", null, { kind: "drop", name: null, from: today(20), to: today(17) }),
          // Yesterday's doesn't count.
          connected("09:00:00", "09:30:00", { kind: "drop", name: null }),
        ],
      });
      await send(query, "stores", { network: [connected("10:00:00", null, {}, "counter")] });
      const { today: figures } = await network(query, admin, "wifi", null);
      expect(figures).toMatchObject({ cable: 1, wifi: 1, drops: 2, drop_devices: 1, networks: 2 });
      expect(Math.abs(figures.drop_seconds - 300 * share)).toBeLessThanOrEqual(1);
      await query("update public.devices set last_seen_at = now() - interval '5 minutes' where id = $1", [
        a.devices.employee,
      ]);
      expect((await network(query, admin)).today).toMatchObject({ cable: 0, wifi: 1, drops: 2 });
    });
  });
});

describe("the page of one device", () => {
  it("shows its connections, and its latest prints, USB devices and failed sign-ins", async () => {
    await withDevices(async (query, a) => {
      await query("delete from public.print_jobs where device_id = $1", [a.devices.employee]);
      await send(query, "employee", {
        usb: [plugged("11:12:00")],
        signIns: [wrong("09:12:00"), wrong("09:13:00")],
        network: [connected("08:00:00", "09:00:00")],
        prints: [
          noted("10:14:00", { document: "PI-2231.pdf", printer: "HP", pages: 1, copies: 1, colour: false }),
          noted("10:15:00", { printer: "HP", pages: 1, copies: 1, colour: false }),
        ],
      });
      const logs = await asked<{ network: Row[]; recent: Row[] }>(query, a.people.admin, "public.device_logs($1)", [
        "DEV-001",
      ]);
      expect(logs.network[0]).toMatchObject({
        ...{ kind: "wifi", name: "DEX-OFFICE", person: "employee Test", state: "ended" },
        until: logs.network[0]!.to,
      });
      expect(logs.recent.slice(0, 4)).toMatchObject([
        { kind: "usb", usb_device: "SanDisk Ultra 64 GB", event: "plugged_in" },
        { kind: "print", document: null },
        { kind: "print", document: "PI-2231.pdf" },
        { kind: "sign_ins", attempts: 2 },
      ]);
    });
  });

  it("is empty for a device that the reader doesn't see, and shows nothing of people they don't see", async () => {
    await withDevices(async (query, a) => {
      await forSeveral(query, a);
      await inScope(query, a, a.people.lead, a.areas.stores);
      await account(query, a, a.devices.stores, "boss", a.people.manager);
      await send(query, "stores", {
        usb: [plugged("11:12:00", {}, "boss"), plugged("11:13:00", { device: "Mine" }, "counter")],
      });
      const logs = (who: Person, device: string) =>
        asked<{ recent: Row[] } | null>(query, who, "public.device_logs($1)", [device]);
      expect((await logs(a.people.lead, "DEV-002"))!.recent).toMatchObject([{ usb_device: "Mine" }]);
      expect(await logs(a.people.lead, "DEV-003")).toBeNull();
      expect(await refused(query, a.people.employee, "public.device_logs('DEV-001')")).toContain("forbidden");
    });
  });
});

describe("the company's two switches", () => {
  it("are off, turn on for those who may, are told to the device and stand in the audit trail", async () => {
    await withDevices(async (query, a) => {
      const { admin, lead } = a.people;
      const settings = async () =>
        (
          await query("select app.device_settings(p) as s from public.devices p where id = $1", [a.devices.employee])
        )[0]!.s;
      expect(await settings()).toMatchObject({ clipboard: false });
      expect(await asked(query, admin, "public.capture_switches()")).toMatchObject({
        clipboard: false,
        location: false,
      });
      for (const log of ["clipboard", "location"]) {
        await asked(query, admin, "public.log_switch_save($1, true)", [log]);
        await asked(query, admin, "public.log_switch_save($1, true)", [log]);
      }
      expect(await asked(query, admin, "public.capture_switches()")).toMatchObject({ clipboard: true, location: true });
      expect(await settings()).toMatchObject({ clipboard: true });
      const trail = () =>
        query(
          "select before_after from public.audit_log where entity_id = $1 and action = 'Setting changed' and before_after is not null order by before_after::text",
          [a.id],
        );
      expect(await trail()).toEqual([
        { before_after: { before: { "Clipboard logging": "Off" }, after: { "Clipboard logging": "On" } } },
        { before_after: { before: { "Location snapshots": "Off" }, after: { "Location snapshots": "On" } } },
      ]);
      await asked(query, admin, "public.log_switch_save('clipboard', false)");
      expect(await settings()).toMatchObject({ clipboard: false });
      expect(await refused(query, lead, "public.log_switch_save('clipboard', true)")).toContain("forbidden");
      for (const wrongOne of ["'sound', true", "null, true", "'clipboard', null"])
        expect(await refused(query, admin, `public.log_switch_save(${wrongOne})`)).toContain("invalid");
    });
  });
});

describe("who sees the logs", () => {
  const pages = ["peripherals_log('usb')", "location_log()", "network_log()", "network_log(1, 'now')", "sign_in_log()"];

  it("nobody without the right to monitoring", async () => {
    await withDevices(async (query, a) => {
      for (const page of pages)
        expect(await refused(query, a.people.employee, `public.${page}`)).toContain("forbidden");
      expect(await refused(query, a.people.admin, "public.peripherals_log('keys')")).toContain("invalid");
    });
  });

  it("scans and the clipboard only with the right to screen text, in the list and in the tables", async () => {
    await withDevices(async (query, a) => {
      const { lead } = a.people;
      await switchOn(query, a, "clipboard");
      await send(query, "employee", { scans: [scanned()], clipboard: [copied()], usb: [plugged()] });
      for (const show of ["scans", "clipboard"])
        expect(await devices(query, lead, show)).toMatchObject({
          rows: null,
          counts: { scans: null, clipboard: null },
        });
      const count = (table: string) =>
        as(query, lead.signIn, async () => (await query(`select 1 from public.${table}`)).length);
      expect([await count("scan_events"), await count("clipboard_events")]).toEqual([0, 0]);
      expect(await count("usb_events")).toBeGreaterThan(0);
      await allow(query, lead, "screen_text.view");
      expect((await devices(query, lead, "clipboard")).rows).toHaveLength(1);
      expect(await count("scan_events")).toBeGreaterThan(0);
    });
  });

  it("each only of the people they see, and of shared devices in their scope", async () => {
    await withDevices(async (query, a) => {
      const { manager, lead } = a.people;
      await switchOn(query, a, "location");
      const now = [{ ...minutes("10:00", "k", "counter")[0]!, at: new Date(Date.now() - 60_000).toISOString() }];
      const logs = { usb: [plugged("11:12:00", {}, "counter")], network: [connected("09:00:00", null, {}, "counter")] };
      await send(query, "stores", { ...logs, place: "Kochi, Kerala" }, { minutes: now });
      const sees = async (who: Person) => [
        (await devices(query, who, "usb")).rows!.length,
        (await network(query, who)).rows!.length,
        (await places(query, who)).rows!.length,
      ];
      expect(await sees(lead)).toEqual([0, 0, 0]);
      await inScope(query, a, lead, a.areas.stores);
      expect(await sees(lead)).toEqual([1, 1, 1]);
      expect(await sees(manager)).toEqual([0, 0, 0]);
    });
  });

  it("and never another company's", async () => {
    await withTwoCustomers(pool)(async (query, a, b) => {
      await allow(query, a.people.admin, "screen_text.view");
      await query("delete from public.usb_events where entity_id = $1", [a.id]);
      for (const show of ["usb", "scans", "clipboard"]) {
        const { found, rows } = await asked<Peripherals>(query, a.people.admin, "public.peripherals_log($1)", [show]);
        expect([show, found, rows!.length]).toEqual([show, show === "usb" ? 0 : 1, show === "usb" ? 0 : 1]);
      }
      expect(await asked(query, b.people.admin, "public.peripherals_log('usb')")).toMatchObject({ found: 1 });
    });
  });
});

it("a busy company's logs open quickly, 50 at a time", async () => {
  await trial(pool, async (query) => {
    const a = await createCustomer(query, "Crowd", String(9000000000 + Math.floor(Math.random() * 9e8)));
    await query("set local session_replication_role = replica");
    await query(
      `with spot as (select $1::uuid as entity_id, $2::uuid as device_id, $3::uuid as person_id, $4::uuid as location_id, $5::uuid as area_id)
       , usb as (insert into public.usb_events (entity_id, device_id, person_id, location_id, area_id, sent_id, happened_at, usb_device, is_plugged_in)
         select s.*, gen_random_uuid(), now() - n * interval '1 minute', 'Stick ' || n, true from spot s, generate_series(1, 40000) n)
       , wrong as (insert into public.failed_signins (entity_id, device_id, person_id, location_id, area_id, sent_id, happened_at, account_name)
         select s.*, gen_random_uuid(), now() - n * interval '7 minutes', 'x' || n % 3 from spot s, generate_series(1, 20000) n)
       insert into public.network_events (entity_id, device_id, person_id, location_id, area_id, sent_id, kind, name, started_at, ended_at)
         select s.*, gen_random_uuid(), 'wifi', 'W', now() - n * interval '9 minutes',
           now() - (n - 1) * interval '9 minutes'
         from spot s, generate_series(1, 40000) n`,
      [a.id, a.devices.employee, a.people.employee.id, a.locations.head, a.areas.stores],
    );
    // And 2,000 more devices, each on its cable since this morning.
    await query(
      `with more as (
         insert into public.devices (entity_id, sequence, number, windows_name, windows_version, program_version, location_id, area_id, last_seen_at)
           select $1, 1000 + n, 'DEV-' || 1000 + n, 'Device', '10.0', '0.1.0', $2, $3, now() from generate_series(1, 2000) n returning id)
       insert into public.network_events (entity_id, device_id, location_id, area_id, sent_id, kind, name, started_at)
         select $1, id, $2, $3, gen_random_uuid(), 'cable', 'DESK', now() - interval '1 minute' from more`,
      [a.id, a.locations.head, a.areas.stores],
    );
    await query("set local session_replication_role = origin");
    await query("update public.devices set last_seen_at = now() where id = $1", [a.devices.employee]);
    // A running database does this by itself when a table has grown.
    await query("analyze public.usb_events, public.failed_signins, public.network_events, public.devices");
    const pages = ["peripherals_log('usb', 2)", "sign_in_log(2)", "network_log(1)", "location_log(1)"];
    const periods = [`'${now(1)}', '${now()}'`, `'${now(60)}', '${now(50)}'`];
    for (const show of ["all", "wifi", "cable"])
      pages.push(...periods.map((days) => `network_log(1, '${show}', ${days})`));
    pages.push("network_log(2, 'now')", "network_log(1, 'all', null, null, 'DEV-001')");
    for (const page of pages) {
      const start = performance.now();
      const log = await asked<Log>(query, a.people.admin, `public.${page}`);
      expect(performance.now() - start, page).toBeLessThan(600);
      if (!page.startsWith("location") && !/cable.*-.*-/.test(page)) expect(log.rows!.length, page).toBe(50);
      if (page.startsWith("peripherals"))
        expect([log.found, log.more, log.rows![0]!.usb_device]).toEqual([1000, true, "Stick 51"]);
      // Every device of a big company stands in it, not only the first ones.
      if (page === "network_log(1)") expect(log.found).toBeGreaterThan(2000);
      if (page.includes("'now'")) expect(log.found).toBe(2000);
    }
    // Someone who sees few people gets theirs from under everyone else's.
    await query("update public.usb_events set person_id = $2 where device_id = $1 and usb_device = 'Stick 39999'", [
      a.devices.employee,
      a.people.manager.id,
    ]);
    await query("delete from public.usb_events where device_id = $1 and usb_device = 'Test'", [a.devices.employee]);
    await query("delete from public.team_members where user_id = $1", [a.people.employee.id]);
    const start = performance.now();
    const few = await asked<Log>(query, a.people.manager, "public.peripherals_log('usb')");
    expect(performance.now() - start).toBeLessThan(600);
    expect(few).toMatchObject({ found: 1, rows: [{ usb_device: "Stick 39999" }] });
  });
});
