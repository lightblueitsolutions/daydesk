import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, createPool, refusal, trial, type Query, type Row } from "./client";
import { demoAsInThePrototype } from "./demo-seats";
import { ask, createProductAdmin, type ProductAdmin } from "./product-admin";
import { createCustomer, keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const withBoth = (work: (query: Query, admin: ProductAdmin, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => {
    const admin = await createProductAdmin(query);
    await work(query, admin, await createCustomer(query, "Customer A", "7302948156"));
  });

const paidSeats = (query: Query, a: Customer, devices: number, work = 5) =>
  query("update public.subscriptions set device_seats = $2, work_seats = $3 where entity_id = $1", [
    a.id,
    devices,
    work,
  ]);
/** A device that is set up and asks for a seat, as assigning one does. */
const setUp = async (query: Query, a: Customer, name: string) => {
  const [device] = await query<{ id: string }>(
    `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, device_use, ownership,
       location_id, area_id)
     values ($1, app.next_number($1, 'device'), $2, '10.0.19045', '0.1.0', 'shared', 'company', $3, $4) returning id`,
    [a.id, name, a.locations.head, a.areas.stores],
  );
  await query("update public.devices p set seat_state = app.seat_for(p, p.device_use) where id = $1", [device!.id]);
  return device!.id;
};
const seatOf = async (query: Query, device: string) =>
  (await query<{ seat_state: string }>("select seat_state from public.devices where id = $1", [device]))[0]!.seat_state;
const emails = (query: Query, event: string) =>
  query<{ user_id: string; admin_id: string; facts: Row }>(
    "select user_id, admin_id, facts from app.outbox where event = $1 order by facts ->> 'number'",
    [event],
  );
const requestSeats = (query: Query, person: Person, devices: number, work: number, id: string = randomUUID()) =>
  as(query, person.signIn, async () => {
    const [row] = await query<{ number: string }>("select public.seats_request($1, $2, $3) as number", [
      id,
      devices,
      work,
    ]);
    return { id, number: row!.number };
  });
const decide = (query: Query, admin: ProductAdmin, id: string, approve: boolean) =>
  ask(query, "seats_decide($1, $2, $3)", [admin.session, id, approve]);

describe("the Subscription page", () => {
  type Shown = {
    devices_used: number;
    devices_waiting: number;
    work_used: number;
    monthly_total: number;
    paid_until: string | null;
    overdue: boolean;
    requests: { number: string; state: string; by: string }[];
  };
  const shown = async (query: Query) =>
    (await query<{ page: Shown | null }>("select public.subscription() as page"))[0]!.page;

  it("counts what is used and what it costs, for the Super Admin's own company", async () => {
    await withBoth(async (query, _admin, a) => {
      await createCustomer(query, "Customer B", "7302948157");
      await paidSeats(query, a, 3, 6);
      await query(
        "update public.subscriptions set device_price = 450, work_price = 90.5, discount_percent = 10 where entity_id = $1",
        [a.id],
      );
      await setUp(query, a, "TEST-04");
      await setUp(query, a, "TEST-05");
      const { number } = await requestSeats(query, a.people.owner, 2, 1);
      await query("delete from public.payments where entity_id = $1", [a.id]);
      await query(
        `insert into public.payments (entity_id, subscription_id, invoice_number, amount, currency, due_on, covers_until,
           paid_on, reference, status)
         select entity_id, id, 'T-' || n, 100, 'INR', app.today() - 40 + n, app.today() + n, app.today(), 'UTR-1', 'paid'
         from public.subscriptions, generate_series(1, 2) n where entity_id = $1`,
        [a.id],
      );
      const [{ people, until }] = (await query<{ people: number; until: string }>(
        `select count(*)::int as people, (app.today() + 2)::text as until from public.users
         where entity_id = $1 and has_work_login and status in ('invited', 'active')`,
        [a.id],
      )) as [{ people: number; until: string }];
      await as(query, a.people.owner.signIn, async () => {
        expect(await shown(query)).toMatchObject({
          devices_used: 3,
          devices_waiting: 1,
          work_used: people,
          // (3 x 450 + 6 x 90.50) less 10%
          monthly_total: 1703.7,
          paid_until: until,
          requests: [
            { number: "SR-900" },
            { number, state: "waiting", by: "owner Test", device_seats: 2, work_seats: 1 },
          ],
        });
      });
    });
  });

  it("says when an invoice is late, and is empty without a plan", async () => {
    await withBoth(async (query, _admin, a) => {
      await query("delete from public.payments where entity_id = $1", [a.id]);
      const ask = () => as(query, a.people.owner.signIn, () => shown(query));
      expect(await ask()).toMatchObject({ overdue: false, paid_until: null });
      await query(
        `insert into public.payments (entity_id, subscription_id, invoice_number, amount, currency, due_on, covers_until)
         select entity_id, id, 'LATE', 100, 'INR', app.today() - 1, app.today() + 30 from public.subscriptions
         where entity_id = $1`,
        [a.id],
      );
      expect(await ask()).toMatchObject({ overdue: true, paid_until: null });
      await query("update public.subscriptions set status = 'cancelled' where entity_id = $1", [a.id]);
      expect(await ask()).toBeNull();
    });
  });

  it("is closed to everyone else", async () => {
    await withBoth(async (query, _admin, a) => {
      for (const person of [a.people.admin, a.people.manager, a.people.employee])
        await as(query, person.signIn, async () => {
          expect(await refusal(query, "select public.subscription()")).toBe("forbidden");
        });
    });
  });
});

describe("Device seats", () => {
  it("a device beyond the paid seats waits, records nothing, and the Super Admin is told once", async () => {
    await withBoth(async (query, _admin, a) => {
      await paidSeats(query, a, 3);
      const third = await setUp(query, a, "TEST-04");
      const fourth = await setUp(query, a, "TEST-05");
      const fifth = await setUp(query, a, "TEST-06");
      expect([await seatOf(query, third), await seatOf(query, fourth)]).toEqual(["ok", "waiting"]);
      const record = async (device: string) =>
        (
          await query<{ record: boolean }>(
            "select (app.device_settings(p) ->> 'record')::boolean as record from public.devices p where id = $1",
            [device],
          )
        )[0]!.record;
      expect(await record(third)).toBe(true);
      expect(await record(fourth)).toBe(false);
      const alerts = await query("select device_id from public.alerts where type = 'seat_waiting' order by device_id");
      expect(alerts.map((row) => row.device_id).sort()).toEqual([fourth, fifth].sort());
      expect((await emails(query, "seat_waiting")).map((row) => row.user_id)).toEqual([a.people.owner.id]);
    });
  });

  it("a free seat goes to the waiting device with the lowest number", async () => {
    await withBoth(async (query, _admin, a) => {
      await paidSeats(query, a, 2);
      const third = await setUp(query, a, "TEST-04");
      const fourth = await setUp(query, a, "TEST-05");
      await query("update public.devices set seat_state = 'unassigned' where id = $1", [a.devices.stores]);
      expect([await seatOf(query, third), await seatOf(query, fourth)]).toEqual(["ok", "waiting"]);
      await query("delete from public.devices where id = $1", [third]);
      expect(await seatOf(query, fourth)).toBe("ok");
    });
  });

  it("more paid seats start waiting devices at once; fewer stop the newest", async () => {
    await withBoth(async (query, _admin, a) => {
      await paidSeats(query, a, 2);
      const third = await setUp(query, a, "TEST-04");
      await paidSeats(query, a, 3);
      expect(await seatOf(query, third)).toBe("ok");
      await paidSeats(query, a, 2);
      expect(await seatOf(query, third)).toBe("waiting");
      expect(await seatOf(query, a.devices.employee)).toBe("ok");
    });
  });

  it("the seats of another customer count for nothing", async () => {
    await withBoth(async (query, _admin, a) => {
      const b = await createCustomer(query, "Customer B", "9180573624");
      await paidSeats(query, a, 2);
      await paidSeats(query, b, 50);
      expect(await seatOf(query, await setUp(query, a, "TEST-04"))).toBe("waiting");
    });
  });
});

describe("asking for seats", () => {
  it("a Super Admin asks once for each press, and nobody else can", async () => {
    await withBoth(async (query, admin, a) => {
      const first = await requestSeats(query, a.people.owner, 3, 0);
      expect((await requestSeats(query, a.people.owner, 3, 0, first.id)).number).toBe("SR-01");
      expect((await requestSeats(query, a.people.owner, 0, 2)).number).toBe("SR-02");
      const seen = await as(query, a.people.owner.signIn, () =>
        query(
          "select number, device_seats, work_seats, state from public.seat_requests where sequence < 900 order by sequence",
        ),
      );
      expect(seen).toEqual([
        { number: "SR-01", device_seats: 3, work_seats: 0, state: "waiting" },
        { number: "SR-02", device_seats: 0, work_seats: 2, state: "waiting" },
      ]);
      for (const person of [a.people.admin, a.people.employee]) {
        const refused = await as(query, person.signIn, () =>
          refusal(query, "select public.seats_request(gen_random_uuid(), 1, 0)"),
        );
        expect(refused).toMatch(/^forbidden/);
        const others = await as(query, person.signIn, () => query("select from public.seat_requests"));
        expect(others).toHaveLength(0);
      }
      const [log] = await query(
        "select action, detail from public.audit_log where action = 'Seats requested' order by created_at limit 1",
      );
      expect(log).toEqual({
        action: "Seats requested",
        detail: "SR-01: 3 monitored device seats, 0 shared device seats, 0 Work seats",
      });
      expect((await emails(query, "seats_requested")).map((row) => [row.admin_id, row.facts])).toEqual([
        [admin.id, { number: "SR-01", company: "Customer A", device_seats: 3, shared_seats: 0, work_seats: 0 }],
        [admin.id, { number: "SR-02", company: "Customer A", device_seats: 0, shared_seats: 0, work_seats: 2 }],
      ]);
    });
  });

  it("refuses nothing, too many, seats the plan doesn't have, and a sixth open request", async () => {
    await withBoth(async (query, _admin, a) => {
      const tries = (devices: number, work: number) =>
        as(query, a.people.owner.signIn, () =>
          refusal(query, "select public.seats_request(gen_random_uuid(), $1, $2)", [devices, work]),
        );
      expect(await tries(0, 0)).toBe("invalid: device_seats");
      expect(await tries(-1, 2)).toBe("invalid: device_seats");
      expect(await tries(1, 10001)).toBe("invalid: work_seats");
      await query("update public.subscriptions set plan = 'monitoring', work_seats = 0 where entity_id = $1", [a.id]);
      expect(await tries(1, 1)).toBe("invalid: work_seats");
      for (let i = 0; i < 5; i++) await requestSeats(query, a.people.owner, 1, 0);
      expect(await tries(1, 0)).toBe("limit_reached");
    });
  });

  it("an approval adds the seats to this term and the next, and waiting devices start", async () => {
    await withBoth(async (query, admin, a) => {
      await paidSeats(query, a, 2);
      await ask(query, "customer_renew($1, $2, $3, 1)", [admin.session, randomUUID(), a.id]);
      const waiting = await setUp(query, a, "TEST-04");
      const { id } = await requestSeats(query, a.people.owner, 3, 4);
      const { rows } = await ask<{ rows: Row[] }>(query, "console_seat_requests($1, 1)", [admin.session]);
      expect(rows[0]).toMatchObject({
        number: "SR-01",
        customer: "Customer A",
        device_seats: 3,
        work_seats: 4,
        state: "waiting",
      });
      expect(JSON.stringify(rows)).not.toContain("owner");
      await decide(query, admin, id, true);
      expect(
        await query("select device_seats, work_seats from public.subscriptions where entity_id = $1", [a.id]),
      ).toEqual([
        { device_seats: 5, work_seats: 9 },
        { device_seats: 5, work_seats: 9 },
      ]);
      expect(await seatOf(query, waiting)).toBe("ok");
      expect((await emails(query, "seats_approved"))[0]).toMatchObject({
        user_id: a.people.owner.id,
        facts: { number: "SR-01", device_seats: 3, work_seats: 4 },
      });
      // Pressing again adds nothing, and the other answer comes too late.
      await decide(query, admin, id, true);
      expect(
        await asServer(query, () => refusal(query, "select public.seats_decide($1, $2, false)", [admin.session, id])),
      ).toBe("in_use");
      expect(
        await query("select state from public.seat_requests where sequence < 900 and entity_id = $1", [a.id]),
      ).toEqual([{ state: "approved" }]);
      expect(
        await query("select distinct device_seats from public.subscriptions where entity_id = $1", [a.id]),
      ).toEqual([{ device_seats: 5 }]);
      expect(
        await query("select from public.audit_log where entity_id = $1 and action = 'Seats approved'", [a.id]),
      ).toHaveLength(1);
    });
  });

  it("Demo Exports as in the prototype: one device waits, and the request that is decided gives it a seat", async () => {
    await withBoth(async (query, admin) => {
      for (const step of demoAsInThePrototype) await query(step);
      const { rows } = await ask<{ rows: Row[] }>(query, "console_seat_requests($1, 1)", [admin.session]);
      const demo = rows.filter((row) => row.customer === "Demo Exports Private Limited");
      expect(demo.map((row) => [row.number, row.state])).toEqual([
        ["SR-07", "waiting"],
        ["SR-06", "approved"],
      ]);
      const waiting = async () =>
        (
          await query("select number from public.devices where entity_id = $1 and seat_state = 'waiting'", [
            demo[0]!.customer_id,
          ])
        ).map((row) => row.number);
      await query("select app.job_subscription()");
      expect(await waiting()).toEqual(["DEV-029"]);
      await decide(query, admin, demo[0]!.id as string, true);
      expect(await waiting()).toEqual([]);
    });
  });

  it("a refusal changes no seats and tells the Super Admin", async () => {
    await withBoth(async (query, admin, a) => {
      const { id } = await requestSeats(query, a.people.owner, 3, 0);
      await decide(query, admin, id, false);
      expect(
        await query("select state from public.seat_requests where sequence < 900 and entity_id = $1", [a.id]),
      ).toEqual([{ state: "declined" }]);
      expect(await query("select device_seats from public.subscriptions where entity_id = $1", [a.id])).toEqual([
        { device_seats: 10 },
      ]);
      expect(await emails(query, "seats_declined")).toHaveLength(1);
    });
  });

  it("says whether a new Work login still has a paid seat", async () => {
    await withBoth(async (query, _admin, a) => {
      const free = async () =>
        (await query<{ free: boolean }>("select app.work_seat_free($1) as free", [a.id]))[0]!.free;
      await paidSeats(query, a, 10, 8);
      expect(await free()).toBe(true);
      await paidSeats(query, a, 10, 7);
      expect(await free()).toBe(false);
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.auditor.id]);
      expect(await free()).toBe(true);
    });
  });
});

