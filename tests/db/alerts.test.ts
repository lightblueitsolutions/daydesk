import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, type Query, type Row } from "./client";
import { at, dayBefore, inScope, minutes, piece, upload, withDevicesOn, yesterday } from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

/** Two customers without an alert. The manager is the reporting manager of the employee, who is in the lead's team. */
const start = (work: (query: Query, a: Customer, b: Customer) => Promise<void>) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await clear(query, a);
    await query("delete from public.alerts where entity_id = $1", [b.id]);
    await work(query, a, b);
  });
/** The same for one customer whose devices send something, without the shift and the lunch that it comes with. */
const withDay = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    await clear(query, a);
    await query("delete from public.shifts where entity_id = $1", [a.id]);
    await query("delete from public.lunch_windows where entity_id = $1", [a.id]);
    await work(query, a);
  });
const clear = async (query: Query, a: Customer) => {
  await query("delete from public.alerts where entity_id = $1", [a.id]);
  await query("delete from public.notifications where entity_id = $1", [a.id]);
  await query("update public.users set reporting_manager_id = $2 where id = $1", [
    a.people.employee.id,
    a.people.manager.id,
  ]);
};

const shift = (query: Query, a: Customer, starts: string, ends: string, team = a.teams.desk) =>
  query("insert into public.shifts (entity_id, team_id, name, starts, ends) values ($1, $2, 'Day', $3, $4)", [
    a.id,
    team,
    starts,
    ends,
  ]);
const background = (query: Query, person: Person) =>
  query("update public.users set mode_override = 'background' where id = $1", [person.id]);

type Fired = { type: string; at: string; detail: Row | null; delivery: string; state: string; count: number };
const fired = (query: Query, a: Customer, type?: string) =>
  query<Fired>(
    `select type, to_char(fired_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') as at, detail, delivery, state, count
     from public.alerts where entity_id = $1 and ($2::text is null or type = $2) order by fired_at, type`,
    [a.id, type ?? null],
  );
const work = async (query: Query, from: string, marks: string, day = yesterday) => {
  await upload(query, "employee", { minutes: minutes(from, marks, "someone", day) });
  await query("select app.job_summaries()");
};

const raise = async (query: Query, a: Customer, type: string, person: Person | null, more: Row = {}) => {
  const [made] = await query<{ id: string }>(
    `insert into public.alerts (entity_id, device_id, person_id, type, fired_at, day, detail)
     values ($1, $2, $3, $4, coalesce($5::timestamptz, now()), $6, $7) returning id`,
    [a.id, more.device, person?.id, type, more.at, more.day, more.detail],
  );
  return made?.id;
};

type Line = { id: string; type: string; state: string; who?: string; device?: string; silenced: boolean };
type Dispute = { id: string; number: string; comment: string; state: string; who: string; type: string };
type Page = {
  counts: Record<"new" | "disputed" | "resolved" | "all" | "disputes", number>;
  alerts: Line[];
  disputes: Dispute[];
  open: (Line & { notes: { by: string; text: string }[]; send_to: string[]; mode: string; number: string }) | null;
  silences: { id: string; name: string }[];
  home: { id: string; name: string };
  may_decide: boolean;
};
const alerts = (query: Query, by: Person, tab = "new", open: string | null = null) =>
  asked<Page>(query, by, "public.alerts_page($1, 1, $2)", [tab, open]);
const review = (alert?: string, note?: string) =>
  ["public.alert_review($1, $2, $3)", [alert, !note, note ?? null]] as [string, unknown[]];
const dispute = (alert?: string, comment = "I was at the bank") =>
  ["public.dispute_open($1, $2)", [alert, comment]] as [string, unknown[]];
const decide = (id: string, accept: boolean) => ["public.dispute_decide($1, $2)", [id, accept]] as [string, unknown[]];
const save = (type: string, changes: Row) =>
  ["public.alert_rule_save($1, $2)", [type, JSON.stringify(changes)]] as [string, unknown[]];
const bell = (query: Query, person: Person) =>
  query<{ event: string; link: string; facts: Row }>(
    "select event, link, facts from public.notifications where person_id = $1 order by created_at, event",
    [person.id],
  );
const audits = async (query: Query, a: Customer) =>
  (
    await query<{ said: string }>(
      "select action || ': ' || coalesce(detail, '') as said from public.audit_log where entity_id = $1 order by 1",
      [a.id],
    )
  ).map(({ said }) => said);

type Rule = {
  type: string;
  is_on: boolean;
  limit: number | null;
  send_to: string[];
  delivery: string;
  lowest: number | null;
  highest: number | null;
};
const rules = async (query: Query, by: Person) =>
  (await asked<{ rules: Rule[] }>(query, by, "public.alert_rules_page()")).rules;

