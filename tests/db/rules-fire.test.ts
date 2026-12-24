import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, type Query, type Row } from "./client";
import { at, forSeveral, minutes, orgA, piece, signedIn, upload, withDevicesOn, yesterday } from "./device-data";
import { asked, refused } from "./people-ask";
import { keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

/** The employee is at their own device, in Interactive mode, and reports to the manager. There is no rule yet. */
const atTheDevice = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    for (const table of [
      "email_recipients",
      "rule_fires",
      "alerts",
      "rules",
      "notifications",
      "screenshots",
      "message_log",
    ])
      await query(`delete from public.${table} where entity_id = $1`, [a.id]);
    await query("delete from app.outbox");
    await query("update public.capture_settings set shots_off = false, blur = false where entity_id = $1", [a.id]);
    await query("update public.users set mode_override = 'interactive', reporting_manager_id = $2 where id = $1", [
      a.people.employee.id,
      a.people.manager.id,
    ]);
    await work(query, a);
  });
const setMode = (query: Query, person: Person, mode: string) =>
  query("update public.users set mode_override = $2 where id = $1", [person.id, mode]);

const pick = (kind: string, target: string | null, side = "include") => ({
  side,
  kind,
  target_id: target,
  location_ids: null,
});
type Saved = { id: string; number: string };
/** Made 20 days ago, and just changed. */
const rule = async (query: Query, a: Customer, more: Row = {}, was: string | null = null) => {
  const made = await asked<Saved>(query, a.people.admin, "public.rule_save($1, $2)", [
    was,
    {
      name: "Shopping sites",
      type: "web",
      trigger: { what: "Category: Shopping", minutes: 2 },
      scope: [pick("person", a.people.employee.id)],
      valid_mode: "always",
      actions: { shot1: true },
      ...more,
    },
  ]);
  await query("update public.rules set created_at = now() - interval '20 days' where id = $1", [made.id]);
  return made;
};
/** As if nobody had touched the rules for 9 days. */
const settled = (query: Query, a: Customer) =>
  query(
    `update public.rules set changed_at = now() - interval '9 days', active_since = now() - interval '9 days'
     where entity_id = $1`,
    [a.id],
  );

type Reply = {
  settings: { version: number; accounts: Row[]; otherAccounts: Row } | null;
  commands?: Row[];
  timer_running?: boolean;
};
const checkIn = (query: Query, device = "employee", name: string | null = "someone", version: number | null = null) =>
  as(query, null, async () => {
    const [row] = await query<{ reply: Reply }>(
      `select public.device_check_in(device_key => $1, settings_version => $3, program_version => '0.3.0', device_clock => now(),
         account => $2) as reply`,
      [keyOf(orgA, device), name && JSON.stringify({ name, fingerprint: printOf(name) }), version],
    );
    return row!.reply;
  });
/** What the device is told to watch for in the account of whoever is there. */
const told = async (query: Query, device = "employee") =>
  ((await checkIn(query, device)).settings!.otherAccounts.rules ?? []) as Row[];
const commands = async (query: Query, device?: string, name?: string) =>
  ((await checkIn(query, device, name)).commands ?? []).filter((command) => command.name === "rule");

const fire = (made: Saved, more: Row = {}) => ({
  id: randomUUID(),
  rule: made.id,
  account: printOf("someone"),
  at: new Date().toISOString(),
  ...more,
});
/** DayDesk was stopped so many times on that device. */
const stopped = (query: Query, device: string, times = 1) =>
  as(query, null, () =>
    query("select public.device_upload_batch($1, $2, $3)", [
      keyOf(orgA, device),
      randomUUID(),
      JSON.stringify(
        Array.from({ length: times }, () => ({ id: randomUUID(), kind: "tamper", at: new Date().toISOString() })),
      ),
    ]),
  );
const send = (query: Query, logs: Record<string, unknown>, device = "employee") => upload(query, device, { logs });
type Alert = {
  id: string;
  type: string;
  person_id: string;
  device_id: string;
  count: number;
  detail: Row;
  state: string;
};
const alerts = (query: Query, a: Customer) =>
  query<Alert>(
    "select id, type, person_id, device_id, count, detail, state from public.alerts where entity_id = $1 and type = 'rule' order by fired_at, cmin::text::bigint",
    [a.id],
  );
const queue = (query: Query) =>
  query<{
    channel: string;
    event: string;
    user_id: string | null;
    outside_email: string | null;
    facts: Row;
    link: string;
  }>(
    "select channel, event, user_id, outside_email, facts, link from app.outbox where event like 'rule%' order by channel, cmin::text::bigint",
  );
const bell = (query: Query, person: Person) =>
  query<{ event: string; facts: Row; link: string }>(
    "select event, facts, link from public.notifications where person_id = $1 order by cmin::text::bigint",
    [person.id],
  );
const opensBrowser = (query: Query, person: Person) =>
  asked(query, person, "public.push_allow($1, 'their-key', 'their-secret', $2)", [
    `https://push.example/${person.id}`,
    `browser-${person.id}`,
  ]);

