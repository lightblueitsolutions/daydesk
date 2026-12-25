import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, refusal, trial, type Query, type Row } from "./client";
import { account, dayBefore, minutes, orgA, piece, upload, yesterday } from "./device-data";
import { createCustomer, createTwoCustomers, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => work(query, await createCustomer(query, "Customer A", orgA)));

type Listed = Row & { name: string; now: string };
type People = { hidden: number; monitored: number; found: number; people: Listed[] };
type Slot = { minute: number; kind: string; device: string | null };
type PersonDay = Row & { slots: Slot[]; hours: Row[]; apps: Row[]; devices: Row[]; week: Row[] };

const listFor = (query: Query, person: Person, day = yesterday) =>
  as(
    query,
    person.signIn,
    async () => (await query<{ list: People }>("select public.people_day($1) as list", [day]))[0]!.list,
  );
const numberOf = async (query: Query, person: Person) =>
  (await query<{ number: string }>("select user_number as number from public.users where id = $1", [person.id]))[0]!
    .number;
const dayOf = async (query: Query, reader: Person, whose: Person, day = yesterday) => {
  const number = await numberOf(query, whose);
  return as(
    query,
    reader.signIn,
    async () =>
      (await query<{ day: PersonDay | null }>("select public.person_day($1, $2) as day", [number, day]))[0]!.day,
  );
};
const clock = (minute: number) =>
  [Math.floor(minute / 60), minute % 60].map((n) => String(n).padStart(2, "0")).join(":");
/** A time zone where the day began in the last 10 minutes or so. Zones go by the hour, so this one is made up. */
const zoneAtMidnight = () => {
  const now = new Date();
  const since = now.getUTCHours() * 60 + now.getUTCMinutes() - 5; // Minutes to go back, so that it is 00:05 there.
  return `<NEAR>${since < 0 ? "-" : ""}${clock(Math.abs(since))}`;
};
const online = (query: Query, device: string) =>
  query("update public.devices set last_seen_at = now() where id = $1", [device]);

