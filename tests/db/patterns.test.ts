import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { createPool, type Query, type Row } from "./client";
import {
  account,
  at,
  closedDay,
  dayBefore,
  forSeveral,
  upload,
  withDevicesOn,
  yesterday,
  type Minute,
} from "./device-data";
import { asked, refused } from "./people-ask";
import { printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

/** The employee works from 9:30 to 18:30 and is in the manager's sight. Nothing was noticed yet. */
const start = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    for (const table of [
      "alerts",
      "notifications",
      "anomaly_flags",
      "risk_scores",
      "allowed_input_apps",
      "daily_summaries",
      "shifts",
      "rule_fires",
      "email_recipients",
      "rules",
    ])
      await query(`delete from public.${table} where entity_id = $1`, [a.id]);
    await query("delete from app.outbox");
    await query(
      "insert into public.shifts (entity_id, team_id, name, starts, ends) values ($1, $2, 'Day', '09:30', '18:30')",
      [a.id, a.teams.desk],
    );
    await query("update public.users set mode_override = 'interactive', reporting_manager_id = $2 where id = $1", [
      a.people.employee.id,
      a.people.manager.id,
    ]);
    await query("update public.device_assignments set starts_at = now() - interval '60 days' where entity_id = $1", [
      a.id,
    ]);
    await work(query, a);
  });

/** The days that the employee worked before: from 9:30 to 18:30 at 40 words and 10 clicks a minute, 70% productive. */
const usual = (query: Query, a: Customer, from: number, to = 1, more: Row = {}) =>
  query(
    `insert into public.daily_summaries (entity_id, person_id, day, state, first_at, last_at, worked_min, productive_min, neutral_min,
       unproductive_min, keys, typing_keys, typing_min, clicks, mouse_min, time_zone, day_from, day_to)
     select $1, $2, d::date, 'complete', (d::date + '09:30'::time) at time zone 'Asia/Kolkata', (d::date + '18:30'::time) at time zone 'Asia/Kolkata',
       400, $5, 400 - $5, 0, 20000, 20000, 100, 1000, 100, 'Asia/Kolkata', d::date::timestamp at time zone 'Asia/Kolkata',
       (d::date + 1)::timestamp at time zone 'Asia/Kolkata'
     from generate_series($3::date, $4::date, interval '1 day') d`,
    [a.id, a.people.employee.id, dayBefore(from), dayBefore(to), more.productive ?? 280],
  );

/** So many minutes in a row, all with the same keys and clicks. */
const typed = (from: string, lasts: number, words: number, clicks = 0, name = "someone", day = yesterday): Minute[] =>
  Array.from({ length: lasts }, (_, n) => ({
    at: new Date(at(from, day).getTime() + n * 60_000).toISOString(),
    account: printOf(name),
    state: "active",
    keys: words * 5,
    clicks,
    mouse: clicks > 0,
  }));
const work = async (query: Query, device: string, ...parts: Minute[][]) => {
  await upload(query, device, { minutes: parts.flat() });
  await query("select app.job_summaries()");
};

/** The same gap all the time, as a program makes it. */
const steady = (from: string, to: string, more: Row = {}) => ({
  id: randomUUID(),
  account: printOf("someone"),
  from: at(from).toISOString(),
  to: at(to).toISOString(),
  gap: 30,
  input: "moves",
  app: "Notepad",
  ...more,
});

type Flag = { kind: string; device: string | null; detail: Row; day: string };
const flags = (query: Query, a: Customer) =>
  query<Flag>(
    `select f.kind, p.number as device, f.detail, f.day::text from public.anomaly_flags f left join public.devices p on p.id = f.device_id
     where f.entity_id = $1 order by f.day, f.kind, f.started_at`,
    [a.id],
  );