describe("what the device is told to watch for", () => {
  it("hears of a new rule at its next check-in, and that it is over", () =>
    atTheDevice(async (query, a) => {
      const before = (await checkIn(query)).settings!.version;
      expect((await checkIn(query, "employee", "someone", before)).settings).toBeNull();
      const made = await rule(query, a, {
        actions: { shots: 5, rec: 2, warn: true, block: true, lock: true, push_manager: true, loc: true },
      });
      const reply = await checkIn(query, "employee", "someone", before);
      expect(reply.settings!.version).toBe(before + 1);
      expect(reply.settings!.otherAccounts.rules).toEqual([
        {
          id: made.id,
          type: "web",
          sites: expect.arrayContaining(["amazon.in", "flipkart.com"]),
          minutes: 2,
          // Location and messages are the site's work.
          zone: "Asia/Kolkata",
          do: { screenshots: 5, record: 2, warn: true, block: true, lock: true },
        },
      ]);
      await asked(query, a.people.admin, "public.rule_toggle($1, false)", [made.id]);
      expect(await told(query)).toEqual([]);
      expect((await checkIn(query)).settings!.otherAccounts).not.toHaveProperty("rules");
    }));

  it.each<[string, Row, Row]>([
    ["web", { what: "youtube.com", minutes: 0 }, { sites: ["youtube.com"], minutes: 0 }],
    ["web", { what: "Excel", minutes: 1 }, { app: "Excel", minutes: 1 }],
    // The name of a program's file isn't a site.
    ["web", { what: "Notepad.exe", minutes: 1 }, { app: "Notepad", minutes: 1 }],
    [
      "word",
      { what: "Failed", apps: "icegate.gov.in, Excel" },
      { words: "Failed", in: [{ sites: ["icegate.gov.in"] }, { app: "Excel" }] },
    ],
    ["idle", { minutes: 30 }, { minutes: 30 }],
    ["hours", { from: "22:00", to: "06:00" }, { from: "22:00", to: "06:00", zone: "Asia/Kolkata" }],
    ["usb", { kinds: ["storage", "printing"] }, { kinds: ["storage", "printing"] }],
    ["signin", { tries: 3, minutes: 10 }, { tries: 3, minutes: 10 }],
    ["clip", { what: "Price list" }, { words: "Price list" }],
  ])("the device watches for %s %j", (type, trigger, sent) =>
    atTheDevice(async (query, a) => {
      await query("update public.entities set clipboard_since = now() where id = $1", [a.id]);
      const made = await rule(query, a, { type, trigger });
      expect(await told(query)).toEqual([{ id: made.id, type, ...sent, do: { screenshot: true } }]);
    }),
  );

  it("leaves to the site what the device can't know, and the clipboard while its log is off", () =>
    atTheDevice(async (query, a) => {
      for (const [type, trigger] of [
        ["late", { minutes: 15 }],
        ["priv", { minutes: 60 }],
        ["offline", { minutes: 15 }],
        ["pattern", { minutes: 10 }],
        ["tamper", { kinds: ["stopped"] }],
        ["clip", { what: "Price list" }],
      ] as const)
        await rule(query, a, { type, trigger });
      expect(await told(query)).toEqual([]);
    }));

  it("covers whom the scope covers, and nobody it leaves out", () =>
    atTheDevice(async (query, a) => {
      const covers = async (...scope: unknown[]) => {
        await query("update public.rules set deleted_at = now() where entity_id = $1", [a.id]);
        await rule(query, a, { scope });
        return [(await told(query)).length, (await told(query, "stores")).length];
      };
      expect(await covers(pick("all", null))).toEqual([1, 1]);
      expect(await covers(pick("location", a.locations.head))).toEqual([1, 1]);
      expect(await covers(pick("location", a.locations.branch))).toEqual([0, 0]);
      expect(await covers(pick("area", a.areas.stores))).toEqual([1, 1]);
      expect(await covers(pick("team", a.teams.desk))).toEqual([1, 0]);
      expect(await covers(pick("team", a.teams.sales))).toEqual([0, 0]);
      expect(await covers(pick("all", null), pick("person", a.people.employee.id, "exclude"))).toEqual([0, 1]);
      expect(await covers(pick("all", null), pick("area", a.areas.stores, "exclude"))).toEqual([0, 0]);
      expect(
        await covers({
          side: "include",
          kind: "same_area",
          target_id: a.areas.sales,
          location_ids: [a.locations.branch],
        }),
      ).toEqual([0, 0]);
      await query("update public.users set is_monitored = false where id = $1", [a.people.employee.id]);
      expect((await covers(pick("all", null)))[0]).toBe(0);
    }));

  it("skips the warning in Background mode, and pictures where they are off", () =>
    atTheDevice(async (query, a) => {
      await rule(query, a, { actions: { warn: true, shot1: true, rec: 2, lock: true } });
      await setMode(query, a.people.employee, "background");
      expect((await told(query))[0]!.do).toEqual({ screenshot: true, record: 2, lock: true });
      await query("delete from public.capture_settings where entity_id = $1", [a.id]);
      await query(
        "insert into public.capture_settings (entity_id, level, person_id, shot_minutes, shots_off) values ($1, 'person', $2, 5, true)",
        [a.id, a.people.employee.id],
      );
      expect((await told(query))[0]!.do).toEqual({ lock: true });
    }));

  it("says when it holds: the days, the shift, the end, a timer and an app", () =>
    atTheDevice(async (query, a) => {
      const holds = async (more: Row) => {
        await query("update public.rules set deleted_at = now() where entity_id = $1", [a.id]);
        await rule(query, a, { type: "idle", trigger: { minutes: 30 }, ...more });
        const [one] = await told(query);
        const { id, type, minutes: _minutes, do: _do, ...when } = one ?? {};
        return { is: one && [typeof id, type], ...when };
      };
      const during = (conditions: Row) => holds({ valid_mode: "while", conditions });
      await query("delete from public.shifts where entity_id = $1", [a.id]);
      // Without a shift: the working week that DayDesk starts with.
      expect(await during({ shift: true })).toMatchObject({
        zone: "Asia/Kolkata",
        during: [{ days: [1, 2, 3, 4, 5, 6], from: "09:30", to: "18:30" }],
      });
      await query(
        "insert into public.shifts (entity_id, team_id, name, starts, ends) values ($1, $2, 'Night', '22:00', '06:00')",
        [a.id, a.teams.desk],
      );
      const night = [{ days: [1, 2, 3, 4, 5, 6, 7], from: "22:00", to: "06:00" }];
      expect(await during({ shift: true, days: [1, 7] })).toMatchObject({ during: night, days: [1, 7] });
      expect(await during({ off_shift: true })).toMatchObject({ outside: night });
      expect(await during({ no_timer: true, app: "Tally" })).toMatchObject({
        noTimer: true,
        whenApp: { app: "Tally" },
      });
      expect(await during({ app: "https://www.youtube.com/feed" })).toMatchObject({
        whenApp: { sites: ["youtube.com"] },
      });
      expect(await during({ app: "Category: Shopping" })).toMatchObject({
        whenApp: { sites: expect.arrayContaining(["amazon.in"]) },
      });
      expect(await holds({ valid_mode: "until", valid_until: "2099-03-31" })).toMatchObject({
        until: "2099-03-31T18:30:00+00:00",
      });
      await query(
        "update public.rules set valid_until = current_date - 2 where entity_id = $1 and deleted_at is null",
        [a.id],
      );
      expect(await told(query)).toEqual([]);
      // Settled on the site.
      expect(await during({ device_use: ["shared"] })).toEqual({ is: undefined });
      expect(await during({ device_use: ["personal"], ownership: ["company"] })).toEqual({ is: ["string", "idle"] });
      expect(await during({ ownership: ["employee"] })).toEqual({ is: undefined });
    }));

  it("says whether a task timer runs, only when a rule asks", () =>
    atTheDevice(async (query, a) => {
      await query("delete from public.timer_segments where entity_id = $1", [a.id]);
      await query("delete from public.timer_entries where entity_id = $1", [a.id]);
      await rule(query, a);
      expect(await checkIn(query)).not.toHaveProperty("timer_running");
      await rule(query, a, { valid_mode: "while", conditions: { no_timer: true } });
      expect((await checkIn(query)).timer_running).toBe(false);
      await asked(query, a.people.employee, "public.timer_start($1)", [a.task]);
      expect((await checkIn(query)).timer_running).toBe(true);
    }));
});

