import { afterAll, describe, expect, it } from "vitest";
import { asServer, createPool, type Query, type Row } from "./client";
import { at, dayBefore, minutes, upload, withDevicesOn, yesterday } from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) => withDevicesOn(pool, work);
const withTwo = withTwoCustomers(pool);

const saveCall = "public.defaults_save($1)";
const save = (query: Query, by: Person, changes: Row) => asked(query, by, saveCall, [JSON.stringify(changes)]);
const refusedSave = (query: Query, by: Person, changes: Row) => refused(query, by, saveCall, [JSON.stringify(changes)]);
const list = (query: Query, by: Person) => asked<Row>(query, by, "public.company_defaults()");
/** As if the change had been made at that moment. */
const setAt = (query: Query, a: Customer, moment: Date) =>
  query("update public.time_rules set set_at = $2 where entity_id = $1", [a.id, moment]);

const dayOf = async (query: Query, a: Customer, day = yesterday) => {
  await query("select app.job_summaries()");
  const [row] = await query<Row & { figures: Row }>(
    `select app.day_figures(d) as figures, idle_min from public.daily_summaries d where person_id = $1 and day = $2`,
    [a.people.employee.id, day],
  );
  return row!;
};
const clock = (moment: unknown) =>
  new Date(moment as string).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", timeStyle: "short" });

describe("discarding idle time", () => {
  it("changes reports from the day it is switched on, and leaves the days before as they were", async () => {
    await withDevices(async (query, a) => {
      for (const day of [dayBefore(1), yesterday])
        await upload(query, "employee", { minutes: minutes("10:00", "kk......k", "someone", day) });
      expect((await dayOf(query, a)).figures).toMatchObject({ worked: 3, idle: 6 });
      await save(query, a.people.admin, { discard_idle: true });
      await setAt(query, a, at("12:00"));
      await query(
        "insert into app.days_to_sum (entity_id, person_id, day) select entity_id, person_id, day from public.daily_summaries where person_id = $1",
        [a.people.employee.id],
      );
      expect(await dayOf(query, a)).toEqual({
        idle_min: 6,
        figures: expect.objectContaining({ worked: 3, idle: null, idle_discarded: true }),
      });
      expect((await dayOf(query, a, dayBefore(1))).figures).toMatchObject({
        worked: 3,
        idle: 6,
        idle_discarded: false,
      });
    });
  });

  it("switched on today it holds for all of today, and not for yesterday", async () => {
    await withDevices(async (query, a) => {
      const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
      const rule = async (day: string) =>
        (
          await query<{ rule: Row }>("select to_jsonb(app.time_rule($1, app.hours_of($2, null, $3))) as rule", [
            a.id,
            a.people.employee.id,
            day,
          ])
        )[0]!.rule;
      await save(query, a.people.admin, { discard_idle: true, rounding: 15 });
      expect(await rule(today)).toMatchObject({ discard_idle: true, rounding_minutes: 15 });
      expect(await rule(yesterday)).toMatchObject({ discard_idle: false, rounding_minutes: 0 });
    });
  });

  it("switched on works today's figures out again without waiting for the next upload", async () => {
    await withDevices(async (query, a) => {
      const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
      await query(
        "insert into public.daily_summaries (entity_id, person_id, day, state) values ($1, $2, $3, 'partial')",
        [a.id, a.people.employee.id, today],
      );
      await save(query, a.people.admin, { discard_idle: true });
      const waiting = await query("select day::text as day from app.days_to_sum where person_id = $1", [
        a.people.employee.id,
      ]);
      expect(waiting).toContainEqual({ day: today });
    });
  });
});

describe("rounding", () => {
  it.each([
    [0, "10:03", "10:22"],
    [5, "10:05", "10:20"],
    [10, "10:00", "10:20"],
    [15, "10:00", "10:15"],
  ])("to %i minutes puts the first and last activity at the nearest step", async (rounding, first, last) => {
    await withDevices(async (query, a) => {
      await save(query, a.people.admin, { rounding });
      await query("update public.time_rules set set_at = $2 where entity_id = $1", [a.id, at("12:00")]);
      await upload(query, "employee", { minutes: minutes("10:03", "k".repeat(19)) });
      const { figures } = await dayOf(query, a);
      expect([clock(figures.first_at), clock(figures.last_at)]).toEqual([first, last]);
      expect(figures.worked).toBe(19);
    });
  });

  it("goes by the clock on the wall where the hour doesn't start with India's", async () => {
    await withDevices(async (query, a) => {
      await query(
        "update public.locations set time_zone = 'Asia/Kathmandu' where id = (select home_location_id from public.users where id = $1)",
        [a.people.employee.id],
      );
      await save(query, a.people.admin, { rounding: 10 });
      await setAt(query, a, at("12:00"));
      // 09:48 in India is 10:03 in Kathmandu.
      await upload(query, "employee", { minutes: minutes("09:48", "k".repeat(19)) });
      const { figures } = await dayOf(query, a);
      expect([clock(figures.first_at), clock(figures.last_at)]).toEqual(["09:45", "10:05"]);
    });
  });
});

