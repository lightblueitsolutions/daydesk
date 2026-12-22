import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, call, createPool, hash, refusal, signedIn, trial, type Query } from "./client";
import { createCustomer, createTwoCustomers, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => work(query, await createCustomer(query, "Customer A", "7302948156")));

const isIn = (query: Query, person: Person, session?: string) =>
  as(query, person.signIn, async () => (await query("select id from public.users")).length > 0, session);
const own = <T>(query: Query, person: Person, sql: string, values: unknown[] = []) =>
  as(query, person.signIn, () => call<T>(query, `public.${sql}`, values));

describe("automatic sign-out", () => {
  const quiet = (query: Query, time: string) =>
    query("update public.sessions set last_active_at = now() - $1::interval", [time]);

  it("happens after 8 hours without use, unless the company chose another time", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      await quiet(query, "7 hours 59 minutes");
      expect(await isIn(query, owner)).toBe(true);
      await quiet(query, "8 hours");
      expect(await isIn(query, owner)).toBe(false);
      expect(await own(query, owner, "session_check()")).toBeNull();
      await query("update public.entities set sign_out_after_hours = 24");
      expect(await isIn(query, owner)).toBe(true);
      await query("update public.entities set sign_out_after_hours = null");
      await quiet(query, "6 days 23 hours");
      expect(await isIn(query, owner)).toBe(true);
      await quiet(query, "7 days");
      expect(await isIn(query, owner)).toBe(false);
    });
  });

  it("can happen at a fixed time of day, on the clock of the person's own location", async () => {
    await withCustomer(async (query, a) => {
      const { owner, outsider } = a.people;
      await query("update public.locations set time_zone = 'Pacific/Auckland' where name = 'Branch'");
      // Ten minutes ago in India. In Auckland that time of day comes later, or came hours ago.
      await query(
        `update public.entities set sign_out_at_since = now() - interval '2 days',
           sign_out_at = ((now() - interval '10 minutes') at time zone 'Asia/Kolkata')::time`,
      );
      const since = (time: string) => query("update public.sessions set created_at = now() - $1::interval", [time]);
      await since("5 minutes");
      expect(await isIn(query, owner)).toBe(true);
      await since("15 minutes");
      expect(await isIn(query, owner)).toBe(false);
      expect(await isIn(query, outsider)).toBe(true);
      await since("1 day");
      expect(await isIn(query, outsider)).toBe(false);
      // Chosen after that time had passed today, so it starts tomorrow.
      await query("update public.entities set sign_out_at_since = now()");
      expect(await isIn(query, owner)).toBe(true);
    });
  });

  it("is chosen by a Super Admin only, and written in the audit trail", async () => {
    await withCustomer(async (query, a) => {
      expect(
        await as(query, a.people.admin.signIn, () => refusal(query, "select public.auto_sign_out_save(2, null)")),
      ).toBe("forbidden");
      for (const hours of [0, 169])
        expect(
          await as(query, a.people.owner.signIn, () =>
            refusal(query, "select public.auto_sign_out_save($1, null)", [hours]),
          ),
        ).toBe("invalid");
      await own(query, a.people.owner, "auto_sign_out_save(2, '23:00')");
      expect(
        await query("select sign_out_after_hours as h, sign_out_at as at from public.entities where id = $1", [a.id]),
      ).toEqual([{ h: 2, at: "23:00:00" }]);
      const [row] = await query(
        "select before_after from public.audit_log where action = 'Automatic sign-out changed' and entity_id = $1",
        [a.id],
      );
      expect(row).toMatchObject({
        before_after: { before: { after_hours: 8 }, after: { after_hours: 2, at: "23:00" } },
      });
    });
  });
});

