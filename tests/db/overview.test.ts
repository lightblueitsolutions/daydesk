import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, call, createPool, type Query, type Row } from "./client";
import { at, dayBefore, forSeveral, minutes, piece, upload, withDevicesOn, yesterday } from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    // Places stand in the order in which they were made.
    await query("update public.locations set created_at = created_at - interval '1 day' where id = $1", [
      a.locations.head,
    ]);
    await work(query, a);
  });
const withTwo = withTwoCustomers(pool);
/** Without the shift that the made-up customer comes with. */
const withoutShifts = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevices(async (query, a) => {
    await query("delete from public.shifts where entity_id = $1", [a.id]);
    await work(query, a);
  });

const sumUp = (query: Query) => query("select app.job_summaries()");
const numberOf = async (query: Query, person: Person) =>
  (await query<{ number: string }>("select user_number as number from public.users where id = $1", [person.id]))[0]!
    .number;
/** The lead gets a device of their own, so that two people can work. */
const leadsDevice = async (query: Query, a: Customer) => {
  await query("update public.devices set person_id = $2, device_use = 'personal' where id = $1", [
    a.devices.stores,
    a.people.lead.id,
  ]);
  await query("update public.device_assignments set starts_at = now() - interval '30 days' where device_id = $1", [
    a.devices.stores,
  ]);
};
/** Many people like the employee, in one location, without a device. */
const crowd = (query: Query, a: Customer, many: number, place: "head" | "branch" = "head") =>
  query(
    `insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status)
     select u.entity_id, (10000000 + n + case when $4 then 1000000 else 0 end)::text, 'New', to_char(n, 'FM00000'), u.role_id,
       $2, $3, 'active' from public.users u, generate_series(1, $5::int) n where u.id = $1`,
    [
      a.people.employee.id,
      a.locations[place],
      place === "head" ? a.areas.stores : a.areas.branchSales,
      place === "branch",
      many,
    ],
  );
/**
 * Minutes that end a number of minutes ago, by the clock of the test's transaction. It stands still from the start, and the
 * database leaves out what lies ahead of it: a minute that began since then would be lost.
 */
const lately = async (query: Query, marks: string, ago = 0, name = "someone") => {
  const now = (await query<{ now: Date }>("select now()"))[0]!.now.getTime();
  const from = now - (marks.length + ago - 1) * 60_000;
  return minutes("00:00", marks, name).map((minute, n) => ({
    ...minute,
    at: new Date(Math.floor(from / 60_000) * 60_000 + n * 60_000).toISOString(),
  }));
};

type Status = "late" | "on_time" | "worked" | "private" | "no_data" | "missing" | "no_device";
type Summary = {
  teams: { id: string; name: string }[];
  manages_no_team: boolean;
  quiet: boolean;
  silent: number;
  people: number;
  worked: number;
  average: number | null;
  productive: number | null;
  late: number;
  noted: number;
  rows: { name: string; number: string; status: Status; marks: string | null; day: Row | null }[];
  late_or_missing: { name: string; status: Status; first_at: string | null; shift_from: string | null }[];
};
const summary = (query: Query, by: Person, team: string | null = null, page = 1, day = yesterday) =>
  asked<Summary>(query, by, "public.summary_day($1, $2, $3)", [day, team, page]);
const names = (rows: { name: string }[]) => rows.map(({ name }) => name.replace(" Test", ""));