describe("Company Defaults", () => {
  it("start with what the plan says", async () => {
    await withDevices(async (query, a) => {
      expect(await list(query, a.people.admin)).toEqual({
        idle_after: 5,
        discard_idle: false,
        rounding: 0,
        reporting_chain: "whole",
        private_limit: 60,
        timer_pause: true,
        timer_safety: 10,
        check_on: true,
        check_long: 10,
        check_short: 2,
        self_report: true,
        day_report: true,
      });
    });
  });

  it("save one at a time, and an entry in the audit trail says what it was", async () => {
    await withDevices(async (query, a) => {
      await save(query, a.people.admin, { idle_after: 10 });
      await save(query, a.people.admin, { private_limit: 90 });
      await save(query, a.people.admin, { reporting_chain: "direct" });
      await save(query, a.people.admin, { rounding: 5 });
      await save(query, a.people.admin, { rounding: 5 });
      expect(await list(query, a.people.owner)).toEqual({
        idle_after: 10,
        discard_idle: false,
        rounding: 5,
        reporting_chain: "direct",
        private_limit: 90,
        timer_pause: true,
        timer_safety: 10,
        check_on: true,
        check_long: 10,
        check_short: 2,
        self_report: true,
        day_report: true,
      });
      const entries = await query(
        "select before_after from public.audit_log where entity_id = $1 and target_kind = 'company'",
        [a.id],
      );
      expect(entries).toHaveLength(4);
      expect(entries.map((entry) => entry.before_after)).toEqual(
        expect.arrayContaining([
          { before: { "Idle after": "5 min" }, after: { "Idle after": "10 min" } },
          { before: { "Private time daily limit": "60 min" }, after: { "Private time daily limit": "90 min" } },
          { before: { "Manager sees": "Whole chain" }, after: { "Manager sees": "Direct reportees" } },
          { before: { "Time-clock rounding": "Off" }, after: { "Time-clock rounding": "5 min" } },
        ]),
      );
    });
  });

  it("keep numbers within their limits and refuse what isn't a setting", async () => {
    await withDevices(async (query, a) => {
      for (const [changes, reason] of [
        [{ idle_after: 0 }, "invalid: idle_after"],
        [{ idle_after: 61 }, "invalid: idle_after"],
        [{ idle_after: "soon" }, "invalid: idle_after"],
        [{ idle_after: 5.5 }, "invalid: idle_after"],
        [{ private_limit: 9 }, "invalid: private_limit"],
        [{ private_limit: 241 }, "invalid: private_limit"],
        [{ rounding: 7 }, "invalid: rounding"],
        [{ rounding: null }, "invalid: rounding"],
        [{ discard_idle: "yes" }, "invalid: discard_idle"],
        [{ reporting_chain: "all" }, "invalid: reporting_chain"],
        [{ timer_pause: null }, "invalid: timer_pause"],
        [{ timer_safety: 0 }, "invalid: timer_safety"],
        [{ timer_safety: 25 }, "invalid: timer_safety"],
        [{ check_on: 1 }, "invalid: check_on"],
        [{ check_long: 121 }, "invalid: check_long"],
        [{ check_short: 0 }, "invalid: check_short"],
        [{ check_short: 61 }, "invalid: check_short"],
        [{ status: "active" }, "invalid: status"],
      ] as const)
        expect(await refusedSave(query, a.people.admin, changes)).toBe(reason);
    });
  });

  it("hold for task timers and for the check of tasks against activity", async () => {
    await withDevices(async (query, a) => {
      await save(query, a.people.admin, { timer_pause: false });
      await save(query, a.people.admin, { timer_safety: 12 });
      await save(query, a.people.admin, { check_on: false });
      await save(query, a.people.admin, { check_long: 20, check_short: 5 });
      const [company] = await query(
        `select timer_idle_pause, timer_safety_hours, task_check_on, check_long_minutes, check_short_minutes
         from public.entities where id = $1`,
        [a.id],
      );
      expect(company).toEqual({
        timer_idle_pause: false,
        timer_safety_hours: 12,
        task_check_on: false,
        check_long_minutes: 20,
        check_short_minutes: 5,
      });
      const entries = await query(
        "select before_after -> 'after' as now_is from public.audit_log where entity_id = $1 and target_kind = 'company'",
        [a.id],
      );
      expect(entries.map((entry) => entry.now_is)).toEqual(
        expect.arrayContaining([
          { "Pause task timers when the device is idle": "Off" },
          { "Safety stop": "12 hours" },
          { "Task-vs-activity check": "Off" },
          { "Long limit": "20 min" },
          { "Short limit": "5 min" },
        ]),
      );
    });
  });

  it("reach the devices: a new idle limit comes with the settings of the next check-in", async () => {
    await withDevices(async (query, a) => {
      await save(query, a.people.admin, { idle_after: 12 });
      const [row] = await query<{ settings: Row }>(
        "select app.device_settings(p) as settings from public.devices p where id = $1",
        [a.devices.employee],
      );
      expect(row!.settings.idleAfterMinutes).toBe(12);
    });
  });

  it("are for a Super Admin and an Admin, each in their own company", async () => {
    await withTwo(async (query, a, b) => {
      for (const person of [a.people.manager, a.people.employee]) {
        expect(await refusedSave(query, person, { idle_after: 10 })).toBe("forbidden");
        expect(await refused(query, person, "public.company_defaults()")).toBe("forbidden");
      }
      await save(query, a.people.admin, { idle_after: 10 });
      expect(await list(query, b.people.admin)).toMatchObject({ idle_after: 5 });
    });
  });

  it("are run for a signed-in person, never for the server key", async () => {
    await withDevices(async (query) => {
      await expect(asServer(query, () => query("select public.company_defaults()"))).rejects.toThrow(
        "permission denied",
      );
    });
  });
});
