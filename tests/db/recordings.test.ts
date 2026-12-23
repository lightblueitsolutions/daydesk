import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, call, createPool, refusal, trial, type Query } from "./client";
import { account, orgA, upload } from "./device-data";
import { createCustomer, createTwoCustomers, keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

/** Customer A, with someone signed in on the employee's PC and on the Shared one, both online. */
const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => {
    const a = await createCustomer(query, "Customer A", orgA);
    await query("delete from public.recordings where entity_id = $1", [a.id]);
    for (const [pc, name] of [
      [a.pcs.employee, "someone"],
      [a.pcs.stores, "counter"],
    ] as const)
      await query("update public.pcs set signed_in_account_id = $2, last_seen_at = now() where id = $1", [
        pc,
        await account(query, a, pc, name),
      ]);
    await work(query, a);
  });

const allow = (query: Query, person: Person, ...rights: string[]) =>
  query(
    `insert into public.role_permissions (entity_id, role_id, permission)
     select entity_id, role_id, unnest($2::text[]) from public.users where id = $1`,
    [person.id, rights],
  );

type Started = { id: string; number: string; seconds: number };
const startCall = "public.record_start($1, $2, $3)";
const start = (query: Query, by: Person, pc: string, seconds = 120, screen = 1) =>
  as(query, by.signIn, () => call<Started>(query, startCall, [pc, screen, seconds]));
const startRefusal = (query: Query, by: Person, pc: string, seconds: number | null = 120, screen = 1) =>
  as(query, by.signIn, () => refusal(query, `select ${startCall}`, [pc, screen, seconds]));
const stop = (query: Query, by: Person, id: string) =>
  as(query, by.signIn, () => query("select public.record_stop($1)", [id]));
/** As if it had been asked for that long ago. */
const ago = (query: Query, id: string, time: string) =>
  query(
    `update public.recordings set asked_at = asked_at - $2::interval, told_at = told_at - $2::interval,
       stopped_at = stopped_at - $2::interval where id = $1`,
    [id, time],
  );
const told = (query: Query, pc: string) =>
  call<unknown[]>(query, "(select app.commands_for(p) from public.pcs p where p.id = $1)", [pc]);

/** Asked for, and the PC has heard of it. */
const begin = async (query: Query, by: Person, pc: string, seconds = 120) => {
  const clip = await start(query, by, pc, seconds);
  await told(query, pc);
  return clip;
};
/** The PC in Stores as a Multi-user one, as if it had always been that. */
const forSeveral = async (query: Query, a: Customer) => {
  await query("update public.pcs set pc_use = 'multi_user' where id = $1", [a.pcs.stores]);
  await query("delete from public.pc_assignments where pc_id = $1 and ends_at is not null", [a.pcs.stores]);
};
/** Someone signs in to Windows there: with an account that is known already, with a new one, or nobody. */
const signedIn = async (query: Query, a: Customer, pc: string, name: string | null, person?: Person) => {
  const [known] = await query<{ id: string }>("select id from public.pc_accounts where pc_id = $1 and name = $2", [
    pc,
    name,
  ]);
  await query("update public.pcs set signed_in_account_id = $2 where id = $1", [
    pc,
    known?.id ?? (name && (await account(query, a, pc, name, person))),
  ]);
};

type Clip = Partial<{ at: Date; account: string; seconds: number; screen: number; bytes: number }>;
const linkCall = "public.device_clip_link($1, $2, $3, $4, $5, $6, $7)";
const linkValues = (pc: string, id: string, clip: Clip) => [
  keyOf(orgA, pc),
  id,
  clip.at ?? new Date(),
  printOf(clip.account ?? (pc === "stores" ? "counter" : "someone")),
  clip.seconds ?? 118,
  clip.screen ?? 1,
  clip.bytes ?? 9_000_000,
];
const link = (query: Query, pc: string, id: string, clip: Clip = {}) =>
  as(query, null, () => call<{ done: boolean; path?: string }>(query, linkCall, linkValues(pc, id, clip)));
