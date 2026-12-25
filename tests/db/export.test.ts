import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { exportLists } from "@/modules/export/lists";
import { ownWords } from "@/modules/words/words";
import { as, asServer, call, createPool, refusal, type Query, type Row } from "./client";
import { asked, refused, withTwoCustomers } from "./people-ask";
import { dayBefore, yesterday } from "./device-data";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const start: ReturnType<typeof withTwoCustomers> = (work) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await query(
      "delete from public.export_jobs; delete from public.notifications; delete from app.outbox; delete from app.old_files",
    );
    await work(query, a, b);
  });

type Page = {
  running: { parts: number; failing: boolean } | null;
  ready: { id: string; parts: { part: number; bytes: number }[] } | null;
};
type Job = {
  id: string;
  path: string;
  reached: Row | null;
  from: string;
  to: string;
  reports: string[];
  company: string;
};
const page = (query: Query, person: Person) => asked<Page>(query, person, "public.export_page()");
const begin = async (query: Query, person: Person, id: string = randomUUID()) => {
  await asked(query, person, "public.export_start($1)", [id]);
  return id;
};
const take = (query: Query) => asServer(query, () => call<Job | null>(query, "public.export_part_take()"));
const done = (query: Query, job: Job, bytes: number, reached: Row | null) =>
  asServer(query, () =>
    call(query, "public.export_part_done($1, $2, $3, $4::jsonb)", [
      job.id,
      job.path,
      bytes,
      reached && JSON.stringify(reached),
    ]),
  );
const open = (query: Query, person: Person, job: string, part: number) =>
  asked<{ path: string } | null>(query, person, "public.export_part_open($1, $2)", [job, part]);
const lock = (query: Query, a: Customer) =>
  query("update public.entities set status = 'locked', locked_at = now() where id = $1", [a.id]);

describe("asking for all data", () => {
  it("is for the Super Admin only", async () => {
    await start(async (query, a) => {
      for (const [name, person] of Object.entries(a.people)) {
        if (name === "owner") continue;
        for (const sql of [
          "public.export_page()",
          "public.export_size()",
          "public.export_part_open(gen_random_uuid(), 1)",
        ])
          expect(await refused(query, person, sql), `${name}: ${sql}`).toBe("forbidden");
        expect(await refused(query, person, "public.export_start(gen_random_uuid())"), name).toBe("forbidden");
      }
      expect(await as(query, null, () => refusal(query, "select public.export_page()"))).toContain("permission denied");
      expect(await page(query, a.people.owner)).toMatchObject({ running: null, ready: null });
    });
  });

  it("begins one at a time, 3 a day at most, and is in the audit trail", async () => {
    await start(async (query, a, b) => {
      const { owner } = a.people;
      const id = await begin(query, owner);
      await begin(query, owner, id);
      expect(await refused(query, owner, "public.export_start(gen_random_uuid())")).toBe("already_running");
      expect((await page(query, owner)).running).toMatchObject({ parts: 0, failing: false });
      expect((await page(query, b.people.owner)).running).toBeNull();
      expect(
        await query(
          "select actor_id, detail from public.audit_log where entity_id = $1 and action = 'Export all data'",
          [a.id],
        ),
      ).toEqual([{ actor_id: owner.id, detail: "Started full company export" }]);
      for (let more = 0; more < 2; more++) {
        await query("update public.export_jobs set state = 'failed' where state = 'waiting'");
        await begin(query, owner);
      }
      await query("update public.export_jobs set state = 'failed' where state = 'waiting'");
      expect(await refused(query, owner, "public.export_start(gen_random_uuid())")).toBe("too_many");
    });
  });

  it("works for the Super Admin of a company that is locked for non-payment", async () => {
    await start(async (query, a) => {
      const { owner, admin } = a.people;
      await lock(query, a);
      const id = await begin(query, owner);
      expect(await refused(query, admin, "public.export_page()")).toBe("forbidden");
      const job = (await take(query))!;
      expect(job.reports).toContain("attendance");
      await done(query, job, 10, null);
      expect((await page(query, owner)).ready).toMatchObject({ id, parts: [{ part: 1, bytes: 10 }] });
      expect((await open(query, owner, id, 1))!.path).toBe(job.path);
    });
  });

  it("says about how large it will be", async () => {
    await start(async (query, a) => {
      // A screenshot, a clip, a printed page and a file of a task, of 1,000 bytes each.
      expect(Number(await asked(query, a.people.owner, "public.export_size()"))).toBe(4000);
    });
  });
});

