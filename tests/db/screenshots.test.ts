import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, call, createPool, refusal, trial, type Query } from "./client";
import { account, at, dayBefore, minutes, orgA, piece, upload, yesterday } from "./device-data";
import { createCustomer, createTwoCustomers, keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

/** Customer A, with an account on the employee's device and on the Shared one. */
const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => {
    const a = await createCustomer(query, "Customer A", orgA);
    await account(query, a, a.devices.employee, "someone");
    await account(query, a, a.devices.stores, "counter");
    await work(query, a);
  });

type Shot = Partial<{
  id: string;
  kind: string;
  at: Date;
  account: string;
  screen: number | null;
  bytes: number;
  small: number;
  blurred: boolean;
  reason: string;
}>;
const linkCall = "public.device_upload_link($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)";
const linkValues = (device: string, shot: Shot) => [
  keyOf(orgA, device),
  shot.id ?? randomUUID(),
  shot.kind ?? "screenshot",
  shot.at ?? at("10:05:20"),
  printOf(shot.account ?? (device === "stores" ? "counter" : "someone")),
  shot.screen === undefined ? 1 : shot.screen,
  shot.bytes ?? 240_000,
  shot.small ?? 9_000,
  shot.blurred ?? false,
  shot.reason ?? "schedule",
];
type Link = { done: boolean; path?: string; thumb_path?: string };
const link = (query: Query, device: string, shot: Shot = {}) =>
  as(query, null, () => call<Link>(query, linkCall, linkValues(device, shot)));
const linkRefusal = (query: Query, device: string, shot: Shot) =>
  as(query, null, () => refusal(query, `select ${linkCall}`, linkValues(device, shot)));
const done = (query: Query, device: string, id: string) =>
  as(query, null, () =>
    call<{ saved: boolean }>(query, "public.device_media_done($1, $2)", [keyOf(orgA, device), id]).then(
      (it) => it.saved,
    ),
  );
/** A picture that is taken, sent and saved. */
const take = async (query: Query, device: string, shot: Shot = {}) => {
  const id = shot.id ?? randomUUID();
  await link(query, device, { ...shot, id });
  expect(await done(query, device, id)).toBe(true);
};

const allow = (query: Query, person: Person, right = "screenshots.view") =>
  query(
    `insert into public.role_permissions (entity_id, role_id, permission)
     select entity_id, role_id, $2 from public.users where id = $1`,
    [person.id, right],
  );

type Day = null | {
  choices: { key: string; name: string }[];
  key: string;
  name: string;
  time_zone: string;
  expired: boolean;
  off: boolean;
  blur: boolean;
  setting: null | { level: string; minutes: number };
  hour: number;
  hours: { hour: number; shots: number }[];
  screens: { device: string; screen: number }[];
  shots: {
    id: string;
    at: string;
    device: string;
    screen: number;
    thumb_path: string;
    blurred: boolean;
    idle: boolean;
    app: string | null;
    title: string | null;
  }[];
  locked: { from: string; minutes: number; device: string }[];
};
const dayCall = "public.shots_day($1, $2, $3)";
const dayOf = (query: Query, by: Person, who: string | null, day = yesterday, hour: number | null = null) =>
  as(query, by.signIn, () => call<Day>(query, dayCall, [who, day, hour]));
const numberOf = async (query: Query, person: Person) =>
  (await query<{ user_number: string }>("select user_number from public.users where id = $1", [person.id]))[0]!
    .user_number;
const links = (query: Query, by: Person, ids: string[]) =>
  as(query, by.signIn, () => call<{ id: string; path: string }[]>(query, "public.media_link('screenshot', $1)", [ids]));
const shotsIn = (query: Query) =>
  query<{ id: string; file_path: string; thumb_path: string; is_blurred: boolean; person_id: string | null }>(
    "select * from public.screenshots order by taken_at, screen_no",
  );
/** What the clean-up step is told to delete, now or later. */
const waiting = async (query: Query) =>
  (await query<{ path: string }>("select path from app.old_files order by path")).map(({ path }) => path);

