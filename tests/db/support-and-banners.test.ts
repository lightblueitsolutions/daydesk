import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, createPool, refusal, trial, type Query, type Row } from "./client";
import { ask, createProductAdmin, type ProductAdmin } from "./product-admin";
import { createTwoCustomers, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const withAll = (work: (query: Query, admin: ProductAdmin, a: Customer, b: Customer) => Promise<void>) =>
  trial(pool, async (query) => {
    const admin = await createProductAdmin(query);
    const { a, b } = await createTwoCustomers(query);
    await work(query, admin, a, b);
  });
const refused = (query: Query, sql: string, values: unknown[]) =>
  asServer(query, () => refusal(query, `select public.${sql}`, values));

describe("support access", () => {
  const turn = (query: Query, person: Person, way: "open" | "close") =>
    as(query, person.signIn, () => refusal(query, `select public.support_access_${way}()`));
  const media = (query: Query, admin: ProductAdmin, a: Customer) =>
    refused(query, "console_media($1, $2)", [admin.session, a.id]);

  it("lets the Product Admin open media for 24 hours, and every opening is in the customer's audit trail", async () => {
    await withAll(async (query, admin, a, b) => {
      expect(await media(query, admin, a)).toBe("media_locked");
      expect(await turn(query, a.people.owner, "open")).toBeUndefined();
      expect(await media(query, admin, a)).toBeUndefined();
      expect(await media(query, admin, b)).toBe("media_locked");
      const [log] = await query<{ actor_name: string; via: string }>(
        "select actor_name, via, detail from public.audit_log where entity_id = $1 and action = 'Support opened media'",
        [a.id],
      );
      expect(log).toMatchObject({ actor_name: "DayDesk", via: "console" });
      const [ours] = await query("select admin_name from public.platform_audit where action = 'Support opened media'");
      expect(ours).toEqual({ admin_name: "Asha Varghese" });
      await query("update public.support_access set opened_at = now() - interval '24 hours', ends_at = now()");
      expect(await media(query, admin, a)).toBe("media_locked");
    });
  });

  it("is off while the customer is locked, because nobody there could end it", async () => {
    await withAll(async (query, admin, a) => {
      await turn(query, a.people.owner, "open");
      for (const status of ["locked", "cancelled"]) {
        await query(
          "update public.entities set status = $2, locked_at = case when $2 = 'locked' then now() end where id = $1",
          [a.id, status],
        );
        expect(await media(query, admin, a), status).toBe("media_locked");
      }
    });
  });

  it("ends at once when it is switched off early", async () => {
    await withAll(async (query, admin, a) => {
      await turn(query, a.people.owner, "open");
      await turn(query, a.people.owner, "close");
      expect(await media(query, admin, a)).toBe("media_locked");
      const log = await query(
        "select detail from public.audit_log where entity_id = $1 and action = 'Support access'",
        [a.id],
      );
      expect(log.map((row) => row.detail).sort()).toEqual(["Switched off early", "Switched on for 24 hours"]);
    });
  });

  it("needs a fresh second step, like every action in the console", async () => {
    await withAll(async (query, admin, a) => {
      await turn(query, a.people.owner, "open");
      await query("update public.platform_sessions set second_step_at = now() - interval '6 minutes'");
      expect(await media(query, admin, a)).toBe("second_step_needed");
    });
  });

  it("is the Super Admin's to give and see, and a second press doesn't make it longer", async () => {
    await withAll(async (query, _admin, a, b) => {
      for (const person of [a.people.admin, a.people.manager, a.people.employee])
        expect(await turn(query, person, "open")).toMatch(/^forbidden/);
      await turn(query, a.people.owner, "open");
      await query(
        "update public.support_access set opened_at = opened_at - interval '1 hour', ends_at = ends_at - interval '1 hour' where entity_id = $1",
        [a.id],
      );
      await turn(query, a.people.owner, "open");
      const open = (person: Person) =>
        as(query, person.signIn, () =>
          query(
            "select ends_at < now() + interval '23.5 hours' as as_before from public.support_access where closed_at is null and ends_at > now()",
          ),
        );
      expect(await open(a.people.owner)).toEqual([{ as_before: true }]);
      expect(await open(a.people.admin)).toEqual([]);
      expect(await open(b.people.owner)).toEqual([]);
    });
  });

  it("shows in the console for each customer, without who gave it", async () => {
    await withAll(async (query, admin, a) => {
      await turn(query, a.people.owner, "open");
      const { rows } = await ask<{ rows: Row[] }>(query, "console_support($1, 1)", [admin.session]);
      expect(rows.find((row) => row.name === "Customer A")!.ends_at).not.toBeNull();
      expect(rows.find((row) => row.name === "Customer B")!.ends_at).toBeNull();
    });
  });
});

describe("banners", () => {
  const banner = {
    message: "New in DayDesk: weekly scorecard emails.",
    everyone: true,
    customers: [],
    starts_on: "",
    ends_on: "",
  };
  const days = async (query: Query, from: number, to: number) =>
    (
      await query<{ starts_on: string; ends_on: string }>(
        "select (app.today() + $1::int)::text as starts_on, (app.today() + $2::int)::text as ends_on",
        [from, to],
      )
    )[0]!;
  const publish = async (query: Query, admin: ProductAdmin, changes: Row = {}, request = randomUUID()) =>
    ask<string>(query, "banner_publish($1, $2, $3)", [
      admin.session,
      request,
      { ...banner, ...(await days(query, 0, 5)), ...changes },
    ]);
  const seen = (query: Query, person: Person) =>
    as(query, person.signIn, async () => {
      const [row] = await query<{ list: { id: string; text: string }[] }>("select public.notices() as list");
      return row!.list.map((notice) => notice.text);
    });

  it("everyone sees a banner for all customers; only the chosen see a chosen one; the newest is first", async () => {
    await withAll(async (query, admin, a, b) => {
      await publish(query, admin, { message: "For everyone" });
      await query("update public.announcements set created_at = created_at - interval '1 hour'");
      await publish(query, admin, { message: "Only for A", everyone: false, customers: ["7302948156"] });
      expect(await seen(query, a.people.employee)).toEqual(["Only for A", "For everyone"]);
      expect(await seen(query, b.people.employee)).toEqual(["For everyone"]);
    });
  });

  it("shows from its first day to its last, and stops at once when it is ended", async () => {
    await withAll(async (query, admin, a) => {
      await publish(query, admin, { message: "Later", ...(await days(query, 1, 5)) });
      const today = await publish(query, admin, { message: "Last day", ...(await days(query, 0, 0)) });
      expect(await seen(query, a.people.employee)).toEqual(["Last day"]);
      await query("update public.announcements set starts_on = starts_on - 1, ends_on = ends_on - 1");
      expect(await seen(query, a.people.employee)).toEqual(["Later"]);
      await query("update public.announcements set starts_on = starts_on + 1, ends_on = ends_on + 1");
      await ask(query, "banner_end($1, $2)", [admin.session, today]);
      expect(await seen(query, a.people.employee)).toEqual([]);
    });
  });

  it("is published once for each press", async () => {
    await withAll(async (query, admin) => {
      const request = randomUUID();
      const first = await publish(query, admin, {}, request);
      expect(await publish(query, admin, {}, request)).toBe(first);
      const { rows } = await ask<{ rows: Row[] }>(query, "console_banners($1, 1)", [admin.session]);
      expect(rows.filter((row) => row.id === first)).toHaveLength(1);
    });
  });

  it("never mentions monitoring, because employees see it too", async () => {
    await withAll(async (query, admin) => {
      const refusals = async (message: string) =>
        refused(query, "banner_publish($1, $2, $3)", [
          admin.session,
          randomUUID(),
          { ...banner, ...(await days(query, 0, 5)), message },
        ]);
      for (const message of [
        "Monitoring is faster now",
        "Your devices are being watched",
        "New: screenshots every minute",
        "Live view is better",
        "Screen recordings load faster",
        "We capture more now",
        "Employee tracking has moved",
      ])
        expect(await refusals(message), message).toBe("invalid: message_about_monitoring");
      for (const message of ["The time tracker page has a new colour", "Maintenance on Sunday, 01:00 to 02:00 IST"])
        expect(await refusals(message), message).toBeUndefined();
    });
  });

  it.each([
    ["message", { message: "Hi" }],
    ["message", { message: "x".repeat(301) }],
    ["ends_on", { ends_on: "2026-01-01" }],
    ["starts_on", { starts_on: "soon" }],
    ["customers", { everyone: false, customers: [] }],
    ["customers", { everyone: false, customers: ["nobody"] }],
  ])("refuses a wrong %s (%j)", async (field, changes) => {
    await withAll(async (query, admin) => {
      const typed = { ...banner, ...(await days(query, 0, 5)), ...changes };
      expect(await refused(query, "banner_publish($1, $2, $3)", [admin.session, randomUUID(), typed])).toBe(
        `invalid: ${field}`,
      );
    });
  });
});