const kinds = async (query: Query, a: Customer) => (await flags(query, a)).map(({ kind }) => kind);
const alerts = (query: Query, a: Customer) =>
  query<{ type: string; at: string; device: string | null; detail: Row; delivery: string }>(
    `select a.type, to_char(a.fired_at at time zone 'Asia/Kolkata', 'HH24:MI') as at, p.number as device, a.detail, a.delivery
     from public.alerts a left join public.devices p on p.id = a.device_id where a.entity_id = $1 and a.type in ('possible_other_user', 'rule')
     order by a.type, a.fired_at`,
    [a.id],
  );
const told = async (query: Query, person: Person) =>
  (
    await query<{ event: string }>(
      "select event from public.notifications where person_id = $1 and facts ->> 'type' = 'possible_other_user'",
      [person.id],
    )
  ).map(({ event }) => event);

type Insights = {
  flags: {
    id: string;
    kind: string;
    who: string;
    number: string;
    device: string | null;
    detail: Row;
    app?: string;
    days: number;
  }[];
  people: { name: string; number: string; score: number; reasons: string[] }[];
  found: number;
  totals: { steady_input: number; other_user: number; other: number };
  allowed: { id: string; name: string }[];
  may_allow: boolean;
};
const page = (query: Query, by: Person, number = 1) => asked<Insights>(query, by, "public.insights_page($1)", [number]);

