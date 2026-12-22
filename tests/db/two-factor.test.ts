import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, call, createPool, hash, refusal, signedIn, trial, type Query, type Row } from "./client";
import { createCustomer, createTwoCustomers, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => {
    const a = await createCustomer(query, "Customer A", "7302948156");
    await query("delete from public.two_factor_methods");
    await query("delete from public.backup_codes");
    await work(query, a);
  });

const sees = (query: Query, person: Person, session?: string) =>
  as(query, person.signIn, async () => (await query("select id from public.users")).length, session);

/** Signs a person in again, and answers with the sign-in's number and what DayDesk said. */
async function begin(query: Query, person: Person, options: { by?: string; computer?: string } = {}) {
  const signIn = await signedIn(query, person);
  const answer = await as(
    query,
    person.signIn,
    () => call(query, "public.session_start('Windows', 'Chrome', null, 'Kochi', $1)", [options.computer ?? null]),
    signIn,
    options.by,
  );
  const [row] = await query<{ id: string }>("select id from public.sessions where auth_session_id = $1", [signIn]);
  return { signIn, answer, id: row!.id };
}

const server = <T = Row>(query: Query, sql: string, values: unknown[]) =>
  asServer(query, () => call<T>(query, `public.${sql}`, values));
const secret = "v1.made.up";
const setUpApp = (query: Query, session: string) =>
  server(query, "two_factor_save($1, 'app', $2, 100, null)", [session, secret]);
const start = (query: Query, session: string) => server(query, "two_factor_app_start($1)", [session]);
const finish = (query: Query, session: string, step: number | null, computer: string | null = null) =>
  server<boolean>(query, "two_factor_app_finish($1, $2, $3)", [session, step, computer]);
const role = (query: Query, base: string, changes: string) =>
  query(`update public.roles set ${changes} where base = $1`, [base]);
const old = (query: Query, session: string) =>
  query("update public.sessions set second_step_at = now() - interval '6 minutes' where id = $1", [session]);

describe("a role with two-factor Mandatory", () => {
  it("opens nothing until the person has set it up", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      const session = await begin(query, manager);
      expect(session.answer).toEqual({ must_change_password: false, second_step: "set_up" });
      expect(await sees(query, manager, session.signIn)).toBe(0);
      expect(await as(query, manager.signIn, () => call(query, "public.me()"), session.signIn)).toBeNull();
      expect(await as(query, manager.signIn, () => call(query, "public.session_check()"), session.signIn)).toEqual({
        must_change_password: false,
        second_step: "set_up",
        locked: false,
      });
      expect(await setUpApp(query, session.id)).toEqual({ ok: true, backup_codes: false });
      expect(await sees(query, manager, session.signIn)).toBe(3);
      expect(
        await query("select action from public.audit_log where actor_id = $1 and action like 'Two-factor%'", [
          manager.id,
        ]),
      ).toEqual([{ action: "Two-factor set up" }]);
    });
  });

  it("closes every table to a session without the second step", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.sessions set second_step_at = null");
      for (const table of ["users", "sessions", "roles", "audit_log", "locations"])
        expect(await as(query, a.people.owner.signIn, () => query(`select id from public.${table}`)), table).toEqual(
          [],
        );
    });
  });

  it("asks for a code at the next sign-in", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      await setUpApp(query, (await begin(query, manager)).id);
      const session = await begin(query, manager);
      expect(session.answer).toMatchObject({ second_step: "code" });
      expect(await sees(query, manager, session.signIn)).toBe(0);
      expect(await start(query, session.id)).toEqual({
        secret,
        user_id: manager.id,
        tries_left: 2,
        wait_seconds: 0,
      });
      expect(await finish(query, session.id, 101)).toBe(true);
      expect(await sees(query, manager, session.signIn)).toBe(3);
    });
  });

  it("lets people go on until the day it starts, and says which day", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      await role(query, "manager", "two_factor_from = now() + interval '3 days'");
      const session = await begin(query, manager);
      expect(session.answer).toMatchObject({ second_step: null });
      const me = await as(query, manager.signIn, () => call(query, "public.me()"), session.signIn);
      expect(me).toMatchObject({ two_factor_by: expect.stringMatching(/^\d{4}-/) });
      await setUpApp(query, session.id);
      const again = await as(query, manager.signIn, () => call(query, "public.me()"), session.signIn);
      expect(again).toMatchObject({ two_factor_by: null });
      expect((await begin(query, manager)).answer).toMatchObject({ second_step: "code" });
    });
  });

  it("asks for the old way once, and then to set up, when the role no longer allows the person's way", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      const first = await begin(query, manager);
      await setUpApp(query, first.id);
      await role(query, "manager", "two_factor_app = false");
      const owes = async (session: { signIn: string }) =>
        (
          await as(
            query,
            manager.signIn,
            () => call<{ second_step: string | null }>(query, "public.session_check()"),
            session.signIn,
          )
        ).second_step;
      expect(await owes(first), "the code was just now").toBe("set_up");
      await old(query, first.id);
      expect(await owes(first)).toBe("code");

      // A password alone must not be enough to choose a new second step.
      const next = await begin(query, manager);
      expect(next.answer).toMatchObject({ second_step: "code" });
      await server(query, "two_factor_send($1, $2)", [next.id, hash("111222")]);
      expect(
        await asServer(query, () =>
          refusal(query, `select public.two_factor_save('${next.id}', 'email', null, null, '${hash("111222")}')`),
        ),
      ).toBe("second_step_needed");
      expect(await finish(query, next.id, 101)).toBe(true);
      expect(await owes(next)).toBe("set_up");
      await server(query, "two_factor_send($1, $2)", [next.id, hash("333444")]);
      expect(await server(query, "two_factor_save($1, 'email', null, null, $2)", [next.id, hash("333444")])).toEqual({
        ok: true,
        backup_codes: false,
      });
      expect(await owes(next)).toBeNull();
    });
  });
});