const linkRefusal = (query: Query, pc: string, id: string, clip: Clip = {}) =>
  as(query, null, () => refusal(query, `select ${linkCall}`, linkValues(pc, id, clip)));
const done = (query: Query, pc: string, id: string) =>
  as(query, null, () =>
    call<{ saved: boolean }>(query, "public.device_media_done($1, $2)", [keyOf(orgA, pc), id]).then((it) => it.saved),
  );

type Listed = {
  id: string;
  number: string;
  at: string;
  time_zone: string;
  pc: string;
  person: string | null;
  seconds: number | null;
  state: string;
  pc_offline: boolean;
  reason: string;
  by: string | null;
};
const list = (query: Query, by: Person, page = 1) =>
  as(query, by.signIn, () => call<{ found: number; clips: Listed[] }>(query, "public.recordings_list($1)", [page]));
const open = (query: Query, by: Person, id: string) =>
  as(query, by.signIn, () => call<string>(query, "public.recording_open($1)", [id]));
const openRefusal = (query: Query, by: Person, id: string) =>
  as(query, by.signIn, () => refusal(query, "select public.recording_open($1)", [id]));
const waiting = async (query: Query) =>
  (await query<{ path: string }>("select path from app.old_files order by path")).map(({ path }) => path);

describe("Record", () => {
  it("tells the PC once, until the clip is there, and writes to the audit trail", async () => {
    await withCustomer(async (query, a) => {
      const clip = await start(query, a.people.owner, a.pcs.employee, 120, 2);
      expect(clip).toEqual({ id: expect.any(String), number: expect.stringMatching(/^REC-\d{3}$/), seconds: 120 });
      expect((await list(query, a.people.owner)).clips[0]!.state).toBe("waiting");
      const command = { name: "record", id: clip.id, screen: 2, seconds: 120, stop: false };
      expect(await told(query, a.pcs.employee)).toEqual([command]);
      expect(await told(query, a.pcs.stores)).toEqual([]);
      expect((await list(query, a.people.owner)).clips[0]!.state).toBe("running");
      const checkIn = await as(query, null, () =>
        call<{ commands: unknown[] }>(
          query,
          "public.device_check_in(device_key => $1, settings_version => null, program_version => '0.2.0', pc_clock => now(), account => $2)",
          [keyOf(orgA, "employee"), { name: "someone", fingerprint: printOf("someone") }],
        ),
      );
      expect(checkIn.commands).toEqual([command]);
      const [entry] = await query(
        "select actor_id, detail from public.audit_log where entity_id = $1 and action = 'Recording'",
        [a.id],
      );
      expect(entry).toEqual({ actor_id: a.people.owner.id, detail: `Recorded PC-001 from live view (${clip.number})` });
      expect((await list(query, a.people.owner)).clips).toMatchObject([
        { number: clip.number, state: "running", seconds: null, person: "employee Test", by: "owner Test" },
      ]);

      expect(await link(query, "employee", clip.id)).toEqual({
        done: false,
        path: expect.stringMatching(new RegExp(`^${a.id}/${a.pcs.employee}/\\d{4}-\\d{2}/[0-9a-f-]{36}\\.mp4$`)),
      });
      expect(await done(query, "employee", clip.id)).toBe(true);
      expect(await done(query, "employee", clip.id)).toBe(true);
      expect(await link(query, "employee", clip.id)).toEqual({ done: true });
      expect(await told(query, a.pcs.employee)).toEqual([]);
      expect(await list(query, a.people.owner)).toMatchObject({
        found: 1,
        clips: [
          {
            number: clip.number,
            state: "saved",
            seconds: 118,
            pc: "PC-001",
            person: "employee Test",
            reason: "live_view",
            by: "owner Test",
            time_zone: "Asia/Kolkata",
          },
        ],
      });
    });
  });

  it("makes one clip for two triggers at once, of 10 minutes at most", async () => {
    await withCustomer(async (query, a) => {
      await allow(query, a.people.lead, "live.start");
      const first = await begin(query, a.people.owner, a.pcs.employee);
      await ago(query, first.id, "40 seconds");
      expect(await start(query, a.people.lead, a.pcs.employee)).toEqual({ ...first, seconds: 160 });
      // A shorter one doesn't cut it short.
      expect((await start(query, a.people.owner, a.pcs.employee, 10)).seconds).toBe(160);
      await ago(query, first.id, "40 seconds");
      expect((await start(query, a.people.owner, a.pcs.employee, 600)).seconds).toBe(600);
      expect(await told(query, a.pcs.employee)).toMatchObject([{ id: first.id, seconds: 600 }]);
      // The PC asks each minute, so it wouldn't hear in time that a clip which is nearly over goes on. The next one follows it.
      await ago(query, first.id, "8 minutes");
      const next = await start(query, a.people.owner, a.pcs.employee);
      expect(next.id).not.toBe(first.id);
      expect(await told(query, a.pcs.employee)).toMatchObject([
        { id: first.id, seconds: 600 },
        { id: next.id, seconds: 120 },
      ]);
    });
  });

  it("counts from when the PC hears of it, and gives up after 3 minutes", async () => {
    await withCustomer(async (query, a) => {
      const slow = await start(query, a.people.owner, a.pcs.employee, 60);
      await ago(query, slow.id, "50 seconds");
      expect(await told(query, a.pcs.employee)).toMatchObject([{ id: slow.id }]);
      await query("update public.recordings set told_at = told_at - interval '50 seconds' where id = $1", [slow.id]);
      expect(await told(query, a.pcs.employee)).toMatchObject([{ id: slow.id }]);
      await query("update public.recordings set told_at = told_at - interval '20 seconds' where id = $1", [slow.id]);
      expect(await told(query, a.pcs.employee)).toEqual([]);
      expect((await list(query, a.people.owner)).clips[0]!.state).toBe("sending");

      const unheard = await start(query, a.people.owner, a.pcs.stores);
      await ago(query, unheard.id, "4 minutes");
      expect(await told(query, a.pcs.stores)).toEqual([]);
      await query("select app.job_recordings()");
      expect(await query("select state from public.recordings where id = $1", [unheard.id])).toEqual([
        { state: "failed" },
      ]);
    });
  });

  it("ends when nobody needs it any more, and each end is in the audit trail", async () => {
    await withCustomer(async (query, a) => {
      const { owner, lead } = a.people;
      await allow(query, lead, "live.start");
      const clip = await begin(query, owner, a.pcs.employee, 300);
      await stop(query, lead, clip.id);
      expect(await told(query, a.pcs.employee)).toMatchObject([{ id: clip.id, stop: false, seconds: 300 }]);
      await ago(query, clip.id, "30 seconds");
      await start(query, lead, a.pcs.employee, 120);
      // The first one leaves. The other still gets what they asked for, and no more.
      await stop(query, owner, clip.id);
      expect(await told(query, a.pcs.employee)).toMatchObject([{ id: clip.id, stop: false, seconds: 150 }]);
      await stop(query, lead, clip.id);
      await stop(query, lead, clip.id);
      expect(await told(query, a.pcs.employee)).toMatchObject([{ id: clip.id, stop: true }]);
      expect(
        await query(
          `select actor_id from public.audit_log where entity_id = $1 and action = 'Recording'
             and detail = $2 order by actor_id`,
          [a.id, `Stopped recording PC-001 (${clip.number})`],
        ),
      ).toEqual([owner.id, lead.id].sort().map((actor_id) => ({ actor_id })));
      expect((await start(query, owner, a.pcs.employee)).id).not.toBe(clip.id);
      expect(await link(query, "employee", clip.id, { seconds: 9 })).toMatchObject({ done: false });
      expect(await done(query, "employee", clip.id)).toBe(true);
    });
  });

  it("is still kept whole when the PC had no internet and didn't hear that it could end", async () => {
    await withCustomer(async (query, a) => {
      const clip = await begin(query, a.people.owner, a.pcs.employee, 300);
      await ago(query, clip.id, "30 seconds");
      await stop(query, a.people.owner, clip.id);
      await ago(query, clip.id, "10 minutes");
      const at = new Date(Date.now() - 10 * 60_000);
      expect(await linkRefusal(query, "employee", clip.id, { at, seconds: 311 })).toBe("invalid");
      expect(await link(query, "employee", clip.id, { at, seconds: 300 })).toMatchObject({ done: false });
    });
  });

  it("can still be ended while it waits for the one before it", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const first = await begin(query, owner, a.pcs.employee);
      await ago(query, first.id, "55 seconds");
      const next = await begin(query, owner, a.pcs.employee, 30);
      expect(next.id).not.toBe(first.id);
      for (const { id } of [first, next]) await ago(query, id, "40 seconds");
      expect((await list(query, owner)).clips.map(({ state }) => state)).toEqual(["waiting", "running"]);
      for (const { id } of [first, next]) await ago(query, id, "30 seconds");
      expect(await told(query, a.pcs.employee)).toMatchObject([{ id: next.id, stop: false }]);
      await stop(query, owner, next.id);
      expect(await told(query, a.pcs.employee)).toMatchObject([{ id: next.id, stop: true }]);
    });
  });

  it("isn't made at all when it is ended before the PC heard of it", async () => {
    await withCustomer(async (query, a) => {
      const clip = await start(query, a.people.owner, a.pcs.employee);
      await stop(query, a.people.owner, clip.id);
      expect(await told(query, a.pcs.employee)).toEqual([]);
      expect(await linkRefusal(query, "employee", clip.id)).toBe("invalid");
      expect((await list(query, a.people.owner)).clips[0]!.state).toBe("failed");
    });
  });

  it("shows only the person for whom it was asked", async () => {
    await withCustomer(async (query, a) => {
      const { owner, employee } = a.people;
      await forSeveral(query, a);
      // Someone else comes before the PC hears of it.
      await signedIn(query, a, a.pcs.stores, "asha", employee);
      const early = await start(query, owner, a.pcs.stores);
      await signedIn(query, a, a.pcs.stores, "counter");
      expect(await told(query, a.pcs.stores)).toEqual([]);
      await signedIn(query, a, a.pcs.stores, "asha", employee);
      expect(await told(query, a.pcs.stores)).toMatchObject([{ id: early.id, stop: false }]);
      // Someone else comes while it runs.
      await signedIn(query, a, a.pcs.stores, "counter");
      const next = await start(query, owner, a.pcs.stores);
      expect(next.id).not.toBe(early.id);
      expect(await told(query, a.pcs.stores)).toMatchObject([
        { id: early.id, stop: true },
        { id: next.id, stop: false },
      ]);
      // And while nobody is signed in.
      await signedIn(query, a, a.pcs.stores, null);
      expect(await told(query, a.pcs.stores)).toMatchObject([{ stop: true }, { id: next.id, stop: true }]);
      expect(await linkRefusal(query, "stores", early.id, { account: "counter", seconds: 20 })).toBe("invalid");
      expect(
        (
          await query(
            "select actor_name, detail from public.audit_log where entity_id = $1 and detail like 'Stopped%'",
            [a.id],
          )
        ).map(({ actor_name, detail }) => [actor_name, detail]),
      ).toEqual(
        expect.arrayContaining(
          [early, next].map(({ number }) => [
            "DayDesk",
            `Stopped recording PC-002, because the person it was asked for can't be recorded there now (${number})`,
          ]),
        ),
      );
      expect(await link(query, "stores", early.id, { account: "asha", seconds: 20 })).toMatchObject({ done: false });
    });
  });

  it("leaves a private account on an employee's own PC alone", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.pc_assignments set ownership = 'employee' where pc_id = $1", [a.pcs.employee]);
      expect(await startRefusal(query, a.people.owner, a.pcs.employee)).toBe("not_found");
      await query("update public.pc_accounts set is_work_account = true where pc_id = $1", [a.pcs.employee]);
      expect((await start(query, a.people.owner, a.pcs.employee)).number).toMatch(/^REC-/);
    });
  });

  it("ends when the customer's recording stops", async () => {
    await withCustomer(async (query, a) => {
      const clip = await begin(query, a.people.owner, a.pcs.employee);
      await query(
        "update public.entities set status = 'locked', locked_at = now() - interval '16 days' where id = $1",
        [a.id],
      );
      expect(await told(query, a.pcs.employee)).toMatchObject([{ id: clip.id, stop: true }]);
      expect(await linkRefusal(query, "employee", clip.id)).toBe("invalid");
    });
  });

  it("ends when the PC may no longer be recorded", async () => {
    await withCustomer(async (query, a) => {
      const clip = await begin(query, a.people.owner, a.pcs.employee);
      await query("update public.users set is_monitored = false where id = $1", [a.people.employee.id]);
      expect(await told(query, a.pcs.employee)).toMatchObject([{ id: clip.id, stop: true }]);
      expect(await linkRefusal(query, "employee", clip.id)).toBe("invalid");
    });
  });

  it("needs the right to live view, someone whom the caller sees, and a PC that is online and records", async () => {
    await withCustomer(async (query, a) => {
      const { owner, admin, lead } = a.people;
      expect(await startRefusal(query, admin, a.pcs.employee)).toBe("forbidden");
      await allow(query, lead, "live.start");
      expect((await start(query, lead, a.pcs.employee)).number).toMatch(/^REC-/);
      await query("delete from public.team_members where user_id = $1", [a.people.employee.id]);
      expect(await startRefusal(query, lead, a.pcs.employee)).toBe("not_found");
      for (const [seconds, screen] of [
        [0, 1],
        [601, 1],
        [null, 1],
        [120, 17],
      ] as const)
        expect(await startRefusal(query, owner, a.pcs.employee, seconds, screen)).toBe("invalid");
      expect(await startRefusal(query, owner, randomUUID())).toBe("not_found");
      expect(await startRefusal(query, owner, a.pcs.unassigned)).toBe("not_found");
      await query("update public.pcs set last_seen_at = now() - interval '3 minutes' where id = $1", [a.pcs.stores]);
      expect(await startRefusal(query, owner, a.pcs.stores)).toBe("offline");
      await query("update public.users set is_monitored = false where id = $1", [a.people.employee.id]);
      expect(await startRefusal(query, owner, a.pcs.employee)).toBe("not_found");
    });
  });
});

