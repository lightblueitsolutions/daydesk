import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, type Query } from "./client";
import { account, forSeveral, upload } from "./device-data";
import { addTask, asked, refused, withTwoCustomers } from "./people-ask";
import { printOf, type Customer, type Person } from "./two-customers";

// While someone's Private time is on, DayDesk says so on every page of theirs, and no task time counts.

const pool = createPool();
afterAll(() => pool.end());
const clock = "(date_trunc('minute', now()) + current_setting('test.minutes')::int * interval '1 minute')";
/** Two customers, with a clock for timers that moves only when a test says so. The employee's device is in contact. */
const start: ReturnType<typeof withTwoCustomers> = (work) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await query("select set_config('test.minutes', '0', true)");
    await query(
      `create or replace function app.clock() returns timestamptz language sql stable set search_path = '' as $$ select ${clock} $$`,
    );
    await query("update public.entities set timer_idle_pause = false where id = $1", [a.id]);
    await inContact(query, a);
    await work(query, a, b);
  });
const wait = (query: Query, minutes: number) =>
  query("select set_config('test.minutes', (current_setting('test.minutes')::int + $1::int)::text, true)", [minutes]);

const inContact = (query: Query, a: Customer, ago = "0 seconds", device = a.devices.employee) =>
  query("update public.devices set last_seen_at = now() - $2::interval where id = $1", [device, ago]);
/** Private time that begins now, on the clock of the timers. */
async function goPrivate(query: Query, a: Customer, ago = 0, device = a.devices.employee, person = a.people.employee) {
  const [made] = await query<{ id: string }>(
    `insert into public.private_time (entity_id, device_id, sent_id, person_id, location_id, area_id, started_at)
     values ($1, $2, $3, $4, $5, $6, ${clock} - $7::int * interval '1 minute') returning id`,
    [a.id, device, randomUUID(), person.id, a.locations.head, a.areas.stores, ago],
  );
  return made!.id;
}
const comeBack = (query: Query, id: string) =>
  query(`update public.private_time set ended_at = ${clock} where id = $1`, [id]);
/** A minute that the employee's device sent, so many minutes ago. */
const minute = (query: Query, a: Customer, state: string, ago = 0) =>
  query(
    `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state)
     values ($1, $2, $3, $4, $5, ${clock} - $6::int * interval '1 minute', $7)`,
    [a.id, a.devices.employee, a.people.employee.id, a.locations.head, a.areas.stores, ago, state],
  );

type On = { device: string; since: string }[];
const told = (query: Query, person: Person) => asked<On>(query, person, "public.my_private_time()");
const numberOf = async (query: Query, device: string) =>
  (await query<{ number: string }>("select number from public.devices where id = $1", [device]))[0]!.number;

type Timer = { id: string; state: string; seconds: number };
const timer = async (query: Query, person: Person) =>
  (await asked<{ timer: Timer | null }>(query, person, "public.my_timer()")).timer;
const begin = (query: Query, person: Person, task: string) => asked(query, person, "public.timer_start($1)", [task]);
const press = (query: Query, person: Person, what: "pause" | "resume" | "stop", id: string) =>
  asked<{ minutes: number }>(query, person, `public.timer_${what}($1)`, [id]);
const job = async (query: Query) =>
  expect(await query("select app.job_work_timers() as problem")).toEqual([{ problem: null }]);
/** What a timer's time was: "work 20, private 10, work 15". */
const pieces = async (query: Query, id: string) =>
  (
    await query<{ kind: string; minutes: number }>(
      `select kind, round(extract(epoch from coalesce(to_at, ${clock}) - from_at) / 60)::int as minutes
       from public.timer_segments where timer_entry_id = $1 order by from_at`,
      [id],
    )
  )
    .map(({ kind, minutes }) => `${kind} ${minutes}`)
    .join(", ");

