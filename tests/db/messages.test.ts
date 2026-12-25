import { afterAll, describe, expect, it } from "vitest";
import { messageEvents, ruleMessages, rulePlaceholders } from "@/modules/messages/events";
import { productWords } from "@/modules/words/words";
import { createPool, trial, type Query, type Row } from "./client";
import { addTask, asked, refused, withTwoCustomers } from "./people-ask";
import { ask } from "./product-admin";
import type { Customer, Person } from "./two-customers";
import { at, yesterday } from "./worked";

const pool = createPool();
afterAll(() => pool.end());

/** Two customers and an empty queue. The manager is the reporting manager of the employee. */
const start: ReturnType<typeof withTwoCustomers> = (work) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await query(
      "delete from app.outbox; delete from public.message_log; delete from app.email_days; delete from public.notifications; delete from app.digest_lines",
    );
    await reportsTo(query, a.people.employee, a.people.manager);
    await work(query, a, b);
  });
const reportsTo = (query: Query, person: Person, manager: Person | null) =>
  query("update public.users set reporting_manager_id = $2 where id = $1", [person.id, manager?.id ?? null]);
const background = (query: Query, person: Person) =>
  query("update public.users set mode_override = 'background' where id = $1", [person.id]);
const without = (query: Query, person: Person, ...rights: string[]) =>
  query(
    `delete from public.role_permissions where permission = any ($2) and role_id =
       (select role_id from public.users where id = $1)`,
    [person.id, rights],
  );

const endpoint = "https://push.example/one";
const allow = (query: Query, person: Person, address = endpoint, browser = "browser-one-1234") =>
  asked(query, person, "public.push_allow($1, 'their-key', 'their-secret', $2)", [address, browser]);
const queue = (query: Query, person: Person) =>
  query<{ channel: string; event: string; facts: Row }>(
    "select channel, event, facts from app.outbox where user_id = $1 order by channel, event",
    [person.id],
  );
const channels = async (query: Query, person: Person) => (await queue(query, person)).map(({ channel }) => channel);
const bell = async (query: Query, person: Person) =>
  (
    await query<{ event: string }>("select event from public.notifications where person_id = $1 order by created_at", [
      person.id,
    ])
  ).map(({ event }) => event);

type Taken = {
  id: string;
  channel: string;
  event: string;
  message: string;
  email: string | null;
  name: string | null;
  company: string;
  zone: string;
  wording: { title: string; body: string } | null;
  browsers: { id: string; endpoint: string }[];
  facts: Row;
};
const take = (query: Query, ...on: string[]) =>
  ask<Taken[]>(query, "messages_take($1)", [on.length ? on : ["push", "email"]]);
const done = (query: Query, id: string, problem: string | null = null) =>
  ask(query, "message_done($1, $2)", [id, problem]);
const log = (query: Query, a: Customer) =>
  query<{ event: string; channel: string; result: string; reason: string | null }>(
    "select event, channel, result, reason from public.message_log where entity_id = $1 order by happened_at, channel",
    [a.id],
  );
const assign = (query: Query, a: Customer, changes: Row = {}) =>
  addTask(query, a.people.lead, { assignee_id: a.people.employee.id, project_id: a.projects.desk, ...changes });
const raise = (query: Query, a: Customer, type: string, person: Person | null, device: string | null, more: Row = {}) =>
  query(
    `insert into public.alerts (entity_id, device_id, person_id, type, fired_at, day, detail)
     values ($1, $2, $3, $4, coalesce($5::timestamptz, now()), $6, $7)`,
    [a.id, device, person?.id, type, more.at, more.day, more.detail],
  );
const save = (event: string, wording: Row = {}, on: Row = {}) =>
  ["public.template_message_save($1, $2, $3)", [event, wording, on]] as [string, unknown[]];