describe("a role with two-factor Optional or Off", () => {
  it("asks only those who set it up, and nobody when it is off", async () => {
    await withCustomer(async (query, a) => {
      const { employee } = a.people;
      await role(query, "employee", "two_factor = 'optional'");
      const first = await begin(query, employee);
      expect(first.answer).toMatchObject({ second_step: null });
      await setUpApp(query, first.id);
      expect((await begin(query, employee)).answer).toMatchObject({ second_step: "code" });
      await role(query, "employee", "two_factor = 'off'");
      expect((await begin(query, employee)).answer).toMatchObject({ second_step: null });
      const session = await begin(query, employee);
      expect(
        await asServer(query, () =>
          refusal(query, "select public.two_factor_save($1, 'app', $2, 100, null)", [session.id, secret]),
        ),
      ).toBe("forbidden");
    });
  });

  it("lets a person switch it off when the role says so, after a fresh code", async () => {
    await withCustomer(async (query, a) => {
      const { employee } = a.people;
      await role(query, "employee", "two_factor = 'optional'");
      const session = await begin(query, employee);
      await setUpApp(query, session.id);
      const off = () => as(query, employee.signIn, () => call(query, "public.two_factor_off()"), session.signIn);
      expect(await off()).toBe("forbidden");
      await role(query, "employee", "two_factor_may_turn_off = true");
      await old(query, session.id);
      expect(await off()).toBe("second_step_needed");
      await query("update public.sessions set second_step_at = now() where id = $1", [session.id]);
      expect(await off()).toBeNull();
      expect((await begin(query, employee)).answer).toMatchObject({ second_step: null });
      expect(await query("select id from public.two_factor_methods where user_id = $1", [employee.id])).toEqual([]);
    });
  });
});