describe("an unpaid invoice", () => {
  /** An open invoice that was due so many days ago, with the reminders sent that belong to the days before today. */
  const owe = async (query: Query, a: Customer, daysAgo: number, { reminded = true, enteredToday = false } = {}) => {
    const lastReminder = [7, 4, 1].find((day) => day < daysAgo);
    const [made] = await query<{ id: string }>(
      `insert into public.payments (entity_id, subscription_id, invoice_number, amount, currency, due_on, covers_until,
         created_at, reminded_on)
       select $1, id, 'DD-9', 5500, 'INR', app.today() - $2::int, app.today() + 20,
         case when $3 then now() else now() - make_interval(days => $2 + 10) end, app.today() - $2::int + $4::int
       from public.subscriptions where entity_id = $1 returning id`,
      [a.id, daysAgo, enteredToday, reminded ? lastReminder : null],
    );
    return made!.id;
  };
  const morning = (query: Query) => query("select app.job_subscription()");
  const status = async (query: Query, a: Customer) =>
    (await query<{ status: string }>("select status from public.entities where id = $1", [a.id]))[0]!.status;
  const notices = (query: Query, person: Person) =>
    as(query, person.signIn, async () => {
      const [row] = await query<{ list: { id: string; text: string }[] }>("select public.notices() as list");
      return row!.list.map((notice) => notice.text);
    });

  it.each([
    [0, null, "active"],
    [
      1,
      "Your DayDesk invoice is 1 day overdue. Pay within 6 days to avoid a lock. Everything works until then.",
      "active",
    ],
    [
      4,
      "Your DayDesk invoice is 4 days overdue. Pay within 3 days to avoid a lock. Everything works until then.",
      "active",
    ],
    [
      6,
      "Your DayDesk invoice is 6 days overdue. Pay within 1 day to avoid a lock. Everything works until then.",
      "active",
    ],
    [7, "Your DayDesk invoice is 7 days overdue. Pay today to avoid a lock. Everything works until then.", "active"],
    [8, null, "locked"],
  ])("%i days late", async (days, words, after) => {
    await withBoth(async (query, _admin, a) => {
      await owe(query, a, days);
      if (days < 8) {
        expect(await notices(query, a.people.owner)).toEqual(words ? [words] : []);
        // Nobody else hears about the company's bills.
        expect(await notices(query, a.people.admin)).toEqual([]);
      }
      await morning(query);
      expect(await status(query, a)).toBe(after);
      expect(await emails(query, "invoice_reminder")).toHaveLength([1, 4, 7].includes(days) ? 1 : 0);
      expect(await emails(query, "account_locked")).toHaveLength(days > 7 ? 1 : 0);
      await morning(query);
      expect((await emails(query, "invoice_reminder")).length).toBeLessThanOrEqual(1);
      expect((await emails(query, "account_locked")).length).toBeLessThanOrEqual(1);
    });
  });

  it("one that is entered after its due day still gives 7 days", async () => {
    await withBoth(async (query, _admin, a) => {
      await owe(query, a, 9, { reminded: false, enteredToday: true });
      await morning(query);
      expect(await status(query, a)).toBe("active");
      expect(await notices(query, a.people.owner)).toEqual([
        "Your DayDesk invoice is 9 days overdue. Pay within 7 days to avoid a lock. Everything works until then.",
      ]);
    });
  });

  it("a reminder that was missed goes out the next morning, and nobody is locked without one", async () => {
    await withBoth(async (query, _admin, a) => {
      const invoice = await owe(query, a, 5, { reminded: false });
      await morning(query);
      await morning(query);
      expect(await emails(query, "invoice_reminder")).toHaveLength(1);
      await query("update public.payments set due_on = app.today() - 12, reminded_on = null where id = $1", [invoice]);
      await morning(query);
      await morning(query);
      expect(await status(query, a)).toBe("active");
      expect((await emails(query, "invoice_reminder")).at(-1)!.facts).toMatchObject({ days_left: 0 });
      await query("update public.payments set reminded_on = app.today() - 1 where id = $1", [invoice]);
      await morning(query);
      expect(await status(query, a)).toBe("locked");
    });
  });

  it("locks in both activity logs, and paying opens the company again at once", async () => {
    await withBoth(async (query, admin, a) => {
      const invoice = await owe(query, a, 8);
      await morning(query);
      for (const [table, name] of [
        ["platform_audit", "admin_name"],
        ["audit_log", "actor_name"],
      ])
        expect(
          await query(
            `select ${name} as who from public.${table} where entity_id = $1 and action = 'Customer locked'`,
            [a.id],
          ),
        ).toEqual([{ who: "DayDesk" }]);
      await ask(query, "payment_record($1, $2, $3)", [
        admin.session,
        randomUUID(),
        { payment_id: invoice, paid_on: "2026-12-20", reference: "NEFT 9" },
      ]);
      expect(await status(query, a)).toBe("active");
      await morning(query);
      expect(await status(query, a)).toBe("active");
    });
  });

  it("a customer unlocked by hand gets 7 more days", async () => {
    await withBoth(async (query, admin, a) => {
      await owe(query, a, 20);
      await morning(query);
      await ask(query, "customer_unlock($1, $2)", [admin.session, a.id]);
      await morning(query);
      expect(await status(query, a)).toBe("active");
      expect(await notices(query, a.people.owner)).toEqual([
        "Your DayDesk invoice is 20 days overdue. Pay within 7 days to avoid a lock. Everything works until then.",
      ]);
      await query(
        "update public.payments set grace_from = grace_from - 8, reminded_on = app.today() - 1 where entity_id = $1",
        [a.id],
      );
      await morning(query);
      expect(await status(query, a)).toBe("locked");
    });
  });

  it("Devices go on recording for 15 days after the lock, then stop, and start again when it is paid", async () => {
    await withBoth(async (query, _admin, a) => {
      const record = async () =>
        (
          await query<{ record: boolean }>(
            "select (app.device_settings(p) ->> 'record')::boolean as record from public.devices p where id = $1",
            [a.devices.employee],
          )
        )[0]!.record;
      const lockedFor = (days: number) =>
        query("update public.entities set status = 'locked', locked_at = now() - $2 * interval '1 day' where id = $1", [
          a.id,
          days,
        ]);
      await lockedFor(14.9);
      expect(await record()).toBe(true);
      await lockedFor(15);
      expect(await record()).toBe(false);
      await query("update public.entities set status = 'active', locked_at = null where id = $1", [a.id]);
      expect(await record()).toBe(true);
    });
  });
});