describe("a message for a person", () => {
  it("comes once in the app and once in each browser channel they allowed", async () => {
    await start(async (query, a, b) => {
      await allow(query, a.people.employee);
      const { code } = await assign(query, a);
      expect(await bell(query, a.people.employee)).toEqual(["task_assigned"]);
      expect(await channels(query, a.people.employee)).toEqual(["push"]);
      const taken = await take(query);
      expect(taken).toHaveLength(1);
      expect(taken[0]).toMatchObject({
        channel: "push",
        event: "task_assigned",
        message: "task.assigned",
        name: "employee",
        company: "Customer A",
        zone: "Asia/Kolkata",
        wording: null,
        facts: { code },
        browsers: [{ endpoint }],
      });
      expect(await take(query)).toEqual([]);
      await done(query, taken[0]!.id);
      expect(await query("select from app.outbox")).toEqual([]);
      expect(await log(query, a)).toEqual([{ event: "task.assigned", channel: "push", result: "sent", reason: null }]);
      expect(await log(query, b)).toEqual([]);
    });
  });

  it("brings the company's own words along", async () => {
    await start(async (query, a) => {
      await query("delete from public.terminology where entity_id = $1", [a.id]);
      await query(
        "insert into public.terminology (entity_id, word, singular, plural) values ($1, 'task', 'Job', 'Jobs')",
        [a.id],
      );
      const own = [{ word: "task", singular: "Job", plural: "Jobs" }];
      await allow(query, a.people.employee);
      await assign(query, a);
      expect(await take(query)).toMatchObject([{ words: own }]);
      expect(await ask(query, "message_direct('signin.code', $1)", ["employee.7302948156@example.com"])).toMatchObject({
        words: own,
      });
    });
  });

  it("stays in the app only without an email address", async () => {
    await start(async (query, a) => {
      await query("update public.users set reporting_manager_id = $2 where id = $1", [
        a.people.employee.id,
        a.people.manager.id,
      ]);
      const raise = () =>
        query(
          `insert into public.alerts (entity_id, device_id, person_id, type, fired_at) values ($1, $2, $3, 'tamper', now())`,
          [a.id, a.devices.employee, a.people.employee.id],
        );
      await query("delete from public.user_logins where user_id = $1", [a.people.admin.id]);
      await raise();
      expect(await bell(query, a.people.admin)).toEqual(["alert_raised"]);
      expect(await channels(query, a.people.admin)).toEqual([]);
      expect(await channels(query, a.people.owner)).toEqual(["email"]);
    });
  });

  it("says in the delivery log that a browser wasn't allowed yet", async () => {
    await start(async (query, a) => {
      await assign(query, a);
      expect(await queue(query, a.people.employee)).toEqual([]);
      expect(await log(query, a)).toEqual([
        { event: "task.assigned", channel: "push", result: "not_allowed", reason: null },
      ]);
    });
  });

  it("is tried once more after 10 minutes, and then the log says why it failed", async () => {
    await start(async (query, a) => {
      await allow(query, a.people.employee);
      await assign(query, a);
      const [first] = await take(query);
      await done(query, first!.id, "The browser's service answered 500");
      expect(await log(query, a)).toEqual([]);
      expect(await take(query)).toEqual([]);
      expect(await query("select from app.outbox where next_at = now() + interval '10 minutes'")).toHaveLength(1);
      await query("update app.outbox set next_at = now()");
      const [second] = await take(query);
      expect(second!.id).toBe(first!.id);
      await done(query, second!.id, "The browser's service answered 500");
      expect(await log(query, a)).toEqual([
        {
          event: "task.assigned",
          channel: "push",
          result: "failed",
          reason: "The browser's service answered 500",
        },
      ]);
      expect(await query("select from app.outbox")).toEqual([]);
    });
  });

  it("isn't sent for ever when the site stops answering", async () => {
    await start(async (query, a) => {
      await allow(query, a.people.employee);
      await assign(query, a);
      for (let i = 0; i < 2; i++) {
        expect(await take(query)).toHaveLength(1);
        await query("update app.outbox set next_at = now()");
      }
      expect(await take(query)).toEqual([]);
      expect(await log(query, a)).toMatchObject([{ result: "failed" }]);
      expect(await query("select from app.outbox")).toEqual([]);
    });
  });

  it("never holds what the message says in the log", async () => {
    await start(async (query) => {
      const columns = await query<{ name: string }>(
        "select attname as name from pg_attribute where attrelid = 'public.message_log'::regclass and attnum > 0",
      );
      expect(columns.map(({ name }) => name).sort()).toEqual([
        "channel",
        "entity_id",
        "event",
        "happened_at",
        "id",
        "reason",
        "result",
        "sent_to",
        "user_id",
      ]);
    });
  });
});

describe("a message for an address outside the company", () => {
  it("is an email in the company's name, unless that event is off", async () => {
    await start(async (query, a) => {
      const send = () =>
        query("select app.send_outside($1, 'Auditor@Example.com', 'report_ready', '{\"name\": \"Hours\"}', '/x')", [
          a.id,
        ]);
      await send();
      const [email] = await take(query);
      expect(email).toMatchObject({
        email: "auditor@example.com",
        name: null,
        company: "Customer A",
        message: "report.scheduled",
      });
      await done(query, email!.id);
      expect(await query("select sent_to, result from public.message_log where entity_id = $1", [a.id])).toEqual([
        { sent_to: "auditor@example.com", result: "sent" },
      ]);
      await asked(query, a.people.admin, ...save("report.scheduled", {}, { email: false }));
      await send();
      expect(await take(query)).toEqual([]);
    });
  });
});