describe("Alert Rules", () => {
  it("start with the plan's values, in its order", async () => {
    await start(async (query, a) => {
      const said = (await rules(query, a.people.auditor)).map(
        ({ type, limit, send_to, delivery }) => `${type} ${limit ?? "-"} ${send_to.join("+")} ${delivery}`,
      );
      expect(said).toEqual([
        "late_login - manager digest",
        "long_idle 30 manager digest",
        "unproductive_apps 20 manager digest",
        "failed_signins 3 admin+super_admin instant",
        "tamper - admin+super_admin instant",
        "device_silent 15 admin instant",
        "unmatched_account - admin instant",
        "possible_other_user - manager+admin instant",
        "over_break - manager digest",
        "over_private - manager digest",
        "uninstall - super_admin+admin instant",
        "over_estimate 10 manager digest",
        "over_budget 100 manager+admin instant",
      ]);
    });
  });

  it("hold what an Admin sets, for their own company, and the audit trail says what changed", async () => {
    await start(async (query, a, b) => {
      const { admin, owner } = a.people;
      await asked(query, admin, ...save("long_idle", { limit: 45, send_to: ["super_admin", "admin"] }));
      await asked(query, admin, ...save("long_idle", { delivery: "instant" }));
      await asked(query, admin, ...save("long_idle", { delivery: "instant" }));
      await asked(query, owner, ...save("over_estimate", { limit: 25 }));
      const of = async (person: Person, type: string) =>
        (await rules(query, person)).find((rule) => rule.type === type);
      expect(await of(admin, "long_idle")).toMatchObject({
        limit: 45,
        send_to: ["admin", "super_admin"],
        delivery: "instant",
        is_on: true,
      });
      expect(await of(admin, "over_estimate")).toMatchObject({ limit: 25, delivery: "digest" });
      expect(await of(b.people.admin, "long_idle")).toMatchObject({ limit: 30, send_to: ["manager"] });
      expect(await query("select over_estimate_percent as p from public.entities where id = $1", [a.id])).toEqual([
        { p: 25 },
      ]);
      expect((await audits(query, a)).filter((said) => said.startsWith("Alert rule changed"))).toEqual([
        "Alert rule changed: Long idle",
        "Alert rule changed: Long idle",
        "Alert rule changed: Task over estimate",
      ]);
      // A switch keeps the rest.
      await asked(query, admin, "public.alert_rule_switch('long_idle', false)");
      expect(await of(admin, "long_idle")).toMatchObject({ is_on: false, limit: 45, delivery: "instant" });
    });
  });

  it("refuse what can't be, each by its box, and everyone who may not change rules", async () => {
    await start(async (query, a) => {
      const { admin, manager, auditor, employee } = a.people;
      const no = (type: string, changes: Row) => refused(query, admin, ...save(type, changes));
      expect(await no("long_idle", { limit: 9 })).toBe("invalid: limit");
      expect(await no("long_idle", { limit: "abc" })).toBe("invalid: limit");
      expect(await no("late_login", { limit: 10 })).toBe("invalid: limit");
      expect(await no("long_idle", { send_to: [] })).toBe("invalid: send_to");
      expect(await no("long_idle", { send_to: ["employee"] })).toBe("invalid: send_to");
      expect(await no("long_idle", { delivery: "weekly" })).toBe("invalid: delivery");
      expect(await no("long_idle", { is_on: false })).toBe("invalid: is_on");
      expect(await no("seat_waiting", { delivery: "digest" })).toBe("not_found");
      for (const person of [manager, auditor, employee])
        expect(await refused(query, person, ...save("long_idle", { limit: 45 }))).toBe("forbidden");
      expect(await refused(query, employee, "public.alert_rules_page()")).toBe("forbidden");
    });
  });

  it("have one switch for breaks, here and on Shifts and Breaks", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      const both = async () => [
        (await rules(query, admin)).find(({ type }) => type === "over_break")!.is_on,
        (await asked<{ policy: { alert: boolean } }>(query, admin, "public.shifts_page()")).policy.alert,
      ];
      expect(await both()).toEqual([true, true]);
      await asked(query, admin, "public.break_save($1)", [JSON.stringify({ alert: false })]);
      expect(await both()).toEqual([false, false]);
      await asked(query, admin, "public.alert_rule_switch('over_break', true)");
      expect(await both()).toEqual([true, true]);
      await asked(query, admin, "public.alert_rule_switch('over_break', false)");
      expect(await both()).toEqual([false, false]);
      await asked(query, admin, "public.break_save($1)", [JSON.stringify({ alert: true })]);
      expect(await both()).toEqual([true, true]);
    });
  });
});

describe("a late login", () => {
  it("is raised after the shift's grace, for the manager's daily email", async () => {
    await withDay(async (query, a) => {
      await shift(query, a, "09:30", "18:30");
      await work(query, "09:45", "kkk", dayBefore(1));
      await work(query, "09:52", "kkk");
      expect(await fired(query, a)).toMatchObject([
        { type: "late_login", at: `${yesterday} 09:52`, delivery: "digest", detail: { grace: 15 } },
      ]);
      const [line] = await bell(query, a.people.manager);
      expect(line).toMatchObject({ event: "alert_raised", facts: { type: "late_login", who: "employee Test" } });
      expect(new Date((line!.facts.detail as Row).shift_from as string)).toEqual(at("09:30"));
      expect(line!.facts.zone).toBe("Asia/Kolkata");
    });
  });

  it("goes when a late upload shows an earlier start, but not once somebody did something with it", async () => {
    await withDay(async (query, a) => {
      await shift(query, a, "09:30", "18:30");
      await work(query, "10:00", "kkk");
      await work(query, "10:00", "kkk", dayBefore(1));
      const [older] = await query<{ id: string }>("select id from public.alerts where entity_id = $1 and day = $2", [
        a.id,
        dayBefore(1),
      ]);
      await asked(query, a.people.employee, ...dispute(older!.id));
      await work(query, "09:20", "kkk");
      await work(query, "09:20", "kkk", dayBefore(1));
      expect(await fired(query, a)).toMatchObject([{ at: `${dayBefore(1)} 10:00`, state: "disputed" }]);
    });
  });
});

