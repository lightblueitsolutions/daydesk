import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, type Query, type Row } from "./client";
import { account, dayBefore, minutes, piece, upload as send, withDevicesOn, yesterday } from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import { create, exclude, include, list, marksOf, namesOn, put, read, say, upload, type Since } from "./profile-calls";
import type { Customer, Person } from "./two-customers";

// Profiles that say what is in them and who they apply to, as rules do (the owner's wish of 25 December 2026).
const pool = createPool();
afterAll(() => pool.end());
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    await query("delete from public.productivity_profiles where entity_id = $1", [a.id]);
    await work(query, a);
  });
const withTwo = withTwoCustomers(pool);

const sums = (query: Query) => query("select app.job_summaries()");
type Split = { p: number; n: number; u: number };
const ofPerson = async (query: Query, person: Person, day = yesterday) =>
  (
    await query<Split>(
      `select productive_min as p, neutral_min as n, unproductive_min as u from public.daily_summaries
       where person_id = $1 and day = $2`,
      [person.id, day],
    )
  )[0];
const ofDevice = async (query: Query, device: string, day = yesterday) =>
  (
    await query<Split>(
      `select productive_min as p, neutral_min as n, unproductive_min as u from public.daily_summaries
       where device_id = $1 and day = $2`,
      [device, day],
    )
  )[0];
const video = (from: string, to: string, more: Row = {}) =>
  piece(from, to, "Google Chrome", { address: "https://www.youtube.com/watch", ...more });
/** Ten minutes in an app that is on no list, and ten on YouTube, by the employee on the device of their own. */
const workedYesterday = async (query: Query) => {
  await send(query, "employee", {
    minutes: minutes("10:00", "k".repeat(20)),
    apps: [piece("10:00", "10:10", "Stock Keeper"), video("10:10", "10:20")],
  });
  await sums(query);
};
/** The same on the shared device in Stores, where nobody has a name. */
const workedAtTheCounter = async (query: Query) => {
  await send(query, "stores", {
    minutes: minutes("10:00", "k".repeat(20), "counter"),
    apps: [
      { ...piece("10:00", "10:10", "Stock Keeper"), account: minutes("10:00", "k", "counter")[0]!.account },
      { ...video("10:10", "10:20"), account: minutes("10:00", "k", "counter")[0]!.account },
    ],
  });
  await sums(query);
};
/** The day of yesterday again on each of so many days before it, as if it had been worked then. */
const daysBefore = async (query: Query, days: number) => {
  await query("delete from public.daily_summaries where day < $1", [yesterday]);
  await query(
    `insert into public.daily_summaries (entity_id, person_id, device_id, area_id, day, state, worked_min, productive_min, neutral_min,
       unproductive_min, team_ids, apps, app_min, lists, list_levels, on_device, devices, app_device, placed_in)
     select entity_id, person_id, device_id, area_id, day - n, state, worked_min, productive_min, neutral_min, unproductive_min,
       team_ids, apps, app_min, lists, list_levels, on_device, devices, app_device, placed_in
     from public.daily_summaries, generate_series(1, $1::int) n where day = $2`,
    [days, yesterday],
  );
};
/** The first day, of a person, on which YouTube counts as unproductive. */
const firstBadDay = async (query: Query, person: Person) =>
  (
    await query<{ day: string | null }>(
      "select min(day)::text as day from public.daily_summaries where person_id = $1 and unproductive_min > 0",
      [person.id],
    )
  )[0]!.day;
const today = async (query: Query) =>
  (await query<{ day: string }>("select (now() at time zone 'Asia/Kolkata')::date::text as day"))[0]!.day;

describe("who a profile applies to", () => {
  it("is the whole company, a location, an area, a team, a device or a person, and the closest one decides", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await workedYesterday(query);
      const verdict = async () => {
        const day = (await ofPerson(query, employee))!;
        return day.u ? "unproductive" : day.p ? "productive" : "neutral";
      };
      await say(query, admin, "company", "youtube.com", "unproductive");
      expect(await verdict()).toBe("unproductive");
      let says = "unproductive";
      // From the widest to the closest. Each says the opposite of the one before, and is believed.
      for (const [kind, target] of [
        ["all", null],
        ["location", a.locations.head],
        ["area", a.areas.stores],
        ["team", a.teams.desk],
        ["device", a.devices.employee],
        ["person", employee.id],
      ] as const) {
        says = says === "productive" ? "unproductive" : "productive";
        await create(query, admin, `For one ${kind}`, [include(kind, target)], { "youtube.com": says });
        expect(await verdict(), kind).toBe(says);
      }
      // What the closest one doesn't name follows the next.
      await create(query, admin, "Another for the team", [include("team", a.teams.desk)], {
        "Stock Keeper": "productive",
      });
      expect(await ofPerson(query, employee)).toEqual({ p: 10, n: 0, u: 10 });
    });
  });

  it("can be the same area in several locations, without one person or team", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee, outsider, lead } = a.people;
      const covers = async (scope: Row[]) =>
        (
          await asked<{ people: Row[] }>(query, admin, "public.profile_preview($1)", [JSON.stringify(scope)])
        ).people.map(({ id }) => id);
      expect(
        new Set(await covers([include("same_area", a.areas.sales, [a.locations.head, a.locations.branch])])),
      ).toEqual(new Set([a.people.manager.id, lead.id, outsider.id]));
      const profile = await create(
        query,
        admin,
        "Everyone but one",
        [include("location", a.locations.head), exclude("team", a.teams.desk)],
        { "youtube.com": "unproductive" },
      );
      await workedYesterday(query);
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 20, u: 0 });
      await put(query, admin, profile, { scope: [include("location", a.locations.head)] });
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 10, u: 10 });
      await put(query, admin, profile, {
        scope: [include("location", a.locations.head), exclude("person", employee.id)],
      });
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 20, u: 0 });
    });
  });

  it("between two that are equally close, the more allowing one wins, but a name beats 'everything else'", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await workedYesterday(query);
      const scope = [include("team", a.teams.desk)];
      await create(query, admin, "One", scope, { "youtube.com": "unproductive" });
      const two = await create(query, admin, "Two", scope, { "youtube.com": "neutral" });
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 20, u: 0 });
      await put(query, admin, two, {
        changes: [
          { name: "youtube.com", verdict: null },
          { kind: "rest", name: "*", verdict: "productive" },
        ],
      });
      expect(await ofPerson(query, employee)).toEqual({ p: 10, n: 0, u: 10 });
    });
  });
});