describe("the list of messages", () => {
  it("is the same in the database and on the website", async () => {
    const inDatabase = await trial(pool, (query) =>
      query(
        "select key, channels, placeholders, email_locked as locked, needs from app.message_events where not for_rules order by place",
      ),
    );
    expect(inDatabase).toEqual(
      messageEvents(productWords).map(({ key, channels, placeholders, locked, needs = null }) => ({
        key,
        channels,
        placeholders,
        locked,
        needs,
      })),
    );
  });

  it("has what a rule sends too, for the words of each rule", async () => {
    const ofRules = await trial(pool, (query) =>
      query("select key, placeholders from app.message_events where for_rules order by place"),
    );
    expect(ofRules).toEqual(ruleMessages.map((key) => ({ key, placeholders: rulePlaceholders })));
  });
});

describe("browsers that allow messages", () => {
  const mine = (query: Query, person: Person) =>
    query(
      "select s.endpoint, b.id is not null as is_open from app.push_subscriptions s left join app.browsers_of($1) b on b.id = s.id where s.user_id = $1 order by s.endpoint",
      [person.id],
    );

  it("get each message once, also when both sites were allowed in one browser", async () => {
    await start(async (query, a) => {
      await allow(query, a.people.employee, "https://push.example/monitor");
      await allow(query, a.people.employee, "https://push.example/work");
      await allow(query, a.people.employee, "https://push.example/phone", "browser-two-5678");
      expect(await mine(query, a.people.employee)).toEqual([
        { endpoint: "https://push.example/phone", is_open: true },
        { endpoint: "https://push.example/work", is_open: true },
      ]);
      await assign(query, a);
      expect(await channels(query, a.people.employee)).toEqual(["push"]);
      expect((await take(query))[0]!.browsers).toHaveLength(2);
    });
  });

  it("belong to whoever signed in last, and are quiet after signing out", async () => {
    await start(async (query, a) => {
      const { employee, lead } = a.people;
      await allow(query, employee);
      await query("update public.sessions set ended_at = now() where user_id = $1", [employee.id]);
      expect(await mine(query, employee)).toEqual([{ endpoint, is_open: false }]);
      await assign(query, a);
      expect(await queue(query, employee)).toEqual([]);
      expect(await log(query, a)).toMatchObject([{ result: "not_allowed" }]);

      // The same browser signs in again: a new session for the same person.
      await query(
        `with old as (
           update public.sessions set auth_session_id = gen_random_uuid() where user_id = $1
           returning (select s.auth_session_id from public.sessions s where s.id = sessions.id), entity_id, user_id)
         insert into public.sessions (auth_session_id, entity_id, user_id, second_step_at) select o.*, now() from old o`,
        [employee.id],
      );
      expect(await mine(query, employee)).toEqual([{ endpoint, is_open: false }]);
      await asked(query, employee, "public.push_here('browser-one-1234')");
      expect(await mine(query, employee)).toEqual([{ endpoint, is_open: true }]);

      await asked(query, lead, "public.push_here('browser-one-1234')");
      expect(await mine(query, employee)).toEqual([]);
      await allow(query, employee);
      await allow(query, lead);
      expect(await mine(query, employee)).toEqual([]);
      expect(await mine(query, lead)).toHaveLength(1);
      await asked(query, lead, "public.push_remove('browser-one-1234')");
      expect(await mine(query, lead)).toEqual([]);
    });
  });

  it("are forgotten when the browser's service says they are gone, or when the person leaves", async () => {
    await start(async (query, a) => {
      await allow(query, a.people.employee);
      await assign(query, a);
      const [push] = await take(query);
      await ask(query, "message_done($1, null, $2)", [push!.id, [push!.browsers[0]!.id]]);
      expect(await mine(query, a.people.employee)).toEqual([]);
      await allow(query, a.people.employee);
      await query("select app.end_access($1)", [a.people.employee.id]);
      expect(await mine(query, a.people.employee)).toEqual([]);
    });
  });
});