describe("a code from the authenticator app", () => {
  it("works once", async () => {
    await withCustomer(async (query, a) => {
      await setUpApp(query, (await begin(query, a.people.manager)).id);
      const session = await begin(query, a.people.manager);
      expect(await finish(query, session.id, 100), "the one from setting up").toBe(false);
      expect(await finish(query, session.id, 101)).toBe(true);
      expect(await finish(query, (await begin(query, a.people.manager)).id, 101)).toBe(false);
    });
  });

  it("can be wrong 3 times, on all devices together, and then has to wait", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      await setUpApp(query, (await begin(query, manager)).id);
      const [first, second] = [await begin(query, manager), await begin(query, manager)];
      expect(await start(query, first.id)).toMatchObject({ tries_left: 2 });
      await finish(query, first.id, null);
      expect(await start(query, second.id)).toMatchObject({ tries_left: 1 });
      expect(await start(query, first.id)).toMatchObject({ tries_left: 0 });
      const fourth = (await start(query, second.id)) as { secret: string | null; wait_seconds: number };
      expect(fourth.secret).toBeNull();
      expect(fourth.wait_seconds).toBeGreaterThan(890);
      expect(
        await query("select detail from public.audit_log where action = 'Two-factor code wrong' and entity_id = $1", [
          a.id,
        ]),
      ).toHaveLength(1);
    });
  });

  it("the secret never leaves the server", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      const session = await begin(query, manager);
      await setUpApp(query, session.id);
      const read = (sql: string) => as(query, manager.signIn, () => refusal(query, sql), session.signIn);
      expect(await read("select secret from public.two_factor_methods")).toContain("permission denied");
      expect(await read(`select public.two_factor_app_start('${session.id}')`)).toContain("permission denied");
      expect(
        await as(query, manager.signIn, () => query("select kind from public.two_factor_methods"), session.signIn),
      ).toEqual([{ kind: "app" }]);
    });
  });
});

describe("a code by email", () => {
  const send = (query: Query, session: string, code: string) =>
    server(query, "two_factor_send($1, $2)", [session, hash(code)]);
  const use = (query: Query, session: string, code: string, computer: string | null = null) =>
    server(query, "two_factor_code_use($1, $2, $3)", [session, hash(code), computer]);
  const setUp = (query: Query, session: string, code: string) =>
    server(query, "two_factor_save($1, 'email', null, null, $2)", [session, hash(code)]);

  it("sets two-factor up, and works once at each sign-in", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      const first = await begin(query, manager);
      expect(await send(query, first.id, "111222")).toEqual({
        email: "manager.7302948156@example.com",
        first_name: "manager",
      });
      expect(await setUp(query, first.id, "999999")).toEqual({ ok: false, tries_left: 2, wait_seconds: 0 });
      expect(await query("select hits from app.limits where key = 'wrong second steps:' || $1", [manager.id])).toEqual([
        { hits: 1 },
      ]);
      expect(await setUp(query, first.id, "111222")).toEqual({ ok: true, backup_codes: false });
      const second = await begin(query, manager);
      await send(query, second.id, "333444");
      expect(await use(query, second.id, "000000")).toEqual({ ok: false, tries_left: 2, wait_seconds: 0 });
      expect(await use(query, second.id, "333444")).toEqual({ ok: true });
      expect(await sees(query, manager, second.signIn)).toBe(3);
      expect(await use(query, (await begin(query, manager)).id, "333444")).toMatchObject({ ok: false });
    });
  });

  it("never follows a sign-in by emailed code: one mailbox would then be enough", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      const session = await begin(query, manager, { by: "otp" });
      expect(await send(query, session.id, "111222")).toBeNull();
      // Not even with a code that another sign-in of theirs asked for.
      await send(query, (await begin(query, manager)).id, "111222");
      expect(await setUp(query, session.id, "111222")).toMatchObject({ ok: false });
      expect(await setUpApp(query, session.id)).toMatchObject({ ok: true });
    });
  });

  it("doesn't stand in for the authenticator app", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      await setUpApp(query, (await begin(query, manager)).id);
      const session = await begin(query, manager);
      expect(await send(query, session.id, "111222")).toBeNull();
      await query(
        `insert into public.sign_in_codes (entity_id, user_id, purpose, code_hash)
         values ($1, $2, 'two_factor', $3)`,
        [a.id, manager.id, hash("111222")],
      );
      expect(await use(query, session.id, "111222")).toMatchObject({ ok: false });
      await expect(setUp(query, session.id, "111222")).rejects.toThrow("second_step_needed");
    });
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      await setUpApp(query, (await begin(query, manager)).id);
      const session = await begin(query, manager);
      await use(query, session.id, "111222");
      expect(await sees(query, manager, session.signIn)).toBe(0);
    });
  });

  it("ends the way back in by email: such a person asks an Admin for a new password", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      const ask = (purpose: string) =>
        server(query, "code_request($1, $2, $3, null)", ["manager.7302948156", purpose, hash("1")]);
      await query("update public.user_logins set password_set_by = 'user'");
      expect(await ask("reset"), "before it is set up").not.toBeNull();
      expect(await ask("sign_in"), "to set the app up next").not.toBeNull();
      await role(query, "manager", "two_factor_app = false");
      expect(await ask("sign_in"), "only emailed codes are allowed").toBeNull();
      await role(query, "manager", "two_factor_app = true");
      const first = await begin(query, manager);
      await send(query, first.id, "111222");
      await setUp(query, first.id, "111222");
      await query("delete from app.limits");
      expect(await ask("reset")).toBeNull();
      expect(await ask("sign_in")).toBeNull();
      await query("update public.sessions set second_step_at = now()");
      await setUpApp(query, first.id);
      expect(await ask("reset"), "with the app as the second step").not.toBeNull();
    });
  });

  it("is skipped on preview links, which have no server key and open the demo company only", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      const session = await begin(query, manager);
      const skip = () =>
        as(query, manager.signIn, () => refusal(query, "select public.second_step_skip()"), session.signIn);
      expect(await skip()).toBe("forbidden");
      await query("alter table public.entities disable trigger guard");
      await query("update public.entities set is_demo = true where id = $1", [a.id]);
      expect(await skip()).toBeUndefined();
      expect(await sees(query, manager, session.signIn)).toBe(3);
      const mine = await as(query, manager.signIn, () => call(query, "public.my_two_factor()"), session.signIn);
      expect(mine, "it isn't a real code").toMatchObject({ second_step: null, fresh: false, method: null });
      expect(await sees(query, manager, (await begin(query, manager)).signIn), "another sign-in").toBe(0);
    });
  });
});