describe("a shared device", () => {
  it("follows its own profile, then that of its area and location, then the company's list", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const { stores } = a.devices;
      await workedAtTheCounter(query);
      expect(await ofDevice(query, stores)).toEqual({ p: 0, n: 20, u: 0 });
      await say(query, admin, "company", "youtube.com", "productive");
      expect(await ofDevice(query, stores)).toEqual({ p: 10, n: 10, u: 0 });
      await create(query, admin, "Head office", [include("location", a.locations.head)], {
        "youtube.com": "unproductive",
      });
      expect(await ofDevice(query, stores)).toEqual({ p: 0, n: 10, u: 10 });
      await create(query, admin, "Stores", [include("area", a.areas.stores)], { "youtube.com": "neutral" });
      expect(await ofDevice(query, stores)).toEqual({ p: 0, n: 20, u: 0 });
      const billing = await create(query, admin, "Billing", [include("device", stores)], {
        "youtube.com": "unproductive",
        "Stock Keeper": "productive",
      });
      expect(await ofDevice(query, stores)).toEqual({ p: 10, n: 0, u: 10 });
      // A team is about people. The device has none that anyone knows.
      await create(query, admin, "Desk", [include("team", a.teams.desk)], { "youtube.com": "productive" });
      expect(await ofDevice(query, stores)).toEqual({ p: 10, n: 0, u: 10 });
      await put(query, admin, billing, { scope: [include("area", a.areas.stores), exclude("device", stores)] });
      expect(await ofDevice(query, stores)).toEqual({ p: 0, n: 20, u: 0 });
    });
  });

  it("and one that several people use: each day follows the device where the person sat", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      const { stores } = a.devices;
      // The employee has a device of their own, and signs in at the counter in the afternoon.
      await query("update public.devices set device_use = 'multi_user' where id = $1", [stores]);
      await query("delete from public.device_assignments where device_id = $1 and ends_at is not null", [stores]);
      await account(query, a, stores, "mine", employee);
      await send(query, "employee", { minutes: minutes("10:00", "k".repeat(10)), apps: [video("10:00", "10:10")] });
      const [there] = minutes("14:00", "k", "mine");
      await send(query, "stores", {
        minutes: minutes("14:00", "k".repeat(5), "mine"),
        apps: [{ ...video("14:00", "14:05"), account: there!.account }],
      });
      await sums(query);
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 15, u: 0 });
      const billing = await create(query, admin, "Billing", [include("device", stores)], {
        "youtube.com": "unproductive",
      });
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 10, u: 5 });
      const day = async () => {
        const [person] = await query("select user_number from public.users where id = $1", [employee.id]);
        return asked<{ apps: Row[]; slots: Row[] }>(query, a.people.owner, "public.person_day($1, $2)", [
          person!.user_number,
          yesterday,
        ]);
      };
      const shown = await day();
      expect(shown.slots.map(({ kind }) => kind)).toEqual(["neutral", "unproductive"]);
      expect(shown.apps.map(({ name, verdict, seconds, by }) => ({ name, verdict, seconds, by }))).toEqual([
        { name: "youtube.com", verdict: "neutral", seconds: 600, by: null },
        {
          name: "youtube.com",
          verdict: "unproductive",
          seconds: 300,
          by: { list: "Billing", level: 2, kind: "site", entry: "youtube.com" },
        },
      ]);
      // Worked out from the beginning it comes to the same.
      await query("select app.sum_day($1, $2, null, $3)", [a.id, employee.id, yesterday]);
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 10, u: 5 });
      await asked(query, admin, "public.profile_end($1, 'all')", [billing]);
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 15, u: 0 });
    });
  });
});

