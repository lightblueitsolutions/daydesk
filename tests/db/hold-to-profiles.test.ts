import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, type Query, type Row } from "./client";
import { at, minutes, orgA, piece, upload, withDevicesOn } from "./device-data";
import { asked, refused } from "./people-ask";
import { create, include, put, read, say } from "./profile-calls";
import { keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

/** The version of the Windows program that can hold someone to a profile, and one that can't. */
const able = "0.2.0";
const old = "0.1.34";

/** The employee is at their own device, in Interactive mode. The company's list knows a few names. */
const atWork = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    for (const table of [
      "profile_requests",
      "email_recipients",
      "rule_fires",
      "alerts",
      "rules",
      "notifications",
      "productivity_items",
    ])
      await query(`delete from public.${table} where entity_id = $1`, [a.id]);
    await query("delete from public.scope_items where entity_id = $1", [a.id]);
    await query("delete from app.outbox");
    await query("delete from app.apps_seen where entity_id = $1", [a.id]);
    await query("update public.devices set program_version = $2 where entity_id = $1", [a.id, able]);
    await mode(query, a.people.employee, "interactive");
    await put(
      query,
      a.people.admin,
      "company",
      { changes: Object.entries(company).map(([name, verdict]) => ({ name, verdict })) },
      "today",
    );
    await work(query, a);
  });
const company = { Tally: "productive", Notepad: "neutral", "youtube.com": "unproductive", Solitaire: "unproductive" };
const mode = (query: Query, person: Person, mode: string) =>
  query("update public.users set mode_override = $2 where id = $1", [person.id, mode]);

type Saved = { id: string; number: string };
const typedRule = (actions: Row, more: Row = {}, trigger: Row = {}) => ({
  name: "Only what is on the profile",
  type: "profile",
  trigger: { profile: "own", part: "outside", minutes: 0, ...trigger },
  scope: [include("all")],
  valid_mode: "always",
  actions,
  ...more,
});
const saveRule = "public.rule_save($1, $2)";
/** A rule for everyone about their own profile. It is 20 days old, and has blocked for 9 days. */
const rule = async (query: Query, a: Customer, actions: Row, more: Row = {}, trigger: Row = {}) => {
  const made = await asked<Saved>(query, a.people.admin, saveRule, [null, typedRule(actions, more, trigger)]);
  await query(
    `update public.rules set created_at = now() - interval '20 days', active_since = now() - interval '9 days',
       changed_at = now() - interval '9 days', holds_since = holds_since - interval '9 days' where id = $1`,
    [made.id],
  );
  return made;
};
type Item = { app?: string; site?: string };
type Verdict = { rule: string; app?: string; site?: string; answer: "ask" | "block"; state?: string };
type Judged = { version: string; answers: Verdict[] };
const judge = (query: Query, items: Item[], device = "employee", name = "someone") =>
  as(query, null, async () => {
    const [row] = await query<{ reply: Judged }>("select public.device_judge($1, $2, $3) as reply", [
      keyOf(orgA, device),
      printOf(name),
      JSON.stringify(items),
    ]);
    return row!.reply;
  });
/** What is held back of these, as "block youtube.com". */
const held = async (query: Query, items: (Item | string)[], device?: string, name?: string) =>
  (
    await judge(
      query,
      items.map((one) => (typeof one === "string" ? (one.includes(".") ? { site: one } : { app: one }) : one)),
      device,
      name,
    )
  ).answers.map(({ answer, app, site }) => `${answer} ${app ?? site}`);
const everything = ["Tally", "Notepad", "youtube.com", "Solitaire", "Never Seen", "never.example", "Windows Explorer"];
const usedLongAgo = (query: Query, a: Customer, kind: string, ...names: string[]) =>
  query(
    `insert into app.apps_seen (entity_id, kind, name, is_used, used_since) select $1, $2, unnest($3::text[]), true, now() - interval '30 days'`,
    [a.id, kind, names],
  );

type Reply = { settings: { otherAccounts: { rules?: Row[] } }; commands?: Row[]; profile_version?: string };
const checkIn = (query: Query, device = "employee", name = "someone", version = able) =>
  as(query, null, async () => {
    const [row] = await query<{ reply: Reply }>(
      `select public.device_check_in(device_key => $1, settings_version => null, program_version => $3, device_clock => now(),
         account => $2) as reply`,
      [keyOf(orgA, device), JSON.stringify({ name, fingerprint: printOf(name) }), version],
    );
    return row!.reply;
  });
const told = async (query: Query, device?: string, name?: string, version?: string) =>
  (await checkIn(query, device, name, version)).settings.otherAccounts.rules ?? [];