describe("unproductive apps", () => {
  const watch = async (query: Query, from: string, to: string, count: number) => {
    await upload(query, "employee", {
      minutes: minutes(from, "k".repeat(count)),
      apps: [piece(from, to, "Google Chrome", { address: "https://www.youtube.com/watch" })],
    });
    await query("select app.job_summaries()");
  };
  it("are raised once a day when they take more than the limit, with the one that took most", async () => {
    await withDay(async (query, a) => {
      await query(
        `with g as (
           insert into public.productivity_groups (entity_id, verdict) values ($1, 'unproductive')
           on conflict (entity_id, team_id, verdict) do update set verdict = excluded.verdict returning id
         )
         insert into public.productivity_items (entity_id, group_id, kind, name) select $1, id, 'site', 'youtube.com' from g`,
        [a.id],
      );
      await watch(query, "10:00", "10:20", 20);
      expect(await fired(query, a)).toEqual([]);
      await watch(query, "11:00", "11:06", 6);
      await watch(query, "12:00", "12:04", 4);
      expect(await fired(query, a)).toMatchObject([
        { type: "unproductive_apps", delivery: "digest", detail: { minutes: 30, limit: 20, name: "youtube.com" } },
      ]);
      expect(await bell(query, a.people.manager)).toHaveLength(1);
    });
  });
});

describe("long idle", () => {
  it("is raised for more than the limit in one go, between the first and the last activity", async () => {
    await withDay(async (query, a) => {
      await work(query, "10:00", `kkk${".".repeat(30)}k${".".repeat(20)}l${".".repeat(17)}kk${".".repeat(60)}`);
      // The first pause is 30 minutes, the second 38 with the lock screen in it, and nobody comes back after the third.
      expect(await fired(query, a)).toMatchObject([
        { type: "long_idle", at: `${yesterday} 11:04`, delivery: "digest", detail: { minutes: 38, limit: 30 } },
      ]);
    });
  });

  it("counts in the hours of the shift only, also while the person is still away, and says it once", async () => {
    await withDay(async (query, a) => {
      await shift(query, a, "10:00", "12:00");
      await work(query, "10:00", `kkk${".".repeat(32)}`);
      expect(await fired(query, a)).toMatchObject([{ detail: { minutes: 32 } }]);
      await work(query, "10:35", ".".repeat(200));
      // From 10:03 to 12:00.
      expect(await fired(query, a)).toMatchObject([{ at: `${yesterday} 10:33`, detail: { minutes: 117 } }]);
      expect(await bell(query, a.people.manager)).toHaveLength(1);
    });
  });

  it("leaves the usual lunch to the break policy", async () => {
    await withDay(async (query, a) => {
      await query(
        "insert into public.lunch_windows (entity_id, location_id, from_minute, to_minute) values ($1, $2, 780, 825)",
        [a.id, a.locations.head],
      );
      await work(query, "13:00", `k${".".repeat(50)}k`);
      expect(await fired(query, a)).toEqual([]);
      await work(query, "13:00", `k${".".repeat(61)}k`, dayBefore(1));
      expect(await fired(query, a, "long_idle")).toMatchObject([{ detail: { minutes: 61, limit: 60 } }]);
    });
  });

  it("goes when another device of theirs shows that they were at work", async () => {
    await withDay(async (query, a) => {
      await work(query, "10:00", `k${".".repeat(40)}k`);
      expect(await fired(query, a)).toHaveLength(1);
      await query(
        `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state, keys)
         select $1, $2, $3, $4, $5, m, 'active', 20 from generate_series($6::timestamptz, $6::timestamptz + interval '40 minutes', '1 minute') m`,
        [a.id, a.devices.stores, a.people.employee.id, a.locations.head, a.areas.stores, at("10:00")],
      );
      await query("insert into app.days_to_sum (entity_id, person_id, day) values ($1, $2, $3)", [
        a.id,
        a.people.employee.id,
        yesterday,
      ]);
      await query("select app.job_summaries()");
      expect(await fired(query, a)).toEqual([]);
    });
  });
});

describe("long idle on a day that was silenced later", () => {
  it("still goes when it turns out to be wrong", async () => {
    await withDay(async (query, a) => {
      await work(query, "10:00", `k${".".repeat(40)}k`);
      await query(
        "insert into public.alert_silences (entity_id, location_id, day, silenced_by) values ($1, $2, $3, $4)",
        [a.id, a.locations.head, yesterday, a.people.admin.id],
      );
      await work(query, "14:00", `k${".".repeat(40)}k`);
      expect(await fired(query, a)).toHaveLength(1);
      await query(
        `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state, keys)
         select $1, $2, $3, $4, $5, m, 'active', 20 from generate_series($6::timestamptz, $6::timestamptz + interval '40 minutes', '1 minute') m`,
        [a.id, a.devices.stores, a.people.employee.id, a.locations.head, a.areas.stores, at("10:00")],
      );
      await query("insert into app.days_to_sum (entity_id, person_id, day) values ($1, $2, $3)", [
        a.id,
        a.people.employee.id,
        yesterday,
      ]);
      await query("select app.job_summaries()");
      expect(await fired(query, a)).toEqual([]);
    });
  });
});

