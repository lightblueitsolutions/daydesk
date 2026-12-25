import { afterAll, describe, expect, it } from "vitest";
import { actAs, actAsOwner, as, asServer, call, createPool, refusal, type Query, type Row } from "./client";
import {
  allowed,
  back,
  challenge,
  connect,
  exchange,
  newApp,
  pressAllow,
  renew,
  withTool,
  type Said,
} from "./assistant";
import { toolsFor } from "@/modules/ai/tools";
import { productWords } from "@/modules/words/words";
import { asked, refused, withTwoCustomers } from "./people-ask";
import { dayFromNow } from "./worked";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
/** Two customers, with a clock that stands still. */
const start: ReturnType<typeof withTwoCustomers> = (work) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await query(
      "create or replace function app.clock() returns timestamptz language sql stable set search_path = '' as 'select now()'",
    );
    await work(query, a, b);
  });

const activity = (query: Query, person: Person) =>
  query(
    "select tool, kind, about, result, app_name from public.ai_activity where person_id = $1 and app_name <> 'Made-up AI' order by created_at",
    [person.id],
  );
const roleOf = async (query: Query, person: Person) =>
  (await query<{ role_id: string }>("select role_id from public.users where id = $1", [person.id]))[0]!.role_id;
const works = async (query: Query, key: string) => !(await withTool(query, key, "about_me")).ended;
const allowRole = async (query: Query, a: Customer, person: Person, is = true) =>
  asked(query, a.people.owner, "public.role_ai_save($1, $2)", [await roleOf(query, person), is]);

describe("who may have an assistant", () => {
  it("nobody but the Super Admin at first, and a role without it can't get one in any way", () =>
    start(async (query, a) => {
      const { roles } = await asked<{ roles: { base: string; allowed: boolean }[] }>(
        query,
        a.people.owner,
        "public.ai_settings()",
      );
      expect(roles.map((role) => [role.base, role.allowed])).toEqual([
        ["super_admin", true],
        ["admin", false],
        ["manager", false],
        ["employee", false],
        ["view_only", false],
      ]);
      const { employee } = a.people;
      const app = await newApp(query);
      expect(await asked(query, employee, "public.ai_mine()")).toBeNull();
      expect(await refused(query, employee, "public.ai_switch(true)")).toBe("forbidden");
      expect(await asked(query, employee, "public.ai_asks($1, $2)", [app, back])).toMatchObject({
        app: "Claude",
        refused: "role",
      });
      expect(await pressAllow(query, employee, app)).toBeNull();
      // Also when the switch is still on from before.
      await query("update public.user_logins set ai_on = true where user_id = $1", [employee.id]);
      expect(await pressAllow(query, employee, app)).toBeNull();
      expect(await activity(query, employee)).toMatchObject([
        { tool: "connected", kind: "connection", result: "refused" },
        { tool: "connected", kind: "connection", result: "refused" },
      ]);
    }));

  it("a person's own switch is off at first, and off means that no assistant connects", () =>
    start(async (query, a) => {
      const { employee } = a.people;
      await allowRole(query, a, employee);
      const app = await newApp(query);
      expect(await asked(query, employee, "public.ai_mine()")).toEqual({ is_on: false, connections: [] });
      expect(await asked(query, employee, "public.ai_asks($1, $2)", [app, back])).toMatchObject({ refused: "switch" });
      expect(await pressAllow(query, employee, app)).toBeNull();
      await asked(query, employee, "public.ai_switch(true)");
      expect(await asked(query, employee, "public.ai_asks($1, $2)", [app, back])).toEqual({
        app: "Claude",
        refused: null,
        person: "employee Test",
        role: "Employee",
        company: "Customer A",
      });
      const keys = await exchange(query, await pressAllow(query, employee, app), app);
      expect(await works(query, keys!.key)).toBe(true);
      await asked(query, employee, "public.ai_switch(false)");
      expect(await works(query, keys!.key)).toBe(false);
      expect(await asked(query, employee, "public.ai_mine()")).toEqual({ is_on: false, connections: [] });
      // On again doesn't bring it back.
      await asked(query, employee, "public.ai_switch(true)");
      expect(await works(query, keys!.key)).toBe(false);
      expect(await renew(query, keys!.renew, app)).toBeNull();
    }));

  it("only whoever may change roles decides it, never for the Super Admin's role, and a copy of a role starts without", () =>
    start(async (query, a) => {
      const role = await roleOf(query, a.people.employee);
      expect(await refused(query, a.people.manager, "public.role_ai_save($1, true)", [role])).toBe("forbidden");
      expect(
        await refused(query, a.people.owner, "public.role_ai_save($1, false)", [await roleOf(query, a.people.owner)]),
      ).toBe("invalid: super_admin");
      await asked(query, a.people.owner, "public.role_ai_save($1, true)", [role]);
      const copy = await asked<string>(query, a.people.owner, "public.role_duplicate($1, 'Packers')", [role]);
      expect(
        await query("select ai_allowed from public.roles where id = any ($1) order by ai_allowed", [[role, copy]]),
      ).toEqual([{ ai_allowed: false }, { ai_allowed: true }]);
    }));
});