describe("yesterday's summary", () => {
  it("has the hours, the productive share and everyone the reader sees, those who worked most first", async () => {
    await withoutShifts(async (query, a) => {
      await leadsDevice(query, a);
      await upload(query, "employee", {
        minutes: minutes("10:00", "k".repeat(20)),
        apps: [piece("10:00", "10:20", "Tally")],
      });
      await upload(query, "stores", { minutes: minutes("11:00", "k".repeat(40), "counter") });
      await sumUp(query);
      const seen = await summary(query, a.people.admin);
      expect(seen).toMatchObject({
        people: 7,
        worked: 2,
        average: 30,
        productive: 50,
        late: 0,
        manages_no_team: false,
      });
      expect(names(seen.rows)).toEqual(["lead", "employee", "admin", "auditor", "manager", "outsider", "owner"]);
      expect(seen.rows[1]).toMatchObject({
        number: await numberOf(query, a.people.employee),
        status: "worked",
        day: { worked: 20, productive: 20 },
      });
      expect(seen.rows[1]!.marks).toBe(`${".".repeat(60)}pp${".".repeat(82)}`);
      expect(seen.rows[0]!.marks).toBe(`${".".repeat(66)}nnnn${".".repeat(74)}`);
      expect(seen.rows[2]).toMatchObject({ status: "no_device", day: null, marks: null });
    });
  });

  it("shows a manager only themself and the people below, also when they ask for another team", async () => {
    await withDevices(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("10:00", "kkk") });
      await sumUp(query);
      const seen = await summary(query, a.people.lead);
      expect(names(seen.rows).sort()).toEqual(["employee", "lead"]);
      expect(seen.manages_no_team).toBe(false);
      expect(await summary(query, a.people.lead, randomUUID())).toMatchObject({ people: 0, worked: 0, rows: [] });
      const { id } = (
        await query<{ id: string }>(
          "insert into public.teams (entity_id, name, manager_id) values ($1, 'Far', $2) returning id",
          [a.id, a.people.admin.id],
        )
      )[0]!;
      await query("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
        a.id,
        id,
        a.people.outsider.id,
      ]);
      expect(await summary(query, a.people.lead, id)).toMatchObject({ people: 0, rows: [] });
    });
  });

  it("is for one team when that is chosen, with the figures of that team", async () => {
    await withoutShifts(async (query, a) => {
      await leadsDevice(query, a);
      await upload(query, "employee", { minutes: minutes("10:00", "k".repeat(20)) });
      await upload(query, "stores", { minutes: minutes("11:00", "k".repeat(40), "counter") });
      await sumUp(query);
      const seen = await summary(query, a.people.admin, a.teams.desk);
      expect(seen).toMatchObject({ people: 1, worked: 1, average: 20 });
      expect(names(seen.rows)).toEqual(["employee"]);
      expect(seen.teams.map(({ name }) => name)).toEqual(["Desk", "Sales"]);
    });
  });

  it("tells a Manager or View Only without a team that this is their viewing scope", async () => {
    await withDevices(async (query, a) => {
      expect((await summary(query, a.people.auditor)).manages_no_team).toBe(true);
      expect((await summary(query, a.people.manager)).manages_no_team).toBe(false);
      await query("delete from public.team_members where entity_id = $1", [a.id]);
      await query("update public.teams set manager_id = $2 where entity_id = $1", [a.id, a.people.admin.id]);
      const alone = await summary(query, a.people.lead);
      expect(alone.manages_no_team).toBe(true);
    });
  });

  it("has nobody on a holiday: no activity yesterday, and nobody is called missing", async () => {
    await withDevices(async (query, a) => {
      await sumUp(query);
      expect(await summary(query, a.people.admin)).toMatchObject({
        quiet: true,
        silent: 0,
        worked: 0,
        average: null,
        productive: null,
        late: 0,
        rows: [],
        late_or_missing: [],
      });
    });
  });

  it("names who is missing from a team of which nobody worked, when others did", async () => {
    await withoutShifts(async (query, a) => {
      await leadsDevice(query, a);
      await upload(query, "stores", { minutes: minutes("11:00", "k".repeat(40), "counter") });
      await sumUp(query);
      const seen = await summary(query, a.people.admin, a.teams.desk);
      expect(seen).toMatchObject({ quiet: false, people: 1, worked: 0, average: null, productive: null });
      expect(seen.rows.map(({ name, status }) => [name, status])).toEqual([["employee Test", "missing"]]);
      expect(seen.late_or_missing.map(({ name, status }) => [name, status])).toEqual([["employee Test", "missing"]]);
    });
  });

  it("says how many people's devices sent nothing when nobody worked, because they can have been out of contact", async () => {
    await withDevices(async (query, a) => {
      await query("update public.devices set last_seen_at = $2 where entity_id = $1", [
        a.id,
        at("20:00", dayBefore(1)),
      ]);
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      expect(await summary(query, a.people.admin)).toMatchObject({ quiet: true, worked: 0, silent: 1 });
    });
  });

  it("has a letter for each kind of time, and someone with Private time only is neither at work nor missing", async () => {
    await withoutShifts(async (query, a) => {
      await leadsDevice(query, a);
      const ten = (mark: string) => mark.repeat(10);
      await query(
        `with list as (insert into public.productivity_groups (entity_id, verdict) values ($1, 'unproductive')
           on conflict (entity_id, list_id, verdict) do update set verdict = excluded.verdict returning id)
         insert into public.productivity_items (entity_id, group_id, kind, name) select $1, id, 'app', 'Solitaire' from list`,
        [a.id],
      );
      await upload(query, "employee", {
        minutes: minutes("10:00", `${ten("k")}${ten(".")}${ten("p")}${ten("l")}${ten("k")}${ten("k")}${ten("k")}`),
        apps: [piece("10:40", "10:50", "Tally"), piece("10:50", "11:00", "Solitaire")],
      });
      await upload(query, "stores", { minutes: minutes("11:00", ten("p"), "counter") });
      await sumUp(query);
      const of = async (name: string) =>
        (await summary(query, a.people.admin)).rows.find((row) => row.name === `${name} Test`)!;
      expect((await of("employee")).marks!.slice(60, 67)).toBe("nixlpun");
      expect(await of("lead")).toMatchObject({ status: "private", marks: `${".".repeat(66)}x${".".repeat(77)}` });
      expect((await summary(query, a.people.admin)).noted).toBe(0);
      // A break is marked over the idle time that it was.
      await query(
        "update public.daily_summaries set marks = null, breaks = tstzmultirange(tstzrange($3, $4)) where person_id = $1 and day = $2",
        [a.people.employee.id, yesterday, at("10:10"), at("10:20")],
      );
      expect((await of("employee")).marks!.slice(60, 67)).toBe("nbxlpun");
    });
  });

  it("keeps the letters of a day that is over, and works them out again with the day", async () => {
    await withDevices(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("10:00", "k".repeat(10)) });
      await sumUp(query);
      const kept = async () =>
        (
          await query<{ marks: string | null }>(
            "select marks from public.daily_summaries where person_id = $1 and day = $2",
            [a.people.employee.id, yesterday],
          )
        )[0]!.marks;
      expect(await kept()).toBe(`${".".repeat(60)}n${".".repeat(83)}`);
      await upload(query, "employee", { minutes: minutes("12:00", "k".repeat(10)) });
      await query("update app.days_to_sum set due_at = now()");
      await sumUp(query);
      expect(await kept()).toBe(`${".".repeat(60)}n${".".repeat(11)}n${".".repeat(71)}`);
      // Today still goes on, so nothing is kept of it.
      await upload(query, "employee", { minutes: await lately(query, "kkk") });
      await query("update app.days_to_sum set due_at = now()");
      await sumUp(query);
      expect(
        await query("select marks from public.daily_summaries where person_id = $1 and state = 'partial'", [
          a.people.employee.id,
        ]),
      ).toEqual([{ marks: null }]);
    });
  });

  it("leaves out someone who was deactivated, unless they worked that day", async () => {
    await withDevices(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("10:00", "kkk") });
      await sumUp(query);
      const off = (person: Person) =>
        query("update public.users set status = 'deactivated' where id = $1", [person.id]);
      await off(a.people.outsider);
      await off(a.people.employee);
      const seen = await summary(query, a.people.admin);
      expect(seen.people).toBe(6);
      expect(names(seen.rows)).toContain("employee");
      expect(names(seen.rows)).not.toContain("outsider");
      const now = (await board(query, a.people.admin)).places.flatMap(({ people }) => names(people));
      expect(now).toHaveLength(5);
      expect(now).not.toContain("employee");
    });
  });

  it("lists who was late and who was missing, and tells a device out of contact from an absence", async () => {
    await withDevices(async (query, a) => {
      await query("delete from public.shifts where entity_id = $1", [a.id]);
      await asked(query, a.people.admin, "public.shift_save($1, $2, $3, $4, $5, $6)", [
        null,
        a.teams.desk,
        "General",
        "09:30",
        "18:30",
        15,
      ]);
      await leadsDevice(query, a);
      await upload(query, "employee", { minutes: minutes("10:00", "kkkk") });
      await sumUp(query);
      const seen = await summary(query, a.people.admin);
      expect(seen).toMatchObject({ worked: 1, late: 1, noted: 2 });
      expect(seen.late_or_missing.map(({ name, status }) => [name, status])).toEqual([
        ["employee Test", "late"],
        ["lead Test", "missing"],
      ]);
      expect(new Date(seen.late_or_missing[0]!.first_at!)).toEqual(at("10:00"));
      expect(new Date(seen.late_or_missing[0]!.shift_from!)).toEqual(at("09:30"));
      await query("update public.devices set last_seen_at = $2 where id = $1", [
        a.devices.stores,
        at("20:00", dayBefore(1)),
      ]);
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.lead.id, yesterday]);
      expect((await summary(query, a.people.admin)).late_or_missing.at(-1)).toMatchObject({
        name: "lead Test",
        status: "no_data",
      });
    });
  });

  it("doesn't call someone missing whose first device came the day after", async () => {
    await withoutShifts(async (query, a) => {
      await leadsDevice(query, a);
      await upload(query, "employee", { minutes: minutes("10:00", "kkkk") });
      await query("update public.device_assignments set starts_at = $2 where device_id = $1", [
        a.devices.stores,
        at("00:00", dayBefore(-1)),
      ]);
      await sumUp(query);
      const seen = await summary(query, a.people.admin);
      expect(seen.rows.find(({ name }) => name === "lead Test")!.status).toBe("no_device");
      expect(seen.noted).toBe(0);
    });
  });

  it("leaves out who isn't monitored, comes 50 at a time and shows at most 20 who were late or missing", async () => {
    await withDevices(async (query, a) => {
      await query("update public.users set is_monitored = false where id = $1", [a.people.outsider.id]);
      await crowd(query, a, 60);
      await query(
        `insert into public.daily_summaries (entity_id, person_id, day, state, first_at, last_at, worked_min, neutral_min, is_late)
         select entity_id, id, $2, 'complete', $3, $3, 60, 60, true from public.users where entity_id = $1 and first_name = 'New'`,
        [a.id, yesterday, at("11:00")],
      );
      const [first, second] = [await summary(query, a.people.admin), await summary(query, a.people.admin, null, 2)];
      expect(first).toMatchObject({ people: 66, worked: 60, late: 60, noted: 61 });
      expect([first.rows.length, second.rows.length, first.late_or_missing.length]).toEqual([50, 16, 20]);
      expect(new Set([...first.rows, ...second.rows].map(({ number }) => number)).size).toBe(66);
    });
  });
});