describe("a clip from a PC", () => {
  it("must be one that was asked for, about that long, and made then", async () => {
    await withCustomer(async (query, a) => {
      const { id } = await start(query, a.people.owner, a.pcs.employee);
      // The PC can't have it yet.
      expect(await linkRefusal(query, "employee", id)).toBe("invalid");
      await told(query, a.pcs.employee);
      expect(await linkRefusal(query, "employee", randomUUID())).toBe("invalid");
      expect(await linkRefusal(query, "stores", id)).toBe("invalid");
      const wrong: Clip[] = [
        { seconds: 0 },
        { seconds: 201 },
        { seconds: 611 },
        { screen: 0 },
        { bytes: 0 },
        { bytes: 200_000_001 },
        { at: new Date(Date.now() - 120_000) },
        { at: new Date(Date.now() + 720_000) },
      ];
      for (const clip of wrong)
        expect(await linkRefusal(query, "employee", id, clip), JSON.stringify(clip)).toBe("invalid");
    });
  });

  it("fails when the PC goes offline, and is still saved when it arrives later", async () => {
    await withCustomer(async (query, a) => {
      const { id } = await begin(query, a.people.owner, a.pcs.employee);
      const stateAfter = async (time: string) => {
        await ago(query, id, time);
        await query("select app.job_recordings()");
        const [clip] = (await list(query, a.people.owner)).clips;
        return [clip!.state, clip!.pc_offline];
      };
      await query("update public.pcs set last_seen_at = now() - interval '14 minutes' where id = $1", [a.pcs.employee]);
      expect(await stateAfter("11 minutes")).toEqual(["sending", false]);
      expect(await stateAfter("2 minutes")).toEqual(["failed", true]);
      expect(await told(query, a.pcs.employee)).toEqual([]);
      expect(await openRefusal(query, a.people.owner, id)).toBe("not_found");
      await link(query, "employee", id, { at: new Date(Date.now() - 14 * 60_000) });
      expect(await done(query, "employee", id)).toBe(true);
      expect((await list(query, a.people.owner)).clips[0]).toMatchObject({ state: "saved", pc_offline: false });
    });
  });

  it("fails without a word about the internet when the PC was there all the time", async () => {
    await withCustomer(async (query, a) => {
      const { id } = await begin(query, a.people.owner, a.pcs.employee);
      await ago(query, id, "15 minutes");
      await query("select app.job_recordings()");
      expect((await list(query, a.people.owner)).clips[0]).toMatchObject({ state: "failed", pc_offline: false });
    });
  });

  it("isn't kept when a minute of it was Private time, whichever arrives first", async () => {
    await withCustomer(async (query, a) => {
      const [early, late] = [
        await begin(query, a.people.owner, a.pcs.employee),
        await begin(query, a.people.owner, a.pcs.stores),
      ];
      const from = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 10 * 60_000);
      for (const { id } of [early, late]) await ago(query, id, "10 minutes");
      const clip = { at: new Date(from.getTime() + 30_000), seconds: 90 };
      const place = await link(query, "employee", early.id, clip);
      expect(await done(query, "employee", early.id)).toBe(true);
      const second = (name: string) => [
        {
          at: new Date(from.getTime() + 60_000).toISOString(),
          account: printOf(name),
          state: "private",
          keys: 0,
          clicks: 0,
          mouse: false,
        },
      ];
      await upload(query, "employee", { minutes: second("someone") });
      const [gone] = await query(
        "select state, file_path, started_at, seconds, bytes from public.recordings where id = $1",
        [early.id],
      );
      expect(gone).toEqual({ state: "failed", file_path: null, started_at: null, seconds: null, bytes: null });
      expect(await waiting(query)).toEqual([place.path]);
      expect(await linkRefusal(query, "employee", early.id, clip)).toBe("invalid");

      await link(query, "stores", late.id, clip);
      await upload(query, "stores", { minutes: second("counter") });
      expect(await linkRefusal(query, "stores", late.id, clip)).toBe("invalid");
      expect(
        await as(query, null, () =>
          refusal(query, "select public.device_media_done($1, $2)", [keyOf(orgA, "stores"), late.id]),
        ),
      ).toBe("invalid");
      // The minute after it doesn't touch it.
      expect((await link(query, "stores", late.id, { ...clip, seconds: 30 })).done).toBe(false);
    });
  });

  it("isn't kept when someone else was at the PC during it", async () => {
    await withCustomer(async (query, a) => {
      await forSeveral(query, a);
      const clip = await begin(query, a.people.owner, a.pcs.stores);
      await ago(query, clip.id, "10 minutes");
      await account(query, a, a.pcs.stores, "asha", a.people.employee);
      const from = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 10 * 60_000);
      const place = await link(query, "stores", clip.id, { at: from, seconds: 120 });
      expect(await done(query, "stores", clip.id)).toBe(true);
      const minute = (n: number, name: string) => ({
        at: new Date(from.getTime() + n * 60_000).toISOString(),
        account: printOf(name),
        state: "active",
        keys: 1,
        clicks: 1,
        mouse: true,
      });
      const state = async () => (await query("select state from public.recordings where id = $1", [clip.id]))[0]!.state;
      await upload(query, "stores", { minutes: [minute(0, "counter"), minute(2, "asha")] });
      expect(await state()).toBe("saved");
      await upload(query, "stores", { minutes: [minute(1, "asha")] });
      expect(await state()).toBe("failed");
      expect(await waiting(query)).toEqual([place.path]);
    });
  });

  it.each([
    ["two minutes that it nearly fills", 5, 114, ["asha", "asha"], false],
    ["a short clip in one minute", 5, 20, ["asha", "counter"], false],
    ["a short clip over two minutes", 50, 20, ["asha", "asha"], false],
    ["only a little of the last minute", 0, 80, ["counter", "asha"], true],
    ["only a little of the first minute", 40, 80, ["asha", "counter", "counter"], true],
  ])("may touch someone else's minute, but not show them: %s", async (_, second, seconds, names, kept) => {
    await withCustomer(async (query, a) => {
      await forSeveral(query, a);
      const clip = await begin(query, a.people.owner, a.pcs.stores);
      await ago(query, clip.id, "10 minutes");
      await account(query, a, a.pcs.stores, "asha", a.people.employee);
      const from = Math.floor(Date.now() / 60_000) * 60_000 - 10 * 60_000;
      await upload(query, "stores", {
        minutes: names.map((name, n) => ({
          at: new Date(from + n * 60_000).toISOString(),
          account: printOf(name),
          state: "active",
          keys: 1,
          clicks: 1,
          mouse: true,
        })),
      });
      const ask = kept ? link : linkRefusal;
      expect(await ask(query, "stores", clip.id, { at: new Date(from + second * 1000), seconds })).toEqual(
        kept ? { done: false, path: expect.any(String) } : "invalid",
      );
    });
  });

  it.each(["active", "private"])(
    "isn't kept when an %s minute of it was refused, whichever arrives first",
    async (state) => {
      await withCustomer(async (query, a) => {
        // Asha isn't monitored.
        await forSeveral(query, a);
        await account(query, a, a.pcs.stores, "asha", a.people.employee);
        await query("update public.users set is_monitored = false where id = $1", [a.people.employee.id]);
        const from = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 10 * 60_000);
        const clip = await begin(query, a.people.owner, a.pcs.stores);
        await ago(query, clip.id, "10 minutes");
        await link(query, "stores", clip.id, { at: from, seconds: 100 });
        const { refused_minutes } = await upload(query, "stores", {
          minutes: [{ at: from.toISOString(), account: printOf("asha"), state, keys: 0, clicks: 0, mouse: false }],
        });
        expect(refused_minutes).toHaveLength(1);
        expect(
          await as(query, null, () =>
            refusal(query, "select public.device_media_done($1, $2)", [keyOf(orgA, "stores"), clip.id]),
          ),
        ).toBe("invalid");
        expect(await linkRefusal(query, "stores", clip.id, { at: from, seconds: 100 })).toBe("invalid");
        await query("update app.refused_minutes set minute_at = minute_at - interval '11 days'");
        await query("select app.job_files()");
        expect(await query("select 1 from app.refused_minutes where pc_id = $1", [a.pcs.stores])).toEqual([]);
      });
    },
  );

  it("goes for Private time in a minute that isn't kept too", async () => {
    await withCustomer(async (query, a) => {
      const clip = await begin(query, a.people.owner, a.pcs.employee);
      await ago(query, clip.id, "10 minutes");
      const at = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 10 * 60_000);
      await link(query, "employee", clip.id, { at, seconds: 90 });
      await done(query, "employee", clip.id);
      await query("update public.users set is_monitored = false where id = $1", [a.people.employee.id]);
      await upload(query, "employee", {
        minutes: [
          { at: at.toISOString(), account: printOf("someone"), state: "private", keys: 0, clicks: 0, mouse: false },
        ],
      });
      expect(await query("select state from public.recordings where id = $1", [clip.id])).toEqual([
        { state: "failed" },
      ]);
      expect(
        await query("select 1 from public.activity_minutes where pc_id = $1 and minute_at = $2", [a.pcs.employee, at]),
      ).toEqual([]);
    });
  });

  it("gets a new day to arrive each time the PC asks for its place", async () => {
    await withCustomer(async (query, a) => {
      const { id } = await begin(query, a.people.owner, a.pcs.employee);
      const place = await link(query, "employee", id);
      await query("update app.uploads set started_at = started_at - interval '23 hours'");
      expect(await link(query, "employee", id)).toEqual(place);
      expect(
        await query("select started_at > now() - interval '1 minute' as fresh from app.uploads where media_id = $1", [
          id,
        ]),
      ).toEqual([{ fresh: true }]);
    });
  });

  it("that never came gives its place back", async () => {
    await withCustomer(async (query, a) => {
      const { id } = await begin(query, a.people.owner, a.pcs.employee);
      const place = await link(query, "employee", id);
      await query("update app.uploads set started_at = started_at - interval '25 hours'");
      await query("select app.job_files()");
      expect(await waiting(query)).toEqual([place.path]);
      expect(await done(query, "employee", id)).toBe(false);
    });
  });
});

