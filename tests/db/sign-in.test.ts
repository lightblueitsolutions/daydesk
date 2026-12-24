import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, call, createPool, hash, refusal, signedIn, trial, type Query } from "./client";
import { createCustomer, createTwoCustomers, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

type Start = {
  address: string | null;
  tries_left: number;
  wait_seconds: number;
  person?: string;
  owners?: { email: string; first_name: string }[];
};
const start = (query: Query, name: string, ip = "192.0.2.1") =>
  asServer(query, () => call<Start>(query, "public.sign_in_start($1, $2)", [name, ip]));

const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => work(query, await createCustomer(query, "Customer A", "7302948156")));

const sees = (query: Query, person: Person, session?: string) =>
  as(query, person.signIn, async () => (await query("select id from public.users")).length, session);

describe("signing in", () => {
  it("finds a person by username or email, in any letter case, and counts down to a 15-minute wait", async () => {
    await withCustomer(async (query) => {
      expect(await start(query, "Employee.7302948156")).toMatchObject({
        address: "employee.7302948156@sign-in.example",
        tries_left: 2,
        wait_seconds: 0,
      });
      expect(await start(query, "Employee.7302948156")).toMatchObject({ tries_left: 1 });
      const third = await start(query, "employee.7302948156");
      expect(third).toMatchObject({ tries_left: 0, wait_seconds: 0, person: "employee Test" });
      expect(third.owners).toEqual([{ email: "owner.7302948156@example.com", first_name: "owner" }]);
      const fourth = await start(query, "employee.7302948156");
      expect(fourth.address).toBeNull();
      expect(fourth.owners).toBeUndefined();
      expect(fourth.wait_seconds).toBeGreaterThan(890);
      expect(fourth.wait_seconds).toBeLessThanOrEqual(900);
    });
  });

  it("counts the username and the email address together, without saying that they are one person's", async () => {
    await withCustomer(async (query) => {
      expect(await start(query, "employee.7302948156")).toMatchObject({ tries_left: 2 });
      expect(await start(query, " EMPLOYEE.7302948156@Example.com ")).toMatchObject({
        address: "employee.7302948156@sign-in.example",
        tries_left: 2,
      });
      const third = await start(query, "employee.7302948156");
      expect(third.tries_left).toBe(0);
      expect(third.owners).toHaveLength(1);
      expect((await start(query, "employee.7302948156@example.com")).wait_seconds).toBeGreaterThan(890);
    });
  });

  it("answers the same for a name that nobody has", async () => {
    await withCustomer(async (query) => {
      const answers = [];
      for (let i = 0; i < 4; i++) answers.push(await start(query, "nobody.at.all"));
      expect(answers.map((answer) => answer.tries_left)).toEqual([2, 1, 0, 0]);
      expect(answers.map((answer) => answer.address)).toEqual([null, null, null, null]);
      expect(answers[3]!.wait_seconds).toBeGreaterThan(890);
      expect(answers[2]!.owners).toBeUndefined();
    });
  });

  it("starts counting again after 10 quiet minutes, and after the wait", async () => {
    await withCustomer(async (query) => {
      await start(query, "employee.7302948156");
      await start(query, "employee.7302948156");
      await query("update app.limits set started_at = started_at - interval '10 minutes'");
      expect(await start(query, "employee.7302948156")).toMatchObject({ tries_left: 2 });
      await start(query, "employee.7302948156");
      await start(query, "employee.7302948156");
      await query("update app.limits set locked_until = now() where locked_until is not null");
      expect(await start(query, "employee.7302948156")).toMatchObject({ tries_left: 2, wait_seconds: 0 });
    });
  });

  it("stops one address that tries many names", async () => {
    await withCustomer(async (query) => {
      for (let i = 0; i < 100; i++) await start(query, `name${i}`, "192.0.2.9");
      expect((await start(query, "employee.7302948156", "192.0.2.9")).wait_seconds).toBeGreaterThan(0);
      expect((await start(query, "employee.7302948156", "192.0.2.10")).wait_seconds).toBe(0);
    });
  });

  it("doesn't know people who can't sign in", async () => {
    await withCustomer(async (query, a) => {
      for (const status of ["invited", "suspended", "deactivated"]) {
        await query("update public.users set status = $1 where id = $2", [status, a.people.lead.id]);
        await query("delete from app.limits");
        expect((await start(query, "lead.7302948156")).address, status).toBeNull();
      }
    });
  });

  it("without the server key, as on a preview link, it knows only Demo Exports' people and names no owner", async () => {
    await withCustomer(async (query) => {
      const visitor = (name: string) =>
        as(query, null, () => call<Start>(query, "public.sign_in_start($1, null)", [name]));
      expect((await visitor("employee.7302948156")).address).toBeNull();
      expect((await start(query, "employee.7302948156")).tries_left, "a visitor's tries count apart").toBe(2);
      const [signIn] = await query<{ id: string }>(
        "insert into auth.users (id, email) values (gen_random_uuid(), 'meera@sign-in.example') returning id",
      );
      await query("update public.user_logins set auth_user_id = $1 where username = 'meera.p'", [signIn!.id]);
      for (let i = 0; i < 3; i++) {
        const answer = await visitor("meera.p");
        expect(answer.address).toBe("meera@sign-in.example");
        expect(answer.owners).toBeUndefined();
        expect(answer.person).toBeUndefined();
      }
    });
  });
});