describe("changing the second step", () => {
  it("needs a code from the last 5 minutes, and replaces the old one", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      const session = await begin(query, manager);
      await setUpApp(query, session.id);
      const change = () =>
        asServer(query, () =>
          refusal(query, "select public.two_factor_save($1, 'app', 'v1.new', 200, null)", [session.id]),
        );
      await old(query, session.id);
      expect(await change()).toBe("second_step_needed");
      // The same person's sign-in that hasn't passed the second step at all.
      const other = await begin(query, manager);
      expect(
        await asServer(query, () =>
          refusal(query, "select public.two_factor_save($1, 'app', 'v1.new', 200, null)", [other.id]),
        ),
      ).toBe("second_step_needed");
      await query("update public.sessions set second_step_at = now() where id = $1", [session.id]);
      expect(await change()).toBeUndefined();
      expect(await query("select secret from public.two_factor_methods where user_id = $1", [manager.id])).toEqual([
        { secret: "v1.new" },
      ]);
    });
  });
});

describe("a backup code", () => {
  const codes = Array.from({ length: 10 }, (_, i) => hash(`code ${i}`));
  const save = (query: Query, session: string, hashes = codes) =>
    asServer(query, () => refusal(query, "select public.backup_codes_save($1, $2)", [session, hashes]));
  const use = (query: Query, session: string, code: string) =>
    server(query, "backup_code_use($1, $2)", [session, hash(code)]);

  it("works once, and the owner of the account is told", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const first = await begin(query, owner);
      expect(await setUpApp(query, first.id)).toEqual({ ok: true, backup_codes: true });
      expect(await save(query, first.id)).toBeUndefined();
      const second = await begin(query, owner);
      expect(await use(query, second.id, "code 3")).toEqual({
        ok: true,
        left: 9,
        email: "owner.7302948156@example.com",
        first_name: "owner",
      });
      expect(await sees(query, owner, second.signIn)).toBe(7);
      const third = await begin(query, owner);
      expect(await use(query, third.id, "code 3")).toEqual({ ok: false, tries_left: 2, wait_seconds: 0 });
      expect(await sees(query, owner, third.signIn)).toBe(0);
      expect(
        await query("select action from public.audit_log where action = 'Backup code used' and entity_id = $1", [a.id]),
      ).toHaveLength(1);
    });
  });

  it("shares its 3 tries with the authenticator app", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const first = await begin(query, owner);
      await setUpApp(query, first.id);
      await save(query, first.id);
      const session = await begin(query, owner);
      for (let i = 0; i < 3; i++) await start(query, session.id);
      expect(await use(query, session.id, "code 1")).toMatchObject({ ok: false, tries_left: 0 });
    });
  });

  it("is for Super Admins only, and a new set cancels the old one", async () => {
    await withCustomer(async (query, a) => {
      const manager = await begin(query, a.people.manager);
      await setUpApp(query, manager.id);
      expect(await save(query, manager.id)).toBe("forbidden");
      const owner = await begin(query, a.people.owner);
      expect(await save(query, owner.id), "before two-factor is set up").toBe("second_step_needed");
      await setUpApp(query, owner.id);
      expect(await save(query, owner.id, codes.slice(1))).toBe("invalid");
      await save(query, owner.id);
      await save(query, owner.id, codes.map(hash));
      expect(await use(query, (await begin(query, a.people.owner)).id, "code 1")).toMatchObject({ ok: false });
      await old(query, owner.id);
      expect(await save(query, owner.id)).toBe("second_step_needed");
    });
  });
});