describe("what was recorded around a lock", () => {
  it("a device says only that it is there once the 15 days are over", async () => {
    await withBoth(async (query, _admin, a) => {
      await query("update public.devices set device_use = 'multi_user' where id = $1", [a.devices.stores]);
      const send = (account: string) =>
        as(query, null, async () => {
          const key = keyOf("7302948156", "stores");
          await query("select public.device_check_in($1, 0, '0.2.0', now(), $2)", [
            key,
            JSON.stringify({ name: account, fingerprint: printOf(account) }),
          ]);
          await query(
            "select public.device_upload_batch(device_key => $1, batch_id => gen_random_uuid(), events => '[]', hardware => $2)",
            [key, JSON.stringify({ windows: `Windows of ${account}` })],
          );
        });
      const kept = () =>
        query(
          `select (select count(*)::int from public.device_accounts where device_id = $1) as accounts,
             (select count(*)::int from public.device_hardware where device_id = $1) as hardware,
             (select count(*)::int from public.alerts where device_id = $1) as alerts`,
          [a.devices.stores],
        );
      const lock = (days: number) =>
        query(
          "update public.entities set status = 'locked', locked_at = now() - make_interval(days => $2) where id = $1",
          [a.id, days],
        );
      const before = await kept();
      await lock(20);
      await send("PC\\someone");
      expect(await kept()).toEqual(before);
      expect(
        await query("select signed_in_account_id, last_seen_at = now() as seen from public.devices where id = $1", [
          a.devices.stores,
        ]),
      ).toEqual([{ signed_in_account_id: null, seen: true }]);
      await lock(10);
      await send("PC\\someone");
      expect(await kept()).not.toEqual(before);
    });
  });

  it("seats that were paid for meanwhile count as soon as the company opens again", async () => {
    await withBoth(async (query, admin, a) => {
      await paidSeats(query, a, 2);
      const waiting = await setUp(query, a, "TEST-04");
      await query("update public.entities set status = 'locked', locked_at = now() where id = $1", [a.id]);
      // As when a new term begins: the day comes, and no row changes.
      await query("alter table public.subscriptions disable trigger paid_seats_changed");
      await paidSeats(query, a, 3);
      await query("alter table public.subscriptions enable trigger paid_seats_changed");
      expect(await seatOf(query, waiting)).toBe("waiting");
      await ask(query, "customer_unlock($1, $2)", [admin.session, a.id]);
      expect(await seatOf(query, waiting)).toBe("ok");
    });
  });

  it("is kept up to 15 days after the lock, whenever it arrives, and not after that", async () => {
    await withBoth(async (query, _admin, a) => {
      await query(
        "update public.entities set status = 'locked', locked_at = now() - interval '16 days' where id = $1",
        [a.id],
      );
      const credited = async (ago: string) =>
        (
          await query("select from app.credit($1, $2, now() - $3::interval)", [
            a.devices.employee,
            printOf("employee"),
            ago,
          ])
        ).length;
      expect(await credited("1 day 1 minute")).toBe(1);
      expect(await credited("23 hours")).toBe(0);
    });
  });
});