const fire = (made: Saved, what: string, block: string, more: Row = {}) => ({
  id: randomUUID(),
  rule: made.id,
  account: printOf("someone"),
  at: new Date().toISOString(),
  what,
  block,
  ...(what.includes(".") && { site: true }),
  ...more,
});
const send = (query: Query, logs: Record<string, unknown>, device = "employee") => upload(query, device, { logs });
/** Presses "Ask for it" on the window about this name. */
const ask = async (query: Query, made: Saved, what: string, more: Row = {}, device = "employee", name = "someone") => {
  const one = fire(made, what, "ask", { account: printOf(name) });
  const answer = {
    id: randomUUID(),
    account: printOf(name),
    fire: one.id,
    ask: true,
    ...(what.includes(".") && { site: true }),
    ...more,
  };
  return (await send(query, { ruleFires: [one], ruleAnswers: [answer] }, device)).refused;
};
const alerts = (query: Query, a: Customer) =>
  query<{ detail: Row; count: number }>(
    "select detail, count from public.alerts where entity_id = $1 and type = 'rule' order by fired_at, cmin::text::bigint",
    [a.id],
  );
type Request = {
  id: string;
  name: string;
  kind: string;
  note?: string;
  who?: string;
  device: string;
  state: string;
  times: number;
  decided_by: string | null;
  takes_off: boolean;
  lists: { id: string | null; name: string | null }[] | null;
};
const requests = (query: Query, by: Person) => asked<Request[]>(query, by, "public.profile_requests_page()");
const answerCall = "public.profile_request_answer($1, $2, $3, $4)";
const answerTo = (
  query: Query,
  by: Person,
  id: string,
  allowed: boolean,
  list: string | null = null,
  verdict = "productive",
) => asked<{ device: string; blocks: boolean }>(query, by, answerCall, [id, allowed, list, verdict]);
const bell = (query: Query, person: Person) =>
  query<{ event: string; facts: Row; link: string }>(
    "select event, facts, link from public.notifications where person_id = $1 order by created_at, cmin::text::bigint",
    [person.id],
  );

describe("what a device is told of a rule that blocks by profile", () => {
  it("how long, and what to do. Never which names", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true, shot1: true });
      const reply = await checkIn(query);
      expect(reply.settings.otherAccounts.rules).toMatchObject([
        { id: made.id, type: "profile", minutes: 0, do: { screenshot: true, block: true, ask: true } },
      ]);
      expect(JSON.stringify(reply)).not.toContain("youtube.com");
      expect(reply.profile_version).toMatch(/^[0-9a-f]{32}$/);
    }));

  it("nothing while it is on trial, or when it only tells, or on a program that can't", () =>
    atWork(async (query, a) => {
      await rule(query, a, { block: true, trial: true });
      await rule(query, a, { shot1: true });
      expect(await told(query)).toEqual([]);
      expect(await checkIn(query)).not.toHaveProperty("profile_version");
      await rule(query, a, { ask: true });
      expect(await told(query)).toHaveLength(1);
      expect(await told(query, "employee", "someone", old)).toEqual([]);
      expect(await told(query, "employee", "someone", "0.10.1")).toHaveLength(1);
    }));

  it("no window for someone in Background mode, and one on a shared device", () =>
    atWork(async (query, a) => {
      await rule(query, a, { block: true });
      await mode(query, a.people.employee, "background");
      expect(await told(query)).toMatchObject([{ do: { block: true } }]);
      expect((await told(query))[0]!.do).not.toHaveProperty("ask");
      expect(await told(query, "stores", "counter")).toMatchObject([{ do: { block: true, ask: true } }]);
    }));

  it("refuses what makes no sense", () =>
    atWork(async (query, a) => {
      for (const actions of [{ block: true, ask: true }, { trial: true }, { trial: true, shot1: true }])
        expect(await refused(query, a.people.admin, saveRule, [null, typedRule(actions)])).toBe("invalid: actions");
      const web = typedRule({ ask: true }, { type: "web", trigger: { what: "youtube.com", minutes: 0 } });
      expect(await refused(query, a.people.admin, saveRule, [null, web])).toBe("invalid: actions");
    }));
});