describe("someone else at the device", () => {
  it("is noticed when typing is over 1.75 times the usual for 30 minutes, and told to the manager and the admins", () =>
    start(async (query, a) => {
      await usual(query, a, 35);
      await work(query, "employee", typed("10:00", 60, 40), typed("11:05", 29, 71));
      expect(await flags(query, a)).toEqual([]);
      await work(query, "employee", typed("11:34", 1, 71));
      const [flag, ...others] = await flags(query, a);
      expect(others).toEqual([]);
      expect(flag).toMatchObject({ kind: "other_user", day: yesterday, detail: { typing: 71, usual_typing: 40 } });
      expect(await alerts(query, a)).toMatchObject([
        {
          type: "possible_other_user",
          at: "11:35",
          device: flag!.device,
          delivery: "instant",
          detail: { typing: 71, usual_typing: 40 },
        },
      ]);
      expect(await told(query, a.people.manager)).toEqual(["alert_raised"]);
      expect(await told(query, a.people.admin)).toEqual(["alert_raised"]);
      expect(await told(query, a.people.auditor)).toEqual([]);
    }));

  it("is noticed when typing is under half of the usual, or clicks are far from it", () =>
    start(async (query, a) => {
      await usual(query, a, 35);
      await work(query, "employee", typed("10:00", 30, 19));
      expect((await flags(query, a))[0]).toMatchObject({ detail: { typing: 19, usual_typing: 40 } });
      await query("delete from public.anomaly_flags where entity_id = $1", [a.id]);
      await query("delete from public.activity_minutes where entity_id = $1", [a.id]);
      await work(query, "employee", typed("12:00", 30, 0, 18));
      expect((await flags(query, a))[0]).toMatchObject({ detail: { clicks: 18, usual_clicks: 10 } });
      expect((await flags(query, a))[0]!.detail).not.toHaveProperty("typing");
    }));

  it.each([
    ["is as usual", typed("10:00", 60, 60, 12)],
    ["is fast for less than 30 minutes", typed("10:00", 25, 90)],
    ["is fast in one burst only", [...typed("10:00", 15, 40), ...typed("10:15", 10, 200), ...typed("10:25", 25, 40)]],
    ["is once fast and once slow", [...typed("10:00", 15, 90), ...typed("10:15", 15, 10)]],
  ])("is not noticed when the input %s", (_, minutes) =>
    start(async (query, a) => {
      await usual(query, a, 35);
      await work(query, "employee", minutes);
      expect(await flags(query, a)).toEqual([]);
      expect(await alerts(query, a)).toEqual([]);
    }),
  );

  it("needs 30 days of history", () =>
    start(async (query, a) => {
      await usual(query, a, 29);
      await work(query, "employee", typed("10:00", 40, 90));
      expect(await flags(query, a)).toEqual([]);
      await usual(query, a, 30, 30);
      await work(query, "employee", typed("10:40", 1, 90));
      expect(await kinds(query, a)).toEqual(["other_user"]);
    }));

  it("needs enough days to know what is usual", () =>
    start(async (query, a) => {
      await usual(query, a, 35, 35);
      await usual(query, a, 5);
      await work(query, "employee", typed("10:00", 40, 90));
      expect(await flags(query, a)).toEqual([]);
    }));

  it("is never noticed on a shared device", () =>
    start(async (query, a) => {
      await usual(query, a, 35);
      await work(query, "stores", typed("10:00", 60, 90, 0, "counter"));
      expect(await flags(query, a)).toEqual([]);
      expect(await alerts(query, a)).toEqual([]);
    }));

  it("is noticed on a multi-user device, on which others work too", () =>
    start(async (query, a) => {
      await forSeveral(query, a);
      await query("update public.device_assignments set device_use = 'multi_user' where device_id = $1", [
        a.devices.stores,
      ]);
      await account(query, a, a.devices.stores, "emp", a.people.employee);
      await usual(query, a, 35);
      await work(query, "stores", typed("10:00", 60, 90, 0, "emp"));
      expect(await kinds(query, a)).toEqual(["other_user"]);
    }));

  it("is noticed after more than 2 hours of work outside the usual hours", () =>
    start(async (query, a) => {
      await usual(query, a, 35);
      await work(query, "employee", typed("10:00", 60, 40), typed("19:00", 120, 40));
      expect((await kinds(query, a)).filter((kind) => kind === "other_user")).toEqual([]);
      await work(query, "employee", typed("21:00", 5, 40));
      expect((await flags(query, a)).find(({ kind }) => kind === "other_user")!.detail).toMatchObject({
        minutes: 125,
        usual_from: "09:30",
        usual_to: "18:30",
        from: at("19:00").toISOString().replace(".000Z", "+00:00"),
      });
      expect((await alerts(query, a)).map(({ at: time }) => time)).toEqual(["21:01"]);
    }));

  it("doesn't take a new shift for someone else", () =>
    start(async (query, a) => {
      await usual(query, a, 35);
      await query("update public.shifts set starts = '14:00', ends = '22:00' where entity_id = $1", [a.id]);
      await work(query, "employee", typed("14:00", 480, 40));
      expect(await flags(query, a)).toEqual([]);
    }));

  it("is one alert a day, and gone when a program turns out to have made the clicks", () =>
    start(async (query, a) => {
      await usual(query, a, 35);
      await work(query, "employee", typed("10:00", 40, 0, 60));
      await work(query, "employee", typed("15:00", 40, 0, 60));
      expect(await alerts(query, a)).toHaveLength(1);
      expect(await told(query, a.people.manager)).toHaveLength(1);
      await upload(query, "employee", {
        logs: { steadyInput: [steady("10:00", "10:40", { gap: 1, input: "clicks" })] },
      });
      await query("select app.job_summaries()");
      expect((await flags(query, a)).map(({ kind }) => kind).toSorted()).toEqual(["other_user", "steady_input"]);
      await upload(query, "employee", {
        logs: { steadyInput: [steady("15:00", "15:40", { gap: 1, input: "clicks" })] },
      });
      await query("select app.job_summaries()");
      expect(await kinds(query, a)).toEqual(["steady_input", "steady_input"]);
      expect(await alerts(query, a)).toEqual([]);
    }));

  it("is not noticed when someone only reads, or clicks little now and then", () =>
    start(async (query, a) => {
      await usual(query, a, 35);
      const reading = typed("10:00", 60, 0, 0).map((one) => ({ ...one, mouse: true }));
      const little = typed("12:00", 60, 0, 4).map((one, n) => ({
        ...one,
        mouse: n % 10 < 5,
        clicks: n % 10 < 5 ? 4 : 0,
      }));
      const half = typed("14:00", 40, 21, 6);
      await work(query, "employee", reading, little, half);
      expect(await flags(query, a)).toEqual([]);
      await work(query, "employee", typed("16:00", 30, 0, 4));
      expect((await flags(query, a))[0]).toMatchObject({ detail: { clicks: 4, usual_clicks: 10 } });
    }));

  it("is never told to the person whose typing it was, nor to who sits there", () =>
    start(async (query, a) => {
      const { employee } = a.people;
      await usual(query, a, 35);
      await work(query, "employee", typed("09:30", 40, 90));
      const [alert] = await query<{ id: string }>("select id from public.alerts where entity_id = $1", [a.id]);
      expect(alert).toBeDefined();
      expect(await told(query, employee)).toEqual([]);
      expect(await asked(query, employee, "public.my_alerts(1)")).toEqual({ found: 0, alerts: [] });
      expect(await asked<{ mine: number }>(query, employee, "public.alert_counts()")).toMatchObject({ mine: 0 });
      expect(await refused(query, employee, "public.dispute_open($1, 'No')", [alert!.id])).toBe("not_found");
      // The device shows other alerts to the person in front of it.
      const [shown] = await query<{ found: Row[] }>(
        "select app.alert_commands(p) as found from public.devices p where p.id = $1",
        [a.devices.employee],
      );
      expect(shown!.found).toEqual([]);
      expect(await query("select from public.alerts where shown_at is not null and entity_id = $1", [a.id])).toEqual(
        [],
      );
    }));

  it("raises no alert when the company switched it off, but stays on the page", () =>
    start(async (query, a) => {
      await usual(query, a, 35);
      await asked(query, a.people.admin, "public.alert_rule_switch('possible_other_user', false)");
      await work(query, "employee", typed("10:00", 40, 90));
      expect(await alerts(query, a)).toEqual([]);
      expect(await kinds(query, a)).toEqual(["other_user"]);
    }));

  it("fires the company's own rule after the minutes of that rule", () =>
    start(async (query, a) => {
      await usual(query, a, 35);
      await asked(query, a.people.admin, "public.rule_save($1, $2)", [
        null,
        {
          name: "Not themselves",
          type: "pattern",
          trigger: { minutes: 15 },
          scope: [{ side: "include", kind: "person", target_id: a.people.employee.id, location_ids: null }],
          valid_mode: "always",
          actions: { shot1: true },
        },
      ]);
      await query(
        "update public.rules set active_since = now() - interval '9 days', created_at = now() - interval '20 days' where entity_id = $1",
        [a.id],
      );
      await work(query, "employee", typed("10:00", 14, 90));
      expect(await alerts(query, a)).toEqual([]);
      await work(query, "employee", typed("10:14", 3, 90));
      await work(query, "employee", typed("10:17", 3, 90));
      expect(await alerts(query, a)).toMatchObject([
        { type: "rule", at: "10:15", detail: { rule: "Not themselves", minutes: 15 } },
      ]);
    }));
});