type Board = {
  people: number;
  by_place: boolean;
  working: number;
  idle: number;
  started: boolean;
  choices: { id: string; name: string }[];
  places: {
    id: string;
    name: string;
    total: number;
    working: number;
    people: { name: string; area: string; state: string; day: string; since: string | null; worked: number | null }[];
  }[];
};
describe("off-task flags on the summary", () => {
  type Flags = { found: number; lines: (Row & { app: string | null })[] } | null;
  const flagsOf = async (query: Query, by: Person, team: string | null = null) =>
    ((await summary(query, by, team)) as unknown as { flags: Flags }).flags;
  /** What the check found in one timer of yesterday. */
  const flagged = async (
    query: Query,
    a: Customer,
    who: Person,
    found: [app: string, tier: string, state: string][],
  ) => {
    const [entry] = await query<{ id: string }>(
      `insert into public.timer_entries (entity_id, task_id, person_id, started_at, ended_at, state, stop_reason)
       values ($1, $2, $3, $4, $5, 'stopped', 'person') returning id`,
      [a.id, a.task, who.id, at("10:00"), at("11:00")],
    );
    for (const [app, tier, state] of found)
      await query(
        `insert into public.task_checks (entity_id, timer_entry_id, task_id, person_id, day, app_or_site, minutes, tier, state)
         values ($1, $2, $3, $4, $5, $6, 14, $7, $8)`,
        [a.id, entry!.id, a.task, who.id, yesterday, app, tier, state],
      );
  };

  it("are yesterday's open ones, each with the limit that it passed", async () => {
    await withDevices(async (query, a) => {
      await flagged(query, a, a.people.employee, [
        ["youtube.com", "not_allowed", "open"],
        ["Chrome", "allowed_not_expected", "open"],
        ["Tally", "expected", "fine"],
      ]);
      await query("update public.entities set check_short_minutes = 3 where id = $1", [a.id]);
      const flags = await flagsOf(query, a.people.owner);
      expect(flags!.found).toBe(2);
      expect(flags!.lines).toEqual([
        expect.objectContaining({
          who: "employee Test",
          app: "Chrome",
          minutes: 14,
          tier: "allowed_not_expected",
          limit: 10,
        }),
        expect.objectContaining({
          who: "employee Test",
          app: "youtube.com",
          minutes: 14,
          tier: "not_allowed",
          limit: 3,
        }),
      ]);
      expect(
        (await flagsOf(query, a.people.owner, a.teams.desk))!.found +
          (await flagsOf(query, a.people.owner, a.teams.sales))!.found,
      ).toBe(2);
    });
  });

  it("shows 20 of them and counts all", async () => {
    await withDevices(async (query, a) => {
      const many = Array.from(
        { length: 23 },
        (_, n) => [`site${n}.example`, "not_allowed", "open"] as [string, string, string],
      );
      await flagged(query, a, a.people.employee, many);
      const flags = await flagsOf(query, a.people.owner);
      expect([flags!.found, flags!.lines.length]).toEqual([23, 20]);
    });
  });

  it("are left out for someone who can't open the check: without the right, or without Work", async () => {
    await withDevices(async (query, a) => {
      await flagged(query, a, a.people.employee, [["youtube.com", "not_allowed", "open"]]);
      const { admin } = a.people;
      expect((await flagsOf(query, admin))!.found).toBe(1);
      await query("update public.users set has_work_login = false where id = $1", [admin.id]);
      expect(await flagsOf(query, admin)).toBeNull();
      await query("update public.users set has_work_login = true where id = $1", [admin.id]);
      await query("delete from public.role_permissions where entity_id = $1 and permission = 'checks.view'", [a.id]);
      expect(await flagsOf(query, admin)).toBeNull();
    });
  });
});