describe("what ends it", () => {
  const ways: [string, (query: Query, a: Customer) => Promise<unknown>][] = [
    ["the role loses it", (query, a) => allowRole(query, a, a.people.employee, false)],
    [
      "the person gets a role without it",
      async (query, a) => {
        await allowRole(query, a, a.people.auditor, false);
        await query("update public.users set role_id = $1 where id = $2", [
          await roleOf(query, a.people.auditor),
          a.people.employee.id,
        ]);
      },
    ],
    [
      "the person is deactivated",
      (query, a) => asked(query, a.people.owner, "public.user_deactivate($1)", [a.people.employee.id]),
    ],
    [
      "the second step is reset",
      async (query, a) => {
        await query("update public.user_logins set two_factor_on = true where user_id = $1", [a.people.employee.id]);
        await asked(query, a.people.owner, "public.two_factor_reset($1)", [a.people.employee.id]);
      },
    ],
    [
      "the person changes their password",
      async (query, a) => {
        await query(
          "update public.user_logins set new_password_until = now() + interval '1 minute' where user_id = $1",
          [a.people.employee.id],
        );
        await query(
          "update auth.users set encrypted_password = 'another' where id = (select auth_user_id from public.user_logins where user_id = $1)",
          [a.people.employee.id],
        );
      },
    ],
    ["the person disconnects all", (query, a) => asked(query, a.people.employee, "public.ai_disconnect()")],
    ["the Super Admin disconnects all", (query, a) => asked(query, a.people.owner, "public.ai_disconnect(null, true)")],
  ];
  it.each(ways)("at once, when %s", (_, end) =>
    start(async (query, a) => {
      await allowed(query, a);
      const { key, id } = await connect(query, a.people.employee);
      expect(await works(query, key)).toBe(true);
      await end(query, a);
      expect(await withTool(query, key, "about_me")).toEqual({ ended: true });
      const [link] = await query("select ended_at is not null as ended from public.ai_connections where id = $1", [id]);
      expect(link).toEqual({ ended: true });
      expect((await activity(query, a.people.employee)).at(-1)).toMatchObject({
        tool: "disconnected",
        kind: "connection",
      });
    }),
  );

  const pauses: [string, string, string][] = [
    [
      "the company is locked",
      "update public.entities set status = 'locked', locked_at = now() where id = $1",
      "active",
    ],
    ["the company is cancelled", "update public.entities set status = 'cancelled' where id = $1", "active"],
    [
      "a new password is asked for",
      "update public.user_logins set force_password_reset = true where entity_id = $1",
      "",
    ],
    ["the key is over an hour old", "update app.ai_keys set key_until = now() where $1::uuid is not null", ""],
  ];
  it.each(pauses)("it answers nothing while %s", (_, change) =>
    start(async (query, a) => {
      await allowed(query, a);
      const { key } = await connect(query, a.people.employee);
      await query(change, [a.id]);
      expect(await withTool(query, key, "about_me")).toEqual({ ended: true });
    }),
  );

  it("a role that asks for a second step from now on asks it of whoever connected without one", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const { employee, manager } = a.people;
      await query("update public.sessions set second_step_at = null, second_step_method = null where user_id = $1", [
        employee.id,
      ]);
      const without = await connect(query, employee);
      const having = await connect(query, manager);
      await query("update public.roles set two_factor = 'mandatory', two_factor_from = now() where entity_id = $1", [
        a.id,
      ]);
      expect([await works(query, without.key), await works(query, having.key)]).toEqual([false, true]);
      expect(await renew(query, without.renew, without.app)).toBeNull();
    }));

  it("people end their own, and only the Super Admin ends those of others", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const { employee, admin, manager, owner } = a.people;
      const [one, two] = [await connect(query, employee, "Claude"), await connect(query, employee, "Another AI")];
      const theirs = await connect(query, manager);
      for (const person of [admin, manager])
        expect(await refused(query, person, "public.ai_disconnect($1)", [one.id])).toBe("not_found");
      expect(await refused(query, admin, "public.ai_disconnect(null, true)")).toBe("forbidden");
      await asked(query, employee, "public.ai_disconnect($1)", [one.id]);
      expect([await works(query, one.key), await works(query, two.key)]).toEqual([false, true]);
      await asked(query, owner, "public.ai_disconnect($1)", [two.id]);
      expect([await works(query, two.key), await works(query, theirs.key)]).toEqual([false, true]);
      // Without a name it means one's own, also for the Super Admin.
      expect(await asked(query, owner, "public.ai_disconnect()")).toBe(0);
      expect(await works(query, theirs.key)).toBe(true);
      expect(
        await query(
          "select action, detail from public.audit_log where entity_id = $1 and action like 'AI assistant dis%' order by detail",
          [a.id],
        ),
      ).toEqual([
        { action: "AI assistant disconnected", detail: "Another AI of employee Test" },
        { action: "AI assistant disconnected", detail: "Claude of employee Test" },
      ]);
    }));

  it("the same app connected again takes the place of its older connection", () =>
    start(async (query, a) => {
      const { owner } = a.people;
      await allowed(query, a);
      const first = await connect(query, owner);
      const again = await exchange(query, await pressAllow(query, owner, first.app), first.app);
      expect([await works(query, first.key), await works(query, again!.key)]).toEqual([false, true]);
    }));
});