describe("from when a change counts", () => {
  const first = (day: string, back = 0) => {
    const [year, month] = day.split("-").map(Number);
    return new Date(Date.UTC(year!, month! - 1 - back, 1)).toISOString().slice(0, 10);
  };

  it("is today, unless the person asks for this month, last month or all reports", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await workedYesterday(query);
      await daysBefore(query, 80);
      const now = await today(query);
      const oldest = dayBefore(80);
      const mark = (since: Since) => say(query, admin, "company", "youtube.com", "unproductive", since);
      await mark("today");
      expect(await firstBadDay(query, employee)).toBeNull();
      expect((await read(query, admin, "company"))!.entries.find(({ name }) => name === "youtube.com")).toMatchObject({
        from_day: now,
      });
      await mark("month");
      // On the first of a month there is no earlier day in it.
      expect(await firstBadDay(query, employee)).toBe(first(now) === now ? null : first(now));
      await mark("last_month");
      expect(await firstBadDay(query, employee)).toBe(first(now, 1));
      await mark("all");
      expect(await firstBadDay(query, employee)).toBe(oldest);
      expect(await refused(query, admin, "public.profile_put('company', '{}', 'yesterday')")).toBe("invalid: since");
    });
  });

  it("is the same for who a profile applies to, and for taking it away", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await workedYesterday(query);
      await daysBefore(query, 80);
      const profile = await create(query, admin, "Video", [], { "youtube.com": "unproductive" }, "all");
      expect(await firstBadDay(query, employee)).toBeNull();
      await put(query, admin, profile, { scope: [include("team", a.teams.desk)] }, "today");
      expect(await firstBadDay(query, employee)).toBeNull();
      await put(query, admin, profile, {}, "last_month");
      const from = first(await today(query), 1);
      expect(await firstBadDay(query, employee)).toBe(from);
      // The profile goes from today on. The reports of the days before stay as they were read.
      await asked(query, admin, "public.profile_end($1, 'today')", [profile]);
      expect(await firstBadDay(query, employee)).toBe(from);
      expect(await namesOn(query, admin)).toEqual([]);
    });
  });

  it("stays: nothing that is worked out later judges an earlier day by a list that is newer", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await say(query, admin, "company", "youtube.com", "productive");
      const mine = await create(query, admin, "Mine", [include("person", employee.id)], {
        "Stock Keeper": "productive",
      });
      await workedYesterday(query);
      expect(await ofPerson(query, employee)).toEqual({ p: 20, n: 0, u: 0 });
      await say(query, admin, "company", "youtube.com", "unproductive", "today");
      await say(query, admin, mine, "Stock Keeper", null, "today");
      await create(query, admin, "Team", [include("team", a.teams.desk)], { "youtube.com": "unproductive" }, "today");
      // The person moves, a late upload comes, and the jobs of the night run.
      await query("update public.team_members set team_id = $2 where user_id = $1", [employee.id, a.teams.sales]);
      await query("update public.users set area_id = $2 where id = $1", [employee.id, a.areas.sales]);
      await send(query, "employee", { minutes: minutes("11:00", "k") });
      await sums(query);
      await query("select app.job_verdicts()");
      expect(await ofPerson(query, employee)).toEqual({ p: 20, n: 1, u: 0 });
      // A day of the past that is heard of only now has the lists of its own time too.
      expect(
        await query("select verdict from app.judge($1, $2, '{}', '{}', '{}', '{1}', '{site}', '{youtube.com}')", [
          a.id,
          dayBefore(3),
        ]),
      ).toEqual([{ verdict: "productive" }]);
    });
  });

  it("an earlier one takes the profile as it is now, with everything on it and everyone it is for", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await workedYesterday(query);
      const profile = await create(
        query,
        admin,
        "Desk",
        [include("team", a.teams.desk)],
        { "youtube.com": "productive" },
        "today",
      );
      await say(query, admin, profile, "Stock Keeper", "productive", "today");
      await say(query, admin, profile, "youtube.com", "unproductive", "today");
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 20, u: 0 });
      await put(query, admin, profile, {}, "all");
      expect(await ofPerson(query, employee)).toEqual({ p: 10, n: 0, u: 10 });
      expect((await read(query, admin, profile))!.entries.map(({ from_day }) => from_day)).toEqual([null, null]);
    });
  });

  it("goes by the lists of that day, also when an earlier day was judged before profiles were like this", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await workedYesterday(query);
      // A team's list of that time became the team's profile, with the same id.
      const profile = a.teams.desk;
      await query(
        "insert into public.productivity_profiles (id, entity_id, name, was_team_list) values ($1, $2, 'Desk', true)",
        [profile, a.id],
      );
      await query(
        `insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id)
         select entity_id, scope_set_id, 'include', 'team', id from public.productivity_profiles where id = $1`,
        [profile],
      );
      // As such a day looks: its teams, and nothing about lists.
      await query(
        `update public.daily_summaries set lists = null, list_levels = null, on_device = null, devices = null, app_device = null,
           placed_in = null where person_id = $1`,
        [employee.id],
      );
      const legacy = async () =>
        (
          await query("select lists is null as is from public.daily_summaries where person_id = $1 and day = $2", [
            employee.id,
            yesterday,
          ])
        )[0]!.is;
      await say(query, admin, profile, "youtube.com", "productive", "today");
      await query("update public.productivity_items set from_day = null where entity_id = $1", [a.id]);
      await query("select app.sum_day($1, $2, null, $3)", [a.id, employee.id, yesterday]);
      expect(await ofPerson(query, employee)).toEqual({ p: 10, n: 10, u: 0 });
      expect(await legacy()).toBe(true);
      await say(query, admin, "company", "youtube.com", "unproductive");
      expect(await ofPerson(query, employee)).toEqual({ p: 10, n: 10, u: 0 });
      expect(await legacy()).toBe(false);
      await put(query, admin, profile, { changes: [{ name: "Stock Keeper", verdict: "unproductive" }] });
      expect(await ofPerson(query, employee)).toEqual({ p: 10, n: 0, u: 10 });
      // A device's profile finds the day by the device that was used.
      await create(query, admin, "Counter", [include("device", a.devices.employee)], { "youtube.com": "unproductive" });
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 0, u: 20 });
    });
  });

  it("waits while an earlier change of who it is for is still being counted", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      const profile = await create(query, admin, "Desk", [include("team", a.teams.desk)]);
      await query("insert into app.recounts (entity_id, list_id, is_scoped, day) values ($1, $2, true, $3)", [
        a.id,
        profile,
        yesterday,
      ]);
      const typed = JSON.stringify({ scope: [include("person", employee.id)] });
      const now = (since: Since) => refused(query, admin, "public.profile_put($1, $2, $3)", [profile, typed, since]);
      expect(await now("today")).toBe("still_counting");
      expect(await now("all")).toBeUndefined();
    });
  });
});