const board = (query: Query, by: Person, place: string | null = null, page = 1) =>
  asked<Board>(query, by, "public.now_board($1, $2)", [place, page]);

describe("working now", () => {
  it("counts who works, who is idle and who is away, in one panel per location", async () => {
    await withDevices(async (query, a) => {
      // Around noon, so that the three minutes are of one day.
      await query(
        `update public.locations set time_zone = (select z.name from pg_timezone_names z
           where z.name like 'Etc/GMT%' and extract(hour from now() at time zone z.name) = 12 limit 1) where entity_id = $1`,
        [a.id],
      );
      await leadsDevice(query, a);
      await upload(query, "employee", { minutes: await lately(query, "kkk") });
      await upload(query, "stores", { minutes: await lately(query, "lll", 0, "counter") });
      await sumUp(query);
      const seen = await board(query, a.people.admin);
      expect(seen).toMatchObject({ people: 7, by_place: false, working: 1, idle: 1, started: true, choices: [] });
      expect(seen.places.map(({ name, total, working }) => [name, total, working])).toEqual([
        ["Head", 6, 1],
        ["Branch", 1, 0],
      ]);
      const [employee, lead] = ["employee Test", "lead Test"].map((name) =>
        seen.places[0]!.people.find((person) => person.name === name)!,
      );
      expect(employee).toMatchObject({ state: "working", area: "Stores", worked: 3 });
      expect(employee!.since).not.toBeNull();
      expect(lead).toMatchObject({ state: "idle", area: "Sales" });
      expect(seen.places[1]!.people[0]).toMatchObject({ state: "no_device", since: null });
    });
  });

  it("says when nobody has started yet", async () => {
    await withDevices(async (query, a) => {
      expect(await board(query, a.people.admin)).toMatchObject({ working: 0, idle: 0, started: false });
    });
  });

  it("shows a manager their own people only", async () => {
    await withDevices(async (query, a) => {
      const seen = await board(query, a.people.lead);
      expect(seen.people).toBe(2);
      expect(seen.places.map(({ people }) => names(people))).toEqual([["employee", "lead"]]);
    });
  });

  it("goes by location for more than 5,000 people, 50 at a time", async () => {
    await withDevices(async (query, a) => {
      await crowd(query, a, 4993);
      expect(await board(query, a.people.admin)).toMatchObject({ people: 5000, by_place: false, choices: [] });
      await crowd(query, a, 60, "branch");
      const first = await board(query, a.people.admin);
      expect(first).toMatchObject({ people: 5060, by_place: true });
      expect(first.choices.map(({ name }) => name)).toEqual(["Head", "Branch"]);
      expect(first.places.map(({ name, people }) => [name, people.length])).toEqual([["Head", 50]]);
      const [one, two] = [1, 2].map((page) => board(query, a.people.admin, a.locations.branch, page));
      const pages = [(await one)!.places[0]!, (await two)!.places[0]!];
      expect(pages.map(({ name, total, people }) => [name, total, people.length])).toEqual([
        ["Branch", 61, 50],
        ["Branch", 61, 11],
      ]);
    });
  });

  it("shows everyone when the location that was asked for isn't there for the reader", async () => {
    await withDevices(async (query, a) => {
      const seen = await board(query, a.people.lead, a.locations.branch);
      expect(seen).toMatchObject({ people: 2, by_place: false });
      expect(seen.places.map(({ name }) => name)).toEqual(["Head"]);
      expect((await board(query, a.people.admin, a.locations.branch)).places.map(({ name }) => name)).toEqual([
        "Branch",
      ]);
    });
  });

  it("names the day each person is in: by their own clock, and the day before for a night shift that goes on", async () => {
    await withDevices(async (query, a) => {
      const dayIs = async (zone: string) =>
        (await query<{ day: string }>("select (now() at time zone $1)::date::text as day", [zone]))[0]!.day;
      const day = async (name: string) =>
        (await board(query, a.people.admin)).places
          .flatMap(({ people }) => people)
          .find((person) => person.name === `${name} Test`)!.day;
      expect(await day("outsider")).toBe(await dayIs("Asia/Kolkata"));
      for (const zone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
        await query("update public.locations set time_zone = $2 where id = $1", [a.locations.branch, zone]);
        expect(await day("outsider")).toBe(await dayIs(zone));
      }
      // Their only shift began an hour and a half before midnight on a clock where it is just past midnight now.
      const [{ start, end, zone }] = (await query<{ start: string; end: string; zone: string }>(
        `select '22:30' as start, '06:30' as "end", z.name as zone from pg_timezone_names z
         where z.name like 'Etc/GMT%' and extract(hour from now() at time zone z.name) = 1 limit 1`,
      )) as [{ start: string; end: string; zone: string }];
      await query("update public.locations set time_zone = $2 where id = $1", [a.locations.head, zone]);
      await query("delete from public.shifts where entity_id = $1", [a.id]);
      await query(
        "insert into public.shifts (entity_id, team_id, name, starts, ends, grace_minutes) values ($1, $2, 'Night', $3, $4, 15)",
        [a.id, a.teams.desk, start, end],
      );
      const before = (
        await query<{ day: string }>("select ((now() at time zone $1)::date - 1)::text as day", [zone])
      )[0]!;
      await upload(query, "employee", { minutes: await lately(query, "kkk") });
      await query("update app.days_to_sum set due_at = now()");
      await sumUp(query);
      expect(await day("employee")).toBe(before.day);
      const seen = await board(query, a.people.admin);
      expect(seen.places[0]!.people.find(({ name }) => name === "employee Test")).toMatchObject({ worked: 3 });
      expect((await myDay(query, a.people.employee))!.date).toBe(before.day);
    });
  });

  it("says the same about each person as their own page does", async () => {
    await withDevices(async (query, a) => {
      await forSeveral(query, a);
      await upload(query, "employee", { minutes: await lately(query, "kk.p") });
      const states = await query<{ id: string; one: string; many: string }>(
        `select s.person_id as id, app.now_of(s.person_id) as one, s.state as many
         from app.states_of($1, array(select id from public.users where entity_id = $1)) s`,
        [a.id],
      );
      expect(states).toHaveLength(7);
      expect(states.filter(({ one, many }) => one !== many)).toEqual([]);
      expect(states.find(({ id }) => id === a.people.employee.id)!.many).toBe("private");
    });
  });
});

