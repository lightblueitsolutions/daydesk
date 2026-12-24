import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, refusal, trial, type Query, type Row } from "./client";
import { codeOf, createCustomer, createTwoCustomers, keyOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const orgA = "7302948156";
const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => work(query, await createCustomer(query, "Customer A", orgA)));

/** The Windows program has no sign-in, so it calls as a visitor. */
const device = <T extends Row>(query: Query, sql: string, values: unknown[]) =>
  as(query, null, async () => (await query<{ reply: T }>(`select ${sql} as reply`, values))[0]!.reply);
const deviceRefusal = (query: Query, sql: string, values: unknown[]) =>
  as(query, null, () => refusal(query, `select ${sql}`, values));

const enrolCall = "public.device_enrol($1, $2, $3, $4, $5)";
const pcFacts = ["DEMO-PC-01", "10.0.19045", "0.1.0"];
const enrol = async (query: Query, code: string, request: string = randomUUID()) =>
  (await device<{ device_key: string }>(query, enrolCall, [request, code, ...pcFacts])).device_key;

type CheckIn = { server_time: string; settings: { version: number; record: boolean } | null };
const checkInCall = "public.device_check_in($1, $2, $3, $4)";
const checkIn = (query: Query, key: string, held = 0, clock = new Date()) =>
  device<CheckIn>(query, checkInCall, [key, held, "0.2.0", clock]);

const uploadCall = "public.device_upload_batch($1, $2, $3)";
const upload = (query: Query, key: string, events: unknown[]) =>
  device<{ refused: string[] }>(query, uploadCall, [key, randomUUID(), JSON.stringify(events)]);
const stopped = (minutesAgo: number, id: string = randomUUID()) => ({
  id,
  kind: "tamper",
  at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
});

const theirPcs = (query: Query, person: Person) =>
  as(query, person.signIn, async () =>
    (await query<{ id: string }>("select id from public.pcs")).map((row) => row.id).sort(),
  );

describe("a PC joins", () => {
  it("with the company's code, as Unassigned, with the next number and its own key", async () => {
    await withCustomer(async (query, a) => {
      const key = await enrol(query, codeOf(orgA));
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      const [pc] = await query("select * from public.pcs where entity_id = $1 order by sequence desc limit 1", [a.id]);
      expect(pc).toMatchObject({
        number: "PC-004",
        windows_name: "DEMO-PC-01",
        windows_version: "10.0.19045",
        program_version: "0.1.0",
        seat_state: "unassigned",
        pc_use: null,
        ownership: null,
        person_id: null,
        area_id: null,
      });
      const stored = await query("select key_hash from public.device_keys where pc_id = $1", [pc!.id]);
      expect(stored).toHaveLength(1);
      expect(JSON.stringify(stored)).not.toContain(key);
      expect(
        await query("select actor_name, action, target_id, via from public.audit_log where target_id = $1", [pc!.id]),
      ).toEqual([{ actor_name: "DayDesk", action: "PC joined", target_id: pc!.id, via: "system" }]);
    });
  });

  it("numbers go past 999 without losing a digit", async () => {
    await withCustomer(async (query, a) => {
      await query("update app.counters set last = 999 where entity_id = $1", [a.id]);
      await enrol(query, codeOf(orgA));
      expect(await query("select number from public.pcs where entity_id = $1 and sequence > 999", [a.id])).toEqual([
        { number: "PC-1000" },
      ]);
    });
  });

  it("only to the customer whose code it is", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      await enrol(query, codeOf("9180573624"));
      const count = (customer: Customer) => query("select from public.pcs where entity_id = $1", [customer.id]);
      expect(await count(a)).toHaveLength(3);
      expect(await count(b)).toHaveLength(4);
    });
  });

  it("is refused with a wrong or cancelled code, or when the customer has left", async () => {
    await withCustomer(async (query, a) => {
      const attempt = (code: string) => deviceRefusal(query, enrolCall, [randomUUID(), code, ...pcFacts]);
      expect(await attempt("no-such-code")).toBe("expired");
      await query("update public.entities set status = 'cancelled' where id = $1", [a.id]);
      expect(await attempt(codeOf(orgA))).toBe("expired");
      await query("update public.entities set status = 'active' where id = $1", [a.id]);
      await query("update public.enrolment_codes set cancelled_at = now() where entity_id = $1", [a.id]);
      expect(await attempt(codeOf(orgA))).toBe("expired");
      expect(await query("select from public.pcs where entity_id = $1", [a.id])).toHaveLength(3);
    });
  });

  it("once, when the reply was lost and the same request comes again", async () => {
    await withCustomer(async (query, a) => {
      const request = randomUUID();
      const lost = await enrol(query, codeOf(orgA), request);
      const second = await enrol(query, codeOf(orgA), request);
      expect(await query("select from public.pcs where entity_id = $1", [a.id])).toHaveLength(4);
      expect(await deviceRefusal(query, checkInCall, [lost, 0, "0.1.0", new Date()])).toBe("forbidden");
      expect((await checkIn(query, second)).settings).not.toBeNull();
      // After the first check-in the PC has its key, so the same request can only be someone else's.
      expect(await deviceRefusal(query, enrolCall, [request, codeOf(orgA), ...pcFacts])).toBe("expired");
    });
  });

  it("never with facts that don't fit", async () => {
    await withCustomer(async (query) => {
      for (const facts of [
        ["", "10", "1"],
        ["x".repeat(121), "10", "1"],
        ["PC", "10", "x".repeat(41)],
        [null, "10", "1"],
      ])
        expect(await deviceRefusal(query, enrolCall, [randomUUID(), codeOf(orgA), ...facts])).toContain("invalid");
    });
  });

  it("at most 500 times an hour with one customer's code", async () => {
    await withCustomer(async (query, a) => {
      await query(
        `insert into public.pcs (entity_id, sequence, windows_name, windows_version, program_version)
         select $1, 1000 + n, 'BULK', '10', '1' from generate_series(1, 497) n`,
        [a.id],
      );
      expect(await deviceRefusal(query, enrolCall, [randomUUID(), codeOf(orgA), ...pcFacts])).toBe("limit_reached");
      await query("update public.pcs set created_at = now() - interval '2 hours' where windows_name = 'BULK'");
      await enrol(query, codeOf(orgA));
    });
  });
});

