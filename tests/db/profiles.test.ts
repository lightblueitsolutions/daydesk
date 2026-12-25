import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, createPool, type Query, type Row } from "./client";
import { at, dayBefore, minutes, piece, upload as send, withDevicesOn, yesterday } from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import { create, include, list, marksOf, putCall, read, say, upload } from "./profile-calls";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) => withDevicesOn(pool, work);
const withTwo = withTwoCustomers(pool);

/** The verdicts that stand on a list. */
const save = (query: Query, by: Person, which: string, kind: string, name: string, verdict: string) =>
  say(query, by, which, name, verdict, "all", kind);
/** A profile for one team, as a team's list was. */
const start = (query: Query, by: Person, team: string) =>
  create(query, by, `Team ${team.slice(0, 8)}`, [include("team", team)]);
const importRows = (query: Query, by: Person, rows: Row[], profile = "") =>
  upload(
    query,
    by,
    rows.map((row) => ({ profile, ...row })),
  );

const split = async (query: Query, person: string, day = yesterday) =>
  (
    await query(
      `select productive_min as p, neutral_min as n, unproductive_min as u, worked_min as worked
       from public.daily_summaries where person_id = $1 and day = $2`,
      [person, day],
    )
  )[0];
const sums = (query: Query) => query("select app.job_summaries()");

/** The same day over and over, on the days before yesterday. */
const daysBefore = async (query: Query, person: string, days: number) => {
  await query("delete from public.daily_summaries where person_id = $1 and day <> $2", [person, yesterday]);
  await query(
    `insert into public.daily_summaries (entity_id, person_id, day, state, worked_min, neutral_min, team_ids, apps, app_min)
     select entity_id, person_id, day - n, state, worked_min, neutral_min, team_ids, apps, app_min
     from public.daily_summaries, generate_series(1, $2::int) n where person_id = $1`,
    [person, days],
  );
};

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

