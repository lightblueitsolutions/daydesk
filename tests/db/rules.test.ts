import { afterAll, describe, expect, it } from "vitest";
import { asServer, createPool, trial, type Query, type Row } from "./client";
import { withDevicesOn } from "./device-data";
import { asked, refused } from "./people-ask";
import { createTwoCustomers, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

/** Two customers without a rule. The manager is the reporting manager of the employee. */
const start = (work: (query: Query, a: Customer, b: Customer) => Promise<void>) =>
  trial(pool, async (query) => {
    const { a, b } = await createTwoCustomers(query);
    for (const { id } of [a, b]) {
      await query("delete from public.email_recipients where entity_id = $1", [id]);
      await query("delete from public.rule_fires where entity_id = $1", [id]);
      await query("delete from public.alerts where entity_id = $1", [id]);
      await query("delete from public.rules where entity_id = $1", [id]);
      await query("delete from public.notifications where entity_id = $1", [id]);
    }
    await work(query, a, b);
  });

const everyone = [{ side: "include", kind: "all", target_id: null, location_ids: null }];
const only = (person: Person) => [{ side: "include", kind: "person", target_id: person.id, location_ids: null }];
const shopping = (more: Row = {}) => ({
  name: "Shopping sites",
  type: "web",
  trigger: { what: "youtube.com", minutes: 2 },
  scope: everyone,
  valid_mode: "always",
  actions: { shot1: true },
  ...more,
});
type Saved = { id: string; number: string; offline: number };
const save = (query: Query, person: Person, more: Row = {}, rule: string | null = null) =>
  asked<Saved>(query, person, "public.rule_save($1, $2)", [rule, shopping(more)]);
const problem = (query: Query, person: Person, more: Row, rule: string | null = null) =>
  refused(query, person, "public.rule_save($1, $2)", [rule, shopping(more)]);
type Listed = Row & { number: string; name: string; state: string; people: number };
const list = async (query: Query, person: Person) =>
  (await asked<{ rules: Listed[] }>(query, person, "public.rules_page()")).rules;
const audit = (query: Query, a: Customer) =>
  query<{ action: string; detail: string; before: Row | null; after: Row | null }>(
    `select action, detail, before_after -> 'before' as before, before_after -> 'after' as after from public.audit_log
     where entity_id = $1 and action like 'Rule%' order by cmin::text::bigint`,
    [a.id],
  );

describe("saving a rule", () => {
  it("keeps what was filled in, and says how it is listed", () =>
    start(async (query, a) => {
      const made = await save(query, a.people.admin, {
        trigger: { what: "Category: Shopping", minutes: 5 },
        scope: [...everyone, { side: "exclude", kind: "team", target_id: a.teams.desk, location_ids: null }],
        valid_mode: "while",
        conditions: {
          shift: true,
          days: [1, 2],
          device_use: ["personal"],
          ownership: ["company"],
          no_timer: true,
          app: "Excel",
        },
        actions: { shots: 5, rec: 2, warn: true, email_manager: true },
      });
      expect(made.number).toBe("RL-01");
      const rule = await asked<Row>(query, a.people.admin, "public.rule_page($1)", ["RL-01"]);
      expect(rule).toMatchObject({
        rule: {
          id: made.id,
          number: "RL-01",
          name: "Shopping sites",
          type: "web",
          trigger: { what: "Category: Shopping", minutes: 5 },
          valid_mode: "while",
          valid_until: null,
          conditions: {
            shift: true,
            days: [1, 2],
            device_use: ["personal"],
            ownership: ["company"],
            no_timer: true,
            app: "Excel",
          },
          actions: { shots: 5, rec: 2, warn: true, email_manager: true },
          is_on: true,
          state: "active",
          scope: [
            { side: "include", kind: "all" },
            { side: "exclude", kind: "team", target_id: a.teams.desk, label: "Desk" },
          ],
        },
      });
      expect(await list(query, a.people.admin)).toMatchObject([
        { number: "RL-01", state: "active", last_fired_at: null },
      ]);
      expect(await audit(query, a)).toMatchObject([{ action: "Rule created", detail: "Shopping sites" }]);
    }));

  it("changes one, and writes what changed to the audit trail", () =>
    start(async (query, a) => {
      const { id } = await save(query, a.people.admin);
      expect(await save(query, a.people.admin, { name: "Videos" }, id)).toMatchObject({ number: "RL-01" });
      expect(await list(query, a.people.admin)).toMatchObject([{ name: "Videos" }]);
      expect(await audit(query, a)).toMatchObject([
        { action: "Rule created" },
        { action: "Rule changed", before: { name: "Shopping sites" }, after: { name: "Videos" } },
      ]);
      // The same again changes nothing.
      await save(query, a.people.admin, { name: "Videos" }, id);
      expect(await audit(query, a)).toHaveLength(2);
    }));

  it.each<[string, Row]>([
    ["name", { name: "  " }],
    ["name", { name: "x".repeat(81) }],
    ["type", { type: "camera" }],
    ["trigger", { trigger: { what: " ", minutes: 2 } }],
    ["trigger", { trigger: { what: "youtube.com", minutes: -1 } }],
    ["trigger", { trigger: { what: "Category: Rockets", minutes: 2 } }],
    ["trigger", { type: "word", trigger: { what: "" } }],
    ["trigger", { type: "idle", trigger: { minutes: 0 } }],
    ["trigger", { type: "hours", trigger: { from: "22:00", to: "22:00" } }],
    ["trigger", { type: "hours", trigger: { from: "25:00", to: "06:00" } }],
    ["trigger", { type: "usb", trigger: { kinds: [] } }],
    ["trigger", { type: "usb", trigger: { kinds: ["camera"] } }],
    ["trigger", { type: "signin", trigger: { tries: 0, minutes: 10 } }],
    ["trigger", { type: "tamper", trigger: { kinds: [] } }],
    ["trigger", { type: "clip", trigger: {} }],
    ["scope", { scope: [] }],
    ["valid", { valid_mode: "until" }],
    ["valid", { valid_mode: "while", conditions: {} }],
    ["valid", { valid_mode: "while", conditions: { shift: true, off_shift: true } }],
    ["valid", { valid_mode: "while", conditions: { days: [] } }],
    ["valid", { valid_mode: "while", conditions: { days: [8] } }],
    ["valid", { valid_mode: "while", conditions: { app: "" } }],
    ["actions", { actions: {} }],
    ["actions", { actions: { shots: 31 } }],
    ["actions", { actions: { rec: 11 } }],
    ["actions", { actions: { fire: true } }],
    ["actions", { type: "idle", trigger: { minutes: 30 }, actions: { block: true } }],
    ["trigger", { trigger: { what: "ex", minutes: 0 }, actions: { block: true } }],
    ["trigger", { trigger: { what: "monitor.daydesk.in", minutes: 0 }, actions: { block: true } }],
    ["actions", { actions: { push_users: [] } }],
    ["actions", { actions: { email_to: [] } }],
    ["actions", { actions: { email_to: [{ email: "half a name" }] } }],
  ])("refuses a wrong %s: %j", (box, more) =>
    start(async (query, a) => {
      expect(await problem(query, a.people.admin, more)).toMatch(new RegExp(`^invalid: ${box}`));
      expect(await list(query, a.people.admin)).toEqual([]);
    }),
  );

  it.each<[string, Row]>([
    ["word", { what: "Submission failed", apps: "icegate.gov.in" }],
    ["idle", { minutes: 30 }],
    ["late", { minutes: 15 }],
    ["hours", { from: "22:00", to: "06:00" }],
    ["usb", { kinds: ["storage", "printing", "scanning"] }],
    ["signin", { tries: 3, minutes: 10 }],
    ["priv", { minutes: 60 }],
    ["offline", { minutes: 15 }],
    ["pattern", { minutes: 10 }],
    ["tamper", { kinds: ["stopped", "blocked", "removal"] }],
    ["clip", { what: "Price list" }],
  ])("takes the type %s", (type, trigger) =>
    start(async (query, a) => {
      await save(query, a.people.admin, { type, trigger });
      expect(await list(query, a.people.admin)).toMatchObject([{ type, trigger }]);
    }),
  );

  it("is for Admins; others with the right to view see it and change nothing", () =>
    start(async (query, a, b) => {
      const { id } = await save(query, a.people.admin);
      for (const person of [a.people.manager, a.people.auditor]) {
        expect(await list(query, person)).toHaveLength(1);
        expect(await problem(query, person, {})).toBe("forbidden");
        expect(await refused(query, person, "public.rule_toggle($1, false)", [id])).toBe("forbidden");
        expect(await refused(query, person, "public.rule_delete($1)", [id])).toBe("forbidden");
      }
      expect(await refused(query, a.people.employee, "public.rules_page()")).toBe("forbidden");
      // Another customer's.
      expect(await list(query, b.people.admin)).toEqual([]);
      expect(await problem(query, b.people.admin, {}, id)).toBe("not_found");
      expect(await refused(query, b.people.admin, "public.rule_toggle($1, false)", [id])).toBe("not_found");
      expect(await refused(query, b.people.admin, "public.rule_page($1)", ["RL-01"])).toBe("not_found");
      expect(await problem(query, b.people.admin, { scope: only(a.people.employee) })).toBe("invalid: scope");
      expect(await problem(query, b.people.admin, { actions: { push_users: [a.people.manager.id] } })).toMatch(
        /^invalid: actions/,
      );
      expect(
        await problem(query, b.people.admin, {
          actions: { email_to: [{ user: a.people.manager.id }] },
        }),
      ).toMatch(/^invalid: actions/);
    }));

  it("shows Expired after its last day, and keeps it", () =>
    start(async (query, a) => {
      const { id } = await save(query, a.people.admin, { valid_mode: "until", valid_until: "2099-03-31" });
      expect(await list(query, a.people.admin)).toMatchObject([{ state: "active", valid_until: "2099-03-31" }]);
      expect(await problem(query, a.people.admin, { valid_mode: "until", valid_until: "2020-01-01" })).toBe(
        "invalid: valid",
      );
      await query("update public.rules set valid_until = (now() at time zone 'Asia/Kolkata')::date - 1 where id = $1", [
        id,
      ]);
      expect(await list(query, a.people.admin)).toMatchObject([{ state: "expired" }]);
      await query("update public.rules set valid_until = (now() at time zone 'Asia/Kolkata')::date where id = $1", [
        id,
      ]);
      expect(await list(query, a.people.admin)).toMatchObject([{ state: "active" }]);
    }));

  it("goes on and off, and away for good while its alerts stay", () =>
    start(async (query, a) => {
      const { id } = await save(query, a.people.admin, {
        actions: { email_to: [{ email: "Auditor@Example.org" }] },
      });
      await query(
        `insert into public.alerts (entity_id, person_id, type, rule_id, fired_at, detail) values ($1, $2, 'rule', $3, now(), '{"rule": "Shopping sites"}')`,
        [a.id, a.people.employee.id, id],
      );
      await asked(query, a.people.admin, "public.rule_toggle($1, false)", [id]);
      expect(await list(query, a.people.admin)).toMatchObject([{ state: "off", is_on: false }]);
      await asked(query, a.people.admin, "public.rule_toggle($1, true)", [id]);
      await asked(query, a.people.admin, "public.rule_delete($1)", [id]);
      expect(await list(query, a.people.admin)).toEqual([]);
      expect(await refused(query, a.people.admin, "public.rule_page($1)", ["RL-01"])).toBe("not_found");
      expect(await refused(query, a.people.admin, "public.rule_toggle($1, true)", [id])).toBe("not_found");
      expect(await query("select type from public.alerts where entity_id = $1", [a.id])).toEqual([{ type: "rule" }]);
      // Nobody's address is kept for a rule that is gone.
      expect(await query("select id from public.email_recipients where entity_id = $1", [a.id])).toEqual([]);
      expect((await audit(query, a)).map(({ action, detail }) => [action, detail])).toEqual([
        ["Rule created", "Shopping sites"],
        ["Rule recipient added", "Shopping sites · an address at example.org"],
        ["Rule changed", "Shopping sites off"],
        ["Rule changed", "Shopping sites on"],
        ["Rule deleted", "Shopping sites"],
      ]);
    }));
});

describe("who gets a rule's email", () => {
  const to = (users: Person[], addresses: string[]) => ({
    actions: { email_to: [...users.map(({ id }) => ({ user: id })), ...addresses.map((email) => ({ email }))] },
  });

  it("is a person or an address, each only once", () =>
    start(async (query, a) => {
      const { id } = await save(
        query,
        a.people.admin,
        to([a.people.manager, a.people.manager], ["ca@example.org", "CA@example.org"]),
      );
      const kept = () =>
        query(
          "select user_id, outside_email from public.email_recipients where rule_id = $1 order by outside_email nulls first",
          [id],
        );
      expect(await kept()).toEqual([
        { user_id: a.people.manager.id, outside_email: null },
        { user_id: null, outside_email: "ca@example.org" },
      ]);
      const page = await asked<{ rule: { actions: Row } }>(query, a.people.admin, "public.rule_page('RL-01')");
      expect(page.rule.actions).toEqual({
        email_to: [
          { user: a.people.manager.id, name: "manager Test", email: expect.stringMatching(/^manager\./) },
          { email: "ca@example.org" },
        ],
      });
      // Someone with an account here is a person, also when the address was typed.
      await save(query, a.people.admin, to([], [`lead.7302948156@example.com`]), id);
      expect(await kept()).toEqual([{ user_id: a.people.lead.id, outside_email: null }]);
    }));

  it("writes each outside address that comes or goes to the audit trail", () =>
    start(async (query, a) => {
      const { id } = await save(query, a.people.admin, to([a.people.manager], ["ca@one.example"]));
      await save(query, a.people.admin, to([a.people.manager], ["ca@two.example"]), id);
      expect((await audit(query, a)).map(({ action, detail }) => [action, detail])).toEqual([
        ["Rule created", "Shopping sites"],
        ["Rule recipient added", "Shopping sites · an address at one.example"],
        ["Rule recipient added", "Shopping sites · an address at two.example"],
        ["Rule recipient removed", "Shopping sites · an address at one.example"],
      ]);
    }));

  type Found = { people: { id: string; name: string; email: string; title: string | null }[]; more: number };
  const find = (query: Query, person: Person, typed: string, without: string[] = []) =>
    asked<Found>(query, person, "public.email_people($1, $2)", [typed, without]);

  it("finds the company's own active people by any part of what they are known by", () =>
    start(async (query, a, b) => {
      await query(
        "update public.users set first_name = 'Meera', last_name = 'Pillai', title = 'Accountant' where id = $1",
        [a.people.lead.id],
      );
      await query("update public.users set first_name = 'Pim', last_name = 'Meer' where id = $1", [a.people.admin.id]);
      const names = async (typed: string, person = a.people.admin) =>
        (await find(query, person, typed)).people.map(({ name }) => name);
      // Names that start with it come first.
      expect(await names("mee")).toEqual(["Meera Pillai", "Pim Meer"]);
      expect(await names("pillai mee")).toEqual(["Meera Pillai"]);
      expect(await names("account")).toEqual(["Meera Pillai"]);
      expect(await names("lead.73")).toEqual(["Meera Pillai"]);
      expect(await names("example.com")).toEqual([]);
      expect(await names("LEAD.7302948156@example.com")).toEqual(["Meera Pillai"]);
      expect(await names("%")).toEqual([]);
      expect(await names("  ")).toEqual([]);
      expect(await names("mee", b.people.admin)).toEqual([]);
      expect((await find(query, a.people.admin, "mee", [a.people.lead.id])).people).toHaveLength(1);
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.lead.id]);
      expect(await names("pillai")).toEqual([]);
      expect(await refused(query, a.people.employee, "public.email_people('mee', '{}')")).toBe("forbidden");
    }));

  it("shows 8, and says how many more there are", () =>
    start(async (query, a) => {
      await query(
        `with made as (insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status)
           select u.entity_id, app.new_user_number(), 'Zed', 'Person ' || n, u.role_id, u.home_location_id, u.area_id, 'active'
           from public.users u, generate_series(1, 11) n where u.id = $1 returning id, entity_id, user_number)
         insert into public.user_logins (entity_id, user_id, username, email)
           select m.entity_id, m.id, 'zed.' || m.user_number, 'zed.' || m.user_number || '@example.com' from made m`,
        [a.people.employee.id],
      );
      const found = await find(query, a.people.admin, "zed");
      expect([found.people.length, found.more]).toEqual([8, 3]);
    }));
});

