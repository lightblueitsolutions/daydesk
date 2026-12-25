import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, type Query, type Row } from "./client";
import { addTask, asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const clock = "(date_trunc('minute', now()) + current_setting('test.minutes')::int * interval '1 minute')";
/** Two customers, with a clock that moves only when a test says so. */
const start: ReturnType<typeof withTwoCustomers> = (work) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await query("select set_config('test.minutes', '0', true)");
    await query(
      `create or replace function app.clock() returns timestamptz language sql stable set search_path = '' as $$ select ${clock} $$`,
    );
    await work(query, a, b);
  });

type Timer = {
  id: string;
  code: string;
  title: string | null;
  project: string | null;
  state: "running" | "paused" | "idle";
  seconds: number;
  pauses: boolean;
};
type Now = { timer: Timer | null; stopped: Row | null; safety_hours: number; tells_idle: boolean };
type Stopped = { code: string; minutes: number };

const begin = (query: Query, person: Person, task: string) =>
  asked<{ did: string; code: string; stopped: string | null }>(query, person, "public.timer_start($1)", [task]);
const now = (query: Query, person: Person) => asked<Now>(query, person, "public.my_timer()");
const press = (query: Query, person: Person, what: "pause" | "resume" | "stop", timer: string) =>
  asked<Stopped>(query, person, `public.timer_${what}($1)`, [timer]);
const job = (query: Query) => query("select app.job_work_timers()");

/** Time goes by. */
const wait = (query: Query, _: Customer, minutes: number) =>
  query("select set_config('test.minutes', (current_setting('test.minutes')::int + $1::int)::text, true)", [minutes]);

/** What the employee's device sent about some minutes: the first one began so many minutes ago. "a" active, "i" idle,
 * "p" private, "l" locked, "." nothing. */
async function sent(query: Query, a: Customer, ago: number, minutes: string) {
  await query(
    `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state, keys, created_at)
     select $1, $2, $3, $4, $5, ${clock} + (place - 1 - $6::int) * interval '1 minute',
       case mark when 'a' then 'active' when 'i' then 'idle' when 'p' then 'private' else 'locked' end,
       case mark when 'a' then 20 else 0 end, ${clock}
     from regexp_split_to_table($7, '') with ordinality one (mark, place) where mark <> '.'`,
    [a.id, a.devices.employee, a.people.employee.id, a.locations.head, a.areas.stores, ago, minutes],
  );
  await query("update public.devices set last_seen_at = now() where id = $1", [a.devices.employee]);
}
const usesDevice = (query: Query, a: Customer) =>
  query("update public.devices set last_seen_at = now() where id = $1", [a.devices.employee]);

const entries = (query: Query, person: Person) =>
  query(
    `select e.id, t.code, e.state, e.stop_reason, extract(epoch from e.ended_at - e.started_at)::int / 60 as lasted
     from public.timer_entries e join public.tasks t on t.id = e.task_id
     where e.person_id = $1 and e.started_at > now() - interval '8 days' order by e.started_at, e.created_at`,
    [person.id],
  );
/** What a timer's time was: "work 20, paused 10, work 15". */
const pieces = async (query: Query, timer: string) =>
  (
    await query<{ kind: string; minutes: number }>(
      `select kind, round(extract(epoch from coalesce(to_at, ${clock}) - from_at) / 60)::int as minutes
       from public.timer_segments where timer_entry_id = $1 order by from_at`,
      [timer],
    )
  )
    .map(({ kind, minutes }) => `${kind} ${minutes}`)
    .join(", ");
const minutesOf = (timer: Timer | null) => timer && Math.round(timer.seconds / 60);
const audited = async (query: Query, customer: Customer) =>
  (
    await query<{ action: string }>(
      "select action from public.audit_log where entity_id = $1 and action like 'Task time%' order by created_at, cmin::text::bigint",
      [customer.id],
    )
  ).map(({ action }) => action);