describe("the productive share", () => {
  it("counts an app in no group as neutral, and productive + neutral + unproductive is all that was worked", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      expect(await split(query, a.people.employee.id)).toEqual({ p: 0, n: 20, u: 0, worked: 20 });
      await save(query, a.people.admin, "company", "site", "youtube.com", "productive");
      expect(await split(query, a.people.employee.id)).toEqual({ p: 10, n: 10, u: 0, worked: 20 });
    });
  });

  it("follows the team's list where it differs from the company's, for that team's people only", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      await save(query, a.people.admin, "company", "site", "youtube.com", "unproductive");
      expect(await split(query, a.people.employee.id)).toMatchObject({ u: 10 });
      const desk = await start(query, a.people.admin, a.teams.desk);
      expect(await split(query, a.people.employee.id)).toMatchObject({ u: 10 });
      await save(query, a.people.admin, desk, "site", "youtube.com", "productive");
      expect(await split(query, a.people.employee.id)).toMatchObject({ p: 10, u: 0 });
      const sales = await start(query, a.people.admin, a.teams.sales);
      await save(query, a.people.admin, sales, "site", "youtube.com", "unproductive");
      expect(await split(query, a.people.employee.id)).toMatchObject({ p: 10, u: 0 });
    });
  });

  it("changes at once for days that are shown already, also for a device that nobody is credited on", async () => {
    await withDevices(async (query, a) => {
      await send(query, "stores", {
        minutes: minutes("10:00", "kkkkk", "counter"),
        apps: [{ ...piece("10:00", "10:05", "Tally"), account: minutes("10:00", "k", "counter")[0]!.account }],
      });
      await sums(query);
      const ofDevice = async () =>
        (
          await query(
            "select productive_min as p, unproductive_min as u from public.daily_summaries where device_id = $1",
            [a.devices.stores],
          )
        )[0];
      expect(await ofDevice()).toEqual({ p: 5, u: 0 });
      expect(await save(query, a.people.admin, "company", "app", "Tally", "unproductive")).toMatchObject({
        recounted: true,
      });
      expect(await ofDevice()).toEqual({ p: 0, u: 5 });
    });
  });

  it("keeps a day whose minutes are no longer there as it is", async () => {
    await withDevices(async (query, a) => {
      await query(
        `insert into public.daily_summaries (entity_id, person_id, day, state, worked_min, idle_min, productive_min, neutral_min)
         values ($1, $2, $3, 'complete', 100, 7, 60, 40)`,
        [a.id, a.people.employee.id, dayBefore(20)],
      );
      await save(query, a.people.admin, "company", "app", "Tally", "unproductive");
      expect(await split(query, a.people.employee.id, dayBefore(20))).toEqual({ p: 60, n: 40, u: 0, worked: 100 });
    });
  });

  it("is judged at once while the background jobs run, and the job goes over it once more", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      const other = await pool.connect();
      try {
        await other.query("begin");
        await other.query("select pg_advisory_xact_lock(hashtextextended('jobs_run', 0))");
        expect(await save(query, a.people.admin, "company", "site", "youtube.com", "productive")).toMatchObject({
          recounted: true,
        });
        expect(await split(query, a.people.employee.id)).toMatchObject({ p: 10 });
      } finally {
        await other.query("rollback");
        // And the change keeps no job from running.
        const free = await other.query("select pg_try_advisory_xact_lock(hashtextextended('jobs_run', 0)) as free");
        other.release();
        expect(free.rows).toEqual([{ free: true }]);
      }
      // As if the day had been worked out by the old list at that very moment.
      await query(
        "update public.daily_summaries set productive_min = 0, neutral_min = 20 where person_id = $1 and day = $2",
        [a.people.employee.id, yesterday],
      );
      await asServer(query, () => query("select public.jobs_run()"));
      expect(await split(query, a.people.employee.id)).toMatchObject({ p: 10 });
      expect(await query("select from app.recounts where entity_id = $1", [a.id])).toHaveLength(0);
    });
  });

  it("goes on where it stopped when there are more days than fit in one go", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      await daysBefore(query, a.people.employee.id, 9);
      await save(query, a.people.admin, "company", "site", "youtube.com", "productive");
      const wrong = "update public.daily_summaries set productive_min = 0, neutral_min = 20 where person_id = $1";
      await query(wrong, [a.people.employee.id]);
      const judged = async () =>
        (
          await query(
            `select count(*)::int as days, min(day)::text as oldest from public.daily_summaries
             where person_id = $1 and productive_min = 10`,
            [a.people.employee.id],
          )
        )[0];
      // No time at all: the three newest days are judged, and the rest waits.
      await query("select app.recount_days(clock_timestamp(), 3)");
      expect(await judged()).toEqual({ days: 3, oldest: dayBefore(2) });
      await query("select app.recount_days(clock_timestamp() + interval '5 seconds', 3)");
      expect(await judged()).toMatchObject({ days: 10 });
      expect(await query("select from app.recounts where entity_id = $1", [a.id])).toHaveLength(0);
    });
  });

  it("goes by the more allowing list for a person in two teams, also where one of them agrees with the company", async () => {
    await withDevices(async (query, a) => {
      await query("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
        a.id,
        a.teams.sales,
        a.people.employee.id,
      ]);
      await workedYesterday(query);
      await save(query, a.people.admin, "company", "site", "youtube.com", "neutral");
      const desk = await start(query, a.people.admin, a.teams.desk);
      const sales = await start(query, a.people.admin, a.teams.sales);
      await save(query, a.people.admin, desk, "site", "youtube.com", "unproductive");
      // The other team's list has no say of its own yet.
      expect(await split(query, a.people.employee.id)).toMatchObject({ u: 10 });
      await importRows(
        query,
        a.people.admin,
        [{ row: 2, name: "youtube.com", group: "neutral" }],
        `Team ${a.teams.sales.slice(0, 8)}`,
      );
      expect(await split(query, a.people.employee.id)).toMatchObject({ u: 0, n: 20 });
      await save(query, a.people.admin, sales, "site", "youtube.com", "productive");
      expect(await split(query, a.people.employee.id)).toMatchObject({ p: 10, n: 10 });
    });
  });

  const day = async (query: Query, a: Customer) => {
    const [person] = await query("select user_number from public.users where id = $1", [a.people.employee.id]);
    return asked<{ time_zone: string; day: Row; slots: Row[]; apps: Row[] }>(
      query,
      a.people.owner,
      "public.person_day($1, $2)",
      [person!.user_number, yesterday],
    );
  };

  it("of a day that is over stays with the teams of that day after a person moves to another", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      const desk = await start(query, a.people.admin, a.teams.desk);
      const sales = await start(query, a.people.admin, a.teams.sales);
      await query("update public.team_members set team_id = $2 where user_id = $1", [
        a.people.employee.id,
        a.teams.sales,
      ]);
      await save(query, a.people.admin, desk, "site", "youtube.com", "productive");
      await save(query, a.people.admin, sales, "site", "youtube.com", "unproductive");
      expect(await split(query, a.people.employee.id)).toMatchObject({ p: 10, u: 0 });
      const shown = await day(query, a);
      expect(shown.slots.map((slot) => slot.kind)).toEqual(["neutral", "productive"]);
      expect(shown.apps).toContainEqual(expect.objectContaining({ name: "youtube.com", verdict: "productive" }));
      // A late upload works that day out again, with the same teams.
      await send(query, "employee", { minutes: minutes("11:00", "k") });
      await sums(query);
      expect(await split(query, a.people.employee.id)).toEqual({ p: 10, n: 11, u: 0, worked: 21 });
    });
  });

  it("of a day that is over stays on the clock of that day after the person's place changes", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      const before = await day(query, a);
      await query(
        "update public.locations set time_zone = 'America/New_York' where id = (select home_location_id from public.users where id = $1)",
        [a.people.employee.id],
      );
      await save(query, a.people.admin, "company", "site", "youtube.com", "productive");
      expect(await split(query, a.people.employee.id)).toEqual({ p: 10, n: 10, u: 0, worked: 20 });
      const after = await day(query, a);
      expect(after.time_zone).toBe("Asia/Kolkata");
      expect(after.slots.map((slot) => slot.minute)).toEqual(before.slots.map((slot) => slot.minute));
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      expect(await split(query, a.people.employee.id)).toMatchObject({ worked: 20 });
    });
  });
});

