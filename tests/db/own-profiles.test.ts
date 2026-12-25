import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, type Query, type Row } from "./client";
import { minutes, piece, upload, withDevicesOn, yesterday } from "./device-data";
import { asked, asTheyAre, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

// Lists that anyone may fill by hand, and profiles for chosen people (the owner's wish of 25 December 2026).
const pool = createPool();
afterAll(() => pool.end());
/** Without the profile that the made-up company comes with. */
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    await query("delete from public.productivity_profiles where entity_id = $1", [a.id]);
    await work(query, a);
  });
const withTwo = withTwoCustomers(pool);

type Listed = {
  lists: { id: string; name: string }[];
  profiles: { id: string; name: string }[];
  people: { user_number: string; name: string }[] | null;
  found: number;
  listed: number;
  rows: { kind: string; name: string; verdict: string; differs: boolean; own: boolean }[];
};
type Imported = { saved: number; kept: number; recounted: boolean; problems: Row[] };

const page = (query: Query, by: Person, list: string | null = null) =>
  asked<Listed | null>(query, by, "public.profile_page($1, 1)", [list]);
const save = (query: Query, by: Person, list: string | null, kind: string | null, name: string, verdict: string) =>
  asked<boolean>(query, by, "public.profile_save($1, $2, $3, $4)", [list, kind, name, verdict]);
const remove = (query: Query, by: Person, list: string | null, kind: string, name: string) =>
  asked<{ verdict: string | null; recounted: boolean }>(query, by, "public.profile_remove($1, $2, $3)", [
    list,
    kind,
    name,
  ]);
const fill = (query: Query, by: Person, list: string | null, rows: Row[], onlyNew = true) =>
  asked<Imported>(query, by, "public.profile_import($1, $2, $3)", [list, JSON.stringify(rows), onlyNew]);
const create = (query: Query, by: Person, name: string, copyOf: string | null = null, rows: Row[] = []) =>
  asked<string>(query, by, "public.profile_create($1, $2, $3)", [name, copyOf, JSON.stringify(rows)]);
const give = (query: Query, by: Person, profile: string, given: Person[], taken: Person[] = []) =>
  asked(query, by, "public.profile_people_save($1, $2, $3)", [
    profile,
    given.map((person) => person.id),
    taken.map((person) => person.id),
  ]);
const start = (query: Query, by: Person, team: string) => asked(query, by, "public.profile_start($1)", [team]);
const verdictOf = async (query: Query, a: Customer, person: Person, site: string) =>
  (await query("select app.verdict_of($1, $2, null, $3) as is", [a.id, person.id, site]))[0]!.is;

const split = async (query: Query, person: string) =>
  (
    await query(
      `select productive_min as p, neutral_min as n, unproductive_min as u from public.daily_summaries
       where person_id = $1 and day = $2`,
      [person, yesterday],
    )
  )[0];
const sums = (query: Query) => query("select app.job_summaries()");
/** Ten minutes in an app that is on no list, and ten on YouTube. */
const workedYesterday = async (query: Query) => {
  await upload(query, "employee", {
    minutes: minutes("10:00", "k".repeat(20)),
    apps: [
      piece("10:00", "10:10", "Stock Keeper"),
      piece("10:10", "10:20", "Google Chrome", { address: "https://www.youtube.com/watch" }),
    ],
  });
  await sums(query);
};

