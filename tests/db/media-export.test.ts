import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { asServer, call, createPool, type Query, type Row } from "./client";
import { asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

type Setting = { a: Customer; b: Customer; day: string; hour: number; who: string };
/** Each customer has one screenshot and one clip of its employee. Here they lie in one hour of yesterday. */
const start = (work: (query: Query, setting: Setting) => Promise<void>) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await query("delete from public.export_jobs; delete from public.notifications; delete from app.outbox");
    const [{ at, day }] = (await query(
      `select t.at, (t.at at time zone 'Asia/Kolkata')::date::text as day
       from (select (current_date - 1 + time '11:20')::timestamp at time zone 'Asia/Kolkata' as at) t`,
    )) as [{ at: Date; day: string }];
    await query("update public.screenshots set taken_at = $1", [at]);
    await query("update public.recordings set asked_at = $1, started_at = $1", [at]);
    const [{ who }] = (await query("select user_number as who from public.users where id = $1", [
      a.people.employee.id,
    ])) as [{ who: string }];
    await work(query, { a, b, day, hour: 11, who });
  });
const give = (query: Query, person: Person, ...rights: string[]) =>
  query(
    `insert into public.role_permissions (entity_id, role_id, permission) select u.entity_id, u.role_id, r from public.users u, unnest($2::text[]) r
     where u.id = $1 on conflict do nothing`,
    [person.id, rights],
  );
const MEDIA = "public.media_export($1, $2, $3, $4, $5, $6)";
type Asking = Partial<{ id: string; who: string; day: string; hour: number | null; clips: boolean; format: string }>;
const values = (
  of: Setting,
  { id = randomUUID(), who = of.who, day = of.day, hour = null, clips = false, format = "zip" }: Asking,
) => [...[id, who, day, hour, clips, format]];
const begin = (query: Query, of: Setting, person: Person, asking: Asking = {}) =>
  asked(query, person, MEDIA, values(of, asking));
const no = (query: Query, of: Setting, person: Person, asking: Asking = {}) =>
  refused(query, person, MEDIA, values(of, asking));
type Job = { id: string; kind: string; path: string; format: string; filters: Row };
const take = (query: Query) => asServer(query, () => call<Job | null>(query, "public.export_take()"));
const files = (query: Query, job: string) =>
  asServer(query, () => call<{ name: string; shots: Row[]; clips: Row[] }>(query, "public.media_files($1)", [job]));

