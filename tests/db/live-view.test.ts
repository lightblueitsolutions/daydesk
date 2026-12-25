import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, call, createPool, refusal, trial, type Query } from "./client";
import { account, allow, forSeveral, orgA, signedIn, upload, withDevicesOn } from "./device-data";
import { createTwoCustomers, keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) => withDevicesOn(pool, work);

type Started = { id: string; deviceId: string; sound: boolean; screens: number };
const startCall = "public.live_start($1, $2)";
const start = (query: Query, by: Person, devices: string[], wall = false) =>
  as(query, by.signIn, () => call<Started[]>(query, startCall, [devices, wall]));
const startRefusal = (query: Query, by: Person, devices: string[], wall = false) =>
  as(query, by.signIn, () => refusal(query, `select ${startCall}`, [devices, wall]));
const watch = async (query: Query, by: Person, device: string) => (await start(query, by, [device]))[0]!.id;
const ask = <T>(query: Query, by: Person, sql: string, ...values: unknown[]) =>
  as(query, by.signIn, () => call<T>(query, sql, values));
const askRefusal = (query: Query, by: Person, sql: string, ...values: unknown[]) =>
  as(query, by.signIn, () => refusal(query, `select ${sql}`, values));

type Look = {
  id: string;
  ended?: string;
  secondsLeft: number;
  video: boolean;
  screen: number;
  answerNo: number;
  answer: string | null;
  noVideo: boolean;
  pictures: { screen: number; path: string; at: string }[];
  recording: string | null;
  shotsWaiting: number;
  shotsLost: number;
};
const looks = (query: Query, by: Person, ids: string[]) => ask<Look[]>(query, by, "public.live_look($1)", ids);
const look = async (query: Query, by: Person, id: string) => (await looks(query, by, [id]))[0]!;
const offer = "v=0 the browser's half";
const answer = "v=0 the device's half";
const send = (query: Query, by: Person, id: string, text = offer) =>
  ask<number>(query, by, "public.live_offer($1, $2)", id, text);

type Command = { name: string; id: string } & Record<string, unknown>;
const told = (query: Query, device: string) =>
  call<Command[]>(query, "(select app.live_commands(p) from public.devices p where p.id = $1)", [device]);

const nameOf = (device: string) => (device === "stores" ? "counter" : "someone");
type Reply = {
  id: string;
  account?: string;
  offerNo?: number;
  answer?: string;
  refused?: string;
};
const replyCall = "public.device_live_answer($1, $2, $3, $4, $5, $6)";
const replyValues = (device: string, { id, ...said }: Reply) => [
  keyOf(orgA, device),
  id,
  printOf(said.account ?? nameOf(device)),
  said.offerNo ?? null,
  said.answer ?? null,
  said.refused ?? null,
];
const reply = (query: Query, device: string, said: Reply) =>
  as(query, null, () => call<{ go_on: boolean }>(query, replyCall, replyValues(device, said)).then((it) => it.go_on));
const replyRefusal = (query: Query, device: string, said: Reply) =>
  as(query, null, () => refusal(query, `select ${replyCall}`, replyValues(device, said)));

type Places = { go_on: boolean; places?: { screen: number; path: string; bytes: number }[] };
const showCall = "public.device_live_pictures($1, $2, $3, $4, $5)";
const show = (
  query: Query,
  device: string,
  id: string,
  pictures: object[],
  sent: object[] = [],
  who = nameOf(device),
) =>
  as(query, null, () =>
    call<Places>(query, showCall, [
      keyOf(orgA, device),
      id,
      printOf(who),
      JSON.stringify(sent),
      JSON.stringify(pictures),
    ]),
  );

/** Views of the device that others opened. They last as long as real ones. */
const openViews = (query: Query, viewer: Person, device: string, many: number) =>
  query(
    `with s as (insert into public.live_view_sessions (entity_id, device_id, person_id, location_id, area_id, viewer_id, kind)
       select entity_id, id, person_id, location_id, area_id, $2, 'video' from public.devices, generate_series(1, $3) where id = $1
       returning id)
     insert into app.live_links (session_id, is_video) select id, true from s`,
    [device, viewer.id, many],
  );
const screenshotsOff = (query: Query, a: Customer, person: Person) =>
  query(
    "insert into public.capture_settings (entity_id, level, person_id, shot_minutes, shots_off) values ($1, 'person', $2, 5, true)",
    [a.id, person.id],
  );

