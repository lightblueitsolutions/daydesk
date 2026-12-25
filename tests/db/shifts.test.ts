import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, createPool, type Query, type Row } from "./client";
import { at, closedDay, dayBefore, minutes, upload, withDevicesOn, yesterday } from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
/** Without the shift and the lunch window that the made-up customer comes with. */
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    await query("delete from public.shifts where entity_id = $1", [a.id]);
    await query("delete from public.lunch_windows where entity_id = $1", [a.id]);
    await work(query, a);
  });
const withTwo = withTwoCustomers(pool);

const saveCall = "public.shift_save($1, $2, $3, $4, $5, $6)";
type Shift = { id: string; name: string; starts: string; ends: string; grace: number };
type Page = {
  teams: { id: string; name: string; shifts: Shift[] }[];
  policy: Row;
  windows: { location: string; from: number; to: number }[];
  may_change: boolean;
};
const shiftsPage = (query: Query, by: Person) => asked<Page>(query, by, "public.shifts_page()");
const add = (query: Query, a: Customer, team: string, starts: string, ends: string, name = "General", grace = 15) =>
  asked(query, a.people.admin, saveCall, [null, team, name, starts, ends, grace]);
const policy = (query: Query, a: Customer, changes: Row) =>
  asked(query, a.people.admin, "public.break_save($1)", [JSON.stringify(changes)]);
/** As if every shift and policy had been there for long. */
const sinceLong = (query: Query, a: Customer) =>
  query("update public.break_policies set set_at = now() - interval '60 days' where entity_id = $1", [a.id]);
const window = (query: Query, a: Customer, from: string, to: string) =>
  query(
    `insert into public.lunch_windows (entity_id, location_id, from_minute, to_minute)
     values ($1, $2, app.minute_of($3::time), app.minute_of($4::time))`,
    [a.id, a.locations.head, from, to],
  );

type Day = { worked_min: number; extra_min: number; break_min: number; is_late: boolean | null; shift: string | null };
const dayOf = async (query: Query, a: Customer, day = yesterday) => {
  await query("select app.job_summaries()");
  const [row] = await query<Day>(
    `select worked_min, extra_min, break_min, is_late,
       to_char(shift_from at time zone 'Asia/Kolkata', 'HH24:MI') || '-' || to_char(shift_to at time zone 'Asia/Kolkata', 'HH24:MI') as shift
     from public.daily_summaries where person_id = $1 and day = $2`,
    [a.people.employee.id, day],
  );
  return row;
};
const hours = async (query: Query, a: Customer, day = yesterday) =>
  (
    await query<{ hours: string }>(
      `select to_char(lower(h) at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') || ' ' ||
         to_char(upper(h) at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') as hours
       from app.hours_of($1, null, $2) h`,
      [a.people.employee.id, day],
    )
  )[0]!.hours;
const work = (query: Query, from: string, marks: string, day = yesterday) =>
  upload(query, "employee", { minutes: minutes(from, marks, "someone", day) });