describe("a list, by hand", () => {
  it("takes an app or website that nobody has used yet, and tells one from the other", async () => {
    await withDevices(async (query, a) => {
      await save(query, a.people.admin, null, null, "Marg ERP", "productive");
      await save(query, a.people.admin, null, null, "https://www.Netflix.com/in", "unproductive");
      const list = await page(query, a.people.admin);
      expect(list!.rows).toEqual([
        { kind: "app", name: "Marg ERP", verdict: "productive", differs: false, own: true },
        { kind: "app", name: "Tally", verdict: "productive", differs: false, own: true },
        { kind: "site", name: "netflix.com", verdict: "unproductive", differs: false, own: true },
      ]);
      expect(list!.listed).toBe(3);
      expect(
        await refused(query, a.people.admin, "public.profile_save($1, $2, $3, $4)", [null, null, " ", "neutral"]),
      ).toBe("invalid: name");
    });
  });

  it("of a company without any team can be filled too", async () => {
    await withDevices(async (query, a) => {
      await query("set local session_replication_role = replica");
      await query("delete from public.teams where entity_id = $1", [a.id]);
      await query("set local session_replication_role = origin");
      expect(await save(query, a.people.admin, null, null, "Marg ERP", "productive")).toBe(true);
    });
  });

  it("writes down what is added as neutral too, because the task check asks what is on a list", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const profile = await create(query, admin, "Editors");
      await save(query, admin, null, "app", "Paint", "neutral");
      await save(query, admin, null, "app", "Paint", "neutral");
      await save(query, admin, profile, "app", "Tally", "productive");
      expect(await remove(query, admin, profile, "app", "Tally")).toEqual({ verdict: null, recounted: true });
      const entries = await query(
        "select detail, before_after as is from public.audit_log where entity_id = $1 and action = 'Productivity list changed' order by cmin::text::bigint",
        [a.id],
      );
      expect(entries).toEqual([
        { detail: "Company list", is: { before: { Paint: null }, after: { Paint: "neutral" } } },
        { detail: "Editors profile", is: { before: { Tally: null }, after: { Tally: "productive" } } },
        { detail: "Editors profile", is: { before: { Tally: "productive" }, after: { Tally: null } } },
      ]);
    });
  });

  it("lets a name go again, and days that are shown follow", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      await save(query, a.people.admin, null, "site", "youtube.com", "unproductive");
      expect(await split(query, a.people.employee.id)).toEqual({ p: 0, n: 10, u: 10 });
      expect(await remove(query, a.people.admin, null, "site", "youtube.com")).toEqual({
        verdict: "neutral",
        recounted: true,
      });
      expect(await split(query, a.people.employee.id)).toEqual({ p: 0, n: 20, u: 0 });
      // It was used, so it is offered still, but it is on no list.
      const list = await page(query, a.people.admin);
      expect(list!.rows.find((row) => row.name === "youtube.com")).toMatchObject({ verdict: "neutral", own: false });
      expect(await refused(query, a.people.admin, "public.profile_remove(null, 'site', 'youtube.com')")).toBe(
        "not_found",
      );
      const [entry] = await query(
        "select detail, before_after from public.audit_log where entity_id = $1 and action = 'Productivity list changed' and before_after -> 'after' = $2",
        [a.id, JSON.stringify({ "youtube.com": null })],
      );
      expect(entry).toEqual({
        detail: "Company list",
        before_after: { before: { "youtube.com": "unproductive" }, after: { "youtube.com": null } },
      });
    });
  });

  it("of a team goes back to the company's word when its own is taken off", async () => {
    await withDevices(async (query, a) => {
      await start(query, a.people.admin, a.teams.desk);
      await save(query, a.people.admin, a.teams.desk, "app", "Tally", "unproductive");
      const row = async () => (await page(query, a.people.admin, a.teams.desk))!.rows[0];
      expect(await row()).toMatchObject({ verdict: "unproductive", differs: true, own: true });
      expect(await remove(query, a.people.admin, a.teams.desk, "app", "tally")).toMatchObject({
        verdict: "productive",
      });
      expect(await row()).toMatchObject({ verdict: "productive", differs: false, own: false });
      // The company's own entry isn't the team's to take away.
      expect(await refused(query, a.people.admin, "public.profile_remove($1, 'app', 'Tally')", [a.teams.desk])).toBe(
        "not_found",
      );
    });
  });
});