describe("channels", () => {
  it("that are off for the company send nothing, whatever each event says", async () => {
    await start(async (query, a) => {
      await allow(query, a.people.employee);
      await asked(query, a.people.employee, "public.notification_save('tasks', true)");
      const on: Row = { push: true, email: true };
      await asked(query, a.people.admin, ...save("task.assigned", {}, on));
      await assign(query, a);
      expect(await channels(query, a.people.employee)).toEqual(["email", "push"]);
      await query("delete from app.outbox");

      await asked(query, a.people.admin, "public.channel_switch('push', false)");
      await assign(query, a);
      expect(await channels(query, a.people.employee)).toEqual(["email"]);
      await asked(query, a.people.admin, "public.channel_switch('email', false)");
      await query("delete from app.outbox");
      await assign(query, a);
      expect(await channels(query, a.people.employee)).toEqual([]);
      expect(await bell(query, a.people.employee)).toHaveLength(3);
      expect(
        await query("select detail from public.audit_log where entity_id = $1 and action = 'Channel switched'", [a.id]),
      ).toEqual([{ detail: "Push off" }, { detail: "Email off" }]);
    });
  });

  it("let security and code emails through, and refuse to switch them off", async () => {
    await start(async (query, a) => {
      await asked(query, a.people.admin, "public.channel_switch('email', false)");
      const direct = (event: string) =>
        ask<{ is_on: boolean }>(query, "message_direct($1, $2)", [event, "employee.7302948156@example.com"]);
      for (const event of ["signin.code", "password.reset_requested", "user.invited", "security.2fa_reset"]) {
        expect(await direct(event)).toMatchObject({ is_on: true, company: "Customer A", wording: null });
        expect(await refused(query, a.people.admin, ...save(event, {}, { email: false }))).toBe("invalid: email");
      }
      // This one has a switch of its own, on Security and sign-in.
      expect(await direct("signin.failed_web")).toMatchObject({ is_on: true });
      await without(query, a.people.admin, "company.manage");
      const off = save("signin.failed_web", {}, { email: false });
      expect(await refused(query, a.people.admin, ...off)).toBe("forbidden");
      await asked(query, a.people.owner, ...off);
      expect(await direct("signin.failed_web")).toMatchObject({ is_on: false });
      expect(
        await query("select before_after from public.audit_log where action = 'Wrong-password notice changed'"),
      ).toMatchObject([{ before_after: { before: { on: true }, after: { on: false } } }]);
    });
  });

  it("belong to the Super Admin and Admins", async () => {
    await start(async (query, a, b) => {
      for (const person of [a.people.manager, a.people.auditor, a.people.employee]) {
        for (const call of [
          "public.messages_page()",
          "public.deliveries_page(1)",
          "public.channel_switch('push', false)",
          "public.template_message_reset('task.assigned')",
          "public.notifications_page()",
          "public.alert_rule_switch('tamper', false)",
          "public.work_push_save(false)",
        ])
          expect(await refused(query, person, call)).toBe("forbidden");
        expect(await refused(query, person, ...save("task.assigned"))).toBe("forbidden");
      }
      await asked(query, a.people.owner, "public.channel_switch('push', false)");
      await allow(query, b.people.employee);
      await assign(query, b);
      expect(await channels(query, b.people.employee)).toEqual(["push"]);
      expect(await refused(query, a.people.admin, "public.channel_switch('inapp', false)")).toBe("invalid: channel");
    });
  });

  it("keep SMS to themselves until it is set up, and say why", async () => {
    await start(async (query, a) => {
      await asked(query, a.people.admin, ...save("task.assigned", {}, { push: false, sms: true }));
      await assign(query, a);
      expect(await log(query, a)).toEqual([]);
      await asked(query, a.people.admin, "public.channel_switch('sms', true)");
      await assign(query, a);
      await query("update public.users set mobile = '+919800000001' where id = $1", [a.people.employee.id]);
      await assign(query, a);
      await asked(
        query,
        a.people.admin,
        ...save("task.assigned", { sms: { body: "New: {{task_name}}", dlt_id: "11" } }),
      );
      await assign(query, a);
      const reasons = (await log(query, a)).map(({ channel, result, reason }) => [channel, result, reason]);
      expect(reasons).toHaveLength(3);
      expect(reasons).toEqual(
        expect.arrayContaining([
          ["sms", "waiting", "no_mobile"],
          ["sms", "waiting", "no_template"],
          ["sms", "waiting", "not_set_up"],
        ]),
      );
      expect(await queue(query, a.people.employee)).toEqual([]);
    });
  });

  it("follow what a person switched off for themselves", async () => {
    await start(async (query, a) => {
      await asked(query, a.people.admin, ...save("task.assigned", {}, { push: false, email: true }));
      await asked(query, a.people.employee, "public.notification_save('tasks', false)");
      await assign(query, a);
      expect(await queue(query, a.people.employee)).toEqual([]);
      expect(await asked(query, a.people.employee, "public.my_notifications()")).toMatchObject({
        tasks: false,
        summary: false,
        may_have_summary: false,
      });
      expect(await asked(query, a.people.manager, "public.my_notifications()")).toMatchObject({
        tasks: true,
        may_have_summary: true,
      });
      expect(await refused(query, a.people.employee, "public.notification_save('summary', true)")).toBe("forbidden");
    });
  });

  it("switch the push messages about tasks together", async () => {
    await start(async (query, a) => {
      await allow(query, a.people.employee);
      await asked(query, a.people.admin, "public.work_push_save(false)");
      await assign(query, a);
      expect(await queue(query, a.people.employee)).toEqual([]);
      expect(await asked(query, a.people.admin, "public.notifications_page()")).toMatchObject({ work_push: false });
      await asked(query, a.people.admin, "public.work_push_save(true)");
      await assign(query, a);
      expect(await channels(query, a.people.employee)).toEqual(["push"]);
    });
  });
});