describe("the People list", () => {
  it("has each monitored person the reader sees, with the day's figures, and says how many are hidden", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.users set is_monitored = false where id = $1", [a.people.outsider.id]);
      await upload(query, "employee", { minutes: minutes("10:00", "kkkm......") });
      await query("select app.job_summaries()");
      const { hidden, people } = await listFor(query, a.people.admin);
      expect(hidden).toBe(1);
      expect(people.map((person) => person.name)).toEqual(
        ["admin", "auditor", "employee", "lead", "manager", "owner"].map((name) => `${name} Test`),
      );
      expect(people[2]).toMatchObject({
        number: await numberOf(query, a.people.employee),
        mode: "interactive",
        own_mode: false,
        location: "Head",
        area: "Stores",
        devices: 1,
        day: { state: "complete", worked: 4, idle: 6, private: 0, productive: 0, typing_keys: 120, typing: 3 },
      });
      expect(people[3]).toMatchObject({ devices: 0, day: null });
    });
  });

  it("shows a Manager only their own people, and an Employee gets a refusal", async () => {
    await withCustomer(async (query, a) => {
      const names = async (person: Person) => (await listFor(query, person)).people.map(({ name }) => name);
      expect(await names(a.people.lead)).toEqual(["employee Test", "lead Test"]);
      expect(
        await as(query, a.people.employee.signIn, () => refusal(query, "select public.people_day(current_date)")),
      ).toContain("forbidden");
    });
  });

  it("comes 50 at a time, in the order of names, and finds a part of a name", async () => {
    await withCustomer(async (query, a) => {
      await query(
        `insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status)
         select u.entity_id, app.new_user_number(), 'New', to_char(n, '000'), u.role_id, u.home_location_id, u.area_id, 'active'
         from public.users u, generate_series(1, 60) n where u.id = $1`,
        [a.people.employee.id],
      );
      const ask = (find: string | null, page: number) =>
        as(query, a.people.admin.signIn, async () => {
          const [row] = await query<{ list: People }>("select public.people_day($1, $2, $3) as list", [
            yesterday,
            find,
            page,
          ]);
          return { ...row!.list, people: row!.list.people.map(({ name }) => name) };
        });
      const [first, second] = [await ask(null, 1), await ask(null, 2)];
      expect(first).toMatchObject({ monitored: 67, found: 67 });
      expect([first.people.length, second.people.length]).toEqual([50, 17]);
      const all = [...first.people, ...second.people];
      expect(all).toEqual([...all].sort((one, two) => (one.toLowerCase() < two.toLowerCase() ? -1 : 1)));
      expect(new Set(all).size).toBe(67);
      expect(await ask(" OYEE ", 1)).toMatchObject({ monitored: 67, found: 1, people: ["employee Test"] });
      expect(await ask("%", 1)).toMatchObject({ found: 0, people: [] });
      expect((await ask(null, 9)).people).toEqual([]);
      expect((await ask(null, -1)).people).toHaveLength(50);
    });
  });

  it("leaves out people who have left, unless they still worked that day", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("10:00", "k") });
      await query("select app.job_summaries()");
      await query("update public.users set status = 'deactivated' where id = any ($1)", [
        [a.people.employee.id, a.people.outsider.id],
      ]);
      const names = async (day: string) => (await listFor(query, a.people.admin, day)).people.map(({ name }) => name);
      expect(await names(yesterday)).toContain("employee Test");
      expect(await names(yesterday)).not.toContain("outsider Test");
      expect(await names(dayBefore(1))).not.toContain("employee Test");
    });
  });

  it("says what each person is doing now", async () => {
    await withCustomer(async (query, a) => {
      const now = async () =>
        (await listFor(query, a.people.admin)).people.find(({ name }) => name === "employee Test")!.now;
      const lastMinute = async (state: string, ago = 3) => {
        await query("delete from public.activity_minutes where person_id = $1", [a.people.employee.id]);
        await query(
          `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state)
           values ($1, $2, $3, $4, $5, date_trunc('minute', now()) - $6 * interval '1 minute', $7)`,
          [a.id, a.devices.employee, a.people.employee.id, a.locations.head, a.areas.stores, ago, state],
        );
      };
      expect((await listFor(query, a.people.admin)).people.find(({ name }) => name === "lead Test")!.now).toBe(
        "no_device",
      );
      expect(await now()).toBe("offline");
      await online(query, a.devices.employee);
      expect(await now()).toBe("not_started");
      for (const [state, words] of [
        ["active", "working"],
        ["idle", "idle"],
        ["locked", "idle"],
        ["private", "private"],
      ] as const) {
        await lastMinute(state);
        expect(await now()).toBe(words);
      }
      // Just after midnight there is nothing of today yet, and they are working all the same.
      await query("update public.locations set time_zone = $2 where id = $1", [a.locations.head, zoneAtMidnight()]);
      await lastMinute("active", 14);
      expect(await now()).toBe("working");
      // The device is on, and nobody has used it for a while: signed out, or someone else is on it.
      await lastMinute("active", 16);
      expect(["offline", "not_started"]).toContain(await now());
      await query("update public.devices set ownership = 'employee', signed_in_account_id = null where id = $1", [
        a.devices.employee,
      ]);
      expect(await now()).toBe("not_in_account");
    });
  });
});

describe("someone with two devices", () => {
  it.each([
    ["active", "idle", "working"],
    ["active", "locked", "working"],
    ["private", "active", "private"],
    ["idle", "locked", "idle"],
  ])("is %s on one and %s on the other: %s, whichever sent its minutes last", async (one, other, words) => {
    await withCustomer(async (query, a) => {
      await query(
        "update public.devices set device_use = 'personal', person_id = $2, last_seen_at = now() where id = any ($1)",
        [[a.devices.employee, a.devices.stores], a.people.employee.id],
      );
      const minute = (device: string, state: string, ago: number) =>
        query(
          `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state)
           values ($1, $2, $3, $4, $5, date_trunc('minute', now()) - $6 * interval '1 minute', $7)`,
          [a.id, device, a.people.employee.id, a.locations.head, a.areas.stores, ago, state],
        );
      const now = async () =>
        (await listFor(query, a.people.admin)).people.find((p) => p.name === "employee Test")!.now;
      await minute(a.devices.employee, one, 4);
      await minute(a.devices.stores, other, 2);
      expect(await now()).toBe(words);
      await query("delete from public.activity_minutes where person_id = $1", [a.people.employee.id]);
      await minute(a.devices.employee, one, 2);
      await minute(a.devices.stores, other, 4);
      expect(await now()).toBe(words);
    });
  });
});