describe("lists from before profiles were like this", () => {
  it("become profiles that say the same: a team's list for the team, one for chosen people for these", async () => {
    const migration = await readFile("supabase/migrations/20261226080000_profiles_like_rules.sql", "utf8");
    const [step] = /do \$\$\ndeclare\n {2}one record;[^]*?\nend \$\$;/.exec(migration)!;
    await withDevices(async (query, a) => {
      const { employee, lead } = a.people;
      // As the tables were then. All of it is undone at the end of this test.
      await query("drop trigger has_scope on public.productivity_profiles");
      await query("alter table public.productivity_profiles alter column scope_set_id drop not null");
      await query("delete from public.productivity_groups where team_id is not null or entity_id = $1", [a.id]);
      const team = async (name: string) =>
        (
          await query<{ id: string }>(
            `insert into public.teams (entity_id, name, manager_id) select entity_id, $2, manager_id from public.teams where id = $1
             returning id`,
            [a.teams.desk, name],
          )
        )[0]!.id;
      const long = await team(`${"Accounts and purchasing ".repeat(4)}`.trim());
      // The same first 60 letters.
      const [first, second] = [await team(`${"Billing ".repeat(8)}north`), await team(`${"Billing ".repeat(8)}south`)];
      const without = await team("No list");
      for (const one of [a.teams.desk, long, first, second])
        await query(
          "insert into public.productivity_groups (entity_id, team_id, verdict) values ($1, $2, 'productive')",
          [a.id, one],
        );
      const profile = async (name: string, removed = false) =>
        (
          await query<{ id: string }>(
            `insert into public.productivity_profiles (entity_id, name, removed_at) values ($1, $2, case when $3 then now() end)
             returning id`,
            [a.id, name, removed],
          )
        )[0]!.id;
      // One has the name of a team already, and one is gone.
      const [own, gone] = [await profile("Desk"), await profile("Gone", true)];
      for (const person of [employee, lead])
        await query(
          "insert into public.productivity_profile_people (entity_id, profile_id, user_id) values ($1, $2, $3)",
          [a.id, own, person.id],
        );
      const groups = () =>
        query("select id, team_id, profile_id, verdict from public.productivity_groups where entity_id = $1", [a.id]);
      const before = await groups();

      await query(step);

      const made = await query<{ id: string; name: string; was: boolean; is_gone: boolean; covers: string[] }>(
        `select p.id, p.name, p.was_team_list as was, p.removed_at is not null as is_gone,
           array(select i.side || ' ' || i.kind || ' ' || i.target_id from public.scope_items i
             where i.scope_set_id = p.scope_set_id order by i.target_id) as covers
         from public.productivity_profiles p where p.entity_id = $1`,
        [a.id],
      );
      const about = (id: string) => made.find((one) => one.id === id)!;
      const ofTeam = (id: string) => ({ was: true, is_gone: false, covers: [`include team ${id}`] });
      expect(made).toHaveLength(6);
      expect(about(a.teams.desk)).toMatchObject({ name: "Desk team", ...ofTeam(a.teams.desk) });
      expect(about(long)).toMatchObject({
        name: "Accounts and purchasing Accounts and purchasing Accounts and",
        ...ofTeam(long),
      });
      expect([about(first).name, about(second).name].map((name) => name.toLowerCase()).sort()).toEqual([
        `${"billing ".repeat(6)}bi team`,
        "billing ".repeat(8).slice(0, 60).trim(),
      ]);
      expect(made.some(({ id }) => id === without)).toBe(false);
      expect(about(own)).toMatchObject({
        ...{ name: "Desk", was: false, is_gone: false },
        covers: [employee.id, lead.id].sort().map((id) => `include person ${id}`),
      });
      expect(about(gone)).toMatchObject({ is_gone: true, covers: [] });
      expect(await groups()).toEqual(before);
    });
  });
});