describe("sending a screenshot", () => {
  it("gets a place of its own in the customer's folder, and the picture is there once the device says so", async () => {
    await withCustomer(async (query, a) => {
      const id = randomUUID();
      const month = yesterday.slice(0, 7);
      const place = await link(query, "employee", { id });
      expect(place).toEqual({
        done: false,
        path: expect.stringMatching(new RegExp(`^${a.id}/${a.devices.employee}/${month}/[0-9a-f-]{36}\\.webp$`)),
        thumb_path: expect.stringMatching(new RegExp(`^${a.id}/${a.devices.employee}/${month}/[0-9a-f-]{36}\\.webp$`)),
      });
      expect(place.path).not.toBe(place.thumb_path);
      expect(await shotsIn(query)).toHaveLength(1); // the made-up customer's own
      expect(await done(query, "employee", id)).toBe(true);
      const [, shot] = await shotsIn(query);
      expect(shot).toMatchObject({
        device_id: a.devices.employee,
        person_id: a.people.employee.id,
        area_id: a.areas.stores,
        taken_at: at("10:05:20"),
        screen_no: 1,
        file_path: place.path,
        thumb_path: place.thumb_path,
        bytes: 240_000,
        reason: "schedule",
        is_blurred: false,
      });
    });
  });

  it("can be repeated: the same picture keeps its place and is saved once", async () => {
    await withCustomer(async (query) => {
      const id = randomUUID();
      const first = await link(query, "employee", { id });
      expect(await link(query, "employee", { id })).toEqual(first);
      expect(await done(query, "employee", id)).toBe(true);
      expect(await done(query, "employee", id)).toBe(true);
      expect(await link(query, "employee", { id })).toEqual({ done: true });
      expect(await shotsIn(query)).toHaveLength(2);
      // The file that arrived is the one that was named last.
      const other = randomUUID();
      const place = await link(query, "employee", { id: other, at: at("10:07") });
      expect(await link(query, "employee", { id: other, at: at("10:07"), bytes: 777, blurred: true })).toEqual(place);
      expect(await done(query, "employee", other)).toBe(true);
      expect((await shotsIn(query))[2]).toMatchObject({ bytes: 777, is_blurred: true });
    });
  });

  it("says that it isn't saved when no place was asked for, or it was given up a day later", async () => {
    await withCustomer(async (query) => {
      expect(await done(query, "employee", randomUUID())).toBe(false);
      const id = randomUUID();
      const first = await link(query, "employee", { id });
      await query("update app.uploads set started_at = started_at - interval '25 hours' where media_id = $1", [id]);
      await query("select app.job_files()");
      expect(await waiting(query)).toEqual([first.path, first.thumb_path].sort());
      // Not yet: the last link that the device got can still work for some minutes.
      expect(await asServer(query, () => call<string[]>(query, "public.files_to_delete()"))).toEqual([]);
      expect(await done(query, "employee", id)).toBe(false);
      // Asking again gives a new place, because the old files are being deleted.
      expect((await link(query, "employee", { id })).path).not.toBe(first.path);
    });
  });

  it("is only for the device that asked for the place", async () => {
    await withCustomer(async (query) => {
      const id = randomUUID();
      await link(query, "employee", { id });
      expect(await done(query, "stores", id)).toBe(false);
      expect(await shotsIn(query)).toHaveLength(1);
    });
  });

  it("refuses what isn't a screenshot from the last 10 days", async () => {
    await withCustomer(async (query) => {
      const wrong: Shot[] = [
        { kind: "page" },
        { reason: "curious" },
        { screen: 0 },
        { screen: 17 },
        { screen: null },
        { bytes: 0 },
        { bytes: 10_000_001 },
        { small: 0 },
        { small: 200_001 },
        { at: new Date(Date.now() + 120_000) },
        { at: at("10:00", dayBefore(11)) },
      ];
      for (const shot of wrong)
        expect(await linkRefusal(query, "employee", shot), JSON.stringify(shot)).toBe("invalid");
    });
  });

  it("refuses a device that isn't set up, one that waits for a seat, and a key that is cancelled", async () => {
    await withCustomer(async (query, a) => {
      expect(await linkRefusal(query, "unassigned", {})).toBe("invalid");
      // One seat for two devices.
      await query("update public.subscriptions set device_seats = 1 where entity_id = $1", [a.id]);
      await query("update public.devices set seat_state = 'waiting' where id = $1", [a.devices.stores]);
      expect(await linkRefusal(query, "stores", {})).toBe("invalid");
      await query("update public.device_keys set cancelled_at = now() where device_id = $1", [a.devices.employee]);
      expect(await linkRefusal(query, "employee", {})).toBe("forbidden");
      expect(
        await as(query, null, () => refusal(query, "select public.device_media_done('nobody', $1)", [randomUUID()])),
      ).toBe("forbidden");
    });
  });

  it("refuses a private account on an employee's own device, and a person who isn't monitored", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.users set is_monitored = false where id = $1", [a.people.employee.id]);
      expect(await linkRefusal(query, "employee", {})).toBe("invalid");
      await query("update public.users set is_monitored = true where id = $1", [a.people.employee.id]);
      await query("update public.device_assignments set ownership = 'employee' where device_id = $1", [
        a.devices.employee,
      ]);
      expect(await linkRefusal(query, "employee", {})).toBe("invalid");
      await query(
        "update public.device_accounts set is_work_account = true where device_id = $1 and name = 'someone'",
        [a.devices.employee],
      );
      expect((await link(query, "employee")).done).toBe(false);
    });
  });

  it("refuses a picture from Private time, whichever arrives first", async () => {
    await withCustomer(async (query, a) => {
      const early = randomUUID();
      await link(query, "employee", { id: early });
      await take(query, "employee", { at: at("10:06:20") });
      const [, saved] = await shotsIn(query);
      expect(await links(query, a.people.owner, [saved!.id])).toHaveLength(1);
      await upload(query, "employee", { minutes: minutes("10:05", "pp") });
      expect(await linkRefusal(query, "employee", {})).toBe("invalid");
      expect(
        await as(query, null, () =>
          refusal(query, "select public.device_media_done($1, $2)", [keyOf(orgA, "employee"), early]),
        ),
      ).toBe("invalid");
      // The one that came before the minute is gone, and its files go once the upload link has ended.
      expect(await shotsIn(query)).toHaveLength(1);
      expect(await waiting(query)).toEqual([saved!.file_path, saved!.thumb_path].sort());
      expect(
        (await dayOf(query, a.people.owner, await numberOf(query, a.people.employee), yesterday, 10))!.shots,
      ).toEqual([]);
      expect(await links(query, a.people.owner, [saved!.id])).toEqual([]);
    });
  });

  it("refuses what the settings had ruled out when it was taken, whatever was saved since", async () => {
    await withCustomer(async (query, a) => {
      const values = [a.id, a.people.employee.id];
      const set = (what: string) =>
        query(`update public.capture_settings set ${what} where entity_id = $1 and person_id = $2`, values);
      // Off from 9:00 to 11:00, then blurred.
      await query(
        `insert into public.capture_settings (entity_id, level, person_id, shot_minutes, shots_off, updated_at)
         values ($1, 'person', $2, 5, true, $3)`,
        [...values, at("09:00")],
      );
      expect(await linkRefusal(query, "employee", { at: at("10:05") })).toBe("invalid");
      // The device has 2 minutes to hear of it.
      expect((await link(query, "employee", { at: at("09:01") })).done).toBe(false);
      expect((await link(query, "employee", { at: at("08:59") })).done).toBe(false);
      await set("shot_minutes = 10");
      expect(await linkRefusal(query, "employee", { at: at("10:05") })).toBe("invalid");
      await set("shots_off = false, blur = true");
      await query("alter table public.capture_settings disable trigger touch");
      await query("update app.capture_past set until_at = $1 where entity_id = $2", [at("11:00"), a.id]);
      await set(`updated_at = '${at("11:00").toISOString()}'`);
      await query("delete from app.capture_past where until_at = now()");
      expect(await linkRefusal(query, "employee", { at: at("10:05") })).toBe("invalid");
      expect(await linkRefusal(query, "employee", { at: at("11:05") })).toBe("invalid");
      expect((await link(query, "employee", { at: at("11:05"), blurred: true })).done).toBe(false);
      // Taking the setting away doesn't change what held before.
      await query("delete from public.capture_settings where entity_id = $1 and person_id = $2", values);
      expect(await linkRefusal(query, "employee", { at: at("11:05") })).toBe("invalid");
      expect(await linkRefusal(query, "employee", { at: at("10:05") })).toBe("invalid");
      expect((await link(query, "employee", { at: new Date() })).done).toBe(false);
    });
  });

  it("gives one device 1,500 links, and then lets it wait", async () => {
    await withCustomer(async (query, a) => {
      await query("insert into app.limits (key, hits) values ($1, 1499)", [`files ${a.devices.employee}`]);
      await link(query, "employee");
      expect(await linkRefusal(query, "employee", {})).toBe("limit_reached");
      expect((await link(query, "stores")).done).toBe(false);
    });
  });
});