describe("a silent device", () => {
  const seen = (query: Query, device: string, time: Date) =>
    query("update public.devices set last_seen_at = $2 where id = $1", [device, time]);
  const look = (query: Query, time: string, day = yesterday) =>
    query("select app.raise_silent_devices($1)", [at(time, day)]);

  it("is raised after 15 minutes in the hours of the shift, once for each time", async () => {
    await withDay(async (query, a) => {
      await shift(query, a, "09:30", "18:30");
      await work(query, "09:30", "kkk");
      await seen(query, a.devices.employee, at("11:00"));
      await look(query, "11:14");
      expect(await fired(query, a)).toEqual([]);
      await look(query, "11:15");
      await look(query, "11:16");
      expect(await fired(query, a)).toMatchObject([
        { type: "device_silent", at: `${yesterday} 11:15`, delivery: "instant", detail: { limit: 15 } },
      ]);
      expect((await bell(query, a.people.admin)).map(({ event }) => event)).toEqual(["alert_raised"]);
      await seen(query, a.devices.employee, at("18:20"));
      await look(query, "18:40");
      expect(await fired(query, a)).toHaveLength(1);
      await seen(query, a.devices.employee, at("16:00"));
      await look(query, "16:15");
      expect(await fired(query, a)).toHaveLength(2);
    });
  });

  /** Another device of its own person, at the same place, in the same team. */
  const another = async (query: Query, a: Customer, person: Person, name: string) => {
    const [device] = await query<{ id: string }>(
      `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, seat_state, device_use, ownership,
         person_id, location_id, area_id, last_seen_at)
       select entity_id, app.next_number(entity_id, 'device'), $2, windows_version, program_version, 'ok', 'personal', 'company', $3,
         location_id, area_id, $4 from public.devices where id = $1 returning id`,
      [a.devices.employee, name, person.id, at("11:00")],
    );
    await query("update public.device_assignments set starts_at = now() - interval '30 days' where device_id = $1", [
      device!.id,
    ]);
    return device!.id;
  };

  it("one that was reported doesn't bring up another device of the same person, long out of use", async () => {
    await withDay(async (query, a) => {
      await shift(query, a, "09:30", "18:30");
      await work(query, "09:30", "kkk");
      const old = await another(query, a, a.people.employee, "OLD-01");
      await seen(query, old, at("11:00", dayBefore(20)));
      await seen(query, a.devices.employee, at("11:00"));
      await seen(query, a.devices.stores, at("12:00"));
      for (const time of ["11:15", "11:16", "11:30"]) await look(query, time);
      expect(await fired(query, a)).toHaveLength(1);
    });
  });

  it("a power cut is one alert for the place, and none for each device", async () => {
    await withDay(async (query, a) => {
      await shift(query, a, "09:30", "18:30");
      await query("delete from public.team_members where entity_id = $1 and user_id = $2", [a.id, a.people.lead.id]);
      await query("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
        a.id,
        a.teams.desk,
        a.people.lead.id,
      ]);
      await query("update public.users set is_monitored = true where id = $1", [a.people.lead.id]);
      await work(query, "09:30", "kkk");
      const other = await another(query, a, a.people.lead, "LEAD-01");
      await query(
        `insert into public.daily_summaries (entity_id, person_id, day, state, first_at, last_at, day_from, day_to, shift_from, shift_to, time_zone, area_id)
         select entity_id, $2, day, state, first_at, last_at, day_from, day_to, shift_from, shift_to, time_zone, area_id
         from public.daily_summaries where person_id = $1 and day = $3`,
        [a.people.employee.id, a.people.lead.id, yesterday],
      );
      // They don't check in at the same second.
      await seen(query, a.devices.employee, new Date(at("11:00").getTime() + 5_000));
      await seen(query, other, new Date(at("11:00").getTime() + 55_000));
      await seen(query, a.devices.stores, new Date(at("11:00").getTime() + 40_000));
      for (const time of ["11:15", "11:16", "11:17", "11:40"]) await look(query, time);
      expect(await fired(query, a)).toHaveLength(1);
      // The place is back, and one device goes silent again.
      await seen(query, a.devices.stores, at("12:30"));
      await seen(query, a.devices.employee, at("12:30"));
      await seen(query, other, at("12:10"));
      await look(query, "12:30");
      expect(await fired(query, a)).toHaveLength(2);
    });
  });

  it("isn't raised at the usual lunch time, and counts from its end", async () => {
    await withDay(async (query, a) => {
      await shift(query, a, "09:30", "18:30");
      await query(
        "insert into public.lunch_windows (entity_id, location_id, from_minute, to_minute) values ($1, $2, 780, 840)",
        [a.id, a.locations.head],
      );
      await work(query, "09:30", "kkk");
      await seen(query, a.devices.employee, at("13:05"));
      for (const time of ["13:20", "13:59", "14:14"]) await look(query, time);
      expect(await fired(query, a)).toEqual([]);
      await look(query, "14:15");
      expect(await fired(query, a)).toHaveLength(1);
    });
  });

  it("silenced ones don't take the turn of others", async () => {
    await withDay(async (query, a) => {
      await shift(query, a, "09:30", "18:30");
      await work(query, "09:30", "kkk");
      await query(
        "insert into public.alert_silences (entity_id, location_id, day, silenced_by) values ($1, $2, $3, $4)",
        [a.id, a.locations.head, yesterday, a.people.admin.id],
      );
      await seen(query, a.devices.employee, at("11:00"));
      const silent = () => query("select id from app.silent_devices($1) where entity_id = $2", [at("11:15"), a.id]);
      expect(await silent()).toHaveLength(0);
      await query("update public.alert_silences set undone_at = now(), undone_by = silenced_by where entity_id = $1", [
        a.id,
      ]);
      expect(await silent()).toHaveLength(1);
    });
  });

  it("nobody has switched on today is raised too, when another device at that place is on", async () => {
    await withDay(async (query, a) => {
      await shift(query, a, "09:30", "18:30");
      await seen(query, a.devices.employee, at("18:00", dayBefore(1)));
      await seen(query, a.devices.stores, at("18:00", dayBefore(1)));
      await look(query, "09:50");
      // A closed day.
      expect(await fired(query, a)).toEqual([]);
      await seen(query, a.devices.stores, at("09:40"));
      await look(query, "09:44");
      expect(await fired(query, a)).toEqual([]);
      await look(query, "09:45");
      // The shared device has no shift of its own.
      expect(await fired(query, a)).toHaveLength(1);
      await look(query, "18:31");
      expect(await fired(query, a)).toHaveLength(1);
    });
  });

  it("of someone who may follow a later shift isn't missed before that one begins", async () => {
    await withDay(async (query, a) => {
      await shift(query, a, "06:00", "14:00");
      await shift(query, a, "13:00", "21:00");
      await seen(query, a.devices.employee, at("18:00", dayBefore(1)));
      await seen(query, a.devices.stores, at("23:00"));
      await look(query, "06:30");
      expect(await fired(query, a)).toEqual([]);
      await look(query, "13:15");
      expect(await fired(query, a)).toHaveLength(1);
    });
  });

  it("isn't raised while the person works on another device, or the device may not record, or the rule is off", async () => {
    await withDay(async (query, a) => {
      await shift(query, a, "09:30", "18:30");
      await work(query, "09:30", "kkk");
      await seen(query, a.devices.employee, at("11:00"));
      const account = await query<{ id: string }>(
        "select id from public.device_accounts where device_id = $1 limit 1",
        [a.devices.stores],
      );
      await query(
        "insert into public.device_assignments (entity_id, device_id, account_id, person_id, starts_at) values ($1, $2, $3, $4, now() - interval '9 days')",
        [a.id, a.devices.stores, account[0]!.id, a.people.employee.id],
      );
      await seen(query, a.devices.stores, at("11:20"));
      await look(query, "11:21");
      expect(await fired(query, a)).toEqual([]);
      await query("delete from public.device_assignments where account_id = $1", [account[0]!.id]);
      // Its seat went to another device. The setting keeps this change from giving it back at once.
      await query("select set_config('app.settling_seats', 'on', true)");
      await query("update public.devices set seat_state = 'waiting' where id = $1", [a.devices.employee]);
      await query("delete from public.alerts where entity_id = $1", [a.id]);
      await look(query, "11:21");
      expect(await fired(query, a)).toEqual([]);
      await query("update public.devices set seat_state = 'ok' where id = $1", [a.devices.employee]);
      await asked(query, a.people.admin, "public.alert_rule_switch('device_silent', false)");
      await look(query, "11:21");
      expect(await fired(query, a)).toEqual([]);
      await asked(query, a.people.admin, "public.alert_rule_switch('device_silent', true)");
      await look(query, "11:21");
      expect(await fired(query, a)).toHaveLength(1);
    });
  });
});