describe("a day that is known already", () => {
  /** Yesterday as a day from before profiles were like this. */
  const asBefore = (query: Query) =>
    query(
      `update public.daily_summaries set lists = null, list_levels = null, on_device = null, devices = null, app_device = null,
         placed_in = null where day = $1`,
      [yesterday],
    );

  it("of a device that was offline keeps the device's own profile when its minutes come late", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      const { stores } = a.devices;
      await create(query, admin, "Counter", [include("device", stores)], { "youtube.com": "unproductive" });
      await create(query, admin, "Laptop", [include("device", a.devices.employee)], { "youtube.com": "unproductive" });
      await create(query, admin, "Own", [include("person", employee.id)], { "Stock Keeper": "productive" });
      await query("update public.devices set last_seen_at = $1", [new Date(Date.now() - 5 * 86_400_000)]);
      await query("select app.sum_day($1, null, $2, $3)", [a.id, stores, yesterday]);
      await query("select app.sum_day($1, $2, null, $3)", [a.id, employee.id, yesterday]);
      const states = () => query("select state from public.daily_summaries where day = $1", [yesterday]);
      expect(await states()).toEqual([{ state: "no_data" }, { state: "no_data" }]);
      // What is for the person now, and was not then, changes nothing.
      await create(query, admin, "Newer", [include("team", a.teams.desk)], { "Google Chrome": "productive" }, "today");
      await workedAtTheCounter(query);
      await workedYesterday(query);
      expect(await states()).toEqual([{ state: "complete" }, { state: "complete" }]);
      expect(await ofDevice(query, stores)).toEqual({ p: 0, n: 10, u: 10 });
      expect(await ofPerson(query, employee)).toEqual({ p: 10, n: 0, u: 10 });
    });
  });

  it("of a shared device, from before profiles were like this, keeps its minutes and its lists", async () => {
    await withDevices(async (query, a) => {
      await say(query, a.people.admin, "company", "youtube.com", "productive");
      await workedAtTheCounter(query);
      await asBefore(query);
      await query("select app.sum_day($1, null, $2, $3)", [a.id, a.devices.stores, yesterday]);
      expect(await ofDevice(query, a.devices.stores)).toEqual({ p: 10, n: 10, u: 0 });
    });
  });

  it("goes by the names of its own time: other names of an app count there only when someone asks for it", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await say(query, admin, "company", "WhatsApp", "unproductive");
      await send(query, "employee", {
        minutes: minutes("10:00", "k".repeat(10)),
        apps: [piece("10:00", "10:10", "WhatsApp.Root")],
      });
      await sums(query);
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 0, u: 10 });
      await asBefore(query);
      const again = () => query("select app.sum_day($1, $2, null, $3)", [a.id, employee.id, yesterday]);
      await again();
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 10, u: 0 });
      // A change that counts from today on leaves it alone, whichever job comes by.
      await say(query, admin, "company", "Paint", "neutral", "today");
      await query("select app.judge_days($1, null, null, false, null, null, 500)", [a.id]);
      await again();
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 10, u: 0 });
      await say(query, admin, "company", "Notepad", "neutral");
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 0, u: 10 });
      await again();
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 0, u: 10 });
    });
  });

  it("and still goes on, for someone who works at night, isn't touched by what counts from today on", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await say(query, admin, "company", "youtube.com", "productive");
      await workedYesterday(query);
      await query("update public.daily_summaries set day_to = now() + interval '3 hours' where person_id = $1", [
        employee.id,
      ]);
      await create(query, admin, "Night", [include("team", a.teams.desk)], { "youtube.com": "unproductive" }, "today");
      const [now] = await query("select (app.basis_of($1, $2, null, $3, $4, null, $5)).lists as is", [
        a.id,
        employee.id,
        yesterday,
        [a.teams.desk],
        [a.devices.employee],
      ]);
      expect(now!.is).toEqual([]);
    });
  });
});

describe("a change that takes more than a moment to count", () => {
  const left = (query: Query) => query<{ is_done: boolean }>("select is_done from app.recounts order by id");
  const nextMinute = async (query: Query) => {
    await query("update app.recounts set turn_at = now()");
    await query("select app.job_verdicts()");
  };

  it("is saved, and counted in the next minutes when the time is up", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await workedYesterday(query);
      const profile = await create(query, admin, "Desk", [], { "youtube.com": "unproductive" });
      await query("delete from app.recounts");
      await query(
        `insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id)
         select entity_id, scope_set_id, 'include', 'team', $2 from public.productivity_profiles where id = $1`,
        [profile, a.teams.desk],
      );
      const [answer] = await query(
        "select app.list_changed($1, $2, null, true, clock_timestamp() - interval '1 second') as is",
        [a.id, profile],
      );
      expect(answer!.is).toBe(false);
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 20, u: 0 });
      await nextMinute(query);
      expect(await ofPerson(query, employee)).toEqual({ p: 0, n: 10, u: 10 });
      // Once more for what was being worked out meanwhile, and then it is over.
      expect(await left(query)).toEqual([{ is_done: true }]);
      await nextMinute(query);
      expect(await left(query)).toEqual([]);
    });
  });

  it("answers inside the time that the site waits, also for a sheet with 60 profiles and all reports", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      await daysBefore(query, 4000);
      const rows = Array.from({ length: 3000 }, (_, n) => ({
        ...{ row: n + 2, profile: `Profile ${n % 60}`, covers: "Whole company" },
        ...{ name: n < 60 ? "youtube.com" : `site${n}.example`, group: "unproductive" },
      }));
      await query("set local statement_timeout = '7s'");
      expect(await upload(query, a.people.admin, rows)).toMatchObject({ saved: 3000, recounted: false, problems: [] });
    });
  }, 30_000);

  it("is counted anew when a day was passed over, and what comes later waits for it", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const profile = await create(query, admin, "Desk", [include("team", a.teams.desk)]);
      await query("delete from app.recounts");
      await query("insert into app.recounts (entity_id, list_id, is_scoped, has_missed) values ($1, $2, true, true)", [
        a.id,
        profile,
      ]);
      await nextMinute(query);
      expect(await left(query)).toEqual([{ is_done: false }]);
      const typed = JSON.stringify({ scope: [] });
      expect(await refused(query, admin, "public.profile_put($1, $2, 'today')", [profile, typed])).toBe(
        "still_counting",
      );
      await nextMinute(query);
      expect(await refused(query, admin, "public.profile_put($1, $2, 'today')", [profile, typed])).toBeUndefined();
    });
  });
});