describe("a day's screenshots", () => {
  it("come one hour at a time, with what was in front and whether the person was idle", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", {
        minutes: minutes("10:00", `kkkkkkkkkkkkkkkkkkkk${".".repeat(20)}`),
        apps: [piece("10:00", "10:08", "Tally", { title: "Day Book" }), piece("10:08", "10:40", "Microsoft Excel")],
      });
      await take(query, "employee", { at: at("10:05:20") });
      await take(query, "employee", { at: at("10:30:20"), blurred: true });
      await take(query, "employee", { at: at("10:30:20"), screen: 2 });
      await take(query, "employee", { at: at("14:00") });
      const number = await numberOf(query, a.people.employee);
      const day = (await dayOf(query, a.people.owner, number))!;
      expect(day).toMatchObject({
        key: number,
        name: "employee Test",
        time_zone: "Asia/Kolkata",
        expired: false,
        off: false,
        blur: false,
        setting: { level: "default", minutes: 5 },
        // The first hour that has any.
        hour: 10,
        hours: [
          { hour: 10, shots: 3 },
          { hour: 14, shots: 1 },
        ],
        screens: [
          { device: "DEV-001", screen: 1 },
          { device: "DEV-001", screen: 2 },
        ],
      });
      expect(day.shots).toMatchObject([
        { device: "DEV-001", screen: 1, blurred: false, idle: false, app: "Tally", title: "Day Book" },
        { device: "DEV-001", screen: 1, blurred: true, idle: true, app: "Microsoft Excel", title: null },
        { device: "DEV-001", screen: 2, blurred: false, idle: true, app: "Microsoft Excel", title: null },
      ]);
      expect(new Date(day.shots[0]!.at)).toEqual(at("10:05:20"));
      expect((await dayOf(query, a.people.owner, number, yesterday, 14))!.shots).toHaveLength(1);
      expect((await dayOf(query, a.people.owner, number, yesterday, 11))!.shots).toEqual([]);
      expect((await dayOf(query, a.people.owner, number, dayBefore(1)))!).toMatchObject({ hours: [], shots: [] });
    });
  });

  it("open at the first hour of that day, not at the one after midnight that ends it", async () => {
    await withCustomer(async (query, a) => {
      await query("delete from public.shifts where entity_id = $1", [a.id]);
      await query(
        "insert into public.shifts (entity_id, team_id, name, starts, ends) values ($1, $2, 'General', '09:30', '18:30')",
        [a.id, a.teams.desk],
      );
      await take(query, "employee", { at: at("10:05", dayBefore(2)) });
      await take(query, "employee", { at: at("00:30", dayBefore(1)) });
      const day = (await dayOf(query, a.people.owner, await numberOf(query, a.people.employee), dayBefore(2)))!;
      expect([day.hour, day.hours.map(({ hour }) => hour)]).toEqual([10, [10, 0]]);
    });
  });

  it("say where one was due while the screen was locked", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", {
        // 4 minutes are too short for one to be due every 5.
        minutes: [...minutes("10:00", "kkllllkk"), ...minutes("10:50", `kk${"l".repeat(30)}`)],
      });
      const number = await numberOf(query, a.people.employee);
      const day = (await dayOf(query, a.people.owner, number))!;
      expect(day).toMatchObject({
        hour: 10,
        hours: [
          { hour: 10, shots: 0 },
          { hour: 11, shots: 0 },
        ],
      });
      expect(day.locked).toMatchObject([{ minutes: 8, device: "DEV-001" }]);
      // Night work and locked nights count too, and a stretch counts as a whole when it crosses the hour.
      await upload(query, "employee", {
        minutes: [...minutes("02:57", "llllll"), ...minutes("20:00", "l".repeat(100))],
      });
      await take(query, "employee", { at: at("23:59:50") });
      await take(query, "employee", { at: at("00:00:10") });
      const whole = (await dayOf(query, a.people.owner, number))!;
      expect(whole.hour).toBe(0);
      expect(whole.hours.map(({ hour, shots }) => [hour, shots])).toEqual([
        [0, 1],
        [2, 0],
        [3, 0],
        [10, 0],
        [11, 0],
        [20, 0],
        [21, 0],
        [23, 1],
      ]);
      expect((await dayOf(query, a.people.owner, number, yesterday, 3))!.locked).toMatchObject([{ minutes: 3 }]);
      expect(new Date(day.locked[0]!.from)).toEqual(at("10:52"));
      expect((await dayOf(query, a.people.owner, number, yesterday, 11))!.locked).toMatchObject([{ minutes: 22 }]);
      await query(
        "insert into public.capture_settings (entity_id, level, person_id, shot_minutes) values ($1, 'person', $2, 90)",
        [a.id, a.people.employee.id],
      );
      expect((await dayOf(query, a.people.owner, number, yesterday, 20))!.locked).toMatchObject([{ minutes: 60 }]);
      expect((await dayOf(query, a.people.owner, number, yesterday, 10))!.locked).toEqual([]);
      await query("update public.capture_settings set shots_off = true where person_id = $1", [a.people.employee.id]);
      expect(await dayOf(query, a.people.owner, number)).toMatchObject({ off: true, locked: [] });
    });
  });

  it("of a shared device stand under the device, because nobody is credited", async () => {
    await withCustomer(async (query, a) => {
      await take(query, "stores");
      const day = (await dayOf(query, a.people.owner, "DEV-002"))!;
      expect(day).toMatchObject({ key: "DEV-002", name: "DEV-002 · TEST-02", setting: { minutes: 15 } });
      expect(day.shots).toHaveLength(1);
      // Someone's own device has no list of its own: its pictures are the person's.
      expect(await dayOf(query, a.people.owner, "DEV-001")).toBeNull();
      expect(day.choices.map(({ key }) => key)).toContain("DEV-002");
      expect(day.choices.map(({ key }) => key)).not.toContain("DEV-001");
      expect(day.choices.map(({ key }) => key)).not.toContain("DEV-003");
    });
  });

  it("of nobody are shown to those who see the place where they were taken, wherever the device is now", async () => {
    await withCustomer(async (query, a) => {
      const { lead, owner } = a.people;
      await allow(query, lead);
      await take(query, "stores");
      const [, saved] = await shotsIn(query);
      const scope = (places: string[]) =>
        query("select set_config('test.places', $1, true)", [`{${places.join(",")}}`]);
      await query(`create or replace function app.my_scope_area_ids() returns uuid[] language sql stable
        as $$ select current_setting('test.places')::uuid[] $$`);
      const other = Object.values(a.areas).find((area) => area !== a.areas.stores)!;
      const deviceOf = async (by: Person) => {
        const day = await dayOf(query, by, "DEV-002");
        return day && { shots: day.shots.length, links: (await links(query, by, [saved!.id])).length };
      };
      await scope([a.areas.stores]);
      expect(await deviceOf(lead)).toEqual({ shots: 1, links: 1 });
      await scope([other]);
      expect(await deviceOf(lead)).toBeNull();
      // The device moves to a place that the lead sees. What was taken before stays out of sight.
      await query(
        "update public.devices set area_id = $2, location_id = (select location_id from public.areas where id = $2) where id = $1",
        [a.devices.stores, other],
      );
      expect(await deviceOf(lead)).toEqual({ shots: 0, links: 0 });
      await scope([a.areas.stores]);
      expect(await deviceOf(lead)).toEqual({ shots: 1, links: 1 });
      // It becomes someone's own device. The day is still there.
      await query("update public.devices set device_use = 'personal', person_id = $2 where id = $1", [
        a.devices.stores,
        owner.id,
      ]);
      expect(await deviceOf(lead)).toEqual({ shots: 1, links: 1 });
      expect(await dayOf(query, lead, "DEV-002", dayBefore(5))).toBeNull();
    });
  });

  it("of someone who left are still there, though not in the list", async () => {
    await withCustomer(async (query, a) => {
      await take(query, "employee");
      const number = await numberOf(query, a.people.employee);
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.employee.id]);
      expect((await dayOf(query, a.people.owner, number))!.shots).toHaveLength(1);
      expect((await dayOf(query, a.people.owner, null))!.choices.map(({ key }) => key)).not.toContain(number);
    });
  });

  it("need the right to screenshots, and show only whom the reader may see", async () => {
    await withCustomer(async (query, a) => {
      await take(query, "employee");
      const { lead, manager, admin, owner, employee, outsider } = a.people;
      const [, saved] = await shotsIn(query);
      const number = await numberOf(query, employee);
      for (const person of [admin, lead, employee])
        expect(await as(query, person.signIn, () => refusal(query, `select ${dayCall}`, [number, yesterday, 10]))).toBe(
          "forbidden",
        );
      expect(await as(query, admin.signIn, () => refusal(query, "select public.media_link('screenshot', '{}')"))).toBe(
        "forbidden",
      );
      await allow(query, lead);
      expect((await dayOf(query, lead, number))!.shots).toHaveLength(1);
      expect(await links(query, lead, [saved!.id])).toHaveLength(1);
      expect(await dayOf(query, lead, await numberOf(query, outsider))).toBeNull();
      const seen = (await dayOf(query, lead, null))!;
      expect(seen.key).toBe(seen.choices[0]!.key);
      expect(seen.choices.map(({ name }) => name).sort()).toEqual(["employee Test", "lead Test"]);
      // The owner sees everyone, and rows can be read only by those who may see them.
      expect((await dayOf(query, owner, number))!.shots).toHaveLength(1);
      const rows = (by: Person) =>
        as(query, by.signIn, () => query("select id from public.screenshots where id = $1", [saved!.id]));
      expect(await rows(owner)).toHaveLength(1);
      expect(await rows(admin)).toEqual([]);
      await query("delete from public.team_members where user_id = $1", [employee.id]);
      expect(await dayOf(query, lead, number)).toBeNull();
      expect(await links(query, lead, [saved!.id])).toEqual([]);
      void manager;
    });
  });

  it("older than 3 years are neither shown nor opened", async () => {
    await withCustomer(async (query, a) => {
      await query("select app.make_slices((current_date - interval '4 years')::date, current_date)");
      await take(query, "employee");
      const [, saved] = await shotsIn(query);
      await query("update public.screenshots set taken_at = taken_at - interval '3 years 2 days' where id = $1", [
        saved!.id,
      ]);
      const [{ day }] = (await query<{ day: string }>(
        "select ((taken_at at time zone 'Asia/Kolkata')::date)::text as day from public.screenshots where id = $1",
        [saved!.id],
      )) as [{ day: string }];
      const number = await numberOf(query, a.people.employee);
      expect(await dayOf(query, a.people.owner, number, day)).toMatchObject({ expired: true, hours: [], shots: [] });
      expect(await links(query, a.people.owner, [saved!.id])).toEqual([]);
    });
  });
});