describe("the same alert again", () => {
  it("counts on for 10 minutes, unless somebody has dealt with it", async () => {
    await start(async (query, a) => {
      const again = (time: string) =>
        query("select app.raise_alert(p, 'tamper', $2) from public.devices p where p.id = $1", [
          a.devices.employee,
          at(time),
        ]);
      for (const time of ["12:00", "12:04", "12:09", "12:10"]) await again(time);
      expect(await fired(query, a)).toMatchObject([
        { at: `${yesterday} 12:00`, count: 3 },
        { at: `${yesterday} 12:10`, count: 1 },
      ]);
      await query("update public.alerts set state = 'resolved', resolved_at = now() where entity_id = $1", [a.id]);
      await again("12:11");
      expect(await fired(query, a)).toMatchObject([{ count: 3 }, { count: 1 }, { state: "new", count: 1 }]);
    });
  });

  it("failed sign-ins follow the company's own number", async () => {
    await start(async (query, a) => {
      await asked(query, a.people.admin, ...save("failed_signins", { limit: 5 }));
      for (let n = 0; n < 5; n++) {
        await query(
          `insert into public.failed_signins (entity_id, device_id, sent_id, location_id, area_id, happened_at)
           values ($1, $2, gen_random_uuid(), $3, $4, $5)`,
          [a.id, a.devices.employee, a.locations.head, a.areas.stores, at(`09:0${n}`)],
        );
        await query("select app.note_failed_signin(p, $2) from public.devices p where p.id = $1", [
          a.devices.employee,
          at(`09:0${n}`),
        ]);
        expect(await fired(query, a)).toHaveLength(n === 4 ? 1 : 0);
      }
    });
  });
});

describe("failed sign-ins", () => {
  const tried = async (query: Query, a: Customer, time: string) => {
    await query(
      `insert into public.failed_signins (entity_id, device_id, sent_id, location_id, area_id, happened_at)
       values ($1, $2, gen_random_uuid(), $3, $4, $5)`,
      [a.id, a.devices.employee, a.locations.head, a.areas.stores, at(time)],
    );
    await query("select app.note_failed_signin(p, $2) from public.devices p where p.id = $1", [
      a.devices.employee,
      at(time),
    ]);
  };
  const wasPrivate = (query: Query, a: Customer, from: string, to: string) =>
    query(
      "select app.drop_private_between(p, tstzmultirange(tstzrange($2, $3))) from public.devices p where p.id = $1",
      [a.devices.employee, at(from), at(to)],
    );

  it("follow the company's number too when some turn out to be from Private time", async () => {
    await start(async (query, a) => {
      await asked(query, a.people.admin, ...save("failed_signins", { limit: 5 }));
      for (const time of ["09:00", "09:01", "09:02", "09:03", "09:04"]) await tried(query, a, time);
      expect(await fired(query, a)).toHaveLength(1);
      await wasPrivate(query, a, "09:00", "09:02");
      expect(await fired(query, a)).toEqual([]);

      await asked(query, a.people.admin, ...save("failed_signins", { limit: 2 }));
      for (const time of ["12:00", "12:01", "12:05"]) await tried(query, a, time);
      await query("update public.alerts set state = 'resolved', resolved_at = now() where entity_id = $1", [a.id]);
      await wasPrivate(query, a, "12:04", "12:06");
      expect(await fired(query, a)).toMatchObject([{ state: "resolved" }]);
    });
  });

  it("after someone has dealt with the alert are a new one, once there are enough again", async () => {
    await start(async (query, a) => {
      for (const time of ["09:10", "09:12", "09:14"]) await tried(query, a, time);
      await query("update public.alerts set state = 'resolved', resolved_at = $2 where entity_id = $1", [
        a.id,
        at("09:16"),
      ]);
      // It came late, and was part of the first.
      await tried(query, a, "09:15");
      for (const time of ["09:17", "09:18"]) await tried(query, a, time);
      expect(await fired(query, a)).toMatchObject([{ state: "resolved", count: 4 }]);
      for (const time of ["09:19", "09:20"]) await tried(query, a, time);
      expect(await fired(query, a)).toMatchObject([
        { state: "resolved", count: 4 },
        { state: "new", at: `${yesterday} 09:19`, count: 4 },
      ]);
    });
  });
});