describe("whom a rule covers", () => {
  type Preview = Row & { people: number; devices: number; would_have_fired: number | null };
  const preview = (query: Query, person: Person, items: unknown[], type = "word", trigger: Row = { what: "x" }) =>
    asked<Preview>(query, person, "public.rule_preview($1, $2, $3)", [type, trigger, JSON.stringify(items)]);

  it("counts monitored people, their devices, and what stands in the way", () =>
    start(async (query, a) => {
      await query("update public.users set is_monitored = false where id = $1", [a.people.outsider.id]);
      await query("update public.users set mode_override = 'interactive' where id = $1", [a.people.employee.id]);
      await query("update public.users set reporting_manager_id = $2 where id = $1", [
        a.people.employee.id,
        a.people.manager.id,
      ]);
      expect(await preview(query, a.people.admin, everyone)).toMatchObject({ people: 6, devices: 2 });
      expect(await preview(query, a.people.admin, only(a.people.employee))).toEqual({
        people: 1,
        devices: 1,
        shared: 0,
        background: 0,
        offline: ["DEV-001"],
        offline_count: 1,
        employee_owned: 0,
        no_manager: 0,
        // Its version can't block or ask by a profile.
        too_old: 1,
        would_have_fired: null,
      });
      await query("update public.users set mode_override = 'background', reporting_manager_id = null where id = $1", [
        a.people.employee.id,
      ]);
      expect(await preview(query, a.people.admin, only(a.people.employee))).toMatchObject({
        background: 1,
        no_manager: 1,
      });
      expect(
        await refused(query, a.people.manager, "public.rule_preview('word', '{}', $1)", [JSON.stringify(everyone)]),
      ).toBe("forbidden");
    }));

  it("counts how often each kind of rule would have fired yesterday", () =>
    start(async (query, a) => {
      await query(
        `insert into public.daily_summaries (entity_id, person_id, day, state, first_at, last_at, day_from, day_to, shift_from, shift_to, time_zone, private_min)
         select e.id, $2, d.day, 'complete', d.day + time '09:40' at time zone 'UTC', d.day + time '17:00' at time zone 'UTC',
           d.day::timestamp at time zone 'UTC', (d.day + 1)::timestamp at time zone 'UTC',
           d.day + time '09:00' at time zone 'UTC', d.day + time '18:00' at time zone 'UTC', e.time_zone, 50
         from public.entities e, lateral (select (now() at time zone e.time_zone)::date - 1 as day) d where e.id = $1`,
        [a.id, a.people.employee.id],
      );
      const kinds: [string, Row, number][] = [
        ["late", { minutes: 15 }, 2],
        ["late", { minutes: 45 }, 1],
        ["priv", { minutes: 45 }, 1],
        ["priv", { minutes: 60 }, 0],
        ["web", { what: "youtube.com", minutes: 2 }, 0],
        ["idle", { minutes: 30 }, 0],
        ["hours", { from: "22:00", to: "05:00" }, 0],
        ["usb", { kinds: ["storage"] }, 0],
        ["signin", { tries: 3, minutes: 10 }, 0],
        ["clip", { what: "secret" }, 0],
      ];
      for (const [type, trigger, times] of kinds)
        expect([type, (await preview(query, a.people.admin, everyone, type, trigger)).would_have_fired]).toEqual([
          type,
          times,
        ]);
    }));

  it("says how many devices will hear of it later", () =>
    withDevicesOn(pool, async (query, a) => {
      await query("delete from public.rule_fires where entity_id = $1", [a.id]);
      await query("delete from public.rules where entity_id = $1", [a.id]);
      expect((await save(query, a.people.admin)).offline).toBe(0);
      await query("update public.devices set last_seen_at = now() - interval '3 minutes' where id = $1", [
        a.devices.employee,
      ]);
      const { id, offline } = await save(query, a.people.admin);
      expect(offline).toBe(1);
      const figures = async () => (await asked<Row>(query, a.people.admin, "public.rules_page()")).figures;
      expect(await figures()).toMatchObject({ active: 2, waiting: 1, waiting_devices: ["DEV-001"] });
      await asked(query, a.people.admin, "public.rule_toggle($1, false)", [id]);
      expect(await figures()).toMatchObject({ active: 1, not_active: 1 });
    }));
});