describe("signing out other devices", () => {
  it("ends a person's own other sessions and keeps this one", async () => {
    await withCustomer(async (query, a) => {
      const { manager, lead } = a.people;
      const signIn = await signedIn(query, manager);
      await as(
        query,
        manager.signIn,
        () => query("select public.session_start('Android', 'Chrome', null, 'Kochi', null)"),
        signIn,
      );
      await query("update public.sessions set second_step_at = now()");
      const [row] = await query("select place from public.sessions where auth_session_id = $1", [signIn]);
      expect(row).toEqual({ place: "Kochi" });
      expect(await as(query, manager.signIn, () => call(query, "public.sessions_end_mine()"), signIn)).toBe(1);
      expect(await isIn(query, manager)).toBe(false);
      expect(await isIn(query, manager, signIn)).toBe(true);
      expect(await isIn(query, lead)).toBe(true);
    });
  });

  it("is done for other people by a Super Admin only, inside the company, with an audit row for each person", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      const rows = await query<{ id: string }>("select id from public.sessions where user_id = any ($1)", [
        [a.people.manager.id, a.people.lead.id, a.people.owner.id, b.people.owner.id],
      ]);
      const ids = rows.map((row) => row.id);
      expect(
        await as(query, a.people.admin.signIn, () => refusal(query, "select public.sessions_end_others($1)", [ids])),
      ).toBe("forbidden");
      // Remembered at a sign-in that is over by now, so it isn't in the list.
      const [over] = await query(
        "insert into public.sessions (entity_id, user_id, auth_session_id, device, browser, ended_at) values ($1, $2, gen_random_uuid(), '', '', now()) returning id",
        [a.id, a.people.lead.id],
      );
      await query(
        `insert into public.remembered_computers (entity_id, user_id, session_id, token_hash, expires_at)
         values ($1, $2, $3, 'x', now() + interval '1 day')`,
        [a.id, a.people.lead.id, over!.id],
      );
      expect(await own(query, a.people.owner, "sessions_end_others($1)", [ids])).toBe(2);
      expect(await query("select id from public.remembered_computers where user_id = $1", [a.people.lead.id])).toEqual(
        [],
      );
      expect(await isIn(query, a.people.manager)).toBe(false);
      expect(await isIn(query, a.people.lead)).toBe(false);
      expect(await isIn(query, a.people.owner), "the one they are using").toBe(true);
      expect(await isIn(query, b.people.owner), "another company's").toBe(true);
      expect(
        await query(
          "select target_id from public.audit_log where action = 'Signed out by a Super Admin' and entity_id = $1",
          [a.id],
        ),
      ).toHaveLength(2);
    });
  });
});

describe("the list of sessions", () => {
  const list = (query: Query, person: Person, everyone: boolean, search = "") =>
    as(query, person.signIn, () =>
      query("select name, device, is_this_one from public.sessions_list($1, $2) order by name", [everyone, search]),
    );

  it("shows a person their own, and everyone's to a Super Admin only", async () => {
    await trial(pool, async (query) => {
      const { a } = await createTwoCustomers(query);
      const { owner, admin, manager } = a.people;
      const signIn = await signedIn(query, manager);
      await as(
        query,
        manager.signIn,
        () => query("select public.session_start('Android', 'Chrome', null, null, null)"),
        signIn,
      );
      const own = await list(query, manager, false);
      expect(own).toHaveLength(2);
      expect(own.filter((row) => row.is_this_one)).toEqual([{ name: "manager Test", device: "", is_this_one: true }]);
      expect(await as(query, admin.signIn, () => refusal(query, "select public.sessions_list(true, '')"))).toBe(
        "forbidden",
      );
      expect(await list(query, owner, true)).toHaveLength(8);
      expect(await list(query, owner, true, "MANAGER t")).toHaveLength(2);
    });
  });

  it("leaves out those that are over", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.sessions set last_active_at = now() - interval '9 hours' where user_id = $1", [
        a.people.lead.id,
      ]);
      await query("update public.sessions set ended_at = now() where user_id = $1", [a.people.admin.id]);
      expect(await list(query, a.people.owner, true)).toHaveLength(5);
    });
  });
});