describe("the person's own two-factor page", () => {
  const mine = (query: Query, person: Person, session: string) =>
    as(query, person.signIn, () => call(query, "public.my_two_factor()"), session);

  it("says what they may do, also before the second step is done", async () => {
    await withCustomer(async (query, a) => {
      const { manager, owner } = a.people;
      await role(query, "manager", "remember_days = 7");
      const session = await begin(query, manager);
      expect(await mine(query, manager, session.signIn)).toEqual({
        session: session.id,
        user_id: manager.id,
        may_set_up: true,
        second_step: "set_up",
        first_step: "password",
        choice: "mandatory",
        app: true,
        email: true,
        method: null,
        may_turn_off: false,
        remember_days: 7,
        fresh: false,
        backup_codes: null,
        username: "manager.7302948156",
        address: "manager.7302948156@example.com",
      });
      await setUpApp(query, session.id);
      expect(await mine(query, manager, session.signIn)).toMatchObject({
        second_step: null,
        method: "app",
        fresh: true,
      });
      await old(query, session.id);
      expect(await mine(query, manager, session.signIn)).toMatchObject({ fresh: false });
      expect(await mine(query, owner, (await begin(query, owner)).signIn)).toMatchObject({ backup_codes: 0 });
      await role(query, "manager", "two_factor = 'off'");
      expect(await mine(query, manager, session.signIn)).toMatchObject({ may_set_up: false });
    });
  });
});

describe("20 wrong second steps in a day", () => {
  it("end the guessing until the next day, with every way together", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      await setUpApp(query, (await begin(query, manager)).id);
      const session = await begin(query, manager);
      for (let i = 0; i < 20; i++) {
        await finish(query, session.id, null);
      }
      const answer = (await start(query, session.id)) as { secret: string | null; wait_seconds: number };
      expect(answer.secret).toBeNull();
      expect(answer.wait_seconds).toBeGreaterThan(80_000);
    });
  });
});

describe("a remembered computer", () => {
  const token = "a made-up computer";
  const remember = async (query: Query, person: Person) => {
    await setUpApp(query, (await begin(query, person)).id);
    const session = await begin(query, person);
    await finish(query, session.id, 101, hash(token));
    return session;
  };
  const next = async (query: Query, person: Person) =>
    (await begin(query, person, { computer: token })).answer.second_step;

  it("skips the code for as many days as the role says", async () => {
    await withCustomer(async (query, a) => {
      const { manager, lead } = a.people;
      await role(query, "manager", "remember_days = 7");
      await remember(query, manager);
      expect(await next(query, manager)).toBeNull();
      expect((await begin(query, manager, { computer: "another" })).answer.second_step).toBe("code");
      await setUpApp(query, (await begin(query, lead)).id);
      expect(await next(query, lead), "someone else on the same computer").toBe("code");
      await query("update public.remembered_computers set expires_at = now()");
      expect(await next(query, manager)).toBe("code");
    });
  });

  it("isn't remembered when the role says 0 days", async () => {
    await withCustomer(async (query, a) => {
      await role(query, "manager", "remember_days = 0");
      await remember(query, a.people.manager);
      expect(await next(query, a.people.manager)).toBe("code");
      await role(query, "manager", "remember_days = 7");
      await remember(query, a.people.lead);
      await role(query, "manager", "remember_days = 0");
      expect(await next(query, a.people.lead), "after the role changed").toBe("code");
    });
  });

  it("is forgotten when the device is signed out, the password changes or two-factor is set up again", async () => {
    await withCustomer(async (query, a) => {
      const { manager } = a.people;
      await role(query, "manager", "remember_days = 7");
      const left = async () =>
        (await query("select id from public.remembered_computers where user_id = $1", [manager.id])).length;
      await remember(query, manager);
      const here = await begin(query, manager);
      await finish(query, here.id, 102);
      await as(query, manager.signIn, () => query("select public.sessions_end_mine()"), here.signIn);
      expect(await left()).toBe(0);
      await query("delete from public.two_factor_methods where user_id = $1", [manager.id]);
      const session = await remember(query, manager);
      expect(await left()).toBe(1);
      await query("update public.user_logins set new_password_until = now() + interval '1 minute'");
      await query("update auth.users set encrypted_password = 'new' where id = $1", [manager.signIn]);
      expect(await left()).toBe(0);
      expect(await sees(query, manager, session.signIn)).toBe(0);
    });
  });
});