describe("a session", () => {
  const begin = (query: Query, person: Person, session: string) =>
    as(
      query,
      person.signIn,
      () => call(query, "public.session_start($1, $2, $3)", ["Windows", "Chrome", "192.0.2.1"]),
      session,
    );

  it("is needed for everything: a sign-in token alone opens nothing", async () => {
    await withCustomer(async (query, a) => {
      const session = await signedIn(query, a.people.owner);
      expect(await sees(query, a.people.owner, session)).toBe(0);
      expect(await begin(query, a.people.owner, session)).toEqual({ must_change_password: false, second_step: "code" });
      expect(await sees(query, a.people.owner, session)).toBe(0);
      await query("update public.sessions set second_step_at = now() where auth_session_id = $1", [session]);
      expect(await sees(query, a.people.owner, session)).toBe(7);
      const [row] = await query(
        "select device, browser, host(ip) as ip from public.sessions where auth_session_id = $1",
        [session],
      );
      expect(row).toEqual({ device: "Windows", browser: "Chrome", ip: "192.0.2.1" });
    });
  });

  it("clears the count of wrong passwords", async () => {
    await withCustomer(async (query, a) => {
      for (let i = 0; i < 3; i++) await start(query, "employee.7302948156");
      await begin(query, a.people.employee, await signedIn(query, a.people.employee));
      expect(await start(query, "employee.7302948156")).toMatchObject({ tries_left: 2, wait_seconds: 0 });
    });
  });

  it("ends when the person signs out, on that device only, and can't be started again", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const session = await signedIn(query, owner);
      await begin(query, owner, session);
      await as(query, owner.signIn, () => query("select public.session_end()"), session);
      expect(await sees(query, owner, session)).toBe(0);
      expect(await sees(query, owner)).toBe(7);
      expect(
        await as(query, owner.signIn, () => refusal(query, "select public.session_start('', '', null)"), session),
      ).toBe("expired");
      expect(await sees(query, owner, session)).toBe(0);
    });
  });

  it("can't be started from a sign-in that the sign-in service has ended, or that is another person's", async () => {
    await withCustomer(async (query, a) => {
      const { owner, employee } = a.people;
      const begun = (session: string) =>
        as(query, owner.signIn, () => refusal(query, "select public.session_start('', '', null)"), session);
      const session = await signedIn(query, owner);
      await query("delete from auth.sessions where id = $1", [session]);
      expect(await begun(session)).toBe("expired");
      expect(await begun(await signedIn(query, employee))).toBe("expired");
    });
  });

  it("belongs to one person: another person's session number opens nothing", async () => {
    await withCustomer(async (query, a) => {
      expect(await sees(query, a.people.employee, a.people.owner.signIn)).toBe(0);
    });
  });

  it("ends after 7 days without use", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.sessions set last_active_at = now() - interval '7 days'");
      expect(await sees(query, a.people.owner)).toBe(0);
    });
  });

  it("isn't given to someone who has left", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.lead.id]);
      expect(
        await as(
          query,
          a.people.lead.signIn,
          () => refusal(query, "select public.session_start('', '', null)"),
          randomUUID(),
        ),
      ).toBe("forbidden");
    });
  });

  it("counts as used when the person moves between pages, which only asks who they are", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.sessions set last_active_at = now() - interval '2 hours'");
      await as(query, a.people.employee.signIn, () => query("select public.me()"));
      expect(
        await query("select id from public.sessions where last_active_at = now() and user_id = $1", [
          a.people.employee.id,
        ]),
      ).toHaveLength(1);
    });
  });

  it("notes when it was last used, at most once a minute", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const check = () => as(query, owner.signIn, () => call(query, "public.session_check()", []));
      const last = async () =>
        (
          await query<{ old: boolean }>(
            "select last_active_at < now() - interval '30 seconds' as old from public.sessions where user_id = $1",
            [owner.id],
          )
        )[0]!.old;
      await query("update public.sessions set last_active_at = now() - interval '40 seconds'");
      expect(await check()).toEqual({ must_change_password: false, second_step: null, locked: false });
      expect(await last()).toBe(true);
      await query("update public.sessions set last_active_at = now() - interval '61 seconds'");
      await check();
      expect(await last()).toBe(false);
      await query("update public.sessions set ended_at = now()");
      expect(await check()).toBeNull();
    });
  });

  it("shows only to the person it belongs to, and to a Super Admin", async () => {
    await withCustomer(async (query, a) => {
      const count = (person: Person) =>
        as(query, person.signIn, async () => (await query("select id from public.sessions")).length);
      expect(await count(a.people.owner)).toBe(7);
      expect(await count(a.people.admin)).toBe(1);
      expect(await count(a.people.employee)).toBe(1);
    });
  });
});