const audit = async (query: Query, a: Customer) =>
  (
    await query<{ actor_id: string; detail: string }>(
      "select actor_id, detail from public.audit_log where entity_id = $1 and action = 'Live view'",
      [a.id],
    )
  )
    .map(({ actor_id, detail }) => [actor_id, detail])
    .sort((one, other) => one[1]!.localeCompare(other[1]!));
/** As if that long had passed. */
const later = async (query: Query, time: string) => {
  await query(
    `update public.live_view_sessions set started_at = started_at - $1::interval, ends_at = ends_at - $1::interval
     where ended_at is null`,
    [time],
  );
  await query("update app.live_links set seen_at = seen_at - $1::interval", [time]);
  await query("update app.asked_shots set asked_at = asked_at - $1::interval", [time]);
};

describe("one device as video", () => {
  it("connects the browser and the device through its check-in, and leaves nothing behind", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const [live] = await start(query, owner, [a.devices.employee]);
      expect(live).toEqual({ id: expect.any(String), deviceId: a.devices.employee, sound: false, screens: 1 });
      const { id } = live!;
      // There is nothing to answer yet.
      expect(await told(query, a.devices.employee)).toEqual([]);
      expect(await send(query, owner, id)).toBe(1);
      const command = { name: "live_start", id, video: true, screen: 1, seconds: 300, sound: false, offerNo: 1 };
      expect(await told(query, a.devices.employee)).toEqual([{ ...command, offer }]);
      expect(await told(query, a.devices.stores)).toEqual([]);
      expect(await look(query, owner, id)).toMatchObject({ secondsLeft: 300, answerNo: 0, answer: null, video: true });

      expect(await reply(query, "employee", { id, offerNo: 1, answer })).toBe(true);
      expect(await look(query, owner, id)).toMatchObject({ answerNo: 1, answer });
      expect(await told(query, a.devices.employee)).toEqual([command]);

      await ask(query, owner, "public.live_show($1, $2, $3)", id, 2, true);
      expect(await told(query, a.devices.employee)).toEqual([{ ...command, screen: 2 }]);

      await later(query, "151 seconds");
      await query("update app.live_links set seen_at = now()");
      await ask(query, owner, "public.live_end($1)", [id]);
      expect(await told(query, a.devices.employee)).toEqual([]);
      expect(await reply(query, "employee", { id, offerNo: 1, answer })).toBe(false);
      expect(await look(query, owner, id)).toEqual({ id, ended: "viewer" });
      expect(await query("select 1 from app.live_links where session_id = $1", [id])).toEqual([]);
      expect(await audit(query, a)).toEqual([
        [owner.id, "Started watching DEV-001"],
        [owner.id, "Stopped watching DEV-001 after 02:31"],
      ]);
    });
  });

  it("the check-in carries it, with the name of the device's own channel, which changes with its key", async () => {
    await withCustomer(async (query, a) => {
      const id = await watch(query, a.people.owner, a.devices.employee);
      await send(query, a.people.owner, id);
      const checkIn = (key: string) =>
        as(query, null, () =>
          call<{ wake_channel: string; commands?: Command[] }>(
            query,
            "public.device_check_in(device_key => $1, settings_version => null, program_version => '0.3.0', device_clock => now(), account => $2)",
            [key, { name: "someone", fingerprint: printOf("someone") }],
          ),
        );
      const first = await checkIn(keyOf(orgA, "employee"));
      expect(first.commands).toMatchObject([{ name: "live_start", id }]);
      expect(first.wake_channel).toMatch(/^[0-9a-f]{64}$/);
      expect((await checkIn(keyOf(orgA, "employee"))).wake_channel).toBe(first.wake_channel);
      const names = () =>
        asServer(query, () => call<string[]>(query, "public.wake_channels($1)", [[a.devices.employee]]));
      expect(await names()).toEqual([first.wake_channel]);
      expect(await asServer(query, () => call(query, "public.wake_channels($1)", [[id]]))).toEqual([
        first.wake_channel,
      ]);
      expect(await askRefusal(query, a.people.owner, "public.wake_channels($1)", [a.devices.employee])).toMatch(
        /permission denied/,
      );
      expect(await askRefusal(query, a.people.owner, "(select name from app.wake_channels limit 1)")).toMatch(
        /permission denied/,
      );

      await ask(query, a.people.owner, "public.device_key_cancel($1)", a.devices.employee);
      expect(await names()).toEqual([]);
      expect(
        await as(query, null, () =>
          refusal(query, "select public.device_check_in($1, null, '0.3.0', now(), null)", [keyOf(orgA, "employee")]),
        ),
      ).toBe("forbidden");
      await query(
        "insert into public.device_keys (entity_id, device_id, key_hash) values ($1, $2, app.fingerprint($3))",
        [a.id, a.devices.employee, "a new key"],
      );
      expect((await checkIn("a new key")).wake_channel).not.toBe(first.wake_channel);
    });
  });

  it("ends after 5 minutes, unless the viewer keeps watching", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const id = await watch(query, owner, a.devices.employee);
      const wait = async (time: string) => {
        await later(query, time);
        await query("update app.live_links set seen_at = now()");
      };
      await wait("4 minutes 30 seconds");
      expect((await look(query, owner, id)).secondsLeft).toBe(30);
      await ask(query, owner, "public.live_extend($1)", [id]);
      expect((await look(query, owner, id)).secondsLeft).toBe(300);
      await wait("5 minutes");
      expect(await look(query, owner, id)).toEqual({ id, ended: "time" });
      expect(await askRefusal(query, owner, "public.live_extend($1)", [id])).toBe("expired");
      expect(await askRefusal(query, owner, "public.live_offer($1, $2)", id, offer)).toBe("expired");
      expect((await audit(query, a))[1]![1]).toBe("Stopped watching DEV-001 after 09:30");
    });
  });

  it("ends by itself when the viewer's page is closed without a word, with the clip that they record", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const id = await watch(query, owner, a.devices.employee);
      const clip = await ask<{ id: string }>(query, owner, "public.record_start($1)", a.devices.employee);
      await query("select app.commands_for(p) from public.devices p where p.id = $1", [a.devices.employee]);
      await send(query, owner, id);
      expect((await look(query, owner, id)).recording).toBe(clip.id);
      await query("select app.job_live()");
      expect((await look(query, owner, id)).ended).toBeUndefined();

      await later(query, "40 seconds");
      expect(await told(query, a.devices.employee)).toEqual([]);
      await query("select app.job_live()");
      const [session] = await query(
        "select end_reason, ended_at = started_at as when_last_seen from public.live_view_sessions where id = $1",
        [id],
      );
      expect(session).toEqual({ end_reason: "gone", when_last_seen: true });
      expect(
        await query("select stopped_at is not null as stopped from public.recordings where id = $1", [clip.id]),
      ).toEqual([{ stopped: true }]);
    });
  });

  it("closing it ends the viewer's own recording, and nobody else's", async () => {
    await withCustomer(async (query, a) => {
      const { owner, lead } = a.people;
      await allow(query, lead, "live.start");
      const [mine, theirs] = [
        await watch(query, owner, a.devices.employee),
        await watch(query, lead, a.devices.employee),
      ];
      const clip = await ask<{ id: string }>(query, owner, "public.record_start($1)", a.devices.employee);
      await ask(query, lead, "public.record_start($1)", a.devices.employee);
      await ask(query, owner, "public.live_end($1)", [mine]);
      expect((await look(query, lead, theirs)).recording).toBe(clip.id);
      await ask(query, lead, "public.live_end($1)", [theirs]);
      expect(await query("select state from public.recordings where id = $1", [clip.id])).toEqual([
        { state: "failed" },
      ]);
    });
  });

  it("needs the right, someone whom the viewer sees, and a device that is on and records", async () => {
    await withCustomer(async (query, a) => {
      const { owner, admin, lead, employee } = a.people;
      expect(await startRefusal(query, admin, [a.devices.employee])).toBe("forbidden");
      await allow(query, lead, "live.start");
      const id = await watch(query, lead, a.devices.employee);
      // Only its own viewer has anything to say about it.
      expect(await looks(query, owner, [id])).toEqual([]);
      expect(await askRefusal(query, owner, "public.live_offer($1, $2)", id, offer)).toBe("expired");
      expect(await ask(query, owner, "public.live_end($1)", [id])).toEqual({ ended: [], files: [] });
      expect((await look(query, lead, id)).ended).toBeUndefined();

      expect(await startRefusal(query, owner, [])).toBe("invalid");
      expect(await startRefusal(query, owner, [a.devices.employee, a.devices.stores])).toBe("invalid");
      expect(await startRefusal(query, owner, [randomUUID()])).toBe("not_found");
      expect(await startRefusal(query, owner, [a.devices.unassigned])).toBe("not_found");
      await query("update public.devices set last_seen_at = now() - interval '3 minutes' where id = $1", [
        a.devices.stores,
      ]);
      expect(await startRefusal(query, owner, [a.devices.stores])).toBe("offline");
      await query("delete from public.team_members where user_id = $1", [employee.id]);
      expect(await startRefusal(query, lead, [a.devices.employee])).toBe("not_found");
      // A view that is open ends as soon as its viewer may no longer see the person.
      for (const call of [
        "public.live_extend(array[$1::uuid])",
        "public.capture_now($1)",
        `public.live_offer($1, 'v=0')`,
      ])
        expect(await askRefusal(query, lead, call, id), call).toBe("expired");
      expect(await look(query, lead, id)).toEqual({ id, ended: "person" });

      const mine = await watch(query, owner, a.devices.employee);
      await query("update public.users set is_monitored = false where id = $1", [employee.id]);
      expect(await startRefusal(query, owner, [a.devices.employee])).toBe("not_found");
      expect(await look(query, owner, mine)).toEqual({ id: mine, ended: "person" });
    });
  });

  it("the 26th of a company is refused, and the four-screen wall doesn't count", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      await openViews(query, a.people.employee, a.devices.employee, 24);
      const last = await watch(query, owner, a.devices.stores);
      expect(await ask(query, owner, "public.live_wall()")).toMatchObject({ open: 25 });
      await openViews(query, a.people.employee, a.devices.employee, 1);
      expect(await startRefusal(query, owner, [a.devices.employee])).toBe("limit_reached");
      expect((await look(query, owner, last)).ended).toBeUndefined();
      expect(await start(query, owner, [a.devices.employee], true)).toHaveLength(1);
      expect(await startRefusal(query, owner, [a.devices.employee])).toBe("limit_reached");
      // Pages that were closed without a word don't count for long.
      await later(query, "31 seconds");
      await watch(query, owner, a.devices.employee);
    });
  });

  it("a viewer watches one thing at a time, and a refused start changes nothing", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const first = await watch(query, owner, a.devices.employee);
      const clip = await ask<{ id: string }>(query, owner, "public.record_start($1)", a.devices.employee);
      await query("select app.commands_for(p) from public.devices p where p.id = $1", [a.devices.employee]);
      expect(await startRefusal(query, owner, [a.devices.unassigned])).toBe("not_found");
      expect((await look(query, owner, first)).ended).toBeUndefined();
      const [second] = await start(query, owner, [a.devices.stores], true);
      expect(await look(query, owner, first)).toEqual({ id: first, ended: "replaced" });
      expect((await look(query, owner, second!.id)).ended).toBeUndefined();
      expect(
        await query("select stopped_at is not null as stopped from public.recordings where id = $1", [clip.id]),
      ).toEqual([{ stopped: true }]);
    });
  });

  it("the audit trail counts more than an hour in minutes", async () => {
    await withCustomer(async (query, a) => {
      const id = await watch(query, a.people.owner, a.devices.employee);
      await query(
        "update public.live_view_sessions set started_at = now() - interval '65 minutes 9 seconds' where id = $1",
        [id],
      );
      await ask(query, a.people.owner, "public.live_end($1)", [id]);
      expect((await audit(query, a))[1]![1]).toBe("Stopped watching DEV-001 after 65:09");
    });
  });

  it("ends when someone else comes to the device, whoever notices first", async () => {
    await withCustomer(async (query, a) => {
      const { owner, employee } = a.people;
      await forSeveral(query, a);
      await signedIn(query, a, a.devices.stores, "asha", employee);
      const again = async () => {
        await signedIn(query, a, a.devices.stores, "asha", employee);
        const id = await watch(query, owner, a.devices.stores);
        await send(query, owner, id);
        return id;
      };
      const ended = async (id: string) => expect(await look(query, owner, id)).toEqual({ id, ended: "person" });
      const one = await again();
      expect(await reply(query, "stores", { id: one, account: "counter", offerNo: 1, answer })).toBe(false);
      await ended(one);
      const two = await again();
      await signedIn(query, a, a.devices.stores, "counter");
      await ended(two);
      const three = await again();
      await signedIn(query, a, a.devices.stores, "counter");
      expect(await told(query, a.devices.stores)).toEqual([]);
      await ended(three);
      // Nobody is signed in.
      await query("update public.devices set device_use = 'shared' where id = $1", [a.devices.stores]);
      const four = await again();
      await as(query, null, () =>
        call(query, showCall, [keyOf(orgA, "stores"), four, null, "[]", '[{"screen": 1, "bytes": 1000}]']),
      );
      await ended(four);
    });
  });

  it.each(["person", "private", "locked", "notice"])("the device says no, and why: %s", async (why) => {
    await withCustomer(async (query, a) => {
      const id = await watch(query, a.people.owner, a.devices.employee);
      await send(query, a.people.owner, id);
      expect(await reply(query, "employee", { id, refused: why })).toBe(false);
      expect(await look(query, a.people.owner, id)).toEqual({ id, ended: why });
    });
  });

  it("takes only whole messages, for its own device, and drops an answer to an older offer", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const id = await watch(query, owner, a.devices.employee);
      expect(await askRefusal(query, owner, "public.live_offer($1, $2)", id, "hello")).toBe("invalid");
      expect(await askRefusal(query, owner, "public.live_offer($1, $2)", id, `v=0${"x".repeat(20_000)}`)).toBe(
        "invalid",
      );
      await send(query, owner, id);
      await send(query, owner, id);
      await reply(query, "employee", { id, offerNo: 1, answer });
      expect((await look(query, owner, id)).answer).toBeNull();
      expect(await reply(query, "stores", { id, offerNo: 2, answer })).toBe(false);
      for (const wrong of [{ offerNo: 2 }, { offerNo: 2, answer: "hello" }, { answer }, { refused: "tired" }])
        expect(await replyRefusal(query, "employee", { id, ...wrong }), JSON.stringify(wrong)).toBe("invalid");
      expect((await look(query, owner, id)).ended).toBeUndefined();
    });
  });

  it("has sound only when the company switched it on, and never from an employee's own device", async () => {
    await withCustomer(async (query, a) => {
      const { owner, auditor } = a.people;
      await ask(query, owner, "public.live_sound_save($1)", true);
      await ask(query, owner, "public.live_sound_save($1)", true);
      expect(await ask(query, owner, "public.capture_switches()")).toEqual({
        clipboard: false,
        location: false,
        live_sound: true,
      });
      expect(
        await query("select before_after from public.audit_log where entity_id = $1 and detail = 'Live view sound'", [
          a.id,
        ]),
      ).toEqual([{ before_after: { before: { "Live view sound": "Off" }, after: { "Live view sound": "On" } } }]);
      expect(await askRefusal(query, auditor, "public.live_sound_save($1)", false)).toBe("forbidden");
      expect((await start(query, owner, [a.devices.employee]))[0]!.sound).toBe(true);
      expect((await start(query, owner, [a.devices.employee], true))[0]!.sound).toBe(false);
      await query("update public.devices set ownership = 'employee' where id = $1", [a.devices.employee]);
      await query("update public.device_accounts set is_work_account = true where device_id = $1", [
        a.devices.employee,
      ]);
      expect((await start(query, owner, [a.devices.employee]))[0]!.sound).toBe(false);
    });
  });
});