describe("what a device asks", () => {
  it("blocks what the profile marks unproductive and what was in use but on no list", () =>
    atWork(async (query, a) => {
      await usedLongAgo(query, a, "app", "Games Hub");
      await usedLongAgo(query, a, "site", "movies.example");
      await rule(query, a, { block: true });
      expect(await held(query, [...everything, "Games Hub", "movies.example"])).toEqual([
        "block Games Hub",
        // Nobody here used it before the rule: perhaps a new version of a program that the business needs.
        "ask Never Seen",
        "block Solitaire",
        "block movies.example",
        "ask never.example",
        "block youtube.com",
      ]);
    }));

  it("never holds back Windows, DayDesk, printing, a browser by itself or a sign-in page, whatever a list says", () =>
    atWork(async (query, a) => {
      const away = await create(
        query,
        a.people.admin,
        "Keep away",
        [],
        { "Windows Explorer": "neutral", "Google Chrome": "neutral", "daydesk.in": "neutral", "google.com": "neutral" },
        "today",
      );
      const never = [
        ...["Windows Explorer", "Google Chrome", "Print driver host for applications", "DayDesk", "LogonUI"],
        ...["www.daydesk.in", "accounts.google.com", "login.microsoftonline.com"],
      ];
      for (const name of never.slice(0, 5)) await say(query, a.people.admin, "company", name, "unproductive", "today");
      await say(query, a.people.admin, "company", "google.com", "unproductive", "today");
      await usedLongAgo(query, a, "site", "login.microsoftonline.com");
      await rule(query, a, { block: true });
      await rule(query, a, { block: true }, {}, { profile: away, part: "listed" });
      expect(await held(query, never)).toEqual([]);
      expect(await held(query, ["mail.google.com"])).toEqual(["block mail.google.com", "block mail.google.com"]);
    }));

  it("says nothing during Private time", () =>
    atWork(async (query, a) => {
      await rule(query, a, { block: true });
      await query(
        `insert into public.private_time (entity_id, device_id, sent_id, person_id, location_id, area_id, started_at)
         select entity_id, id, gen_random_uuid(), $2, location_id, area_id, now() - interval '5 minutes' from public.devices where id = $1`,
        [a.devices.employee, a.people.employee.id],
      );
      expect(await judge(query, [{ site: "youtube.com" }])).toEqual({ version: "", answers: [] });
    }));

  it("a rule that asks never says block", () =>
    atWork(async (query, a) => {
      await rule(query, a, { ask: true });
      expect(await held(query, everything)).toEqual([
        "ask Never Seen",
        "ask Solitaire",
        "ask never.example",
        "ask youtube.com",
      ]);
    }));

  it("everything that a chosen profile lists, and nothing else", () =>
    atWork(async (query, a) => {
      const away = await create(query, a.people.admin, "Keep away", [], {
        "chat.example": "neutral",
        Chess: "productive",
      });
      await rule(query, a, { block: true }, {}, { profile: away, part: "listed" });
      expect(await held(query, [...everything, "chat.example", "Chess"])).toEqual([
        "block Chess",
        "block chat.example",
      ]);
    }));

  it("reads an address like the reports do, and leaves out what can't be read", () =>
    atWork(async (query, a) => {
      await rule(query, a, { block: true });
      expect(
        (await judge(query, [{ site: "https://WWW.YouTube.com/watch?v=1" }, { site: "a b" }, {}, { app: "" }])).answers,
      ).toMatchObject([{ site: "youtube.com", answer: "block" }]);
      expect((await judge(query, [])).answers).toEqual([]);
    }));

  it("each person and device by their own profiles", () =>
    atWork(async (query, a) => {
      await create(query, a.people.admin, "Billing", [include("device", a.devices.stores)], {
        "youtube.com": "productive",
      });
      await rule(query, a, { block: true });
      expect(await held(query, ["youtube.com"])).toEqual(["block youtube.com"]);
      expect(await held(query, ["youtube.com"], "stores", "counter")).toEqual([]);
    }));

  it("nothing for a device without such a rule, an unknown key, or too much at once", () =>
    atWork(async (query, a) => {
      expect(await held(query, everything)).toEqual([]);
      await rule(query, a, { block: true });
      const [first] = await query<{ entity_id: string }>("select entity_id from public.devices where id = $1", [
        a.devices.employee,
      ]);
      expect(first).toBeDefined();
      for (const [key, items, why] of [
        ["not a key", "[]", /forbidden/],
        [keyOf(orgA, "employee"), "{}", /invalid/],
        [keyOf(orgA, "employee"), JSON.stringify(Array(101).fill({ app: "A" })), /limit_reached/],
      ] as const) {
        await query("savepoint one");
        await expect(
          as(query, null, () => query("select public.device_judge($1, $2, $3)", [key, printOf("someone"), items])),
        ).rejects.toThrow(why);
        await query("rollback to one");
      }
    }));

  it("says a new version after each change that matters", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true });
      const seen = new Set<string>();
      const isNew = async () => {
        const { version } = await judge(query, []);
        expect((await checkIn(query)).profile_version).toBe(version);
        const was = seen.has(version);
        seen.add(version);
        return !was;
      };
      // The clock stands still inside a test.
      await query("set local session_replication_role = replica");
      await query("update public.productivity_groups set updated_at = now() - interval '1 hour' where entity_id = $1", [
        a.id,
      ]);
      await query("set local session_replication_role = origin");
      expect(await isNew()).toBe(true);
      expect(await isNew()).toBe(false);
      await say(query, a.people.admin, "company", "Solitaire", "neutral", "today");
      expect(await isNew()).toBe(true);
      await create(query, a.people.admin, "Own", [include("person", a.people.employee.id)], { Chess: "neutral" });
      expect(await isNew()).toBe(true);
      await ask(query, made, "Never Seen");
      expect(await isNew()).toBe(true);
    }));
});