describe("the wording of a message", () => {
  const wording = { push: { title: "New {{task_name}}", body: "Hello {{user_name}}" } };

  it("is the company's own once saved, and the default again after a reset", async () => {
    await start(async (query, a, b) => {
      await asked(query, a.people.admin, ...save("task.assigned", wording));
      for (const one of [a, b]) {
        await allow(query, one.people.employee, `https://push.example/${one.id}`, `browser-of-${one.id}`);
        await assign(query, one);
      }
      const saved = async () => (await take(query)).map((one) => [one.company, one.wording]).sort();
      expect(await saved()).toEqual([
        ["Customer A", wording.push],
        ["Customer B", null],
      ]);
      await asked(query, a.people.admin, "public.template_message_reset('task.assigned')");
      await query("update app.outbox set next_at = now(), tries = 0");
      expect(await saved()).toEqual([
        ["Customer A", null],
        ["Customer B", null],
      ]);
      expect(
        await query("select action, detail from public.audit_log where entity_id = $1 and action like 'Message %'", [
          a.id,
        ]),
      ).toEqual([
        { action: "Message wording changed", detail: "task.assigned" },
        { action: "Message wording reset", detail: "task.assigned" },
      ]);
    });
  });

  it("is refused with a placeholder that the event doesn't have, which is named", async () => {
    await start(async (query, a) => {
      const tried = (event: string, words: Row) => refused(query, a.people.admin, ...save(event, words));
      const push = (title: string, body = "x") => ({ push: { title, body } });
      expect(await tried("task.assigned", push("{{device_name}}"))).toBe("unknown_placeholder: device_name");
      expect(await tried("task.assigned", push("ok", "{{ Nonsense! }}"))).toBe("unknown_placeholder: Nonsense!");
      expect(await tried("task.assigned", push(""))).toBe("invalid: push.title");
      expect(await tried("task.assigned", push("x", " "))).toBe("invalid: push.body");
      expect(await tried("task.assigned", push("x".repeat(51)))).toBe("invalid: push.title");
      expect(await tried("task.assigned", push("x", "x".repeat(161)))).toBe("invalid: push.body");
      expect(await tried("task.assigned", { fax: { title: "x", body: "x" } })).toBe("invalid: fax");
      expect(await tried("no.such_event", push("x"))).toBe("not_found");
      expect(await tried("signin.code", { email: { title: "Hi", body: "Sign in now" } })).toBe(
        "needs_placeholder: code",
      );
      expect(await tried("user.invited", { email: { title: "Hi {{link}}", body: "Come in" } })).toBe(
        "needs_placeholder: link",
      );
      expect(await query("select from public.message_templates where entity_id = $1", [a.id])).toHaveLength(1);
    });
  });
});