describe("a template", () => {
  const template = [
    { name: "Tally", kind: "app", group: "neutral" },
    { name: "Paint.NET", kind: "app", group: "productive" },
    { name: "youtube.com", kind: "site", group: "unproductive" },
  ];

  it("adds what isn't on the list and leaves every choice that is", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      expect(await fill(query, a.people.admin, null, template)).toEqual({
        saved: 2,
        kept: 1,
        problems: [],
        recounted: true,
      });
      expect((await page(query, a.people.admin))!.rows.map((row) => [row.kind, row.name, row.verdict])).toEqual([
        ["app", "Paint.NET", "productive"],
        ["app", "Tally", "productive"],
        ["site", "youtube.com", "unproductive"],
        ["app", "Stock Keeper", "neutral"],
      ]);
      expect(await split(query, a.people.employee.id)).toEqual({ p: 0, n: 10, u: 10 });
      // Once more changes nothing.
      expect(await fill(query, a.people.admin, null, template)).toMatchObject({ saved: 0, kept: 3 });
    });
  });

  it("in a team's list has its own say, also where the company names the same app", async () => {
    await withDevices(async (query, a) => {
      await start(query, a.people.admin, a.teams.desk);
      expect(await fill(query, a.people.admin, a.teams.desk, template)).toMatchObject({ saved: 3, kept: 0 });
      expect((await page(query, a.people.admin, a.teams.desk))!.rows).toContainEqual({
        kind: "app",
        name: "Tally",
        verdict: "neutral",
        differs: true,
        own: true,
      });
    });
  });
});