describe("the scheduled jobs", () => {
  /** Whether the scheduler would start a job, when it last finished at one time and it is another time now, in India. */
  const starts = async (query: Query, job: string, last: string, now: string) =>
    (
      await query<{ due: boolean }>(
        "select app.job_is_due($1, $2::timestamp at time zone 'Asia/Kolkata', $3::timestamp at time zone 'Asia/Kolkata') as due",
        [job, last, now],
      )
    )[0]!.due;

  it.each([
    ["subscription", "2026-12-22 06:00:30", "2026-12-23 05:59", false],
    ["subscription", "2026-12-22 06:00:30", "2026-12-23 06:00", true],
    ["subscription", "2026-12-23 06:00:10", "2026-12-23 23:00", false],
    ["subscription", "2026-12-20 06:00:10", "2026-12-23 02:00", true],
    ["usage", "2026-12-22 03:00:30", "2026-12-23 02:59", false],
    ["usage", "2026-12-22 03:00:30", "2026-12-23 03:00", true],
    ["rollout", "2026-12-23 10:00", "2026-12-23 10:14", false],
    ["rollout", "2026-12-23 10:00", "2026-12-23 10:15", true],
    ["summaries", "2026-12-23 10:00", "2026-12-23 10:01", true],
    ["day_close", "2026-12-23 10:00", "2026-12-23 10:04", false],
    ["day_close", "2026-12-23 10:00", "2026-12-23 10:05", true],
    ["slices", "2026-12-23 10:00", "2026-12-24 09:59", false],
    ["slices", "2026-12-23 10:00", "2026-12-24 10:00", true],
  ])("%s, last done at %s, at %s: %s", async (job, last, now, due) => {
    await trial(pool, async (query) => expect(await starts(query, job, last, now)).toBe(due));
  });

  it("run with the others, and none of them reports a problem", async () => {
    await withBoth(async (query) => {
      expect(await ask(query, "jobs_run()")).toEqual([]);
      const jobs = await query("select name from app.jobs where last_done_at = now() order by name");
      expect(jobs.map((job) => job.name)).toEqual([
        "alerts",
        "budgets",
        "day_close",
        "day_summaries",
        "digests",
        "due_tasks",
        "estimates",
        "exports",
        "files",
        "live",
        "notifications",
        "patterns",
        "recordings",
        "recurring",
        "report_schedules",
        "retention",
        "rollout",
        "rules",
        "slices",
        "subscription",
        "summaries",
        "task_checks",
        "uninstalls",
        "usage",
        "usual_lunch",
        "verdicts",
        "work_timers",
      ]);
    });
  });
});