describe("a password", () => {
  it("that must be changed first opens nothing else until it is changed", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      await query("update public.user_logins set force_password_reset = true where user_id = $1", [owner.id]);
      expect(await sees(query, owner)).toBe(0);
      expect(await as(query, owner.signIn, () => call(query, "public.session_check()", []))).toEqual({
        must_change_password: true,
        second_step: null,
        locked: false,
      });
      // What the sign-in service does when the person saves a new password.
      await query("update auth.users set encrypted_password = 'new' where id = $1", [owner.signIn]);
      const session = await signedIn(query, owner);
      await as(query, owner.signIn, () => query("select public.session_start('', '', null)"), session);
      await query("update public.sessions set second_step_at = now() where auth_session_id = $1", [session]);
      expect(await sees(query, owner, session)).toBe(7);
    });
  });

  it("when changed, signs out every device, clears a wait and leaves an audit row", async () => {
    await withCustomer(async (query, a) => {
      const { employee } = a.people;
      for (let i = 0; i < 3; i++) await start(query, "employee.7302948156");
      await query("update public.user_logins set new_password_until = now() + interval '1 minute'");
      await query("update auth.users set encrypted_password = 'new' where id = $1", [employee.signIn]);
      expect(await sees(query, employee)).toBe(0);
      expect(await start(query, "employee.7302948156")).toMatchObject({ tries_left: 2 });
      expect(await query("select actor_name from public.audit_log where action = 'Password changed'")).toEqual([
        { actor_name: "employee Test" },
      ]);
      expect(await query("select password_set_by from public.user_logins where user_id = $1", [employee.id])).toEqual([
        { password_set_by: "user" },
      ]);
    });
  });

  it("can't be changed with a sign-in token alone: DayDesk has to have allowed it, for a minute and once", async () => {
    await withCustomer(async (query, a) => {
      const change = (to: string) =>
        refusal(query, "update auth.users set encrypted_password = $2 where id = $1", [a.people.employee.signIn, to]);
      expect(await change("first")).toBe("forbidden");
      await query("update public.user_logins set new_password_until = now() - interval '1 second'");
      expect(await change("second")).toBe("forbidden");
      await query("update public.user_logins set new_password_until = now() + interval '1 minute'");
      expect(await change("third")).toBeUndefined();
      expect(await change("fourth")).toBe("forbidden");
    });
  });

  it("the sign-in service can't move a person to another email address", async () => {
    await withCustomer(async (query, a) => {
      expect(
        await refusal(query, "update auth.users set email = 'other@example.com' where id = $1", [
          a.people.owner.signIn,
        ]),
      ).toContain("forbidden");
    });
  });
});