describe("Silence alerts for today", () => {
  const silence = (location: string) => ["public.alerts_silence_today($1)", [location]] as [string, unknown[]];
  const undo = (location: string) => ["public.alerts_silence_undo($1)", [location]] as [string, unknown[]];

  it("stops late, missing and long-idle alerts at that place until midnight, with Undo, and is logged", async () => {
    await start(async (query, a) => {
      const { lead, employee, outsider } = a.people;
      const quiet = ["late_login", "long_idle", "device_silent"];
      const all = async (person: Person, device: string | null, more: Row = {}) => {
        await query("delete from public.alerts where entity_id = $1", [a.id]);
        for (const type of [...quiet, "tamper", "over_private"])
          await raise(query, a, type, person, { device: type === "device_silent" ? device : null, ...more });
        return (await fired(query, a)).map(({ type }) => type).sort();
      };
      const loud = ["over_private", "tamper"];
      const every = [...quiet, ...loud].sort();
      await asked(query, lead, ...silence(a.locations.head));
      await asked(query, lead, ...silence(a.locations.head));
      expect(await all(employee, a.devices.employee)).toEqual(loud);
      expect(await all(outsider, null)).toEqual(every);
      expect(await all(employee, a.devices.employee, { at: at("23:00") })).toEqual(every);
      expect((await alerts(query, lead)).silences).toEqual([{ id: a.locations.head, name: "Head" }]);

      await asked(query, lead, ...undo(a.locations.head));
      expect(await all(employee, a.devices.employee)).toEqual(every);
      expect((await alerts(query, lead)).silences).toEqual([]);
      expect((await audits(query, a)).filter((said) => said.startsWith("Silence"))).toEqual([
        "Silence alerts: Late, missing and long-idle alerts for Head until midnight",
        "Silence alerts: Undone for Head",
      ]);
      // Once more on the same day.
      await asked(query, lead, ...silence(a.locations.head));
      expect((await alerts(query, lead)).silences).toHaveLength(1);
    });
  });

  it("holds for the day that a late start belongs to, also when it is worked out later", async () => {
    await start(async (query, a) => {
      await query(
        "insert into public.alert_silences (entity_id, location_id, day, silenced_by) values ($1, $2, $3, $4)",
        [a.id, a.locations.head, yesterday, a.people.lead.id],
      );
      await raise(query, a, "late_login", a.people.employee, { day: yesterday });
      expect(await fired(query, a)).toEqual([]);
      await raise(query, a, "late_login", a.people.employee, { day: dayBefore(1) });
      expect(await fired(query, a)).toHaveLength(1);
    });
  });

  it("marks what came before it, and tells whose place it is", async () => {
    await start(async (query, a) => {
      await raise(query, a, "long_idle", a.people.employee);
      await raise(query, a, "tamper", a.people.employee);
      await asked(query, a.people.admin, ...silence(a.locations.head));
      const page = await alerts(query, a.people.admin);
      expect(page.alerts.map(({ type, silenced }) => [type, silenced]).sort()).toEqual([
        ["long_idle", true],
        ["tamper", false],
      ]);
      expect(page.home).toEqual({ id: a.locations.head, name: "Head" });
    });
  });

  it("is for those who decide about alerts, at a place that they see", async () => {
    await start(async (query, a, b) => {
      const { lead, employee, auditor, admin } = a.people;
      for (const person of [employee, auditor])
        expect(await refused(query, person, ...silence(a.locations.head))).toBe("forbidden");
      expect(await refused(query, lead, ...silence(a.locations.branch))).toBe("not_found");
      expect(await refused(query, admin, ...silence(b.locations.head))).toBe("not_found");
      await asked(query, admin, ...silence(a.locations.branch));
      expect((await alerts(query, lead)).silences).toEqual([]);
    });
  });
});

