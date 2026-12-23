import { expect, test } from "@playwright/test";
import { emailsTo, newCustomer, sql } from "./people";
import { testCronSecret } from "./stand-ins";

test("the scheduler's tick runs the background jobs, and nobody else can start them", async ({ request }) => {
  for (const headers of [undefined, { authorization: "Bearer wrong" }])
    expect((await request.get("/api/jobs", { headers })).status()).toBe(404);
  const tick = await request.get("/api/jobs", { headers: { authorization: `Bearer ${testCronSecret}` } });
  expect(tick.status()).toBe(200);
  expect(await tick.json()).toEqual({ failing: 0 });
});

test("the tick sends the emails that wait, each once", async ({ request }) => {
  const customer = await newCustomer("Email Traders");
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  await sql(
    `insert into app.outbox (channel, event, message, user_id, facts)
     values ('email', 'seats_approved', 'seat.request_decided', $1, '{"number": "SR-01", "pc_seats": 3, "work_seats": 0}')`,
    [owner.id],
  );
  const tick = () => request.get("/api/jobs", { headers: { authorization: `Bearer ${testCronSecret}` } });
  await expect
    .poll(async () => {
      await tick();
      return (await emailsTo(owner.email)).length;
    })
    .toBe(1);
  expect((await emailsTo(owner.email))[0]).toMatchObject({ subject: "Your seat request SR-01 is approved" });
  await tick();
  expect(await emailsTo(owner.email)).toHaveLength(1);
  expect(await sql("select 1 from app.outbox where user_id = $1", [owner.id])).toEqual([]);
});