describe("a check-in", () => {
  it("shows the PC as seen now, with its version, and the key as used", async () => {
    await withCustomer(async (query, a) => {
      await checkIn(query, keyOf(orgA, "employee"));
      const [pc] = await query(
        "select last_seen_at = now() as now, program_version, clock_offset_seconds from public.pcs where id = $1",
        [a.pcs.employee],
      );
      expect(pc).toMatchObject({ now: true, program_version: "0.2.0" });
      expect(
        await query("select from public.device_keys where pc_id = $1 and last_used_at = now()", [a.pcs.employee]),
      ).toHaveLength(1);
    });
  });

  it("flags a clock 12 minutes off, either way, and answers with server time", async () => {
    await withCustomer(async (query, a) => {
      for (const minutes of [12, -12]) {
        const reply = await checkIn(query, keyOf(orgA, "employee"), 0, new Date(Date.now() + minutes * 60_000));
        expect(Math.abs(Date.parse(reply.server_time) - Date.now())).toBeLessThan(5_000);
        const [pc] = await query<{ off: number; seen: Date }>(
          "select clock_offset_seconds as off, last_seen_at as seen from public.pcs where id = $1",
          [a.pcs.employee],
        );
        expect(Math.round(pc!.off / 60)).toBe(minutes);
        expect(Math.abs(pc!.seen.getTime() - Date.now())).toBeLessThan(60_000);
      }
    });
  });

  it("survives a clock that is wildly wrong", async () => {
    await withCustomer(async (query) => {
      for (const clock of ["0001-01-01T00:00:00Z", "9999-12-31T23:59:59Z"])
        await device(query, checkInCall, [keyOf(orgA, "employee"), 0, "0.2.0", clock]);
    });
  });

  it("brings settings only when they changed, already worked out", async () => {
    await withCustomer(async (query, a) => {
      const key = keyOf(orgA, "unassigned");
      const first = await checkIn(query, key);
      expect(first.settings).toEqual({ version: 1, record: false });
      expect((await checkIn(query, key, 1)).settings).toBeNull();
      await query(
        "update public.pcs set seat_state = 'ok', pc_use = 'shared', ownership = 'company', location_id = $2, area_id = $3 where id = $1",
        [a.pcs.unassigned, a.locations.head, a.areas.stores],
      );
      expect((await checkIn(query, key, 1)).settings).toEqual({
        version: 2,
        record: true,
        idleAfterMinutes: 5,
        company: "Customer A",
        // This program is newer than 0.1.12, so its notice is the second.
        noticeVersion: 2,
        clipboard: false,
        privateMinutes: 60,
        wholePcSignals: true,
        accounts: [],
        otherAccounts: {
          record: true,
          mode: "background",
          privateTime: false,
          screenshots: { everyMinutes: 15, blur: false },
        },
      });
      expect((await checkIn(query, key, 2)).settings).toBeNull();
      await query("update public.entities set private_limit_minutes = 90 where id = $1", [a.id]);
      expect((await checkIn(query, key, 2)).settings).toMatchObject({ version: 3, privateMinutes: 90 });
      // The company now pays for 2 PCs, so the newest of the 3 waits.
      await query("update public.subscriptions set pc_seats = 2 where entity_id = $1", [a.id]);
      expect((await checkIn(query, key, 3)).settings).toEqual({ version: 4, record: false });
      // A PC that lost its settings gets them again.
      expect((await checkIn(query, key, 0)).settings).toEqual({ version: 4, record: false });
    });
  });

  it("is refused for an unknown key, a cancelled key and a customer that has left", async () => {
    await withCustomer(async (query, a) => {
      const attempt = () => deviceRefusal(query, checkInCall, [keyOf(orgA, "employee"), 0, "0.1.0", new Date()]);
      expect(await deviceRefusal(query, checkInCall, ["no-such-key", 0, "0.1.0", new Date()])).toBe("forbidden");
      expect(await attempt()).toBeUndefined();
      await query("update public.entities set status = 'cancelled' where id = $1", [a.id]);
      expect(await attempt()).toBe("forbidden");
      await query("update public.entities set status = 'active' where id = $1", [a.id]);
      await query("update public.device_keys set cancelled_at = now() where pc_id = $1", [a.pcs.employee]);
      expect(await attempt()).toBe("forbidden");
    });
  });
});