describe("a profile for chosen people", () => {
  it("beats their team's list, which beats the company's, and what it doesn't name follows those", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee, lead } = a.people;
      const say = (list: string | null, site: string, verdict: string) =>
        save(query, admin, list, "site", site, verdict);
      await say(null, "youtube.com", "unproductive");
      await say(null, "news.example", "unproductive");
      await say(null, "games.example", "unproductive");
      await start(query, admin, a.teams.desk);
      await say(a.teams.desk, "youtube.com", "neutral");
      await say(a.teams.desk, "news.example", "neutral");
      const profile = await create(query, admin, "Video editors");
      await say(profile, "youtube.com", "productive");
      expect(await verdictOf(query, a, employee, "youtube.com")).toBe("neutral");
      await give(query, admin, profile, [employee]);
      expect(await verdictOf(query, a, employee, "youtube.com")).toBe("productive");
      expect(await verdictOf(query, a, employee, "news.example")).toBe("neutral");
      expect(await verdictOf(query, a, employee, "games.example")).toBe("unproductive");
      expect(await verdictOf(query, a, employee, "other.example")).toBe("neutral");
      expect(await verdictOf(query, a, lead, "youtube.com")).toBe("unproductive");
      // Also where it is the stricter one of the two.
      await say(profile, "youtube.com", "unproductive");
      expect(await verdictOf(query, a, employee, "youtube.com")).toBe("unproductive");
    });
  });

  it("counts for the task check too", async () => {
    await withDevices(async (query, a) => {
      const profile = await create(query, a.people.admin, "Video editors");
      await save(query, a.people.admin, profile, "site", "youtube.com", "neutral");
      const listed = async () =>
        (await query("select app.is_listed($1, $2, 'site', 'm.youtube.com') as is", [a.id, a.people.employee.id]))[0]!
          .is;
      expect(await listed()).toBe(false);
      await give(query, a.people.admin, profile, [a.people.employee]);
      expect(await listed()).toBe(true);
    });
  });

  it("leaves the days before it was given as they were, and counts for those that follow", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      const profile = await create(query, a.people.admin, "Video editors");
      await save(query, a.people.admin, profile, "site", "youtube.com", "productive");
      await query("delete from app.days_to_sum where person_id = $1", [a.people.employee.id]);
      await give(query, a.people.admin, profile, [a.people.employee]);
      // Today, or the night that still goes on, is worked out again. A day that is over keeps its lists.
      expect(await query("select from app.days_to_sum where person_id = $1", [a.people.employee.id])).not.toHaveLength(
        0,
      );
      const [today] = await query(
        "select $3 = any ((app.frame_of($1, $2, null, (now() at time zone 'Asia/Kolkata')::date)).teams) as judged",
        [a.id, a.people.employee.id, profile],
      );
      expect(today!.judged).toBe(true);
      await sums(query);
      expect(await split(query, a.people.employee.id)).toEqual({ p: 0, n: 20, u: 0 });
      // As if yesterday had been worked with it.
      await query("update public.daily_summaries set team_ids = team_ids || $2::uuid where person_id = $1", [
        a.people.employee.id,
        profile,
      ]);
      expect(await save(query, a.people.admin, profile, "app", "Stock Keeper", "productive")).toBe(true);
      expect(await split(query, a.people.employee.id)).toEqual({ p: 20, n: 0, u: 0 });
      // The profile goes. The day that it judged stays.
      await asked(query, a.people.admin, "public.profile_end($1)", [profile]);
      await save(query, a.people.admin, null, "site", "youtube.com", "unproductive");
      expect(await split(query, a.people.employee.id)).toEqual({ p: 20, n: 0, u: 0 });
      expect(await verdictOf(query, a, a.people.employee, "youtube.com")).toBe("unproductive");
    });
  });

  it("starts empty, from a template, or as a copy of another list", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const own = async (list: string) =>
        (await page(query, admin, list))!.rows.filter((row) => row.own).map((row) => [row.name, row.verdict]);
      const empty = await create(query, admin, "Empty");
      expect(await own(empty)).toEqual([]);
      const editors = await create(query, admin, "Editors", null, [
        { name: "youtube.com", group: "productive" },
        { name: "Tally", group: "unproductive" },
      ]);
      expect(await own(editors)).toEqual([
        ["Tally", "unproductive"],
        ["youtube.com", "productive"],
      ]);
      const copy = await create(query, admin, "Editors 2", editors);
      await save(query, admin, copy, "app", "Tally", "neutral");
      expect(await own(copy)).toEqual([
        ["Tally", "neutral"],
        ["youtube.com", "productive"],
      ]);
      expect((await own(editors))[0]).toEqual(["Tally", "unproductive"]);
      await start(query, admin, a.teams.desk);
      await save(query, admin, a.teams.desk, "app", "Paint", "productive");
      expect(await own(await create(query, admin, "Like the desk", a.teams.desk))).toEqual([["Paint", "productive"]]);
      expect((await page(query, admin))!.profiles.map((profile) => profile.name)).toEqual([
        "Editors",
        "Editors 2",
        "Empty",
        "Like the desk",
      ]);
    });
  });

  it("has a name of its own, which can change", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const profile = await create(query, admin, "Editors");
      const bad = (name: string) => refused(query, admin, "public.profile_create($1, null, '[]')", [name]);
      expect(await bad(" editors ")).toBe("duplicate: name");
      expect(await bad("x")).toBe("invalid: name");
      expect(await bad("x".repeat(61))).toBe("invalid: name");
      await create(query, admin, "Counter");
      expect(await refused(query, admin, "public.profile_rename($1, 'COUNTER')", [profile])).toBe("duplicate: name");
      await asked(query, admin, "public.profile_rename($1, $2)", [profile, "Video editors"]);
      expect((await page(query, admin))!.profiles.map(({ name }) => name)).toEqual(["Counter", "Video editors"]);
      // Once one is gone its name is free.
      await asked(query, admin, "public.profile_end($1)", [profile]);
      expect(await page(query, admin, profile)).toBeNull();
      await create(query, admin, "Video editors");
      for (const call of ["profile_end($1)", "profile_rename($1, 'Again')", "profile_people($1)"])
        expect(await refused(query, admin, `public.${call}`, [profile]), call).toBe("not_found");
    });
  });

  it("belongs to one person at a time only once: a new one takes the place of the last", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee, lead } = a.people;
      const [first, second] = [await create(query, admin, "First"), await create(query, admin, "Second")];
      await give(query, admin, first, [employee, lead]);
      await give(query, admin, second, [employee]);
      const people = async (profile: string) =>
        (await page(query, admin, profile))!.people!.map((person) => person.name);
      expect(await people(first)).toEqual(["lead Test"]);
      expect(await people(second)).toEqual(["employee Test"]);
      type Choice = { id: string; profile: string | null; here: boolean };
      const choices = await asked<Choice[]>(query, admin, "public.profile_people($1)", [first]);
      expect(choices.find((one) => one.id === employee.id)).toMatchObject({ profile: "Second", here: false });
      expect(choices.find((one) => one.id === lead.id)).toMatchObject({ profile: "First", here: true });
      expect(choices.find((one) => one.id === admin.id)).toMatchObject({ profile: null, here: false });
      // Taking it from someone who has another one by now changes nothing.
      await give(query, admin, first, [], [employee, lead]);
      expect(await people(second)).toEqual(["employee Test"]);
      expect(await people(first)).toEqual([]);
      const entries = await query(
        "select detail, before_after from public.audit_log where entity_id = $1 and action = 'Productivity profile people changed' order by cmin::text::bigint",
        [a.id],
      );
      expect(entries.map(({ detail, before_after }) => [detail, before_after])).toEqual([
        ["First profile", { before: {}, after: { given_to: ["employee Test", "lead Test"] } }],
        ["Second profile", { before: {}, after: { given_to: ["employee Test (had First)"] } }],
        ["First profile", { before: { taken_from: ["lead Test"] }, after: {} }],
      ]);
    });
  });

  it("can be given on the form of one person, too", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      const profile = await create(query, admin, "Editors");
      const details = () =>
        asked<{ profile_id: string | null; profiles: Row[] }>(query, admin, "public.user_details($1)", [employee.id]);
      expect(await details()).toMatchObject({ profile_id: null, profiles: [{ id: profile, name: "Editors" }] });
      const update = async (typed: Row) =>
        asked(query, admin, "public.user_update($1, $2, null)", [
          employee.id,
          JSON.stringify(await asTheyAre(query, employee, typed)),
        ]);
      await update({ profile_id: profile });
      expect((await details()).profile_id).toBe(profile);
      // A form that doesn't ask changes nothing.
      await update({});
      expect((await details()).profile_id).toBe(profile);
      await update({ profile_id: "" });
      expect((await details()).profile_id).toBeNull();
      const entries = await query(
        "select before_after from public.audit_log where entity_id = $1 and action = 'User changed' order by cmin::text::bigint",
        [a.id],
      );
      expect(entries.map((entry) => entry.before_after)).toEqual([
        { before: { productivity_profile: null }, after: { productivity_profile: "Editors" } },
        { before: { productivity_profile: "Editors" }, after: { productivity_profile: null } },
      ]);
      expect(
        await refused(query, admin, "public.user_update($1, $2, null)", [
          employee.id,
          JSON.stringify(await asTheyAre(query, employee, { profile_id: a.teams.desk })),
        ]),
      ).toBe("invalid: profile");
    });
  });
});