describe("alerts", () => {
  it("go to the roles of their rule, at once when they are urgent", async () => {
    await start(async (query, a, b) => {
      await allow(query, a.people.admin);
      await raise(query, a, "tamper", a.people.employee, a.devices.employee);
      for (const person of [a.people.owner, a.people.admin])
        expect(await bell(query, person)).toEqual(["alert_raised"]);
      expect(await channels(query, a.people.admin)).toEqual(["email", "push"]);
      for (const person of [a.people.manager, a.people.lead, b.people.admin])
        expect(await bell(query, person)).toEqual([]);
      // Their own alert, in Interactive mode (M16). It comes in the bell only.
      expect(await bell(query, a.people.employee)).toEqual(["my_alert"]);
      expect(await channels(query, a.people.employee)).toEqual([]);
      const [email] = await queue(query, a.people.admin);
      expect(email).toMatchObject({ event: "alert_raised", facts: { type: "tamper", device: "DEV-001" } });
    });
  });

  it("wait for the email of 18:00 at the reader's own place when they aren't urgent", async () => {
    await start(async (query, a) => {
      const { manager, employee } = a.people;
      await allow(query, manager);
      const detail = { over: "total", took: 95, policy: 60 };
      await raise(query, a, "over_break", employee, null, { day: yesterday, detail });
      await raise(query, a, "over_private", employee, null, { day: yesterday, detail: { minutes: 75, limit: 60 } });
      expect(await bell(query, manager)).toEqual(["alert_raised", "alert_raised"]);
      expect(await queue(query, manager)).toEqual([]);

      await query("update public.locations set time_zone = 'Asia/Dubai' where id = $1", [a.locations.head]);
      await query("update app.digest_lines set added_at = $1", [at("16:00")]);
      const digest = (time: string) => query("select app.send_digests($1)", [at(time)]);
      // 19:29 in India is 17:59 in Dubai.
      await digest("19:29");
      expect(await queue(query, manager)).toEqual([]);
      await digest("19:30");
      await digest("19:31");
      const waiting = await queue(query, manager);
      expect(waiting).toHaveLength(1);
      expect(waiting[0]).toMatchObject({ channel: "email", event: "alerts_digest", facts: { count: 2 } });
      expect(waiting[0]!.facts.alerts).toEqual(
        expect.arrayContaining([expect.objectContaining({ type: "over_break", who: "employee Test", detail })]),
      );
    });
  });

  it("never tell people about themselves, and stay in the app for Admins when there is no reporting manager", async () => {
    await start(async (query, a) => {
      const { owner, admin, manager } = a.people;
      await background(query, admin);
      await raise(query, a, "tamper", admin, null);
      expect(await bell(query, admin)).toEqual([]);
      expect(await queue(query, admin)).toEqual([]);
      expect(await bell(query, owner)).toEqual(["alert_raised"]);
      await reportsTo(query, manager, null);
      await raise(query, a, "over_break", manager, null, { day: yesterday, detail: {} });
      expect(await bell(query, admin)).toEqual(["alert_raised"]);
      expect(await query("select from app.digest_lines")).toEqual([]);
    });
  });

  it("say nothing in Background mode about what was decided on someone's own alert", async () => {
    await start(async (query, a) => {
      const decided = () =>
        query("select app.notify($1, 'dispute_decided', '{}', '/me-alerts')", [a.people.employee.id]);
      await decided();
      expect(await bell(query, a.people.employee)).toEqual(["dispute_decided"]);
      await background(query, a.people.employee);
      await decided();
      expect(await bell(query, a.people.employee)).toEqual(["dispute_decided"]);
    });
  });

  it("name nobody to an Admin whose role may not see monitoring", async () => {
    await start(async (query, a) => {
      const { owner, admin, employee } = a.people;
      await without(query, admin, "monitoring.view");
      await raise(query, a, "unmatched_account", employee, a.devices.employee);
      expect(await bell(query, admin)).toEqual([]);
      // Somebody has to know.
      expect(await bell(query, owner)).toEqual(["alert_raised"]);
      await reportsTo(query, employee, null);
      await raise(query, a, "over_break", employee, null, { day: yesterday, detail: {} });
      expect(await bell(query, admin)).toEqual([]);
      expect(await bell(query, owner)).toEqual(["alert_raised", "alert_raised"]);
    });
  });

  it("are kept when telling people fails", async () => {
    await start(async (query, a) => {
      await query("alter table public.notifications add constraint broken check (event <> 'alert_raised') not valid");
      await raise(query, a, "tamper", a.people.employee, a.devices.employee);
      expect(await query("select from public.alerts where entity_id = $1 and fired_at = now()", [a.id])).toHaveLength(
        1,
      );
    });
  });

  it("aren't raised while their rule is off", async () => {
    await start(async (query, a, b) => {
      const count = async (one: Customer) =>
        (await query("select from public.alerts where entity_id = $1 and type = 'tamper'", [one.id])).length;
      const before = await count(a);
      await asked(query, a.people.admin, "public.alert_rule_switch('tamper', false)");
      for (const one of [a, b]) await raise(query, one, "tamper", one.people.employee, one.devices.employee);
      expect(await count(a)).toBe(before);
      expect(await count(b)).toBe(before + 1);
      expect(await bell(query, a.people.admin)).toEqual([]);
      const page = await asked<{ alerts: { type: string; is_on: boolean }[] }>(
        query,
        a.people.admin,
        "public.notifications_page()",
      );
      expect(page.alerts.filter((one) => !one.is_on)).toMatchObject([{ type: "tamper", delivery: "instant" }]);
      expect(await refused(query, a.people.admin, "public.alert_rule_switch('seat_waiting', false)")).toBe("not_found");
      await asked(query, a.people.admin, "public.alert_rule_switch('tamper', true)");
      await raise(query, a, "tamper", a.people.employee, a.devices.employee);
      expect(await count(a)).toBe(before + 1);
    });
  });
});