describe("exporting screenshots and recordings", () => {
  it("is for those with the right for it, about the people whom they see", async () => {
    await start(async (query, of) => {
      const { owner, admin } = of.a.people;
      expect(await no(query, of, admin)).toBe("forbidden");
      await give(query, admin, "media.export");
      expect(await no(query, of, admin)).toBe("forbidden");
      await give(query, admin, "screenshots.view");
      await begin(query, of, admin);
      expect(await no(query, of, admin, { clips: true })).toBe("forbidden");
      await give(query, admin, "recordings.view");
      await begin(query, of, admin, { clips: true });

      const theirs = await query("select user_number from public.users where id = $1", [of.b.people.employee.id]);
      expect(await no(query, of, owner, { who: String(theirs[0]!.user_number) })).toBe("not_found");
      expect(await no(query, of, owner, { who: "DEV-999" })).toBe("not_found");
    });
  });

  it("is in the audit trail, with how many there are and of whom", async () => {
    await start(async (query, of) => {
      const { owner } = of.a.people;
      await begin(query, of, owner, { hour: 11 });
      await begin(query, of, owner, { clips: true, format: "pdf" });
      const said = await query(
        "select detail, target_kind, target_id from public.audit_log where entity_id = $1 and action = 'Media export' order by detail",
        [of.a.id],
      );
      const [{ day }] = (await query("select to_char($1::date, 'FMDD Mon YYYY') as day", [of.day])) as [
        { day: string },
      ];
      expect(said.map(({ detail }) => detail)).toEqual([
        `Exported 1 screenshot and 1 recording of employee Test (${day}) as a PDF contact sheet`,
        `Exported 1 screenshot of employee Test (${day}, 11:00–12:00) as a zip of images`,
      ]);
      expect(said[0]).toMatchObject({ target_kind: "user", target_id: of.a.people.employee.id });
    });
  });

  it("begins once for each press, and not when there is nothing", async () => {
    await start(async (query, of) => {
      const { owner } = of.a.people;
      const id = randomUUID();
      await begin(query, of, owner, { id });
      await begin(query, of, owner, { id });
      expect(await query("select from public.export_jobs")).toHaveLength(1);
      expect(await no(query, of, owner, { hour: 12 })).toBe("nothing");
      expect(await no(query, of, owner, { format: "exe" })).toBe("invalid: format");
      expect(await no(query, of, owner, { hour: 24 })).toBe("invalid: hour");
      await begin(query, of, owner);
      await begin(query, of, owner);
      expect(await no(query, of, owner)).toBe("too_many");
    });
  });

  it("is made in the background, with a link for the one who asked and still may", async () => {
    await start(async (query, of) => {
      const { owner, admin } = of.a.people;
      await give(query, admin, "media.export", "screenshots.view", "recordings.view");
      await begin(query, of, admin, { clips: true });
      const job = (await take(query))!;
      expect(job).toMatchObject({ kind: "media", format: "zip" });
      const found = await files(query, job.id);
      expect(found.name).toBe("employee Test");
      expect(found.shots).toMatchObject([{ bytes: 1000, screen: 1, time: "11:20" }]);
      expect(found.shots[0]!.name).toMatch(/^Screenshots\/.*\/DEV-\d+\/11-20-00 screen 1$/);
      expect(found.clips).toMatchObject([{ name: "Recordings/REC-901" }]);
      await asServer(query, () => call(query, "public.export_done($1, $2, 5)", [job.id, job.path]));
      expect(await query("select person_id, event, link from public.notifications")).toEqual([
        { person_id: admin.id, event: "export_ready", link: `/rep-file-${job.id}` },
      ]);
      const open = (person: Person) => asked<Row | null>(query, person, "public.export_open($1)", [job.id]);
      expect(await open(admin)).toMatchObject({ path: job.path, report: "screenshots", format: "zip" });
      expect(await open(owner)).toBeNull();
      // Without any one of the rights it doesn't open, and the site can say what it was.
      for (const right of ["media.export", "screenshots.view", "recordings.view"]) {
        await query(
          "delete from public.role_permissions where permission = $2 and role_id = (select role_id from public.users where id = $1)",
          [admin.id, right],
        );
        expect(await open(admin), right).toMatchObject({ path: null });
        await give(query, admin, right);
      }
      expect(await open(admin)).toMatchObject({ path: job.path });
      await query("update public.export_jobs set filters = filters || jsonb_build_object('person', $1::uuid)", [
        of.b.people.employee.id,
      ]);
      expect(await open(admin)).toMatchObject({ path: null });
    });
  });

  it("has one hour or the whole day, without private time and what is no longer kept", async () => {
    await start(async (query, of) => {
      const { owner } = of.a.people;
      await query(
        `insert into public.screenshots (entity_id, device_id, person_id, location_id, area_id, taken_at, screen_no, file_path, thumb_path, bytes, reason)
         select entity_id, device_id, person_id, location_id, area_id, taken_at + n * interval '30 minutes', 1, file_path || n, thumb_path || n, 5, 'schedule'
         from public.screenshots cross join generate_series(1, 4) n where entity_id = $1`,
        [of.a.id],
      );
      const count = async (hour: number | null) => {
        await begin(query, of, owner, { hour });
        const found = await files(query, (await take(query))!.id);
        await query("delete from public.export_jobs");
        return found.shots.length;
      };
      expect(await count(11)).toBe(2);
      expect(await count(null)).toBe(5);
      await query(
        `insert into public.private_time (entity_id, device_id, sent_id, person_id, location_id, area_id, started_at, ended_at)
         select entity_id, device_id, gen_random_uuid(), person_id, location_id, area_id, min(taken_at) - interval '1 minute', min(taken_at) + interval '1 minute'
         from public.screenshots where entity_id = $1 group by 1, 2, 4, 5, 6`,
        [of.a.id],
      );
      expect(await count(null)).toBe(4);
    });
  });

  it("tells the person when it couldn't be made", async () => {
    await start(async (query, of) => {
      await begin(query, of, of.a.people.owner);
      for (let tries = 0; tries < 3; tries++) {
        expect(await take(query)).not.toBeNull();
        await query("update public.export_jobs set busy_until = now() - interval '1 second'");
      }
      expect(await take(query)).toBeNull();
      await query("select app.job_exports()");
      expect(await query("select event, link from public.notifications")).toEqual([
        { event: "export_failed", link: "/mon-shots" },
      ]);
    });
  });

  it("gives one clip at once, and notes it", async () => {
    await start(async (query, of) => {
      const { owner, admin } = of.a.people;
      const [clip] = await query("select id, file_path from public.recordings where entity_id = $1", [of.a.id]);
      const [theirs] = await query("select id from public.recordings where entity_id = $1", [of.b.id]);
      const sql = "public.recording_export($1)";
      await give(query, admin, "recordings.view");
      expect(await refused(query, admin, sql, [clip!.id])).toBe("forbidden");
      expect(await refused(query, owner, sql, [theirs!.id])).toBe("not_found");
      expect(await asked(query, owner, sql, [clip!.id])).toEqual({ path: clip!.file_path, number: "REC-901" });
      expect(
        await query("select detail from public.audit_log where entity_id = $1 and action = 'Media export'", [of.a.id]),
      ).toEqual([{ detail: "Exported recording REC-901" }]);
    });
  });
});