describe("a stopped program", () => {
  const alerts = (query: Query, pc: string) =>
    query(
      "select type, count, person_id from public.alerts where pc_id = $1 and fired_at > now() - interval '3 hours' order by fired_at",
      [pc],
    );

  it("three stops in 10 minutes are kept one by one, and make one alert", async () => {
    await withCustomer(async (query, a) => {
      const key = keyOf(orgA, "employee");
      await upload(query, key, [stopped(30), stopped(27)]);
      await upload(query, key, [stopped(21)]);
      expect(await alerts(query, a.pcs.employee)).toEqual([
        { type: "tamper", count: 3, person_id: a.people.employee.id },
      ]);
      await upload(query, key, [stopped(19)]);
      expect((await alerts(query, a.pcs.employee)).map((alert) => alert.count)).toEqual([3, 1]);
      expect(
        await query("select from public.pc_events where pc_id = $1 and happened_at > now() - interval '3 hours'", [
          a.pcs.employee,
        ]),
      ).toHaveLength(4);
    });
  });

  it("the same batch sent twice is saved once", async () => {
    await withCustomer(async (query, a) => {
      const batch = [keyOf(orgA, "stores"), randomUUID(), JSON.stringify([stopped(5)])];
      expect(await device(query, uploadCall, batch)).toEqual({ refused: [], refused_minutes: [] });
      expect(await device(query, uploadCall, batch)).toEqual({ refused: [], refused_minutes: [] });
      expect(await alerts(query, a.pcs.stores)).toEqual([{ type: "tamper", count: 1, person_id: null }]);
    });
  });

  it("an event the server can't use is refused by its id, and the rest are saved", async () => {
    await withCustomer(async (query, a) => {
      const [unknown, untimed] = [randomUUID(), randomUUID()];
      const reply = await upload(query, keyOf(orgA, "stores"), [
        { ...stopped(5), id: unknown, kind: "confetti" },
        { id: untimed, kind: "tamper", at: "yesterday-ish" },
        stopped(4),
      ]);
      expect(reply.refused.sort()).toEqual([unknown, untimed].sort());
      expect(await alerts(query, a.pcs.stores)).toHaveLength(1);
    });
  });

  it("a time in the future counts as now", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, keyOf(orgA, "stores"), [stopped(-600)]);
      expect(
        await query("select from public.pc_events where pc_id = $1 and happened_at = now()", [a.pcs.stores]),
      ).toHaveLength(1);
    });
  });

  it("a stop dated over 30 days ago is kept with the time it arrived, so a changed clock can't hide it", async () => {
    await withCustomer(async (query, a) => {
      expect(await upload(query, keyOf(orgA, "stores"), [stopped(60 * 24 * 40)])).toEqual({
        refused: [],
        refused_minutes: [],
      });
      expect(
        await query("select from public.pc_events where pc_id = $1 and happened_at = now()", [a.pcs.stores]),
      ).toHaveLength(1);
      expect(await alerts(query, a.pcs.stores)).toHaveLength(1);
    });
  });

  it("one PC can't fill the database: after 1,000 events in an hour it has to wait", async () => {
    await withCustomer(async (query) => {
      const attempt = () => deviceRefusal(query, uploadCall, [keyOf(orgA, "stores"), randomUUID(), batchOf(500)]);
      const batchOf = (size: number) => JSON.stringify(Array.from({ length: size }, () => stopped(5)));
      expect(await attempt()).toBeUndefined();
      expect(await attempt()).toBeUndefined();
      expect(await attempt()).toBe("limit_reached");
      expect(
        await deviceRefusal(query, uploadCall, [keyOf(orgA, "employee"), randomUUID(), batchOf(1)]),
      ).toBeUndefined();
    });
  });

  it("a PC can't write another PC's events, even with the same event id", async () => {
    await withCustomer(async (query, a) => {
      const event = stopped(5);
      await upload(query, keyOf(orgA, "stores"), [event]);
      await upload(query, keyOf(orgA, "employee"), [event]);
      expect(await alerts(query, a.pcs.stores)).toHaveLength(1);
      expect(await alerts(query, a.pcs.employee)).toHaveLength(1);
    });
  });

  it("a batch that isn't a list, holds no ids or holds over 500 events is refused whole", async () => {
    await withCustomer(async (query) => {
      const attempt = (events: unknown) =>
        deviceRefusal(query, uploadCall, [keyOf(orgA, "stores"), randomUUID(), JSON.stringify(events)]);
      expect(await attempt({})).toContain("invalid");
      expect(await attempt([{ kind: "tamper" }])).toContain("invalid");
      expect(await attempt(["tamper"])).toContain("invalid");
      expect(await attempt(Array.from({ length: 501 }, () => stopped(5)))).toContain("invalid");
      expect(await attempt(Array.from({ length: 500 }, () => stopped(5)))).toBeUndefined();
    });
  });

  it("nothing is taken from a cancelled key", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.device_keys set cancelled_at = now() where pc_id = $1", [a.pcs.stores]);
      expect(await deviceRefusal(query, uploadCall, [keyOf(orgA, "stores"), randomUUID(), "[]"])).toBe("forbidden");
    });
  });
});