describe("what a page says about Private time", () => {
  it("comes with the device's first word of it, and goes with the device's word that it ended", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await account(query, a, a.devices.employee, "someone");
      expect(await told(query, employee)).toEqual([]);
      const from = new Date(Date.now() - 60_000).toISOString();
      const time = { id: randomUUID(), account: printOf("someone"), from };
      await upload(query, "employee", { logs: { privateTimes: [time] } });
      const [on, ...more] = await told(query, employee);
      expect(more).toEqual([]);
      expect(on!.device).toBe(await numberOf(query, a.devices.employee));
      expect(new Date(on!.since).toISOString()).toBe(from);
      await upload(query, "employee", { logs: { privateTimes: [{ ...time, to: new Date().toISOString() }] } });
      expect(await told(query, employee)).toEqual([]);
    });
  });

  it("is for that person alone", async () => {
    await start(async (query, a, b) => {
      await goPrivate(query, a);
      expect(await told(query, a.people.employee)).toHaveLength(1);
      for (const other of [a.people.lead, a.people.admin, b.people.employee])
        expect(await told(query, other)).toEqual([]);
    });
  });

  it("isn't said while the device is out of contact: it may be over, and then the device records again", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await goPrivate(query, a);
      await inContact(query, a, "3 minutes");
      expect(await told(query, employee)).toEqual([]);
      await inContact(query, a);
      expect(await told(query, employee)).toHaveLength(1);
    });
  });

  it("goes when the word of its end got lost: a later minute without it, or a later Private time, says so", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await goPrivate(query, a, 20);
      await minute(query, a, "private", 10);
      expect(await told(query, employee)).toHaveLength(1);
      await minute(query, a, "active", 5);
      expect(await told(query, employee)).toEqual([]);
      const second = await goPrivate(query, a, 2);
      expect(await told(query, employee)).toHaveLength(1);
      await comeBack(query, second);
      expect(await told(query, employee)).toEqual([]);
    });
  });

  it("names each device on which it is on, and none that belongs to someone else by now", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await forSeveral(query, a);
      await account(query, a, a.devices.stores, "employee", employee);
      await inContact(query, a, "0 seconds", a.devices.stores);
      await goPrivate(query, a, 9);
      await goPrivate(query, a, 5, a.devices.stores);
      expect((await told(query, employee)).map(({ device }) => device)).toEqual([
        await numberOf(query, a.devices.employee),
        await numberOf(query, a.devices.stores),
      ]);
      await query("update public.device_assignments set ends_at = now() where device_id = $1 and ends_at is null", [
        a.devices.employee,
      ]);
      expect((await told(query, employee)).map(({ device }) => device)).toEqual([
        await numberOf(query, a.devices.stores),
      ]);
    });
  });
});

describe("no time is logged during Private time", () => {
  it("no timer starts or goes on, and the one before it stays as it was", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      const other = await addTask(query, employee);
      await begin(query, employee, a.task);
      const { id } = (await timer(query, employee))!;
      await wait(query, 10);
      await press(query, employee, "pause", id);
      const time = await goPrivate(query, a);
      for (const task of [a.task, other.id])
        expect(await refused(query, employee, "public.timer_start($1)", [task])).toBe("private_time");
      expect(await refused(query, employee, "public.timer_resume($1)", [id])).toBe("private_time");
      expect((await timer(query, employee))!).toMatchObject({ id, state: "paused", seconds: 600 });
      await wait(query, 5);
      await comeBack(query, time);
      await press(query, employee, "resume", id);
      expect((await timer(query, employee))!.state).toBe("running");
    });
  });

  it("stopping a timer still works, and so does a task without time", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await begin(query, employee, a.task);
      await wait(query, 10);
      await goPrivate(query, a);
      await addTask(query, employee);
      const { id } = (await timer(query, employee))!;
      expect(await press(query, employee, "stop", id)).toMatchObject({ minutes: 10 });
    });
  });

  it("nor is time without a timer put on a task by that person, while others still can", async () => {
    await start(async (query, a) => {
      const { employee, admin } = a.people;
      await goPrivate(query, a);
      const confirm = `public.untagged_confirm($1, ${clock} - interval '30 minutes', ${clock} - interval '10 minutes', $2)`;
      expect(await refused(query, employee, confirm, [employee.id, a.task])).toBe("private_time");
      // There is no such time, which is another reason.
      expect(await refused(query, admin, confirm, [employee.id, a.task])).toBe("changed");
    });
  });

  it("nor is time typed on the timesheet", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      const [day] = await query<{ day: string }>(
        "select app.my_day((select u from public.users u where u.id = $1))::text as day",
        [employee.id],
      );
      const time = await goPrivate(query, a);
      const typed = "public.timesheet_day_save($1, 30, '')";
      expect(await refused(query, employee, typed, [day!.day])).toBe("private_time");
      // Taking typed time away logs none.
      await asked(query, employee, "public.timesheet_day_save($1, null, '')", [day!.day]);
      await comeBack(query, time);
      await asked(query, employee, typed, [day!.day]);
    });
  });
});

