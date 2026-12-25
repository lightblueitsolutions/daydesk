import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, createPool, refusal, trial, type Query, type Row } from "./client";
import { ask, createProductAdmin, hash, newCustomer, type ProductAdmin } from "./product-admin";
import { createCustomer, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

/** Customer A has a one-person device and a shared one, both with a seat, and a device that nobody has set up. */
const withBoth = (work: (query: Query, a: Customer, admin: ProductAdmin) => Promise<void>) =>
  trial(pool, async (query) => {
    const admin = await createProductAdmin(query);
    await work(query, await createCustomer(query, "Customer A", "7302948156"), admin);
  });

/** `monitored` seats fit every device, `shared` ones only a shared device. */
const paySeats = (query: Query, a: Customer, monitored: number, shared: number) =>
  query("update public.subscriptions set device_seats = $2, shared_seats = $3 where entity_id = $1", [
    a.id,
    monitored,
    shared,
  ]);

type Use = "personal" | "multi_user" | "shared";
const setUp = (query: Query, by: Person, device: string, use: Use, whose: Person | null, area: string) =>
  as(query, by.signIn, () =>
    query("select public.device_assign($1, $2, 'company', $3, $4, null)", [
      device,
      use,
      use === "personal" ? whose!.id : null,
      use === "personal" ? null : area,
    ]),
  );
/** A new device that an Admin sets up on the site. */
const add = async (query: Query, a: Customer, use: Use) => {
  const [device] = await query<{ id: string }>(
    `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, seat_state)
     values ($1, app.next_number($1, 'device'), 'TEST-' || gen_random_uuid(), '10.0.19045', '0.1.0', 'unassigned') returning id`,
    [a.id],
  );
  await setUp(query, a.people.admin, device!.id, use, a.people.lead, a.areas.stores);
  return device!.id;
};
const change = (query: Query, a: Customer, device: string, use: Use) =>
  setUp(query, a.people.admin, device, use, a.people.lead, a.areas.stores);
const seats = async (query: Query, ...devices: string[]) => {
  const rows = await query<{ id: string; seat_state: string }>(
    "select id, seat_state from public.devices where id = any ($1)",
    [devices],
  );
  return devices.map((device) => rows.find(({ id }) => id === device)!.seat_state);
};

describe("a seat for a shared device", () => {
  it("fits only a shared device", async () => {
    await withBoth(async (query, a) => {
      await paySeats(query, a, 1, 2);
      const personal = await add(query, a, "personal");
      const severalPeople = await add(query, a, "multi_user");
      const shared = await add(query, a, "shared");
      expect(await seats(query, personal, severalPeople, shared)).toEqual(["waiting", "waiting", "ok"]);
      // Seats of the right kind start them, the one that came first before the other.
      await paySeats(query, a, 2, 2);
      expect(await seats(query, personal, severalPeople, shared)).toEqual(["ok", "waiting", "ok"]);
      await paySeats(query, a, 3, 2);
      expect(await seats(query, severalPeople)).toEqual(["ok"]);
    });
  });

  it("isn't needed while a seat for a monitored device is free, and what has a seat keeps it", async () => {
    await withBoth(async (query, a) => {
      await paySeats(query, a, 3, 0);
      const shared = await add(query, a, "shared");
      const personal = await add(query, a, "personal");
      expect(await seats(query, a.devices.stores, shared, personal)).toEqual(["ok", "ok", "waiting"]);
      // Seats for shared devices free the others.
      await paySeats(query, a, 3, 1);
      expect(await seats(query, a.devices.stores, shared, personal)).toEqual(["ok", "ok", "ok"]);
      expect(await seats(query, await add(query, a, "shared"))).toEqual(["waiting"]);
    });
  });

  it("fewer of one kind stop the newest devices of that kind", async () => {
    await withBoth(async (query, a) => {
      await paySeats(query, a, 2, 2);
      const personal = await add(query, a, "personal");
      const shared = await add(query, a, "shared");
      expect(await seats(query, personal, shared)).toEqual(["ok", "ok"]);
      await paySeats(query, a, 1, 2);
      expect(await seats(query, a.devices.employee, a.devices.stores, personal, shared)).toEqual([
        "ok",
        "ok",
        "waiting",
        "ok",
      ]);
      await paySeats(query, a, 1, 1);
      expect(await seats(query, a.devices.employee, a.devices.stores, personal, shared)).toEqual([
        "ok",
        "ok",
        "waiting",
        "waiting",
      ]);
    });
  });

  it("goes to nobody without the plan's Monitoring, and a company can pay for shared devices only", async () => {
    await withBoth(async (query, a) => {
      await paySeats(query, a, 0, 2);
      expect(await seats(query, a.devices.employee, a.devices.stores)).toEqual(["waiting", "ok"]);
      expect(
        await refusal(query, "update public.subscriptions set plan = 'work', device_seats = 0 where entity_id = $1", [
          a.id,
        ]),
      ).toContain("subscriptions_check1");
      expect(
        await refusal(query, "update public.subscriptions set shared_seats = 0 where entity_id = $1", [a.id]),
      ).toContain("subscriptions_check1");
    });
  });
});

describe("a device whose use changes", () => {
  it("from shared to one person: it takes a free seat for monitored devices, or waits, and stops nobody else", async () => {
    await withBoth(async (query, a) => {
      await paySeats(query, a, 1, 2);
      const later = await add(query, a, "shared");
      // Its number is lower than the later one's, and it still doesn't take the seat of the employee's device.
      await change(query, a, a.devices.stores, "personal");
      expect(await seats(query, a.devices.employee, a.devices.stores, later)).toEqual(["ok", "waiting", "ok"]);
      expect(
        await query("select from public.alerts where type = 'seat_waiting' and device_id = $1", [a.devices.stores]),
      ).toHaveLength(1);
      // Back to what it was, it goes on at once.
      await change(query, a, a.devices.stores, "shared");
      expect(await seats(query, a.devices.stores)).toEqual(["ok"]);
      await paySeats(query, a, 2, 2);
      await change(query, a, a.devices.stores, "multi_user");
      expect(await seats(query, a.devices.employee, a.devices.stores, later)).toEqual(["ok", "ok", "ok"]);
    });
  });

  it("from shared to one person, on a seat for monitored devices: nothing changes", async () => {
    await withBoth(async (query, a) => {
      await paySeats(query, a, 2, 0);
      await change(query, a, a.devices.stores, "personal");
      expect(await seats(query, a.devices.employee, a.devices.stores)).toEqual(["ok", "ok"]);
    });
  });

  it("from one person to shared: it keeps recording, and its seat goes to one that waits", async () => {
    await withBoth(async (query, a) => {
      await paySeats(query, a, 1, 2);
      const personal = await add(query, a, "personal");
      expect(await seats(query, personal)).toEqual(["waiting"]);
      await change(query, a, a.devices.employee, "shared");
      expect(await seats(query, a.devices.employee, a.devices.stores, personal)).toEqual(["ok", "ok", "ok"]);
    });
  });

  it("changes no bill by itself", async () => {
    await withBoth(async (query, a) => {
      const bill = () =>
        query("select device_seats, shared_seats, device_price, shared_price from public.subscriptions");
      const before = await bill();
      await change(query, a, a.devices.stores, "personal");
      await change(query, a, a.devices.employee, "shared");
      expect(await bill()).toEqual(before);
    });
  });

  it("is told beforehand whether a seat is free", async () => {
    await withBoth(async (query, a) => {
      const free = () =>
        as(
          query,
          a.people.admin.signIn,
          async () => (await query("select public.device_choices() -> 'seatFree' as free"))[0]!.free,
        );
      await paySeats(query, a, 1, 1);
      expect(await free()).toEqual({ monitored: false, any: false });
      await paySeats(query, a, 1, 2);
      expect(await free()).toEqual({ monitored: false, any: true });
      await paySeats(query, a, 2, 0);
      expect(await free()).toEqual({ monitored: true, any: false });
      await paySeats(query, a, 3, 0);
      expect(await free()).toEqual({ monitored: true, any: true });
      await query("update public.subscriptions set status = 'cancelled' where entity_id = $1", [a.id]);
      expect(await free()).toEqual({ monitored: false, any: false });
    });
  });
});

describe("two prices", () => {
  const list = { price: "list", device_price: null, shared_price: null, work_price: null };
  const prices = {
    device_list_price: 600,
    shared_list_price: 250.5,
    work_list_price: 120,
    device_lowest_price: 400,
    shared_lowest_price: 200,
    work_lowest_price: 80,
    yearly_discount_percent: 10,
    support_name: "DayDesk support",
    support_email: "support@daydesk.in",
  };
  const save = (query: Query, admin: ProductAdmin, changes: Row = {}) =>
    ask(query, "prices_save($1, $2)", [admin.session, { ...prices, ...changes }]);
  const create = (query: Query, admin: ProductAdmin, changes: Row, name = "Lakeview") =>
    ask<{ id: string; below_lowest: boolean }>(query, "customer_create($1, $2, $3, $4)", [
      admin.session,
      randomUUID(),
      { ...newCustomer, name, email: `a@${name.toLowerCase()}.example`, ...changes },
      hash(name),
    ]);
  const update = (query: Query, admin: ProductAdmin, customer: string, changes: Row) =>
    ask<{ below_lowest: boolean }>(query, "customer_update_plan($1, $2, $3, $4)", [
      admin.session,
      randomUUID(),
      customer,
      { ...newCustomer, ...changes },
    ]);
  const planOf = async (query: Query, customer: string) =>
    query(
      `select device_seats, shared_seats, device_price::float, shared_price::float from public.subscriptions
       where entity_id = $1 order by term_start`,
      [customer],
    );

  it("the list has one for shared devices. While it is empty, they cost as much as the others", async () => {
    await withBoth(async (query, _a, admin) => {
      await save(query, admin, { shared_list_price: null });
      const same = await create(query, admin, { ...list, shared_seats: 4 }, "Same");
      expect(await planOf(query, same.id)).toEqual([
        { device_seats: 10, shared_seats: 4, device_price: 600, shared_price: 600 },
      ]);
      await save(query, admin);
      const own = await create(query, admin, { ...list, shared_seats: 4 }, "Own");
      expect(await planOf(query, own.id)).toEqual([
        { device_seats: 10, shared_seats: 4, device_price: 600, shared_price: 250.5 },
      ]);
      // A plan that runs keeps its price until somebody changes the plan.
      expect(await planOf(query, same.id)).toMatchObject([{ shared_price: 600 }]);
      await update(query, admin, same.id, { ...list, shared_seats: 4 });
      expect(await planOf(query, same.id)).toMatchObject([{ shared_price: 250.5 }]);
      const [log] = await query<{ before_after: { before: Row; after: Row } }>(
        "select before_after from public.audit_log where entity_id = $1 and action = 'Plan changed'",
        [same.id],
      );
      expect([log!.before_after.before.shared_price, log!.before_after.after.shared_price]).toEqual([600, 250.5]);
    });
  });

  it("a page that doesn't know the price for shared devices can't empty it", async () => {
    await withBoth(async (query, _a, admin) => {
      await save(query, admin);
      const { shared_list_price: _shared, ...older } = prices;
      expect(
        await asServer(query, () =>
          refusal(query, "select public.prices_save($1, $2)", [admin.session, JSON.stringify(older)]),
        ),
      ).toBe("invalid: shared_list_price");
      expect(
        await asServer(query, () =>
          refusal(query, "select public.prices_save($1, $2)", [
            admin.session,
            JSON.stringify({ ...prices, shared_lowest_price: "abc" }),
          ]),
        ),
      ).toBe("invalid: shared_lowest_price");
      expect(
        await query("select shared_list_price::float, shared_lowest_price::float from public.platform_settings"),
      ).toEqual([{ shared_list_price: 250.5, shared_lowest_price: 200 }]);
    });
  });

  it("a customer can have a price of its own for each, and a low one is pointed out", async () => {
    await withBoth(async (query, _a, admin) => {
      await save(query, admin);
      const made = await create(query, admin, { shared_seats: 3, shared_price: 210 });
      expect(made.below_lowest).toBe(false);
      expect(await planOf(query, made.id)).toEqual([
        { device_seats: 10, shared_seats: 3, device_price: 450, shared_price: 210 },
      ]);
      expect((await update(query, admin, made.id, { shared_seats: 3, shared_price: 199 })).below_lowest).toBe(true);
      // Nobody pays a price without seats.
      expect((await update(query, admin, made.id, { shared_seats: 0, shared_price: 199 })).below_lowest).toBe(false);
      // Empty is the same as for the others, so a free customer stays free.
      await update(query, admin, made.id, { shared_seats: 3, device_price: 0, shared_price: "" });
      expect(await planOf(query, made.id)).toMatchObject([{ device_price: 0, shared_price: 0 }]);
    });
  });

  it("a plan can be for shared devices only, and has the other price too, for when they ask for one", async () => {
    await withBoth(async (query, _a, admin) => {
      await save(query, admin);
      const made = await create(query, admin, { ...list, device_seats: 0, shared_seats: 3 });
      expect(await planOf(query, made.id)).toEqual([
        { device_seats: 0, shared_seats: 3, device_price: 600, shared_price: 250.5 },
      ]);
      const refused = (changes: Row) =>
        asServer(query, () =>
          refusal(query, "select public.customer_update_plan($1, $2, $3, $4)", [
            admin.session,
            randomUUID(),
            made.id,
            JSON.stringify({ ...newCustomer, ...changes }),
          ]),
        );
      expect(await refused({ device_seats: 0, shared_seats: 0 })).toBe("invalid: device_seats");
      expect(await refused({ shared_seats: null })).toBe("invalid: shared_seats");
      expect(await refused({ shared_seats: 100001 })).toBe("invalid: shared_seats");
      expect(await refused({ plan: "work", device_seats: 0, shared_seats: 1 })).toBe("invalid: shared_seats");
      expect(await refused({ shared_seats: 1, shared_price: -1 })).toBe("invalid: shared_price");
      await update(query, admin, made.id, { plan: "work", device_seats: 0, shared_seats: 0, device_price: null });
      expect(await planOf(query, made.id)).toEqual([
        { device_seats: 0, shared_seats: 0, device_price: 0, shared_price: 0 },
      ]);
    });
  });

  it("a renewal keeps the seats and prices of both", async () => {
    await withBoth(async (query, _a, admin) => {
      const { id } = await create(query, admin, { shared_seats: 3, shared_price: 210 });
      await ask(query, "customer_renew($1, $2, $3, 1)", [admin.session, randomUUID(), id]);
      const [first, second] = await planOf(query, id);
      expect(second).toEqual(first);
    });
  });

  it("a plan from before there were two prices costs what it did, also for a shared device", async () => {
    await withBoth(async (query, a, admin) => {
      // As every row was before: no seats of the new kind, and no price for them.
      expect(
        await query("select shared_seats, shared_price from public.subscriptions where entity_id = $1", [a.id]),
      ).toEqual([{ shared_seats: 0, shared_price: null }]);
      await save(query, admin);
      const page = await as(
        query,
        a.people.owner.signIn,
        async () => (await query<{ page: Row }>("select public.subscription() as page"))[0]!.page,
      );
      expect(page).toMatchObject({
        device_seats: 10,
        device_price: 500,
        shared_seats: 0,
        shared_price: 500,
        // 10 x 500 + 20 x 100
        monthly_total: 7000,
        devices_used: 2,
        shared_used: 1,
      });
      const console = await ask<{ term: Row; terms: Row[] }>(query, "console_customer($1, $2)", [admin.session, a.id]);
      expect(console.term).toMatchObject({ shared_seats: 0, shared_price: 500 });
      expect(console.terms).toMatchObject([{ shared_seats: 0, shared_price: 500 }]);
    });
  });

  it("the Subscription page and the console count both", async () => {
    await withBoth(async (query, a, admin) => {
      await query(
        `update public.subscriptions set device_seats = 1, shared_seats = 2, shared_price = 200.5, work_seats = 20,
           discount_percent = 10 where entity_id = $1`,
        [a.id],
      );
      for (const use of ["shared", "shared", "personal"] as const) await add(query, a, use);
      const page = await as(
        query,
        a.people.owner.signIn,
        async () => (await query<{ page: Row }>("select public.subscription() as page"))[0]!.page,
      );
      expect(page).toMatchObject({
        devices_used: 3,
        shared_used: 2,
        devices_waiting: 2,
        shared_waiting: 1,
        // (1 x 500 + 2 x 200.50 + 20 x 100) less 10%
        monthly_total: 2610.9,
      });
      const inUse = { devices_used: 3, shared_used: 2, devices_waiting: 2, shared_waiting: 1 };
      expect(await ask(query, "console_customer($1, $2)", [admin.session, a.id])).toMatchObject({ in_use: inUse });
      const usage = await ask<{ rows: Row[]; totals: Row }>(query, "console_usage($1, 1)", [admin.session]);
      const counted = { devices_used: 3, shared_seats_used: 2, device_seats: 1, shared_seats: 2 };
      expect(usage.rows).toMatchObject([counted]);
      expect(usage.totals).toMatchObject(counted);
    });
  });

  it("without Monitoring the company isn't told that devices wait, and the console still counts them", async () => {
    await withBoth(async (query, a, admin) => {
      await query(
        "update public.subscriptions set plan = 'work', device_seats = 0, shared_seats = 0, work_seats = 20 where entity_id = $1",
        [a.id],
      );
      const waiting = { devices_used: 0, shared_used: 0, devices_waiting: 2, shared_waiting: 1 };
      expect(await ask(query, "console_customer($1, $2)", [admin.session, a.id])).toMatchObject({ in_use: waiting });
      const page = await as(
        query,
        a.people.owner.signIn,
        async () => (await query<{ page: Row }>("select public.subscription() as page"))[0]!.page,
      );
      expect(page).toMatchObject({ devices_used: 0, shared_used: 0, devices_waiting: 0, shared_waiting: 0 });
    });
  });
});

describe("asking for seats for shared devices", () => {
  const request = (query: Query, a: Customer, monitored: number, work: number, shared: number) =>
    as(query, a.people.owner.signIn, () =>
      query("select public.seats_request(gen_random_uuid(), $1, $2, $3)", [monitored, work, shared]),
    );
  const refused = (query: Query, a: Customer, monitored: number, work: number, shared: number) =>
    as(query, a.people.owner.signIn, () =>
      refusal(query, "select public.seats_request(gen_random_uuid(), $1, $2, $3)", [monitored, work, shared]),
    );
  const facts = async (query: Query, event: string) =>
    (await query<{ facts: Row }>("select facts from app.outbox where event = $1", [event])).map((row) => row.facts);

  it("an approval adds them, and the emails and both activity logs name each kind", async () => {
    await withBoth(async (query, a, admin) => {
      await paySeats(query, a, 1, 1);
      const waiting = await add(query, a, "shared");
      await request(query, a, 0, 0, 2);
      expect(await facts(query, "seats_requested")).toEqual([
        { number: "SR-01", company: "Customer A", device_seats: 0, shared_seats: 2, work_seats: 0 },
      ]);
      const { rows } = await ask<{ rows: Row[] }>(query, "console_seat_requests($1, 1)", [admin.session]);
      expect(rows[0]).toMatchObject({ shared_seats: 2, paid_shared_seats: 1, device_seats: 0, paid_device_seats: 1 });
      await ask(query, "seats_decide($1, $2, true)", [admin.session, rows[0]!.id]);
      expect(
        await query("select device_seats, shared_seats, work_seats from public.subscriptions where entity_id = $1", [
          a.id,
        ]),
      ).toEqual([{ device_seats: 1, shared_seats: 3, work_seats: 20 }]);
      expect(await seats(query, waiting)).toEqual(["ok"]);
      expect(await facts(query, "seats_approved")).toEqual([
        { number: "SR-01", device_seats: 0, shared_seats: 2, work_seats: 0 },
      ]);
      const words = "SR-01: 0 monitored device seats, 2 shared device seats, 0 Work seats";
      expect(
        await query(
          `select action, detail from public.audit_log where entity_id = $1 and action in ('Seats requested', 'Seats approved')
           order by action`,
          [a.id],
        ),
      ).toEqual([
        { action: "Seats approved", detail: words },
        { action: "Seats requested", detail: words },
      ]);
      const page = await as(
        query,
        a.people.owner.signIn,
        async () => (await query<{ page: { requests: Row[] } }>("select public.subscription() as page"))[0]!.page,
      );
      expect(page.requests.find(({ number }) => number === "SR-01")).toMatchObject({ shared_seats: 2 });
    });
  });

  it("either kind can be asked for whenever the plan has Monitoring, and neither without it", async () => {
    await withBoth(async (query, a, admin) => {
      await paySeats(query, a, 0, 1);
      expect(await refused(query, a, 0, 0, -1)).toBe("invalid: shared_seats");
      expect(await refused(query, a, 0, 0, 10001)).toBe("invalid: shared_seats");
      expect(await refused(query, a, 0, 0, 0)).toBe("invalid: device_seats");
      expect(await refused(query, a, 1, 0, 0)).toBeUndefined();
      const [asked] = await query<{ id: string }>("select id from public.seat_requests where state = 'waiting'");
      await query(
        "update public.subscriptions set plan = 'work', device_seats = 0, shared_seats = 0 where entity_id = $1",
        [a.id],
      );
      expect(await refused(query, a, 0, 0, 1)).toBe("invalid: shared_seats");
      expect(await refused(query, a, 1, 0, 0)).toBe("invalid: device_seats");
      // The plan lost its Monitoring since they asked.
      await ask(query, "seats_decide($1, $2, true)", [admin.session, asked!.id]);
      expect(await query("select device_seats from public.subscriptions where entity_id = $1", [a.id])).toEqual([
        { device_seats: 0 },
      ]);
    });
  });
});