describe("a rule that fires on the device", () => {
  it("raises one alert, names what happened, and is counted once", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a);
      const one = fire(made, { what: "amazon.in" });
      expect((await send(query, { ruleFires: [one] })).refused).toEqual([]);
      expect((await send(query, { ruleFires: [one] })).refused).toEqual([]);
      expect(await alerts(query, a)).toMatchObject([
        {
          person_id: a.people.employee.id,
          device_id: a.devices.employee,
          count: 1,
          detail: { rule: "Shopping sites", number: "RL-01", rule_type: "web", what: "amazon.in", minutes: 2 },
        },
      ]);
      // Again within 10 minutes is the same alert.
      await send(query, { ruleFires: [fire(made, { what: "flipkart.com" })] });
      expect(await alerts(query, a)).toMatchObject([{ count: 2 }]);
      const page = await asked<{ rules: Row[]; figures: Row }>(query, a.people.admin, "public.rules_page()");
      expect(page.rules[0]).toMatchObject({ last_fired_for: "employee Test", last_fired_at: expect.any(String) });
    }));

  it("never keeps the word that was seen or copied", () =>
    atTheDevice(async (query, a) => {
      await query("update public.entities set clipboard_since = now() - interval '1 hour' where id = $1", [a.id]);
      for (const type of ["word", "clip"]) {
        const made = await rule(query, a, { type, trigger: { what: "Price list" }, actions: { push_manager: true } });
        await send(query, { ruleFires: [fire(made, { what: "Price list of Acme" })] });
      }
      const kept = JSON.stringify([await alerts(query, a), await queue(query), await bell(query, a.people.manager)]);
      expect(await alerts(query, a)).toHaveLength(2);
      expect(kept).not.toMatch(/price list/i);
    }));

  it("refuses what doesn't fit: another's rule, a private minute, someone it doesn't cover, one that is gone", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a);
      const forManager = await rule(query, a, { scope: [pick("person", a.people.manager.id)] });
      const late = await rule(query, a, { type: "late", trigger: { minutes: 15 } });
      const clip = await rule(query, a, { type: "clip", trigger: { what: "x" } });
      const gone = await rule(query, a);
      await asked(query, a.people.admin, "public.rule_delete($1)", [gone.id]);
      await upload(query, "employee", { minutes: minutes("11:00", "p") });
      const bad = [
        fire({ id: randomUUID(), number: "" }),
        fire(forManager),
        fire(late),
        fire(clip),
        fire(gone),
        fire(made, { at: at("11:00").toISOString() }),
        fire(made, { at: new Date(Date.now() - 11 * 86_400_000).toISOString() }),
        fire(made, { rule: "nonsense" }),
      ];
      const good = fire(made);
      expect((await send(query, { ruleFires: [...bad, good] })).refused.sort()).toEqual(bad.map(({ id }) => id).sort());
      expect(await alerts(query, a)).toHaveLength(1);
      // The rule covered them when it fired.
      await settled(query, a);
      const earlier = fire(made, { at: new Date(Date.now() - 3_600_000).toISOString() });
      await rule(query, a, { scope: [pick("person", a.people.manager.id)] }, made.id);
      expect((await send(query, { ruleFires: [earlier] })).refused).toEqual([]);
    }));

  it("is refused from before the rule was made or while it was off, and taken from before a new name", () =>
    atTheDevice(async (query, a) => {
      const hours = (many: number) => new Date(Date.now() - many * 3_600_000).toISOString();
      const taken = async (made: Saved, at: string) =>
        !(await send(query, { ruleFires: [fire(made, { at })] })).refused.length;
      const made = await rule(query, a);
      await settled(query, a);
      await rule(query, a, { name: "Shops", actions: { push_manager: true } }, made.id);
      expect(await taken(made, hours(3))).toBe(true);
      await query("update public.rules set created_at = now() - interval '1 hour' where id = $1", [made.id]);
      expect(await taken(made, hours(2))).toBe(false);
      await asked(query, a.people.admin, "public.rule_toggle($1, false)", [made.id]);
      expect(await taken(made, new Date(Date.now() + 1000).toISOString())).toBe(false);
    }));

  it("leaves the alert with what still counts, when a part of it was Private time", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a);
      const when = (time: string, what: string) => fire(made, { at: at(time).toISOString(), what });
      await send(query, { ruleFires: [when("15:00", "nykaa.com"), when("15:06", "amazon.in")] });
      await upload(query, "employee", { minutes: minutes("14:58", "pppp") });
      expect(await alerts(query, a)).toMatchObject([{ count: 1, detail: { what: "amazon.in" } }]);
      expect(await query("select fired_at from public.alerts where entity_id = $1 and type = 'rule'", [a.id])).toEqual([
        { fired_at: at("15:06") },
      ]);
    }));

  it("counts only its own for the limit, so what the site judged never holds back a device", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a);
      const many = (forDevice: boolean) =>
        query(
          `insert into public.rule_fires (entity_id, rule_id, device_id, sent_id, person_id, location_id, area_id, fired_at, for_device)
           select entity_id, $2, id, gen_random_uuid(), person_id, location_id, area_id, now(), $3
           from public.devices, generate_series(1, 300) where id = $1`,
          [a.devices.employee, made.id, forDevice],
        );
      await many(true);
      expect((await send(query, { ruleFires: [fire(made)] })).refused).toEqual([]);
      await many(false);
      await expect(send(query, { ruleFires: [fire(made)] })).rejects.toThrow("limit_reached");
    }));

  it("goes away with what turned out to be Private time", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a);
      await send(query, {
        ruleFires: [fire(made, { at: at("11:05").toISOString() }), fire(made, { at: at("15:00").toISOString() })],
      });
      expect(await alerts(query, a)).toHaveLength(2);
      await send(query, {
        privateTimes: [
          {
            id: randomUUID(),
            account: printOf("someone"),
            from: at("11:00").toISOString(),
            to: at("11:30").toISOString(),
          },
        ],
      });
      expect(await alerts(query, a)).toHaveLength(1);
      expect(await query("select id from public.rule_fires where entity_id = $1", [a.id])).toHaveLength(1);
    }));

  it("works on a shared device, where it is about nobody", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, { scope: [pick("area", a.areas.stores)], actions: { push_manager: true } });
      const one = fire(made, { account: printOf("counter"), what: "amazon.in" });
      expect((await send(query, { ruleFires: [one] }, "stores")).refused).toEqual([]);
      expect(await alerts(query, a)).toMatchObject([{ person_id: null, device_id: a.devices.stores }]);
      // Nobody has a manager here, so the Admins hear of it in the app.
      expect((await bell(query, a.people.admin)).map(({ event }) => event)).toEqual(["rule_fired"]);
      expect(await queue(query)).toEqual([]);
    }));

  it("notes where the device is, when the company has that on", () =>
    atTheDevice(async (query, a) => {
      await query("delete from public.location_snapshots where entity_id = $1", [a.id]);
      const made = await rule(query, a, { actions: { loc: true } });
      const places = () => query("select person_id, place from public.location_snapshots where entity_id = $1", [a.id]);
      await query("update public.entities set location_since = null where id = $1", [a.id]);
      await send(query, { ruleFires: [fire(made)], place: "Kochi, India" });
      expect(await places()).toEqual([]);
      await query("update public.entities set location_since = now() - interval '1 day' where id = $1", [a.id]);
      await send(query, { ruleFires: [fire(made)], place: "Kochi, India" });
      expect(await places()).toEqual([{ person_id: a.people.employee.id, place: "Kochi, India" }]);
      await send(query, { place: "Kochi, India" });
      expect(await places()).toHaveLength(1);
    }));

  it("keeps that the person said it was for work", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, { actions: { warn: true } });
      const one = fire(made, { what: "amazon.in" });
      const answer = { id: randomUUID(), account: printOf("someone"), fire: one.id, note: " Buying toner " };
      const other = { ...answer, id: randomUUID(), fire: randomUUID() };
      expect((await send(query, { ruleFires: [one], ruleAnswers: [answer, other] })).refused).toEqual([other.id]);
      expect(await alerts(query, a)).toMatchObject([{ detail: { for_work: true, work_note: "Buying toner" } }]);
      await setMode(query, a.people.employee, "background");
      expect((await send(query, { ruleAnswers: [{ ...answer, id: randomUUID() }] })).refused).toHaveLength(1);
    }));
});