type Place = {
  name: string;
  area: string | null;
  found: number;
  areas: { id: string; name: string; count: number; devices: { number: string; person?: string }[] }[];
};
const place = (query: Query, by: Person, location: string | null, area: string | null = null, page = 1) =>
  asked<Place | null>(query, by, "public.place_page($1, $2, $3)", [location, area, page]);

describe("one location", () => {
  it("has its areas, each with its devices", async () => {
    await withDevices(async (query, a) => {
      const seen = (await place(query, a.people.admin, a.locations.head))!;
      expect(seen).toMatchObject({ name: "Head", found: 2 });
      expect(seen.areas.map(({ name, count, devices }) => [name, count, devices.length])).toEqual([
        ["Sales", 0, 0],
        ["Stores", 2, 2],
      ]);
      const one = (await place(query, a.people.admin, null, a.areas.stores))!;
      expect(one.name).toBe("Head");
      expect(one.areas.map(({ name }) => name)).toEqual(["Stores"]);
      expect([seen.area, one.area]).toEqual([null, "Stores"]);
      expect((await place(query, a.people.admin, a.locations.branch))!.found).toBe(0);
      expect(await place(query, a.people.admin, a.locations.head, null, 9)).toMatchObject({ found: 2, areas: [] });
    });
  });

  it("shows only the chosen areas when the location is in the scope but another area isn't", async () => {
    await withDevices(async (query, a) => {
      // The manager's scope is the Sales area, and the people below them sit in Sales and Stores.
      await query("delete from public.team_members where entity_id = $1", [a.id]);
      const seen = (await place(query, a.people.manager, a.locations.head))!;
      expect(seen.areas.map(({ name }) => name)).toEqual(["Sales"]);
      expect(seen.found).toBe(0);
      expect(await place(query, a.people.manager, null, a.areas.stores)).toBeNull();
    });
  });

  it("is nothing for a place outside the scope, one that doesn't exist and another customer's", async () => {
    await withTwo(async (query, a, b) => {
      expect(await place(query, a.people.lead, a.locations.branch)).toBeNull();
      expect(await place(query, a.people.admin, randomUUID())).toBeNull();
      expect(await place(query, a.people.admin, b.locations.head)).toBeNull();
      expect(await place(query, a.people.admin, null, b.areas.stores)).toBeNull();
      expect(await place(query, a.people.admin, a.locations.head, b.areas.stores)).toBeNull();
      expect(await place(query, a.people.admin, null)).toBeNull();
    });
  });

  it("comes 50 devices at a time, and leaves out a device that DayDesk was removed from", async () => {
    await withDevices(async (query, a) => {
      await query(
        `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, seat_state, device_use,
           ownership, location_id, area_id)
         select $1, 100 + n, 'NEW', '10.0', '0.1.0', 'ok', 'shared', 'company', $2, case when n <= 55 then $3 else $4 end::uuid
         from generate_series(1, 60) n`,
        [a.id, a.locations.head, a.areas.sales, a.areas.stores],
      );
      await query("update public.devices set removed_at = now(), seat_state = 'unassigned' where id = $1", [
        a.devices.stores,
      ]);
      const [first, second] = [
        (await place(query, a.people.admin, a.locations.head))!,
        (await place(query, a.people.admin, a.locations.head, null, 2))!,
      ];
      expect(first.found).toBe(61);
      expect(first.areas.map(({ name, count, devices }) => [name, count, devices.length])).toEqual([["Sales", 55, 50]]);
      expect(second.areas.map(({ name, count, devices }) => [name, count, devices.length])).toEqual([
        ["Sales", 55, 5],
        ["Stores", 6, 6],
      ]);
    });
  });
});