describe("one timer at a time", () => {
  it("starts on a task, which is then in progress, and starting another one stops the first", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      expect(await now(query, employee)).toMatchObject({ timer: null, stopped: null, safety_hours: 10 });
      expect(await begin(query, employee, a.task)).toEqual({ did: "started", code: "P001-TSK-001", stopped: null });
      expect((await query("select status from public.tasks where id = $1", [a.task]))[0]!.status).toBe("in_progress");
      const first = (await now(query, employee)).timer!;
      expect(first).toMatchObject({
        code: "P001-TSK-001",
        title: "Count the boxes",
        project: "P001 work",
        state: "running",
      });
      expect(first.seconds).toBe(0);

      const other = await addTask(query, employee);
      await wait(query, a, 12);
      expect(await begin(query, employee, other.id)).toEqual({
        did: "started",
        code: other.code,
        stopped: "P001-TSK-001",
      });
      expect(await entries(query, employee)).toMatchObject([
        { code: "P001-TSK-001", state: "stopped", stop_reason: "other_task", lasted: 12 },
        { code: other.code, state: "running", stop_reason: null },
      ]);
      expect((await now(query, employee)).timer).toMatchObject({ code: other.code, project: null });
      expect(await audited(query, a)).toEqual(["Task timer started", "Task timer stopped", "Task timer started"]);
    });
  });

  it("goes on when the same task is started again, and starting a paused one resumes it", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await begin(query, employee, a.task);
      expect(await begin(query, employee, a.task)).toMatchObject({ did: "running", stopped: null });
      await press(query, employee, "pause", (await now(query, employee)).timer!.id);
      expect(await begin(query, employee, a.task)).toMatchObject({ did: "resumed", stopped: null });
      expect(await entries(query, employee)).toHaveLength(1);
      expect((await now(query, employee)).timer!.state).toBe("running");
    });
  });

  it("20 minutes running, 10 paused and 15 running are 35", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 20);
      await press(query, employee, "pause", id);
      await wait(query, a, 10);
      const paused = (await now(query, employee)).timer;
      expect([paused!.state, minutesOf(paused)]).toEqual(["paused", 20]);
      // Pressing it twice changes nothing.
      await press(query, employee, "pause", id);
      await press(query, employee, "resume", id);
      await press(query, employee, "resume", id);
      await wait(query, a, 15);
      expect(minutesOf((await now(query, employee)).timer)).toBe(35);
      expect(await press(query, employee, "stop", id)).toEqual({ code: "P001-TSK-001", minutes: 35 });
      expect(await pieces(query, id)).toBe("work 20, paused 10, work 15");
      expect((await now(query, employee)).timer).toBeNull();
      expect(await entries(query, employee)).toMatchObject([{ state: "stopped", stop_reason: "person", lasted: 45 }]);
      expect(await audited(query, a)).toEqual([
        "Task timer started",
        "Task timer paused",
        "Task timer resumed",
        "Task timer stopped",
      ]);
      // A page that was still open in another tab.
      expect(await refused(query, employee, "public.timer_pause($1)", [id])).toBe("not_running");
      expect(await refused(query, employee, "public.timer_stop($1)", [id])).toBe("not_running");
    });
  });

  it("is started by whoever has the task or may change it, and only on open tasks", async () => {
    await start(async (query, a, b) => {
      const { lead, employee, outsider, auditor, admin } = a.people;
      const start = "public.timer_start($1)";
      expect(await refused(query, outsider, start, [a.task])).toBe("not_found");
      expect(await refused(query, b.people.employee, start, [a.task])).toBe("not_found");
      expect(await refused(query, employee, start, [randomUUID()])).toBe("not_found");
      await query("insert into public.task_watchers (entity_id, task_id, person_id) values ($1, $2, $3)", [
        a.id,
        a.task,
        auditor.id,
      ]);
      expect(await refused(query, auditor, start, [a.task])).toMatch(/not_yours|not_found/);
      expect((await begin(query, lead, a.task)).did).toBe("started");
      expect((await begin(query, admin, a.task)).did).toBe("started");

      const finished = await addTask(query, employee);
      await asked(query, employee, "public.task_move($1, 'done')", [finished.id]);
      expect(await refused(query, employee, start, [finished.id])).toBe("not_open");
      const archived = await addTask(query, employee);
      await asked(query, employee, "public.task_archive($1, true)", [archived.id]);
      expect(await refused(query, employee, start, [archived.id])).toBe("not_open");
      await asked(query, admin, "public.project_archive($1, true)", [a.projects.desk]);
      expect(await refused(query, employee, start, [a.task])).toBe("not_open");
    });
  });

  it("belongs to one person: nobody else pauses, resumes or stops it", async () => {
    await start(async (query, a, b) => {
      await begin(query, a.people.employee, a.task);
      const { id } = (await now(query, a.people.employee)).timer!;
      for (const person of [a.people.owner, a.people.lead, b.people.owner])
        for (const what of ["pause", "resume", "stop", "seen"])
          expect(await refused(query, person, `public.timer_${what}($1)`, [id])).toBe("not_found");
      expect((await now(query, a.people.lead)).timer).toBeNull();
    });
  });

  it("stops when the task is done or archived, whoever did that, and when its project is archived", async () => {
    await start(async (query, a) => {
      const { employee, lead, admin } = a.people;
      const last = async () => (await entries(query, employee)).at(-1);
      await begin(query, employee, a.task);
      await wait(query, a, 5);
      await asked(query, lead, "public.task_move($1, 'done')", [a.task]);
      expect(await last()).toMatchObject({ state: "stopped", stop_reason: "person", lasted: 5 });
      await asked(query, employee, "public.task_move($1, 'in_progress')", [a.task]);
      await begin(query, employee, a.task);
      await asked(query, employee, "public.task_move($1, 'in_review')", [a.task]);
      expect(await last()).toMatchObject({ state: "running" });
      await asked(query, lead, "public.task_archive($1, true)", [a.task]);
      expect(await last()).toMatchObject({ state: "stopped" });
      await asked(query, lead, "public.task_archive($1, false)", [a.task]);
      await begin(query, employee, a.task);
      await asked(query, admin, "public.project_archive($1, true)", [a.projects.desk]);
      expect(await last()).toMatchObject({ state: "stopped" });
    });
  });

  it("stops when the person is deactivated, or loses their Work login", async () => {
    await start(async (query, a) => {
      const { employee, lead, owner } = a.people;
      await begin(query, employee, a.task);
      await wait(query, a, 7);
      await asked(query, owner, "public.user_deactivate($1)", [employee.id]);
      expect(await entries(query, employee)).toMatchObject([
        { state: "stopped", stop_reason: "deactivated", lasted: 7 },
      ]);
      await begin(query, lead, a.task);
      await query("update public.users set has_work_login = false where id = $1", [lead.id]);
      expect(await entries(query, lead)).toMatchObject([{ state: "stopped", stop_reason: "deactivated" }]);
    });
  });
});