describe("what the device did", () => {
  it("is an alert that names it, and that says whether it was blocked", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true });
      expect((await send(query, { ruleFires: [fire(made, "youtube.com", "done")] })).refused).toEqual([]);
      expect(await alerts(query, a)).toMatchObject([
        {
          count: 1,
          detail: { rule_type: "profile", what: "youtube.com", block: "done", part: "outside", whose: "own" },
        },
      ]);
    }));

  it("keeps no name that the rule doesn't watch for", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true });
      await send(query, { ruleFires: [fire(made, "Tally", "done")] });
      expect((await alerts(query, a))[0]!.detail).not.toHaveProperty("what");
    }));

  it("isn't judged a second time by the site, but a program that can't is", () =>
    atWork(async (query, a) => {
      await rule(query, a, { block: true });
      await put(query, a.people.admin, "company", { changes: [{ name: "youtube.com", verdict: "unproductive" }] });
      const visit = () =>
        upload(query, "employee", {
          apps: [piece("10:00", "10:20", "Google Chrome", { address: "https://youtube.com/1" })],
        });
      await visit();
      expect(await alerts(query, a)).toEqual([]);
      await query("update public.devices set program_version = $2 where id = $1", [a.devices.employee, old]);
      await query("delete from public.app_usage where device_id = $1", [a.devices.employee]);
      await visit();
      expect(await alerts(query, a)).toMatchObject([{ detail: { what: "youtube.com" } }]);
      expect((await alerts(query, a))[0]!.detail).not.toHaveProperty("block");
    }));
});