describe("keys", () => {
  it("a code works once, for its own app, address and proof, within a minute", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const { employee } = a.people;
      const [app, other] = [await newApp(query), await newApp(query, "Another AI")];
      const code = await pressAllow(query, employee, app);
      expect(await exchange(query, code, other)).toBeNull();
      expect(await exchange(query, code, app, "https://ai.example/elsewhere")).toBeNull();
      expect(await exchange(query, code, app, back, challenge.replace(/^./, "_"))).toBeNull();
      expect(await exchange(query, "made up", app)).toBeNull();
      const keys = await exchange(query, code, app);
      expect(await works(query, keys!.key)).toBe(true);
      // Whoever comes with it again has a copy, so what it gave is over.
      expect(await exchange(query, code, app)).toBeNull();
      expect(await works(query, keys!.key)).toBe(false);
      const late = await pressAllow(query, employee, app);
      await query("update app.ai_codes set ends_at = now() - interval '1 second' where connection_id is null");
      expect(await exchange(query, late, app)).toBeNull();
    }));

  it("an address that the app didn't name, or a proof that isn't one, gives no code", () =>
    start(async (query, a) => {
      const { owner } = a.people;
      await allowed(query, a);
      const app = await newApp(query);
      expect(await asked(query, owner, "public.ai_asks($1, 'https://elsewhere.example/')", [app])).toBeNull();
      expect(
        await refused(query, owner, "public.ai_allow($1, 'https://elsewhere.example/', $2)", [app, challenge]),
      ).toBe("not_found");
      expect(await refused(query, owner, "public.ai_allow($1, $2, 'short')", [app, back])).toBe("invalid: challenge");
    }));

  it("an app on the person's own computer may answer at any port there, and nowhere else", () =>
    start(async (query, a) => {
      const { owner } = a.people;
      await allowed(query, a);
      const added = async (...addresses: string[]) =>
        (
          await asServer(query, () =>
            call<{ id: string }>(query, "public.ai_app_add('Local', $1, 'here')", [addresses]),
          )
        ).id;
      const knows = async (app: string, address: string) =>
        (await asked(query, owner, "public.ai_asks($1, $2)", [app, address])) !== null;
      const local = await added("http://127.0.0.1:33418/back", "http://localhost/other");
      for (const address of [
        "http://127.0.0.1:33418/back",
        "http://127.0.0.1:50123/back",
        "http://127.0.0.1/back",
        "http://localhost:8080/other",
      ])
        expect(await knows(local, address), address).toBe(true);
      for (const address of [
        "http://127.0.0.1:50123/elsewhere",
        "http://localhost:33418/back",
        "http://127.0.0.1.evil.example/back",
        "http://127.0.0.1:80@evil.example/back",
        "https://127.0.0.1:33418/back",
      ])
        expect(await knows(local, address), address).toBe(false);
      // On the internet the port is a part of the address.
      expect(await knows(await added("https://ai.example/back"), "https://ai.example:8443/back")).toBe(false);
    }));

  it("new keys replace the old ones, and an old one that comes back later ends the connection", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const first = await connect(query, a.people.employee);
      expect(await renew(query, first.renew, await newApp(query))).toBeNull();
      const second = await renew(query, first.renew, first.app);
      expect([await works(query, first.key), await works(query, second!.key)]).toEqual([false, true]);
      // The answer got lost on the way: asked again within the minute.
      const third = await renew(query, first.renew, first.app);
      expect(await works(query, third!.key)).toBe(true);
      await query("update app.ai_used_renewals set used_at = used_at - interval '2 minutes'");
      expect(await renew(query, second!.renew, first.app)).toBeNull();
      expect(await works(query, third!.key)).toBe(false);
      expect(await query("select ended_why from public.ai_connections where id = $1", [first.id])).toEqual([
        { ended_why: "key_reused" },
      ]);
    }));

  it("a copy that was renewed many times ends too, when the app itself comes back with its own", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const mine = await connect(query, a.people.employee);
      let copy = mine.renew;
      let key = "";
      for (let n = 0; n < 5; n++) {
        const next = await renew(query, copy, mine.app);
        [copy, key] = [next!.renew, next!.key];
        await query("update app.ai_used_renewals set used_at = used_at - interval '1 hour'");
      }
      expect(await works(query, key)).toBe(true);
      expect(await renew(query, mine.renew, mine.app)).toBeNull();
      expect(await works(query, key)).toBe(false);
      expect(await renew(query, copy, mine.app)).toBeNull();
    }));

  it("one that wasn't renewed in time isn't shown as connected any more", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const { owner, employee } = a.people;
      await connect(query, employee);
      const shown = async () => [
        (await asked<{ connections: Row[] }>(query, employee, "public.ai_mine()")).connections.length,
        (await asked<{ people: number }>(query, owner, "public.ai_settings()")).people,
        (await asked<{ connections: Row[] }>(query, owner, "public.ai_settings()")).connections.length,
      ];
      expect(await shown()).toEqual([1, 1, 1]);
      await query("update app.ai_keys set key_until = now(), renew_until = now()");
      expect(await shown()).toEqual([0, 0, 0]);
    }));

  it("no key is kept, only its fingerprint, and nobody can read those", () =>
    start(async (query, a) => {
      const { owner } = a.people;
      await allowed(query, a);
      const keys = await connect(query, owner);
      const [kept] = await query<{ all: string }>(
        `select concat((select json_agg(k) from app.ai_keys k), (select json_agg(o) from app.ai_used_renewals o), (select json_agg(c) from app.ai_codes c),
           (select json_agg(c) from public.ai_connections c), (select json_agg(l) from public.audit_log l)) as all`,
      );
      expect(kept!.all).not.toContain(keys.key);
      expect(kept!.all).not.toContain(keys.renew);
      for (const table of ["app.ai_keys", "app.ai_used_renewals", "app.ai_codes", "app.ai_apps"])
        expect(await as(query, owner.signIn, () => refusal(query, `select from ${table}`))).toMatch(
          /permission denied/,
        );
    }));

  it("an app that says goodbye is gone", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const keys = await connect(query, a.people.owner);
      await asServer(query, () => call(query, "public.ai_key_end($1)", [keys.renew]));
      expect(await works(query, keys.key)).toBe(false);
    }));

  it("introducing apps, pressing Allow and using tools too often is refused for a while", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const { owner, employee } = a.people;
      const introduce = () =>
        asServer(query, () =>
          call<Row>(query, "public.ai_app_add('Claude', array['https://ai.example/back'], '203.0.113.9')"),
        );
      expect(await introduce()).toHaveProperty("id");
      await query("update app.limits set hits = 299 where key like 'ai app:%'");
      expect(await introduce()).toHaveProperty("id");
      expect(await introduce()).toEqual({ wait_seconds: 600 });
      const keys = await connect(query, owner);
      for (let n = 0; n < 19; n++) await pressAllow(query, owner, keys.app);
      expect(await refused(query, owner, "public.ai_allow($1, $2, $3)", [keys.app, back, challenge])).toBe("too_many");
      const theirs = await connect(query, employee);
      let last: Said = {};
      for (let n = 0; n < 61; n++) last = await withTool(query, keys.key, "about_me");
      expect(last.wait_seconds).toBeGreaterThan(50);
      expect(last.wait_seconds).toBeLessThanOrEqual(60);
      expect(await works(query, theirs.key)).toBe(true);
      // The company as a whole has a limit too.
      await query(
        `insert into public.ai_activity (entity_id, person_id, app_name, tool, kind, result, created_at)
           select $1, $2, 'Claude', 'about_me', 'viewed', 'done', clock_timestamp() - interval '50 seconds' from generate_series(1, 600)`,
        [a.id, a.people.admin.id],
      );
      const { wait_seconds: rest } = await withTool(query, theirs.key, "about_me");
      expect(rest).toBeGreaterThan(5);
      expect(rest).toBeLessThanOrEqual(10);
    }));

  it("an app's name holds nothing that can't be seen or that turns the words around", () =>
    start(async (query) => {
      const named = async (called: string | null) =>
        (
          await asServer(query, () =>
            call<{ name: string }>(query, "public.ai_app_add($1, $2, 'here')", [called, [back]]),
          )
        ).name;
      expect(await named("  Claude\n\tDesktop ")).toBe("Claude Desktop");
      expect(await named("Desk\u202eedualC\u200b Helper")).toBe("Desk edualC Helper");
      expect(await named("\u200b\u2066")).toBe("An AI app");
      expect(await named(null)).toBe("An AI app");
      expect(await named("x".repeat(500))).toHaveLength(60);
    }));

  it("the site offers exactly the tools that the database knows", () =>
    start(async (query) => {
      const known = await query<{ name: string; kind: string }>("select name, kind from app.ai_tools order by name");
      const offered = toolsFor(productWords).map(({ name, changes }) => ({
        name,
        kind: changes ? "changed" : "viewed",
      }));
      expect(offered.sort((a, b) => (a.name < b.name ? -1 : 1))).toEqual(known);
    }));

  it("apps that nobody allowed are forgotten after a day", () =>
    start(async (query) => {
      const old = await newApp(query);
      await query("update app.ai_apps set created_at = now() - interval '2 days'");
      await newApp(query);
      expect(await query("select from app.ai_apps where id = $1", [old])).toEqual([]);
    }));
});