describe("what is on a profile", () => {
  const judged = async (query: Query, a: Customer, kind: string, name: string) =>
    (
      await query(
        "select verdict from app.judge($1, current_date + 1, '{}', '{}', '{}', '{1}', array[$2::text], array[$3::text])",
        [a.id, kind, name],
      )
    )[0]!.verdict;

  it("counts from the first use, also under another name of the same app", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      for (const [typed, used] of [
        ["WhatsApp", "WhatsApp.Root"],
        ["Chrome", "Google Chrome"],
        ["MS Excel", "Microsoft Excel"],
        ["Photo Tool", "phototool.exe"],
        ["Marg ERP", "MARG ERP"],
      ] as const) {
        await say(query, admin, "company", typed, "productive");
        const known = typed === "Photo Tool" ? "Photo Tool.exe" : used;
        expect(await judged(query, a, "app", known), used).toBe("productive");
      }
      // The name itself goes before another name for it.
      await say(query, admin, "company", "WhatsApp.Root", "unproductive");
      expect(await judged(query, a, "app", "WhatsApp.Root")).toBe("unproductive");
      expect(await judged(query, a, "app", "WhatsApp")).toBe("productive");
    });
  });

  it("can be a kind of website, a part of a name, and everything else", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const mark = (kind: string, name: string, verdict: string | null) =>
        say(query, admin, "company", name, verdict, "all", kind);
      await mark("rest", "*", "unproductive");
      expect(await judged(query, a, "app", "Anything")).toBe("unproductive");
      expect(await judged(query, a, "site", "any.example")).toBe("unproductive");
      await mark("word", "erp", "productive");
      expect(await judged(query, a, "app", "Marg ERP 9")).toBe("productive");
      expect(await judged(query, a, "site", "myerp.example")).toBe("productive");
      await mark("category", "Social media", "neutral");
      expect(await judged(query, a, "site", "m.facebook.com")).toBe("neutral");
      // The nearest to the name goes first: the site itself, then its kind, then a part of its name.
      await mark("word", "facebook", "unproductive");
      expect(await judged(query, a, "site", "m.facebook.com")).toBe("neutral");
      await mark("site", "facebook.com", "productive");
      expect(await judged(query, a, "site", "m.facebook.com")).toBe("productive");
      // The longer part says more.
      await mark("word", "marg erp", "neutral");
      expect(await judged(query, a, "app", "Marg ERP 9")).toBe("neutral");
      await mark("rest", "*", null);
      expect(await judged(query, a, "app", "Anything")).toBe("neutral");
      expect(await marksOf(query, admin, "company")).toEqual({
        "app Tally": "productive",
        "site facebook.com": "productive",
        "category Social media": "neutral",
        "word erp": "productive",
        "word facebook": "unproductive",
        "word marg erp": "neutral",
      });
      const bad = (kind: string, name: string, verdict = "neutral") =>
        refused(query, admin, "public.profile_put('company', $1)", [
          JSON.stringify({ changes: [{ kind, name, verdict }] }),
        ]);
      expect(await bad("word", "ab")).toBe("invalid: name");
      expect(await bad("category", "Cooking")).toBe("invalid: name");
      expect(await bad("rest", "all")).toBe("invalid: name");
      expect(await bad("game", "Paint")).toBe("invalid: kind");
    });
  });

  it("keeps what another Admin changed meanwhile", async () => {
    await withDevices(async (query, a) => {
      const profile = await create(query, a.people.admin, "Desk", [], { Paint: "neutral", "news.example": "neutral" });
      await say(query, a.people.owner, profile, "Paint", "productive");
      await put(query, a.people.admin, profile, {
        name: "Front desk",
        changes: [
          { name: "news.example", verdict: "unproductive" },
          { name: "Tally", verdict: "productive" },
        ],
      });
      expect(await marksOf(query, a.people.owner, profile)).toEqual({
        "app Paint": "productive",
        "app Tally": "productive",
        "site news.example": "unproductive",
      });
    });
  });

  it("is written in the audit trail, with who it is for and since when", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      const profile = await create(
        query,
        admin,
        "Desk",
        [include("team", a.teams.desk)],
        { Paint: "neutral" },
        "today",
      );
      await put(
        query,
        admin,
        profile,
        {
          name: "Front desk",
          scope: [include("device", a.devices.stores), exclude("person", employee.id)],
          changes: [{ name: "Paint", verdict: "productive" }],
        },
        "all",
      );
      await asked(query, admin, "public.profile_end($1, 'today')", [profile]);
      const entries = await query(
        "select action, detail, before_after as is from public.audit_log where entity_id = $1 and target_kind = 'productivity_list' order by cmin::text::bigint",
        [a.id],
      );
      expect(entries).toEqual([
        {
          action: "Productivity profile added",
          detail: "Desk profile",
          is: { before: null, after: { applies_to: ["include team Desk"], entries: { Paint: "neutral" } } },
        },
        {
          action: "Productivity profile changed",
          detail: "Front desk profile",
          is: {
            before: { name: "Desk", applies_to: ["include team Desk"], entries: { Paint: "neutral" } },
            after: {
              name: "Front desk",
              applies_to: ["include device DEV-002", "exclude person employee Test"],
              entries: { Paint: "productive" },
              counts_from: "all reports",
            },
          },
        },
        { action: "Productivity profile removed", detail: "Front desk profile", is: null },
      ]);
    });
  });
});