describe("the list of recordings", () => {
  /** A clip that has arrived. */
  const make = async (query: Query, a: Customer, pc: "employee" | "stores") => {
    const { id } = await begin(query, a.people.owner, a.pcs[pc]);
    await link(query, pc, id);
    await done(query, pc, id);
    return id;
  };

  it("needs its own right, and shows only whom the reader may see", async () => {
    await withCustomer(async (query, a) => {
      const { owner, admin, lead } = a.people;
      const [own, shared] = [await make(query, a, "employee"), await make(query, a, "stores")];
      await allow(query, admin, "screenshots.view", "live.start");
      expect(await as(query, admin.signIn, () => refusal(query, "select public.recordings_list()"))).toBe("forbidden");
      expect(await openRefusal(query, admin, own)).toBe("forbidden");
      expect((await list(query, owner)).clips.map(({ person }) => person).sort()).toEqual(
        ["employee Test", null].sort(),
      );
      await allow(query, lead, "recordings.view");
      await query(`create or replace function app.my_scope_area_ids() returns uuid[] language sql stable
        as $$ select case when app.my_user_id() = '${lead.id}' then '{}'::uuid[]
          else array(select id from public.areas) end $$`);
      const rows = () => as(query, lead.signIn, () => query("select id from public.recordings"));
      expect(await list(query, lead)).toMatchObject({ found: 1, clips: [{ id: own }] });
      expect(await rows()).toEqual([{ id: own }]);
      expect(await openRefusal(query, lead, shared)).toBe("not_found");
      await query("delete from public.team_members where user_id = $1", [a.people.employee.id]);
      expect(await list(query, lead)).toEqual({ found: 0, clips: [] });
      expect(await openRefusal(query, lead, own)).toBe("not_found");
      expect(await rows()).toEqual([]);
    });
  });

  it("writes each opening to the audit trail", async () => {
    await withCustomer(async (query, a) => {
      const id = await make(query, a, "employee");
      expect(await open(query, a.people.owner, id)).toMatch(/\.mp4$/);
      const [clip] = (await list(query, a.people.owner)).clips;
      expect(
        await query(
          "select actor_id, detail from public.audit_log where entity_id = $1 and action = 'Recording viewed'",
          [a.id],
        ),
      ).toEqual([{ actor_id: a.people.owner.id, detail: clip!.number }]);
    });
  });

  it("shows 50 at a time, and none older than 6 months", async () => {
    await withCustomer(async (query, a) => {
      const id = await make(query, a, "employee");
      await query(
        `insert into public.recordings (entity_id, sequence, pc_id, person_id, location_id, area_id, screen_no, asked_at,
           wanted_seconds, state, reason, by_user)
         select entity_id, 500 + n, pc_id, person_id, location_id, area_id, 1, asked_at - n * interval '1 hour', 120, 'failed',
           reason, by_user from public.recordings, generate_series(1, 54) n where id = $1`,
        [id],
      );
      const first = await list(query, a.people.owner);
      expect([first.found, first.clips.length, first.clips[0]!.id]).toEqual([55, 50, id]);
      expect((await list(query, a.people.owner, 2)).clips.map(({ number }) => number)).toEqual(
        [50, 51, 52, 53, 54].map((n) => `REC-${500 + n}`),
      );
      await query("update public.recordings set asked_at = asked_at - interval '7 months' where entity_id = $1", [
        a.id,
      ]);
      expect(await list(query, a.people.owner)).toEqual({ found: 0, clips: [] });
      expect(await openRefusal(query, a.people.owner, id)).toBe("not_found");
    });
  });

  it("can't reach another customer", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      const [theirs] = await query<{ id: string }>("select id from public.recordings where entity_id = $1", [b.id]);
      expect(await openRefusal(query, a.people.owner, theirs!.id)).toBe("not_found");
      expect(await startRefusal(query, a.people.owner, b.pcs.employee)).toBe("not_found");
      expect((await list(query, a.people.owner)).clips.map(({ id }) => id)).not.toContain(theirs!.id);
    });
  });
});