describe("whom a rule tells", () => {
  const all = (a: Customer) => ({
    push_manager: true,
    email_manager: true,
    push_users: [a.people.lead.id],
    email_to: [{ user: a.people.manager.id }, { user: a.people.auditor.id }, { email: "ca@example.org" }],
    push_employee: true,
  });
  const ways = async (query: Query) =>
    (await queue(query)).map(({ channel, event, user_id, outside_email }) => [
      channel,
      event,
      user_id ?? outside_email,
    ]);

  it("tells each of them once in each way, with a link and never a picture", () =>
    atTheDevice(async (query, a) => {
      for (const person of [a.people.manager, a.people.lead, a.people.employee]) await opensBrowser(query, person);
      const made = await rule(query, a, { actions: all(a) });
      await send(query, { ruleFires: [fire(made, { what: "amazon.in" })] });
      const [{ id }] = (await alerts(query, a)) as [Alert];
      expect((await ways(query)).sort()).toEqual(
        [
          ["email", "rule_fired", a.people.manager.id],
          ["email", "rule_fired", a.people.auditor.id],
          ["email", "rule_fired", "ca@example.org"],
          ["push", "rule_fired", a.people.manager.id],
          ["push", "rule_fired", a.people.lead.id],
          ["push", "rule_reminder", a.people.employee.id],
        ].sort(),
      );
      const outside = (await queue(query)).find(({ outside_email }) => outside_email)!;
      expect(outside.link).toBe(`/mon-alerts?alert=${id}`);
      expect(outside.facts).toMatchObject({
        own_event: "rule.RL-01",
        who: "employee Test",
        device: "DEV-001",
        manager: "manager Test",
        location: "Head",
        area: "Stores",
        detail: { rule: "Shopping sites", what: "amazon.in" },
      });
      expect((await bell(query, a.people.manager)).map(({ event }) => event)).toEqual(["rule_fired"]);
      expect((await bell(query, a.people.employee)).map(({ event, link }) => [event, link])).toEqual([
        ["rule_reminder", "/me-alerts"],
      ]);
      // The same alert again tells nobody again.
      await query("delete from app.outbox");
      await send(query, { ruleFires: [fire(made)] });
      expect(await queue(query)).toEqual([]);
    }));

  it("never tells someone in Background mode about themselves, and the log says skipped", () =>
    atTheDevice(async (query, a) => {
      await setMode(query, a.people.employee, "background");
      await opensBrowser(query, a.people.employee);
      const me = a.people.employee.id;
      const made = await rule(query, a, {
        actions: { push_employee: true, push_users: [me], email_to: [{ user: me }] },
      });
      await send(query, { ruleFires: [fire(made)] });
      expect(await queue(query)).toEqual([]);
      expect(await bell(query, a.people.employee)).toEqual([]);
      const log = await asked<{ rows: Row[] }>(query, a.people.admin, "public.deliveries_page(1)");
      expect(log.rows.map(({ event, name, channel, to, result }) => [event, name, channel, to, result]).sort()).toEqual(
        [
          ["rule.RL-01", "Shopping sites", "email", "employee Test", "skipped"],
          ["rule.RL-01", "Shopping sites", "push", "employee Test", "skipped"],
        ],
      );
      // About someone else they are told.
      const other = await rule(query, a, {
        actions: { email_to: [{ user: me }] },
        scope: [pick("area", a.areas.stores)],
      });
      await send(query, { ruleFires: [fire(other, { account: printOf("counter") })] }, "stores");
      expect(await ways(query)).toEqual([["email", "rule_fired", me]]);
    }));

  it("follows an address that became someone's, and drops the one of someone who left", () =>
    atTheDevice(async (query, a) => {
      const me = a.people.employee.id;
      const made = await rule(query, a, {
        actions: { email_to: [{ email: "new.one@corp.example.org" }, { email: "gone@corp.example.org" }] },
      });
      await setMode(query, a.people.employee, "background");
      const gets = (person: Person, email: string) =>
        query("update public.user_logins set email = $2 where user_id = $1", [person.id, email]);
      await gets(a.people.employee, "new.one@corp.example.org");
      await gets(a.people.lead, "gone@corp.example.org");
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.lead.id]);
      await send(query, { ruleFires: [fire(made)] });
      expect(await queue(query)).toEqual([]);
      const log = await asked<{ rows: Row[] }>(query, a.people.admin, "public.deliveries_page(1)");
      expect(log.rows).toMatchObject([{ channel: "email", to: "employee Test", result: "skipped" }]);
      expect(log.rows).toHaveLength(1);
      // About someone else it goes to them as a person.
      const other = await rule(query, a, {
        actions: { email_to: [{ email: "ca@example.org" }] },
        scope: [pick("area", a.areas.stores)],
      });
      await gets(a.people.employee, "ca@example.org");
      await send(query, { ruleFires: [fire(other, { account: printOf("counter") })] }, "stores");
      expect(await ways(query)).toEqual([["email", "rule_fired", me]]);
    }));

  it("shows it in the app too, to a manager who asked for an email only", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, { actions: { email_manager: true } });
      await asked(query, a.people.admin, "public.channel_switch('email', false)");
      await send(query, { ruleFires: [fire(made)] });
      expect((await bell(query, a.people.manager)).map(({ event }) => event)).toEqual(["rule_fired"]);
    }));

  it("tells the Admins in the app when there is no reporting manager", () =>
    atTheDevice(async (query, a) => {
      await query("update public.users set reporting_manager_id = null where id = $1", [a.people.employee.id]);
      const made = await rule(query, a, { actions: { email_manager: true, push_manager: true, sms_manager: true } });
      await send(query, { ruleFires: [fire(made)] });
      expect(await queue(query)).toEqual([]);
      for (const person of [a.people.admin, a.people.owner])
        expect((await bell(query, person)).map(({ event }) => event)).toEqual(["rule_fired"]);
    }));

  it("sends nothing on a channel that the company switched off, and follows who left", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, { actions: { ...all(a), push_employee: undefined, sms_manager: true } });
      await asked(query, a.people.admin, "public.channel_switch('email', false)");
      await asked(query, a.people.admin, "public.channel_switch('push', false)");
      await send(query, { ruleFires: [fire(made)] });
      expect(await ways(query)).toEqual([]);
      await asked(query, a.people.admin, "public.channel_switch('email', true)");
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.auditor.id]);
      await query("delete from public.alerts where entity_id = $1", [a.id]);
      await send(query, { ruleFires: [fire(made)] });
      expect((await ways(query)).map(([, , who]) => who).sort()).toEqual(
        [a.people.manager.id, "ca@example.org"].sort(),
      );
    }));

  type Taken = { event: string; message: string; email: string | null; wording: Row | null };
  it("hands the sender the rule's own words", () =>
    atTheDevice(async (query, a) => {
      await opensBrowser(query, a.people.employee);
      const made = await rule(query, a, { actions: { email_manager: true, push_employee: true } });
      await asked(query, a.people.admin, "public.template_message_save('rule.RL-01', $1, '{}')", [
        { email: { title: "Look", body: "{{what_happened}}" }, push_employee: { title: "Hello", body: "Mind it" } },
      ]);
      await send(query, { ruleFires: [fire(made)] });
      const [row] = await query<{ taken: Taken[] }>("select public.messages_take('{email,push}') as taken");
      expect(
        row!.taken
          .filter(({ event }) => event.startsWith("rule"))
          .map(({ event, message, wording }) => [event, message, wording?.title])
          .sort(),
      ).toEqual([
        ["rule_fired", "rule.fired", "Look"],
        ["rule_reminder", "rule.reminder", "Hello"],
      ]);
      for (const { id } of row!.taken as unknown as { id: string }[])
        await query("select public.message_done($1)", [id]);
      const log = await asked<{ rows: Row[] }>(query, a.people.admin, "public.deliveries_page(1)");
      expect(log.rows.map(({ event, result }) => [event, result])).toEqual([
        ["rule.RL-01", "sent"],
        ["rule.RL-01", "sent"],
      ]);
    }));
});