describe("fresh screenshots", () => {
  it("four devices at once, without those that can't be watched now", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const wall = await start(query, owner, [a.devices.stores, a.devices.unassigned, a.devices.employee], true);
      expect(wall.map(({ deviceId }) => deviceId)).toEqual([a.devices.stores, a.devices.employee]);
      const [{ id }] = wall as [Started];
      expect(await told(query, a.devices.stores)).toEqual([
        { name: "live_start", id, video: false, screen: 1, seconds: 300 },
      ]);
      expect(await askRefusal(query, owner, "public.live_offer($1, $2)", id, offer)).toBe("invalid");

      const first = await show(query, "stores", id, [{ screen: 1, bytes: 90_000 }]);
      expect(first).toEqual({
        go_on: true,
        places: [{ screen: 1, path: expect.stringMatching(/\.webp$/), bytes: 90_000 }],
      });
      expect((await look(query, owner, id)).pictures).toEqual([]);
      const { path } = first.places![0]!;
      const at = new Date(Date.now() - 1000).toISOString();
      const second = await show(query, "stores", id, [{ screen: 1, bytes: 80_000 }], [{ screen: 1, at }]);
      expect(second.places![0]!.path).toBe(path);
      const [shown] = await looks(query, owner, [id]);
      expect(shown!.pictures).toMatchObject([{ screen: 1, path }]);
      expect(Date.parse(shown!.pictures[0]!.at)).toBe(Date.parse(at));

      const ids = wall.map((it) => it.id);
      const ended = await ask<{ ended: string[] }>(query, owner, "public.live_end($1)", ids);
      expect(ended).toEqual({ ended: [...ids].sort(), files: [path] });
      expect(await query("select path from app.old_files where path = $1", [path])).toHaveLength(1);
      expect(await show(query, "stores", id, [{ screen: 1, bytes: 80_000 }])).toEqual({ go_on: false });
      expect((await audit(query, a)).map(([, words]) => words)).toEqual([
        "Stopped watching DEV-001 after 00:00",
        "Stopped watching DEV-002 after 00:00",
        "Watching screenshots of DEV-001",
        "Watching screenshots of DEV-002",
      ]);
      await query("update public.devices set last_seen_at = null where entity_id = $1", [a.id]);
      expect(await startRefusal(query, owner, [a.devices.stores], true)).toBe("offline");
    });
  });

  it("in the place of video, and of every screen", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const id = await watch(query, owner, a.devices.employee);
      await send(query, owner, id);
      const two = [
        { screen: 1, bytes: 1000 },
        { screen: 2, bytes: 1000 },
      ];
      // While it is video, no picture is taken in.
      expect(await show(query, "employee", id, two)).toEqual({ go_on: true, places: [] });
      expect(await reply(query, "employee", { id, refused: "no_video" })).toBe(true);
      expect((await look(query, owner, id)).noVideo).toBe(true);
      await ask(query, owner, "public.live_show($1, $2, $3)", id, 2, false);
      expect((await show(query, "employee", id, two)).places).toMatchObject([{ screen: 2 }]);
      await ask(query, owner, "public.live_show($1, $2, $3)", id, 0, false);
      expect(await told(query, a.devices.employee)).toMatchObject([{ video: false, screen: 0 }]);
      expect((await show(query, "employee", id, two)).places).toMatchObject([{ screen: 1 }, { screen: 2 }]);
      expect(await askRefusal(query, owner, "public.live_show($1, $2, $3)", id, 0, true)).toBe("invalid");
      expect(await askRefusal(query, owner, "public.live_show($1, $2, $3)", id, 17, false)).toBe("invalid");
    });
  });

  it("aren't sent of someone whose screenshots are off", async () => {
    await withCustomer(async (query, a) => {
      const { owner, employee } = a.people;
      const devices = [a.devices.employee, a.devices.stores];
      const [open] = await start(query, owner, devices, true);
      await screenshotsOff(query, a, employee);
      expect(await show(query, "employee", open!.id, [{ screen: 1, bytes: 1000 }])).toEqual({ go_on: false });
      expect(await look(query, owner, open!.id)).toEqual({ id: open!.id, ended: "off" });
      expect((await start(query, owner, devices, true)).map(({ deviceId }) => deviceId)).toEqual([a.devices.stores]);
      // Video isn't a screenshot, but nothing takes its place.
      const id = await watch(query, owner, a.devices.employee);
      for (const screen of [0, 1])
        expect(await askRefusal(query, owner, "public.live_show($1, $2, false)", id, screen)).toBe("invalid: off");
      expect((await look(query, owner, id)).ended).toBeUndefined();
    });
  });

  it("stop in Private time and when someone else is at the device", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const picture = [{ screen: 1, bytes: 1000 }];
      const [one] = await start(query, owner, [a.devices.employee], true);
      await show(query, "employee", one!.id, picture);
      const minute = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
      await upload(query, "employee", { minutes: [{ at: minute, account: printOf("someone"), state: "private" }] });
      expect(await show(query, "employee", one!.id, picture)).toEqual({ go_on: false });
      expect(await look(query, owner, one!.id)).toEqual({ id: one!.id, ended: "private" });

      await forSeveral(query, a);
      const [two] = await start(query, owner, [a.devices.stores], true);
      await account(query, a, a.devices.stores, "asha", a.people.employee);
      expect(await show(query, "stores", two!.id, picture, [], "asha")).toEqual({ go_on: false });
      expect(await look(query, owner, two!.id)).toEqual({ id: two!.id, ended: "person" });
    });
  });
});