describe("the shift of a day", () => {
  it.each([
    ["07:10", "08:00-17:00"],
    ["10:45", "08:00-17:00"],
    ["11:20", "14:00-23:00"],
    ["15:30", "14:00-23:00"],
  ])("is the permitted one whose start is nearest a first activity at %s", async (first, shift) => {
    await withDevices(async (query, a) => {
      await add(query, a, a.teams.desk, "08:00", "17:00", "Early");
      await add(query, a, a.teams.desk, "14:00", "23:00", "Late");
      await add(query, a, a.teams.sales, "11:00", "12:00", "Not theirs");
      await work(query, first, "kkk");
      expect(await dayOf(query, a)).toMatchObject({ shift, worked_min: 3 });
    });
  });

  it("shows the time worked outside it separately, before and after", async () => {
    await withDevices(async (query, a) => {
      await add(query, a, a.teams.desk, "10:00", "11:00");
      await work(query, "09:50", "k".repeat(20));
      await work(query, "10:55", "k".repeat(20));
      expect(await dayOf(query, a)).toMatchObject({ worked_min: 40, extra_min: 25, is_late: false });
    });
  });

  it("makes someone late only after the grace, and rounding never does", async () => {
    await withDevices(async (query, a) => {
      await add(query, a, a.teams.desk, "09:30", "18:30");
      await query(
        "insert into public.time_rules (entity_id, set_at, discard_idle, rounding_minutes) values ($1, now() - interval '9 days', false, 15)",
        [a.id],
      );
      for (const [day, first, late] of [
        [yesterday, "09:45", false],
        [dayBefore(1), "09:46", false], // 09:45 when rounded.
        [dayBefore(2), "09:53", true],
        [dayBefore(3), "09:30", false],
      ] as const) {
        await work(query, first, "kkk", day);
        expect([day, (await dayOf(query, a, day))!.is_late]).toEqual([day, late]);
      }
    });
  });

  it("isn't there for a team without one: the day runs from 00:00 to 24:00, and nobody is late", async () => {
    await withDevices(async (query, a) => {
      expect(await hours(query, a)).toBe(`${yesterday} 00:00 ${dayBefore(-1)} 00:00`);
      await work(query, "11:00", "kkk");
      expect(await dayOf(query, a)).toEqual({ worked_min: 3, extra_min: 0, break_min: 0, is_late: null, shift: null });
    });
  });

  it("stays as it was when the shift is changed or removed after the day", async () => {
    await withDevices(async (query, a) => {
      await add(query, a, a.teams.desk, "10:00", "11:00");
      await work(query, "10:30", "k".repeat(10));
      const was = await dayOf(query, a);
      expect(was).toMatchObject({ is_late: true, shift: "10:00-11:00" });
      const [shift] = (await shiftsPage(query, a.people.admin)).teams.find(({ id }) => id === a.teams.desk)!.shifts;
      await asked(query, a.people.admin, saveCall, [shift!.id, null, "General", "12:00", "20:00", 0]);
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      expect(await dayOf(query, a)).toEqual(was);
      await asked(query, a.people.admin, "public.shift_remove($1)", [shift!.id]);
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      expect(await dayOf(query, a)).toEqual(was);
    });
  });

  it("is chosen again when an upload shows an earlier start, from the shifts there were on that day", async () => {
    await withDevices(async (query, a) => {
      // With a shift until 23:00 yesterday goes on until 03:30, and this needs a day that is over.
      const before = dayBefore(1);
      await add(query, a, a.teams.desk, "08:00", "17:00", "Early");
      await add(query, a, a.teams.desk, "14:00", "23:00", "Late");
      await work(query, "14:00", "k".repeat(30), before);
      expect(await dayOf(query, a, before)).toMatchObject({ shift: "14:00-23:00", is_late: false });
      await query("delete from public.shifts where entity_id = $1", [a.id]);
      await add(query, a, a.teams.desk, "08:30", "12:00", "New");
      await work(query, "08:30", "k".repeat(30), before);
      expect(await dayOf(query, a, before)).toMatchObject({ shift: "08:00-17:00", is_late: true, extra_min: 0 });
    });
  });

  it("isn't given to a day that was over before the team had any", async () => {
    await withDevices(async (query, a) => {
      await work(query, "10:30", "k".repeat(10));
      await dayOf(query, a);
      await add(query, a, a.teams.desk, "09:30", "18:30");
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      expect(await dayOf(query, a)).toMatchObject({ shift: null, is_late: null });
    });
  });
});