describe("what an assistant gets", () => {
  const withoutChoices = " - '{can_block,can_be_parent,can_be_mentioned}'::text[]";
  /** Each tool that reads, and the function behind the page that shows the same. */
  const reads = (a: Customer): [string, Row, string][] => {
    const day = dayFromNow(-9);
    return [
      ["my_work", { tab: "open" }, "my_work('open', 1)"],
      ["list_projects", {}, "projects_page(1)"],
      ["read_project", { project: "p001" }, "project_page('P001')"],
      ["read_project", { project: "P002" }, "project_page('P002')"],
      ["list_tasks", { show: "all" }, "tasks_page('all', null, null, 1)"],
      ["list_tasks", { show: "all", project: "P001" }, `tasks_page('all', '${a.projects.desk}', null, 1)`],
      // What the page's boxes offer to choose from is left out.
      ["read_task", { task: "p001-tsk-001" }, `task_page('P001-TSK-001')::jsonb${withoutChoices}`],
      ["list_timesheets", { day }, `timesheets_page(date_trunc('week', '${day}'::date)::date, 1)`],
      ["working_now", {}, "now_board(null, 1)"],
      ["working_now", { location: "head", page: 2 }, `now_board('${a.locations.head}', 2)`],
      ["people_on_day", { day }, `people_day('${day}', null, 1)`],
      ["list_alerts", { tab: "new" }, "alerts_page('new', 1)"],
      [
        "run_report",
        { report: "worked", from: day, to: day },
        `report_run('worked', '{"from":"${day}","to":"${day}"}', 1)`,
      ],
    ];
  };

  it(
    "exactly what the person would get on the page, for every role, and every call is written down",
    () =>
      start(async (query, a) => {
        await allowed(query, a);
        const different: string[] = [];
        const numbers = await query<{ user_number: string }>(
          "select user_number from public.users where entity_id = $1",
          [a.id],
        );
        let [answered, refusedOnes] = [0, 0];
        for (const [role, person] of Object.entries(a.people)) {
          const { key } = await connect(query, person);
          const all = [
            ...reads(a),
            ...numbers.map(({ user_number: who }): [string, Row, string] => [
              "person_on_day",
              { person: who, day: dayFromNow(-9) },
              `person_day('${who}', '${dayFromNow(-9)}')`,
            ]),
          ];
          for (const [tool, typed, page] of all) {
            const said = await withTool(query, key, tool, typed);
            const no = await refused(query, person, `public.${page}`);
            const itself = no ? undefined : await asked<Row | null>(query, person, `public.${page}`);
            // The page shows an empty list for a project that isn't one's own. The assistant hears that there is none.
            const hidden = said.refused === "not_found: project" && itself?.found === 0;
            const same = itself
              ? hidden || JSON.stringify(said.answer) === JSON.stringify(itself)
              : said.refused === (no ?? "not_found");
            if (!same)
              different.push(
                `${role}, ${page}: ${JSON.stringify(said).slice(0, 200)} instead of ${no ?? JSON.stringify(itself)?.slice(0, 200)}`,
              );
            if (itself) answered++;
            else refusedOnes++;
          }
          const log = await activity(query, person);
          expect(
            log.filter((row) => row.kind === "viewed"),
            role,
          ).toHaveLength(all.length);
          expect(
            log.filter((row) => row.result === "failed"),
            role,
          ).toEqual([]);
        }
        expect(different).toEqual([]);
        expect(answered).toBeGreaterThan(50);
        expect(refusedOnes).toBeGreaterThan(20);
      }),
    30_000,
  );

  it("changes go through the same checks, and the trail says that an assistant made them", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const { lead, employee, outsider } = a.people;
      const numberOf = async (person: Person) =>
        (await query<{ user_number: string }>("select user_number from public.users where id = $1", [person.id]))[0]!
          .user_number;
      const { key } = await connect(query, lead);
      // Without a name it is the person's own.
      const { answer: ownTask } = await withTool(query, key, "add_task", { title: "Call the printer" });
      expect(
        await query("select assignee_id from public.tasks where entity_id = $1 and code = $2", [a.id, ownTask!.task]),
      ).toEqual([{ assignee_id: lead.id }]);
      const { answer } = await withTool(query, key, "add_task", {
        project: "P001",
        title: "Order boxes",
        assignee: await numberOf(employee),
        due_on: "2027-01-05",
      });
      const code = String(answer!.task);
      expect(code).toMatch(/^P001-TSK-\d+$/);
      expect(
        await query("select title, assignee_id, due_on::text from public.tasks where entity_id = $1 and code = $2", [
          a.id,
          code,
        ]),
      ).toEqual([{ title: "Order boxes", assignee_id: employee.id, due_on: "2027-01-05" }]);
      expect(
        await query(
          "select actor_id, via, device from public.audit_log where entity_id = $1 and target_id = (select id from public.tasks where entity_id = $1 and code = $2)",
          [a.id, code],
        ),
      ).toEqual([{ actor_id: lead.id, via: "ai", device: "Claude" }]);
      expect(await withTool(query, key, "change_task", { task: code, title: "Order more boxes" })).toEqual({
        answer: { task: code },
      });
      expect(await withTool(query, key, "add_comment", { task: code, words: "Fifty, please." })).toEqual({
        answer: { task: code },
      });
      // Somebody whom the lead doesn't see, a task that isn't there, and words that aren't allowed.
      expect(await withTool(query, key, "change_task", { task: code, assignee: await numberOf(outsider) })).toEqual({
        refused: "invalid: assignee",
      });
      expect(await withTool(query, key, "change_task", { task: "P001-TSK-999", title: "Nothing" })).toEqual({
        refused: "not_found: task",
      });
      expect(await withTool(query, key, "add_task", { title: "" })).toMatchObject({
        refused: expect.stringMatching(/^invalid: /),
      });
      expect(await withTool(query, key, "change_task", { task: code, due_on: "someday" })).toMatchObject({
        refused: expect.stringMatching(/^invalid/),
      });
      const log = await activity(query, lead);
      expect(
        log.filter((row) => row.kind === "changed").map(({ tool, about, result }) => [tool, about, result]),
      ).toEqual([
        ["add_task", ownTask!.task, "done"],
        ["add_task", `${code}, P001`, "done"],
        ["change_task", code, "done"],
        ["add_comment", code, "done"],
        ["change_task", code, "refused"],
        ["change_task", "P001-TSK-999", "refused"],
        ["add_task", null, "refused"],
        ["change_task", code, "refused"],
      ]);

      // The timer is the person's own.
      const own = await connect(query, employee);
      expect(await withTool(query, own.key, "stop_timer")).toEqual({ refused: "not_running" });
      expect(await withTool(query, own.key, "start_timer", { task: code })).toMatchObject({
        answer: { did: "started", code },
      });
      expect(await withTool(query, own.key, "stop_timer")).toMatchObject({ answer: { code } });
    }));

  it("what lands in the audit trail names the assistant, and the person's own changes don't", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const { owner } = a.people;
      const { id } = await connect(query, owner, "Claude");
      await query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ ai_connection: id, role: "authenticated" }),
      ]);
      await query("select app.write_audit($1, $2, 'Task archived', 'task', $3, null, null)", [a.id, owner.id, a.task]);
      await query("select set_config('request.jwt.claims', '', true)");
      await asked(query, owner, "public.ai_switch(false)");
      expect(
        await query(
          "select action, via, device from public.audit_log where entity_id = $1 and action in ('Task archived', 'AI access switched off') order by via",
          [a.id],
        ),
      ).toEqual([
        { action: "Task archived", via: "ai", device: "Claude" },
        { action: "AI access switched off", via: "screen", device: null },
      ]);
      const page = await asked<Row[]>(query, owner, "public.audit_list('all', null, 100)");
      expect(page.find((row) => row.what === "Task archived")).toMatchObject({ via: "ai", assistant: "Claude" });
      expect(page.find((row) => row.what === "AI access switched off")).toMatchObject({ assistant: null });
    }));

  it("nothing about its own switches, sign-ins or settings, even for the person it stands for", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const { id, key } = await connect(query, a.people.owner);
      expect(
        await as(query, null, () => refusal(query, "select public.ai_use($1, 'user_deactivate', '{}')", [key])),
      ).toBe("invalid: tool");
      const asAssistant = async (sql: string) => {
        await query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ ai_connection: id, role: "authenticated" }),
        ]);
        await actAs(query, "authenticated");
        const said = await refusal(query, `select public.${sql}`);
        await actAsOwner(query);
        await query("select set_config('request.jwt.claims', '', true)");
        return said;
      };
      for (const sql of [
        "ai_mine()",
        "ai_switch(true)",
        "ai_disconnect(null, true)",
        "ai_activity_page(true)",
        "ai_figures()",
        "ai_settings()",
      ])
        expect(await asAssistant(sql), sql).toBe(sql === "ai_settings()" ? undefined : "forbidden");
      // The whole list. Nothing in it deletes, sends, changes a setting or shows a picture, so think twice before one more.
      expect(
        (await query<{ all: string[] }>("select array_agg(name order by kind, name) as all from app.ai_tools"))[0]!.all,
      ).toEqual([
        ...["add_comment", "add_task", "change_task", "start_timer", "stop_timer"],
        ...["about_me", "list_alerts", "list_projects", "list_tasks", "list_timesheets", "my_work", "people_on_day"],
        ...["person_on_day", "read_project", "read_task", "run_report", "working_now"],
      ]);
    }));

  it("one that takes too long is written down too", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const { owner } = a.people;
      const { key } = await connect(query, owner);
      await query(`create or replace function app.ai_run(me uuid, tool text, asked jsonb) returns jsonb language plpgsql as
        'begin perform pg_sleep(9); return null; end'`);
      await query("set local statement_timeout = '300ms'");
      expect(await withTool(query, key, "list_projects")).toEqual({ failed: "57014" });
      expect((await activity(query, owner)).at(-1)).toMatchObject({ tool: "list_projects", result: "failed" });
    }));

  it("afterwards the database knows nobody any more", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const { key } = await connect(query, a.people.owner);
      await as(query, null, async () => {
        await call(query, "public.ai_use($1, 'about_me', '{}')", [key]);
        const [left] = await query(
          "select current_setting('request.jwt.claims', true)::jsonb ? 'ai_connection' as known",
        );
        expect(left).toEqual({ known: false });
      });
    }));
});

