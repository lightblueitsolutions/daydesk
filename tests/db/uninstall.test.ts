import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, call, createPool, refusal, trial, type Query } from "./client";
import { allow, orgA, withDevicesOn } from "./device-data";
import { createTwoCustomers, keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    await query("delete from public.uninstall_requests where entity_id = $1", [a.id]);
    await work(query, a);
  });

const numberOf = async (query: Query, { id }: Person) =>
  (await query<{ user_number: string }>("select user_number from public.users where id = $1", [id]))[0]!.user_number;
type Answer = { state: string; request?: string; tries_left?: number; code_tries_left?: number; wait_seconds?: number };
const requestCall = "public.device_uninstall_request($1, $2, $3, $4, $5)";
const request = (query: Query, device: string, id: string, approver: string, offlineAt?: Date) =>
  as(query, null, () =>
    call<Answer>(query, requestCall, [keyOf(orgA, device), id, approver, offlineAt ?? null, Boolean(offlineAt)]),
  );
const codeCall = "public.device_uninstall_code($1, $2, $3)";
const messageRefusal = (query: Query, sql: string, device: string, ...values: unknown[]) =>
  as(query, null, () => refusal(query, `select ${sql}`, [keyOf(orgA, device), ...values]));
const typeCode = (query: Query, device: string, id: string, code: string) =>
  as(query, null, () => call<Answer>(query, codeCall, [keyOf(orgA, device), id, printOf(code)]));
const done = (query: Query, device: string, id: string) =>
  as(query, null, () =>
    call<{ done: boolean }>(query, "public.device_uninstall_done($1, $2)", [keyOf(orgA, device), id]),
  );
const doneRefusal = (query: Query, device: string, id: string) =>
  as(query, null, () => refusal(query, "select public.device_uninstall_done($1, $2)", [keyOf(orgA, device), id]));
/** What the site's server does after a device asked. */
const sendCode = (query: Query, id: string, code: string) =>
  asServer(query, () =>
    call<{ email: string; device: string } | null>(query, "public.uninstall_code_send($1, $2)", [id, printOf(code)]),
  );
const approve = (query: Query, by: Person, id: string, code: string) =>
  as(query, by.signIn, () => call<number | null>(query, "public.uninstall_approve($1, $2)", [id, printOf(code)]));
const approveRefusal = (query: Query, by: Person, id: string, code = "271604") =>
  as(query, by.signIn, () => refusal(query, "select public.uninstall_approve($1, $2)", [id, printOf(code)]));

type Listed = {
  number: string;
  device: string;
  typed: string;
  tries: number;
  state: string;
  reason: string | null;
  approver: string | null;
  mine: boolean;
  open: boolean;
  late: boolean;
  unsent: boolean;
};
const list = (query: Query, by: Person) =>
  as(query, by.signIn, () => call<{ found: number; requests: Listed[] }>(query, "public.uninstall_list()"));
const told = (query: Query, a: Customer) =>
  query<{ person_id: string; facts: Record<string, string | null> }>(
    "select person_id, facts from public.notifications where entity_id = $1 and event = 'uninstall_tried' order by created_at",
    [a.id],
  );
const audited = async (query: Query, a: Customer) =>
  (
    await query<{ detail: string }>(
      "select detail from public.audit_log where entity_id = $1 and action = 'Uninstall' order by detail",
      [a.id],
    )
  ).map(({ detail }) => detail);
const alerts = async (query: Query, a: Customer) =>
  (
    await query<{ count: number }>("select count from public.alerts where entity_id = $1 and type = 'uninstall'", [
      a.id,
    ])
  ).map(({ count }) => count);
const emails = async (query: Query, a: Customer) =>
  (
    await query(
      `select from app.outbox o join public.users u on u.id = o.user_id
       where o.event = 'uninstall_tried' and o.channel = 'email' and u.entity_id = $1`,
      [a.id],
    )
  ).length;