type Menu = {
  id: string;
  name: string;
  devices: number;
  areas: { id: string; name: string; devices: number; some_off: boolean }[];
}[];

describe("the menu's locations", () => {
  it("have their areas with the number of devices, and a mark when one is out of contact", async () => {
    await withDevices(async (query, a) => {
      const menu = () => asked<Menu>(query, a.people.admin, "public.places_menu()");
      expect(await menu()).toMatchObject([
        {
          name: "Head",
          devices: 2,
          areas: [
            { name: "Sales", devices: 0, some_off: false },
            { name: "Stores", devices: 2, some_off: false },
          ],
        },
        { name: "Branch", devices: 0, areas: [{ name: "Sales", devices: 0 }] },
      ]);
      await query("update public.devices set last_seen_at = now() - interval '3 minutes' where id = $1", [
        a.devices.stores,
      ]);
      expect((await menu())[0]!.areas[1]!.some_off).toBe(true);
    });
  });

  it("are only those that the reader sees", async () => {
    await withDevices(async (query, a) => {
      await query("delete from public.team_members where entity_id = $1", [a.id]);
      const menu = await asked<Menu>(query, a.people.manager, "public.places_menu()");
      expect(menu.map(({ name, areas }) => [name, areas.map((area) => area.name)])).toEqual([["Head", ["Sales"]]]);
    });
  });
});

