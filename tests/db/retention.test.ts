import { afterAll, describe, expect, it } from "vitest";
import { allow } from "./device-data";
import { asServer, as, call, createPool, refusal, type Query, type Row } from "./client";
import { asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const start = withTwoCustomers(pool);

type Page = { months: Record<string, number>; may_change: boolean };
const page = (query: Query, person: Person) => asked<Page>(query, person, "public.retention_page()");
const keep = (query: Query, person: Person, kind: string, months: number, confirmed = false) =>
  asked(query, person, "public.retention_set($1, $2, $3)", [kind, months, confirmed]);
const no = (query: Query, person: Person, kind: string, months: number | null, confirmed = true) =>
  refused(query, person, "public.retention_set($1, $2, $3)", [kind, months, confirmed]);
const count = async (query: Query, table: string, customer: Customer) =>
  (await query<{ n: number }>(`select count(*)::int as n from ${table} where entity_id = $1`, [customer.id]))[0]!.n;

/** Makes everything of one kind of one customer as old as this. The monthly slices are made for it. */
async function age(query: Query, a: Customer, table: string, moment: string, old: string) {
  await query("select app.make_slices((now() - $1::interval)::date, (now() - $1::interval)::date)", [old]);
  await query(`update public.${table} set ${moment} = now() - $2::interval where entity_id = $1`, [a.id, old]);
}
const night = (query: Query) => query("select app.job_retention()");

type Capture = { kind: string; customer: string; key: Row; paths: string[] };
type Step = { more: boolean; captures: Capture[]; problem?: string | null };
const take = (query: Query, files = true, skip: unknown[] = []) =>
  asServer(query, () => call<Step>(query, "public.expired_take($1, $2)", [files, skip]));
const gone = (query: Query, captures: Capture[]) =>
  asServer(query, () => call(query, "public.expired_gone($1::jsonb)", [JSON.stringify(captures)]));

/** What the site does each minute. Every file can be deleted, except those in `stuck`. Answers the files that went. */
async function clean(query: Query, { stuck = [] as string[], files = true } = {}) {
  const deleted: string[] = [];
  const skip: unknown[] = [];
  for (let step = 0; step < 200; step++) {
    const { more, captures } = await take(query, files, skip);
    if (!more) return deleted;
    const done = captures.filter((one) => !one.paths.some((path) => stuck.includes(path)));
    deleted.push(...done.flatMap((one) => one.paths));
    if (done.length) await gone(query, done);
    skip.push(...captures.filter((one) => !done.includes(one)).map(({ key }) => key.id));
  }
  throw new Error("It never ends");
}

describe("how long things are kept", () => {
  it("starts with the periods of the documents, and only a Super Admin changes them", async () => {
    await start(async (query, a) => {
      const { owner, admin, manager, auditor } = a.people;
      await allow(query, admin, "retention.view");
      expect(await page(query, owner)).toEqual({
        months: { screenshot: 36, recording: 6, activity: 60, page: 12, clipboard: 36, log: 36 },
        may_change: true,
      });
      expect((await page(query, admin)).may_change).toBe(false);
      for (const person of [manager, auditor])
        expect(await refused(query, person, "public.retention_page()")).toBe("forbidden");
      expect(await no(query, admin, "screenshot", 48)).toBe("forbidden");
    });
  });

  it("takes only the periods of the documents, and never one for the audit trail", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      for (const [kind, months] of [
        ["screenshot", 6],
        ["screenshot", 72],
        ["screenshot", 30],
        ["recording", 24],
        ["recording", 3],
        ["log", 0],
      ] as const)
        expect(await no(query, owner, kind, months), `${kind} ${months}`).toBe("invalid: months");
      expect(await no(query, owner, "log", null)).toBe("invalid: months");
      for (const kind of ["audit", "work", ""]) expect(await no(query, owner, kind, 12), kind).toBe("invalid: kind");
      for (const [kind, months] of [
        ["recording", 12],
        ["activity", 12],
        ["page", 60],
      ] as const)
        await keep(query, owner, kind, months, true);
      expect((await page(query, owner)).months).toMatchObject({ recording: 12, activity: 12, page: 60 });
    });
  });

  it("asks for a confirmation before a shorter period, and says how much goes tonight", async () => {
    await start(async (query, a) => {
      const { owner, admin } = a.people;
      await age(query, a, "screenshots", "taken_at", "26 months 3 days");
      const effect = (kind: string, months: number) =>
        asked(query, owner, "public.retention_effect($1, $2)", [kind, months]);
      expect(await effect("screenshot", 12)).toEqual({ months: 14, days: 0 });
      expect(await effect("screenshot", 36)).toEqual({ months: 0, days: 0 });
      await age(query, a, "usb_events", "happened_at", "1 year 12 days 1 hour");
      expect(await effect("log", 12)).toEqual({ months: 0, days: 13 });
      expect(await effect("clipboard", 12)).toEqual({ months: 0, days: 0 });
      expect(await refused(query, admin, "public.retention_effect('screenshot', 12)")).toBe("forbidden");

      expect(await no(query, owner, "screenshot", 12, false)).toBe("not_confirmed");
      expect((await page(query, owner)).months.screenshot).toBe(36);
      await keep(query, owner, "screenshot", 12, true);
      expect((await page(query, owner)).months.screenshot).toBe(12);
    });
  });

  it("is written to the audit trail, once for each change", async () => {
    await start(async (query, a, b) => {
      const { owner } = a.people;
      await keep(query, owner, "screenshot", 12, true);
      await keep(query, owner, "screenshot", 12, true);
      await keep(query, owner, "screenshot", 24);
      const trail = await query(
        "select actor_id, detail, before_after from public.audit_log where entity_id = $1 and action = 'Retention changed' order by created_at, detail",
        [a.id],
      );
      expect(trail).toHaveLength(2);
      expect(trail).toContainEqual({
        actor_id: owner.id,
        detail: "Screenshots and their screen text",
        before_after: { before: { months: 36 }, after: { months: 12 } },
      });
      expect((await page(query, b.people.owner)).months.screenshot).toBe(36);
    });
  });

  it("rules what the pages show, at once", async () => {
    await start(async (query, a, b) => {
      await age(query, a, "recordings", "asked_at", "7 months");
      const { owner } = a.people;
      const clips = async () => (await asked<{ found: number }>(query, owner, "public.recordings_list()")).found;
      const words = () => asked(query, owner, "public.kept_for('recording')");
      expect([await clips(), await words()]).toEqual([0, 6]);
      await keep(query, owner, "recording", 12);
      expect([await clips(), await words()]).toEqual([1, 12]);
      expect(await asked(query, b.people.owner, "public.kept_for('recording')")).toBe(6);
      expect(await refused(query, a.people.employee, "public.kept_for('recording')")).toBe("forbidden");
    });
  });
});

