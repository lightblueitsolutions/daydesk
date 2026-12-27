import { afterAll, describe, expect, it } from "vitest";
import { createPool, type Query, type Row } from "./client";
import { minutes, piece, upload as send, withDevicesOn, yesterday } from "./device-data";
import { asked, asTheyAre, refused } from "./people-ask";
import { create, include, list, marksOf, namesOn, put, putCall, read, say, type Since } from "./profile-calls";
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

const give = (query: Query, by: Person, profile: string, given: Person[], since: Since = "today") =>
  put(query, by, profile, { scope: given.map((person) => include("person", person.id)) }, since);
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
  await send(query, "employee", {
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
      await say(query, a.people.admin, "company", "Marg ERP", "productive");
      await say(query, a.people.admin, "company", "https://www.Netflix.com/in", "unproductive");
      expect(await marksOf(query, a.people.admin, "company")).toEqual({
        "app Marg ERP": "productive",
        "app Tally": "productive",
        "site netflix.com": "unproductive",
      });
      expect(
        await refused(query, a.people.admin, putCall, [
          "company",
          JSON.stringify({ changes: [{ kind: null, name: " ", verdict: "neutral" }] }),
          "today",
        ]),
      ).toBe("invalid: name");
    });
  });

  it("of a company without any team can be filled too", async () => {
    await withDevices(async (query, a) => {
      await query("set local session_replication_role = replica");
      await query("delete from public.teams where entity_id = $1", [a.id]);
      await query("set local session_replication_role = origin");
      expect(await say(query, a.people.admin, "company", "Marg ERP", "productive")).toMatchObject({ recounted: true });
    });
  });

  it("writes down what is added as neutral too, because the task check asks what is on a list", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const profile = await create(query, admin, "Editors", [], {}, "today");
      const now = (which: string, name: string, verdict: string | null) =>
        say(query, admin, which, name, verdict, "today", "app");
      await now("company", "Paint", "neutral");
      await now("company", "Paint", "neutral");
      await now(profile, "Tally", "productive");
      expect(await now(profile, "Tally", null)).toMatchObject({ saved: 1, recounted: true });
      const entries = await query(
        "select detail, before_after as is from public.audit_log where entity_id = $1 and action like 'Productivity % changed' order by cmin::text::bigint",
        [a.id],
      );
      const change = (name: string, was: string | null, now: string | null) => ({
        before: { entries: { [name]: was } },
        after: { entries: { [name]: now } },
      });
      expect(entries).toEqual([
        { detail: "Company list", is: change("Paint", null, "neutral") },
        { detail: "Editors profile", is: change("Tally", null, "productive") },
        { detail: "Editors profile", is: change("Tally", "productive", null) },
      ]);
    });
  });

  it("lets a name go again, and days that are shown follow", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await workedYesterday(query);
      await say(query, admin, "company", "youtube.com", "unproductive");
      expect(await split(query, employee.id)).toEqual({ p: 0, n: 10, u: 10 });
      expect(await say(query, admin, "company", "youtube.com", null)).toMatchObject({ saved: 1, recounted: true });
      expect(await split(query, employee.id)).toEqual({ p: 0, n: 20, u: 0 });
      // It was used, so it is offered still, but it is on no list.
      expect(await marksOf(query, admin, "company")).toEqual({ "app Tally": "productive" });
      const used = await asked<{ rows: Row[] }>(query, admin, "public.profiles_unlisted()");
      expect(used.rows.map(({ name }) => name)).toContain("youtube.com");
      // Once more it changes nothing.
      expect(await say(query, admin, "company", "youtube.com", null)).toMatchObject({ saved: 0 });
      const [entry] = await query(
        "select detail, before_after from public.audit_log where entity_id = $1 and action = 'Productivity list changed' and before_after -> 'after' -> 'entries' = $2",
        [a.id, JSON.stringify({ "youtube.com": null })],
      );
      expect(entry).toEqual({
        detail: "Company list",
        before_after: {
          before: { entries: { "youtube.com": "unproductive" } },
          after: { entries: { "youtube.com": null }, counts_from: "all reports" },
        },
      });
    });
  });

  it("of a team goes back to the company's word when its own is taken off", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      const desk = await create(query, admin, "Desk", [include("team", a.teams.desk)]);
      const counts = async () =>
        (await query("select app.verdict_of($1, $2, 'Tally', null) as is", [a.id, employee.id]))[0]!.is;
      await say(query, admin, desk, "Tally", "unproductive");
      expect(await counts()).toBe("unproductive");
      await say(query, admin, desk, "tally", null);
      expect(await counts()).toBe("productive");
      // The company's own entry isn't the team's to take away.
      expect(await say(query, admin, desk, "Tally", null)).toMatchObject({ saved: 0 });
      expect(await counts()).toBe("productive");
    });
  });
});