describe("a sheet that is uploaded", () => {
  it("fills the company's list and makes profiles, with who they are for, in one go", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      await create(query, admin, "Old one", [include("person", a.people.lead.id)], { Paint: "neutral" });
      const answer = await upload(query, admin, [
        { row: 2, profile: "Company list", name: "Tally Prime", group: "Productive" },
        {
          row: 3,
          profile: "Billing",
          covers: "device: DEV-002; Desk",
          name: "youtube.com",
          kind: "site",
          group: "unproductive",
        },
        { row: 4, profile: "billing", name: "Social media", kind: "category", group: "Unproductive" },
        { row: 5, profile: "Billing", covers: "location:Branch", name: "*", kind: "rest", group: "Neutral" },
        { row: 6, profile: "old one", name: "Marg ERP", group: "productive" },
      ]);
      expect(answer).toMatchObject({ saved: 5, problems: [], recounted: true });
      expect(answer.profiles.map(({ name, is_new, saved }) => [name, is_new, saved])).toEqual([
        [null, false, 1],
        ["Billing", true, 3],
        ["Old one", false, 1],
      ]);
      const { profiles } = await list(query, admin);
      expect(profiles.map(({ name, rest, counts }) => ({ name, rest, counts }))).toEqual([
        { name: null, rest: null, counts: { productive: 2, neutral: 0, unproductive: 0 } },
        { name: "Billing", rest: "neutral", counts: { productive: 0, neutral: 0, unproductive: 2 } },
        { name: "Old one", rest: null, counts: { productive: 1, neutral: 1, unproductive: 0 } },
      ]);
      expect(profiles[1]!.scope.map(({ kind, label }) => [kind, label])).toEqual([
        ["device", "DEV-002"],
        ["team", "Desk"],
        ["location", "Branch"],
      ]);
      expect(profiles[2]!.scope.map(({ label }) => label)).toEqual(["lead Test"]);
    });
  });

  it("names each row that can't be read and what is wrong with it, and takes the rest", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const answer = await upload(query, admin, [
        { row: 2, profile: "Billing", covers: "Team: Nobody", name: "Paint", group: "productive" },
        // The area Sales is in both locations, and there is a team of that name too.
        { row: 3, profile: "Billing", covers: "Sales", name: "Notepad", group: "neutral" },
        { row: 4, profile: "Billing", name: "Tally", group: "good" },
        { row: 5, profile: "Billing", name: "", group: "neutral" },
        { row: 6, profile: "B", name: "Tally", group: "neutral" },
        { row: 7, profile: "Billing", name: "ab", kind: "word", group: "neutral" },
      ]);
      expect(answer.saved).toBe(2);
      expect(answer.problems).toEqual([
        { row: 2, why: "covers", what: "Team: Nobody" },
        { row: 3, why: "covers_several", what: "Sales" },
        { row: 4, why: "group", what: "good" },
        { row: 5, why: "name", what: "" },
        { row: 6, why: "profile", what: "B" },
        { row: 7, why: "name", what: "ab" },
      ]);
      expect(Object.keys(await marksOf(query, admin, (await list(query, admin)).profiles.at(-1)!.id!))).toEqual([
        "app Notepad",
        "app Paint",
      ]);
    });
  });
});

describe("words in a sheet", () => {
  const covers = async (query: Query, a: Customer, words: string) =>
    (await query("select kind, why from app.covers_named($1, $2)", [a.id, words])).map(({ kind, why }) => why ?? kind);

  it("are read in small and capital letters, and mean what they say", async () => {
    await withDevices(async (query, a) => {
      for (const at of [a.locations.head, a.locations.branch])
        await query("insert into public.areas (entity_id, location_id, name) values ($1, $2, 'Dispatch')", [a.id, at]);
      await query("update public.users set first_name = 'Asha', last_name = 'Rao' where id = any ($1)", [
        [a.people.lead.id, a.people.outsider.id],
      ]);
      for (const [words, is] of [
        // An area of that name in several locations: all of them, with or without the word before it.
        ["Dispatch", "same_area"],
        ["AREA: dispatch", "same_area"],
        ["Head › Dispatch", "area"],
        ["Head > Dispatch", "area"],
        ["Stores", "area"],
        ["Whole company", "all"],
        ["DEVICE: dev-002", "device"],
        ["Team : DESK", "team"],
        // Never the whole company by accident.
        ["Device: all", "covers"],
        ["Team: All", "covers"],
        ["Dispach", "covers"],
        ["Sales", "covers_several"],
        ["Asha Rao", "covers_people"],
      ] as const)
        expect(await covers(query, a, words), words).toEqual([is]);
      const answer = await upload(query, a.people.admin, [
        { row: 2, profile: "Dispatch", covers: "Dispatch; Nobody", name: "Paint", group: "neutral" },
      ]);
      expect(answer).toMatchObject({ saved: 1, problems: [{ row: 2, why: "covers", what: "Nobody" }] });
    });
  });

  it("say which list a row is for, and nobody guesses", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const answer = await upload(query, admin, [
        { row: 2, profile: "Company list", covers: "Whole company", name: "Notepad", group: "neutral" },
        { row: 3, profile: "company LIST", covers: "Desk", name: "Outlook", group: "productive" },
        { row: 4, profile: "Billing", name: "Paint", group: "neutral" },
        { row: 5, profile: "", name: "Netflix", group: "unproductive" },
        { row: 6, profile: "Desk", covers: "Desk", name: "Paint", group: "neutral" },
      ]);
      expect(answer.problems).toEqual([
        { row: 3, why: "covers_company", what: "Desk" },
        { row: 5, why: "profile_blank", what: "Netflix" },
      ]);
      expect(answer.profiles).toMatchObject([
        { name: null, saved: 2, is_for_nobody: false },
        { name: "Billing", saved: 1, is_for_nobody: true },
        { name: "Desk", saved: 1, is_for_nobody: false },
      ]);
      expect(await marksOf(query, admin, "company")).toEqual({
        "app Tally": "productive",
        "app Notepad": "neutral",
        "app Outlook": "productive",
      });
    });
  });
});