describe("a Super Admin", () => {
  it("starts with the authenticator app only, so that a forgotten password can be reset by email", async () => {
    await withCustomer(async (query, a) => {
      expect(
        await query("select two_factor_app as app, two_factor_email as email from public.roles where id = $1", [
          (await query("select role_id from public.users where id = $1", [a.people.owner.id]))[0]!.role_id,
        ]),
      ).toEqual([{ app: true, email: false }]);
      const [demo] = await query(
        "select bool_or(r.two_factor_email) as email from public.roles r where r.base = 'super_admin'",
      );
      expect(demo, "the customers that were there before too").toEqual({ email: false });
    });
  });

  it("is told while no backup code is left", async () => {
    await withCustomer(async (query, a) => {
      const { owner, admin } = a.people;
      const session = await begin(query, owner);
      const told = async (person: Person, signIn?: string) =>
        (await as(query, person.signIn, () => call<{ no_backup_codes: boolean }>(query, "public.me()"), signIn))
          .no_backup_codes;
      expect(await setUpApp(query, session.id)).toEqual({ ok: true, backup_codes: true });
      expect(await told(owner, session.signIn)).toBe(true);
      const codes = Array.from({ length: 10 }, (_, i) => hash(`code ${i}`));
      await server(query, "backup_codes_save($1, $2)", [session.id, codes]);
      expect(await told(owner, session.signIn)).toBe(false);
      await query("update public.backup_codes set used_at = now() where user_id = $1", [owner.id]);
      expect(await told(owner, session.signIn)).toBe(true);
      await setUpApp(query, (await begin(query, admin)).id);
      expect(await told(admin)).toBe(false);
    });
  });
});