describe("a rule's own message", () => {
  type Events = { events: { key: string; name?: string; is_new?: boolean; on: Row; wording: Row }[] };
  const ruleEvents = async (query: Query, person: Person) =>
    (await asked<Events>(query, person, "public.messages_page()")).events.filter(({ key }) => key.startsWith("rule."));
  const telling = { actions: { push_manager: true, push_employee: true, shot1: true } };

  it("stands in Template Master at once, marked New until its words are saved", () =>
    start(async (query, a, b) => {
      await save(query, a.people.admin);
      expect(await ruleEvents(query, a.people.admin)).toEqual([]);
      const { id } = await save(query, a.people.admin, telling);
      expect(await ruleEvents(query, a.people.admin)).toEqual([
        {
          key: "rule.RL-02",
          name: "Shopping sites",
          is_new: true,
          on: { push: true, email: false, sms: false, push_employee: true },
          wording: {},
        },
      ]);
      const say = (person: Person, wording: Row, event = "rule.RL-02") =>
        refused(query, person, "public.template_message_save($1, $2, '{}')", [event, wording]);
      expect(await say(a.people.admin, { push: { title: "Look", body: "{{display_name}} {{nonsense}}" } })).toBe(
        "unknown_placeholder: nonsense",
      );
      expect(await say(b.people.admin, { push: { title: "Look", body: "Now" } })).toBe("not_found");
      await asked(query, a.people.admin, "public.template_message_save('rule.RL-02', $1, '{}')", [
        {
          push: { title: "Look", body: "{{display_name}} {{what_happened}}" },
          push_employee: { title: "Hello", body: "Mind the policy" },
        },
      ]);
      expect(await ruleEvents(query, a.people.admin)).toMatchObject([
        { is_new: false, wording: { push: { title: "Look" }, push_employee: { title: "Hello" } } },
      ]);
      // Going back to the default isn't new again.
      await asked(query, a.people.admin, "public.template_message_reset('rule.RL-02')");
      expect(await ruleEvents(query, a.people.admin)).toMatchObject([{ is_new: false, wording: {} }]);
      await asked(query, a.people.admin, "public.rule_delete($1)", [id]);
      expect(await ruleEvents(query, a.people.admin)).toEqual([]);
    }));

  it("isn't open to the server's key", () =>
    start(async (query) => {
      await expect(asServer(query, () => query("select * from public.rules"))).rejects.toThrow(/permission denied/);
    }));
});