describe("a list", () => {
  it("of the company names its groups and says who changed it last", async () => {
    await withDevices(async (query, a) => {
      await save(query, a.people.admin, "company", "site", "youtube.com", "unproductive");
      await save(query, a.people.admin, "company", "app", "Tally", "neutral");
      expect(await marksOf(query, a.people.owner, "company")).toEqual({
        "app Tally": "neutral",
        "site youtube.com": "unproductive",
      });
      expect((await read(query, a.people.owner, "company"))!.by).toBe("admin Test");
    });
  });

  it("of a team says only what is its own, and the company's stays as it is", async () => {
    await withDevices(async (query, a) => {
      const desk = await start(query, a.people.admin, a.teams.desk);
      expect(await marksOf(query, a.people.admin, desk)).toEqual({});
      await save(query, a.people.admin, desk, "app", "Tally", "unproductive");
      expect(await marksOf(query, a.people.admin, desk)).toEqual({ "app Tally": "unproductive" });
      expect(await marksOf(query, a.people.admin, "company")).toEqual({ "app Tally": "productive" });
      await save(query, a.people.admin, desk, "app", "Tally", "productive");
      expect(await marksOf(query, a.people.admin, desk)).toEqual({ "app Tally": "productive" });
    });
  });

  it("shows for each name what really counts, also when a team lists the site above it", async () => {
    await withDevices(async (query, a) => {
      const counts = async () =>
        (await query("select app.verdict_of($1, $2, null, 'm.youtube.com') as is", [a.id, a.people.employee.id]))[0]!
          .is;
      await save(query, a.people.admin, "company", "site", "m.youtube.com", "unproductive");
      const desk = await start(query, a.people.admin, a.teams.desk);
      await save(query, a.people.admin, desk, "site", "youtube.com", "productive");
      expect(await counts()).toBe("productive");
      // The company's group no longer comes through by itself, so choosing it is a difference of its own.
      await save(query, a.people.admin, desk, "site", "m.youtube.com", "unproductive");
      expect(await counts()).toBe("unproductive");
    });
  });

  it("offers what was used but is in no group to those who change lists, and to nobody else", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      const used = await asked<{ rows: Row[] }>(query, a.people.admin, "public.profiles_unlisted()");
      expect(used.rows.map(({ name }) => name)).toEqual(["Stock Keeper", "youtube.com"]);
      expect((await list(query, a.people.manager)).figures).not.toHaveProperty("unlisted");
      expect(await refused(query, a.people.manager, "public.profiles_unlisted()")).toBe("forbidden");
    });
  });

  it("holds what is used 50 names a page", async () => {
    await withDevices(async (query, a) => {
      await query(
        `with apps as (insert into app.apps_seen (entity_id, kind, name, is_used)
           select $1, 'app', 'App ' || n, true from generate_series(1, 61) n returning id)
         insert into public.daily_summaries (entity_id, person_id, day, state, worked_min, neutral_min, apps, app_min)
           select $1, $2, $3, 'complete', 61, 61, array_agg(id), array_agg(1) from apps`,
        [a.id, a.people.employee.id, yesterday],
      );
      const page = (number: number) =>
        asked<{ found: number; rows: Row[] }>(query, a.people.admin, "public.profiles_unlisted('', $1)", [number]);
      const first = await page(1);
      expect([first.rows.length, first.found]).toEqual([50, 61]);
      expect((await page(2)).rows).toHaveLength(11);
    });
  });
});