describe("input that is too regular", () => {
  const send = (query: Query, ...steadyInput: Row[]) => upload(query, "employee", { logs: { steadyInput } });

  it("is flagged after 30 minutes with the same gap, for a person to look at, and changes no hours", () =>
    start(async (query, a) => {
      const minutes = typed("10:00", 130, 0, 0).map((one) => ({ ...one, mouse: true }));
      await work(query, "employee", minutes);
      const hours = () =>
        query("select worked_min, idle_min, productive_min from public.daily_summaries where entity_id = $1", [a.id]);
      const before = await hours();
      const short = steady("10:00", "10:29");
      expect((await send(query, short)).refused).toEqual([short.id]);
      const one = steady("10:00", "10:30");
      expect((await send(query, one)).refused).toEqual([]);
      expect(await flags(query, a)).toMatchObject([
        { kind: "steady_input", detail: { gap: 30, minutes: 30, app: "Notepad", input: "moves" } },
      ]);
      // It went on, and is sent once more with the same id.
      await send(query, { ...one, to: at("12:10").toISOString() });
      expect(await flags(query, a)).toMatchObject([{ detail: { minutes: 130 } }]);
      // The day is added up once more, and comes out the same.
      expect(await query("select from app.days_to_sum where person_id = $1", [a.people.employee.id])).not.toEqual([]);
      await query("select app.job_summaries()");
      expect(await hours()).toEqual(before);
      expect(before).toMatchObject([{ worked_min: 130 }]);
      expect(await alerts(query, a)).toEqual([]);
    }));

  it("is refused when keys were pressed meanwhile, when it can't be true, or during Private time", () =>
    start(async (query, a) => {
      await work(query, "employee", typed("10:20", 1, 4), typed("14:00", 1, 0));
      const wrong = [
        steady("10:00", "11:00"),
        steady("12:00", "13:00", { gap: 0 }),
        steady("12:00", "13:00", { gap: 0.5 }),
        steady("12:00", "13:00", { gap: 1000 }),
        steady("12:00", "13:00", { gap: "soon" }),
        steady("12:00", "13:00", { input: "keys" }),
        steady("13:00", "12:00"),
        steady("12:00", "13:00", { account: printOf("nobody we know"), from: "never" }),
        { ...steady("12:00", "13:00"), from: at("12:00", dayBefore(20)), to: at("13:00", dayBefore(20)) },
      ];
      expect((await send(query, ...wrong)).refused.toSorted()).toEqual(wrong.map(({ id }) => id).toSorted());
      expect(await flags(query, a)).toEqual([]);
      await send(query, steady("15:00", "16:00"));
      expect(await flags(query, a)).toHaveLength(1);
      await upload(query, "employee", {
        logs: { privateTimes: [{ id: randomUUID(), account: printOf("someone"), from: at("15:30"), to: at("15:40") }] },
      });
      expect(await flags(query, a)).toEqual([]);
      const during = steady("15:00", "16:00");
      expect((await send(query, during)).refused).toEqual([during.id]);
    }));

  it("counts clicks that come faster than once a second", () =>
    start(async (query, a) => {
      expect((await send(query, steady("10:00", "11:00", { gap: 0.1, input: "clicks" }))).refused).toEqual([]);
      expect(await flags(query, a)).toMatchObject([{ detail: { gap: 0.1 } }]);
    }));

  it("goes on when its id is written in capitals", () =>
    start(async (query, a) => {
      const one = steady("10:00", "10:30");
      await send(query, { ...one, id: one.id.toUpperCase() });
      expect((await send(query, { ...one, id: one.id.toUpperCase(), to: at("11:00").toISOString() })).refused).toEqual(
        [],
      );
      expect(await flags(query, a)).toMatchObject([{ detail: { minutes: 60 } }]);
    }));

  it("counts again when another app turns out to have been in front", () =>
    start(async (query, a) => {
      const score = async () => (await page(query, a.people.admin)).people[0]!.score;
      const one = steady("10:00", "10:30", { app: "Reader" });
      await send(query, one);
      await asked(query, a.people.admin, "public.input_app_allow($1)", [
        (await page(query, a.people.admin)).flags[0]!.id,
      ]);
      expect(await score()).toBe(0);
      await send(query, { ...one, app: "Notepad", to: at("11:00").toISOString() });
      expect(await score()).toBe(35);
    }));

  it("is dropped when keys arrive for that time later", () =>
    start(async (query, a) => {
      await send(query, steady("15:00", "16:00"));
      await work(query, "employee", typed("15:10", 1, 4));
      expect(await flags(query, a)).toEqual([]);
    }));

  it("is flagged too when a program that moves the mouse by itself was in front", () =>
    start(async (query, a) => {
      await upload(query, "employee", {
        minutes: typed("10:00", 30, 5, 0, "someone", closedDay),
        apps: [
          {
            id: randomUUID(),
            account: printOf("someone"),
            from: at("10:00", closedDay),
            to: at("10:20", closedDay),
            app: "Mouse Jiggler",
          },
          {
            id: randomUUID(),
            account: printOf("someone"),
            from: at("10:20", closedDay),
            to: at("10:30", closedDay),
            app: "Notepad",
          },
        ],
      });
      await query("select app.job_summaries()");
      expect(await flags(query, a)).toMatchObject([{ kind: "steady_input", detail: { app: "Mouse Jiggler" } }]);
    }));

  it("knows the same programs as the Windows program", async () => {
    const { names } = JSON.parse(readFileSync("windows/messages/input-tools.json", "utf8")) as { names: string[] };
    await start(async (query) => {
      const [row] = await query<{ names: string[] }>("select app.input_tools() as names");
      expect(row!.names).toEqual(names);
    });
  });

  it("isn't flagged for an app that was allowed, which can be taken back", () =>
    start(async (query, a) => {
      await send(query, steady("10:00", "11:00", { tool: "Dwell Clicker 2", input: "clicks" }));
      const [flag] = (await page(query, a.people.admin)).flags;
      expect(flag).toMatchObject({ app: "Dwell Clicker 2" });
      expect(await refused(query, a.people.auditor, "public.input_app_allow($1)", [flag!.id])).toBe("forbidden");
      expect(await refused(query, a.people.employee, "public.input_app_allow($1)", [flag!.id])).toBe("forbidden");
      const made = await asked<{ id: string; name: string }>(query, a.people.admin, "public.input_app_allow($1)", [
        flag!.id,
      ]);
      expect(made.name).toBe("Dwell Clicker 2");
      const after = await page(query, a.people.admin);
      expect(after.flags).toEqual([]);
      expect(after.allowed).toEqual([made]);
      expect(after.people.every(({ score }) => score === 0)).toBe(true);
      await send(query, steady("12:00", "13:00", { tool: "dwell clicker 2" }));
      expect((await page(query, a.people.admin)).flags).toEqual([]);
      await asked(query, a.people.admin, "public.input_app_disallow($1)", [made.id]);
      const again = await page(query, a.people.admin);
      expect(again.flags).toHaveLength(2);
      expect(again.people[0]).toMatchObject({ score: 35, reasons: ["steady_input"] });
      const audit = await query<{ action: string; detail: string }>(
        "select action, detail from public.audit_log where entity_id = $1 and detail like '%Dwell%' order by created_at, action",
        [a.id],
      );
      expect(audit).toHaveLength(2);
    }));
});