describe("Screenshot in live view", () => {
  const linkCall = `select public.device_upload_link(device_key => $1, media_id => $2, kind => 'screenshot', taken_at => now(),
    account => $3, screen_no => $4, bytes => 1000, thumb_bytes => 100, reason => 'on_demand', is_blurred => $5)`;
  const linkValues = (id: string, screen = 1, blurred = false) => [
    keyOf(orgA, "employee"),
    id,
    printOf("someone"),
    screen,
    blurred,
  ];

  it("asks the device for one of the screen that is watched, and is done when it arrives", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const id = await watch(query, owner, a.devices.employee);
      await ask(query, owner, "public.live_show($1, $2, $3)", id, 2, true);
      expect(await ask(query, owner, "public.capture_now($1)", id)).toBe(1);
      const [command, ...more] = await told(query, a.devices.employee);
      expect([command, more]).toEqual([{ name: "capture_now", id: expect.any(String), screen: 2 }, []]);
      expect(await look(query, owner, id)).toMatchObject({ shotsWaiting: 1, shotsLost: 0 });

      const refused = (values: unknown[]) => as(query, null, () => refusal(query, linkCall, values));
      expect(await refused(linkValues(randomUUID(), 2))).toBe("invalid");
      expect(await refused(linkValues(command!.id, 1))).toBe("invalid");
      await as(query, null, () => query(linkCall, linkValues(command!.id, 2)));
      await as(query, null, () =>
        query("select public.device_media_done($1, $2)", [keyOf(orgA, "employee"), command!.id]),
      );
      expect(await look(query, owner, id)).toMatchObject({ shotsWaiting: 0, shotsLost: 0 });
      expect(await told(query, a.devices.employee)).toEqual([]);
      expect(
        await query("select screen_no from public.screenshots where device_id = $1 and reason = 'on_demand'", [
          a.devices.employee,
        ]),
      ).toEqual([{ screen_no: 2 }]);
      expect((await audit(query, a))[0]).toEqual([owner.id, "On-demand screenshot of DEV-001"]);
    });
  });

  it("is one of each screen when all are shown, and gives up after 3 minutes", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      await query("update public.device_hardware set displays = '[{}, {}]' where device_id = $1", [a.devices.employee]);
      const [live] = await start(query, owner, [a.devices.employee]);
      expect(live!.screens).toBe(2);
      await ask(query, owner, "public.live_show($1, $2, $3)", live!.id, 0, false);
      expect(await ask(query, owner, "public.capture_now($1)", live!.id)).toBe(2);
      await query("update app.asked_shots set asked_at = asked_at - interval '4 minutes'");
      expect(await look(query, owner, live!.id)).toMatchObject({ shotsWaiting: 0, shotsLost: 2 });
      expect((await told(query, a.devices.employee)).map(({ name }) => name)).toEqual(["live_start"]);
    });
  });

  it("isn't taken of someone whose screenshots are off", async () => {
    await withCustomer(async (query, a) => {
      const id = await watch(query, a.people.owner, a.devices.employee);
      await screenshotsOff(query, a, a.people.employee);
      expect(await askRefusal(query, a.people.owner, "public.capture_now($1)", id)).toBe("invalid: off");
      expect(await told(query, a.devices.employee)).toEqual([]);
    });
  });

  it("and a clip isn't made of them either, because it is a kept picture too", async () => {
    await withCustomer(async (query, a) => {
      await screenshotsOff(query, a, a.people.employee);
      expect(await askRefusal(query, a.people.owner, "public.record_start($1)", a.devices.employee)).toBe(
        "invalid: off",
      );
      expect(await told(query, a.devices.employee)).toEqual([]);
    });
  });
});