describe("blurring a screenshot", () => {
  const blurCall = "public.screenshot_blur($1, $2)";
  type Places = { blur: string; path: string; thumb_path: string; new_path: string; new_thumb_path: string };
  const start = (query: Query, by: Person, shot: string, reason = "Bank password visible") =>
    as(query, by.signIn, () => call<Places>(query, blurCall, [shot, reason]));
  const startRefusal = (query: Query, by: Person, shot: string, reason = "Bank password visible") =>
    as(query, by.signIn, () => refusal(query, `select ${blurCall}`, [shot, reason]));
  const finish = (query: Query, blur: string) =>
    asServer(query, () => call<boolean>(query, "public.screenshot_blurred($1, 5000)", [blur]));

  it("puts the blurred copy in its place, and the original is deleted", async () => {
    await withCustomer(async (query, a) => {
      await take(query, "employee");
      const [, before] = await shotsIn(query);
      const places = await start(query, a.people.owner, before!.id);
      expect(places).toMatchObject({ path: before!.file_path, thumb_path: before!.thumb_path });
      // Until the copy is there, nothing changes. If it never comes, its files are cleaned up.
      expect((await shotsIn(query))[1]).toMatchObject({ is_blurred: false, file_path: before!.file_path });
      expect(await waiting(query)).toEqual([places.new_path, places.new_thumb_path].sort());

      expect(await finish(query, places.blur)).toBe(true);
      expect((await shotsIn(query))[1]).toMatchObject({
        id: before!.id,
        is_blurred: true,
        blur_reason: "Bank password visible",
        file_path: places.new_path,
        thumb_path: places.new_thumb_path,
        bytes: 5000,
      });
      expect(await waiting(query)).toEqual([before!.file_path, before!.thumb_path].sort());
      const [entry] = await query(
        "select actor_id, action, detail from public.audit_log where entity_id = $1 and action like 'Blur%'",
        [a.id],
      );
      expect(entry).toEqual({
        actor_id: a.people.owner.id,
        action: "Blur",
        detail: "Blurred one screenshot · reason: Bank password visible",
      });
      // It can't be done twice or undone.
      expect(await startRefusal(query, a.people.owner, before!.id)).toBe("not_found");
      expect(await finish(query, places.blur)).toBe(false);
    });
  });

  it("is the Super Admin's alone, with a reason", async () => {
    await withCustomer(async (query, a) => {
      await take(query, "employee");
      const [, shot] = await shotsIn(query);
      await allow(query, a.people.admin);
      expect(await startRefusal(query, a.people.admin, shot!.id)).toBe("forbidden");
      expect(await startRefusal(query, a.people.owner, shot!.id, "  ")).toBe("invalid: reason");
      expect(await startRefusal(query, a.people.owner, randomUUID())).toBe("not_found");
      expect(
        await as(query, a.people.owner.signIn, () =>
          refusal(query, "select public.screenshot_blurred($1, 5)", [randomUUID()]),
        ),
      ).toMatch(/permission denied/);
    });
  });

  it("wins once when two people blur the same picture", async () => {
    await withCustomer(async (query, a) => {
      await take(query, "employee");
      const [, shot] = await shotsIn(query);
      const [one, two] = [await start(query, a.people.owner, shot!.id), await start(query, a.people.owner, shot!.id)];
      expect(await finish(query, one.blur)).toBe(true);
      expect(await finish(query, two.blur)).toBe(false);
      expect((await shotsIn(query))[1]!.file_path).toBe(one.new_path);
      expect(await waiting(query)).toEqual(
        [shot!.file_path, shot!.thumb_path, two.new_path, two.new_thumb_path].sort(),
      );
    });
  });

  it("can't reach another customer's picture", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      const [theirs] = await query<{ id: string }>("select id from public.screenshots where entity_id = $1", [b.id]);
      expect(await startRefusal(query, a.people.owner, theirs!.id)).toBe("not_found");
      expect(await links(query, a.people.owner, [theirs!.id])).toEqual([]);
    });
  });
});

describe("cleaning up files", () => {
  it("names those that are due, and forgets them once they are gone", async () => {
    await withCustomer(async (query) => {
      await query(
        "insert into app.old_files (path, delete_after) values ('a/1.jpg', now()), ('a/2.jpg', now() + interval '1 hour')",
      );
      const due = () => asServer(query, () => call<string[]>(query, "public.files_to_delete()"));
      expect(await due()).toEqual(["a/1.jpg"]);
      await asServer(query, () => query("select public.files_deleted('{a/1.jpg,a/2.jpg}')"));
      expect(await due()).toEqual([]);
      // The one that isn't due yet is deleted again when it is: its upload link may still have been open.
      expect(await waiting(query)).toEqual(["a/2.jpg"]);
    });
  });
});