type MyDay = {
  date: string;
  time_zone: string;
  today: Row | null;
  week: { day: string; figures: Row | null }[];
};
const myDay = (query: Query, by: Person) => asked<MyDay | null>(query, by, "public.my_day()");
const mayOpen = async (query: Query, by: Person) => (await asked<{ my_day: boolean }>(query, by, "public.me()")).my_day;
const figures = ["break", "first_at", "idle", "last_at", "productive", "worked"];

describe("My Day", () => {
  it("has the six figures of today and of each of the last 7 days, and nothing else", async () => {
    await withDevices(async (query, a) => {
      await upload(query, "employee", {
        minutes: minutes("10:00", `${"k".repeat(20)}${".".repeat(10)}`),
        apps: [piece("10:00", "10:20", "Tally")],
      });
      // One minute, which is always of today.
      await upload(query, "employee", { minutes: await lately(query, "k") });
      await sumUp(query);
      const seen = (await myDay(query, a.people.employee))!;
      expect(Object.keys(seen).sort()).toEqual(["date", "time_zone", "today", "week"]);
      expect(seen).toMatchObject({ date: dayBefore(-1), time_zone: "Asia/Kolkata" });
      expect(Object.keys(seen.today!).sort()).toEqual(figures);
      expect(seen.week.map(({ day }) => day)).toEqual([7, 6, 5, 4, 3, 2, 1].map((n) => dayBefore(n - 1)));
      const { figures: last } = seen.week.at(-1)!;
      expect(Object.keys(last!).sort()).toEqual(figures);
      expect(last).toMatchObject({ worked: 20, productive: 20, break: 0, idle: 10 });
      expect(new Date(last!["first_at"] as string)).toEqual(at("10:00"));
      expect(seen.week[0]!.figures).toBeNull();
      expect(JSON.stringify(seen)).not.toContain("Tally");
    });
  });

  it("doesn't count a break as idle time too, and leaves out idle time that isn't kept", async () => {
    await withDevices(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("10:00", `${"k".repeat(20)}${".".repeat(30)}k`) });
      await sumUp(query);
      await query(
        `update public.daily_summaries set break_min = 10, breaks = tstzmultirange(tstzrange($3, $4))
         where person_id = $1 and day = $2`,
        [a.people.employee.id, yesterday, at("10:30"), at("10:40")],
      );
      const last = async () => (await myDay(query, a.people.employee))!.week.at(-1)!.figures;
      expect(await last()).toMatchObject({ idle: 20, break: 10 });
      await query("update public.daily_summaries set idle_discarded = true where person_id = $1", [
        a.people.employee.id,
      ]);
      expect(await last()).toMatchObject({ idle: null });
    });
  });

  it("is hidden from someone in Background mode, by their role or by themself, and from who isn't monitored", async () => {
    await withDevices(async (query, a) => {
      const { employee } = a.people;
      expect([await mayOpen(query, employee), (await myDay(query, employee)) !== null]).toEqual([true, true]);
      for (const change of ["mode_override = 'background'", "mode_override = null, is_monitored = false"]) {
        await query(`update public.users set ${change} where id = $1`, [employee.id]);
        expect([await mayOpen(query, employee), await myDay(query, employee)]).toEqual([false, null]);
      }
      await query("update public.users set is_monitored = true where id = $1", [employee.id]);
      await query(
        "update public.roles set default_mode = 'background' where id = (select role_id from public.users where id = $1)",
        [employee.id],
      );
      expect(await mayOpen(query, employee)).toBe(false);
      await query("update public.users set mode_override = 'interactive' where id = $1", [employee.id]);
      expect(await mayOpen(query, employee)).toBe(true);
    });
  });
});

it("an Employee opens none of the pages about others", async () => {
  await withDevices(async (query, a) => {
    for (const page of [
      "public.summary_day(current_date)",
      "public.now_board()",
      "public.place_page(null)",
      "public.places_menu()",
    ])
      expect([page, await refused(query, a.people.employee, page)]).toEqual([
        page,
        expect.stringContaining("forbidden"),
      ]);
  });
});