describe("profiles", () => {
  it("are changed only by those with the right, and never across customers", async () => {
    await withTwo(async (query, a, b) => {
      const theirs = await create(query, b.people.admin, "Theirs");
      const mine = await create(query, a.people.admin, "Mine");
      const calls: [string, unknown[]][] = [
        ["profile_create('New', null, '[]')", []],
        ["profile_rename($1, 'Other')", [mine]],
        ["profile_end($1)", [mine]],
        ["profile_people($1)", [mine]],
        ["profile_people_save($1, '{}', '{}')", [mine]],
        ["profile_remove(null, 'app', 'Tally')", []],
        ["profile_save($1, 'app', 'Tally', 'neutral')", [mine]],
      ];
      for (const [call, values] of calls)
        for (const person of [a.people.manager, a.people.employee])
          expect(await refused(query, person, `public.${call}`, values), call).toBe("forbidden");
      for (const [call, values] of calls.filter(([, values]) => values.length))
        expect(
          await refused(
            query,
            a.people.admin,
            `public.${call}`,
            values.map(() => theirs),
          ),
          call,
        ).toBe("not_found");
      expect(await refused(query, a.people.admin, "public.profile_create('New', $1, '[]')", [theirs])).toBe(
        "not_found",
      );
      expect(await page(query, a.people.admin, theirs)).toBeNull();
      expect(
        await refused(query, a.people.admin, "public.profile_people_save($1, $2, '{}')", [
          mine,
          [b.people.employee.id],
        ]),
      ).toBe("invalid: people");
      const [still] = await query(
        "select count(*)::int as n from public.productivity_profile_people where user_id = $1",
        [b.people.employee.id],
      );
      expect(still!.n).toBe(0);
    });
  });

  it("are seen by a manager who sees somebody in them, with only the people they see", async () => {
    await withTwo(async (query, a) => {
      const { admin, lead, employee, outsider } = a.people;
      const seen = await create(query, admin, "Seen");
      const other = await create(query, admin, "Other");
      await give(query, admin, seen, [employee, outsider]);
      await give(query, admin, other, [outsider]);
      const list = await page(query, lead, seen);
      expect(list!.profiles.map((profile) => profile.id)).toEqual([seen]);
      expect(list!.people!.map((person) => person.name)).toEqual(["employee Test"]);
      expect(await page(query, lead, other)).toBeNull();
      const read = (table: string) => as(query, lead.signIn, () => query(`select * from public.${table}`));
      expect((await read("productivity_profiles")).map((row) => row.id)).toEqual([seen]);
      expect((await read("productivity_profile_people")).map((row) => row.user_id)).toEqual([employee.id]);
      expect((await read("productivity_groups")).filter((row) => row.profile_id === other)).toEqual([]);
    });
  });

  it("are 100 at most in one company", async () => {
    await withDevices(async (query, a) => {
      await query(
        "insert into public.productivity_profiles (entity_id, name) select $1, 'Number ' || n from generate_series(1, 100) n",
        [a.id],
      );
      expect(await refused(query, a.people.admin, "public.profile_create('One more', null, '[]')")).toBe(
        "limit_reached",
      );
    });
  });
});