describe("a profile for chosen people", () => {
  it("beats their team's list, which beats the company's, and what it doesn't name follows those", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee, lead } = a.people;
      const mark = (which: string, site: string, verdict: string) => say(query, admin, which, site, verdict);
      await mark("company", "youtube.com", "unproductive");
      await mark("company", "news.example", "unproductive");
      await mark("company", "games.example", "unproductive");
      const desk = await create(query, admin, "Desk", [include("team", a.teams.desk)]);
      await mark(desk, "youtube.com", "neutral");
      await mark(desk, "news.example", "neutral");
      const profile = await create(query, admin, "Video editors");
      await mark(profile, "youtube.com", "productive");
      expect(await verdictOf(query, a, employee, "youtube.com")).toBe("neutral");
      await give(query, admin, profile, [employee]);
      expect(await verdictOf(query, a, employee, "youtube.com")).toBe("productive");
      expect(await verdictOf(query, a, employee, "news.example")).toBe("neutral");
      expect(await verdictOf(query, a, employee, "games.example")).toBe("unproductive");
      expect(await verdictOf(query, a, employee, "other.example")).toBe("neutral");
      expect(await verdictOf(query, a, lead, "youtube.com")).toBe("unproductive");
      // Also where it is the stricter one of the two.
      await mark(profile, "youtube.com", "unproductive");
      expect(await verdictOf(query, a, employee, "youtube.com")).toBe("unproductive");
    });
  });

  it("leaves the days before it was given as they were, and counts for those that follow", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await workedYesterday(query);
      const profile = await create(query, admin, "Video editors", [], { "youtube.com": "productive" });
      // A day that still goes on takes it at once.
      await query(
        `insert into public.daily_summaries (entity_id, person_id, day, state, worked_min, neutral_min, team_ids, apps, app_min, lists,
           list_levels, on_device, devices)
         select entity_id, person_id, (now() at time zone 'Asia/Kolkata')::date, 'partial', worked_min, neutral_min, team_ids, apps, app_min,
           lists, list_levels, on_device, devices from public.daily_summaries where person_id = $1 and day = $2`,
        [employee.id, yesterday],
      );
      await give(query, admin, profile, [employee]);
      const [today] = await query(
        "select productive_min as p from public.daily_summaries where person_id = $1 and day > $2",
        [employee.id, yesterday],
      );
      expect(today).toEqual({ p: 10 });
      expect(await split(query, employee.id)).toEqual({ p: 0, n: 20, u: 0 });
      // From the first report on, when that is asked for.
      await put(query, admin, profile, { changes: [{ name: "Stock Keeper", verdict: "productive" }] }, "all");
      expect(await split(query, employee.id)).toEqual({ p: 20, n: 0, u: 0 });
      // The profile goes. The day that it judged stays.
      await asked(query, admin, "public.profile_end($1)", [profile]);
      await say(query, admin, "company", "youtube.com", "unproductive");
      expect(await split(query, employee.id)).toEqual({ p: 20, n: 0, u: 0 });
      expect(await verdictOf(query, a, employee, "youtube.com")).toBe("unproductive");
    });
  });

  it("has a name of its own, which can change", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const profile = await create(query, admin, "Editors");
      const called = (which: string, name: string) =>
        refused(query, admin, putCall, [which, JSON.stringify({ name }), "today"]);
      expect(await called("new", " editors ")).toBe("duplicate: name");
      expect(await called("new", "x")).toBe("invalid: name");
      expect(await called("new", "x".repeat(61))).toBe("invalid: name");
      await create(query, admin, "Counter");
      expect(await called(profile, "COUNTER")).toBe("duplicate: name");
      await put(query, admin, profile, { name: "Video editors" });
      expect(await namesOn(query, admin)).toEqual(["Counter", "Video editors"]);
      // Once one is gone its name is free.
      await asked(query, admin, "public.profile_end($1)", [profile]);
      expect(await read(query, admin, profile)).toBeNull();
      await create(query, admin, "Video editors");
      expect(await called(profile, "Again")).toBe("not_found");
      expect(await refused(query, admin, "public.profile_end($1)", [profile])).toBe("not_found");
    });
  });

  it("can be given on the form of one person, too", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee, lead } = a.people;
      const profile = await create(query, admin, "Editors", [include("person", lead.id)], { "youtube.com": "neutral" });
      const details = () =>
        asked<{ profile_id: string | null; profiles: Row[] }>(query, admin, "public.user_details($1)", [employee.id]);
      expect(await details()).toMatchObject({ profile_id: null, profiles: [{ id: profile, name: "Editors" }] });
      const update = async (typed: Row) =>
        asked(query, admin, "public.user_update($1, $2, null)", [
          employee.id,
          JSON.stringify(await asTheyAre(query, employee, typed)),
        ]);
      const covered = async () =>
        (await list(query, admin)).profiles.find(({ id }) => id === profile)!.scope.map(({ label }) => label);
      await update({ profile_id: profile });
      expect((await details()).profile_id).toBe(profile);
      expect((await covered()).sort()).toEqual(["employee Test", "lead Test"]);
      // A form that doesn't ask changes nothing.
      await update({});
      expect((await details()).profile_id).toBe(profile);
      await update({ profile_id: "" });
      expect((await details()).profile_id).toBeNull();
      expect(await covered()).toEqual(["lead Test"]);
      // Two that name one person: the form shows both, and "none" takes the person off each.
      const second = await create(query, admin, "Buyers", [include("person", employee.id)], {}, "today");
      await put(
        query,
        admin,
        profile,
        { scope: [include("person", employee.id), include("person", lead.id)] },
        "today",
      );
      expect(await details()).toMatchObject({ profile_id: second, more_profiles: ["Editors"] });
      await update({ profile_id: "" });
      expect(await details()).toMatchObject({ profile_id: null, more_profiles: [] });
      expect(await covered()).toEqual(["lead Test"]);
      const entries = await query(
        "select before_after from public.audit_log where entity_id = $1 and action = 'User changed' order by cmin::text::bigint",
        [a.id],
      );
      expect(entries.map((entry) => entry.before_after)).toEqual([
        { before: { productivity_profile: null }, after: { productivity_profile: "Editors" } },
        { before: { productivity_profile: "Editors" }, after: { productivity_profile: null } },
        { before: { productivity_profile: "Buyers, Editors" }, after: { productivity_profile: null } },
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

it("profiles are 200 at most in one company", async () => {
  await withDevices(async (query, a) => {
    await query(
      "insert into public.productivity_profiles (entity_id, name) select $1, 'Number ' || n from generate_series(1, 200) n",
      [a.id],
    );
    expect(await refused(query, a.people.admin, "public.profile_put('new', '{\"name\": \"One more\"}')")).toBe(
      "limit_reached",
    );
    await query("set local statement_timeout = '2s'");
    expect((await list(query, a.people.admin)).figures).toMatchObject({ profiles: 200 });
  });
});

it("a profile is given to a team of 2,000 people, and removed again, well inside the time that the site waits", async () => {
  await withDevices(async (query, a) => {
    const { admin, employee } = a.people;
    const people = await query<{ id: string }>(
      `insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status)
       select entity_id, app.new_user_number(), 'Person', n::text, role_id, home_location_id, area_id, 'active'
       from public.users cross join generate_series(1, 2000) n where id = $1 returning id`,
      [employee.id],
    );
    const ids = people.map(({ id }) => id);
    await query("insert into public.team_members (entity_id, team_id, user_id) select $1, $2, unnest($3::uuid[])", [
      a.id,
      a.teams.desk,
      ids,
    ]);
    // Each of them works today.
    await workedYesterday(query);
    await query(
      `insert into public.daily_summaries (entity_id, person_id, day, state, worked_min, neutral_min, team_ids, apps, app_min, lists,
         list_levels, on_device, devices)
       select entity_id, one, (now() at time zone 'Asia/Kolkata')::date, 'partial', worked_min, neutral_min, team_ids, apps, app_min, lists,
         list_levels, on_device, devices from public.daily_summaries, unnest($1::uuid[]) one where person_id = $2 and day = $3`,
      [ids, employee.id, yesterday],
    );
    const marked = async () =>
      (
        await query<{ n: number }>(
          "select count(*)::int as n from public.daily_summaries where entity_id = $1 and productive_min = 10",
          [a.id],
        )
      )[0]!.n;
    const inside = async <T>(limit: string, work: () => Promise<T>) => {
      await query(`set local statement_timeout = '${limit}'`);
      const answer = await work();
      await query("set local statement_timeout = 0");
      return answer;
    };
    const profile = await inside("3s", () =>
      create(query, admin, "Everyone", [include("team", a.teams.desk)], { "youtube.com": "productive" }, "today"),
    );
    // What didn't fit in a second is done by the job that runs each minute.
    await inside("8s", () => query("select app.job_verdicts()"));
    expect(await marked()).toBe(2000);
    // The database picks its way by what it counted last, so each way must do.
    for (const counted of [false, true]) {
      if (counted) await query("analyze public.users, public.team_members, public.scope_items");
      const page = await inside("1s", () => list(query, admin));
      expect(page.profiles.find(({ id }) => id === profile)).toMatchObject({ people: 2001 });
      const used = await inside("1s", () => asked<{ rows: Row[] }>(query, admin, "public.profile_used($1)", [profile]));
      expect(used.rows).toHaveLength(2);
    }
    await inside("3s", () => asked(query, admin, "public.profile_end($1)", [profile]));
    await inside("8s", () => query("select app.job_verdicts()"));
    expect(await marked()).toBe(0);
  });
}, 30_000);