describe("the safety stop", () => {
  it("ends a timer after 10 hours, to the minute, and tells the person until they have seen it", async () => {
    await start(async (query, a) => {
      const { employee, lead } = a.people;
      await query("update public.entities set timer_idle_pause = false where id = $1", [a.id]);
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 599);
      await job(query);
      expect((await now(query, employee)).timer!.state).toBe("running");
      // Whoever looks before the job has come sees 10 hours too, and not more.
      await wait(query, a, 21);
      expect((await now(query, employee)).timer!.seconds).toBe(36_000);
      await job(query);
      expect(await entries(query, employee)).toMatchObject([{ state: "stopped", stop_reason: "safety", lasted: 600 }]);
      const after = await now(query, employee);
      expect(after.timer).toBeNull();
      expect(after.stopped).toEqual({ id, code: "P001-TSK-001", hours: 10 });
      expect(await audited(query, a)).toEqual(["Task timer started", "Task timer stopped automatically"]);
      expect((await now(query, lead)).stopped).toBeNull();
      await asked(query, employee, "public.timer_seen($1)", [id]);
      expect((await now(query, employee)).stopped).toBeNull();
    });
  });

  it("ends one whose person may not open Work any more, because of their role", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await begin(query, employee, a.task);
      await query(
        `delete from public.role_permissions where permission = 'work.view'
         and role_id = (select role_id from public.users where id = $1)`,
        [employee.id],
      );
      await wait(query, a, 5);
      await job(query);
      expect(await entries(query, employee)).toMatchObject([
        { state: "stopped", stop_reason: "deactivated", lasted: 5 },
      ]);
    });
  });

  it("counts running time only, with the limit of the company", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await query("update public.entities set timer_idle_pause = false, timer_safety_hours = 2 where id = $1", [a.id]);
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 60);
      await press(query, employee, "pause", id);
      await wait(query, a, 600);
      await job(query);
      expect((await now(query, employee)).timer).toMatchObject({ state: "paused" });
      await press(query, employee, "resume", id);
      await wait(query, a, 90);
      // The person comes before the job does, and stops it: it had ended by itself.
      expect(await press(query, employee, "stop", id)).toEqual({ code: "P001-TSK-001", minutes: 120 });
      expect(await pieces(query, id)).toBe("work 60, paused 600, work 60");
      expect((await now(query, employee)).stopped).toMatchObject({ id, hours: 2 });
    });
  });

  it("also ends one that was idle all night, so that it doesn't go on the next morning", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await usesDevice(query, a);
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 30);
      await sent(query, a, 30, "a".repeat(30));
      await job(query);
      await wait(query, a, 599);
      await job(query);
      expect((await now(query, employee)).timer).toMatchObject({ state: "idle" });
      await wait(query, a, 60);
      await job(query);
      expect((await now(query, employee)).timer).toBeNull();
      expect(await pieces(query, id)).toBe("work 30, idle 600");
    });
  });
});