describe("an import", () => {
  it("names the row with an unknown group, and the rest is still there", async () => {
    await withDevices(async (query, a) => {
      const answer = await importRows(query, a.people.admin, [
        { row: 13, name: "Tally", group: "Unproductive" },
        { row: 14, name: "Paint", group: "productve" },
        { row: 15, name: "https://www.YouTube.com/feed", group: " neutral " },
        { row: 16, name: " ", group: "neutral" },
      ]);
      expect(answer).toMatchObject({
        saved: 2,
        problems: [
          { row: 14, why: "group" },
          { row: 16, why: "name" },
        ],
      });
      expect(await marksOf(query, a.people.admin, "company")).toEqual({
        "app Tally": "unproductive",
        "site youtube.com": "neutral",
      });
    });
  });

  it("knows an app with a dot in its name once a device has used it", async () => {
    await withDevices(async (query, a) => {
      await send(query, "employee", {
        minutes: minutes("10:00", "kk"),
        apps: [piece("10:00", "10:02", "Paint.NET")],
      });
      await sums(query);
      await importRows(query, a.people.admin, [{ row: 2, name: "paint.net", group: "productive" }]);
      expect(await marksOf(query, a.people.admin, "company")).toMatchObject({ "app Paint.NET": "productive" });
      expect(await split(query, a.people.employee.id)).toMatchObject({ p: 2 });
    });
  });

  it("recalculates the days that are shown", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      const answer = await importRows(query, a.people.admin, [
        { row: 1, name: "Stock Keeper", group: "productive" },
        { row: 2, name: "youtube.com", group: "unproductive" },
      ]);
      expect(answer.recounted).toBe(true);
      expect(await split(query, a.people.employee.id)).toEqual({ p: 10, n: 0, u: 10, worked: 20 });
    });
  });

  it("into a team's list leaves the company's alone, also where both name the same app", async () => {
    await withDevices(async (query, a) => {
      const desk = await create(query, a.people.admin, "Desk", [include("team", a.teams.desk)]);
      const answer = await importRows(
        query,
        a.people.admin,
        [
          { row: 1, name: "tally", group: "productive" },
          { row: 2, name: "Paint", group: "productive" },
        ],
        "desk",
      );
      expect(answer.profiles).toEqual([{ name: "Desk", is_new: false, saved: 2, is_for_nobody: false }]);
      expect(await marksOf(query, a.people.admin, desk)).toEqual({
        "app Paint": "productive",
        "app Tally": "productive",
      });
      expect(await marksOf(query, a.people.admin, "company")).toEqual({ "app Tally": "productive" });
    });
  });

  it("of more than 5,000 rows is refused whole", async () => {
    await withDevices(async (query, a) => {
      const rows = Array.from({ length: 5001 }, (_, n) => ({ row: n, name: `App ${n}`, group: "neutral" }));
      expect(await refused(query, a.people.admin, "public.profiles_upload($1)", [JSON.stringify(rows)])).toBe(
        "limit_reached",
      );
    });
  });
});