describe("a site that a rule blocks", () => {
  const ways = async (query: Query) =>
    (await queue(query)).map(({ channel, user_id, outside_email }) => [channel, user_id ?? outside_email]);
  const site = (more: Row) => ({ trigger: { what: "movies.example", minutes: 0 }, ...more });

  it.each(["interactive", "background"])("doesn't open in %s mode, and the chosen people are told at once", (mode) =>
    atTheDevice(async (query, a) => {
      await setMode(query, a.people.employee, mode);
      await opensBrowser(query, a.people.manager);
      const actions = { block: true, push_manager: true, email_to: [{ email: "ca@example.org" }] };
      const made = await rule(query, a, site({ actions }));
      expect(await told(query)).toMatchObject([{ minutes: 0, sites: ["movies.example"], do: { block: true } }]);
      await send(query, { ruleFires: [fire(made, { what: "www.movies.example", block: "done" })] });
      expect((await alerts(query, a)).map(({ detail }) => detail)).toMatchObject([
        { what: "www.movies.example", block: "done" },
      ]);
      expect(await ways(query)).toEqual([
        ["email", "ca@example.org"],
        ["push", a.people.manager.id],
      ]);
      // The program shows nothing of its own in Background mode, so the page is never asked for there.
      expect(await bell(query, a.people.employee)).toHaveLength(mode === "interactive" ? 1 : 0);
    }),
  );

  it("opens with an alert at once where it is only watched", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, site({ actions: { email_manager: true } }));
      expect((await told(query))[0]!.do).toEqual({});
      await send(query, { ruleFires: [fire(made, { what: "movies.example", block: "done" })] });
      const [alert] = await alerts(query, a);
      // Only a rule that blocks can say that it did.
      expect(alert!.detail).not.toHaveProperty("block");
      expect(await ways(query)).toEqual([["email", a.people.manager.id]]);
    }));

  it("tells the reporting manager when it couldn't be blocked and the rule names nobody", () =>
    atTheDevice(async (query, a) => {
      await opensBrowser(query, a.people.manager);
      const made = await rule(query, a, site({ actions: { block: true, push_employee: true } }));
      const tried = (block: string, what = "movies.example") =>
        send(query, { ruleFires: [fire(made, { what, block })] });
      await tried("done");
      expect((await ways(query)).filter(([, who]) => who === a.people.manager.id)).toEqual([]);
      // Within the same 10 minutes, and still an alert of its own.
      await tried("failed");
      expect((await alerts(query, a)).map(({ detail }) => detail.block)).toEqual(["done", "failed"]);
      expect((await ways(query)).filter(([, who]) => who === a.people.manager.id)).toEqual([
        ["email", a.people.manager.id],
        ["push", a.people.manager.id],
      ]);
      expect((await bell(query, a.people.manager)).map(({ event }) => event)).toEqual(["rule_fired"]);
      await tried("failed");
      await tried("again");
      expect((await alerts(query, a)).map(({ detail, count }) => [detail.block, count]).sort()).toEqual([
        ["done", 2],
        ["failed", 2],
      ]);
    }));

  it("tells only the chosen people when the rule names them", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, site({ actions: { block: true, email_to: [{ email: "ca@example.org" }] } }));
      await send(query, { ruleFires: [fire(made, { what: "movies.example", block: "failed" })] });
      expect(await ways(query)).toEqual([["email", "ca@example.org"]]);
    }));

  it("names the app when another browser or a VPN hides the site", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, site({ actions: { block: true } }));
      await send(query, { ruleFires: [fire(made, { what: "Tor Browser", block: "unseen" })] });
      expect((await alerts(query, a)).map(({ detail }) => detail)).toMatchObject([
        { what: "Tor Browser", block: "unseen" },
      ]);
      expect(await ways(query)).toEqual([["email", a.people.manager.id]]);
      // Anything else that isn't the rule's own site stays out of the alert.
      await query("delete from public.alerts where entity_id = $1", [a.id]);
      await send(query, { ruleFires: [fire(made, { what: "A private page - Browser", block: "failed" })] });
      expect((await alerts(query, a))[0]!.detail).not.toHaveProperty("what");
    }));

  it("tells the Admins in the app when there is no reporting manager", () =>
    atTheDevice(async (query, a) => {
      await query("update public.users set reporting_manager_id = null where id = $1", [a.people.employee.id]);
      const made = await rule(query, a, site({ actions: { block: true } }));
      await send(query, { ruleFires: [fire(made, { what: "movies.example", block: "failed" })] });
      expect(await queue(query)).toEqual([]);
      expect((await bell(query, a.people.admin)).map(({ event }) => event)).toEqual(["rule_fired"]);
    }));

  it.each(["has left", "is the person themselves, in Background mode"])(
    "tells the reporting manager when the only one whom the rule names %s",
    (why) =>
      atTheDevice(async (query, a) => {
        const isGone = why === "has left";
        const { lead, employee, manager } = a.people;
        const named = isGone ? lead.id : employee.id;
        const actions = { block: true, push_users: [named], email_to: [{ user: named }] };
        const made = await rule(query, a, site({ actions }));
        if (isGone) await query("update public.users set status = 'deactivated' where id = $1", [lead.id]);
        else await setMode(query, employee, "background");
        await send(query, { ruleFires: [fire(made, { what: "movies.example", block: "failed" })] });
        expect(await ways(query)).toEqual([["email", manager.id]]);
        expect((await bell(query, manager)).map(({ event }) => event)).toEqual(["rule_fired"]);
        expect(await bell(query, employee)).toHaveLength(isGone ? 1 : 0);
      }),
  );

  it("takes a firing that doesn't say how the block went for one that failed", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, site({ actions: { block: true } }));
      await settled(query, a);
      await send(query, { ruleFires: [fire(made, { what: "movies.example" })] });
      expect((await alerts(query, a)).map(({ detail }) => detail.block)).toEqual(["failed"]);
      expect(await ways(query)).toEqual([["email", a.people.manager.id]]);
    }));

  it("keeps what the device said when the rule stopped blocking since", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, site({ actions: { push_manager: true } }));
      const sent = { at: new Date(Date.now() - 30 * 60_000).toISOString(), what: "movies.example" };
      await query("update public.rules set active_since = created_at where id = $1", [made.id]);
      await send(query, { ruleFires: [fire(made, { ...sent, block: "done" })] });
      expect((await alerts(query, a)).map(({ detail }) => detail.block)).toEqual(["done"]);
    }));

  it.each([
    ["an address", "Seat unpaid, see https://evil.example/pay"],
    ["a site", "evil.example"],
    ["a long text", "x".repeat(61)],
  ])("repeats only the name of an app, never %s", (_, what) =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, site({ actions: { block: true } }));
      await send(query, { ruleFires: [fire(made, { what, block: "unseen" })] });
      const [alert] = await alerts(query, a);
      expect(alert!.detail.block).toBe("unseen");
      expect(alert!.detail).not.toHaveProperty("what");
    }),
  );

  it("knows of no hidden site when an app is blocked", () =>
    atTheDevice(async (query, a) => {
      const actions = { block: true };
      const made = await rule(query, a, { trigger: { what: "Solitaire", minutes: 0 }, actions });
      await settled(query, a);
      await send(query, { ruleFires: [fire(made, { what: "Pay at once", block: "unseen" })] });
      const [alert] = await alerts(query, a);
      expect(alert!.detail).toMatchObject({ block: "failed" });
      expect(alert!.detail).not.toHaveProperty("what");
    }));

  it("says when the day ends for a block that begins after some minutes", () =>
    atTheDevice(async (query, a) => {
      await rule(query, a, { trigger: { what: "movies.example", minutes: 30 }, actions: { block: true } });
      expect(await told(query)).toMatchObject([{ minutes: 30, zone: "Asia/Kolkata" }]);
    }));

  it("has a message in Template Master, also when it names nobody", () =>
    atTheDevice(async (query, a) => {
      await rule(query, a, site({ actions: { block: true } }));
      const { events } = await asked<{ events: Row[] }>(query, a.people.admin, "public.messages_page()");
      expect(events.find(({ key }) => key === "rule.RL-01")).toMatchObject({
        on: { push: true, email: true, sms: false },
      });
    }));

  it("works for one team", () =>
    atTheDevice(async (query, a) => {
      const [team] = await query<{ id: string }>(
        "insert into public.teams (entity_id, name, manager_id) values ($1, 'Blocked team', $2) returning id",
        [a.id, a.people.manager.id],
      );
      await rule(query, a, site({ actions: { block: true }, scope: [pick("team", team!.id)] }));
      expect(await told(query)).toEqual([]);
      await query("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
        a.id,
        team!.id,
        a.people.employee.id,
      ]);
      expect(await told(query)).toMatchObject([{ do: { block: true } }]);
    }));
});