describe("Alerts", () => {
  it("one from the night belongs to the day that its person's shift began", async () => {
    await withDay(async (query, a) => {
      await shift(query, a, "22:00", "06:00");
      const id = await raise(query, a, "tamper", a.people.employee, { at: at("02:00") });
      const page = await alerts(query, a.people.admin, "new", id);
      expect(page.open).toMatchObject({ day: dayBefore(1) });
    });
  });

  it("shows each person those of the people and devices they see, and never one about themselves", async () => {
    await start(async (query, a, b) => {
      const { owner, admin, manager, lead, employee, outsider, auditor } = a.people;
      await raise(query, a, "tamper", employee, { device: a.devices.employee });
      await raise(query, a, "tamper", lead);
      await raise(query, a, "tamper", outsider);
      await raise(query, a, "failed_signins", null, { device: a.devices.stores });
      await raise(query, b, "tamper", b.people.employee);
      const seen = async (person: Person) =>
        (await alerts(query, person)).alerts.map(({ who, device }) => who ?? device).sort();
      const everyone = ["DEV-002", "employee Test", "lead Test", "outsider Test"];
      expect(await seen(owner)).toEqual(everyone);
      expect(await seen(admin)).toEqual(everyone);
      // The lead's own is about the lead.
      expect(await seen(lead)).toEqual(["employee Test"]);
      expect(await seen(manager)).toEqual(["employee Test", "lead Test"]);
      expect(await refused(query, employee, "public.alerts_page('new', 1)")).toBe("forbidden");
      expect(await seen(auditor)).toEqual([]);
      await inScope(query, a, auditor, a.areas.stores);
      expect(await seen(auditor)).toEqual(["DEV-002", "employee Test"]);
      expect((await alerts(query, auditor)).may_decide).toBe(false);
      // The table itself says the same.
      const rows = async (person: Person) =>
        (await as(query, person.signIn, () => query("select id from public.alerts"))).length;
      expect([await rows(owner), await rows(lead), await rows(manager), await rows(employee)]).toEqual([4, 1, 2, 0]);
    });
  });

  it("never tells someone without the right to see money that the money of a budget is used up", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const detail = { project_id: a.projects.desk, budget_id: a.projects.desk };
      await raise(query, a, "over_budget", null, { detail: { ...detail, by: "money" } });
      expect((await alerts(query, admin)).alerts).toMatchObject([{ type: "over_budget", project: "P001" }]);
      const theirs = await alerts(query, lead, "all");
      expect([theirs.alerts, theirs.counts.all]).toEqual([[], 0]);
      expect(await asked(query, lead, "public.alert_counts()")).toMatchObject({ new: 0 });
      await raise(query, a, "over_budget", null, { detail: { ...detail, by: "hours" } });
      expect((await alerts(query, lead)).counts.new).toBe(1);
      expect((await alerts(query, a.people.manager)).counts.new).toBe((await budgets(query, a.people.manager)) ? 1 : 0);
    });
  });
  const budgets = async (query: Query, person: Person) =>
    (
      await query<{ sees: boolean }>(
        "select (select id from public.projects where entity_id = u.entity_id and code = 'P001') = any (app.budget_project_ids(u)) as sees from public.users u where u.id = $1",
        [person.id],
      )
    )[0]!.sees;

  it("is dealt with by those who may decide, with notes, and only once", async () => {
    await start(async (query, a) => {
      const { lead, admin, auditor, outsider } = a.people;
      const one = await raise(query, a, "tamper", a.people.employee, { device: a.devices.employee });
      const other = await raise(query, a, "tamper", outsider);
      await inScope(query, a, auditor, a.areas.stores);
      expect(await refused(query, auditor, ...review(one))).toBe("forbidden");
      expect(await refused(query, lead, ...review(other))).toBe("not_found");
      expect(await refused(query, lead, ...review(one, " "))).toBe("invalid: note");
      await asked(query, lead, ...review(one, "Asked them, the device was updated"));
      await asked(query, admin, ...review(one, "Fine"));
      await asked(query, lead, ...review(one));
      expect(await refused(query, admin, ...review(one))).toBe("changed");
      const page = await alerts(query, admin, "resolved", one!);
      expect(page.counts).toEqual({ new: 1, disputed: 0, resolved: 1, all: 2, disputes: 0 });
      expect(page.alerts).toMatchObject([{ id: one, state: "resolved" }]);
      expect(page.open).toMatchObject({
        id: one,
        resolved_by: "lead Test",
        send_to: ["admin", "super_admin"],
        mode: "interactive",
        own_mode: false,
        place: "Head › Stores",
        notes: [
          { by: "lead Test", text: "Asked them, the device was updated" },
          { by: "admin Test", text: "Fine" },
        ],
      });
      // One that someone may not see isn't opened by its address either.
      expect((await alerts(query, lead, "new", other!)).open).toBeNull();
      expect((await audits(query, a)).filter((said) => said.startsWith("Alert"))).toEqual([
        "Alert note added: Tampering · employee Test",
        "Alert note added: Tampering · employee Test",
        "Alert resolved: Tampering · employee Test",
      ]);
    });
  });

  it("counts the new ones for the menu, and one's own for Interactive people", async () => {
    await start(async (query, a) => {
      const { lead, employee, outsider } = a.people;
      await raise(query, a, "tamper", employee);
      await raise(query, a, "tamper", lead);
      const counts = (person: Person) => asked(query, person, "public.alert_counts()");
      expect(await counts(lead)).toEqual({ new: 1, mine: 1 });
      expect(await counts(employee)).toEqual({ new: null, mine: 1 });
      await background(query, employee);
      expect(await counts(employee)).toEqual({ new: null, mine: null });
      expect(await counts(outsider)).toEqual({ new: null, mine: 0 });
    });
  });

  it("opens the first 50 of many thousands quickly", async () => {
    await start(async (query, a) => {
      await query("set local session_replication_role = replica");
      await query(
        `insert into public.alerts (entity_id, person_id, type, fired_at, state, resolved_at)
         select $1, $2, 'long_idle', now() - n * interval '1 minute', case when n % 9 = 0 then 'new' else 'resolved' end,
           case when n % 9 <> 0 then now() end from generate_series(1, 60000) n`,
        [a.id, a.people.employee.id],
      );
      await query("set local session_replication_role = origin");
      await query("analyze public.alerts");
      const from = Date.now();
      const page = await alerts(query, a.people.admin);
      expect(page.alerts).toHaveLength(50);
      expect(Date.now() - from).toBeLessThan(700);
    });
  });
});