describe("cancelling and renewing", () => {
  it("an Admin cancels a PC's key: it is refused at its next contact, and the audit trail says who did it", async () => {
    await withCustomer(async (query, a) => {
      const cancel = () => query("select public.pc_key_cancel($1)", [a.pcs.employee]);
      await as(query, a.people.admin.signIn, cancel);
      expect(await deviceRefusal(query, checkInCall, [keyOf(orgA, "employee"), 0, "0.1.0", new Date()])).toBe(
        "forbidden",
      );
      await as(query, a.people.admin.signIn, cancel); // Again changes nothing.
      expect(await query("select actor_name, detail from public.audit_log where action = 'PC key cancelled'")).toEqual([
        { actor_name: "admin Test", detail: "PC-001" },
      ]);
      const [key] = await query("select cancelled_by from public.device_keys where pc_id = $1", [a.pcs.employee]);
      expect(key!.cancelled_by).toBe(a.people.admin.id);
    });
  });

  it("a cancelled PC gives back its seat and its people, and its page says so. What it recorded stays", async () => {
    await withCustomer(async (query, a) => {
      await query(
        `insert into public.subscriptions (entity_id, plan, pc_seats, work_seats, price, pc_price, work_price, currency,
            term_start, term_end)
          values ($1, 'both', 1, 5, 'custom', 1, 1, 'INR', current_date - 10, current_date + 300)`,
        [a.id],
      );
      const seats = () =>
        query("select seat_state, person_id, removed_at is not null as removed from public.pcs where id = $1", [
          a.pcs.employee,
        ]);
      const page = () =>
        as(query, a.people.admin.signIn, () => query("select public.pc_page('PC-001', now()) as page"));
      expect(await seats()).toMatchObject([{ seat_state: "ok", removed: false }]);
      expect((await page())[0]!.page).toMatchObject({ removedAt: null, keyCancelled: false });
      await as(query, a.people.admin.signIn, () => query("select public.pc_key_cancel($1)", [a.pcs.employee]));
      expect(await seats()).toEqual([{ seat_state: "unassigned", person_id: null, removed: true }]);
      expect((await page())[0]!.page).toMatchObject({ keyCancelled: true });
      expect(
        await query("select count(*)::int as with_seat from public.pcs where entity_id = $1 and seat_state = 'ok'", [
          a.id,
        ]),
      ).toEqual([{ with_seat: 1 }]);
    });
  });

  it("cancelling also works for a PC that never had a key, as those of Demo Exports", async () => {
    await withCustomer(async (query, a) => {
      await query("delete from public.device_keys where pc_id = $1", [a.pcs.employee]);
      await as(query, a.people.admin.signIn, () => query("select public.pc_key_cancel($1)", [a.pcs.employee]));
      expect(
        await query("select seat_state, removed_at is not null as gone from public.pcs where id = $1", [
          a.pcs.employee,
        ]),
      ).toEqual([{ seat_state: "unassigned", gone: true }]);
      expect(await query("select from public.audit_log where action = 'PC key cancelled'")).toHaveLength(1);
    });
  });

  it("a PC cancelled before its first check-in gets no new key by asking again", async () => {
    await withCustomer(async (query, a) => {
      const request = randomUUID();
      await enrol(query, codeOf(orgA), request);
      const [pc] = await query("select id from public.pcs where enrol_request_id = $1", [request]);
      await as(query, a.people.admin.signIn, () => query("select public.pc_key_cancel($1)", [pc!.id]));
      expect(await deviceRefusal(query, enrolCall, [request, codeOf(orgA), ...pcFacts])).toBe("expired");
    });
  });

  it("cancelling holds the PC and renewing holds the customer, so neither can cross with another call", async () => {
    await trial(pool, async (query) => {
      // Rows that are really saved, so a second connection can see them.
      const [demo] = await query<{ customer: string; person: string; pc: string }>(
        `select e.id as customer, u.id as person, p.id as pc
          from public.entities e
          join public.users u on u.entity_id = e.id and u.user_number = '40128301'
          join public.pcs p on p.entity_id = e.id and p.number = 'PC-001'
          where e.org_id = '4820193756'`,
      );
      const signIn = randomUUID();
      await query("insert into auth.users (id, email) values ($1, 'lock-test@example.com')", [signIn]);
      await query("update public.user_logins set auth_user_id = $1 where user_id = $2", [signIn, demo!.person]);
      await query(
        "insert into public.sessions (entity_id, user_id, auth_session_id, second_step_at) values ($1, $2, $3, now())",
        [demo!.customer, demo!.person, signIn],
      );
      const busy = (table: string, id: string) =>
        trial(pool, (other) =>
          refusal(other, `select from public.${table} where id = $1 for no key update nowait`, [id]),
        );

      expect(await busy("pcs", demo!.pc)).toBeUndefined();
      await as(query, signIn, () => query("select public.pc_key_cancel($1)", [demo!.pc]));
      expect(await busy("pcs", demo!.pc)).toContain("could not obtain lock");
      expect(await busy("entities", demo!.customer)).toBeUndefined();
      await as(query, signIn, () => query("select public.enrolment_code_renew()"));
      expect(await busy("entities", demo!.customer)).toContain("could not obtain lock");
    });
  });

  it("a customer has one working code", async () => {
    await withCustomer(async (query, a) => {
      const second = "insert into public.enrolment_codes (entity_id, code_hash) values ($1, 'second')";
      expect(await refusal(query, second, [a.id])).toContain("enrolment_codes_one_working");
    });
  });

  it("a Manager can't cancel a key or renew the code, and nobody can cancel another customer's", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      const attempt = (person: Person, sql: string, values: unknown[] = []) =>
        as(query, person.signIn, () => refusal(query, sql, values));
      for (const person of [a.people.manager, a.people.auditor, a.people.employee]) {
        expect(await attempt(person, "select public.pc_key_cancel($1)", [a.pcs.employee])).toBe("forbidden");
        expect(await attempt(person, "select public.enrolment_code_renew()")).toBe("forbidden");
      }
      expect(await attempt(a.people.owner, "select public.pc_key_cancel($1)", [b.pcs.employee])).toBe("not_found");
      expect(await as(query, null, () => refusal(query, "select public.enrolment_code_renew()"))).toContain(
        "permission denied",
      );
    });
  });

  it("a new code works at once, the old one stops, and the code is written nowhere", async () => {
    await withCustomer(async (query, a) => {
      const code = await as(
        query,
        a.people.admin.signIn,
        async () => (await query<{ code: string }>("select public.enrolment_code_renew() as code"))[0]!.code,
      );
      // It travels in a file name, so only letters and digits.
      expect(code).toMatch(/^[a-z0-9]{26,}$/);
      expect(await deviceRefusal(query, enrolCall, [randomUUID(), codeOf(orgA), ...pcFacts])).toBe("expired");
      await enrol(query, code);
      const written = [
        ...(await query("select * from public.enrolment_codes where entity_id = $1", [a.id])),
        ...(await query("select * from public.audit_log where entity_id = $1", [a.id])),
      ];
      expect(JSON.stringify(written)).toContain("Installer code renewed");
      expect(JSON.stringify(written)).not.toContain(code);
    });
  });

  it("nobody can read a key's or a code's fingerprint, or a PC's join request", async () => {
    await withCustomer(async (query, a) => {
      for (const sql of [
        "select key_hash from public.device_keys",
        "select code_hash from public.enrolment_codes",
        "select enrol_request_id from public.pcs",
      ])
        for (const signIn of [a.people.owner.signIn, null])
          expect(await as(query, signIn, () => refusal(query, sql)), sql).toContain("permission denied");
    });
  });
});