const commands = (query: Query, device: string) =>
  call<{ name: string; id: string }[]>(query, "(select app.commands_for(p) from public.devices p where p.id = $1)", [
    device,
  ]);

describe("removing DayDesk from a device", () => {
  it("needs an approver's User ID and the code from their email, and gives back the seat", async () => {
    await withCustomer(async (query, a) => {
      const { owner, admin } = a.people;
      const id = randomUUID();
      const number = await numberOf(query, owner);
      expect(await request(query, "employee", id, number)).toEqual({ state: "code_sent", tries_left: 4 });
      const sent = await sendCode(query, id, "271604");
      const [login] = await query<{ email: string }>("select email from public.user_logins where user_id = $1", [
        owner.id,
      ]);
      expect(sent).toEqual({ email: login!.email, first_name: "owner", device: "DEV-001", company: "Customer A" });
      expect(await doneRefusal(query, "employee", id)).toBe("invalid");

      expect(await typeCode(query, "employee", id, "000000")).toEqual({
        state: "refused",
        tries_left: 3,
        code_tries_left: 2,
      });
      expect(await messageRefusal(query, codeCall, "stores", id, printOf("271604"))).toBe("invalid");
      expect(await typeCode(query, "employee", id, "271604")).toEqual({ state: "approved" });
      expect(await commands(query, a.devices.employee)).toEqual([{ name: "uninstall", id }]);
      expect(await done(query, "employee", id)).toEqual({ done: true });

      const [device] = await query(
        "select seat_state, person_id, area_id, removed_at is not null as removed from public.devices where id = $1",
        [a.devices.employee],
      );
      expect(device).toEqual({ seat_state: "unassigned", person_id: null, area_id: null, removed: true });
      expect(await doneRefusal(query, "employee", id)).toBe("forbidden");
      expect((await list(query, admin)).requests).toMatchObject([
        {
          number: "UN-01",
          device: "DEV-001",
          typed: number,
          tries: 2,
          state: "removed",
          approver: "owner Test",
          mine: false,
        },
      ]);
      expect(await audited(query, a)).toEqual([
        "Approved uninstall on DEV-001 · UN-01",
        "DayDesk was removed from DEV-001",
        `Uninstall attempt on DEV-001 · approver User ID ${number} · code sent`,
        "Uninstall attempt on DEV-001 · wrong code · UN-01",
      ]);
      expect(await alerts(query, a)).toEqual([2]);
    });
  });

  it("a device that is gone leaves the list and can't be set up again, but its page stays", async () => {
    await withCustomer(async (query, a) => {
      const { owner, employee } = a.people;
      const id = randomUUID();
      await request(query, "employee", id, await numberOf(query, owner));
      await sendCode(query, id, "271604");
      await typeCode(query, "employee", id, "271604");
      await done(query, "employee", id);
      await as(query, owner.signIn, async () => {
        const page = await call<{ all: number; places: { devices: { number: string }[] }[] }>(
          query,
          "public.devices_page()",
        );
        expect(page.all).toBe(2);
        expect(JSON.stringify(page.places)).not.toContain("DEV-001");
        expect(await call(query, "public.device_page('DEV-001', now())")).toMatchObject({
          removedAt: expect.any(String),
        });
        expect(
          await refusal(query, "select public.device_assign($1, 'personal', 'company', $2, null, null)", [
            a.devices.employee,
            employee.id,
          ]),
        ).toBe("not_found");
      });
    });
  });

  it("gives every wrong User ID the same answer, and tells the Admins of each", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      const { owner, admin, manager, employee } = a.people;
      const id = randomUUID();
      const wrong = [await numberOf(query, b.people.owner), await numberOf(query, employee), "40128999", ""];
      for (const [n, number] of wrong.entries())
        expect(await request(query, "employee", id, number)).toEqual({ state: "refused", tries_left: 4 - n });
      expect(await sendCode(query, id, "271604")).toBeNull();
      const [row] = (await list(query, owner)).requests;
      expect(row).toMatchObject({
        typed: "",
        tries: 4,
        state: "refused",
        reason: "unknown",
        approver: null,
        open: false,
      });

      const notices = await told(query, a);
      expect(notices).toHaveLength(8);
      expect(new Set(notices.map((one) => one.person_id))).toEqual(new Set([owner.id, admin.id]));
      expect(notices.map(({ facts }) => facts)).toContainEqual({
        device: "DEV-001",
        approver: wrong[0],
        sent_to: null,
        offline: null,
      });
      expect(await told(query, b)).toEqual([]);
      expect(await emails(query, a)).toBe(8);
      expect(
        await query("select type, count from public.alerts where entity_id = $1 and type = 'uninstall'", [a.id]),
      ).toEqual([{ type: "uninstall", count: 4 }]);
      expect(await as(query, manager.signIn, () => refusal(query, "select public.uninstall_list()"))).toBe("forbidden");
      expect(await list(query, b.people.owner)).toMatchObject({
        found: 1,
        requests: [{ number: "UN-901", typed: "40128999" }],
      });
    });
  });

  it("the 6th try within an hour is refused, also with the right User ID", async () => {
    await withCustomer(async (query, a) => {
      const number = await numberOf(query, a.people.owner);
      for (let n = 0; n < 5; n++) await request(query, "employee", randomUUID(), "40128999");
      const refused = await request(query, "employee", randomUUID(), number);
      expect(refused).toMatchObject({ state: "too_many" });
      expect(refused.wait_seconds).toBeGreaterThan(3500);
      const { found, requests } = await list(query, a.people.owner);
      expect(found).toBe(5);
      expect(requests.map(({ tries }) => tries).sort()).toEqual([1, 1, 1, 1, 2]);
      expect(await alerts(query, a)).toEqual([6]);
      expect(await emails(query, a)).toBe(10);
      expect((await audited(query, a)).filter((detail) => detail.endsWith("too many tries"))).toHaveLength(1);
      // Another device has its own count.
      expect(await request(query, "stores", randomUUID(), number)).toMatchObject({ state: "code_sent" });
      await query("update app.limits set locked_until = now() where key like 'uninstall %'");
      expect(await request(query, "employee", randomUUID(), number)).toEqual({ state: "code_sent", tries_left: 4 });
    });
  });

  it("a code works for 3 tries and 10 minutes, and a new one ends the last", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const id = randomUUID();
      await request(query, "employee", id, await numberOf(query, owner));
      await sendCode(query, id, "271604");
      expect([
        await approve(query, owner, id, "1"),
        await approve(query, owner, id, "2"),
        await approve(query, owner, id, "3"),
        await approve(query, owner, id, "271604"),
      ]).toEqual([2, 1, 0, 0]);
      const newCode = (code: string) =>
        as(query, owner.signIn, () => call(query, "public.uninstall_new_code($1, $2)", [id, printOf(code)]));
      expect(await newCode("111111")).toMatchObject({ first_name: "owner", device: "DEV-001" });
      await newCode("222222");
      expect(await approve(query, owner, id, "111111")).toBe(2);
      await query("update public.sign_in_codes set expires_at = now() where uninstall_id = $1", [id]);
      expect(await approve(query, owner, id, "222222")).toBe(0);
      await newCode("333333");
      expect(
        await as(query, owner.signIn, () =>
          refusal(query, "select public.uninstall_new_code($1, $2)", [id, printOf("444444")]),
        ),
      ).toBe("too_many_tries");
      expect(await approve(query, owner, id, "333333")).toBeNull();
      expect(await commands(query, a.devices.employee)).toEqual([{ name: "uninstall", id }]);
      expect(await approveRefusal(query, owner, id)).toBe("expired");
    });
  });

  it("a cancelled key ends what waits for a code and what was approved, and nothing says later that it ran", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const [waiting, approved] = [randomUUID(), randomUUID()];
      await request(query, "stores", waiting, await numberOf(query, owner));
      await sendCode(query, waiting, "111111");
      await request(query, "employee", approved, await numberOf(query, owner));
      await sendCode(query, approved, "271604");
      expect(await approve(query, owner, approved, "271604")).toBeNull();
      for (const device of [a.devices.stores, a.devices.employee])
        await as(query, owner.signIn, () => query("select public.device_key_cancel($1)", [device]));
      const { requests } = await list(query, owner);
      expect(requests.map(({ state, reason, open }) => [state, reason, open])).toEqual([
        ["refused", "key_cancelled", false],
        ["refused", "key_cancelled", false],
      ]);
      expect(await approveRefusal(query, owner, waiting, "111111")).toBe("expired");
      await query("update public.devices set last_seen_at = now() - interval '3 days' where entity_id = $1", [a.id]);
      await query("select app.job_uninstalls()");
      expect((await audited(query, a)).filter((detail) => detail.includes("was removed"))).toEqual([]);
    });
  });

  it("a wrong code is a try of the device, and the right one still works after the last", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const id = randomUUID();
      const number = await numberOf(query, owner);
      for (let n = 0; n < 3; n++) await request(query, "employee", randomUUID(), "40128999");
      await request(query, "employee", id, number);
      await sendCode(query, id, "271604");
      expect(await typeCode(query, "employee", id, "1")).toEqual({
        state: "refused",
        tries_left: 0,
        code_tries_left: 2,
      });
      expect(await typeCode(query, "employee", id, "2")).toMatchObject({ state: "too_many" });
      expect(await alerts(query, a)).toEqual([6]);
      expect(await typeCode(query, "employee", id, "271604")).toEqual({ state: "approved" });
    });
  });

  it("the same question sent again isn't another try, but not without end", async () => {
    await withCustomer(async (query, a) => {
      const id = randomUUID();
      const number = await numberOf(query, a.people.owner);
      const first = { state: "code_sent", tries_left: 4 };
      expect(await request(query, "employee", id, number)).toEqual(first);
      expect(await request(query, "employee", id, number)).toEqual(first);
      expect(await emails(query, a)).toBe(2);
      for (let n = 0; n < 9; n++) await request(query, "employee", id, number);
      expect(await request(query, "employee", id, number)).toEqual({ state: "code_sent", tries_left: 3 });
      await query("update public.uninstall_requests set asked_at = now() - interval '2 minutes'");
      expect(await request(query, "employee", id, number)).toEqual({ state: "code_sent", tries_left: 2 });
    });
  });

  it("says when the code didn't leave, and refuses an approver without an email address", async () => {
    await withCustomer(async (query, a) => {
      const { owner, admin } = a.people;
      const id = randomUUID();
      await request(query, "employee", id, await numberOf(query, owner));
      await sendCode(query, id, "271604");
      await asServer(query, () => query("select public.uninstall_code_unsent($1)", [id]));
      expect((await list(query, owner)).requests[0]).toMatchObject({ unsent: true, open: true });
      await as(query, owner.signIn, () => query("select public.uninstall_new_code($1, $2)", [id, printOf("111111")]));
      expect((await list(query, owner)).requests[0]).toMatchObject({ unsent: false, late: false });

      await allow(query, admin, "uninstall.approve");
      await query("delete from public.user_logins where user_id = $1", [admin.id]);
      const second = await request(query, "stores", randomUUID(), await numberOf(query, admin));
      expect(second).toEqual({ state: "refused", tries_left: 4 });
    });
  });

  it("an approved removal stays approved when someone asks again, and ends by itself when the device is gone", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const id = randomUUID();
      const number = await numberOf(query, owner);
      await request(query, "employee", id, number);
      await sendCode(query, id, "271604");
      await approve(query, owner, id, "271604");
      expect(await request(query, "employee", randomUUID(), number)).toEqual({ state: "approved", request: id });
      expect((await list(query, owner)).found).toBe(1);

      const job = async (hours: number) => {
        await query("update public.uninstall_requests set approved_at = now() - $1 * interval '1 hour' where id = $2", [
          hours,
          id,
        ]);
        await query("update public.devices set last_seen_at = now() - $2 * interval '1 hour' where id = $1", [
          a.devices.employee,
          hours,
        ]);
        expect(await call(query, "app.job_uninstalls()")).toBeNull();
        return (await list(query, owner)).requests[0]!.state;
      };
      expect(await job(23)).toBe("approved");
      expect(await job(25)).toBe("removed");
      const [device] = await query(
        "select seat_state, removed_at is not null as removed from public.devices where id = $1",
        [a.devices.employee],
      );
      expect(device).toEqual({ seat_state: "unassigned", removed: true });
      expect(await doneRefusal(query, "employee", id)).toBe("forbidden");
    });
  });

  it("wakes the device when it is approved on the site, and a device that is gone doesn't hold up an update", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const id = randomUUID();
      await request(query, "employee", id, await numberOf(query, owner));
      await sendCode(query, id, "271604");
      await as(query, null, () =>
        query("select public.device_check_in($1, 0, '0.3.0', now())", [keyOf(orgA, "employee")]),
      );
      const names = (one: string) => asServer(query, () => call<string[]>(query, "public.wake_channels($1)", [[one]]));
      expect(await names(id)).toEqual(await names(a.devices.employee));
      expect(await names(id)).toHaveLength(1);

      await query(
        `with v as (insert into public.program_versions (version, file_hash) values ('9.0.0', repeat('a', 64)) returning version),
           r as (insert into public.program_rollouts (version, share) select version, 5 from v returning id)
         insert into app.rollout_devices (rollout_id, device_id, given_at) select r.id, $1, now() - interval '2 hours' from r`,
        [a.devices.employee],
      );
      await approve(query, owner, id, "271604");
      await done(query, "employee", id);
      const chosen = async () =>
        (await query("select 1 from app.rollout_devices where device_id = $1", [a.devices.employee])).length;
      expect(await chosen()).toBe(0);
      await query("delete from public.devices where id <> $1 and last_seen_at > now() - interval '1 day'", [
        a.devices.employee,
      ]);
      await query("select app.choose_first_devices(r) from public.program_rollouts r where r.version = '9.0.0'");
      expect(await chosen()).toBe(0);
    });
  });

  it("only the chosen approver approves, as long as they may, and within a day", async () => {
    await withCustomer(async (query, a) => {
      const { owner, admin, manager } = a.people;
      const id = randomUUID();
      expect(await request(query, "employee", id, await numberOf(query, admin))).toMatchObject({ state: "refused" });
      expect((await list(query, admin)).requests[0]).toMatchObject({ reason: "no_right" });
      await allow(query, admin, "uninstall.approve");
      await query("update public.uninstall_requests set asked_at = now() - interval '2 minutes' where id = $1", [id]);
      await request(query, "employee", id, await numberOf(query, admin));
      await sendCode(query, id, "271604");
      expect((await list(query, admin)).requests[0]).toMatchObject({ mine: true, open: true, tries: 2 });
      expect(await approveRefusal(query, owner, id)).toBe("not_found");
      expect(await approveRefusal(query, manager, id)).toBe("forbidden");

      await query("update public.uninstall_requests set asked_at = now() - interval '25 hours' where id = $1", [id]);
      expect(await approveRefusal(query, admin, id)).toBe("expired");
      expect((await list(query, admin)).requests[0]).toMatchObject({ open: false, late: true });
      expect(await sendCode(query, id, "271604")).toBeNull();
      await query("update public.uninstall_requests set asked_at = now() where id = $1", [id]);
      await query("delete from public.role_permissions where entity_id = $1 and permission = 'uninstall.approve'", [
        a.id,
      ]);
      expect(await approveRefusal(query, admin, id)).toBe("forbidden");
      expect(await typeCode(query, "employee", id, "271604")).toMatchObject({ state: "refused", code_tries_left: 0 });
    });
  });

  it("a second question of the device takes the place of the first", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const number = await numberOf(query, owner);
      const [first, second] = [randomUUID(), randomUUID()];
      await request(query, "employee", first, number);
      await sendCode(query, first, "271604");
      await request(query, "employee", second, number);
      expect(await approveRefusal(query, owner, first)).toBe("expired");
      expect((await list(query, owner)).requests.map(({ state, reason }) => [state, reason])).toEqual([
        ["waiting", null],
        ["refused", "replaced"],
      ]);
    });
  });

  it("a device that was offline reports what was tried, once, and nobody gets a code", async () => {
    await withCustomer(async (query, a) => {
      const { owner } = a.people;
      const id = randomUUID();
      const at = new Date(Date.now() - 3 * 3_600_000);
      const number = await numberOf(query, owner);
      for (let n = 0; n < 2; n++)
        expect(await request(query, "employee", id, number, at)).toEqual({ state: "refused" });
      expect(await sendCode(query, id, "271604")).toBeNull();
      expect((await list(query, owner)).requests).toMatchObject([
        { state: "refused", reason: "offline", tries: 1, at: expect.stringContaining(at.toISOString().slice(0, 19)) },
      ]);
      expect((await told(query, a)).map(({ facts }) => facts.offline)).toEqual(["yes", "yes"]);
      // Each one is listed and alerts, but an evening of tries is one email.
      await request(query, "employee", randomUUID(), "40128999", at);
      expect((await list(query, owner)).found).toBe(2);
      expect(await alerts(query, a)).toEqual([2]);
      expect(await emails(query, a)).toBe(2);
      // It doesn't count as one of this hour's tries.
      expect(await request(query, "employee", randomUUID(), number)).toMatchObject({ tries_left: 4 });
    });
  });

  it("takes only whole messages, and nobody else may send a code", async () => {
    await withCustomer(async (query, a) => {
      const refused = (...values: unknown[]) => messageRefusal(query, requestCall, "employee", ...values);
      const id = randomUUID();
      expect(await refused(null, "40128999", null, false)).toBe("invalid");
      expect(await refused(id, "4012899x", null, false)).toBe("invalid");
      expect(await refused(id, "401289991", null, false)).toBe("invalid");
      expect(await refused(id, "40128999", null, true)).toBe("invalid");
      await request(query, "employee", id, "40128999");
      expect(await messageRefusal(query, requestCall, "stores", id, "40128999", null, false)).toBe("invalid");
      for (const signIn of [null, a.people.owner.signIn])
        expect(
          await as(query, signIn, () =>
            refusal(query, "select public.uninstall_code_send($1, $2)", [id, printOf("1")]),
          ),
        ).toMatch(/permission denied/);
    });
  });
});

it("a device says how old the oldest thing is that it still keeps", async () => {
  await withCustomer(async (query, a) => {
    const since = async (value: string | null) => {
      await as(query, null, () =>
        query("select public.device_check_in($1, 0, '0.3.0', now(), null, $2::timestamptz)", [
          keyOf(orgA, "employee"),
          value,
        ]),
      );
      const page = await as(query, a.people.owner.signIn, () =>
        call<{ unsentSince: string | null }>(query, "public.device_page('DEV-001', now())"),
      );
      return page.unsentSince && Date.parse(page.unsentSince);
    };
    const threeDays = new Date(Date.now() - 3 * 86_400_000);
    expect(await since(threeDays.toISOString())).toBe(threeDays.getTime());
    expect(await since(null)).toBeNull();
    expect(await since("2090-01-01")).toBeLessThanOrEqual(Date.now() + 1000);
  });
});