describe("the night", () => {
  it("deletes the file first, then the row, and only tonight", async () => {
    await start(async (query, a, b) => {
      await age(query, a, "screenshots", "taken_at", "14 months");
      await age(query, b, "screenshots", "taken_at", "14 months");
      await keep(query, a.people.owner, "screenshot", 12, true);
      // Nothing goes before the night, so that a mistake can be put right.
      expect(await clean(query)).toEqual([]);
      expect(await count(query, "public.screenshots", a)).toBe(1);

      await night(query);
      const { more, captures } = await take(query);
      expect(more).toBe(true);
      expect(captures).toMatchObject([{ kind: "screenshot", customer: a.id }]);
      expect(captures[0]!.paths.map((path) => path.split("/").pop())).toEqual(["1.jpg", "2.jpg"]);
      // The files are named, and the row is still there.
      expect(await count(query, "public.screenshots", a)).toBe(1);
      await gone(query, captures);
      expect(await count(query, "public.screenshots", a)).toBe(0);
      expect(await clean(query)).toEqual([]);
      expect(await count(query, "public.screenshots", b)).toBe(1);
      expect(await count(query, "public.recordings", a)).toBe(1);
      expect(await query("select from app.retention_due")).toEqual([]);
    });
  });

  it("keeps the row of a file that can't be deleted, and tries it again", async () => {
    await start(async (query, a) => {
      await age(query, a, "recordings", "asked_at", "7 months");
      await night(query);
      const [clip] = await query<{ file_path: string }>(
        "select file_path from public.recordings where entity_id = $1",
        [a.id],
      );
      expect(await clean(query, { stuck: [clip!.file_path] })).toEqual([]);
      expect(await count(query, "public.recordings", a)).toBe(1);
      expect(await clean(query)).toEqual([clip!.file_path]);
      expect(await count(query, "public.recordings", a)).toBe(0);
    });
  });

  it("never deletes a row that isn't due, whatever the site says", async () => {
    await start(async (query, a) => {
      await age(query, a, "recordings", "asked_at", "7 months");
      await night(query);
      const { captures } = await take(query);
      await query("update public.recordings set asked_at = now() - interval '1 month' where entity_id = $1", [a.id]);
      await gone(query, captures);
      expect(await count(query, "public.recordings", a)).toBe(1);
    });
  });

  const kinds: Record<string, [table: string, moment: string][]> = {
    activity: [
      ["activity_minutes", "minute_at"],
      ["app_usage", "started_at"],
      ["idle_answers", "started_at"],
      ["private_time", "started_at"],
      ["device_events", "happened_at"],
      ["alerts", "fired_at"],
      ["rule_fires", "fired_at"],
      ["profile_requests", "asked_at"],
      ["daily_summaries", "day"],
    ],
    clipboard: [["clipboard_events", "happened_at"]],
    log: [
      ["usb_events", "happened_at"],
      ["scan_events", "happened_at"],
      ["network_events", "started_at"],
      ["failed_signins", "happened_at"],
      ["location_snapshots", "happened_at"],
    ],
  };
  for (const [kind, tables] of Object.entries(kinds))
    it(`deletes the rows of "${kind}" after its own period, and no others`, async () => {
      await start(async (query, a, b) => {
        for (const [table, moment] of tables)
          for (const one of [a, b]) {
            expect(await count(query, `public.${table}`, one), table).toBeGreaterThan(0);
            // One row, so that no two stand on the same moment.
            await query(
              `delete from public.${table} t where entity_id = $1 and (t.tableoid, t.ctid) <> (
                 select s.tableoid, s.ctid from public.${table} s where s.entity_id = $1 limit 1)`,
              [one.id],
            );
            await query(
              "select app.make_slices((now() - interval '14 months')::date, (now() - interval '14 months')::date)",
            );
            await query(
              `update public.${table} set ${moment === "started_at" && table !== "network_events" ? "ended_at = now() - interval '14 months' + interval '1 minute'," : ""}
              ${moment} = date_trunc('minute', now() - interval '14 months') where entity_id = $1`,
              [one.id],
            );
          }
        await keep(query, a.people.owner, kind, 12, true);
        const before = await count(query, "public.recordings", a);
        await night(query);
        await clean(query);
        for (const [table] of tables) {
          expect(await count(query, `public.${table}`, a), table).toBe(0);
          expect(await count(query, `public.${table}`, b), `${table} of someone else`).toBe(1);
        }
        expect(await count(query, "public.recordings", a)).toBe(before);
      });
    });

  it("knows every table of what is recorded on a device", async () => {
    await start(async (query) => {
      const without = await query<{ name: string }>(
        `select c.relname as name from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'device_id'
          where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
            and c.relname not in (select t.name from app.captured_tables() t) order by 1`,
      );
      // About the device itself, or a log that stays: who watched, who read the notice, who asked to remove the program.
      expect(without.map(({ name }) => name)).toEqual([
        ...["capture_settings", "device_accounts", "device_assignments", "device_hardware", "device_keys"],
        ...["live_view_sessions", "notice_confirmations", "uninstall_requests"],
      ]);
    });
  });

  it("keeps the note of a print job for as long as pictures of its pages are kept", async () => {
    await start(async (query, a) => {
      await age(query, a, "print_jobs", "printed_at", "14 months");
      await keep(query, a.people.owner, "page", 24);
      await keep(query, a.people.owner, "log", 12, true);
      await night(query);
      expect(await clean(query)).toEqual([]);
      expect([await count(query, "public.print_jobs", a), await count(query, "public.print_pages", a)]).toEqual([1, 1]);

      await keep(query, a.people.owner, "page", 12, true);
      await night(query);
      expect(await clean(query)).toHaveLength(1);
      expect([await count(query, "public.print_jobs", a), await count(query, "public.print_pages", a)]).toEqual([0, 0]);
      // The file went already: it doesn't wait to be deleted once more.
      expect(await query("select from app.old_files")).toEqual([]);
    });
  });

  it("says that a picture of a page was deleted, also after a longer period is chosen", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      const images = async () =>
        (await asked<{ rows: { images: string }[] }>(query, owner, "public.prints_page()")).rows.map(
          (row) => row.images,
        );
      await age(query, a, "print_jobs", "printed_at", "14 months");
      expect(await images()).toEqual(["deleted"]);
      await night(query);
      await clean(query);
      await keep(query, owner, "page", 24);
      expect(await images()).toEqual(["deleted"]);
      await query("update public.print_jobs set printed_at = now() - interval '1 day' where entity_id = $1", [a.id]);
      expect(await images()).toEqual(["coming"]);
    });
  });

  it("goes on without a file store, and leaves what has files", async () => {
    await start(async (query, a) => {
      await age(query, a, "recordings", "asked_at", "7 months");
      await age(query, a, "usb_events", "happened_at", "4 years");
      await night(query);
      await clean(query, { files: false });
      expect([await count(query, "public.recordings", a), await count(query, "public.usb_events", a)]).toEqual([1, 0]);
      expect(await clean(query)).toHaveLength(1);
      expect(await count(query, "public.recordings", a)).toBe(0);
    });
  });

  it("stops at once for what a longer period keeps", async () => {
    await start(async (query, a) => {
      await keep(query, a.people.owner, "screenshot", 12, true);
      await age(query, a, "screenshots", "taken_at", "14 months");
      await query(
        `insert into public.screenshots (entity_id, device_id, person_id, location_id, area_id, taken_at, screen_no, file_path, thumb_path, bytes, reason)
         select entity_id, device_id, person_id, location_id, area_id, taken_at + n * interval '1 minute', 1, file_path || n, thumb_path || n, 5, 'schedule'
         from public.screenshots cross join generate_series(1, 202) n where entity_id = $1`,
        [a.id],
      );
      const before = await count(query, "public.screenshots", a);
      await night(query);
      const { captures } = await take(query);
      expect(captures).toHaveLength(before - 3);
      await keep(query, a.people.owner, "screenshot", 24);
      // The files of these are gone, so their rows go too. The site gets no others.
      await gone(query, captures);
      expect(await clean(query)).toEqual([]);
      expect(await count(query, "public.screenshots", a)).toBe(3);
    });
  });

  it("doesn't bring back the older, shorter period when the night's work was still being written down", async () => {
    await start(async (query, a) => {
      await age(query, a, "screenshots", "taken_at", "14 months");
      await query(
        "insert into app.retention_due (entity_id, kind, before) values ($1, 'screenshot', now() - interval '12 months')",
        [a.id],
      );
      expect(await clean(query)).toEqual([]);
      expect(await count(query, "public.screenshots", a)).toBe(1);
    });
  });

  it("goes on with everyone else when a file can't be deleted", async () => {
    await start(async (query, a, b) => {
      for (const one of [a, b]) await age(query, one, "screenshots", "taken_at", "37 months");
      await night(query);
      const paths = await query<{ entity_id: string; file_path: string }>(
        "select entity_id, file_path from public.screenshots where entity_id = any ($1) order by entity_id",
        [[a.id, b.id]],
      );
      const deleted = await clean(query, { stuck: [paths[0]!.file_path] });
      expect(deleted).toContain(paths[1]!.file_path);
      const kept = await query("select file_path from public.screenshots where entity_id = any ($1)", [[a.id, b.id]]);
      expect(kept).toEqual([{ file_path: paths[0]!.file_path }]);
      // The next tick tries it again.
      expect(await clean(query)).toContain(paths[0]!.file_path);
    });
  });

  it("removes what was captured before the note that it was Private time", async () => {
    await start(async (query, a) => {
      const during = async (moment: string, table: string) =>
        query(
          `insert into public.private_time (entity_id, device_id, sent_id, person_id, location_id, area_id, started_at, ended_at)
           select entity_id, device_id, gen_random_uuid(), person_id, location_id, area_id, ${moment} - interval '5 seconds', null
           from public.${table} where entity_id = $1`,
          [a.id],
        );
      const end = () =>
        query("update public.private_time set ended_at = started_at + interval '10 seconds' where ended_at is null");
      await query("delete from public.private_time where entity_id = $1", [a.id]);
      await query(
        "update public.recordings set asked_at = now() - interval '3 hours', started_at = now() - interval '3 hours' where entity_id = $1",
        [a.id],
      );
      await during("taken_at", "screenshots");
      expect(await count(query, "public.screenshots", a)).toBe(1);
      await end();
      expect(await count(query, "public.screenshots", a)).toBe(0);
      expect(await query("select state from public.recordings where entity_id = $1", [a.id])).toEqual([
        { state: "saved" },
      ]);
      await query("delete from public.private_time where entity_id = $1", [a.id]);
      await during("started_at", "recordings");
      await end();
      expect(await query("select state, file_path from public.recordings where entity_id = $1", [a.id])).toEqual([
        { state: "failed", file_path: null },
      ]);
      expect((await query("select from app.old_files")).length).toBe(3);
    });
  });

  it("goes on in parts when there is a lot", async () => {
    await start(async (query, a) => {
      await query(
        `insert into public.usb_events (entity_id, device_id, sent_id, happened_at, is_plugged_in, usb_device, location_id, area_id)
         select entity_id, device_id, gen_random_uuid(), now() - interval '4 years', is_plugged_in, usb_device, location_id, area_id
         from public.usb_events cross join generate_series(1, 12000) where entity_id = $1`,
        [a.id],
      );
      await night(query);
      const sizes: number[] = [];
      for (let more = true; more;) {
        ({ more } = await take(query));
        sizes.push(await count(query, "public.usb_events", a));
      }
      expect(sizes.slice(0, 2)).toEqual([2001, 1]);
    });
  });

  it("never touches the audit trail, Work data or the log of live views", async () => {
    await start(async (query, a) => {
      const tables = ["audit_log", "live_view_sessions", "tasks", "timer_entries", "timesheets", "task_checks"];
      const all = () => Promise.all(tables.map((table) => count(query, `public.${table}`, a)));
      await query("alter table public.audit_log disable trigger add_only");
      await query("update public.audit_log set created_at = now() - interval '9 years'");
      await query("update public.live_view_sessions set started_at = now() - interval '9 years'");
      const before = await all();
      expect(Math.min(...before)).toBeGreaterThan(0);
      await night(query);
      await clean(query);
      expect(await all()).toEqual(before);
    });
  });

  it("is for DayDesk's own server only", async () => {
    await start(async (query, a) => {
      for (const sql of ["select public.expired_take(true)", "select public.expired_gone('[]')"])
        for (const who of [a.people.owner.signIn, null])
          expect(await as(query, who, () => refusal(query, sql)), sql).toContain("permission denied");
      expect(
        await as(query, a.people.owner.signIn, () => refusal(query, "delete from public.screenshots where true")),
      ).toContain("permission denied");
    });
  });

  it("begins at 1 in the night", async () => {
    const [due] = await pool
      .query(
        `select app.job_is_due('retention', t.done at time zone 'Asia/Kolkata', '2026-12-23 00:59'::timestamp at time zone 'Asia/Kolkata') as early,
           app.job_is_due('retention', t.done at time zone 'Asia/Kolkata', '2026-12-23 01:00'::timestamp at time zone 'Asia/Kolkata') as now
         from (values ('2026-12-22 01:00'::timestamp)) t (done)`,
      )
      .then((answer) => answer.rows);
    expect(due).toEqual({ early: false, now: true });
  });
});