describe("a device that is idle", () => {
  it("pauses the timer from the first idle minute, and it goes on when the person is back", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await usesDevice(query, a);
      await begin(query, employee, a.task);
      const { id, pauses } = (await now(query, employee)).timer!;
      expect(pauses).toBe(true);
      await wait(query, a, 30);
      await sent(query, a, 30, "a".repeat(10) + "i".repeat(20));
      await job(query);
      expect(await query("select state from public.timer_entries where id = $1", [id])).toEqual([{ state: "paused" }]);
      const idle = (await now(query, employee)).timer;
      expect([idle!.state, minutesOf(idle)]).toEqual(["idle", 10]);
      await wait(query, a, 10);
      await sent(query, a, 10, "llllaaaaaa");
      await job(query);
      expect((await now(query, employee)).timer!.state).toBe("running");
      expect(await pieces(query, id)).toBe("work 10, idle 24, work 6");
      // Doing it again changes nothing.
      await job(query);
      expect(await pieces(query, id)).toBe("work 10, idle 24, work 6");
      expect(await press(query, employee, "stop", id)).toMatchObject({ minutes: 16 });
    });
  });

  it("doesn't pause it when the company, the project or the task says so, the nearest one first", async () => {
    await start(async (query, a) => {
      const { employee, lead, admin } = a.people;
      const save = "public.idle_pause_save($1, $2, $3)";
      await usesDevice(query, a);
      const pauses = async () => (await now(query, employee)).timer!.pauses;
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await query("update public.entities set timer_idle_pause = false where id = $1", [a.id]);
      expect(await pauses()).toBe(false);
      await asked(query, lead, save, ["project", a.projects.desk, "on"]);
      expect(await pauses()).toBe(true);
      await asked(query, employee, save, ["task", a.task, "off"]);
      expect(await pauses()).toBe(false);
      await wait(query, a, 60);
      await sent(query, a, 60, "i".repeat(60));
      await job(query);
      expect(await pieces(query, id)).toBe("work 60");
      // From now on it does, but the call before stays what it was.
      await asked(query, employee, save, ["task", a.task, "inherit"]);
      await job(query);
      await wait(query, a, 20);
      await sent(query, a, 20, "i".repeat(20));
      await job(query);
      expect(await pieces(query, id)).toBe("work 60, idle 20");
      // And back: it runs again at once.
      await asked(query, employee, save, ["task", a.task, "off"]);
      await job(query);
      expect((await now(query, employee)).timer!.state).toBe("running");
      expect(await audited(query, a)).toEqual(["Task timer started", ...Array(4).fill("Task timer choice changed")]);

      expect(await refused(query, employee, save, ["project", a.projects.desk, "off"])).toBe("not_yours");
      expect(await refused(query, a.people.outsider, save, ["task", a.task, "off"])).toBe("not_found");
      expect(await refused(query, a.people.outsider, save, ["project", a.projects.desk, "off"])).toBe("not_found");
      expect(await refused(query, admin, save, ["task", a.task, "maybe"])).toBe("invalid: choice");
      expect(await refused(query, admin, save, ["area", a.areas.sales, "on"])).toBe("invalid: kind");
    });
  });

  it("is also one that was switched off", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await usesDevice(query, a);
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 24);
      await sent(query, a, 24, "a".repeat(12));
      await job(query);
      // It sends its minutes every 5 minutes, so 12 without any can still come.
      expect(await pieces(query, id)).toBe("work 24");
      await wait(query, a, 6);
      await job(query);
      expect(await pieces(query, id)).toBe("work 12, idle 18");
    });
  });

  it("isn't one whose internet was gone: its minutes count when they come", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await usesDevice(query, a);
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 120);
      await job(query);
      expect(await pieces(query, id)).toBe("idle 120");
      await sent(query, a, 120, "a".repeat(120));
      await job(query);
      expect(await pieces(query, id)).toBe("work 120");
    });
  });

  it("believes the person who presses Start or Resume, whatever the device said before", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await sent(query, a, 10, "i".repeat(10));
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 3);
      await job(query);
      expect((await now(query, employee)).timer!.state).toBe("running");
      await wait(query, a, 12);
      await job(query);
      expect((await now(query, employee)).timer!.state).toBe("idle");
      await press(query, employee, "resume", id);
      await wait(query, a, 14);
      await job(query);
      expect(await pieces(query, id)).toBe("idle 15, work 14");
      await wait(query, a, 1);
      await job(query);
      expect(await pieces(query, id)).toBe("idle 30");
    });
  });

  it("gives back what was worked while the internet was gone, also when the person pressed Resume meanwhile", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await usesDevice(query, a);
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 30);
      await sent(query, a, 30, "a".repeat(30));
      await wait(query, a, 16);
      await job(query);
      expect(await pieces(query, id)).toBe("work 30, idle 16");
      await press(query, employee, "resume", id);
      await wait(query, a, 4);
      await job(query);
      expect(await pieces(query, id)).toBe("work 30, idle 16, work 4");
      await sent(query, a, 20, "a".repeat(20));
      await job(query);
      expect(await pieces(query, id)).toBe("work 50");
    });
  });

  it("begins with the first idle minute, also when the internet went right after it", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await usesDevice(query, a);
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 30);
      await sent(query, a, 30, "a".repeat(30));
      await job(query);
      await wait(query, a, 61);
      await sent(query, a, 61, "i".repeat(61));
      // The site now knows that the last three of those minutes were idle too.
      await query("update public.activity_minutes set state = 'idle' where person_id = $1 and minute_at >= $2", [
        employee.id,
        (await query("select " + clock + " - interval '64 minutes' as at"))[0]!.at,
      ]);
      await job(query);
      expect(await pieces(query, id)).toBe("work 27, idle 64");
    });
  });

  it("isn't the last minutes before Stop, when the device is switched off right after it", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await usesDevice(query, a);
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 30);
      await sent(query, a, 30, "a".repeat(30));
      await wait(query, a, 6);
      await press(query, employee, "stop", id);
      await wait(query, a, 20);
      await job(query);
      expect(await pieces(query, id)).toBe("work 36");
    });
  });

  it("isn't one in Private time, over a short gap, or for someone without a device", async () => {
    await start(async (query, a) => {
      const { employee, lead } = a.people;
      await usesDevice(query, a);
      await begin(query, employee, a.task);
      await begin(query, lead, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 40);
      await sent(query, a, 40, "aaaaapppppppppppaaaaa....aaaaaaaaaaaaaaa");
      await job(query);
      expect(await pieces(query, id)).toBe("work 40");
      expect(await pieces(query, (await now(query, lead)).timer!.id)).toBe("work 40");
    });
  });

  it("doesn't touch what the person paused, and still counts just after they stopped", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await usesDevice(query, a);
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 10);
      await sent(query, a, 10, "a".repeat(10));
      await press(query, employee, "pause", id);
      await wait(query, a, 10);
      await sent(query, a, 10, "i".repeat(10));
      await press(query, employee, "resume", id);
      await wait(query, a, 12);
      // They stop it on their phone. What the device knew comes a little later.
      await press(query, employee, "stop", id);
      expect(await pieces(query, id)).toBe("work 10, paused 10, work 12");
      await sent(query, a, 12, "aa" + "i".repeat(10));
      await job(query);
      expect(await pieces(query, id)).toBe("work 10, paused 10, work 2, idle 10");
      expect(await entries(query, employee)).toMatchObject([{ state: "stopped", stop_reason: "person", lasted: 32 }]);
    });
  });
});