describe("pictures and clips that a rule asked for", () => {
  const link = (query: Query, more: Row = {}, device = "employee") =>
    as(query, null, async () => {
      const sent = {
        id: randomUUID(),
        at: new Date().toISOString(),
        reason: "rule",
        fire: null,
        account: "someone",
        ...more,
      };
      const [row] = await query<{ reply: Row }>(
        `select public.device_upload_link(device_key => $1, media_id => $2, kind => 'screenshot', taken_at => $3, account => $4,
           screen_no => 1, bytes => 1000, thumb_bytes => 100, is_blurred => false, reason => $5, fire => $6) as reply`,
        [keyOf(orgA, device), sent.id, sent.at, printOf(sent.account as string), sent.reason, sent.fire],
      );
      return { id: sent.id as string, ...row!.reply };
    });
  const no = async (doing: Promise<unknown>) =>
    doing.then(
      () => "taken",
      (error: Error) => error.message,
    );
  /** Each refusal ends the statement, so it goes back to where it was. */
  const denied = async (query: Query, doing: () => Promise<unknown>) => {
    await query("savepoint try");
    const answer = await no(doing());
    await query("rollback to savepoint try");
    return answer;
  };
  const ago = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

  it("takes a screenshot only for a rule that fired and asks for one", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, { actions: { shots: 5 } });
      const quiet = await rule(query, a, { actions: { lock: true } });
      await settled(query, a);
      const [one, two] = [fire(made, { at: ago(30) }), fire(quiet, { at: ago(30) })];
      await send(query, { ruleFires: [one, two] });
      expect(await denied(query, () => link(query, { at: ago(30) }))).toBe("invalid");
      expect(await denied(query, () => link(query, { at: ago(30), fire: randomUUID() }))).toBe("invalid");
      expect(await denied(query, () => link(query, { at: ago(30), fire: two.id }))).toBe("invalid");
      expect(await denied(query, () => link(query, { at: ago(15), fire: one.id }))).toBe("invalid");
      expect(await denied(query, () => link(query, { at: ago(30), fire: one.id, account: "counter" }, "stores"))).toBe(
        "invalid",
      );
      const { id } = await link(query, { at: ago(26), fire: one.id });
      await as(query, null, () => query("select public.device_media_done($1, $2)", [keyOf(orgA, "employee"), id]));
      expect(await query("select reason, rule_id from public.screenshots where entity_id = $1", [a.id])).toEqual([
        { reason: "rule", rule_id: made.id },
      ]);
    }));

  const clip = (query: Query, more: Row = {}) =>
    as(query, null, async () => {
      const sent = { id: randomUUID(), at: ago(20), seconds: 120, fire: null, ...more };
      const [row] = await query<{ reply: Row }>(
        `select public.device_clip_link(device_key => $1, recording => $2, started_at => $3, account => $4, seconds => $5,
           screen_no => 1, bytes => 1000, fire => $6) as reply`,
        [keyOf(orgA, "employee"), sent.id, sent.at, printOf("someone"), sent.seconds, sent.fire],
      );
      return { id: sent.id as string, ...row!.reply };
    });

  it("takes one clip for each time that it fired", () =>
    atTheDevice(async (query, a) => {
      await query("delete from public.recordings where entity_id = $1", [a.id]);
      const made = await rule(query, a, { type: "word", trigger: { what: "Failed" }, actions: { rec: 2 } });
      const quiet = await rule(query, a, { actions: { lock: true } });
      await settled(query, a);
      const [one, two] = [fire(made, { at: ago(20) }), fire(quiet, { at: ago(20) })];
      await send(query, { ruleFires: [one, two] });
      expect(await denied(query, () => clip(query))).toBe("invalid");
      expect(await denied(query, () => clip(query, { fire: two.id }))).toBe("invalid");
      expect(await denied(query, () => clip(query, { fire: one.id, seconds: 170 }))).toBe("invalid");
      expect(await denied(query, () => clip(query, { fire: one.id, at: ago(5) }))).toBe("invalid");
      // It can begin half a minute before the word appeared.
      const first = await clip(query, { fire: one.id, at: ago(20.5), seconds: 150 });
      // Asked again, for example because the answer got lost.
      expect(await clip(query, { fire: one.id, at: ago(20.5), seconds: 150, id: first.id })).toMatchObject({
        done: false,
      });
      expect(await denied(query, () => clip(query, { fire: one.id }))).toBe("invalid");
      // The device has nothing to do for it any more.
      expect(((await checkIn(query)).commands ?? []).filter(({ name }) => name === "record")).toEqual([]);
      await as(query, null, () =>
        query("select public.device_media_done($1, $2)", [keyOf(orgA, "employee"), first.id]),
      );
      expect(
        await query("select reason, rule_id, state, seconds from public.recordings where entity_id = $1", [a.id]),
      ).toEqual([{ reason: "rule", rule_id: made.id, state: "saved", seconds: 150 }]);
    }));
});

describe("pictures and clips that come late", () => {
  const link = (query: Query, name: string, fire: string, at: string) =>
    as(query, null, async () => {
      const text =
        name === "clip"
          ? `public.device_clip_link(device_key => $1, recording => $2, started_at => $3, account => $4, seconds => 30, screen_no => 1,
               bytes => 1000, fire => $5)`
          : `public.device_upload_link(device_key => $1, media_id => $2, kind => 'screenshot', taken_at => $3, account => $4,
               screen_no => 1, bytes => 1000, thumb_bytes => 100, is_blurred => false, reason => 'rule', fire => $5)`;
      await query("savepoint try");
      const answer = await query(`select ${text} as reply`, [
        keyOf(orgA, "employee"),
        randomUUID(),
        at,
        printOf("someone"),
        fire,
      ]).then(
        () => "taken",
        (error: Error) => error.message,
      );
      if (answer !== "taken") await query("rollback to savepoint try");
      return answer;
    });

  it("are taken for what the rule said when it fired, also after it was changed", () =>
    atTheDevice(async (query, a) => {
      await query("delete from public.recordings where entity_id = $1", [a.id]);
      const made = await rule(query, a, { actions: { shot1: true, rec: 1 } });
      const at = new Date(Date.now() - 2 * 3_600_000).toISOString();
      await settled(query, a);
      await rule(query, a, { actions: { lock: true } }, made.id);
      const one = fire(made, { at });
      await send(query, { ruleFires: [one] });
      expect(await link(query, "picture", one.id, at)).toBe("taken");
      expect(await link(query, "clip", one.id, at)).toBe("taken");
    }));

  it("aren't taken of someone whose screenshots are off", () =>
    atTheDevice(async (query, a) => {
      await query("delete from public.recordings where entity_id = $1", [a.id]);
      await query("delete from public.capture_settings where entity_id = $1", [a.id]);
      await query(
        `insert into public.capture_settings (entity_id, level, person_id, shot_minutes, shots_off, updated_at)
         values ($1, 'person', $2, 5, true, now() - interval '1 hour')`,
        [a.id, a.people.employee.id],
      );
      const made = await rule(query, a, { actions: { shot1: true, rec: 1 } });
      const one = fire(made);
      await send(query, { ruleFires: [one] });
      expect(await link(query, "picture", one.id, one.at)).toBe("invalid");
      expect(await link(query, "clip", one.id, one.at)).toBe("invalid");
    }));
});