describe("a dispute", () => {
  type Mine = { found: number; alerts: { id: string; type: string; state: string; dispute: Row | null }[] };
  const mine = (query: Query, person: Person) => asked<Mine>(query, person, "public.my_alerts(1)");

  it("goes from the person to their approver, who decides, and the person hears it", async () => {
    await start(async (query, a) => {
      const { employee, manager, lead, admin } = a.people;
      const alert = await raise(query, a, "late_login", employee, { day: yesterday, detail: {} });
      expect(await bell(query, employee)).toMatchObject([{ event: "my_alert", link: "/me-alerts" }]);
      await query("delete from public.notifications");
      expect(await refused(query, employee, ...dispute(alert, " "))).toBe("invalid: comment");
      await asked(query, employee, ...dispute(alert));
      expect(await refused(query, employee, ...dispute(alert))).toBe("already_added");
      expect(await mine(query, employee)).toMatchObject({
        found: 1,
        alerts: [{ state: "disputed", dispute: { comment: "I was at the bank", state: "waiting" } }],
      });
      // The reporting manager sees the dispute though the person isn't in a team of theirs.
      expect(await bell(query, manager)).toMatchObject([
        { event: "dispute_opened", link: "/mon-alerts?tab=disputes", facts: { who: "employee Test" } },
      ]);
      const page = await alerts(query, manager, "disputes");
      expect(page.disputes).toMatchObject([
        { number: "DS-001", who: "employee Test", type: "late_login", comment: "I was at the bank", state: "waiting" },
      ]);
      expect(await refused(query, lead, ...review(alert))).toBe("changed");
      expect((await alerts(query, admin)).counts).toMatchObject({ new: 0, disputed: 1, disputes: 1 });

      await asked(query, manager, ...decide(page.disputes[0]!.id, true));
      expect(await refused(query, lead, ...decide(page.disputes[0]!.id, false))).toBe("changed");
      expect(await bell(query, employee)).toMatchObject([
        { event: "dispute_decided", link: "/me-alerts", facts: { type: "late_login", state: "accepted" } },
      ]);
      expect(await mine(query, employee)).toMatchObject({
        alerts: [{ state: "resolved", dispute: { state: "accepted" } }],
      });
      expect((await alerts(query, manager, "disputes")).disputes).toMatchObject([{ state: "accepted" }]);
      expect((await audits(query, a)).filter((said) => /isput/.test(said))).toEqual([
        "Alert disputed: Late login",
        "Dispute accepted: DS-001 · employee Test",
      ]);
    });
  });

  it("is decided by those who see the person too, and never by the person or a stranger", async () => {
    await start(async (query, a, b) => {
      const { employee, lead, auditor, outsider } = a.people;
      const alert = await raise(query, a, "tamper", employee);
      expect(await refused(query, outsider, ...dispute(alert))).toBe("not_found");
      await asked(query, employee, ...dispute(alert));
      const [{ id }] = (await alerts(query, a.people.admin, "disputes")).disputes as [Dispute];
      expect(await refused(query, employee, ...decide(id, true))).toBe("forbidden");
      expect(await refused(query, auditor, ...decide(id, true))).toBe("forbidden");
      expect(await refused(query, b.people.admin, ...decide(id, true))).toBe("not_found");
      await asked(query, lead, ...decide(id, false));

      await query("update public.users set mode_override = 'interactive' where id = $1", [lead.id]);
      const own = await raise(query, a, "tamper", lead);
      await asked(query, lead, ...dispute(own));
      expect((await alerts(query, lead, "disputes")).disputes).toHaveLength(1);
      const [second] = (await alerts(query, a.people.admin, "disputes")).disputes;
      expect(second).toMatchObject({ number: "DS-002", state: "waiting" });
      expect(await refused(query, lead, ...decide(second!.id, true))).toBe("not_found");
    });
  });

  it("goes to the approver of the role, and to the Super Admin when there is nobody", async () => {
    await start(async (query, a) => {
      const { employee, admin, manager, owner } = a.people;
      const told = async () => {
        await query("delete from public.notifications");
        await asked(query, employee, ...dispute(await raise(query, a, "tamper", employee)));
        const heard = [];
        for (const [name, person] of Object.entries(a.people))
          if ((await bell(query, person)).some(({ event }) => event === "dispute_opened")) heard.push(name);
        return heard;
      };
      expect(await told()).toEqual(["manager"]);
      const [role] = await query<{ id: string }>("select role_id as id from public.users where id = $1", [employee.id]);
      await asked(query, admin, "public.approver_save($1, 'admin', null)", [role!.id]);
      expect(await told()).toEqual(["admin"]);
      await asked(query, admin, "public.approver_save($1, 'person', $2)", [role!.id, manager.id]);
      expect(await told()).toEqual(["manager"]);
      await query("delete from public.approver_settings where role_id = $1", [role!.id]);
      expect(await told()).toEqual(["owner"]);
      expect(owner).toBeTruthy();
    });
  });

  it("and one's own alerts don't exist in Background mode", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await background(query, employee);
      const alert = await raise(query, a, "tamper", employee);
      expect(await bell(query, employee)).toEqual([]);
      expect(await refused(query, employee, "public.my_alerts(1)")).toBe("forbidden");
      expect(await refused(query, employee, ...dispute(alert))).toBe("forbidden");
    });
  });
});

it("the job that looks for silent devices runs with the others", async () => {
  await start(async (query) => {
    expect(await query("select app.job_alerts() as problem")).toEqual([{ problem: null }]);
    expect(await query("select from app.jobs where name = 'alerts'")).toHaveLength(1);
  });
});