describe("overnight work", () => {
  it("counts on the day it started", async () => {
    await withDevices(async (query, a) => {
      await add(query, a, a.teams.desk, "22:00", "06:00", "Night");
      const before = dayBefore(1);
      await work(query, "21:55", "k".repeat(10), before);
      await work(query, "05:55", "k".repeat(10), yesterday);
      expect(await dayOf(query, a, before)).toMatchObject({ worked_min: 20, extra_min: 10, shift: "22:00-06:00" });
      expect(await dayOf(query, a)).toBeUndefined();
    });
  });

  it("late work after an ordinary shift counts there too", async () => {
    await withDevices(async (query, a) => {
      await add(query, a, a.teams.desk, "14:00", "23:00", "Late");
      await work(query, "23:55", "k".repeat(10), dayBefore(1));
      expect(await dayOf(query, a, dayBefore(1))).toMatchObject({ worked_min: 10 });
      expect(await dayOf(query, a)).toBeUndefined();
    });
  });

  it.each(
    [
      [["06:00", "14:00"], ["22:00", "06:00"]],
      [["09:00", "18:00"], ["22:00", "07:00"]],
      [["08:00", "20:30"], ["20:00", "08:30"]],
      [["06:00", "14:30"], ["14:00", "22:30"], ["22:00", "06:30"]],
      [["09:30", "18:30"], ["22:00", "06:00"]],
      [["00:30", "08:30"], ["12:00", "20:00"]],
    ].map((shifts) => [shifts]), // prettier-ignore
  )("each of the shifts %j counts on the date it starts", async (shifts) => {
    await withDevices(async (query, a) => {
      for (const [starts, ends] of shifts) await add(query, a, a.teams.desk, starts!, ends!);
      for (const [starts, ends] of shifts) {
        const [row] = await query("select app.day_of($1, null, $2)::text as day", [
          a.people.employee.id,
          at(starts!, yesterday),
        ]);
        expect([starts, row!.day]).toEqual([starts, yesterday]);
        await query("delete from public.activity_minutes where person_id = $1", [a.people.employee.id]);
        await work(query, starts!, "k".repeat(10));
        expect(await dayOf(query, a)).toMatchObject({ shift: `${starts}-${ends}`, extra_min: 0, is_late: false });
      }
    });
  });

  it.each([
    ["one day shift", [["09:30", "18:30"]], "02:00", 0],
    ["two that overlap", [["08:00", "17:00"], ["14:00", "23:00"]], "03:30", 0], // prettier-ignore
    ["a night shift", [["22:00", "06:00"]], "14:00", 0],
    ["one that starts early", [["04:00", "12:00"]], "20:00", -1],
    ["three around the clock", [["06:00", "14:00"], ["14:00", "22:00"], ["22:00", "06:00"]], "06:00", 0], // prettier-ignore
  ] as const)("the day of %s begins where nobody works", async (_, shifts, begins, daysOn) => {
    await withDevices(async (query, a) => {
      for (const [starts, ends] of shifts) await add(query, a, a.teams.desk, starts, ends);
      const from = dayBefore(-daysOn);
      const next = dayBefore(-daysOn - 1);
      expect(await hours(query, a)).toBe(`${from} ${begins} ${next} ${begins}`);
    });
  });

  it.each([
    [[["09:30", "18:30"]], 120],
    [[["09:00", "18:00"]], 90],
    [[["22:00", "06:00"]], 840],
    [[["04:00", "12:00"]], 1200],
    [[], 0],
  ] as const)("the pages of a day with the shifts %j hear at which minute it began: %i", async (shifts, begins) => {
    await withDevices(async (query, a) => {
      const day = dayBefore(2);
      for (const [starts, ends] of shifts) await add(query, a, a.teams.desk, starts, ends);
      await work(query, "15:00", "k".repeat(10), day);
      await query("select app.job_summaries()");
      const [person] = await query("select user_number from public.users where id = $1", [a.people.employee.id]);
      const read = (call: string, values: unknown[]) =>
        asked<Row & { rows: Row[] }>(query, a.people.owner, call, values);
      const one = await read("public.person_day($1, $2)", [person!.user_number, day]);
      const all = await read("public.summary_day($1)", [day]);
      const shots = await read("public.shots_day($1, $2)", [person!.user_number, day]);
      const row = all.rows.find(({ number }) => number === person!.user_number);
      expect([one.begins, row?.begins, shots.begins]).toEqual([begins, begins, begins]);
      const [{ from, to } = {}] = await query(
        "select lower(h) as from, upper(h) as to from app.hours_of($1, null, $2) h",
        [a.people.employee.id, day],
      );
      expect([new Date(one.from_at as string), new Date(one.to_at as string)]).toEqual([from, to]);
    });
  });

  it("a change of shifts loses no minute and counts none twice", async () => {
    await withDevices(async (query, a) => {
      const before = dayBefore(1);
      await work(query, "23:50", "k".repeat(20), before);
      expect(await dayOf(query, a, before)).toMatchObject({ worked_min: 10 });
      expect(await dayOf(query, a)).toMatchObject({ worked_min: 10 });
      // Yesterday is over with its hours from midnight on, and today goes on from there.
      await add(query, a, a.teams.desk, "09:30", "18:30");
      const today = dayBefore(-1);
      expect(await hours(query, a, today)).toBe(`${today} 00:00 ${dayBefore(-2)} 02:00`);
      const [{ days } = { days: 0 }] = await query<{ days: number }>(
        `select count(distinct app.day_of($1, null, g))::int as days
         from generate_series($2::timestamptz, $2::timestamptz + interval '26 hours' - interval '1 minute', interval '30 minutes') g`,
        [a.people.employee.id, at("00:00", today)],
      );
      expect(days).toBe(1);
    });
  });

  it.each([
    ["17:00", "02:00", "09:30"],
    ["19:00", "04:00", "11:30"],
    ["09:30", "18:30", "02:00"],
  ])("a shift %s to %s that is added during the day leaves its start where it was", async (starts, ends, next) => {
    await withDevices(async (query, a) => {
      const today = dayBefore(-1);
      const tomorrow = dayBefore(-2);
      await query(
        `insert into public.daily_summaries (entity_id, person_id, day, state, worked_min, neutral_min, time_zone, day_from, day_to)
         values ($1, $2, $3, 'partial', 60, 60, 'Asia/Kolkata', $4, $5)`,
        [a.id, a.people.employee.id, today, at("00:00", today), at("00:00", tomorrow)],
      );
      await add(query, a, a.teams.desk, starts, ends);
      expect(await hours(query, a, today)).toBe(`${today} 00:00 ${tomorrow} ${next}`);
      expect(await hours(query, a, tomorrow)).toBe(`${tomorrow} ${next} ${dayBefore(-3)} ${next}`);
      expect(await hours(query, a)).toBe(`${yesterday} ${next} ${today} 00:00`);
      // Without the shift again, the day doesn't end before what it already holds.
      await query("update public.daily_summaries set day_to = $2 where person_id = $1", [
        a.people.employee.id,
        at(next, tomorrow),
      ]);
      await query("delete from public.shifts where entity_id = $1", [a.id]);
      expect(await hours(query, a, today)).toBe(`${today} 00:00 ${tomorrow} ${next}`);
    });
  });

  it("what waits to be worked out while shifts, teams or places change is worked out in the days beside it too", async () => {
    await withDevices(async (query, a) => {
      const today = dayBefore(-1);
      const waiting = async () => {
        const rows = await query<{ day: string }>(
          "select distinct day::text from app.days_to_sum where person_id = $1 order by day",
          [a.people.employee.id],
        );
        return rows.map(({ day }) => day);
      };
      const all = [yesterday, today, dayBefore(-2)];
      const changes = [
        () => add(query, a, a.teams.desk, "17:00", "02:00"),
        () => query("delete from public.team_members where user_id = $1", [a.people.employee.id]),
        () =>
          query("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
            a.id,
            a.teams.sales,
            a.people.employee.id,
          ]),
        () =>
          query("update public.users set home_location_id = $2, area_id = $3 where id = $1", [
            a.people.employee.id,
            a.locations.branch,
            a.areas.branchSales,
          ]),
      ];
      for (const change of changes) {
        await query("delete from app.days_to_sum");
        await query("insert into app.days_to_sum (entity_id, person_id, day) values ($1, $2, $3)", [
          a.id,
          a.people.employee.id,
          today,
        ]);
        await change();
        expect(await waiting()).toEqual(all);
      }
    });
  });

  it("a day is closed two hours after it ends, also when an upload came before", async () => {
    await withDevices(async (query, a) => {
      await add(query, a, a.teams.desk, "22:00", "06:00", "Night");
      await query("delete from app.closed_days");
      await query("delete from app.days_to_sum");
      await query("select app.job_day_close()");
      await query("select app.job_summaries()");
      const next = new Date(Date.parse(closedDay) + 86_400_000).toISOString().slice(0, 10);
      const due = () =>
        query<{ day: string; due: string }>(
          `select day::text, to_char(due_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') as due
           from app.days_to_sum where person_id = $1 and due_at > now() order by day`,
          [a.people.employee.id],
        );
      const [open] = await query<{ open: boolean }>("select now() < $1::timestamptz as open", [at("14:00", next)]);
      const expected = open!.open ? [{ day: closedDay, due: `${next} 16:00` }] : [];
      expect(await due()).toEqual(expected);
      await work(query, "22:30", "kkk", closedDay);
      await query("select app.job_summaries()");
      expect(await due()).toEqual(expected);
    });
  });
});