describe("the time of a day", () => {
  it("splits a timer that crosses midnight between both days", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      const id = randomUUID();
      await query(
        `insert into public.timer_entries (id, entity_id, task_id, person_id, started_at, ended_at, state, stop_reason)
         values ($1, $2, $3, $4, '2026-11-10 23:10+05:30', '2026-11-11 01:00+05:30', 'stopped', 'person')`,
        [id, a.id, a.task, employee.id],
      );
      await query(
        `insert into public.timer_segments (entity_id, timer_entry_id, from_at, to_at, kind) values
           ($1, $2, '2026-11-10 23:10+05:30', '2026-11-10 23:40+05:30', 'work'),
           ($1, $2, '2026-11-10 23:40+05:30', '2026-11-10 23:50+05:30', 'paused'),
           ($1, $2, '2026-11-10 23:50+05:30', '2026-11-11 01:00+05:30', 'work')`,
        [a.id, id],
      );
      const day = async (on: string) =>
        (await query("select from_at, to_at, minutes from app.task_time_on($1, $2)", [employee.id, on])).map((one) => [
          (one.from_at as Date).toISOString().slice(11, 16),
          (one.to_at as Date).toISOString().slice(11, 16),
          one.minutes,
        ]);
      // 18:30 in London's winter time is midnight in India.
      expect(await day("2026-11-10")).toEqual([["17:40", "18:30", 40]]);
      expect(await day("2026-11-11")).toEqual([["18:30", "19:30", 60]]);
      expect(await day("2026-11-12")).toEqual([]);
    });
  });

  it("splits one that still runs", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await query("update public.entities set timer_idle_pause = false where id = $1", [a.id]);
      const [{ late }] = (await query(
        `select ceil(extract(epoch from (date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '1 day 23 hours')
           - now() at time zone 'Asia/Kolkata') / 60)::int as late`,
      )) as [{ late: number }];
      await wait(query, a, late);
      await begin(query, employee, a.task);
      await wait(query, a, 90);
      const days = await query<{ minutes: number; is_open: boolean }>(
        `select d.minutes, d.is_open from generate_series(1, 2) n,
           app.task_time_on($1, (${clock} at time zone 'Asia/Kolkata')::date - 2 + n) d where d.task_id = $2 order by n, d.from_at`,
        [employee.id, a.task],
      );
      expect(days.slice(-2)).toEqual([
        { minutes: expect.closeTo(60, -0.5) as number, is_open: false },
        { minutes: expect.closeTo(30, -0.5) as number, is_open: true },
      ]);
      expect(days.slice(-2).reduce((sum, day) => sum + day.minutes, 0)).toBe(90);
    });
  });

  it("is on My Work, with what was logged on each task and where a timer runs", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      type Mine = { tells_idle: boolean; time_today: Row[]; tasks: Row[] };
      const mine = () => asked<Mine>(query, employee, "public.my_work('open')");
      await query("delete from public.timer_segments where entity_id = $1", [a.id]);
      await query("delete from public.timer_entries where entity_id = $1", [a.id]);
      expect(await mine()).toMatchObject({ time_today: [], tasks: [{ logged_min: 0, may_start: true }] });
      await begin(query, employee, a.task);
      const { time_today, tasks } = await mine();
      expect(time_today).toMatchObject([{ code: "P001-TSK-001", ended_at: null, minutes: 0 }]);
      expect(tasks).toMatchObject([{ code: "P001-TSK-001", logged_min: 0 }]);
    });
  });
});