describe("the other flags, after the day is closed", () => {
  const close = async (query: Query, a: Customer, productive: number, day = yesterday) => {
    // As the summary of a closed day would be, without its minutes.
    await query("delete from public.daily_summaries where entity_id = $1 and day = $2", [a.id, day]);
    const back = Math.round((Date.parse(yesterday) - Date.parse(day)) / 86_400_000);
    await usual(query, a, back, back, { productive });
  };

  it("a productivity drop is 15 points under the 4-week average on 3 working days in a row", () =>
    start(async (query, a) => {
      await usual(query, a, 30, 3);
      await close(query, a, 210, dayBefore(2));
      await close(query, a, 210, dayBefore(1));
      expect(await flags(query, a)).toEqual([]);
      await close(query, a, 224);
      expect(await flags(query, a)).toEqual([]);
      await close(query, a, 210);
      expect(await flags(query, a)).toMatchObject([{ kind: "productivity", detail: { points: 18, usual: 70 } }]);
      await close(query, a, 280);
      expect(await flags(query, a)).toEqual([]);
    }));

  it("a productivity drop goes when the list of productive apps changes, or an earlier day comes late", () =>
    start(async (query, a) => {
      await usual(query, a, 30, 3);
      for (const back of [2, 1, 0]) await close(query, a, 210, dayBefore(back));
      expect(await kinds(query, a)).toEqual(["productivity"]);
      await query(
        "update public.daily_summaries set productive_min = 300, neutral_min = 100 where entity_id = $1 and day = $2",
        [a.id, yesterday],
      );
      expect(await flags(query, a)).toEqual([]);
      await query(
        "update public.daily_summaries set productive_min = 210, neutral_min = 190 where entity_id = $1 and day = $2",
        [a.id, yesterday],
      );
      expect(await kinds(query, a)).toEqual(["productivity"]);
      await close(query, a, 300, dayBefore(1));
      expect(await flags(query, a)).toEqual([]);
    }));

  it("needs 10 days to know what is usual", () =>
    start(async (query, a) => {
      await usual(query, a, 11, 3);
      for (const back of [2, 1, 0]) await close(query, a, 100, dayBefore(back));
      expect(await flags(query, a)).toEqual([]);
    }));

  it("work outside the working hours counts from 30 minutes a day", () =>
    start(async (query, a) => {
      const late = (from: string, lasts: number) => typed(from, lasts, 40, 0, "someone", closedDay);
      await work(query, "employee", late("10:00", 30), late("20:31", 29));
      expect(await flags(query, a)).toEqual([]);
      await work(query, "employee", late("21:00", 1));
      expect(await flags(query, a)).toMatchObject([
        {
          kind: "off_hours",
          detail: { minutes: 30, at: at("20:31", closedDay).toISOString().replace(".000Z", "+00:00") },
        },
      ]);
    }));

  it("an unproductive app is unusual the first time that someone uses it", () =>
    start(async (query, a) => {
      const back = closedDay === yesterday ? 0 : 1;
      await usual(query, a, 6 + back, 1 + back);
      const [group] = await query<{ id: string }>(
        `insert into public.productivity_groups (entity_id, verdict) values ($1, 'unproductive')
         on conflict (entity_id, team_id, verdict) do update set verdict = excluded.verdict returning id`,
        [a.id],
      );
      await query(
        "insert into public.productivity_items (entity_id, group_id, kind, name) values ($1, $2, 'site', 'movies.example')",
        [a.id, group!.id],
      );
      const film = (from: string, to: string, day = closedDay) => ({
        id: randomUUID(),
        account: printOf("someone"),
        from: at(from, day),
        to: at(to, day),
        app: "Google Chrome",
        address: "https://movies.example/tonight",
      });
      await upload(query, "employee", {
        minutes: typed("10:00", 20, 40, 0, "someone", closedDay),
        apps: [film("10:00", "10:20")],
      });
      await query("select app.job_summaries()");
      expect(await flags(query, a)).toMatchObject([{ kind: "new_app", detail: { app: "movies.example" } }]);
      const before = dayBefore(1 + back);
      await query("delete from public.daily_summaries where entity_id = $1 and day = $2", [a.id, before]);
      await upload(query, "employee", {
        minutes: typed("10:00", 20, 40, 0, "someone", before),
        apps: [film("10:00", "10:20", before)],
      });
      await query("insert into app.days_to_sum (entity_id, person_id, day, due_at) values ($1, $2, $3, now())", [
        a.id,
        a.people.employee.id,
        closedDay,
      ]);
      await query("select app.job_summaries()");
      expect(await flags(query, a)).toMatchObject([{ kind: "new_app", day: before }]);
    }));
});