it("the places need the right to see devices, and the other pages don't", async () => {
  await withDevices(async (query, a) => {
    await query(
      `delete from public.role_permissions where permission = 'devices.view'
         and role_id = (select role_id from public.users where id = $1)`,
      [a.people.manager.id],
    );
    expect(await refused(query, a.people.manager, "public.places_menu()")).toContain("forbidden");
    expect(await refused(query, a.people.manager, "public.place_page(null)")).toContain("forbidden");
    expect((await summary(query, a.people.manager)).people).toBeGreaterThan(0);
  });
});

it("each page is there within half a second for 10,000 people, for an Admin and for a manager", async () => {
  await withDevices(async (query, a) => {
    // What happens for each new row would take a minute here, and it isn't what this measures.
    await query("set local session_replication_role = replica");
    await crowd(query, a, 10_000);
    await query(
      "insert into public.team_members (entity_id, team_id, user_id) select $1, $2, id from public.users where entity_id = $1 and first_name = 'New'",
      [a.id, a.teams.desk],
    );
    await query(
      `insert into public.devices (entity_id, sequence, number, windows_name, windows_version, program_version, seat_state, device_use,
         ownership, person_id, location_id, area_id, last_seen_at)
       select entity_id, 100 + row_number() over (order by id), 'DEV-' || 10000 + row_number() over (order by id), 'NEW', '10.0', '0.1.0', 'ok', 'personal', 'company', id,
         home_location_id, area_id, now() from public.users where entity_id = $1 and first_name = 'New'`,
      [a.id],
    );
    await query(
      `insert into public.device_assignments (entity_id, device_id, device_use, ownership, person_id, location_id, area_id, starts_at)
       select entity_id, id, device_use, ownership, person_id, location_id, area_id, now() - interval '30 days' from public.devices where entity_id = $1 and windows_name = 'NEW'`,
      [a.id],
    );
    await query(
      `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state, keys)
       select p.entity_id, p.id, p.person_id, p.location_id, p.area_id, date_trunc('minute', now()) - n * interval '1 minute',
         'active', 40 from public.devices p, generate_series(0, 9) n where p.entity_id = $1 and p.windows_name = 'NEW'`,
      [a.id],
    );
    await query(
      `insert into public.daily_summaries (entity_id, person_id, day, state, first_at, last_at, worked_min, neutral_min, day_from, day_to)
       select entity_id, id, d, 'complete', now() - interval '1 hour', now(), 60, 60, d::timestamp at time zone 'Asia/Kolkata',
         (d + 1)::timestamp at time zone 'Asia/Kolkata'
       from public.users, (values ($2::date), ($2::date + 1)) v (d) where entity_id = $1 and first_name = 'New'`,
      [a.id, yesterday],
    );
    // The first page of the summary is full of people with a whole day behind them.
    await query(
      `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state, keys)
       select p.entity_id, p.id, p.person_id, p.location_id, p.area_id, $2::timestamptz + n * interval '1 minute', 'active', 40
       from public.devices p, generate_series(0, 539) n where p.entity_id = $1 and p.windows_name = 'NEW' and p.sequence <= 160`,
      [a.id, at("09:00")],
    );
    await query(
      `insert into public.app_usage (id, entity_id, device_id, person_id, location_id, area_id, app_name, started_at, ended_at)
       select gen_random_uuid(), p.entity_id, p.id, p.person_id, p.location_id, p.area_id, 'App ' || n % 40,
         $2::timestamptz + n * interval '40 seconds', $2::timestamptz + (n + 1) * interval '40 seconds'
       from public.devices p, generate_series(0, 809) n where p.entity_id = $1 and p.windows_name = 'NEW' and p.sequence <= 160`,
      [a.id, at("09:00")],
    );
    await query("set local session_replication_role = origin");
    await query(
      "select app.sum_day(entity_id, person_id, null, $2) from public.devices where entity_id = $1 and windows_name = 'NEW' and sequence <= 160",
      [a.id, yesterday],
    );
    await query("analyze public.users, public.devices, public.device_assignments, public.team_members");
    await query("analyze public.activity_minutes, public.daily_summaries");
    const slow: string[] = [];
    for (const person of [a.people.admin, a.people.lead])
      for (const page of [
        `public.summary_day('${yesterday}')`,
        "public.now_board()",
        `public.place_page('${a.locations.head}')`,
        "public.places_menu()",
        "public.my_day()",
      ]) {
        const took: number[] = [];
        for (let n = 0; n < 3; n++) {
          const from = performance.now();
          await as(query, person.signIn, () => call(query, page));
          took.push(performance.now() - from);
        }
        if (Math.min(...took) > 500)
          slow.push(
            `${page} for ${person === a.people.admin ? "admin" : "lead"}: ${took.map(Math.round).join(", ")} ms`,
          );
      }
    expect(slow).toEqual([]);
  });
}, 60_000);