describe("messages of the day", () => {
  it("don't go to a locked company, and one that fails doesn't stop the others", async () => {
    await start(async (query, a, b) => {
      const waiting = async () => (await query("select from app.outbox where event = 'alerts_digest'")).length;
      const lines = () =>
        query(
          `insert into app.digest_lines (user_id, alert_id, added_at)
           select u.id, (select id from public.alerts x where x.entity_id = u.entity_id limit 1), $2
           from public.users u where u.id = any ($1)`,
          [[a.people.manager.id, b.people.manager.id], at("16:00")],
        );
      for (const one of [a, b])
        await query(
          `insert into public.alerts (entity_id, person_id, type, fired_at, day, detail) values ($1, $2, 'over_break', now(), $3, '{}')`,
          [one.id, one.people.lead.id, yesterday],
        );
      await query("delete from app.digest_lines; delete from app.outbox");
      await lines();
      await query("update public.entities set status = 'locked', locked_at = now() where id = $1", [b.id]);
      await query("select app.send_digests($1)", [at("18:00")]);
      expect(await waiting()).toBe(1);
      expect(await query("select from app.digest_lines")).toEqual([]);

      await query("update public.entities set status = 'active', locked_at = null where id = $1", [b.id]);
      await query("delete from app.outbox");
      await lines();
      await query(`alter table app.outbox add constraint broken check (user_id <> '${a.people.manager.id}')`);
      const [answer] = await query("select app.send_digests($1) as problem", [at("18:00")]);
      expect(await waiting()).toBe(1);
      expect(answer!.problem).toMatch(/^23514/);
    });
  });

  it("name the task of an alert", async () => {
    await start(async (query, a) => {
      const { id, code } = await assign(query, a);
      await raise(query, a, "over_estimate", a.people.employee, null, { detail: { task_id: id } });
      const facts = await query(
        "select app.alert_facts(x) as facts from public.alerts x where x.type = 'over_estimate' and x.entity_id = $1 and x.fired_at = now()",
        [a.id],
      );
      expect(facts).toMatchObject([{ facts: { task: code } }]);
    });
  });

  it("tell a manager who switched it on about yesterday, at 08:00 at their own place, once", async () => {
    await start(async (query, a) => {
      const { manager, lead, auditor } = a.people;
      await query("delete from public.daily_summaries where entity_id = $1", [a.id]);
      await query(
        `insert into public.daily_summaries (entity_id, person_id, day, state, worked_min, neutral_min, is_late)
         select $1, id, app.today() - 1, 'complete', 400, 400, id = $2 from public.users where id = any ($3)`,
        [a.id, lead.id, [manager.id, lead.id, a.people.employee.id, a.people.outsider.id]],
      );
      await asked(query, manager, "public.notification_save('summary', true)");
      await query("update public.notification_settings set updated_at = now() - interval '2 days'");
      const send = (time: string) => query("select app.send_summaries($1)", [at(time, today)]);
      await send("07:59");
      expect(await queue(query, manager)).toEqual([]);
      await send("08:00");
      await send("08:05");
      expect(await queue(query, manager)).toMatchObject([
        { channel: "email", event: "day_summary", facts: { day: yesterday, people: 2, worked_min: 800, late: 1 } },
      ]);
      expect(await queue(query, lead)).toEqual([]);
      expect(await queue(query, auditor)).toEqual([]);
    });
  });

  it("remind the assignee the day before a task is due, once", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await allow(query, employee);
      const due = async (days: number, changes: Row = {}) =>
        assign(query, a, {
          due_on: (await query<{ day: string }>("select (app.today() + $1::int)::text as day", [days]))[0]!.day,
          ...changes,
        });
      const { code } = await due(1);
      await due(0);
      await due(2);
      const { id } = await due(1);
      await query("update public.tasks set status = 'done' where id = $1", [id]);
      // A task of a project that was put away isn't on anyone's list.
      await due(1, { project_id: a.projects.sales });
      await query("update public.projects set archived_at = now() where id = $1", [a.projects.sales]);
      await query("delete from app.outbox");
      const remind = (time: string) => query("select app.remind_of_tasks($1)", [at(time, today)]);
      await remind("08:59");
      expect(await queue(query, employee)).toEqual([]);
      await remind("09:00");
      await remind("09:10");
      expect(await queue(query, employee)).toMatchObject([{ channel: "push", event: "task_due", facts: { code } }]);
    });
  });
});

