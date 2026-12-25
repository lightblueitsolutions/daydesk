import { afterAll, describe, expect, it } from "vitest";
import { asked, refused, withTwoCustomers } from "./people-ask";
import { createPool, type Query } from "./client";

const pool = createPool();
afterAll(() => pool.end());
const withAll = withTwoCustomers(pool);

const ask = "public.support_ask()";
const sentToday = (query: Query, count: number) =>
  query(
    `insert into app.email_days as d (day, sent) values (app.today(), $1)
     on conflict (day) do update set sent = excluded.sent`,
    [count],
  );

describe("a request to DayDesk support", () => {
  it("may be sent by everyone who is signed in, to the address that the console holds", async () => {
    await withAll(async (query, a) => {
      for (const [role, person] of Object.entries(a.people))
        expect(await asked(query, person, ask), role).toEqual({ to: "support@daydesk.in", refused: null });
      await query("update public.platform_settings set support_email = 'help@daydesk.test' where only_row");
      expect(await asked(query, a.people.employee, ask)).toMatchObject({ to: "help@daydesk.test" });
    });
  });

  it("goes 10 times a day for each person, and one person's requests don't count for another", async () => {
    await withAll(async (query, a, b) => {
      for (let one = 1; one <= 10; one++)
        expect(await asked(query, a.people.employee, ask), `${one}`).toMatchObject({ refused: null });
      expect(await asked(query, a.people.employee, ask)).toEqual({
        to: "support@daydesk.in",
        refused: "too_many_tries",
      });
      expect(await asked(query, a.people.owner, ask)).toMatchObject({ refused: null });
      expect(await asked(query, b.people.employee, ask)).toMatchObject({ refused: null });
      await query("update app.limits set locked_until = now() where key = 'support requests:' || $1", [
        a.people.employee.id,
      ]);
      expect(await asked(query, a.people.employee, ask)).toMatchObject({ refused: null });
    });
  });

  it("stops at 80% of the day's emails, so that sign-in codes keep the rest, and such a try doesn't count", async () => {
    await withAll(async (query, a) => {
      await query("update public.platform_settings set daily_emails = 100 where only_row");
      await sentToday(query, 79);
      expect(await asked(query, a.people.employee, ask)).toMatchObject({ refused: null });
      await sentToday(query, 80);
      expect(await asked(query, a.people.employee, ask)).toEqual({ to: "support@daydesk.in", refused: "day_is_full" });
      const counted = await query("select hits from app.limits where key = 'support requests:' || $1", [
        a.people.employee.id,
      ]);
      expect(counted).toEqual([{ hits: 1 }]);
    });
  });

  it("isn't for a locked company, whose lock page says how to reach DayDesk", async () => {
    await withAll(async (query, a, b) => {
      await query("update public.entities set status = 'locked', locked_at = now() where id = $1", [a.id]);
      expect(await refused(query, a.people.employee, ask)).toBe("forbidden");
      expect(await asked(query, b.people.employee, ask)).toMatchObject({ refused: null });
    });
  });
});