describe("a rule that the site judges", () => {
  const day = (query: Query, a: Customer) =>
    query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
  const withShift = async (query: Query, a: Customer) => {
    await query("delete from public.shifts where entity_id = $1", [a.id]);
    await query(
      "insert into public.shifts (entity_id, team_id, name, starts, ends) values ($1, $2, 'Day', '09:30', '18:30')",
      [a.id, a.teams.desk],
    );
  };

  it("late start: once, after the rule's own grace, and not for before the rule was made", () =>
    atTheDevice(async (query, a) => {
      await withShift(query, a);
      await rule(query, a, { type: "late", trigger: { minutes: 20 }, actions: { shot1: true, push_manager: true } });
      await upload(query, "employee", { minutes: minutes("09:51", "kkk") });
      await day(query, a);
      expect(await alerts(query, a)).toEqual([]);
      await settled(query, a);
      await day(query, a);
      await day(query, a);
      expect(await alerts(query, a)).toMatchObject([
        {
          count: 1,
          person_id: a.people.employee.id,
          device_id: a.devices.employee,
          detail: { rule_type: "late", part: "late", minutes: 20 },
        },
      ]);
    }));

  it("early finish: when the shift is over", () =>
    atTheDevice(async (query, a) => {
      await withShift(query, a);
      await rule(query, a, { type: "late", trigger: { minutes: 20 } });
      await settled(query, a);
      await upload(query, "employee", { minutes: [...minutes("09:30", "k"), ...minutes("18:05", "k")] });
      await day(query, a);
      const look = (time: string) => query("select app.fire_early_finish($1)", [at(time)]);
      await look("18:35");
      expect(await alerts(query, a)).toEqual([]);
      await look("18:41");
      await look("18:42");
      expect(await alerts(query, a)).toMatchObject([{ count: 1, detail: { part: "early" } }]);
    }));

  it("counts from before a new name, and not from before a new limit", () =>
    atTheDevice(async (query, a) => {
      await withShift(query, a);
      const late = { type: "late", trigger: { minutes: 20 } };
      const made = await rule(query, a, late);
      await settled(query, a);
      await rule(query, a, { ...late, name: "Came late" }, made.id);
      await upload(query, "employee", { minutes: minutes("09:51", "kkk") });
      await day(query, a);
      expect(await alerts(query, a)).toHaveLength(1);
      await query("delete from public.rule_fires where entity_id = $1", [a.id]);
      await query("delete from public.alerts where entity_id = $1", [a.id]);
      await rule(query, a, { ...late, trigger: { minutes: 15 } }, made.id);
      await day(query, a);
      expect(await alerts(query, a)).toEqual([]);
    }));

  it("goes by the day on which a night shift began", () =>
    atTheDevice(async (query, a) => {
      const [{ day: weekday }] = (await query<{ day: number }>("select extract(isodow from $1::date)::int as day", [
        yesterday,
      ])) as [{ day: number }];
      const holds = async (days: number[]) => {
        const made = await rule(query, a, {
          type: "late",
          trigger: { minutes: 20 },
          valid_mode: "while",
          conditions: { days },
        });
        const [row] = await query<{ holds: boolean }>(
          `select app.rule_holds(r, $2, $3, $4::timestamptz + interval '1 day', $5) as holds from public.rules r where r.id = $1`,
          [made.id, a.devices.employee, a.people.employee.id, at("03:00"), yesterday],
        );
        return row!.holds;
      };
      expect(await holds([weekday])).toBe(true);
      expect(await holds([(weekday % 7) + 1])).toBe(false);
    }));

  it("private time over the rule's own limit, once a day", () =>
    atTheDevice(async (query, a) => {
      await rule(query, a, { type: "priv", trigger: { minutes: 3 } });
      await settled(query, a);
      await upload(query, "employee", { minutes: minutes("12:00", "ppp") });
      await day(query, a);
      expect(await alerts(query, a)).toEqual([]);
      await upload(query, "employee", { minutes: minutes("13:00", "pp") });
      await day(query, a);
      await day(query, a);
      expect(await alerts(query, a)).toMatchObject([{ count: 1, detail: { rule_type: "priv", minutes: 3 } }]);
    }));

  it("a device that went silent, for as long as the rule says", () =>
    atTheDevice(async (query, a) => {
      await withShift(query, a);
      await query("update public.alert_rules set is_on = false where entity_id = $1 and type = 'device_silent'", [
        a.id,
      ]);
      await rule(query, a, { type: "offline", trigger: { minutes: 25 }, actions: { push_manager: true } });
      await settled(query, a);
      await upload(query, "employee", { minutes: [...minutes("09:30", "k"), ...minutes("10:30", "k")] });
      // The other device stays on, so it isn't a power cut.
      await upload(query, "stores", { minutes: minutes("10:00", "k".repeat(60), "counter") });
      await day(query, a);
      await query("update public.devices set last_seen_at = $2 where id = $1", [a.devices.employee, at("10:31")]);
      await query("update public.devices set last_seen_at = $2 where id = $1", [a.devices.stores, at("10:57")]);
      const look = (time: string) => query("select app.raise_silent_devices($1)", [at(time)]);
      await look("10:50");
      expect(await alerts(query, a)).toEqual([]);
      await look("10:57");
      await look("10:58");
      expect(await alerts(query, a)).toMatchObject([
        {
          count: 1,
          device_id: a.devices.employee,
          person_id: a.people.employee.id,
          detail: { rule_type: "offline", minutes: 25 },
        },
      ]);
    }));

  it("DayDesk stopped, blocked, or a removal that was tried", () =>
    atTheDevice(async (query, a) => {
      await rule(query, a, { name: "Stopped", type: "tamper", trigger: { kinds: ["stopped"] } });
      await rule(query, a, { name: "Blocked", type: "tamper", trigger: { kinds: ["blocked"] } });
      await rule(query, a, { name: "Removal", type: "tamper", trigger: { kinds: ["removal"] } });
      const event = (how?: string) =>
        as(query, null, () =>
          query("select public.device_upload_batch($1, $2, $3)", [
            keyOf(orgA, "employee"),
            randomUUID(),
            JSON.stringify([{ id: randomUUID(), kind: "tamper", at: new Date().toISOString(), ...(how && { how }) }]),
          ]),
        );
      const names = async () => (await alerts(query, a)).map(({ detail, count }) => [detail.rule, count]);
      await event();
      expect(await names()).toEqual([["Stopped", 1]]);
      await event("blocked");
      expect(await names()).toEqual([
        ["Stopped", 1],
        ["Blocked", 1],
      ]);
      await as(query, null, () =>
        query("select public.device_uninstall_request($1, $2, '12345678')", [keyOf(orgA, "employee"), randomUUID()]),
      );
      expect(await names()).toEqual([
        ["Stopped", 1],
        ["Blocked", 1],
        ["Removal", 1],
      ]);
    }));

  it("asks the device to act, for 10 minutes, while the same person is there", () =>
    atTheDevice(async (query, a) => {
      await withShift(query, a);
      await rule(query, a, {
        type: "tamper",
        trigger: { kinds: ["removal"] },
        actions: { shots: 3, warn: true, push_manager: true },
      });
      await as(query, null, () =>
        query("select public.device_uninstall_request($1, $2, '12345678')", [keyOf(orgA, "employee"), randomUUID()]),
      );
      const [fired] = await query<{ id: string }>("select id from public.rule_fires where entity_id = $1", [a.id]);
      const command = { name: "rule", id: fired!.id, type: "tamper", do: { screenshots: 3, warn: true } };
      expect(await commands(query)).toEqual([command]);
      expect(await commands(query)).toEqual([command]);
      await setMode(query, a.people.employee, "background");
      expect(await commands(query)).toEqual([{ ...command, do: { screenshots: 3 } }]);
      await query("update public.rule_fires set created_at = now() - interval '11 minutes' where id = $1", [fired!.id]);
      expect(await commands(query)).toEqual([]);
    }));

  it("asks once for one alert, and no more once the rule is off", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, { type: "tamper", trigger: { kinds: ["stopped"] }, actions: { lock: true } });
      await stopped(query, "employee", 3);
      expect(await commands(query)).toHaveLength(1);
      await asked(query, a.people.admin, "public.rule_toggle($1, false)", [made.id]);
      expect(await commands(query)).toEqual([]);
    }));

  it("covers a multi-user device by its place while nobody known is signed in", () =>
    atTheDevice(async (query, a) => {
      await forSeveral(query, a);
      await rule(query, a, { scope: [pick("all", null)], type: "tamper", trigger: { kinds: ["stopped"] } });
      const scope = [pick("area", a.areas.stores)];
      const signin = await rule(query, a, { scope, type: "signin", trigger: { tries: 3, minutes: 10 } });
      await rule(query, a, { scope, type: "idle", trigger: { minutes: 30 } });
      await signedIn(query, a, a.devices.stores, null);
      expect((await told(query, "stores")).map(({ id }) => id)).toEqual([signin.id]);
      await stopped(query, "stores");
      expect(await alerts(query, a)).toMatchObject([{ person_id: null, device_id: a.devices.stores }]);
    }));

  it("holds only while its conditions are true", () =>
    atTheDevice(async (query, a) => {
      await withShift(query, a);
      const removal = (conditions: Row) =>
        rule(query, a, { type: "tamper", trigger: { kinds: ["removal"] }, valid_mode: "while", conditions });
      const holds = async (conditions: Row, time: string) => {
        const { id } = await removal(conditions);
        const [row] = await query<{ holds: boolean }>(
          "select app.rule_holds(r, $2, $3, $4) as holds from public.rules r where r.id = $1",
          [id, a.devices.employee, a.people.employee.id, at(time)],
        );
        return row!.holds;
      };
      expect(await holds({ shift: true }, "12:00")).toBe(true);
      expect(await holds({ shift: true }, "19:00")).toBe(false);
      expect(await holds({ off_shift: true }, "12:00")).toBe(false);
      expect(await holds({ off_shift: true }, "19:00")).toBe(true);
      const weekday = new Date(`${yesterday}T12:00:00Z`).getUTCDay() || 7;
      expect(await holds({ days: [weekday] }, "12:00")).toBe(true);
      expect(await holds({ days: [(weekday % 7) + 1] }, "12:00")).toBe(false);
      await upload(query, "employee", {
        minutes: minutes("11:55", "kkkkkk"),
        apps: [piece("11:55", "12:00", "Tally Prime")],
      });
      expect(await holds({ app: "tally" }, "11:58")).toBe(true);
      expect(await holds({ app: "Excel" }, "11:58")).toBe(false);
      await query("delete from public.timer_segments where entity_id = $1", [a.id]);
      await query("delete from public.timer_entries where entity_id = $1", [a.id]);
      expect(await holds({ no_timer: true }, "12:00")).toBe(true);
      await asked(query, a.people.employee, "public.timer_start($1)", [a.task]);
      expect(await holds({ no_timer: true }, "12:00")).toBe(false);
    }));

  it("stays quiet where alerts are silenced for today", () =>
    atTheDevice(async (query, a) => {
      await withShift(query, a);
      await rule(query, a, { type: "late", trigger: { minutes: 20 }, actions: { shot1: true, push_manager: true } });
      await settled(query, a);
      await query(
        "insert into public.alert_silences (entity_id, location_id, day, silenced_by) values ($1, $2, $3, $4)",
        [a.id, a.locations.head, yesterday, a.people.admin.id],
      );
      await upload(query, "employee", { minutes: minutes("10:30", "kkk") });
      await day(query, a);
      expect(await alerts(query, a)).toEqual([]);
      expect(await commands(query)).toEqual([]);
    }));
});