describe("the daily limit of the email service", () => {
  it("holds alerts and digests until tomorrow at 80%, and a sign-in code still goes", async () => {
    await start(async (query, a) => {
      expect(await query("select daily_emails from public.platform_settings")).toEqual([{ daily_emails: 1000 }]);
      await query(
        `insert into public.alerts (entity_id, device_id, person_id, type, fired_at) values ($1, $2, null, 'tamper', now())`,
        [a.id, a.devices.stores],
      );
      await query("insert into app.email_days (day, sent) values (app.today(), 800)");
      await query("select app.email_super_admins($1, 'invoice_reminder', '{}')", [a.id]);
      await query("select app.email_super_admins($1, 'seats_approved', '{}')", [a.id]);
      expect((await take(query)).map(({ message }) => message)).toEqual(["subscription.payment"]);
      expect(
        await query(
          "select distinct next_at = (app.today() + 1)::timestamp at time zone 'Asia/Kolkata' as tomorrow from app.outbox where event = 'alert_raised'",
        ),
      ).toEqual([{ tomorrow: true }]);
      expect(await bell(query, a.people.admin)).toEqual(["alert_raised"]);

      const address = "employee.7302948156@example.com";
      expect(await ask(query, "message_direct('signin.code', $1)", [address])).toMatchObject({ is_on: true });
      await ask(query, "message_note('signin.code', $1, null)", [address]);
      expect(await query("select sent from app.email_days where day = app.today()")).toEqual([{ sent: 801 }]);
      expect((await log(query, a)).filter(({ channel }) => channel === "email")).toEqual([
        { event: "signin.code", channel: "email", result: "sent", reason: null },
      ]);

      await query("update app.outbox set next_at = now() where event = 'alert_raised'");
      await query("update app.email_days set sent = 799");
      expect((await take(query)).map(({ event }) => event)).toEqual(["alert_raised"]);
      expect(
        await query("select count(*)::int as held from app.outbox where tries = 0 and event = 'alert_raised'"),
      ).toEqual([{ held: 1 }]);
    });
  });
});

describe("an email without a line in a company's log", () => {
  it("counts towards the day's limit", async () => {
    await start(async (query) => {
      await ask(query, "email_sent()", []);
      await ask(query, "email_sent()", []);
      expect(await query("select sent from app.email_days where day = app.today()")).toEqual([{ sent: 2 }]);
    });
  });
});

describe("the queue", () => {
  it("closes what nobody can get any more, and hands out the others at once", async () => {
    await start(async (query, a) => {
      await query(
        `insert into app.outbox (channel, event, message, user_id, facts, created_at)
         select 'email', 'task_assigned', 'task.assigned', $1, '{}', now() - interval '1 hour' from generate_series(1, 25)`,
        [a.people.auditor.id],
      );
      await query("select app.email_super_admins($1, 'invoice_reminder', '{}')", [a.id]);
      await query("delete from public.user_logins where user_id = $1", [a.people.auditor.id]);
      expect((await take(query)).map(({ message }) => message)).toEqual(["subscription.payment"]);
      expect(await query("select from app.outbox")).toHaveLength(1);
      expect((await log(query, a)).slice(0, 1)).toEqual([
        { event: "task.assigned", channel: "email", result: "failed", reason: "no_reader" },
      ]);
    });
  });
});

describe("the delivery log", () => {
  it("doesn't tell someone who may not see money that a budget is used up", async () => {
    await start(async (query, a) => {
      await query("select app.log_message($1, 'project.over_budget', 'email', $2, 'sent')", [a.id, a.people.owner.id]);
      const page = (person: Person) => asked<{ found: number }>(query, person, "public.deliveries_page(1)");
      expect(await page(a.people.owner)).toMatchObject({ found: 1 });
      await without(query, a.people.admin, "clients.view");
      expect(await page(a.people.admin)).toMatchObject({ found: 0, rows: [] });
    });
  });

  it("shows the last 7 days to who may change messages, with names", async () => {
    await start(async (query, a, b) => {
      for (const one of [a, b]) await assign(query, one);
      const page = () => asked<{ found: number; rows: Row[] }>(query, a.people.admin, "public.deliveries_page(1)");
      expect(await page()).toMatchObject({
        found: 1,
        rows: [{ event: "task.assigned", channel: "push", to: "employee Test", result: "not_allowed" }],
      });
      await query("update public.message_log set happened_at = now() - interval '8 days'");
      expect(await page()).toMatchObject({ found: 0, rows: [] });
      await query("select app.job_notifications()");
      expect(await query("select from public.message_log")).toEqual([]);
    });
  });
});

const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