describe("one person's day", () => {
  it("has a slot for each 10 minutes with the kind that filled most of it, and its device", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.users set mode_override = 'background' where id = $1", [a.people.employee.id]);
      await query(
        `with g as (insert into public.productivity_groups (entity_id, verdict) values ($1, 'unproductive') returning id)
         insert into public.productivity_items (entity_id, group_id, kind, name) select $1, id, 'site', 'videos.example' from g`,
        [a.id],
      );
      await upload(query, "employee", {
        minutes: [
          ...minutes("10:00", "k".repeat(20)),
          ...minutes("10:20", "k........."),
          ...minutes("10:30", "p".repeat(10)),
          ...minutes("10:40", "l".repeat(10)),
          ...minutes("11:03", "m"),
        ],
        apps: [
          piece("10:00", "10:10", "Tally"),
          piece("10:10", "10:20", "Google Chrome", { title: "A film", address: "https://videos.example/film" }),
        ],
      });
      await query("select app.job_summaries()");
      const day = (await dayOf(query, a.people.admin, a.people.employee))!;
      expect(day.slots).toEqual(
        (
          [
            [600, "productive"],
            [610, "unproductive"],
            [620, "idle"],
            [630, "private"],
            [640, "locked"],
            [660, "neutral"],
          ] as const
        ).map(([minute, kind]) => ({ minute, kind, device: "DEV-001" })),
      );
      expect(day.hours).toEqual([
        { hour: 10, keys: 21 * 40, clicks: 0 },
        { hour: 11, keys: 0, clicks: 3 },
      ]);
      expect(day).toMatchObject({
        name: "employee Test",
        location: "Head",
        area: "Stores",
        teams: ["Desk"],
        mode: "background",
        own_mode: true,
        day: { state: "complete", productive: 10, unproductive: 10, private: 10, keys: 840, clicks: 3, mouse: 1 },
      });
      expect(day.devices).toMatchObject([{ number: "DEV-001", windows_name: "TEST-01", device_use: "personal" }]);
    });
  });

  it("lists each app and website once, longest first, with where most of its time went", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", {
        minutes: minutes("10:00", "k".repeat(30)),
        apps: [
          piece("10:00", "10:05", "Microsoft Excel", { title: "Prices.xlsx" }),
          piece("10:05", "10:17", "Microsoft Excel", { title: "Stock.xlsx" }),
          piece("10:17", "10:25", "Google Chrome", { address: "https://docs.example/a" }),
          piece("10:25", "10:26", "Google Chrome", { address: "https://docs.example/b" }),
          piece("10:26", "10:26:20", "Notepad"),
        ],
      });
      expect((await dayOf(query, a.people.admin, a.people.employee))!.apps).toEqual([
        { name: "Microsoft Excel", site: false, verdict: "neutral", detail: "Stock.xlsx", seconds: 1020, by: null },
        {
          name: "docs.example",
          site: true,
          verdict: "neutral",
          detail: "https://docs.example/a",
          seconds: 540,
          by: null,
        },
        { name: "Notepad", site: false, verdict: "neutral", detail: null, seconds: 20, by: null },
      ]);
    });
  });

  it("is one timeline across two devices, and the last 7 days end with the day before today", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.devices set device_use = 'multi_user' where id = $1", [a.devices.stores]);
      await query("delete from public.device_assignments where device_id = $1 and device_use = 'shared'", [
        a.devices.stores,
      ]);
      await account(query, a, a.devices.stores, "one", a.people.employee);
      await upload(query, "employee", { minutes: minutes("10:00", "k") });
      await upload(query, "stores", { minutes: minutes("10:10", "k", "one") });
      await upload(query, "stores", { minutes: minutes("10:10", "kkk", "one", dayBefore(6)) });
      await query("select app.job_summaries()");
      const day = (await dayOf(query, a.people.admin, a.people.employee, dayBefore(6)))!;
      expect(day.week.map((row) => row.day)).toEqual([0, 1, 2, 3, 4, 5, 6].map(dayBefore).reverse());
      expect(day.week[0]).toMatchObject({ worked: 3 });
      expect(day.week[6]).toMatchObject({ worked: 2 });
      expect(day.week[3]).toMatchObject({ worked: null });
      const both = (await dayOf(query, a.people.admin, a.people.employee))!;
      expect(both.slots.map((slot) => slot.device)).toEqual(["DEV-001", "DEV-002"]);
      expect(both.devices.map((device) => device.number)).toEqual(["DEV-001", "DEV-002"]);
    });
  });

  it("follows the clock of the person's own location", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.locations set time_zone = 'Asia/Dubai' where id = $1", [a.locations.head]);
      await upload(query, "employee", { minutes: minutes("10:00", "k") });
      const day = (await dayOf(query, a.people.admin, a.people.employee))!;
      expect(day.time_zone).toBe("Asia/Dubai");
      expect(day.slots).toMatchObject([{ minute: 8 * 60 + 30 }]);
    });
  });

  it("is empty without data, and nothing at all for someone the reader may not see", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      expect(await dayOf(query, a.people.admin, a.people.lead)).toMatchObject({ day: null, slots: [], apps: [] });
      expect(await dayOf(query, a.people.lead, a.people.outsider)).toBeNull();
      expect(await dayOf(query, a.people.admin, b.people.employee)).toBeNull();
      await query("update public.users set is_monitored = false where id = $1", [a.people.lead.id]);
      expect(await dayOf(query, a.people.admin, a.people.lead)).toBeNull();
      expect(
        await as(query, a.people.employee.signIn, () => refusal(query, "select public.person_day('1', current_date)")),
      ).toContain("forbidden");
    });
  });

  it("marks the alerts of the day, for those who read alerts and never for the person themselves", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("10:00", "kkk") });
      // The made-up customer has some of its own.
      await query("update public.alerts set fired_at = fired_at - interval '20 days' where entity_id = $1", [a.id]);
      const [rule] = await query<{ id: string }>("select id from public.rules where entity_id = $1", [a.id]);
      const alert = (person: Person | null, type: string, at: string, detail?: Row, day?: string) =>
        query(
          `insert into public.alerts (entity_id, person_id, type, fired_at, detail, rule_id, day)
           values ($1, $2, $3, $4, $5, $6, $7)`,
          [a.id, person?.id, type, `${at}+05:30`, detail, type === "rule" ? rule!.id : null, day],
        );
      await alert(a.people.employee, "rule", `${yesterday} 14:31`, { rule: "Night work", other: "stays" });
      await alert(a.people.employee, "late_login", `${yesterday} 10:00`);
      await alert(a.people.employee, "long_idle", `${dayBefore(1)} 23:59`);
      // Of someone who worked until midnight, and the same of the day before.
      await alert(a.people.employee, "unproductive_apps", `${dayBefore(-1)} 00:00`, undefined, yesterday);
      await alert(a.people.employee, "unproductive_apps", `${yesterday} 00:00`, undefined, dayBefore(1));
      await alert(a.people.admin, "late_login", `${yesterday} 10:00`);
      await alert(null, "device_silent", `${yesterday} 12:00`);
      const marks = async (reader: Person, whose = a.people.employee) =>
        (await dayOf(query, reader, whose))!.alerts as { at: string; type: string; rule: string | null }[] | null;
      expect((await marks(a.people.lead))!.map(({ at, ...alert }) => [new Date(at).toISOString(), alert])).toEqual([
        [`${yesterday}T04:30:00.000Z`, { type: "late_login", rule: null }],
        [`${yesterday}T09:01:00.000Z`, { type: "rule", rule: "Night work" }],
        [`${yesterday}T18:29:00.000Z`, { type: "unproductive_apps", rule: null }],
      ]);
      expect(await marks(a.people.owner, a.people.admin)).toHaveLength(1);
      expect(await marks(a.people.admin, a.people.admin)).toBeNull();
      await query(
        `delete from public.role_permissions g using public.users u
         where u.id = $1 and g.role_id = u.role_id and g.permission = 'alerts.view'`,
        [a.people.lead.id],
      );
      expect(await marks(a.people.lead)).toBeNull();
    });
  });

  it("tells how many apps there were after the first 200", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", {
        minutes: minutes("10:00", "k".repeat(210)),
        apps: Array.from({ length: 205 }, (_, n) =>
          piece(clock(600 + n), clock(601 + n), "Google Chrome", { address: `https://site-${n}.example/` }),
        ),
      });
      const day = (await dayOf(query, a.people.admin, a.people.employee))!;
      expect(day.apps).toHaveLength(200);
      expect(day.more_apps).toEqual({ count: 5, seconds: 300 });
    });
  });

  it("names the devices only to a reader who may open devices, on the timeline too", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("10:00", "k") });
      await query(
        "delete from public.role_permissions where permission = 'devices.view' and role_id = (select role_id from public.users where id = $1)",
        [a.people.lead.id],
      );
      expect((await dayOf(query, a.people.lead, a.people.employee))!.devices).toBeNull();
      expect((await dayOf(query, a.people.lead, a.people.employee))!.slots).toMatchObject([
        { minute: 600, device: null },
      ]);
      expect((await dayOf(query, a.people.admin, a.people.employee))!.devices).toHaveLength(1);
    });
  });
});