describe("AI Activity and the settings page", () => {
  it("people see their own, and the Super Admin sees everyone's", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const { owner, employee, manager, admin } = a.people;
      const mine = await connect(query, employee, "Claude");
      const theirs = await connect(query, manager, "Another AI");
      await withTool(query, mine.key, "read_task", { task: "P001-TSK-001" });
      await withTool(query, theirs.key, "working_now");
      type Page = { more: boolean; rows: Row[] };
      const own = await asked<Page>(query, employee, "public.ai_activity_page(false)");
      expect(own.rows.filter((row) => row.app === "Claude")).toMatchObject([
        {
          app: "Claude",
          tool: "read_task",
          kind: "viewed",
          about: "P001-TSK-001",
          result: "done",
          person: "employee Test",
        },
        { app: "Claude", tool: "connected", kind: "connection", result: "done" },
      ]);
      expect(own.rows.some((row) => row.app === "Another AI")).toBe(false);
      for (const person of [admin, manager, employee])
        expect(await refused(query, person, "public.ai_activity_page(true)")).toBe("forbidden");
      const all = await asked<Page>(query, owner, "public.ai_activity_page(true, 1, 'viewed')");
      expect(all.rows.filter((row) => row.app !== "Made-up AI").map((row) => [row.person, row.tool])).toEqual([
        ["manager Test", "working_now"],
        ["employee Test", "read_task"],
      ]);
      const one = await asked<Page>(query, owner, "public.ai_activity_page(true, 1, null, $1)", [theirs.id]);
      expect(one.rows.map((row) => row.tool)).toEqual(["working_now", "connected"]);
      // The tables themselves follow the same rule.
      const seen = async (person: Person) =>
        (
          await as(query, person.signIn, () =>
            query<{ who: string }>("select distinct person_id as who from public.ai_activity"),
          )
        ).map((row) => row.who);
      expect(await seen(employee)).toEqual([employee.id]);
      expect(await seen(admin)).toEqual([]);
      expect((await seen(owner)).sort()).toEqual([employee.id, manager.id].sort());
      expect(await asked(query, employee, "public.ai_mine()")).toMatchObject({
        is_on: true,
        connections: [{ id: mine.id, app: "Claude", actions: 1 }],
      });
    }));

  it("the list goes back day by day in the company's time zone, page by page", () =>
    start(async (query, a) => {
      const { owner } = a.people;
      await query("delete from public.ai_activity where entity_id = $1", [a.id]);
      await query(
        `insert into public.ai_activity (entity_id, person_id, app_name, tool, kind, result, created_at)
         select $1, $2, 'Claude', 'my_work', 'viewed', 'done', at::timestamptz
         from unnest(array['2026-12-20 23:59:59+05:30', '2026-12-21 00:00:00+05:30', '2026-12-21 23:59:59+05:30',
           '2026-12-22 00:00:00+05:30']) at`,
        [a.id, owner.id],
      );
      type Page = { more: boolean; rows: { at: string }[] };
      const count = async (from: string | null, to: string | null, page = 1, size = 50) => {
        const { more, rows } = await asked<Page>(
          query,
          owner,
          "public.ai_activity_page(true, $1, null, null, $2, $3, $4)",
          [page, from, to, size],
        );
        return [rows.length, more];
      };
      expect(await count("2026-12-21", "2026-12-21")).toEqual([2, false]);
      expect(await count("2026-12-22", null)).toEqual([1, false]);
      expect(await count(null, "2026-12-20")).toEqual([1, false]);
      expect(await count(null, null, 1, 3)).toEqual([3, true]);
      expect(await count(null, null, 2, 3)).toEqual([1, false]);
      expect(await refused(query, owner, "public.ai_activity_page(true, 1, 'other')")).toBe("invalid: kind");
      expect(await refused(query, owner, "public.ai_activity_page(true, 1, null, null, null, null, 5000)")).toBe(
        "invalid: per_page",
      );
    }));

  it("the figures count the last 30 days in the reader's own days: one's own, or everyone's for the Super Admin", () =>
    start(async (query, a, b) => {
      const { owner, manager, admin, employee, auditor } = a.people;
      await query("delete from public.ai_activity");
      type Figures = {
        viewed: number;
        changed: number;
        stopped: number;
        people: number;
        may_change: boolean;
        sees_others: boolean;
        last_used_at: string | null;
        days: { day: string; viewed: number; changed: number; stopped: number }[];
        tools: { tool: string; times: number }[];
      };
      const figures = (person: Person, everyone = false) =>
        asked<Figures>(query, person, "public.ai_figures($1)", [everyone]);
      const none = await figures(owner);
      expect(none).toMatchObject({ viewed: 0, changed: 0, stopped: 0, people: 0, last_used_at: null, tools: [] });
      expect(none.days).toHaveLength(30);

      const [first, last] = [none.days[0]!.day, none.days.at(-1)!.day];
      const add = (company: Customer, person: Person, at: string, tool: string, kind = "viewed", result = "done") =>
        query(
          `insert into public.ai_activity (entity_id, person_id, app_name, tool, kind, result, created_at)
           values ($1, $2, 'Claude', $3, $4, $5, $6::timestamptz)`,
          [company.id, person.id, tool, kind, result, at],
        );
      // The first day begins at midnight there. A second earlier is too old.
      await add(a, owner, `${first} 00:00:00+05:30`, "my_work");
      await query(
        `insert into public.ai_activity (entity_id, person_id, app_name, tool, kind, result, created_at)
         values ($1, $2, 'Claude', 'my_work', 'viewed', 'done', $3::timestamptz - interval '1 second')`,
        [a.id, owner.id, `${first} 00:00:00+05:30`],
      );
      await add(a, owner, `${last} 00:00:00+05:30`, "connected", "connection");
      await add(a, owner, `${last} 00:00:01+05:30`, "my_work");
      await add(a, owner, `${last} 00:00:02+05:30`, "add_task", "changed");
      await add(a, owner, `${last} 00:00:03+05:30`, "add_task", "changed", "refused");
      await add(a, manager, `${last} 00:00:04+05:30`, "working_now", "viewed", "failed");
      await add(b, b.people.owner, `${last} 00:00:05+05:30`, "working_now");

      const own = await figures(owner);
      expect(own).toMatchObject({ viewed: 2, changed: 1, stopped: 1, people: 1, may_change: true, sees_others: true });
      expect(own.days[0]).toEqual({ day: first, viewed: 1, changed: 0, stopped: 0 });
      expect(own.days.at(-1)).toEqual({ day: last, viewed: 1, changed: 1, stopped: 1 });
      expect(own.tools).toEqual([
        { tool: "add_task", times: 2 },
        { tool: "my_work", times: 2 },
      ]);
      expect(await figures(owner, true)).toMatchObject({ viewed: 2, changed: 1, stopped: 2, people: 2 });
      expect(await figures(manager)).toMatchObject({
        viewed: 0,
        stopped: 1,
        tools: [{ tool: "working_now", times: 1 }],
      });
      for (const person of [admin, manager, employee])
        expect(await refused(query, person, "public.ai_figures(true)")).toBe("forbidden");
      expect(await figures(auditor)).toMatchObject({ may_change: false, sees_others: true });
      expect(await figures(employee)).toMatchObject({ may_change: true, sees_others: false });

      // Somewhere else the same moments fall on other days: 00:00 in India is the day before in London.
      await query(
        "update public.locations set time_zone = 'Europe/London' where id = (select home_location_id from public.users where id = $1)",
        [manager.id],
      );
      const [away] = await query<{ day: string }>(
        `select ((created_at at time zone 'Europe/London')::date)::text as day from public.ai_activity where person_id = $1`,
        [manager.id],
      );
      const theirs = await figures(manager);
      expect(theirs.days.filter(({ stopped }) => stopped).map(({ day }) => day)).toEqual([away!.day]);
      expect(theirs.days).toHaveLength(30);
    }));

  it("a file of everyone's activity is for the Super Admin, and the audit trail has it", () =>
    start(async (query, a) => {
      const { owner, admin, employee } = a.people;
      for (const person of [admin, employee])
        expect(await refused(query, person, "public.ai_activity_download()")).toBe("forbidden");
      await asked(query, owner, "public.ai_activity_download()");
      expect(
        await query(
          "select actor_id from public.audit_log where entity_id = $1 and action = 'AI activity downloaded'",
          [a.id],
        ),
      ).toEqual([{ actor_id: owner.id }]);
    }));

  it("the menu knows whether the role has it, and a key that works says the company's words", () =>
    start(async (query, a) => {
      const { owner, employee } = a.people;
      const may = async (person: Person) =>
        (await asked<{ may_have_ai: boolean }>(query, person, "public.me()")).may_have_ai;
      await allowRole(query, a, employee, false);
      expect([await may(owner), await may(employee)]).toEqual([true, false]);
      await allowRole(query, a, employee);
      expect(await may(employee)).toBe(true);
      await allowed(query, a);
      const { key } = await connect(query, employee);
      expect(await withTool(query, key, null)).toEqual({
        words: [{ word: "area", singular: "Desk", plural: "Desks" }],
        modules: { monitoring: true, work: true },
      });
      expect(await withTool(query, `dda_${"0".repeat(64)}`, null)).toEqual({ ended: true });
      // Asking only that isn't a use of anything.
      expect((await activity(query, employee)).map(({ tool }) => tool)).toEqual(["connected"]);
    }));

  it("the settings page counts who is connected, and names them to the Super Admin only", () =>
    start(async (query, a) => {
      await allowed(query, a);
      const { owner, employee, manager, admin } = a.people;
      await connect(query, employee, "Claude");
      await connect(query, employee, "Another AI");
      await connect(query, manager);
      type Settings = { people: number; connections: Row[] | null };
      expect(await asked<Settings>(query, admin, "public.ai_settings()")).toMatchObject({
        people: 2,
        connections: null,
      });
      const all = await asked<Settings>(query, owner, "public.ai_settings()");
      expect(all.connections).toHaveLength(3);
      expect(all.connections).toContainEqual(
        expect.objectContaining({ person: "manager Test", role: "Manager", app: "Claude", actions: 0 }),
      );
      expect(await refused(query, employee, "public.ai_settings()")).toBe("forbidden");
    }));
});