describe("the risk score", () => {
  const flag = (query: Query, a: Customer, person: Person, kind: string, day = yesterday, mark = "") =>
    query(
      `insert into public.anomaly_flags (entity_id, person_id, kind, day, mark, started_at, detail) values ($1, $2, $3, $4, $5, $6, '{"app": "x"}')`,
      [a.id, person.id, kind, day, mark, at("12:00", day)],
    );

  it("adds the weights of the plan, each once, over 7 days", () =>
    start(async (query, a) => {
      const { employee, lead } = a.people;
      const score = async () =>
        (await page(query, a.people.admin)).people.find(({ name }) => name === "employee Test")!;
      expect(await score()).toMatchObject({ score: 0, reasons: [] });
      await flag(query, a, employee, "new_app");
      await flag(query, a, employee, "off_hours");
      expect(await score()).toMatchObject({ score: 20 });
      await flag(query, a, employee, "productivity");
      await flag(query, a, employee, "productivity", dayBefore(1));
      expect(await score()).toMatchObject({ score: 35 });
      await flag(query, a, employee, "steady_input", yesterday, "1");
      await flag(query, a, employee, "steady_input", yesterday, "2");
      expect(await score()).toMatchObject({ score: 70 });
      await flag(query, a, employee, "other_user");
      expect(await score()).toMatchObject({
        score: 100,
        reasons: ["steady_input", "other_user", "productivity", "off_hours", "new_app"],
      });
      await flag(query, a, lead, "other_user", dayBefore(7));
      const { people } = await page(query, a.people.admin);
      expect(people.filter((one) => one.score > 0)).toHaveLength(1);
      expect(people[0]).toMatchObject({ name: "employee Test" });
    }));

  it("leaves out people who are no longer monitored", () =>
    start(async (query, a) => {
      await flag(query, a, a.people.employee, "steady_input");
      const [seen] = (await page(query, a.people.admin)).flags;
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.employee.id]);
      const { flags: left, people } = await page(query, a.people.admin);
      expect(left).toEqual([]);
      expect(people.map(({ name }) => name)).not.toContain("employee Test");
      expect(await refused(query, a.people.admin, "public.input_app_allow($1)", [seen!.id])).toBe("not_found");
    }));

  it("shows the newest 20 of each kind, says how many there are, and on how many days", () =>
    start(async (query, a) => {
      for (let n = 0; n < 23; n++) await flag(query, a, a.people.employee, "steady_input", yesterday, `${n}`);
      for (const back of [0, 1, 3]) await flag(query, a, a.people.employee, "off_hours", dayBefore(back));
      const seen = await page(query, a.people.admin);
      expect(seen.flags.filter(({ kind }) => kind === "steady_input")).toHaveLength(20);
      expect(seen.totals).toEqual({ steady_input: 23, other_user: 0, other: 1 });
      expect(seen.flags.find(({ kind }) => kind === "off_hours")).toMatchObject({ days: 3 });
    }));

  it("goes down by itself when a flag is 7 days old", () =>
    start(async (query, a) => {
      await flag(query, a, a.people.employee, "other_user");
      await query("update public.anomaly_flags set day = day - 10 where entity_id = $1", [a.id]);
      await query(
        "update public.risk_scores set score = 30, reasons = '{other_user}', changes_on = current_date - 1 where entity_id = $1",
        [a.id],
      );
      await query("select app.job_patterns()");
      expect(await query("select score from public.risk_scores where entity_id = $1", [a.id])).toEqual([{ score: 0 }]);
    }));

  it("is shown only to those with the right, about the people they see, and never about themselves", () =>
    start(async (query, a) => {
      const { employee, manager, lead, auditor, admin } = a.people;
      await flag(query, a, employee, "other_user");
      await flag(query, a, admin, "steady_input");
      expect(await refused(query, employee, "public.insights_page(1)")).toBe("forbidden");
      const mine = await page(query, admin);
      expect(mine.flags.map(({ kind }) => kind)).toEqual(["other_user"]);
      expect(mine.may_allow).toBe(true);
      const theirs = await page(query, auditor);
      expect(theirs.may_allow).toBe(false);
      for (const reader of [manager, lead]) {
        const seen = await page(query, reader);
        const [people] = await query<{ number: number }>(
          "select count(*)::int as number from public.users where id = any (app.people_seen_by($1)) and id <> $1 and is_monitored",
          [reader.id],
        );
        expect(seen.found).toBe(people!.number);
        expect(seen.people.map(({ name }) => name)).toContain("employee Test");
      }
      // Nor by reading the tables.
      await flag(query, a, manager, "other_user");
      for (const table of ["anomaly_flags", "risk_scores"]) {
        const read = (by: Person) => asked<number>(query, by, `(select count(*)::int from public.${table})`);
        expect(await read(employee)).toBe(0);
        expect(await read(manager)).toBe(1);
      }
    }));
});