describe("who sees which PC", () => {
  it("Super Admin and Admin see all, a Manager their people's, others by viewing scope, an Employee none", async () => {
    await withCustomer(async (query, a) => {
      const all = Object.values(a.pcs).sort();
      expect(await theirPcs(query, a.people.owner)).toEqual(all);
      expect(await theirPcs(query, a.people.admin)).toEqual(all);
      expect(await theirPcs(query, a.people.manager)).toEqual([a.pcs.employee]);
      expect(await theirPcs(query, a.people.employee)).toEqual([]);
      expect(await theirPcs(query, a.people.auditor)).toEqual([]);
      await query(
        "insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id) values ($1, $2, 'include', 'area', $3)",
        [a.id, a.managerScope, a.areas.stores],
      );
      expect(await theirPcs(query, a.people.manager)).toEqual([a.pcs.employee, a.pcs.stores].sort());
    });
  });

  it("a person hidden by an exception hides their PC, its events and its alerts, even in an Area that is seen", async () => {
    await withCustomer(async (query, a) => {
      for (const [side, kind, target] of [
        ["include", "area", a.areas.stores],
        ["exclude", "person", a.people.employee.id],
      ])
        await query(
          "insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id) values ($1, $2, $3, $4, $5)",
          [a.id, a.managerScope, side, kind, target],
        );
      expect(await theirPcs(query, a.people.manager)).toEqual([a.pcs.stores]);
      await as(query, a.people.manager.signIn, async () => {
        for (const table of ["pc_events", "alerts"])
          expect(await query(`select pc_id from public.${table}`), table).toEqual([{ pc_id: a.pcs.stores }]);
      });
    });
  });

  it("a role without the right sees no PC, and one without alerts sees no alert", async () => {
    await withCustomer(async (query, a) => {
      const seen = (table: string) =>
        as(query, a.people.manager.signIn, () => query(`select from public.${table}`)).then((rows) => rows.length);
      expect([await seen("pcs"), await seen("pc_events"), await seen("alerts")]).toEqual([1, 1, 1]);
      await query("delete from public.role_permissions where entity_id = $1 and permission = 'alerts.view'", [a.id]);
      expect([await seen("pcs"), await seen("pc_events"), await seen("alerts")]).toEqual([1, 1, 0]);
      await query("delete from public.role_permissions where entity_id = $1 and permission = 'pcs.view'", [a.id]);
      expect([await seen("pcs"), await seen("pc_events"), await seen("alerts")]).toEqual([0, 0, 0]);
    });
  });
});