describe("the lists", () => {
  const change = (kind: string, name: string, verdict: string) =>
    JSON.stringify({ changes: [{ kind, name, verdict }] });

  it("are changed only by those with the right, and never across customers", async () => {
    await withTwo(async (query, a, b) => {
      for (const person of [a.people.manager, a.people.employee]) {
        expect(await refused(query, person, putCall, ["company", change("app", "Tally", "neutral"), "today"])).toBe(
          "forbidden",
        );
        expect(await refused(query, person, "public.profiles_upload('[]')")).toBe("forbidden");
      }
      expect(await refused(query, a.people.employee, "public.profiles_page()")).toBe("forbidden");
      expect(await refused(query, a.people.employee, "public.profile_read('company')")).toBe("forbidden");
      const theirs = await start(query, b.people.admin, b.teams.desk);
      expect(await refused(query, a.people.admin, putCall, [theirs, change("app", "Tally", "neutral"), "today"])).toBe(
        "not_found",
      );
      expect(await read(query, a.people.admin, theirs)).toBeNull();
      expect(await read(query, a.people.admin, b.teams.desk)).toBeNull();
    });
  });

  it("of a team are seen by a manager who sees that team", async () => {
    await withTwo(async (query, a) => {
      const lists = new Map([
        [a.teams.sales, await start(query, a.people.admin, a.teams.sales)],
        [a.teams.desk, await start(query, a.people.admin, a.teams.desk)],
      ]);
      const [seen] = await as(query, a.people.lead.signIn, () =>
        query<{ ids: string[] }>("select app.my_team_ids() as ids"),
      );
      expect(seen!.ids).toContain(a.teams.desk);
      const mine = await as(query, a.people.lead.signIn, () => query("select list_id from public.productivity_groups"));
      const wanted = new Set<string | null>(seen!.ids.map((team) => lists.get(team)!));
      const shown = await list(query, a.people.lead);
      expect(shown.may_change).toBe(false);
      expect(new Set(shown.profiles.map(({ id }) => id).filter((id) => [...lists.values()].includes(id!)))).toEqual(
        wanted,
      );
      expect(new Set(mine.map(({ list_id }) => list_id))).toEqual(wanted.add(null));
    });
  });

  it("refuse a group, a kind or a name that isn't one", async () => {
    await withDevices(async (query, a) => {
      const bad = (kind: string, name: string, verdict: string) =>
        refused(query, a.people.admin, putCall, ["company", change(kind, name, verdict), "today"]);
      expect(await bad("app", "Paint", "great")).toBe("invalid: verdict");
      expect(await bad("game", "Paint", "neutral")).toBe("invalid: kind");
      expect(await bad("app", "  ", "neutral")).toBe("invalid: name");
      expect(await bad("site", "not a site", "neutral")).toBe("invalid: name");
    });
  });

  it("take 200 changes in 10 minutes from one person", async () => {
    await withDevices(async (query, a) => {
      await query("insert into app.limits (key, hits) values ($1, 199)", [`lists ${a.people.admin.id}`]);
      await save(query, a.people.admin, "company", "app", "Tally", "neutral");
      expect(
        await refused(query, a.people.admin, putCall, ["company", change("app", "Tally", "productive"), "today"]),
      ).toBe("too_many_tries");
      await save(query, a.people.owner, "company", "app", "Tally", "productive");
    });
  });

  it("write each change in the audit trail, with what it was", async () => {
    await withDevices(async (query, a) => {
      await say(query, a.people.admin, "company", "Tally", "unproductive", "today");
      await say(query, a.people.admin, "company", "Tally", "unproductive", "today");
      const entries = await query(
        "select action, detail, before_after from public.audit_log where entity_id = $1 and action like 'Productivity%'",
        [a.id],
      );
      expect(entries).toEqual([
        {
          action: "Productivity list changed",
          detail: "Company list",
          before_after: {
            before: { entries: { Tally: "productive" } },
            after: { entries: { Tally: "unproductive" } },
          },
        },
      ]);
    });
  });

  it("tick the set-up step once something is on one", async () => {
    await withDevices(async (query, a) => {
      const step = async () => (await asked<Row>(query, a.people.admin, "public.checklist()")).profile;
      await query("delete from public.productivity_items where entity_id = $1", [a.id]);
      expect(await step()).toBe(false);
      await save(query, a.people.admin, "company", "app", "Tally", "productive");
      expect(await step()).toBe(true);
    });
  });
});