describe("a trial", () => {
  const day = (query: Query, a: Customer) =>
    query<{ name: string; times: number; person_id: string | null }>(
      `select t.name, cardinality(t.moments) as times, t.person_id from app.rule_trials t join public.rules r on r.id = t.rule_id
       where r.entity_id = $1 order by t.name, t.person_id nulls last`,
      [a.id],
    );
  /** Yesterday counts as well. */
  const lists = (query: Query, a: Customer) =>
    put(query, a.people.admin, "company", {
      changes: Object.entries(company).map(([name, verdict]) => ({ name, verdict })),
    });
  const use = (query: Query, ...pieces: Row[]) => upload(query, "employee", { apps: pieces });

  it("lists what would have been blocked, each name by itself, and tells nobody", () =>
    atWork(async (query, a) => {
      await lists(query, a);
      const made = await rule(query, a, { block: true, trial: true, push_manager: true, shot1: true });
      await use(
        query,
        piece("10:00", "10:05", "Solitaire"),
        piece("10:05", "10:10", "Never Seen"),
        piece("10:10", "10:20", "Tally"),
        piece("11:00", "11:05", "Solitaire"),
      );
      // The same visit goes on in the next upload.
      await use(query, piece("11:05", "11:09", "Solitaire"));
      expect(await day(query, a)).toMatchObject([
        { name: "Never Seen", times: 1 },
        { name: "Solitaire", times: 2 },
      ]);
      expect(await alerts(query, a)).toEqual([]);
      const page = await asked<{ trial: Row; rule: Row }>(query, a.people.admin, "public.rule_page($1)", [made.number]);
      expect(page.trial).toEqual({
        count: 2,
        names: [
          { kind: "app", name: "Solitaire", times: 2, devices: 1, people: 1, last_at: expect.any(String) },
          { kind: "app", name: "Never Seen", times: 1, devices: 1, people: 1, last_at: expect.any(String) },
        ],
      });
    }));

  it("counts from when the minutes were over", () =>
    atWork(async (query, a) => {
      await lists(query, a);
      await rule(query, a, { block: true, trial: true }, {}, { minutes: 10 });
      await use(query, piece("10:00", "10:08", "Solitaire"), piece("10:08", "10:12", "Never Seen"));
      expect(await day(query, a)).toEqual([]);
      await use(query, piece("12:00", "12:11", "Solitaire"));
      expect(await day(query, a)).toMatchObject([{ name: "Solitaire", times: 1 }]);
    }));

  it("forgets what turns out to be Private time, and what is older than 30 days", () =>
    atWork(async (query, a) => {
      await lists(query, a);
      await rule(query, a, { block: true, trial: true });
      await use(query, piece("10:00", "10:05", "Solitaire"));
      await upload(query, "employee", { minutes: minutes("09:55", "p".repeat(20)) });
      expect(await day(query, a)).toEqual([]);
      // Only the visit in Private time goes. The others of that day stay.
      await use(query, piece("12:00", "12:05", "Solitaire"), piece("14:00", "14:05", "Solitaire"));
      expect(await day(query, a)).toMatchObject([{ times: 2 }]);
      await upload(query, "employee", { minutes: minutes("13:58", "p".repeat(10)) });
      expect(await day(query, a)).toMatchObject([{ times: 1 }]);
      await query("update app.rule_trials set day = current_date - 31");
      await query("select app.job_notifications()");
      expect(await day(query, a)).toEqual([]);
    }));

  it("shows a manager only their own people", () =>
    atWork(async (query, a) => {
      await lists(query, a);
      const made = await rule(query, a, { ask: true, trial: true });
      await use(query, piece("10:00", "10:05", "Solitaire"));
      await upload(query, "stores", {
        apps: [piece("10:00", "10:05", "Chess", { account: printOf("counter") })],
      });
      const seen = async (by: Person) =>
        (
          await asked<{ trial: { names: { name: string }[] } }>(query, by, "public.rule_page($1)", [made.number])
        ).trial.names.map(({ name }) => name);
      expect((await seen(a.people.admin)).sort()).toEqual(["Chess", "Solitaire"]);
      expect(await seen(a.people.manager)).toEqual(["Solitaire"]);
    }));

  it("ends when the rule goes live, and what was in use by then is blocked from there on", () =>
    atWork(async (query, a) => {
      const save = (id: string | null, actions: Row) =>
        asked<Saved>(query, a.people.admin, saveRule, [id, typedRule(actions)]);
      const since = async (id: string) =>
        (await query<{ since: Date | null }>("select holds_since as since from public.rules where id = $1", [id]))[0]!
          .since;
      const { id } = await save(null, { block: true, trial: true });
      expect(await since(id)).toBeNull();
      await usedLongAgo(query, a, "app", "Games Hub");
      expect(await held(query, ["Games Hub"])).toEqual([]);
      await save(id, { block: true });
      const live = await since(id);
      expect(live).not.toBeNull();
      expect(await held(query, ["Games Hub", "Never Seen"])).toEqual(["block Games Hub", "ask Never Seen"]);
      // Another change doesn't begin anew.
      await query("update public.rules set holds_since = now() - interval '3 days' where id = $1", [id]);
      await save(id, { block: true, loc: true });
      expect(live!.getTime() - (await since(id))!.getTime()).toBe(3 * 86_400_000);
      await save(id, { block: true, trial: true });
      expect(await since(id)).toBeNull();
    }));

  it("the page names the devices whose program can't follow the rule yet", () =>
    atWork(async (query, a) => {
      await query("update public.devices set program_version = $2 where id = $1", [a.devices.stores, old]);
      const numbers = await query<{ number: string }>("select number from public.devices where id = $1", [
        a.devices.stores,
      ]);
      const page = async (made: Saved) =>
        asked<{ too_old: string[] | null }>(query, a.people.admin, "public.rule_page($1)", [made.number]);
      const live = await rule(query, a, { block: true });
      expect((await page(live)).too_old).toEqual(numbers.map(({ number }) => number));
      expect((await page(await rule(query, a, { block: true, trial: true }))).too_old).toBeNull();
      expect((await page(await rule(query, a, { shot1: true }))).too_old).toBeNull();
    }));
});