describe("a timer that runs when Private time begins", () => {
  it("doesn't count Private time, and goes on by itself after it", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await begin(query, employee, a.task);
      const { id } = (await timer(query, employee))!;
      await wait(query, 20);
      const time = await goPrivate(query, a);
      await wait(query, 1);
      await job(query);
      expect((await timer(query, employee))!).toMatchObject({ state: "private", seconds: 20 * 60 });
      await wait(query, 9);
      await job(query);
      await comeBack(query, time);
      await wait(query, 1);
      await job(query);
      expect((await timer(query, employee))!.state).toBe("running");
      await wait(query, 14);
      expect(await pieces(query, id)).toBe("work 20, private 10, work 15");
      expect(await press(query, employee, "stop", id)).toMatchObject({ minutes: 35 });
    });
  });

  it("leaves it out as well when the device tells of it late, or when it was over within a minute's look", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await begin(query, employee, a.task);
      const { id } = (await timer(query, employee))!;
      await wait(query, 40);
      const time = await goPrivate(query, a, 30);
      await query(`update public.private_time set ended_at = started_at + interval '10 minutes' where id = $1`, [time]);
      await job(query);
      expect(await pieces(query, id)).toBe("work 10, private 10, work 20");
    });
  });

  it("holds whatever the task says about idle time, and beside idle time", async () => {
    await start(async (query, a) => {
      const { employee, admin } = a.people;
      await asked(query, admin, "public.idle_pause_save('task', $1, 'on')", [a.task]);
      await begin(query, employee, a.task);
      const { id } = (await timer(query, employee))!;
      await wait(query, 30);
      for (let ago = 30; ago > 20; ago--) await minute(query, a, "active", ago);
      for (let ago = 20; ago > 10; ago--) await minute(query, a, "idle", ago);
      const time = await goPrivate(query, a, 10);
      for (let ago = 10; ago > 0; ago--) await minute(query, a, "private", ago);
      await job(query);
      expect(await pieces(query, id)).toBe("work 10, idle 10, private 10");
      await comeBack(query, time);
      await asked(query, admin, "public.idle_pause_save('task', $1, 'off')", [a.task]);
      await wait(query, 5);
      await job(query);
      expect(await pieces(query, id)).toBe("work 10, idle 10, private 10, work 5");
    });
  });

  it("stays paused when the person paused it", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await begin(query, employee, a.task);
      const { id } = (await timer(query, employee))!;
      await wait(query, 10);
      await press(query, employee, "pause", id);
      const time = await goPrivate(query, a);
      await wait(query, 10);
      await job(query);
      await comeBack(query, time);
      await wait(query, 10);
      await job(query);
      expect(await pieces(query, id)).toBe("work 10, paused 20");
    });
  });

  it("stays out of it while the device is switched off, until the person says that they work", async () => {
    await start(async (query, a) => {
      const { employee, admin } = a.people;
      // They are at a customer's, with their phone.
      await asked(query, admin, "public.idle_pause_save('task', $1, 'off')", [a.task]);
      await begin(query, employee, a.task);
      const { id } = (await timer(query, employee))!;
      await wait(query, 10);
      const time = await goPrivate(query, a);
      await wait(query, 10);
      await inContact(query, a, "10 minutes");
      await job(query);
      expect(await pieces(query, id)).toBe("work 10, private 10");
      await press(query, employee, "resume", id);
      await wait(query, 30);
      await job(query);
      expect(await pieces(query, id)).toBe("work 10, private 10, work 30");
      // The device is on again, and still in Private time. What they timed meanwhile stays.
      await inContact(query, a);
      await job(query);
      await wait(query, 5);
      await job(query);
      expect(await pieces(query, id)).toBe("work 10, private 10, work 30, private 5");
      await comeBack(query, time);
      await wait(query, 5);
      await job(query);
      expect(await pieces(query, id)).toBe("work 10, private 10, work 30, private 5, work 5");
    });
  });

  it("keeps what they timed while the device was off, however often they pause and go on", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await begin(query, employee, a.task);
      const { id } = (await timer(query, employee))!;
      await wait(query, 10);
      await goPrivate(query, a);
      await wait(query, 10);
      await inContact(query, a, "10 minutes");
      await job(query);
      await press(query, employee, "resume", id);
      await wait(query, 60);
      await job(query);
      await press(query, employee, "pause", id);
      await wait(query, 5);
      await press(query, employee, "resume", id);
      await wait(query, 1);
      await job(query);
      expect(await pieces(query, id)).toBe("work 10, private 10, work 60, paused 5, work 1");
    });
  });

  it("keeps it too when the device was back for a while and they went on a second time", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await begin(query, employee, a.task);
      const { id } = (await timer(query, employee))!;
      await wait(query, 10);
      const time = await goPrivate(query, a);
      await wait(query, 10);
      await inContact(query, a, "10 minutes");
      await job(query);
      await press(query, employee, "resume", id);
      await wait(query, 60);
      await job(query);
      await inContact(query, a);
      await job(query);
      await wait(query, 5);
      await inContact(query, a, "10 minutes");
      await job(query);
      await press(query, employee, "resume", id);
      await wait(query, 1);
      await job(query);
      const sofar = "work 10, private 10, work 60, private 5, work";
      expect(await pieces(query, id)).toBe(`${sofar} 1`);
      await comeBack(query, time);
      await wait(query, 9);
      await job(query);
      expect(await pieces(query, id)).toBe(`${sofar} 10`);
    });
  });

  it("keeps what was timed since a Start in the middle of it, after a pause as well", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      const time = await goPrivate(query, a);
      await inContact(query, a, "10 minutes");
      await wait(query, 10);
      await begin(query, employee, a.task);
      const { id } = (await timer(query, employee))!;
      await wait(query, 60);
      await job(query);
      await press(query, employee, "pause", id);
      await wait(query, 5);
      await press(query, employee, "resume", id);
      await wait(query, 30);
      await comeBack(query, time);
      await job(query);
      expect(await pieces(query, id)).toBe("work 60, paused 5, work 30");
    });
  });

  it("isn't held by one device's old Private time once that of another device is over", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await forSeveral(query, a);
      await account(query, a, a.devices.stores, "employee", employee);
      await begin(query, employee, a.task);
      const { id } = (await timer(query, employee))!;
      await wait(query, 10);
      await goPrivate(query, a);
      await wait(query, 10);
      await inContact(query, a, "10 minutes");
      await job(query);
      await press(query, employee, "resume", id);
      await wait(query, 10);
      await inContact(query, a, "0 seconds", a.devices.stores);
      const other = await goPrivate(query, a, 0, a.devices.stores);
      await wait(query, 4);
      await job(query);
      await wait(query, 1);
      await comeBack(query, other);
      await wait(query, 60);
      await job(query);
      expect(await pieces(query, id)).toBe("work 10, private 10, work 10, private 5, work 60");
    });
  });

  it("is put right after Stop too, when the device tells of it late, and only where nobody corrected it", async () => {
    await start(async (query, a) => {
      const { employee, admin } = a.people;
      const ids: string[] = [];
      for (let one = 0; one < 2; one++) {
        await begin(query, employee, a.task);
        ids.push((await timer(query, employee))!.id);
        await wait(query, 60);
        await press(query, employee, "stop", ids[one]!);
      }
      await query("update public.timer_entries set edited_by = $2, edit_reason = 'Checked' where id = $1", [
        ids[1],
        admin.id,
      ]);
      // The device was without internet for hours.
      await wait(query, 180);
      const time = await goPrivate(query, a, 290);
      await job(query);
      expect(await pieces(query, ids[0]!)).toBe("work 10, private 50");
      await query("update public.private_time set ended_at = started_at + interval '20 minutes' where id = $1", [time]);
      await job(query);
      expect(await pieces(query, ids[0]!)).toBe("work 10, private 20, work 30");
      expect(await pieces(query, ids[1]!)).toBe("work 60");
    });
  });

  it("is only called private while a page says that Private time is on", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await begin(query, employee, a.task);
      await wait(query, 10);
      const time = await goPrivate(query, a);
      await job(query);
      expect((await timer(query, employee))!.state).toBe("private");
      await inContact(query, a, "10 minutes");
      expect((await timer(query, employee))!.state).toBe("paused");
      await inContact(query, a);
      await comeBack(query, time);
      expect((await timer(query, employee))!.state).toBe("paused");
    });
  });

  it("is read as Private time only by the person and by those who may see monitoring", async () => {
    await start(async (query, a) => {
      const { employee, admin } = a.people;
      await begin(query, employee, a.task);
      const { id } = (await timer(query, employee))!;
      await wait(query, 10);
      await goPrivate(query, a);
      await wait(query, 10);
      await job(query);
      const kinds = (person: Person) =>
        as(query, person.signIn, () =>
          query("select kind from public.timer_segments where timer_entry_id = $1 order by from_at", [id]),
        );
      const both = [{ kind: "work" }, { kind: "private" }];
      expect(await kinds(employee)).toEqual(both);
      expect(await kinds(admin)).toEqual(both);
      await query(
        `delete from public.role_permissions where permission = 'monitoring.view'
         and role_id = (select role_id from public.users where id = $1)`,
        [admin.id],
      );
      expect(await kinds(admin)).toEqual([{ kind: "work" }]);
    });
  });

  it("ends when Private time was left on for as long as the safety stop", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await begin(query, employee, a.task);
      const { id } = (await timer(query, employee))!;
      await wait(query, 30);
      await goPrivate(query, a);
      await wait(query, 11 * 60);
      await job(query);
      expect(await query("select state, stop_reason from public.timer_entries where id = $1", [id])).toEqual([
        { state: "stopped", stop_reason: "safety" },
      ]);
      expect(await pieces(query, id)).toBe("work 30, private 600");
    });
  });
});