describe("with 5,000 names on the list and 5,000 others in use", () => {
  /** Answers within a second, and far within the 8 that Supabase gives a person's request. */
  const quickly = async <T>(work: () => Promise<T>, most = 1000) => {
    const began = Date.now();
    const answer = await work();
    expect(Date.now() - began).toBeLessThan(most);
    return answer;
  };
  const listed = Array.from({ length: 5000 }, (_, n) => ({ row: n, name: `www.site${n}.example`, group: "neutral" }));

  it("an import, a page and a change stay quick", async () => {
    await withDevices(async (query, a) => {
      await query(
        `with sites as (insert into app.apps_seen (entity_id, kind, name, is_used)
           select $1, 'site', 'a.b.other' || n || '.example', true from generate_series(1, 5000) n returning id)
         insert into public.daily_summaries (entity_id, person_id, day, state, worked_min, neutral_min, apps, app_min)
           select $1, $2, $3, 'complete', 5000, 5000, array_agg(id), array_agg(1) from sites`,
        [a.id, a.people.employee.id, dayBefore(5)],
      );
      const desk = await create(query, a.people.admin, "Desk", [include("team", a.teams.desk)]);
      expect(await quickly(() => importRows(query, a.people.admin, listed), 3000)).toMatchObject({ saved: 5000 });
      expect(await quickly(() => importRows(query, a.people.admin, listed, "Desk"), 3000)).toMatchObject({
        saved: 5000,
      });
      const page = await quickly(() => list(query, a.people.admin));
      expect(page.figures).toMatchObject({ entries: 10_001, unlisted: 5000 });
      expect((await quickly(() => read(query, a.people.admin, desk)))!.entries).toHaveLength(5000);
      await quickly(() => save(query, a.people.admin, "company", "site", "site7.example", "productive"));
    });
  });

  it("a person's day is worked out quickly", async () => {
    await withDevices(async (query, a) => {
      await importRows(query, a.people.admin, listed);
      const apps = Array.from({ length: 300 }, (_, n) => {
        const from = new Date(at("10:00").getTime() + n * 60_000);
        return {
          ...piece("10:00", "10:01", "Google Chrome", { address: `https://site${n * 7}.example/` }),
          from: from.toISOString(),
          to: new Date(from.getTime() + 60_000).toISOString(),
        };
      });
      await send(query, "employee", { minutes: minutes("10:00", "k".repeat(300)), apps });
      await query("analyze public.productivity_items");
      await quickly(() => sums(query), 500);
      expect(await split(query, a.people.employee.id)).toMatchObject({ n: 300, worked: 300 });
    });
  });

  it("20,000 days are judged again before the answer or in the next minute", async () => {
    await withDevices(async (query, a) => {
      await workedYesterday(query);
      await daysBefore(query, a.people.employee.id, 20000);
      await quickly(() => save(query, a.people.admin, "company", "site", "youtube.com", "productive"), 2500);
      await quickly(() => query("select app.job_verdicts()"), 8000);
      const [left] = await query(
        "select count(*)::int as days from public.daily_summaries where person_id = $1 and productive_min <> 10",
        [a.people.employee.id],
      );
      expect(left).toEqual({ days: 0 });
    });
  });
});