describe("a request from the device", () => {
  it("waits for whoever may change profiles, who hears of it once", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true });
      expect(await ask(query, made, "Never Seen", { note: "  For the new scanner " })).toEqual([]);
      expect(await ask(query, made, "never seen")).toEqual([]);
      expect(await requests(query, a.people.admin)).toMatchObject([
        {
          name: "Never Seen",
          kind: "app",
          note: "For the new scanner",
          who: "employee Test",
          state: "waiting",
          times: 2,
          takes_off: false,
          lists: [{ id: null, name: null }],
        },
      ]);
      expect((await bell(query, a.people.admin)).map(({ event, link }) => [event, link])).toEqual([
        ["app_asked", "/mon-profiles"],
      ]);
      // They may go on until someone has answered.
      expect(await held(query, ["Never Seen", "youtube.com"])).toEqual(["block youtube.com"]);
      // What is blocked stays blocked while it waits.
      await ask(query, made, "youtube.com");
      expect((await judge(query, [{ site: "youtube.com" }])).answers).toMatchObject([
        { answer: "block", state: "waiting" },
      ]);
    }));

  it("allowed: it stands on the chosen list from today on, and opens at once", () =>
    atWork(async (query, a) => {
      const own = await create(
        query,
        a.people.admin,
        "Counter",
        [include("person", a.people.employee.id)],
        { Tally: "productive" },
        "today",
      );
      const made = await rule(query, a, { block: true });
      await ask(query, made, "youtube.com");
      const [one] = await requests(query, a.people.admin);
      expect(one!.lists).toEqual([
        { id: own, name: "Counter" },
        { id: null, name: null },
      ]);
      expect(await answerTo(query, a.people.admin, one!.id, true, own, "neutral")).toEqual({
        device: a.devices.employee,
        blocks: true,
      });
      expect(await held(query, ["youtube.com"])).toEqual([]);
      expect((await read(query, a.people.admin, own))!.entries).toContainEqual(
        expect.objectContaining({
          kind: "site",
          name: "youtube.com",
          verdict: "neutral",
          from_day: expect.any(String),
        }),
      );
      // Everyone else is still held to the company's list.
      expect(await held(query, ["youtube.com"], "stores", "counter")).toEqual(["block youtube.com"]);
      expect((await requests(query, a.people.admin))[0]).toMatchObject({
        state: "allowed",
        decided_by: "admin Test",
        lists: null,
      });
      const heard = (await bell(query, a.people.employee)).filter(({ event }) => event === "app_answered");
      expect(heard.map(({ facts }) => facts.state)).toEqual(["allowed"]);
      expect(
        await query("select action, detail from public.audit_log where entity_id = $1 and action like 'App request%'", [
          a.id,
        ]),
      ).toHaveLength(1);
      expect(await refused(query, a.people.admin, answerCall, [one!.id, false, null, "productive"])).toBe("answered");
    }));

  it("says so when a closer profile still holds it back", () =>
    atWork(async (query, a) => {
      await create(
        query,
        a.people.admin,
        "Counter",
        [include("person", a.people.employee.id)],
        { "youtube.com": "unproductive" },
        "today",
      );
      const made = await rule(query, a, { block: true });
      await ask(query, made, "youtube.com");
      const [one] = await requests(query, a.people.admin);
      expect(await refused(query, a.people.admin, answerCall, [one!.id, true, null, "productive"])).toBe("still_held");
      // Nothing of it was saved, and nobody was told that they can use it.
      expect(await requests(query, a.people.admin)).toMatchObject([{ state: "waiting" }]);
      expect((await bell(query, a.people.employee)).filter(({ event }) => event === "app_answered")).toEqual([]);
      expect(await held(query, ["youtube.com"])).toEqual(["block youtube.com"]);
    }));

  it("declined: it is blocked from now on, also when nobody had used it before", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true });
      await ask(query, made, "Never Seen");
      const [one] = await requests(query, a.people.admin);
      await answerTo(query, a.people.admin, one!.id, false);
      expect((await judge(query, [{ app: "Never Seen" }])).answers).toMatchObject([
        { answer: "block", state: "declined" },
      ]);
      expect((await read(query, a.people.admin, "company"))!.entries.map(({ name }) => name)).not.toContain(
        "Never Seen",
      );
      // They can ask again. That alone opens nothing, and then it can be allowed after all.
      await ask(query, made, "Never Seen");
      expect((await judge(query, [{ app: "Never Seen" }])).answers).toMatchObject([
        { answer: "block", state: "waiting" },
      ]);
      const again = (await requests(query, a.people.admin)).find(({ state }) => state === "waiting")!;
      await answerTo(query, a.people.admin, again.id, true);
      expect(await held(query, ["Never Seen"])).toEqual([]);
      // Off the list again, the answer that counts is the last one, and nobody had used it before the rule.
      await query("update public.profile_requests set decided_at = decided_at - interval '1 day' where id = $1", [
        one!.id,
      ]);
      await query("delete from public.productivity_items where entity_id = $1 and name = 'Never Seen'", [a.id]);
      expect(await held(query, ["Never Seen"])).toEqual(["ask Never Seen"]);
    }));

  it("sent twice, counts once, also when it was answered in between", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true });
      const one = fire(made, "Never Seen", "ask");
      const press = { id: randomUUID(), account: printOf("someone"), fire: one.id, ask: true };
      await send(query, { ruleFires: [one], ruleAnswers: [press] });
      expect((await send(query, { ruleFires: [one], ruleAnswers: [press] })).refused).toEqual([]);
      const [request] = await requests(query, a.people.admin);
      expect(request).toMatchObject({ state: "waiting", times: 1 });
      await answerTo(query, a.people.admin, request!.id, false);
      await send(query, { ruleFires: [one], ruleAnswers: [press] });
      expect(await requests(query, a.people.admin)).toMatchObject([{ state: "declined", times: 1 }]);
    }));

  it("under a rule that only asks, a decline blocks nothing, and says so", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { ask: true });
      await ask(query, made, "youtube.com");
      const [one] = await requests(query, a.people.admin);
      expect((await answerTo(query, a.people.admin, one!.id, false)).blocks).toBe(false);
      expect((await judge(query, [{ site: "youtube.com" }])).answers).toMatchObject([
        { answer: "ask", state: "declined" },
      ]);
    }));

  it("goes with its rule, and under a new rule it is a new one", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true });
      await ask(query, made, "Never Seen");
      const [one] = await requests(query, a.people.admin);
      await asked(query, a.people.admin, "public.rule_delete($1)", [made.id]);
      expect(await requests(query, a.people.admin)).toEqual([]);
      expect(await refused(query, a.people.admin, answerCall, [one!.id, true, null, "productive"])).toBe("not_found");
      const told = async () => (await bell(query, a.people.admin)).filter(({ event }) => event === "app_asked").length;
      const before = await told();
      await ask(query, await rule(query, a, { block: true }), "Never Seen");
      expect(await requests(query, a.people.admin)).toMatchObject([{ times: 1, state: "waiting" }]);
      expect(await told()).toBe(before + 1);
    }));

  it("about a profile of things to keep away from: allowing takes it off that profile", () =>
    atWork(async (query, a) => {
      const away = await create(query, a.people.admin, "Keep away", [], { Chess: "neutral", Ludo: "neutral" }, "today");
      const made = await rule(query, a, { block: true }, {}, { profile: away, part: "listed" });
      await ask(query, made, "Chess");
      const [one] = await requests(query, a.people.admin);
      expect(one).toMatchObject({ takes_off: true, lists: [{ id: away, name: "Keep away" }] });
      expect(await refused(query, a.people.admin, answerCall, [one!.id, true, null, "productive"])).toBe(
        "invalid: list",
      );
      await answerTo(query, a.people.admin, one!.id, true, away);
      expect(await held(query, ["Chess", "Ludo"])).toEqual(["block Ludo"]);
      // A name that a wider entry covers can't be allowed by itself.
      await say(query, a.people.admin, away, "google.com", "neutral", "today");
      await ask(query, made, "maps.google.com");
      const maps = (await requests(query, a.people.admin)).find(({ name }) => name === "maps.google.com")!;
      expect(await refused(query, a.people.admin, answerCall, [maps.id, true, away, "productive"])).toBe(
        "still_listed",
      );
    }));

  it("from a shared device is about nobody", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true });
      expect(await ask(query, made, "Never Seen", {}, "stores", "counter")).toEqual([]);
      const [one] = await requests(query, a.people.admin);
      expect(one).not.toHaveProperty("who");
      await answerTo(query, a.people.admin, one!.id, true);
      expect(await held(query, ["Never Seen"], "stores", "counter")).toEqual([]);
    }));

  it("is refused in Background mode, without a window, and from another account", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true });
      const other = randomUUID();
      expect(
        (
          await send(query, {
            ruleAnswers: [{ id: other, account: printOf("someone"), fire: randomUUID(), ask: true }],
          })
        ).refused,
      ).toEqual([other]);
      await mode(query, a.people.employee, "background");
      expect(await ask(query, made, "Never Seen")).toHaveLength(1);
      expect(await requests(query, a.people.admin)).toEqual([]);
    }));

  it("goes when its moment turns out to be Private time", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true });
      await ask(query, made, "Never Seen");
      expect(await requests(query, a.people.admin)).toHaveLength(1);
      // Without internet it is told hours later. What counts is when the window came.
      const press = async (time: string, what: string) => {
        const one = fire(made, what, "ask", { at: at(time).toISOString() });
        const answer = { id: randomUUID(), account: printOf("someone"), fire: one.id, ask: true };
        expect((await send(query, { ruleFires: [one], ruleAnswers: [answer] })).refused).toEqual([]);
      };
      await press("10:02", "Chess");
      await press("09:30", "Ludo");
      await press("10:03", "Ludo");
      expect(await requests(query, a.people.admin)).toHaveLength(3);
      await upload(query, "employee", { minutes: minutes("10:00", "ppppp") });
      const left = await requests(query, a.people.admin);
      expect(left.map(({ name, times }) => [name, times]).sort()).toEqual([
        ["Ludo", 1],
        ["Never Seen", 1],
      ]);
    }));

  it("can't be answered by someone who doesn't see the person, or may not change profiles", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true });
      await ask(query, made, "Never Seen");
      const [one] = await requests(query, a.people.admin);
      for (const person of [a.people.manager, a.people.employee])
        expect(await refused(query, person, answerCall, [one!.id, true, null, "productive"])).toBe("forbidden");
      expect(await refused(query, a.people.admin, answerCall, [randomUUID(), true, null, "productive"])).toBe(
        "not_found",
      );
      expect(await refused(query, a.people.employee, "public.profile_requests_page()")).toBe("forbidden");
      expect(await refused(query, a.people.admin, answerCall, [one!.id, true, null, "unproductive"])).toBe(
        "invalid: verdict",
      );
    }));

  it("no more than 50 a day from one device", () =>
    atWork(async (query, a) => {
      const made = await rule(query, a, { block: true });
      await query(
        `insert into public.profile_requests (entity_id, device_id, person_id, location_id, area_id, rule_id, kind, name)
         select $1, d.id, $3, d.location_id, d.area_id, $4, 'app', 'App ' || g from public.devices d, generate_series(1, 50) g where d.id = $2`,
        [a.id, a.devices.employee, a.people.employee.id, made.id],
      );
      expect(await ask(query, made, "Never Seen")).toHaveLength(1);
    }));
});