describe("breaks", () => {
  /** At work from 12:00, away from 13:00 for some minutes, and then back. */
  const lunch = async (query: Query, away: number, state = ".") => {
    await work(query, "12:00", "k".repeat(60));
    await work(query, "13:00", state.repeat(away) + "k".repeat(30));
  };
  const alerts = (query: Query, a: Customer) =>
    query(
      "select detail, delivery, day::text, fired_at from public.alerts where person_id = $1 and type = 'over_break'",
      [a.people.employee.id],
    );

  it.each([
    [".", "without input"],
    ["l", "with the device locked"],
  ])("a time away in the lunch window is one (%s, %s)", async (state) => {
    await withDevices(async (query, a) => {
      await window(query, a, "13:05", "13:50");
      await lunch(query, 45, state);
      expect(await dayOf(query, a)).toMatchObject({ break_min: 45, worked_min: 90 });
      expect(await alerts(query, a)).toEqual([]);
    });
  });

  it("with the device off counts as well, and the timeline shows it", async () => {
    await withDevices(async (query, a) => {
      await window(query, a, "13:05", "13:50");
      await work(query, "12:00", "k".repeat(60));
      await work(query, "13:40", "k".repeat(30));
      expect(await dayOf(query, a)).toMatchObject({ break_min: 40 });
      const [person] = await query("select user_number from public.users where id = $1", [a.people.employee.id]);
      const day = await asked<{ slots: { minute: number; kind: string; device: string | null }[] }>(
        query,
        a.people.owner,
        "public.person_day($1, $2)",
        [person!.user_number, yesterday],
      );
      const rests = day.slots.filter((slot) => slot.kind === "break");
      expect(rests.map((slot) => [slot.minute, slot.device])).toEqual([780, 790, 800, 810].map((m) => [m, null]));
    });
  });

  it("aren't found at lunch with fewer than 10 days of history: there is no learned window yet", async () => {
    await withDevices(async (query, a) => {
      for (let n = 0; n < 9; n++) {
        await work(query, "12:00", "k".repeat(60), dayBefore(n));
        await work(query, "13:10", "k".repeat(5) + ".".repeat(40) + "k".repeat(5), dayBefore(n));
      }
      await query("select app.job_summaries()");
      await query("select app.learn_lunch($1)", [a.locations.head]);
      expect((await shiftsPage(query, a.people.admin)).windows).toEqual([]);
      expect(await dayOf(query, a)).toMatchObject({ break_min: 0 });
    });
  });

  it("the window is learned from 10 days: the usual start and end, whatever a few others do", async () => {
    await withDevices(async (query, a) => {
      await query("delete from public.daily_summaries where person_id = $1", [a.people.employee.id]);
      await query(
        `insert into public.daily_summaries (entity_id, person_id, day, state, away)
         select $1, $2, $3::date - n, 'complete', tstzmultirange(
           tstzrange(($3::date - n + time '13:05' + (n % 3 - 1) * interval '10 minutes') at time zone 'Asia/Kolkata',
             ($3::date - n + time '13:50' + (n % 3 - 1) * interval '10 minutes') at time zone 'Asia/Kolkata'),
           tstzrange(($3::date - n + time '16:00' + n * interval '20 minutes') at time zone 'Asia/Kolkata',
             ($3::date - n + time '16:25' + n * interval '20 minutes') at time zone 'Asia/Kolkata'))
         from generate_series(1, 12) n`,
        [a.id, a.people.employee.id, yesterday],
      );
      await query("select app.learn_lunch($1)", [a.locations.head]);
      expect((await shiftsPage(query, a.people.admin)).windows).toEqual([
        { location: "Head", from: 13 * 60 + 5, to: 13 * 60 + 50 },
      ]);
    });
  });

  it("over the policy give one alert for the email of that day", async () => {
    await withDevices(async (query, a) => {
      await window(query, a, "13:05", "13:50");
      await policy(query, a, { lunch: 40, grace: 5 });
      await sinceLong(query, a);
      await lunch(query, 46);
      await dayOf(query, a);
      const expected = [
        {
          detail: { over: "lunch", took: 46, policy: 40 },
          delivery: "digest",
          day: yesterday,
          fired_at: at("13:46"),
        },
      ];
      expect(await alerts(query, a)).toEqual(expected);
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      expect(await alerts(query, a)).toEqual(expected);
    });
  });

  it("the alert goes when a late upload shows that they were shorter", async () => {
    await withDevices(async (query, a) => {
      await window(query, a, "13:05", "13:50");
      await work(query, "12:00", "k".repeat(60));
      await work(query, "14:10", "k".repeat(30));
      await dayOf(query, a);
      expect(await alerts(query, a)).toMatchObject([{ detail: { over: "lunch", took: 70 } }]);
      await work(query, "13:40", "k".repeat(30));
      await dayOf(query, a);
      expect(await alerts(query, a)).toEqual([]);
    });
  });

  it("the alert goes with the work, when that turns out to be of another day", async () => {
    await withDevices(async (query, a) => {
      await window(query, a, "13:05", "13:50");
      await lunch(query, 100);
      await dayOf(query, a);
      expect(await alerts(query, a)).toHaveLength(1);
      await query("delete from public.activity_minutes where person_id = $1", [a.people.employee.id]);
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      expect(await alerts(query, a)).toEqual([]);
    });
  });

  it("the windows are learned place by place each night, and one that fails stops neither the others nor other jobs", async () => {
    await withDevices(async (query, a) => {
      const places = [a.locations.head, a.locations.branch];
      await query("update app.jobs set last_done_at = now(), failed_times = 0");
      await query("delete from app.lunches_to_learn");
      await query("alter table public.lunch_windows add constraint broken check (from_minute <> 780) not valid");
      for (const [n, person] of [a.people.employee, a.people.lead].entries()) {
        await query("update public.users set home_location_id = $2, area_id = $3 where id = $1", [
          person.id,
          places[n],
          [a.areas.sales, a.areas.branchSales][n],
        ]);
        await query("delete from public.daily_summaries where person_id = $1", [person.id]);
        await query(
          `insert into public.daily_summaries (entity_id, person_id, day, state, away)
           select $1, $2, $3::date - n, 'complete', tstzmultirange(tstzrange(
             ($3::date - n + $4::time) at time zone 'Asia/Kolkata', ($3::date - n + $4::time + interval '40 minutes') at time zone 'Asia/Kolkata'))
           from generate_series(1, 12) n`,
          [a.id, person.id, yesterday, ["13:00", "12:30"][n]],
        );
      }
      const due = "update app.jobs set last_done_at = now() - interval '2 days' where name = 'usual_lunch'";
      await query(due);
      await query("select public.jobs_run()");
      const learned = () =>
        query("select location_id, from_minute, to_minute from public.lunch_windows where location_id = any ($1)", [
          places,
        ]);
      expect(await learned()).toEqual([{ location_id: a.locations.branch, from_minute: 750, to_minute: 790 }]);
      expect(await query("select from app.lunches_to_learn")).toEqual([]);
      const [job] = await query(
        "select failed_times, last_done_at = now() as done from app.jobs where name = 'usual_lunch'",
      );
      expect(job).toEqual({ failed_times: 0, done: true });

      await query("alter table public.lunch_windows drop constraint broken");
      await query(due);
      await query("select public.jobs_run()");
      expect(await learned()).toHaveLength(2);
    });
  });

  it("that are short count when they are longer than the policy gives, and more of them than it gives alert", async () => {
    await withDevices(async (query, a) => {
      await work(query, "10:00", "kkkkk" + (".".repeat(12) + "kkkkk").repeat(3) + ".".repeat(9) + "k");
      expect(await dayOf(query, a)).toMatchObject({ break_min: 36 });
      expect(await alerts(query, a)).toEqual([]);
      await work(query, "15:00", "k" + ".".repeat(14) + "k");
      await work(query, "11:07", "k".repeat(233));
      expect(await dayOf(query, a)).toMatchObject({ break_min: 50 });
      expect(await alerts(query, a)).toMatchObject([{ detail: { over: "short", took: 4, policy: 3 } }]);
    });
  });

  it("switched off alert nobody", async () => {
    await withDevices(async (query, a) => {
      await window(query, a, "13:05", "13:50");
      await policy(query, a, { alert: false });
      await sinceLong(query, a);
      await lunch(query, 100);
      expect(await dayOf(query, a)).toMatchObject({ break_min: 100 });
      expect(await alerts(query, a)).toEqual([]);
    });
  });

  it("a policy holds from the day it is made, and not for days before", async () => {
    await withDevices(async (query, a) => {
      await window(query, a, "13:05", "13:50");
      await policy(query, a, { lunch: 15, grace: 0 });
      await lunch(query, 45);
      await dayOf(query, a);
      expect(await alerts(query, a)).toEqual([]);
    });
  });

  it("Private time is never a break", async () => {
    await withDevices(async (query, a) => {
      await window(query, a, "13:05", "13:50");
      await lunch(query, 45, "p");
      expect(await dayOf(query, a)).toMatchObject({ break_min: 0 });
    });
  });
});