describe("correcting time", () => {
  const edit = "public.timer_edit($1, $2, $3)";
  const why = "Render ran overnight, confirmed by phone";
  const stoppedOne = async (query: Query, a: Customer, minutes: number) => {
    const { employee } = a.people;
    await query("update public.entities set timer_idle_pause = false where id = $1", [a.id]);
    await begin(query, employee, a.task);
    const { id } = (await now(query, employee)).timer!;
    await wait(query, a, minutes);
    await job(query);
    return id;
  };

  it("needs a reason, is done by whoever decides about timesheets, and is written down", async () => {
    await start(async (query, a, b) => {
      const { lead, employee, outsider, manager, auditor } = a.people;
      const id = await stoppedOne(query, a, 720);
      expect(await refused(query, lead, edit, [id, 660, "  "])).toBe("invalid: reason");
      expect(await refused(query, lead, edit, [id, -1, why])).toBe("invalid: minutes");
      expect(await refused(query, employee, edit, [id, 660, why])).toBe("not_yours");
      expect(await refused(query, auditor, edit, [id, 660, why])).toMatch(/not_yours|not_found/);
      expect(await refused(query, outsider, edit, [id, 660, why])).toBe("not_found");
      expect(await refused(query, b.people.owner, edit, [id, 660, why])).toBe("not_found");
      await query("delete from public.scope_items where entity_id = $1", [a.id]);
      await query("delete from public.team_members where user_id = $1", [lead.id]);
      expect(await refused(query, manager, edit, [id, 660, why])).toBe("not_found");

      await asked(query, lead, edit, [id, 660, why]);
      expect(await pieces(query, id)).toBe("work 660");
      expect(await entries(query, employee)).toMatchObject([{ state: "stopped", stop_reason: "safety", lasted: 660 }]);
      expect(
        (
          await query(
            "select before_after, detail from public.audit_log where entity_id = $1 and action = 'Task time corrected'",
            [a.id],
          )
        )[0],
      ).toEqual({
        before_after: { before: { minutes: 600 }, after: { minutes: 660, reason: why } },
        detail: "P001-TSK-001 Count the boxes, employee Test",
      });
      // What a person did after that stays: no job touches a corrected time.
      await job(query);
      expect(await pieces(query, id)).toBe("work 660");
    });
  });

  it("makes it shorter from the end, and leaves the pauses in it", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      await query("update public.entities set timer_idle_pause = false where id = $1", [a.id]);
      await begin(query, employee, a.task);
      const { id } = (await now(query, employee)).timer!;
      await wait(query, a, 30);
      await press(query, employee, "pause", id);
      expect(await refused(query, lead, edit, [id, 10, why])).toBe("still_open");
      await wait(query, a, 10);
      await press(query, employee, "resume", id);
      await wait(query, a, 30);
      await press(query, employee, "stop", id);
      await asked(query, lead, edit, [id, 45, why]);
      expect(await pieces(query, id)).toBe("work 30, paused 10, work 15");
      await asked(query, lead, edit, [id, 20, why]);
      expect(await pieces(query, id)).toBe("work 20");
      await asked(query, lead, edit, [id, 0, why]);
      expect(await pieces(query, id)).toBe("");
      await asked(query, lead, edit, [id, 5, why]);
      expect(await pieces(query, id)).toBe("work 5");
    });
  });

  it("can't reach into the future or into the person's next timer", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      const id = await stoppedOne(query, a, 610);
      expect(await refused(query, lead, edit, [id, 660, why])).toBe("in_future");
      const other = await addTask(query, employee);
      await begin(query, employee, other.id);
      await wait(query, a, 60);
      expect(await refused(query, lead, edit, [id, 615, why])).toBe("overlaps");
      await asked(query, lead, edit, [id, 605, why]);
      expect(await pieces(query, id)).toBe("work 605");
    });
  });

  it("isn't open to the person themselves", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      await begin(query, owner, a.task);
      const { id } = (await now(query, owner)).timer!;
      await press(query, owner, "stop", id);
      expect(await refused(query, owner, edit, [id, 60, why])).toBe("own_time");
    });
  });
});