type Used = { ok: boolean; tries_left: number; wait_seconds?: number; address?: string; auth_user_id?: string };

describe("an emailed code", () => {
  const ask = (query: Query, name: string, code: string, purpose = "reset") =>
    asServer(query, () =>
      call<{ email: string; first_name: string } | null>(query, "public.code_request($1, $2, $3, $4)", [
        name,
        purpose,
        hash(code),
        "192.0.2.1",
      ]),
    );
  const use = (query: Query, name: string, code: string, purpose = "reset") =>
    asServer(query, () => call<Used>(query, "public.code_use($1, $2, $3)", [name, purpose, hash(code)]));
  const own = (query: Query, by: string | null = "user") =>
    query("update public.user_logins set password_set_by = $1", [by]);

  it("works once, for its own purpose", async () => {
    await withCustomer(async (query, a) => {
      await own(query);
      expect(await ask(query, "employee.7302948156", "482913")).toEqual({
        email: "employee.7302948156@example.com",
        first_name: "employee",
      });
      expect(await use(query, "employee.7302948156", "482913", "sign_in")).toMatchObject({ ok: false });
      expect(await use(query, "employee.7302948156@example.com", "482913")).toEqual({
        ok: true,
        tries_left: 3,
        address: "employee.7302948156@sign-in.example",
        auth_user_id: a.people.employee.signIn,
      });
      expect(await use(query, "employee.7302948156", "482913")).toMatchObject({ ok: false });
    });
  });

  it("to reset the password lets it change, and one to sign in doesn't", async () => {
    await withCustomer(async (query, a) => {
      await own(query);
      const name = "employee.7302948156";
      const change = () =>
        refusal(query, "update auth.users set encrypted_password = 'new' where id = $1", [a.people.employee.signIn]);
      await ask(query, name, "111222", "sign_in");
      expect(await use(query, name, "111222", "sign_in")).toMatchObject({ ok: true });
      expect(await change()).toBe("forbidden");
      await ask(query, name, "333444");
      expect(await use(query, name, "333444")).toMatchObject({ ok: true });
      expect(await change()).toBeUndefined();
    });
  });

  it("can be wrong 10 times a day, however many new ones are sent", async () => {
    await withCustomer(async (query) => {
      await own(query);
      for (const name of ["employee.7302948156", "nobody.at.all"]) {
        for (let i = 0; i < 10; i++) {
          await query("update app.limits set locked_until = now() where key not like 'wrong codes:%'");
          await ask(query, name, "482913");
          expect((await use(query, name, "000000")).wait_seconds, `${name} ${i}`).toBeUndefined();
        }
        await query("update app.limits set locked_until = now() where key not like 'wrong codes:%'");
        await query("update app.limits set started_at = started_at - interval '23 hours 59 minutes'");
        await ask(query, name, "482913");
        const blocked = await use(query, name, "482913");
        expect(blocked).toMatchObject({ ok: false, tries_left: 0 });
        expect(blocked.wait_seconds).toBeGreaterThan(86000);
        // The count outlives the tidying up of old counts.
        await query("update app.limits set started_at = started_at - interval '2 hours'");
        await start(query, "someone.else");
        expect((await use(query, name, "482913")).wait_seconds).toBeGreaterThan(86000);
      }
    });
  });

  it("is stored scrambled", async () => {
    await withCustomer(async (query) => {
      await own(query);
      await ask(query, "employee.7302948156", "482913");
      const rows = await query("select sign_in_codes::text as words from public.sign_in_codes");
      expect(JSON.stringify(rows)).not.toContain("482913");
    });
  });

  it("ends after 10 minutes, after 3 wrong tries, and when a newer one is sent", async () => {
    await withCustomer(async (query) => {
      await own(query);
      const name = "employee.7302948156";
      await ask(query, name, "111222");
      await query("update public.sign_in_codes set expires_at = expires_at - interval '10 minutes'");
      expect(await use(query, name, "111222")).toEqual({ ok: false, tries_left: 2 });
      await ask(query, name, "333444");
      await ask(query, name, "555666");
      expect(await use(query, name, "333444")).toEqual({ ok: false, tries_left: 2 });
      expect(await use(query, name, "000000")).toEqual({ ok: false, tries_left: 1 });
      expect(await use(query, name, "000000")).toEqual({ ok: false, tries_left: 0 });
      expect(await use(query, name, "555666")).toEqual({ ok: false, tries_left: 0 });
      expect(await use(query, `${name}@example.com`, "555666"), "by the other name").toMatchObject({ ok: false });
    });
  });

  it("is sent at most 3 times in 5 minutes, all purposes together", async () => {
    await withCustomer(async (query) => {
      await own(query);
      const name = "employee.7302948156";
      expect(await ask(query, name, "1")).not.toBeNull();
      expect(await ask(query, name, "2", "sign_in")).not.toBeNull();
      expect(await ask(query, `${name}@example.com`, "3")).not.toBeNull();
      expect(await ask(query, name, "4")).toBeNull();
      await query("update app.limits set locked_until = now(), started_at = started_at - interval '5 minutes'");
      expect(await ask(query, name, "5")).not.toBeNull();
    });
  });

  it("doesn't reset a password that an Admin set, but still signs the person in", async () => {
    await withCustomer(async (query) => {
      await own(query, "admin");
      expect(await ask(query, "employee.7302948156", "1")).toBeNull();
      expect(await ask(query, "employee.7302948156", "2", "sign_in")).not.toBeNull();
    });
  });

  it("for an unknown name counts down the same way", async () => {
    await withCustomer(async (query) => {
      expect(await ask(query, "nobody.at.all", "1")).toBeNull();
      const left = [];
      for (let i = 0; i < 4; i++) left.push(await use(query, "nobody.at.all", "1"));
      expect(left).toEqual([2, 1, 0, 0].map((tries_left) => ({ ok: false, tries_left })));
      await ask(query, "nobody.at.all", "2");
      expect(await use(query, "nobody.at.all", "1")).toEqual({ ok: false, tries_left: 2 });
    });
  });

  it("can't be asked for or used without the server key", async () => {
    await withCustomer(async (query, a) => {
      for (const signIn of [null, a.people.owner.signIn])
        for (const sql of ["public.code_request('x', 'reset', 'x', null)", "public.code_use('x', 'reset', 'x')"])
          expect(await as(query, signIn, () => refusal(query, `select ${sql}`))).toContain("permission denied");
    });
  });
});

