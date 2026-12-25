import { afterAll, expect, it } from "vitest";
import { as, createPool, refusal, trial, type Query, type Row } from "./client";
import { customerTables } from "./table-rules";
import { createTwoCustomers, keyOf, type Customer } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const lock = (query: Query, a: Customer) =>
  query("update public.entities set status = 'locked', locked_at = '2026-12-22 11:00+05:30' where id = $1", [a.id]);
const notice = async (query: Query, signIn: string) =>
  (await as(query, signIn, () => query<{ answer: Row | null }>("select public.lock_notice() as answer")))[0]!.answer;

it("closes every table to everyone in a locked customer, the Super Admin too, and to nobody else", async () => {
  await trial(pool, async (query) => {
    const { a, b } = await createTwoCustomers(query);
    await lock(query, a);
    for (const table of await customerTables(query))
      for (const person of Object.values(a.people))
        expect(await as(query, person.signIn, () => query(`select from public.${table}`)), table).toEqual([]);
    for (const [does, values] of [
      ["public.device_key_cancel($1)", [a.devices.employee]],
      ["public.device_is_same($1, false)", [a.devices.employee]],
      ["public.device_describe($1, 'DEV-001', 'Front desk', null)", [a.devices.employee]],
      ["public.enrolment_code_renew()", []],
      ["public.username_change('someone.new')", []],
      ["public.support_ask()", []],
    ] as const) {
      const refused = await as(query, a.people.owner.signIn, () => refusal(query, `select ${does}`, [...values]));
      expect(refused, does).toMatch(/^forbidden/);
    }
    expect(await as(query, b.people.employee.signIn, () => query("select from public.users"))).toHaveLength(1);
  });
});

it("still knows the session, so that people see the lock page instead of the sign-in page", async () => {
  await trial(pool, async (query) => {
    const { a, b } = await createTwoCustomers(query);
    await lock(query, a);
    const check = async (signIn: string) =>
      (await as(query, signIn, () => query("select public.session_check() as answer")))[0]!.answer;
    expect(await check(a.people.employee.signIn)).toMatchObject({ locked: true });
    expect(await check(b.people.employee.signIn)).toMatchObject({ locked: false });
  });
});

it("tells the Super Admin which invoice is open, and everyone else only that DayDesk is paused", async () => {
  await trial(pool, async (query) => {
    const { a } = await createTwoCustomers(query);
    expect(await notice(query, a.people.owner.signIn)).toBeNull();
    await query(
      `insert into public.payments (entity_id, subscription_id, invoice_number, amount, currency, due_on, covers_until)
       select $1, id, 'DD-2', 16500, 'INR', '2026-12-01', '2026-12-31' from public.subscriptions where entity_id = $1`,
      [a.id],
    );
    await lock(query, a);
    expect(await notice(query, a.people.owner.signIn)).toEqual({
      company: "Customer A",
      contact: "support@daydesk.in",
      invoice: { number: "DD-2", amount: 16500, currency: "INR", due_on: "2026-12-01" },
      records_until: "2027-01-06",
    });
    for (const person of [a.people.admin, a.people.employee])
      expect(await notice(query, person.signIn)).toEqual({ company: "Customer A" });
  });
});

it("tells nothing about the invoice before the second step", async () => {
  await trial(pool, async (query) => {
    const { a } = await createTwoCustomers(query);
    await lock(query, a);
    await query("update public.sessions set second_step_at = null");
    expect(await notice(query, a.people.owner.signIn)).toBeNull();
  });
});

it("keeps its devices checking in", async () => {
  await trial(pool, async (query) => {
    const { a } = await createTwoCustomers(query);
    await lock(query, a);
    const answer = await as(query, null, () =>
      refusal(query, "select public.device_check_in($1, 1, '0.1.0', now())", [keyOf("7302948156", "employee")]),
    );
    expect(answer).toBeUndefined();
  });
});