it("a program that is seen for the first time counts as used from then on", () =>
  atWork(async (query, a) => {
    await upload(query, "employee", {
      minutes: minutes("10:00", "k".repeat(10)),
      apps: [piece("10:00", "10:10", "Brand New")],
    });
    await query("update app.days_to_sum set due_at = now()");
    await query("select app.job_summaries()");
    const [seen] = await query<{ since: Date }>(
      "select used_since as since from app.apps_seen where entity_id = $1 and name = 'Brand New'",
      [a.id],
    );
    expect(Date.now() - seen!.since.getTime()).toBeLessThan(600_000);
  }));

describe("a device with private accounts", () => {
  const [work, family] = ["LAPTOP\\asha.work", "LAPTOP\\family"];
  const signIn = (query: Query, name: string) =>
    as(query, null, async () => {
      const [row] = await query<{ reply: Reply & { settings: { accounts: Row[] } } }>(
        `select public.device_check_in(device_key => $1, settings_version => null, program_version => $3, device_clock => now(),
           account => $2, tells_owner => true) as reply`,
        [keyOf(orgA, "employee"), JSON.stringify({ name, fingerprint: printOf(name) }), able],
      );
      return row!.reply;
    });

  // Owned by the company or by the employee, with only the work account monitored.
  for (const owner of ["company", "employee"])
    it(`judges, asks and lists only for the selected account, when it is the ${owner}'s`, () =>
      atWork(async (query, a) => {
        // Yesterday counts as well.
        const changes = Object.entries(company).map(([name, verdict]) => ({ name, verdict }));
        await put(query, a.people.admin, "company", { changes });
        const made = await rule(query, a, { block: true });
        const trial = await rule(query, a, { block: true, trial: true });
        await asked(
          query,
          a.people.admin,
          `public.device_assign(device_id => $1, device_use => 'personal', ownership => $2, person_id => $3, area_id => null,
             work_accounts => $4, monitored_accounts => 'selected')`,
          [a.devices.employee, owner, a.people.employee.id, ["asha.work"]],
        );
        await query(
          // As if it had been set up so for a month.
          `with old as (delete from public.device_assignments where device_id = $1 and ends_at is not null)
             update public.device_assignments set starts_at = now() - interval '30 days' where device_id = $1 and ends_at is null`,
          [a.devices.employee],
        );
        const { settings, profile_version } = await signIn(query, work);
        expect(settings.accounts).toMatchObject([{ name: work, rules: [{ id: made.id, type: "profile" }] }]);
        expect(settings.otherAccounts).toEqual({ record: false });
        expect(await held(query, everything, "employee", work)).not.toEqual([]);

        // The version says something of the lists, and nothing of who is there.
        expect((await signIn(query, family)).profile_version).toBe(profile_version);
        expect(await judge(query, [{ app: "Solitaire" }], "employee", family)).toEqual({ version: "", answers: [] });
        // Even if a program sent it all the same.
        expect(await ask(query, made, "Never Seen", {}, "employee", family)).toHaveLength(2);
        await upload(query, "employee", {
          apps: [
            piece("10:00", "10:05", "Solitaire", { account: printOf(family) }),
            piece("11:00", "11:05", "Chess", { account: printOf(work) }),
          ],
        });
        expect(await requests(query, a.people.admin)).toEqual([]);
        expect(await alerts(query, a)).toEqual([]);
        const names = "select t.name from app.rule_trials t where t.rule_id = $1";
        expect(await query(names, [trial.id])).toEqual([{ name: "Chess" }]);
        expect(await query("select from app.apps_seen where entity_id = $1 and name = 'Never Seen'", [a.id])).toEqual(
          [],
        );

        expect(await ask(query, made, "Never Seen", {}, "employee", work)).toEqual([]);
        expect(await requests(query, a.people.admin)).toMatchObject([{ name: "Never Seen", state: "waiting" }]);
      }));
});