describe("an invitation", () => {
  const token = hash("a made-up link");
  /** A new person of A who has been invited, but hasn't joined. */
  const invite = async (query: Query, a: Customer) => {
    const [person] = await query<{ id: string }>(
      `insert into public.users (entity_id, user_number, first_name, role_id, home_location_id, area_id, has_work_login)
       select entity_id, '40990017', 'Newcomer', role_id, home_location_id, area_id, true
       from public.users where id = $1 returning id`,
      [a.people.employee.id],
    );
    await query(
      "insert into public.user_logins (entity_id, user_id, username, email) values ($1, $2, 'newcomer', 'new@example.com')",
      [a.id, person!.id],
    );
    await query("select app.create_invitation($1, $2, $3)", [person!.id, token, a.people.admin.id]);
    return person!.id;
  };
  const open = (query: Query, link = token) => asServer(query, () => call(query, "public.invite_open($1)", [link]));
  const claim = (query: Query, username = "newcomer", link = token) =>
    asServer(query, () => call(query, "public.invite_claim($1, $2)", [link, username]));
  const newSignIn = async (query: Query) =>
    (
      await query<{ id: string }>(
        "insert into auth.users (id, email) values (gen_random_uuid(), gen_random_uuid() || '@sign-in.example') returning id",
      )
    )[0]!.id;

  it("says who it is for, and lasts 7 days", async () => {
    await withCustomer(async (query, a) => {
      await invite(query, a);
      expect(await open(query)).toEqual({
        company: "Customer A",
        role: "Employee",
        user_number: "40990017",
        username: "newcomer",
      });
      await query("update public.invitations set expires_at = expires_at - interval '6 days 23 hours'");
      expect(await open(query)).not.toBeNull();
      await query("update public.invitations set expires_at = expires_at - interval '1 day 1 hour'");
      expect(await open(query)).toBeNull();
      expect(await asServer(query, () => refusal(query, "select public.invite_claim($1, 'newcomer')", [token]))).toBe(
        "expired",
      );
      expect(await open(query, hash("another link"))).toBeNull();
    });
  });

  it("makes an address wait after 20 wrong links in 10 minutes, and counts nothing else", async () => {
    await withCustomer(async (query, a) => {
      await invite(query, a);
      const from = (address: string | null, link = token) =>
        asServer(query, () => call(query, "public.invite_open($1, $2)", [link, address]));
      const shared = (address: string) =>
        asServer(query, () => call(query, "public.export_shared($1, $2)", ["0".repeat(64), address]));
      for (let time = 0; time < 30; time++) expect(await from("203.0.113.7")).toMatchObject({ company: "Customer A" });
      for (let time = 0; time < 19; time++) expect(await from("203.0.113.7", hash(`guess ${time}`))).toBeNull();
      expect(await from("203.0.113.7")).toMatchObject({ company: "Customer A" });
      // A made-up link to a shared report counts as well.
      expect(await shared("203.0.113.7")).toBeNull();
      const waits = { wait_seconds: 900 };
      expect(await from("203.0.113.7", hash("one more"))).toEqual(waits);
      expect(await from("203.0.113.7")).toEqual(waits);
      expect(await shared("203.0.113.7")).toEqual(waits);
      // Others aren't held up, nor is a visitor whose address isn't known.
      expect(await from("203.0.113.8")).toMatchObject({ company: "Customer A" });
      expect(await from(null)).toMatchObject({ company: "Customer A" });
      await query("update app.limits set locked_until = now() - interval '1 second'");
      expect(await from("203.0.113.7")).toMatchObject({ company: "Customer A" });
    });
  });

  it("lets the person join once, with the username they choose", async () => {
    await withCustomer(async (query, a) => {
      const person = await invite(query, a);
      await claim(query, "New.Comer");
      const signIn = await newSignIn(query);
      await asServer(query, () => query("select public.invite_finish($1, $2)", [token, signIn]));
      expect(
        await query(
          `select u.status, l.username, l.password_set_by, l.auth_user_id from public.users u
           join public.user_logins l on l.user_id = u.id where u.id = $1`,
          [person],
        ),
      ).toEqual([{ status: "active", username: "new.comer", password_set_by: "user", auth_user_id: signIn }]);
      expect(await query("select action from public.audit_log where actor_id = $1", [person])).toEqual([
        { action: "Invitation accepted" },
      ]);
      expect(await open(query)).toBeNull();
      expect(await asServer(query, () => refusal(query, "select public.invite_finish($1, $2)", [token, signIn]))).toBe(
        "expired",
      );
    });
  });

  it("refuses a username that is taken anywhere in DayDesk, or isn't well formed", async () => {
    await trial(pool, async (query) => {
      const { a } = await createTwoCustomers(query);
      await invite(query, a);
      const wrong = (username: string) =>
        asServer(query, () => refusal(query, "select public.invite_claim($1, $2)", [token, username]));
      expect(await wrong("owner.9180573624")).toBe("duplicate");
      for (const username of ["ab", ".abc", "a,bc", "with space"])
        expect(await wrong(username), username).toBe("invalid");
    });
  });

  it("ties one sign-in to the person, which can't be swapped or removed afterwards", async () => {
    await withCustomer(async (query, a) => {
      const person = await invite(query, a);
      const [first, second] = [await newSignIn(query), await newSignIn(query)];
      const finish = (signIn: string) =>
        asServer(query, () => refusal(query, "select public.invite_finish($1, $2)", [token, signIn]));
      expect(await finish(a.people.owner.signIn), "another person's sign-in").toContain("duplicate key");
      expect(await finish(first)).toBeUndefined();
      // As when the form was sent twice, and both were under way at the same moment.
      await query("update public.invitations set used_at = null where user_id = $1", [person]);
      expect(await finish(second)).toBe("expired");
      expect(await refusal(query, "delete from auth.users where id = $1", [first])).toContain("violates");
      expect(await query("select auth_user_id from public.user_logins where user_id = $1", [person])).toEqual([
        { auth_user_id: first },
      ]);
    });
  });

  it("a newer one cancels the old one", async () => {
    await withCustomer(async (query, a) => {
      const person = await invite(query, a);
      await query("select app.create_invitation($1, $2, null)", [person, hash("a newer link")]);
      expect(await open(query)).toBeNull();
      expect(await open(query, hash("a newer link"))).not.toBeNull();
    });
  });
});