describe("usage totals", () => {
  it("are kept once for each day and customer", async () => {
    await withBoth(async (query, _admin, a) => {
      await query("delete from public.usage_events where entity_id = $1", [a.id]);
      await query("update public.devices set last_seen_at = now() - interval '2 hours' where id = $1", [
        a.devices.employee,
      ]);
      await query("update public.devices set last_seen_at = now() - interval '30 hours' where id = $1", [
        a.devices.stores,
      ]);
      for (let i = 0; i < 2; i++) await query("select app.job_usage()");
      expect(
        await query(
          "select day = app.today() - 1 as yesterday, devices_reporting from public.usage_events where entity_id = $1",
          [a.id],
        ),
      ).toEqual([{ yesterday: true, devices_reporting: 1 }]);
    });
  });
});

describe("the email queue", () => {
  it("hands an email out with the person's address of that moment, twice at most, and forgets it once sent", async () => {
    await withBoth(async (query, admin, a) => {
      await query("delete from app.outbox");
      const first = await requestSeats(query, a.people.owner, 1, 0);
      await decide(query, admin, first.id, false);
      await query("update public.user_logins set email = 'new@example.com' where user_id = $1", [a.people.owner.id]);
      type Waiting = { id: string; event: string; email: string; name: string; company: string; facts: Row };
      const take = () => ask<Waiting[]>(query, "messages_take('{email}')");
      await query("delete from app.outbox where event = 'seats_requested'");
      const [email] = await take();
      expect(email).toMatchObject({
        event: "seats_declined",
        email: "new@example.com",
        name: "owner",
        company: "Customer A",
        facts: { number: "SR-01" },
      });
      expect(await take()).toEqual([]);
      await query("update app.outbox set next_at = now()");
      expect(await take()).toHaveLength(1);
      await query("update app.outbox set next_at = now()");
      expect(await take()).toEqual([]);

      const second = await requestSeats(query, a.people.owner, 1, 0);
      await decide(query, admin, second.id, false);
      await query("delete from app.outbox where event = 'seats_requested'");
      const [next] = await take();
      await ask(query, "message_done($1)", [next!.id]);
      expect(await query("select from app.outbox")).toHaveLength(0);
    });
  });

  it("goes to nobody who has left, and drops what is 2 days old", async () => {
    await withBoth(async (query, admin, a) => {
      await query("delete from app.outbox");
      for (let i = 0; i < 2; i++) {
        const { id } = await requestSeats(query, a.people.owner, 1, 0);
        await decide(query, admin, id, false);
        await query("delete from app.outbox where event = 'seats_requested'");
        if (i === 0) await query("update app.outbox set drop_at = now()");
      }
      expect(await ask<Row[]>(query, "messages_take('{email}')")).toHaveLength(1);
      await query("update app.outbox set next_at = now()");
      // A company always keeps one Super Admin.
      await query("update public.users set role_id = (select role_id from public.users where id = $1) where id = $2", [
        a.people.owner.id,
        a.people.admin.id,
      ]);
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.owner.id]);
      expect(await ask<Row[]>(query, "messages_take('{email}')")).toHaveLength(0);
    });
  });
});