describe("Shifts and Breaks", () => {
  it("start with the plan's break policy and hold what is saved", async () => {
    await withDevices(async (query, a) => {
      const start = await shiftsPage(query, a.people.admin);
      expect(start.policy).toEqual({
        lunch: 45,
        short_breaks: 3,
        short_minutes: 10,
        total: 60,
        grace: 15,
        alert: true,
      });
      expect(start.teams.map((team) => [team.name, team.shifts])).toEqual([
        ["Desk", []],
        ["Sales", []],
      ]);
      await add(query, a, a.teams.desk, "14:00", "23:00", "Late", 5);
      await add(query, a, a.teams.desk, "08:00", "17:00", "Early");
      await policy(query, a, { lunch: 30, short_breaks: 2 });
      const now = await shiftsPage(query, a.people.owner);
      expect(now.policy).toMatchObject({ lunch: 30, short_breaks: 2, total: 60 });
      expect(now.teams[0]!.shifts).toMatchObject([
        { name: "Early", starts: "08:00", ends: "17:00", grace: 15 },
        { name: "Late", starts: "14:00", ends: "23:00", grace: 5 },
      ]);
      const trail = await query(
        `select action, detail, before_after from public.audit_log where entity_id = $1
         and (action like 'Shift%' or action like 'Break%') order by created_at, id`,
        [a.id],
      );
      expect(trail).toHaveLength(3);
      expect(trail).toContainEqual({
        action: "Break policy changed",
        detail: null,
        before_after: { before: { lunch: 45, short_breaks: 3 }, after: { lunch: 30, short_breaks: 2 } },
      });
      expect(trail).toContainEqual({
        action: "Shift added",
        detail: "Desk",
        before_after: { before: null, after: { shift: "Late 14:00–23:00, grace 5 min" } },
      });
    });
  });

  it("refuse what can't be, each by its box", async () => {
    await withDevices(async (query, a) => {
      const bad = (...values: unknown[]) => refused(query, a.people.admin, saveCall, values);
      const desk = a.teams.desk;
      expect(await bad(null, desk, " ", "09:00", "18:00", 15)).toBe("invalid: name");
      expect(await bad(null, desk, "General", "9", "18:00", 15)).toBe("invalid: starts");
      expect(await bad(null, desk, "General", "09:00", "24:00", 15)).toBe("invalid: ends");
      expect(await bad(null, desk, "General", "09:00", "09:00", 15)).toBe("invalid: ends");
      expect(await bad(null, desk, "General", "09:00", "18:00", 121)).toBe("invalid: grace");
      expect(await bad(null, desk, "General", "09:00", "18:00", null)).toBe("invalid: grace");
      await add(query, a, desk, "09:00", "18:00");
      expect(await bad(null, desk, "Other", "09:00", "17:00", 15)).toBe("duplicate: starts");
      for (const [changes, reason] of [
        [{ lunch: 14 }, "invalid: lunch"],
        [{ short_minutes: 20 }, "invalid: short_minutes"],
        [{ total: "long" }, "invalid: total"],
        [{ alert: 1 }, "invalid: alert"],
        [{ supper: 1 }, "invalid: supper"],
      ] as const)
        expect(await refused(query, a.people.admin, "public.break_save($1)", [JSON.stringify(changes)])).toBe(reason);
    });
  });

  it("are changed by an Admin only, and never across customers", async () => {
    await withTwo(async (query, a, b) => {
      await add(query, b, b.teams.desk, "09:00", "18:00");
      const theirs = (await shiftsPage(query, b.people.admin)).teams[0]!.shifts[0]!.id;
      for (const person of [a.people.manager, a.people.employee]) {
        expect(await refused(query, person, saveCall, [null, a.teams.desk, "General", "09:00", "18:00", 15])).toBe(
          "forbidden",
        );
        expect(await refused(query, person, "public.shift_remove($1)", [theirs])).toBe("forbidden");
        expect(await refused(query, person, "public.break_save('{}')")).toBe("forbidden");
      }
      expect(await refused(query, a.people.employee, "public.shifts_page()")).toBe("forbidden");
      expect(await refused(query, a.people.admin, saveCall, [null, b.teams.desk, "X1", "09:00", "18:00", 15])).toBe(
        "not_found",
      );
      expect(await refused(query, a.people.admin, saveCall, [theirs, null, "X1", "09:00", "18:00", 15])).toBe(
        "not_found",
      );
      expect(await refused(query, a.people.admin, "public.shift_remove($1)", [theirs])).toBe("not_found");
      const mine = (await shiftsPage(query, a.people.admin)).teams.flatMap((team) => team.shifts);
      expect(mine.map((shift) => shift.name)).toEqual(["Any time"]);
      const read = await as(query, a.people.admin.signIn, () => query("select id from public.shifts"));
      expect(read.map(({ id }) => id)).not.toContain(theirs);
    });
  });

  it("show a manager the teams they see", async () => {
    await withDevices(async (query, a) => {
      await add(query, a, a.teams.desk, "09:00", "18:00");
      const page = await shiftsPage(query, a.people.lead);
      const [seen] = await as(query, a.people.lead.signIn, () =>
        query<{ ids: string[] }>("select app.my_team_ids() as ids"),
      );
      expect(page.teams.map((team) => team.id).toSorted()).toEqual(seen!.ids.toSorted());
      expect(page.may_change).toBe(false);
      const teams = await asked<Row[]>(query, a.people.admin, "public.teams_list()");
      expect(teams.find((team) => team.id === a.teams.desk)!.shifts).toMatchObject([{ starts: "09:00" }]);
    });
  });

  it("are run for a signed-in person, never for the server key", async () => {
    await withDevices(async (query) => {
      await expect(asServer(query, () => query("select public.shifts_page()"))).rejects.toThrow("permission denied");
    });
  });
});