describe("the page", () => {
  it("counts whom each profile covers, and what was used but stands nowhere", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      await workedYesterday(query);
      await create(query, admin, "Stores", [include("area", a.areas.stores)], { "youtube.com": "neutral" });
      const page = await list(query, admin);
      expect(page.profiles.map(({ name, people, devices }) => [name, people, devices])).toEqual([
        [null, 7, 1],
        ["Stores", 4, 1],
      ]);
      expect(page.figures).toEqual({ profiles: 1, entries: 2, unlisted: 1, shared_devices: 1, shared_covered: 1 });
      const unlisted = await asked<{ found: number; rows: Row[] }>(query, admin, "public.profiles_unlisted()");
      expect(unlisted).toEqual({
        found: 1,
        rows: [{ kind: "app", name: "Stock Keeper", minutes: 10, people: 1, devices: 0 }],
      });
      expect(await asked(query, admin, "public.profiles_unlisted('tube', 1)")).toEqual({ found: 0, rows: [] });
    });
  });

  it("says which profile decides about an app for someone, and why", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await say(query, admin, "company", "youtube.com", "unproductive");
      await create(query, admin, "Desk", [include("team", a.teams.desk)], { "youtube.com": "productive" });
      await create(query, admin, "Billing", [include("device", a.devices.stores)]);
      type Answer = { verdict: string; name: string; kind: string; device: string | null; chain: Row[] };
      const decides = (person: string | null, device: string | null, name: string) =>
        asked<Answer>(query, admin, "public.profile_decides($1, $2, $3)", [person, device, name]);
      expect(await decides(employee.id, null, "https://www.youtube.com/watch")).toEqual({
        verdict: "productive",
        kind: "site",
        name: "youtube.com",
        device: "DEV-001",
        of_devices: 1,
        chain: [
          { list: "Desk", level: 3, verdict: "productive", kind: "site", entry: "youtube.com", decides: true },
          { list: null, level: 7, verdict: "unproductive", kind: "site", entry: "youtube.com", decides: false },
        ],
      });
      expect(await decides(null, a.devices.stores, "youtube.com")).toMatchObject({
        verdict: "unproductive",
        chain: [
          { list: "Billing", level: 2, verdict: null, entry: null, decides: false },
          { list: null, level: 7, verdict: "unproductive", decides: true },
        ],
      });
      expect(await decides(employee.id, null, "Something New")).toMatchObject({ verdict: "neutral", kind: "app" });
    });
  });
});

describe("who may do what", () => {
  it("a change must say which list it is for", async () => {
    await withDevices(async (query, a) => {
      expect(await refused(query, a.people.admin, "public.profile_put(null, '{}')")).toBe("invalid: which");
    });
  });

  it("only those with the right change profiles, and nothing crosses to another customer", async () => {
    await withTwo(async (query, a, b) => {
      const theirs = await create(query, b.people.admin, "Theirs");
      const mine = await create(query, a.people.admin, "Mine");
      const calls: [string, unknown[]][] = [
        ["profile_put('new', '{\"name\": \"New\"}')", []],
        ["profile_put($1, '{}')", [mine]],
        ["profile_end($1)", [mine]],
        ["profiles_upload('[]')", []],
        ["profiles_unlisted()", []],
        ["profile_preview('[]')", []],
        ["profile_decides($1, null, 'Paint')", [a.people.employee.id]],
      ];
      for (const [call, values] of calls)
        for (const person of [a.people.manager, a.people.employee])
          expect(await refused(query, person, `public.${call}`, values), call).toBe("forbidden");
      for (const call of ["profile_put($1, '{}')", "profile_end($1)"])
        expect(await refused(query, a.people.admin, `public.${call}`, [theirs]), call).toBe("not_found");
      expect(await read(query, a.people.admin, theirs)).toBeNull();
      for (const [kind, target] of [
        ["device", b.devices.stores],
        ["person", b.people.employee.id],
        ["team", b.teams.desk],
      ] as const)
        expect(
          await refused(query, a.people.admin, "public.profile_put($1, $2)", [
            mine,
            JSON.stringify({ scope: [include(kind, target)] }),
          ]),
          kind,
        ).toBe("invalid: scope");
      expect(
        await refused(query, a.people.admin, "public.profile_decides($1, null, 'Tally')", [b.people.employee.id]),
      ).toBe("not_found");
    });
  });

  it("someone who sees a part of the company sees the profiles that touch it, and no name outside it", async () => {
    await withTwo(async (query, a) => {
      const { admin, lead, employee, outsider } = a.people;
      const seen = await create(query, admin, "Seen", [include("person", employee.id), include("person", outsider.id)]);
      const other = await create(query, admin, "Other", [include("person", outsider.id)]);
      const everyone = await create(query, admin, "Everyone", [include("all")]);
      const page = await list(query, lead);
      expect(page.profiles.map(({ id }) => id)).toEqual([null, everyone, seen]);
      expect(page.profiles[2]).toMatchObject({ people: 1 });
      expect(page.profiles[2]!.scope.map(({ label }) => label)).toEqual(["employee Test", null]);
      expect(await read(query, lead, other)).toBeNull();
      const rows = await as(query, lead.signIn, () => query("select id from public.productivity_profiles"));
      expect(new Set(rows.map(({ id }) => id))).toEqual(new Set([everyone, seen]));
      // A profile for a device is there for whoever sees the device.
      const device = await create(query, admin, "Device", [include("device", a.devices.employee)]);
      expect((await list(query, lead)).profiles.map(({ id }) => id)).toContain(device);
    });
  });
});