describe("a PC's own rules", () => {
  it("in use it has a use, an owner and an Area, and only a Personal PC has a person", async () => {
    await withCustomer(async (query, a) => {
      const set = (change: string, pc: string) => refusal(query, `update public.pcs set ${change} where id = $1`, [pc]);
      expect(await set("seat_state = 'ok'", a.pcs.unassigned)).toContain("violates check constraint");
      expect(await set("area_id = null, location_id = null", a.pcs.stores)).toContain("violates check constraint");
      expect(await set(`person_id = '${a.people.employee.id}'`, a.pcs.stores)).toContain("violates check constraint");
      expect(await set("person_id = null", a.pcs.employee)).toContain("violates check constraint");
    });
  });
});

describe("a big customer", () => {
  it("lists 2,000 PCs with their people and places inside a second, for an Admin and for a Manager", async () => {
    await withCustomer(async (query, a) => {
      await query(
        `insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status)
         select entity_id, app.new_user_number(), 'Person', n::text, role_id, home_location_id, area_id, 'active'
         from public.users cross join generate_series(1, 500) n where id = $1`,
        [a.people.employee.id],
      );
      await query(
        `insert into public.areas (entity_id, location_id, name) select $1, $2, 'Area ' || n from generate_series(1, 300) n`,
        [a.id, a.locations.head],
      );
      // A seat for each of them. Without it 2,000 alerts are raised first, and those took longer than the list itself.
      await query("update public.subscriptions set pc_seats = 3000 where entity_id = $1 and status = 'active'", [a.id]);
      await query(
        `insert into public.pcs (entity_id, sequence, windows_name, windows_version, program_version, seat_state, pc_use,
           ownership, location_id, area_id)
         select $1, 100 + n, 'BIG', '10.0', '0.1.0', 'ok', 'shared', 'company', $2, $3 from generate_series(1, 2000) n`,
        [a.id, a.locations.head, a.areas.sales],
      );
      // The live database counts its rows by itself, but not inside a trial. Without the counts it reads the areas again
      // for each PC, up to all 303 of them, as their random numbers fall.
      await query("analyze public.users, public.areas, public.locations, public.pcs");
      await query("set local statement_timeout = '1s'");
      for (const person of [a.people.admin, a.people.manager]) {
        const [seen] = await as(query, person.signIn, () =>
          query(
            `select count(*)::int as pcs, count(l.name)::int as placed from public.pcs p
             left join public.areas ar on ar.id = p.area_id left join public.locations l on l.id = ar.location_id
             left join public.users u on u.id = p.person_id where p.windows_name = 'BIG'`,
          ),
        );
        expect(seen).toEqual({ pcs: 2000, placed: 2000 });
      }
      await query("set local statement_timeout = 0");
      expect(
        await query("select seat_state, count(*)::int as pcs from public.pcs where windows_name = 'BIG' group by 1"),
      ).toEqual([{ seat_state: "ok", pcs: 2000 }]);
    });
  }, 20_000); // Making 2,000 PCs takes seconds. The lists themselves still have one second each.
});

describe("Demo Exports", () => {
  it("has the prototype's 30 PCs, and a seat for the next one to join, which is PC-031", async () => {
    await trial(pool, async (query) => {
      const [demo] = await query<{ id: string }>("select id from public.entities where is_demo");
      const pcs = await query<{ number: string; seat_state: string }>(
        "select number, seat_state from public.pcs where entity_id = $1 order by sequence",
        [demo!.id],
      );
      expect(pcs).toHaveLength(30);
      expect(pcs.filter((pc) => pc.seat_state !== "ok")).toEqual([{ number: "PC-028", seat_state: "unassigned" }]);
      const [free] = await query("select pc_seats - 29 as seats from public.subscriptions where entity_id = $1", [
        demo!.id,
      ]);
      expect(free).toEqual({ seats: 2 });
      await query(
        "insert into public.enrolment_codes (entity_id, code_hash) values ($1, app.fingerprint('demo-test'))",
        [demo!.id],
      );
      await enrol(query, "demo-test");
      expect(await query("select from public.pcs where number = 'PC-031' and entity_id = $1", [demo!.id])).toHaveLength(
        1,
      );
    });
  });
});