describe("what people see of it", () => {
  it("is an alert like any other, and the person can say that it is wrong", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a);
      await send(query, { ruleFires: [fire(made, { what: "amazon.in" })] });
      const page = await asked<{ alerts: Row[] }>(query, a.people.admin, "public.alerts_page('new', 1)");
      expect(page.alerts).toMatchObject([{ type: "rule", detail: { rule: "Shopping sites", what: "amazon.in" } }]);
      const mine = await asked<{ alerts: Row[] }>(query, a.people.employee, "public.my_alerts(1)");
      expect(mine.alerts).toMatchObject([{ type: "rule", detail: { rule: "Shopping sites" } }]);
      // The rule says itself whether the person is told on the device.
      expect(((await checkIn(query)).commands ?? []).filter(({ name }) => name === "alert")).toEqual([]);
      expect(await refused(query, a.people.outsider, "public.alerts_page('new', 1)")).toBe("forbidden");
    }));

  it("shows each reader only whom they see, and nobody that a rule was about them", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, { scope: [pick("all", null)] });
      const look = async (person: Person) => {
        const page = await asked<{ rules: Row[]; figures: Row }>(query, person, "public.rules_page()");
        const { last_fired_at, last_fired_for, people } = page.rules[0]!;
        return { fired: !!last_fired_at, for: last_fired_for, people, waiting: page.figures.waiting_devices };
      };
      await query("update public.devices set last_seen_at = now() - interval '1 hour' where entity_id = $1", [a.id]);
      await send(query, { ruleFires: [fire(made)] });
      const all = await look(a.people.admin);
      expect(all).toMatchObject({ fired: true, for: "employee Test" });
      expect(all.waiting).toHaveLength(2);
      // Someone who sees only themselves.
      await query("update public.users set scope_set_id = null where id = $1", [a.people.auditor.id]);
      expect(await look(a.people.auditor)).toEqual({ fired: false, for: null, people: 1, waiting: [] });
      // The manager, about themselves.
      await query("delete from public.rule_fires where entity_id = $1", [a.id]);
      await query(
        `insert into public.rule_fires (entity_id, rule_id, device_id, sent_id, person_id, location_id, area_id, fired_at)
         select entity_id, $2, id, gen_random_uuid(), $3, location_id, area_id, now() from public.devices where id = $1`,
        [a.devices.employee, made.id, a.people.manager.id],
      );
      expect(await look(a.people.manager)).toMatchObject({ fired: false, for: null });
      expect(await look(a.people.admin)).toMatchObject({ fired: true, for: "manager Test" });
    }));

  it("counts what rules did yesterday", () =>
    atTheDevice(async (query, a) => {
      const made = await rule(query, a, { actions: { shot1: true, push_manager: true } });
      await settled(query, a);
      const one = fire(made, { at: at("12:00").toISOString() });
      await send(query, { ruleFires: [one, fire(made, { at: at("16:00").toISOString() }), fire(made)] });
      const page = await asked<{ yesterday: Row }>(query, a.people.admin, "public.rules_page()");
      expect(page.yesterday).toEqual({ fired: 2, shots: 0, clips: 0, notices: 2 });
    }));
});