describe("the background job", () => {
  it("makes part after part, and tells the Super Admin when the last one is there", async () => {
    await start(async (query, a, b) => {
      const { owner } = a.people;
      const id = await begin(query, owner);
      const first = (await take(query))!;
      expect(first).toMatchObject({ id, tries: 1, reached: null, company: "Customer A" });
      // Nobody else makes the same part meanwhile.
      expect(await take(query)).toBeNull();
      await done(query, first, 700, { step: 3 });
      expect((await page(query, owner)).running).toMatchObject({ parts: 1 });
      expect(await open(query, owner, id, 1)).toBeNull();

      const second = (await take(query))!;
      expect(second.reached).toEqual({ step: 3 });
      expect(second.path).not.toBe(first.path);
      await done(query, second, 300, null);
      expect(await page(query, owner)).toMatchObject({
        running: null,
        ready: {
          id,
          parts: [
            { part: 1, bytes: 700 },
            { part: 2, bytes: 300 },
          ],
        },
      });
      expect(
        await query("select person_id, event, link from public.notifications where event = 'export_ready'"),
      ).toEqual([{ person_id: owner.id, event: "export_ready", link: "/set-export" }]);
      expect(
        await query("select channel from app.outbox where event = 'export_ready' and channel = 'email'"),
      ).toHaveLength(1);
      expect((await open(query, owner, id, 2))!.path).toBe(second.path);
      expect(await open(query, owner, id, 3)).toBeNull();
      expect(await open(query, b.people.owner, id, 1)).toBeNull();
    });
  });

  it("deletes the files after 24 hours", async () => {
    await start(async (query, a) => {
      const id = await begin(query, a.people.owner);
      const job = (await take(query))!;
      await done(query, job, 700, null);
      await query("update public.export_jobs set ends_at = now() - interval '1 second' where id = $1", [id]);
      expect((await page(query, a.people.owner)).ready).toBeNull();
      expect(await open(query, a.people.owner, id, 1)).toBeNull();
      await query("select app.job_exports()");
      expect(await query("select path from app.old_files")).toEqual([{ path: job.path }]);
      expect(await query("select from app.export_parts")).toEqual([]);
    });
  });

  it("tries a part again after 6 minutes, then every hour, and gives up after a day", async () => {
    await start(async (query, a) => {
      const { owner } = a.people;
      const id = await begin(query, owner);
      const wait = (time: string) =>
        query("update public.export_jobs set busy_until = busy_until - $2::interval where id = $1", [id, time]);
      const first = (await take(query))!;
      await wait("6 minutes 1 second");
      const again = (await take(query))!;
      // What the first try may have left is deleted.
      expect(await query("select path from app.old_files")).toEqual([{ path: first.path }]);
      await done(query, first, 1, null);
      expect((await page(query, owner)).running).toMatchObject({ parts: 0, failing: false });
      await wait("6 minutes 1 second");
      expect((await take(query))!.path).not.toBe(again.path);
      expect((await page(query, owner)).running).toMatchObject({ failing: true });
      await wait("59 minutes");
      expect(await take(query)).toBeNull();
      for (let tries = 3; tries < 24; tries++) {
        await wait("61 minutes");
        expect(await take(query), String(tries)).not.toBeNull();
      }
      await wait("61 minutes");
      expect(await take(query)).toBeNull();
      await query("select app.job_exports()");
      expect((await page(query, owner)).running).toBeNull();
      expect(await query("select event, link from public.notifications where person_id = $1", [owner.id])).toEqual([
        { event: "export_failed", link: "/set-export" },
      ]);
    });
  });

  it("doesn't mix with the reports that are made in the background", async () => {
    await start(async (query, a) => {
      await begin(query, a.people.owner);
      expect(await asServer(query, () => call(query, "public.export_take()"))).toBeNull();
      await query("delete from public.export_jobs");
      await asked(query, a.people.owner, "public.report_make($1, 'worked', '{}')", [randomUUID()]);
      expect(await take(query)).toBeNull();
    });
  });

  it("ends when the company is handed over, so that the new Super Admin can begin one", async () => {
    await start(async (query, a) => {
      const { owner, admin } = a.people;
      await begin(query, owner);
      const job = (await take(query))!;
      await done(query, job, 5, { step: "report worked", after: null });
      const next = (await take(query))!;
      await query(
        `update public.users u set role_id = o.role_id from public.users o
         where (u.id = $1 and o.id = $2) or (u.id = $2 and o.id = $1)`,
        [owner.id, admin.id],
      );
      await query("select app.job_exports()");
      expect(await take(query)).toBeNull();
      expect(await page(query, admin)).toMatchObject({ running: null, ready: null });
      // Also the part that was being made, once it is there.
      expect(
        await query("select delete_after > now() as later from app.old_files where path = $1", [next.path]),
      ).toEqual([{ later: true }]);
      expect(await query("select path from app.old_files where path = $1", [job.path])).toHaveLength(1);
      expect(await query("select from public.notifications")).toEqual([]);
      await begin(query, admin);
      expect((await take(query))!.reached).toBeNull();
    });
  });

  it("begins with the company, however new its Super Admin is", async () => {
    await start(async (query, a) => {
      await query("update public.entities set created_at = '2024-03-10T12:00:00Z' where id = $1", [a.id]);
      await begin(query, a.people.owner);
      expect((await take(query))!.from).toBe("2024-03-09");
    });
  });

  it("is for DayDesk's own server only", async () => {
    await start(async (query, a) => {
      for (const sql of [
        "public.export_part_take()",
        "public.export_part_done(gen_random_uuid(), 'x', 1, null)",
        "public.export_rows_of(gen_random_uuid(), 'people', null, 1)",
        "public.export_files(gen_random_uuid(), 'screenshots', null, 1)",
        "public.export_report(gen_random_uuid(), 'worked', 1, 1, '2026-12-01', '2026-12-02', '2026-12-01', '2026-12-02')",
      ])
        expect(await refused(query, a.people.owner, sql), sql).toContain("permission denied");
    });
  });
});