type Wall = {
  open: number;
  all: number;
  found: number;
  places: { id: string; name: string }[];
  devices: {
    number: string;
    who: string | null;
    mayWatch: boolean;
    notMonitored: boolean;
    shot: { thumb_path: string } | null;
  }[];
};
describe("the wall", () => {
  const wall = (query: Query, by: Person, place: string | null = null) =>
    ask<Wall>(query, by, "public.live_wall($1)", place);

  it("shows the devices that the reader sees with the last screenshot of each, those that are on first", async () => {
    await withCustomer(async (query, a) => {
      const { owner, admin, lead, employee } = a.people;
      expect(await askRefusal(query, admin, "public.live_wall()")).toBe("forbidden");
      await query("update public.devices set last_seen_at = now() - interval '1 hour' where id = $1", [
        a.devices.employee,
      ]);
      const all = await wall(query, owner);
      expect(all).toMatchObject({ open: 0, all: 2, found: 2, places: [{ name: "Head" }] });
      expect(all.devices).toMatchObject([
        { number: "DEV-002", who: null, mayWatch: true, shot: null },
        { number: "DEV-001", who: "employee Test", mayWatch: true, shot: { thumb_path: `${orgA}/2.jpg` } },
      ]);
      expect(await wall(query, owner, a.locations.branch)).toMatchObject({ all: 2, found: 0, devices: [] });

      await screenshotsOff(query, a, employee);
      await allow(query, lead, "live.start");
      const theirs = await wall(query, lead);
      // The pictures need the right to screenshots as well.
      const mayOpenShots = await ask<boolean>(query, lead, "app.can('screenshots.view')");
      expect(theirs).toMatchObject({ mayOpenShots, devices: [{ shotsOff: true }] });
      expect(Boolean(theirs.devices[0]!.shot)).toBe(mayOpenShots);
      expect((await wall(query, lead)).devices.map(({ number }) => number)).toEqual(["DEV-001"]);
      await query("delete from public.team_members where user_id = $1", [employee.id]);
      expect(await wall(query, lead)).toMatchObject({ all: 0, devices: [] });
    });
  });

  it("names nobody on a multi-user device whom the reader doesn't see, and shows no picture of them", async () => {
    await withCustomer(async (query, a) => {
      const { lead, employee, outsider, owner } = a.people;
      await allow(query, lead, "live.start");
      await forSeveral(query, a);
      await signedIn(query, a, a.devices.stores, "asha", employee);
      await query("delete from public.screenshots where entity_id = $1", [a.id]);
      await query(
        `insert into public.screenshots (entity_id, device_id, person_id, location_id, area_id, taken_at, screen_no, file_path,
           thumb_path, bytes, reason)
         select $1, $2, $3, $4, $5, now() - interval '1 hour', 1, 'a.webp', 'b.webp', 1000, 'schedule'`,
        [a.id, a.devices.stores, outsider.id, a.locations.head, a.areas.stores],
      );
      const shared = async (by: Person) => (await wall(query, by)).devices.find(({ number }) => number === "DEV-002");
      expect(await shared(lead)).toMatchObject({ who: "employee Test", mayWatch: true, shot: null });
      expect(await shared(owner)).toMatchObject({ shot: { thumb_path: "b.webp" } });
      await signedIn(query, a, a.devices.stores, "other", outsider);
      expect(await shared(lead)).toMatchObject({ who: null, mayWatch: false });
    });
  });

  it("says when whoever is at a device isn't monitored, only to a reader who sees them", async () => {
    await withCustomer(async (query, a) => {
      const { owner, lead, employee } = a.people;
      await allow(query, lead, "live.start");
      const of = async (by: Person, number: string) =>
        (await wall(query, by)).devices.find((device) => device.number === number);
      expect(await of(owner, "DEV-001")).toMatchObject({ mayWatch: true, notMonitored: false });
      await query("update public.users set is_monitored = false where id = $1", [employee.id]);
      expect(await of(owner, "DEV-001")).toMatchObject({ mayWatch: false, notMonitored: true });

      await forSeveral(query, a);
      expect(await of(owner, "DEV-002")).toMatchObject({ notMonitored: false });
      await signedIn(query, a, a.devices.stores, "asha", employee);
      expect(await of(owner, "DEV-002")).toMatchObject({ who: null, mayWatch: false, notMonitored: true });
      await query("delete from public.team_members where user_id = $1", [employee.id]);
      expect((await wall(query, lead)).devices.filter((device) => device.notMonitored)).toEqual([]);
    });
  });

  it("can't reach another customer", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      expect(await startRefusal(query, a.people.owner, [b.devices.employee])).toBe("not_found");
      expect((await wall(query, a.people.owner)).devices.every(({ number }) => /^DEV-00[12]$/.test(number))).toBe(true);
      expect((await wall(query, a.people.owner, b.locations.head)).found).toBe(0);
    });
  });
});
