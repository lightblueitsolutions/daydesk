import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, refusal, trial, type Query } from "./client";
import { dayBefore, minutes, orgA, upload, yesterday } from "./device-data";
import { createCustomer, createTwoCustomers, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => work(query, await createCustomer(query, "Customer A", orgA)));

type Input = { keys: number; typing_keys: number; typing: number; clicks: number; mouse: number };
type Typed = {
  people: { number: string; name: string; title: string | null; input: Input | null }[];
  found: number;
  any: boolean;
  fastest: { number: string; name: string; short: string; typing_keys: number; typing: number }[];
};

const typedFor = (
  query: Query,
  reader: Person,
  from: string | null = yesterday,
  to: string | null = yesterday,
  page = 1,
) =>
  as(
    query,
    reader.signIn,
    async () =>
      (await query<{ typed: Typed }>("select public.typing_period($1, $2, $3) as typed", [from, to, page]))[0]!.typed,
  );
/** A day's figures as the summaries job leaves them. */
const summed = (query: Query, a: Customer, person: Person, day: string, input: Partial<Input>, state = "complete") =>
  query(
    `insert into public.daily_summaries (entity_id, day, person_id, state, keys, typing_keys, typing_min, clicks, mouse_min)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      a.id,
      day,
      person.id,
      state,
      input.keys ?? input.typing_keys ?? 0,
      input.typing_keys ?? 0,
      input.typing ?? 0,
      input.clicks ?? 0,
      input.mouse ?? 0,
    ],
  );
const names = (typed: Typed) => typed.people.map(({ name }) => name.replace(" Test", ""));
const inputOf = (typed: Typed, name: string) => typed.people.find((person) => person.name === `${name} Test`)?.input;

describe("typing and mouse over a period", () => {
  it("adds up what the devices sent. A minute with fewer than 10 key presses isn't a typing minute", async () => {
    await withCustomer(async (query, a) => {
      const sent = minutes("10:00", "kkkkkkmm");
      sent[0]!.keys = 9;
      await upload(query, "employee", { minutes: sent });
      await query("select app.job_summaries()");
      const typed = await typedFor(query, a.people.admin);
      expect(inputOf(typed, "employee")).toEqual({ keys: 209, typing_keys: 200, typing: 5, clicks: 6, mouse: 2 });
      expect(inputOf(typed, "lead")).toBeNull();
      expect(typed.any).toBe(true);
    });
  });

  it("counts the first and the last day, nothing outside them, and all days when it has no beginning", async () => {
    await withCustomer(async (query, a) => {
      for (const [ago, keys] of [
        [0, 1],
        [6, 20],
        [7, 300],
        [400, 4000],
      ] as const)
        await summed(query, a, a.people.employee, dayBefore(ago), { keys });
      const keys = async (from: string | null, to: string | null = yesterday) =>
        inputOf(await typedFor(query, a.people.admin, from, to), "employee")?.keys;
      expect(await keys(dayBefore(6))).toBe(21);
      expect(await keys(null)).toBe(4321);
      expect(await keys(null, null)).toBe(4321);
      expect(await keys(dayBefore(7), dayBefore(6))).toBe(320);
      expect(await keys(dayBefore(5), dayBefore(1))).toBeUndefined();
    });
  });

  it("a day without data isn't a day of nothing", async () => {
    await withCustomer(async (query, a) => {
      await summed(query, a, a.people.employee, yesterday, {}, "no_data");
      const typed = await typedFor(query, a.people.admin);
      expect(inputOf(typed, "employee")).toBeNull();
      expect(typed.any).toBe(false);
    });
  });

  it("names the 12 fastest of everyone, and nobody with fewer than 5 typing minutes", async () => {
    await withCustomer(async (query, a) => {
      await query(
        `with made as (
           insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status)
             select u.entity_id, app.new_user_number(), 'New', to_char(n, 'FM000'), u.role_id, u.home_location_id, u.area_id, 'active'
             from public.users u, generate_series(1, 60) n where u.id = $1 returning id, entity_id, last_name)
         insert into public.daily_summaries (entity_id, day, person_id, state, keys, typing_keys, typing_min)
           select entity_id, $2::date, id, 'complete', last_name::int * 100, last_name::int * 100, case when last_name = '060' then 4 else 10 end
           from made`,
        [a.people.employee.id, yesterday],
      );
      const [first, second] = [
        await typedFor(query, a.people.admin),
        await typedFor(query, a.people.admin, yesterday, yesterday, 2),
      ];
      expect(first.fastest.map(({ name }) => name)).toEqual(Array.from({ length: 12 }, (_, n) => `New 0${59 - n}`));
      expect(first.fastest[0]).toMatchObject({ short: "New", typing_keys: 5900, typing: 10 });
      expect(second.fastest).toEqual(first.fastest);
      expect(first.found).toBe(67);
      expect([first.people.length, second.people.length]).toEqual([50, 17]);
      const [past, before] = [
        await typedFor(query, a.people.admin, yesterday, yesterday, 9),
        await typedFor(query, a.people.admin, yesterday, yesterday, -1),
      ];
      expect(past).toEqual({ ...first, people: [] });
      expect(before).toEqual(first);
      expect(new Set([...names(first), ...names(second)]).size).toBe(67);
    });
  });

  it("leaves out people who aren't monitored, and those who left before the period", async () => {
    await withCustomer(async (query, a) => {
      await summed(query, a, a.people.employee, yesterday, { typing_keys: 500, typing: 10 });
      await summed(query, a, a.people.outsider, yesterday, { typing_keys: 900, typing: 10 });
      await query("update public.users set is_monitored = false where id = $1", [a.people.outsider.id]);
      await query("update public.users set status = 'deactivated' where id = $1", [a.people.employee.id]);
      const typed = await typedFor(query, a.people.admin);
      expect(names(typed)).toEqual(["admin", "auditor", "employee", "lead", "manager", "owner"]);
      expect(typed.fastest.map(({ name }) => name)).toEqual(["employee Test"]);
      expect(names(await typedFor(query, a.people.admin, dayBefore(3), dayBefore(2)))).not.toContain("employee");
    });
  });
});

describe("who sees it", () => {
  it("a Manager sees their own data and their reportees', all of the chain or only the direct ones", async () => {
    await withCustomer(async (query, a) => {
      expect(names(await typedFor(query, a.people.manager))).toEqual(["employee", "lead", "manager"]);
      await query("update public.entities set reporting_chain = 'direct' where id = $1", [a.id]);
      expect(names(await typedFor(query, a.people.manager))).toEqual(["lead", "manager"]);
    });
  });

  it("a Manager without reportees sees themselves and who is in their viewing scope", async () => {
    await withCustomer(async (query, a) => {
      await query("delete from public.team_members where entity_id = $1", [a.id]);
      await summed(query, a, a.people.lead, yesterday, { typing_keys: 500, typing: 10 });
      await summed(query, a, a.people.outsider, yesterday, { typing_keys: 900, typing: 10 });
      const alone = await typedFor(query, a.people.lead);
      expect(names(alone)).toEqual(["lead"]);
      expect(alone.fastest.map(({ name }) => name)).toEqual(["lead Test"]);
      const [scope] = await query<{ id: string }>(
        "insert into public.scope_sets (entity_id) values ($1) returning id",
        [a.id],
      );
      await query("update public.users set scope_set_id = $1 where id = $2", [scope!.id, a.people.lead.id]);
      await query(
        `insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id)
         values ($1, $2, 'include', 'person', $3)`,
        [a.id, scope!.id, a.people.employee.id],
      );
      expect(names(await typedFor(query, a.people.lead))).toEqual(["employee", "lead"]);
    });
  });

  it("an Employee gets a refusal, also about themselves, and nobody sees another customer's people", async () => {
    await trial(pool, async (query) => {
      const { a, b } = await createTwoCustomers(query);
      await summed(query, b, b.people.employee, yesterday, { typing_keys: 900, typing: 10 });
      const call = `select public.typing_period('${yesterday}', '${yesterday}')`;
      expect(await as(query, a.people.employee.signIn, () => refusal(query, call))).toContain("forbidden");
      const typed = await typedFor(query, a.people.owner);
      expect(typed).toMatchObject({ found: 7, any: false, fastest: [] });
    });
  });
});