describe("what is in it", () => {
  type Rows = { rows: unknown[][]; after: Row | null };
  type File = { path: string; name: string; bytes: number; key: Row; text?: string };
  // The same lists as the site, so that every column has its head.
  const lists = exportLists(ownWords([]));
  const rowsOf = (query: Query, job: Job, list: string, after: Row | null = null, most = 1000) =>
    asServer(query, () =>
      call<Rows>(query, "public.export_rows_of($1, $2, $3::jsonb, $4)", [
        job.id,
        list,
        after && JSON.stringify(after),
        most,
      ]),
    );
  const filesOf = (query: Query, job: Job, kind: string, after: Row | null = null, most = 1000) =>
    asServer(query, () =>
      call<File[]>(query, "public.export_files($1, $2, $3::jsonb, $4)", [
        job.id,
        kind,
        after && JSON.stringify(after),
        most,
      ]),
    );
  const begun = async (query: Query, a: Customer) => {
    const id = await begin(query, a.people.owner);
    // The whole test is one moment for the database, and some rows carry the clock's own time.
    await query("update public.export_jobs set created_at = clock_timestamp() where id = $1", [id]);
    return (await take(query))!;
  };

  /** The made-up customer has one pattern, of an app that was allowed since. */
  const patterns = (query: Query, a: Customer) =>
    query(
      `insert into public.anomaly_flags (entity_id, person_id, device_id, kind, day, started_at, app)
       select $1, person, null, 'new_app', day, day, 'Chess' from unnest($2::uuid[]) person, unnest($3::date[]) day`,
      [a.id, [a.people.employee.id, a.people.owner.id], [yesterday, dayBefore(2000)]],
    );

  it("has the patterns of others, but not those about the one who asked", async () => {
    await start(async (query, a) => {
      await patterns(query, a);
      expect((await rowsOf(query, await begun(query, a), "patterns")).rows).toEqual([
        [yesterday, "employee Test", null, "new_app", `${yesterday} 05:30:00`, null, "Chess", "{}"],
      ]);
    });
  });

  it("keeps the folders of each device apart when their numbers change meanwhile", async () => {
    await start(async (query, a) => {
      const job = await begun(query, a);
      const names = async () => (await filesOf(query, job, "screenshots")).map(({ name }) => name);
      const before = await names();
      expect(before.length).toBeGreaterThan(0);
      for (const [device, number] of [
        [a.devices.employee, "MOVING"],
        [a.devices.stores, "DEV-001"],
        [a.devices.employee, "DEV-002"],
      ])
        await asked(query, a.people.owner, "public.device_describe($1, $2, null, null)", [device, number]);
      expect(await names()).toEqual(before);
    });
  });

  it("has every list of the company, and nothing of another one", async () => {
    await start(async (query, a) => {
      await patterns(query, a);
      const job = await begun(query, a);
      for (const { list, columns } of lists) {
        const { rows } = await rowsOf(query, job, list);
        expect(rows.length, list).toBeGreaterThan(0);
        for (const row of rows) expect(row, list).toHaveLength(columns.length);
        expect(JSON.stringify(rows), list).not.toMatch(/Customer B/);
      }
      const people = (await rowsOf(query, job, "people")).rows;
      expect(people).toHaveLength(Object.keys(a.people).length);
      const { rows: tasks } = await rowsOf(query, job, "tasks");
      const [{ n }] = (await query<{ n: number }>("select count(*)::int as n from public.tasks where entity_id = $1", [
        a.id,
      ])) as [{ n: number }];
      expect(tasks).toHaveLength(n);
      expect(
        await asServer(query, () => refusal(query, "select public.export_rows_of($1, 'secrets', null, 1)", [job.id])),
      ).toBe("invalid: list");
    });
  });

  it("gives a long list page after page, each row once", async () => {
    await start(async (query, a) => {
      const job = await begun(query, a);
      const all = (await rowsOf(query, job, "people")).rows;
      const found: unknown[][] = [];
      for (let after: Row | null = null; ;) {
        const some: Rows = await rowsOf(query, job, "people", after, 2);
        if (!some.rows.length) break;
        found.push(...some.rows);
        after = some.after;
      }
      expect(found).toEqual(all);
    });
  });

  it("has the files with the names of the documents, each once", async () => {
    await start(async (query, a) => {
      await query(
        `insert into public.screenshots (entity_id, device_id, person_id, location_id, area_id, taken_at, screen_no, file_path, thumb_path, bytes, reason)
         select entity_id, case when n > 2 then $2 else device_id end, person_id, location_id, area_id, taken_at + n * interval '1 minute', 1, file_path || n, thumb_path || n, 5, 'schedule'
         from public.screenshots cross join generate_series(1, 4) n where entity_id = $1`,
        // Of two devices.
        [a.id, a.devices.stores],
      );
      const job = await begun(query, a);
      const all = await filesOf(query, job, "screenshots");
      expect(all).toHaveLength(5);
      expect(all[0]!.name).toMatch(/^Screenshots\/\d{4}-\d\d-\d\d\/DEV-\d{3,}\/\d\d-\d\d-\d\d screen 1$/);
      const found: string[] = [];
      for (let after: Row | null = null; ;) {
        const some = await filesOf(query, job, "screenshots", after, 2);
        if (!some.length) break;
        found.push(...some.map(({ path }) => path));
        after = some.at(-1)!.key;
      }
      expect(found).toEqual(all.map(({ path }) => path));
      expect((await filesOf(query, job, "recordings")).map(({ name }) => name)).toEqual(["Recordings/REC-901"]);
      expect((await filesOf(query, job, "pages"))[0]!.name).toMatch(/^Printed pages\/.* page 1$/);
      expect(await filesOf(query, job, "attachments")).toMatchObject([{ file: "list.pdf", nth: 0 }]);
      for (const kind of ["screenshots", "recordings", "pages", "attachments"]) {
        const last = (await filesOf(query, job, kind)).at(-1)!;
        expect(await filesOf(query, job, kind, last.key), kind).toEqual([]);
      }
    });
  });

  it("leaves out what came later, what is too old and what fell into Private time", async () => {
    await start(async (query, a) => {
      const job = await begun(query, a);
      expect(await filesOf(query, job, "screenshots")).toHaveLength(1);
      await query("update public.screenshots set created_at = now() + interval '1 minute' where entity_id = $1", [
        a.id,
      ]);
      expect(await filesOf(query, job, "screenshots")).toEqual([]);
      await query("update public.screenshots set created_at = now() where entity_id = $1", [a.id]);
      await query("select app.make_slices(min(taken_at)::date, max(taken_at)::date) from public.screenshots");
      await query("delete from public.activity_minutes where entity_id = $1", [a.id]);
      await query(
        `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state)
         select entity_id, device_id, person_id, location_id, area_id, date_trunc('minute', taken_at), 'private'
         from public.screenshots where entity_id = $1`,
        [a.id],
      );
      expect(await filesOf(query, job, "screenshots")).toEqual([]);
      expect(await filesOf(query, job, "recordings")).toHaveLength(1);
      await query("update public.recordings set asked_at = now() - interval '7 months' where entity_id = $1", [a.id]);
      expect(await filesOf(query, job, "recordings")).toEqual([]);
    });
  });

  it("has the standard reports as the Super Admin sees them", async () => {
    await start(async (query, a) => {
      const job = await begun(query, a);
      for (const report of job.reports) {
        const answer = await asServer(query, () =>
          call<{ rows: unknown[]; from: string }>(query, "public.export_report($1, $2, 1, 100, $3, $4, $3, $4)", [
            job.id,
            report,
            job.from,
            job.to,
          ]),
        );
        expect(answer.from, report).toBe(job.from);
        expect(Array.isArray(answer.rows), report).toBe(true);
      }
    });
  });
});