describe("who reads the time of others", () => {
  type Page = {
    logged_min: number | null;
    time: { entries: Row[]; may_edit: boolean; stopped: Row | null };
    may_start: boolean;
  };
  const page = (query: Query, person: Person) => asked<Page>(query, person, "public.task_page('P001-TSK-001')");

  it("is whoever sees those people, and everyone reads their own", async () => {
    await start(async (query, a) => {
      const { lead, employee, outsider, admin } = a.people;
      await query("delete from public.timer_segments where entity_id = $1", [a.id]);
      await query("delete from public.timer_entries where entity_id = $1", [a.id]);
      await query("update public.entities set timer_idle_pause = false where id = $1", [a.id]);
      await begin(query, employee, a.task);
      await begin(query, admin, a.task);
      await wait(query, a, 660);
      await job(query);
      await query("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
        a.id,
        a.teams.desk,
        outsider.id,
      ]);
      const who = async (person: Person) => {
        const { logged_min, time } = await page(query, person);
        return [logged_min, time.entries.map((one) => one.who)];
      };
      expect(await who(employee)).toEqual([600, ["employee Test"]]);
      expect(await who(lead)).toEqual([600, ["employee Test"]]);
      expect(await who(admin)).toEqual([1200, expect.arrayContaining(["employee Test", "admin Test"])]);
      const seen = await as(query, employee.signIn, () =>
        query("select distinct person_id from public.timer_entries where entity_id = $1", [a.id]),
      );
      expect(seen).toEqual([{ person_id: employee.id }]);

      const { time, may_start } = await page(query, lead);
      expect(may_start).toBe(true);
      expect(time.may_edit).toBe(true);
      expect(time.stopped).toMatchObject({ who: "employee Test", hours: 10, is_mine: false, minutes: 600 });
      expect((await page(query, employee)).time).toMatchObject({ may_edit: false, stopped: { is_mine: true } });
      await asked(query, lead, "public.timer_edit($1, 540, 'Went home')", [time.stopped!.id]);
      const corrected = (await page(query, employee)).time;
      expect(corrected.stopped).toBeNull();
      expect(corrected.entries).toMatchObject([
        { minutes: 540, stop_reason: "safety", edited_by: "lead Test", edit_reason: "Went home" },
      ]);
    });
  });

  it("the lists leave out what a person may not read", async () => {
    await start(async (query, a) => {
      const { employee, outsider, lead } = a.people;
      await query("insert into public.task_watchers (entity_id, task_id, person_id) values ($1, $2, $3)", [
        a.id,
        a.task,
        outsider.id,
      ]);
      await query("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
        a.id,
        a.teams.desk,
        outsider.id,
      ]);
      const logged = async (person: Person) =>
        (await asked<{ tasks: Row[] }>(query, person, "public.tasks_page('all')")).tasks.map((one) => [
          one.code,
          one.logged_min,
          one.checks,
          one.checks_done,
        ]);
      expect(await logged(lead)).toEqual([["P001-TSK-001", 60, 1, 0]]);
      expect(await logged(employee)).toEqual([["P001-TSK-001", 60, 1, 0]]);
      for (const line of await logged(outsider)) expect(line[1]).toBeNull();
    });
  });

  it("tells about idle only those who may know of it", async () => {
    await start(async (query, a) => {
      const { employee, lead } = a.people;
      const tells = async (person: Person) => (await now(query, person)).tells_idle;
      await query("update public.users set mode_override = 'interactive' where id = $1", [employee.id]);
      expect([await tells(employee), await tells(lead)]).toEqual([true, true]);
      const told = async (person: Person) =>
        (await asked<{ history: Row[] }>(query, person, "public.task_page('P001-TSK-001')")).history.map(
          (h) => h.field,
        );
      await asked(query, lead, "public.idle_pause_save('task', $1, 'off')", [a.task]);
      expect(await told(employee)).toContain("idle_pause");
      await query("update public.users set mode_override = 'background' where id = $1", [employee.id]);
      expect(await tells(employee)).toBe(false);
      expect(await told(employee)).not.toContain("idle_pause");
      // A device that is idle pauses their timer too. Nothing they get says why.
      await usesDevice(query, a);
      await asked(query, lead, "public.idle_pause_save('task', $1, 'on')", [a.task]);
      await begin(query, employee, a.task);
      await wait(query, a, 20);
      await sent(query, a, 20, "i".repeat(20));
      await job(query);
      const { timer } = await now(query, employee);
      expect(await pieces(query, timer!.id)).toBe("idle 20");
      expect(timer).toMatchObject({ state: "paused", pauses: null });
      for (const page of ["task_page('P001-TSK-001')", "project_page('P001')", "work_menu()", "my_work()"])
        expect(
          JSON.stringify(await asked(query, employee, `public.${page}`)).replace(/"tells_idle":false/g, ""),
        ).not.toMatch(/"idle"|"idle_pause":"|"company_pauses":(true|false)|"pauses":(true|false)/);
      expect(await told(lead)).toContain("idle_pause");
      await query("update public.users set mode_override = 'interactive', is_monitored = false where id = $1", [
        employee.id,
      ]);
      expect(await tells(employee)).toBe(false);
    });
  });
});