describe("the two-factor choices of a role", () => {
  const save = (
    query: Query,
    person: Person,
    base: string,
    choices: Partial<Record<string, unknown>> = {},
    session?: string,
  ) =>
    as(
      query,
      person.signIn,
      async () => {
        const [found] = await query<{ id: string }>("select id from public.roles where base = $1", [base]);
        const all = { choice: "mandatory", app: true, email: true, days: 0, may_turn_off: false, grace: 7, ...choices };
        return call<string | null>(query, "public.role_two_factor_save($1, $2, $3, $4, $5, $6, $7)", [
          found?.id ?? a_role_nobody_has,
          ...Object.values(all),
        ]);
      },
      session,
    );
  const a_role_nobody_has = "00000000-0000-4000-8000-000000000000";
  const twoFactor = async (query: Query, a: Customer, base: string) =>
    (
      await query(
        "select two_factor, two_factor_from > now() as later, remember_days from public.roles where base = $1 and entity_id = $2",
        [base, a.id],
      )
    )[0];

  it("start later when they become Mandatory, and are written in the audit trail", async () => {
    await withCustomer(async (query, a) => {
      await setUpApp(
        query,
        (await query<{ id: string }>("select id from public.sessions where user_id = $1", [a.people.admin.id]))[0]!.id,
      );
      expect(await save(query, a.people.admin, "employee", { days: 14 })).toBeNull();
      expect(await twoFactor(query, a, "employee")).toEqual({
        two_factor: "mandatory",
        later: true,
        remember_days: 14,
      });
      expect(await save(query, a.people.admin, "view_only", { grace: 0 })).toBeNull();
      expect(await twoFactor(query, a, "view_only")).toMatchObject({ later: false });
      const [row] = await query(
        "select before_after from public.audit_log where action = 'Two-factor of a role changed' and entity_id = $1",
        [a.id],
      );
      expect(row).toMatchObject({
        before_after: { before: { two_factor: "off" }, after: { two_factor: "mandatory" } },
      });
    });
  });

  it("can't be made weaker without a code from the last 5 minutes", async () => {
    await withCustomer(async (query, a) => {
      const { admin } = a.people;
      const session = await begin(query, admin);
      await setUpApp(query, session.id);
      const weaker = [
        { choice: "optional" },
        { choice: "off" },
        { app: false },
        { email: false },
        { days: 8 },
        { may_turn_off: true },
      ];
      await role(query, "manager", "remember_days = 7");
      await old(query, session.id);
      for (const choices of weaker)
        expect(
          await save(query, admin, "manager", { days: 7, ...choices }, session.signIn),
          JSON.stringify(choices),
        ).toBe("second_step_needed");
      expect(await save(query, admin, "manager", { days: 6 }, session.signIn), "stronger").toBeNull();
      await query("update public.sessions set second_step_at = now() where id = $1", [session.id]);
      expect(await save(query, admin, "manager", { choice: "off" }, session.signIn)).toBeNull();
    });
  });

  it("can't lock out the person who saves them", async () => {
    await withCustomer(async (query, a) => {
      await role(query, "admin", "two_factor = 'off'");
      expect(await save(query, a.people.admin, "admin")).toBe("set_up_first");
      await query("update public.sessions set second_step_at = null where user_id = $1", [a.people.admin.id]);
      // Without a second step of their own they couldn't enter the fresh code that this needs.
      expect(await save(query, a.people.admin, "manager", { choice: "off" })).toBe("set_up_first");
    });
  });

  it("are for those who may change roles, and those of Super Admin for a Super Admin only", async () => {
    await withCustomer(async (query, a) => {
      expect(
        await as(query, a.people.manager.signIn, () =>
          refusal(query, "select public.role_two_factor_save(gen_random_uuid(), 'off', true, true, 0, false, 0)"),
        ),
      ).toBe("forbidden");
      const wrong = (choices: Partial<Record<string, unknown>>, base = "employee") =>
        save(query, a.people.owner, base, choices);
      await expect(wrong({ choice: "optional" }, "super_admin")).rejects.toThrow("invalid");
    });
    await withCustomer(async (query, a) => {
      const session = await begin(query, a.people.admin);
      await setUpApp(query, session.id);
      await expect(save(query, a.people.admin, "super_admin", {}, session.signIn)).rejects.toThrow("forbidden");
    });
    await withCustomer(async (query, a) => {
      const session = await begin(query, a.people.owner);
      await setUpApp(query, session.id);
      expect(await save(query, a.people.owner, "super_admin", { days: 1 }, session.signIn)).toBeNull();
    });
    for (const choices of [{ days: 31 }, { app: false, email: false }, { choice: "sometimes" }, { grace: 15 }])
      await withCustomer(async (query, a) => {
        await expect(save(query, a.people.owner, "employee", choices), JSON.stringify(choices)).rejects.toThrow(
          "invalid",
        );
      });
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      const [other] = await query("select id from public.roles where entity_id = $1 and base = 'employee'", [b.id]);
      expect(
        await as(query, a.people.owner.signIn, () =>
          refusal(query, "select public.role_two_factor_save($1, 'off', true, true, 0, false, 0)", [other!.id]),
        ),
      ).toBe("not_found");
    });
  });

  it("say how many people have set it up, and which roles hold a sensitive right", async () => {
    await withCustomer(async (query, a) => {
      await setUpApp(query, (await begin(query, a.people.manager)).id);
      await query(
        "insert into public.role_permissions (entity_id, role_id, permission) select entity_id, id, 'screenshots.view' from public.roles where base = 'manager' and entity_id = $1",
        [a.id],
      );
      const counts = (person: Person) =>
        as(query, person.signIn, () =>
          query(
            "select r.base, c.* from public.role_two_factor_counts() c join public.roles r on r.id = c.role_id order by r.base",
          ),
        );
      const rows = await counts(a.people.admin);
      expect(rows.map(({ base, people, set_up, sensitive }) => [base, people, set_up, sensitive])).toEqual([
        ["admin", 1, 0, false],
        ["employee", 2, 0, false],
        ["manager", 2, 1, true],
        ["super_admin", 1, 0, true],
        ["view_only", 1, 0, false],
      ]);
      expect(await counts(a.people.manager)).toEqual([]);
    });
  });
});