describe("the email after 3 wrong passwords", () => {
  it("can be switched off by those who may change company settings", async () => {
    await withCustomer(async (query, a) => {
      expect(
        await as(query, a.people.manager.signIn, () =>
          refusal(query, "select public.wrong_password_email_save(false)"),
        ),
      ).toBe("forbidden");
      await own(query, a.people.admin, "wrong_password_email_save(false)");
      const tries = [];
      for (let i = 0; i < 3; i++)
        tries.push(await asServer(query, () => call(query, "public.sign_in_start('employee.7302948156', null)")));
      expect(tries[2]).toMatchObject({ tries_left: 0, owners: [] });
    });
  });
});

describe("handing over Super Admin", () => {
  const mine = "111222";
  const theirs = "333444";
  const base = async (query: Query, person: Person) =>
    (
      await query<{ base: string }>(
        "select r.base from public.users u join public.roles r on r.id = u.role_id where u.id = $1",
        [person.id],
      )
    )[0]!.base;
  const start = async (query: Query, a: Customer, options: { from?: Person; to?: Person; next?: string } = {}) => {
    const from = options.from ?? a.people.owner;
    const [session] = await query("select id from public.sessions where user_id = $1", [from.id]);
    const [next] = await query("select id from public.roles where entity_id = $1 and base = $2", [
      a.id,
      options.next ?? "admin",
    ]);
    return asServer(query, () =>
      refusal(query, "select public.handover_start($1, $2, $3, $4, $5)", [
        session!.id,
        (options.to ?? a.people.manager).id,
        next!.id,
        hash(mine),
        hash(theirs),
      ]),
    );
  };
  const confirm = (query: Query, person: Person, code: string) =>
    own<Record<string, unknown>>(query, person, "handover_confirm($1)", [hash(code)]);

  it("changes nothing until both people have entered their own code", async () => {
    await withCustomer(async (query, a) => {
      const { owner, manager } = a.people;
      expect(await start(query, a)).toBeUndefined();
      expect(await own(query, manager, "me()")).toMatchObject({ handover: true });
      expect(await confirm(query, owner, theirs), "the other person's code").toEqual({ ok: false, tries_left: 2 });
      expect(await confirm(query, owner, mine)).toMatchObject({ ok: true, finished: false });
      expect(await base(query, owner)).toBe("super_admin");
      expect(await base(query, manager)).toBe("manager");
      expect(await confirm(query, manager, theirs)).toMatchObject({ ok: true, finished: true });
      expect(await base(query, owner)).toBe("admin");
      expect(await base(query, manager)).toBe("super_admin");
      expect(
        await query(
          "select u.id from public.users u join public.roles r on r.id = u.role_id where u.entity_id = $1 and r.base = 'super_admin'",
          [a.id],
        ),
      ).toEqual([{ id: manager.id }]);
      expect(
        await query(
          "select actor_id, target_id from public.audit_log where action = 'Super Admin handed over' and entity_id = $1",
          [a.id],
        ),
      ).toEqual([{ actor_id: owner.id, target_id: manager.id }]);
      expect(await query("select id from public.backup_codes where user_id = $1", [owner.id])).toEqual([]);
    });
  });

  it("works in the other order too, and shows both people where it stands", async () => {
    await withCustomer(async (query, a) => {
      const { owner, manager, employee } = a.people;
      await start(query, a);
      await confirm(query, manager, theirs);
      expect(await own(query, owner, "handover_now()")).toMatchObject({
        from: "owner Test",
        to: "manager Test",
        next_role: "Admin",
        i_am: "from",
        i_confirmed: false,
        they_confirmed: true,
      });
      expect(await own(query, manager, "handover_now()")).toMatchObject({ i_am: "to", i_confirmed: true });
      expect(await own(query, employee, "handover_now()")).toBeNull();
      await confirm(query, owner, mine);
      expect(await base(query, manager)).toBe("super_admin");
      expect(await own(query, manager, "handover_now()")).toBeNull();
    });
  });

  it("is cancelled by 3 wrong codes, by either person, by a new one, or after 24 hours", async () => {
    await withCustomer(async (query, a) => {
      const { owner, manager } = a.people;
      const over = async () => (await own(query, owner, "handover_now()")) === null;
      await start(query, a);
      for (const left of [2, 1, 0])
        expect(await confirm(query, manager, "000000")).toEqual({ ok: false, tries_left: left });
      expect(await over()).toBe(true);
      expect(await confirm(query, manager, theirs)).toEqual({ ok: false, tries_left: 0 });
      await start(query, a);
      await own(query, manager, "handover_cancel()");
      expect(await over()).toBe(true);
      await start(query, a);
      await start(query, a, { to: a.people.admin });
      expect(await own(query, manager, "handover_now()")).toBeNull();
      expect(await over()).toBe(false);
      await query("update public.handovers set expires_at = now()");
      expect(await over()).toBe(true);
      expect(await confirm(query, owner, mine)).toMatchObject({ ok: false });
    });
  });

  it("gives nothing to a computer that was only remembered: the new Super Admin enters a code first", async () => {
    await withCustomer(async (query, a) => {
      const { owner, manager } = a.people;
      await query(
        "insert into public.two_factor_methods (entity_id, user_id, kind, secret, last_used_step) values ($1, $2, 'app', 'x', 1)",
        [a.id, manager.id],
      );
      await query("update public.sessions set second_step_method = 'remembered' where user_id = $1", [manager.id]);
      const [session] = await query("select id from public.sessions where user_id = $1", [manager.id]);
      await query(
        `insert into public.remembered_computers (entity_id, user_id, session_id, token_hash, expires_at)
         values ($1, $2, $3, 'x', now() + interval '1 day')`,
        [a.id, manager.id, session!.id],
      );
      await start(query, a);
      await confirm(query, owner, mine);
      expect(await confirm(query, manager, theirs)).toMatchObject({ finished: true });
      expect(await own(query, manager, "session_check()")).toMatchObject({ second_step: "code" });
      expect(await query("select id from public.remembered_computers where user_id = $1", [manager.id])).toEqual([]);
    });
  });

  it("is started by a Super Admin, for an active colleague who can sign in, with another role to go to", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      const { owner, admin, manager, lead } = a.people;
      expect(await start(query, a, { from: admin })).toBe("forbidden");
      expect(await start(query, a, { to: owner })).toBe("invalid");
      expect(await start(query, a, { to: b.people.manager })).toBe("invalid");
      expect(await start(query, a, { next: "super_admin" })).toBe("invalid");
      await query("update public.users set status = 'suspended' where id = $1", [lead.id]);
      expect(await start(query, a, { to: lead })).toBe("invalid");
      expect(
        await as(query, owner.signIn, () =>
          refusal(query, "select public.handover_start(gen_random_uuid(), $1, $1, 'x', 'x')", [manager.id]),
        ),
      ).toContain("permission denied");
      await start(query, a);
      await query("update public.users set status = 'deactivated' where id = $1", [manager.id]);
      expect(await confirm(query, owner, mine)).toMatchObject({ ok: false });
    });
  });

  it("is the only way to lose the last Super Admin", async () => {
    await withCustomer(async (query, a) => {
      const { owner, manager } = a.people;
      const to = async (kind: string) =>
        (await query("select id from public.roles where base = $1 and entity_id = $2", [kind, a.id]))[0]!.id;
      for (const status of ["suspended", "deactivated"])
        expect(await refusal(query, "update public.users set status = $1 where id = $2", [status, owner.id])).toBe(
          "last_super_admin",
        );
      expect(
        await refusal(query, "update public.users set role_id = $1 where id = $2", [await to("admin"), owner.id]),
      ).toBe("last_super_admin");
      await query("update public.users set role_id = $1 where id = $2", [await to("super_admin"), manager.id]);
      expect(
        await refusal(query, "update public.users set status = 'deactivated' where id = $1", [owner.id]),
      ).toBeUndefined();
    });
  });
});