describe("a username", () => {
  const free = (query: Query, person: Person, name: string) =>
    as(query, person.signIn, () => call<boolean>(query, "public.username_free($1, null)", [name]));

  it("is free when nobody in DayDesk has it", async () => {
    await trial(pool, async (query) => {
      const { a } = await createTwoCustomers(query);
      expect(await free(query, a.people.employee, "Brand.New")).toBe(true);
      expect(await free(query, a.people.employee, "OWNER.9180573624")).toBe(false);
      expect(await free(query, a.people.employee, "employee.7302948156"), "their own").toBe(true);
    });
  });

  it("can be asked about 60 times a minute", async () => {
    await withCustomer(async (query, a) => {
      for (let i = 0; i < 60; i++) await free(query, a.people.employee, "brand.new");
      expect(
        await as(query, a.people.employee.signIn, () => refusal(query, "select public.username_free('x', null)")),
      ).toBe("too_many_tries");
    });
  });

  it("changes for the person themselves only, with an audit row", async () => {
    await trial(pool, async (query) => {
      const { a } = await createTwoCustomers(query);
      const { employee } = a.people;
      const change = (name: string) =>
        as(query, employee.signIn, () => call<string | null>(query, "public.username_change($1)", [name]));
      expect(await change("owner.9180573624")).toBe("duplicate");
      expect(await change("no")).toBe("invalid");
      expect(await change("Brand.New")).toBeNull();
      expect(await query("select username from public.user_logins where user_id = $1", [employee.id])).toEqual([
        { username: "brand.new" },
      ]);
      expect(await query("select before_after from public.audit_log where actor_id = $1", [employee.id])).toEqual([
        { before_after: { before: { username: "employee.7302948156" }, after: { username: "brand.new" } } },
      ]);
      // Wrong ones count too: this isn't a way around the limit on asking.
      for (let i = 0; i < 7; i++) expect(await change("owner.9180573624")).toBe("duplicate");
      expect(await change("one.more")).toBe("too_many_tries");
    });
  });
});