describe("a customer that left", () => {
  const leave = async (query: Query, a: Customer, days: number) => {
    await query("update public.entities set status = 'cancelled' where id = $1", [a.id]);
    await query("update public.entities set cancelled_at = cancelled_at - make_interval(days => $2) where id = $1", [
      a.id,
      days,
    ]);
  };
  /** The tables that still have something of a customer. */
  const left = async (query: Query, customer: Customer) => {
    const tables = await query<{ name: string }>(
      `select a.attrelid::regclass::text as name from pg_attribute a join pg_class c on c.oid = a.attrelid
       where a.attname = 'entity_id' and c.relkind in ('r', 'p') and not c.relispartition
         and c.relnamespace in ('public'::regnamespace, 'app'::regnamespace) order by 1`,
    );
    const full: string[] = [];
    for (const { name } of tables) if (await count(query, name, customer)) full.push(name);
    return full;
  };

  it("is remembered from the day it left, and forgotten when it comes back", async () => {
    await start(async (query, a) => {
      const since = async () =>
        (await query("select cancelled_at = now() as now from public.entities where id = $1", [a.id]))[0]!.now;
      expect(await since()).toBeNull();
      await query("update public.entities set status = 'cancelled' where id = $1", [a.id]);
      expect(await since()).toBe(true);
      await query("update public.entities set status = 'active' where id = $1", [a.id]);
      expect(await since()).toBeNull();
    });
  });

  it("keeps everything for 90 days", async () => {
    await start(async (query, a) => {
      await leave(query, a, 89);
      const before = await left(query, a);
      await night(query);
      expect(await clean(query)).toEqual([]);
      expect(await left(query, a)).toEqual(before);
    });
  });

  it("is deleted after 90 days, except for the audit trail and the payments", async () => {
    await start(async (query, a, b) => {
      const others = await left(query, b);
      await leave(query, a, 91);
      const [attached] = await query<{ path: string }>("select path from public.task_files where entity_id = $1", [
        a.id,
      ]);
      await night(query);
      const files = await clean(query);
      expect(files.map((path) => path.split("/").pop()).sort()).toEqual(["1.jpg", "1.mp4", "1.webp", "2.jpg"]);
      expect(await left(query, a)).toEqual(["audit_log", "payments", "platform_audit", "subscriptions"]);
      expect(await left(query, b)).toEqual(others);
      const signIns = "select from auth.users where email like '%.' || $1 || '@sign-in.example'";
      const orgs = await query<{ org_id: string }>(
        "select org_id from public.entities where id = any ($1) order by array_position($1, id)",
        [[a.id, b.id]],
      );
      expect(await query(signIns, [orgs[0]!.org_id])).toHaveLength(0);
      expect((await query(signIns, [orgs[1]!.org_id])).length).toBeGreaterThan(0);
      // What people attached to tasks waits for the clean-up.
      expect(await query("select from app.old_files where path = $1", [attached!.path])).toHaveLength(1);
      expect(
        await query(
          "select action from public.platform_audit where entity_id = $1 and action = 'Customer data deleted'",
          [a.id],
        ),
      ).toHaveLength(1);
      // The next night has nothing to do.
      await night(query);
      expect(await query("select from app.retention_due where entity_id = $1", [a.id])).toEqual([]);
    });
  });

  it("tells why one can't be deleted, and goes on with the others", async () => {
    await start(async (query, a, b) => {
      for (const one of [a, b]) await leave(query, one, 91);
      const [first, second] = [a, b].sort((x, y) => (x.id < y.id ? -1 : 1)) as [Customer, Customer];
      await query("create table app.holds_on (person uuid references public.users (id))");
      await query("insert into app.holds_on values ($1)", [first.people.owner.id]);
      await night(query);
      await clean(query);
      expect(await left(query, second)).toEqual(["audit_log", "payments", "platform_audit", "subscriptions"]);
      expect(await left(query, first)).toContain("users");
      const { more, problem } = await take(query);
      expect([more, problem]).toEqual([false, expect.stringContaining("users")]);
      await query("drop table app.holds_on");
      await clean(query);
      expect(await left(query, first)).toEqual(["audit_log", "payments", "platform_audit", "subscriptions"]);
      // Someone who comes back later starts again, and is kept in order like everyone.
      await query("update public.entities set status = 'active' where id = $1", [first.id]);
      await night(query);
      expect(await query("select from app.retention_due where entity_id = $1", [first.id])).toHaveLength(6);
    });
  });

  it("keeps everything when it comes back in time, also when the night has begun", async () => {
    await start(async (query, a) => {
      const before = await left(query, a);
      await leave(query, a, 91);
      await night(query);
      await query("update public.entities set status = 'active' where id = $1", [a.id]);
      expect(await clean(query)).toEqual([]);
      expect(await left(query, a)).toEqual(expect.arrayContaining(before));
      expect(await query("select from app.retention_due where entity_id = $1", [a.id])).toEqual([]);
    });
  });
});