it("a profile is given to 2,000 people, and removed again, well inside the time that the site waits", async () => {
  await withDevices(async (query, a) => {
    const { admin, employee } = a.people;
    const people = await query<{ id: string }>(
      `insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status)
       select entity_id, app.new_user_number(), 'Person', n::text, role_id, home_location_id, area_id, 'active'
       from public.users cross join generate_series(1, 2000) n where id = $1 returning id`,
      [employee.id],
    );
    const ids = people.map(({ id }) => id);
    // Each of them works today, and waits to be counted.
    await query(
      `insert into app.days_to_sum (entity_id, person_id, day)
       select $1, one, (now() at time zone 'UTC')::date from unnest($2::uuid[]) one`,
      [a.id, ids],
    );
    const profile = await create(query, admin, "Everyone");
    const inside = async <T>(sql: string, values: unknown[], limit = "2s") => {
      await query(`set local statement_timeout = '${limit}'`);
      const answer = await asked<T>(query, admin, sql, values);
      await query("set local statement_timeout = 0");
      return answer;
    };
    await inside("public.profile_people_save($1, $2, '{}')", [profile, ids]);
    // The database picks its way by what it counted last, so each way must do. Reading takes a tenth of a second; it took
    // seconds, and once minutes, while the people that someone sees were worked out again for each of the 2,000.
    for (const counted of [false, true]) {
      if (counted) await query("analyze public.users, public.productivity_profile_people");
      const list = await inside<Listed>("public.profile_page($1, 1)", [profile], "1s");
      expect(list.people).toHaveLength(2000);
      const choice = await inside<Row[]>("public.profile_people($1)", [profile], "1s");
      expect(choice.length).toBeGreaterThanOrEqual(2000);
    }
    await inside("public.profile_end($1)", [profile]);
    expect(await query("select from public.productivity_profile_people where entity_id = $1", [a.id])).toHaveLength(0);
  });
}, 30_000);