describe("what the pages know about the person", () => {
  it("is their own details and rights, and nothing for a visitor", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.users set reporting_manager_id = $1, mobile = '+910000000001' where id = $2", [
        a.people.lead.id,
        a.people.employee.id,
      ]);
      const me = (person: Person) => as(query, person.signIn, () => call(query, "public.me()", []));
      expect(await me(a.people.employee)).toEqual({
        id: a.people.employee.id,
        user_number: expect.stringMatching(/^\d{8}$/),
        name: "employee Test",
        shown_as: "employee",
        employee_id: null,
        username: "employee.7302948156",
        email: "employee.7302948156@example.com",
        mobile: "+910000000001",
        role: "Employee",
        reports_to: "lead Test",
        location: "Head",
        area: "Stores",
        time_zone: "Asia/Kolkata",
        company: "Customer A",
        org_id: "7302948156",
        super_admin: false,
        two_factor_by: null,
        handover: false,
        no_backup_codes: false,
        my_day: true,
        may_have_ai: false,
        rights: ["work.view"],
        modules: { monitoring: true, work: true },
        oversees: false,
      });
      const owner = (await me(a.people.owner)) as { rights: string[] };
      expect(owner.rights).toContain("subscription.manage");
      expect(owner.rights).toContain("monitoring.view");
      expect(await as(query, null, () => refusal(query, "select public.me()"))).toContain("permission denied");
      await query("update public.sessions set ended_at = now()");
      expect(await me(a.people.owner)).toBeNull();
    });
  });
});
