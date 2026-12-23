import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createPool, type Query, type Row } from "./client";
import { addTask, asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";
import { dayFromNow, timed, yesterday } from "./worked";

const pool = createPool();
afterAll(() => pool.end());
/** Two customers without any time, rates and budgets but those of the test. */
const start: ReturnType<typeof withTwoCustomers> = (work) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await query(`delete from public.timer_segments; delete from public.timer_entries;
      delete from public.rates; delete from public.exchange_rates; delete from public.budgets`);
    // Their clients were put in without asking for a number.
    await query("insert into app.counters (entity_id, kind, last) values ($1, 'client', 1), ($2, 'client', 1)", [
      a.id,
      b.id,
    ]);
    await work(query, a, b);
  });

const audited = (query: Query, a: Customer, action: string) =>
  query<{ detail: string; before_after: Row | null }>(
    "select detail, before_after from public.audit_log where entity_id = $1 and action = $2 order by created_at, ctid",
    [a.id, action],
  );

type Rate = { level: string; target: string; amount: string; currency?: string; starts_on?: string };
async function addRate(query: Query, a: Customer, rate: Rate) {
  const id = randomUUID();
  await asked(query, a.people.admin, "public.rate_save($1, $2, true)", [
    id,
    { currency: "INR", starts_on: "2026-01-01", ...rate },
  ]);
  return id;
}
const setBudget = (query: Query, a: Customer, hours: string, amount = "", person: Person = a.people.admin) =>
  asked(query, person, "public.budget_save($1, $2, $3)", [a.projects.desk, hours, amount]);
type Budget = {
  used_min: number;
  budget_min: number | null;
  budget_amount: number | null;
  is_over: boolean;
  used_amount?: number;
  unpriced_min?: number;
};
type OnProject = { currency: string; may_edit: boolean; budget?: Budget };
const budgetOf = async (query: Query, person: Person) =>
  (await asked<OnProject | null>(query, person, "public.project_budget('P001')"))?.budget;
/** What the project's time costs. A budget must be there for the answer. */
const costs = async (query: Query, a: Customer) => (await budgetOf(query, a.people.admin))!.used_amount;

describe("clients", () => {
  type Line = { id: string; code: string; name: string; projects: number; currency: string; terms: string | null };
  type Page = {
    may_edit: boolean;
    found: number;
    clients: Line[];
    archived: Line[];
    currency: string;
    country: string;
  };
  const page = (query: Query, person: Person) => asked<Page>(query, person, "public.clients_page()");
  const save = "public.client_save($1, $2, $3)";
  const typed = {
    name: "  Northwind Imports ",
    country: "Netherlands",
    currency: "EUR",
    terms: "45 days",
    tax_id: "VAT 1",
    contact_name: "Sam de Boer",
    phone: "+31 10 000 0000",
  };

  it("are added with the next number, changed, and written down", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      const id = randomUUID();
      await asked(query, admin, save, [id, typed, true]);
      // Sent twice, added once.
      await asked(query, admin, save, [id, typed, true]);
      expect((await page(query, admin)).clients).toEqual([
        expect.objectContaining({ code: "CL-01", projects: 2 }),
        { ...typed, id, code: "CL-02", name: "Northwind Imports", projects: 0 },
      ]);
      await asked(query, admin, save, [id, { terms: "", phone: "+31 10 000 0001" }, false]);
      const [, changed] = (await page(query, admin)).clients;
      expect(changed).toMatchObject({ name: "Northwind Imports", terms: null, phone: "+31 10 000 0001" });
      expect(await audited(query, a, "Client added")).toHaveLength(1);
      expect(await audited(query, a, "Client changed")).toHaveLength(1);
    });
  });

  it("refuse what can't be right, box by box", async () => {
    await start(async (query, a) => {
      const wrong = (changes: Row) =>
        refused(query, a.people.admin, save, [randomUUID(), { ...typed, ...changes }, true]);
      expect(await wrong({ name: "x" })).toContain("invalid: name");
      expect(await wrong({ currency: "rupees" })).toContain("invalid: currency");
      expect(await wrong({ terms: "Whenever" })).toContain("invalid: terms");
      expect(await wrong({ phone: "1".repeat(31) })).toContain("invalid: phone");
    });
  });

  it("with projects can't be deleted, only archived and brought back", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      expect(await refused(query, admin, "public.client_delete($1)", [a.client])).toContain("has_projects");
      await asked(query, admin, "public.client_archive($1, true)", [a.client]);
      expect(await page(query, admin)).toMatchObject({ found: 0, clients: [], archived: [{ code: "CL-01" }] });
      expect(await asked(query, admin, "public.clients_page(1, 2, 1)")).toMatchObject({
        archived_found: 1,
        archived: [],
      });
      const choices = await asked<{ clients: Row[] }>(query, admin, "public.work_choices()");
      expect(choices.clients).toEqual([]);
      // Its projects keep it.
      expect(await asked(query, admin, "public.project_page('P001')")).toMatchObject({ client: { name: "Buyer" } });
      await asked(query, admin, "public.client_archive($1, false)", [a.client]);
      expect(await page(query, admin)).toMatchObject({ found: 1, archived: [] });

      const id = randomUUID();
      await asked(query, admin, save, [id, typed, true]);
      await addRate(query, a, { level: "client", target: id, amount: "10" });
      await asked(query, admin, "public.client_delete($1)", [id]);
      expect((await page(query, admin)).found).toBe(1);
      expect(await query("select from public.rates where client_id = $1", [id])).toEqual([]);
      expect(await audited(query, a, "Client deleted")).toHaveLength(1);
    });
  });

  it("are read by Admins and View Only, and by nobody of another company", async () => {
    await start(async (query, a, b) => {
      const { owner, admin, manager, employee, auditor } = a.people;
      expect(await page(query, owner)).toMatchObject({ may_edit: true, found: 1 });
      expect(await page(query, auditor)).toMatchObject({ may_edit: false, found: 1 });
      const change = [a.client, { name: "Other" }, false];
      for (const person of [manager, employee]) {
        expect(await refused(query, person, "public.clients_page()")).toContain("not_yours");
        expect(await refused(query, person, "public.rates_page()")).toContain("not_yours");
      }
      for (const person of [manager, employee, auditor]) {
        expect(await refused(query, person, save, change)).toContain("not_yours");
        expect(await refused(query, person, "public.client_delete($1)", [a.client])).toContain("not_yours");
        expect(await refused(query, person, "public.exchange_rate_save('USD', '80', $1)", [yesterday])).toContain(
          "not_yours",
        );
      }
      expect(await refused(query, b.people.admin, save, change)).toContain("not_found");
      expect(await refused(query, b.people.admin, "public.client_archive($1, true)", [a.client])).toContain(
        "not_found",
      );
      expect(await refused(query, b.people.admin, "public.client_delete($1)", [a.client])).toContain("not_found");
      expect((await page(query, admin)).clients[0]!.name).toBe("Buyer");
    });
  });
});

describe("the price of an hour", () => {
  it("comes from the most specific rate: person, role, project, client", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await query("update public.users set title = 'Packer' where id = $1", [employee.id]);
      await setBudget(query, a, "", "100000");
      await timed(query, a, "10:00", "w60");
      expect(await budgetOf(query, a.people.admin)).toMatchObject({ used_amount: 0, unpriced_min: 60 });
      await addRate(query, a, { level: "client", target: a.client, amount: "100" });
      expect(await costs(query, a)).toBe(100);
      await addRate(query, a, { level: "project", target: a.projects.desk, amount: "200" });
      expect(await costs(query, a)).toBe(200);
      await addRate(query, a, { level: "role", target: "packer", amount: "300" });
      expect(await costs(query, a)).toBe(300);
      await addRate(query, a, { level: "person", target: employee.id, amount: "400" });
      expect(await costs(query, a)).toBe(400);
      // One that begins later doesn't count yet, and another person's or project's never does.
      await addRate(query, a, { level: "person", target: employee.id, amount: "999", starts_on: dayFromNow(1) });
      await addRate(query, a, { level: "person", target: a.people.lead.id, amount: "999" });
      await addRate(query, a, { level: "project", target: a.projects.sales, amount: "999" });
      expect(await budgetOf(query, a.people.admin)).toMatchObject({ used_amount: 400, unpriced_min: 0 });
    });
  });

  it("stays the old one for old hours when a rate changes", async () => {
    await start(async (query, a) => {
      const { employee } = a.people;
      await setBudget(query, a, "", "100000");
      await timed(query, a, "10:00", "w60", { day: "2026-03-31" });
      await timed(query, a, "10:00", "w60", { day: "2026-04-01" });
      // It runs over midnight, and belongs to the day it started on.
      await timed(query, a, "23:30", "w60", { day: "2026-03-31" });
      await addRate(query, a, { level: "person", target: employee.id, amount: "500", starts_on: "2026-01-01" });
      expect(await costs(query, a)).toBe(1500);
      await addRate(query, a, { level: "person", target: employee.id, amount: "800", starts_on: "2026-04-01" });
      expect(await costs(query, a)).toBe(500 + 500 + 800);
    });
  });

  it("is turned into the company's currency with the exchange rate of that day", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      const set = "public.exchange_rate_save('USD', $1, $2)";
      await setBudget(query, a, "", "100000");
      await timed(query, a, "10:00", "w60", { day: "2026-03-31" });
      await timed(query, a, "10:00", "w60", { day: "2026-04-01" });
      await addRate(query, a, { level: "person", target: employee.id, amount: "10.05", currency: "USD" });
      expect(await budgetOf(query, admin)).toMatchObject({ used_amount: 0, unpriced_min: 120 });
      await asked(query, admin, set, ["84.953", "2026-04-01"]);
      expect(await budgetOf(query, admin)).toMatchObject({ used_amount: 853.78, unpriced_min: 60 });
      await asked(query, admin, set, ["80", "2026-03-01"]);
      expect(await budgetOf(query, admin)).toMatchObject({ used_amount: 804 + 853.78, unpriced_min: 0 });
    });
  });

  it("goes by the clock of the place where the person works", async () => {
    await start(async (query, a) => {
      await query("update public.locations set time_zone = 'America/New_York' where id = $1", [a.locations.head]);
      await setBudget(query, a, "", "100000");
      const { employee } = a.people;
      await addRate(query, a, { level: "person", target: employee.id, amount: "500", starts_on: "2026-01-01" });
      await addRate(query, a, { level: "person", target: employee.id, amount: "800", starts_on: "2026-04-01" });
      // Still the evening of 31 March in New York, and an hour after midnight there.
      await timed(query, a, "09:00", "w60", { day: "2026-04-01" });
      expect(await costs(query, a)).toBe(500);
      await timed(query, a, "10:30", "w60", { day: "2026-04-01" });
      expect(await costs(query, a)).toBe(1300);
    });
  });

  it("is exact: many small parts add up without losing any", async () => {
    await start(async (query, a) => {
      await setBudget(query, a, "", "100000");
      await addRate(query, a, { level: "person", target: a.people.employee.id, amount: "0.10" });
      for (let hour = 1; hour <= 3; hour++) await timed(query, a, `0${hour}:00`, "w20", { day: dayFromNow(-hour) });
      expect(await costs(query, a)).toBe(0.1);
    });
  });
});

describe("rates and currencies", () => {
  type Page = {
    may_edit: boolean;
    found: number;
    rates: (Row & { id: string })[];
    currencies: { currency: string; history: { per_unit: number; starts_on: string }[] }[];
    choices: Record<"person" | "role" | "project" | "client", { id: string; name: string }[]> | null;
  };
  const page = (query: Query, person: Person) => asked<Page>(query, person, "public.rates_page()");
  const save = "public.rate_save($1, $2, $3)";

  it("are listed from client to person, the newest first, with what can be picked", async () => {
    await start(async (query, a) => {
      const { admin, employee, auditor } = a.people;
      await query("update public.users set title = 'Packer' where id = $1", [employee.id]);
      await addRate(query, a, { level: "person", target: employee.id, amount: "400" });
      await addRate(query, a, { level: "client", target: a.client, amount: "100", currency: "AED" });
      await addRate(query, a, { level: "role", target: "Packer", amount: "300" });
      await addRate(query, a, { level: "role", target: "Packer", amount: "320.50", starts_on: "2027-04-01" });
      await addRate(query, a, { level: "project", target: a.projects.desk, amount: "200" });
      const list = await page(query, admin);
      expect(list.rates.map(({ level, for: whose, amount, starts_on }) => [level, whose, amount, starts_on])).toEqual([
        ["client", "Buyer", 100, "2026-01-01"],
        ["project", "P001 P001 work", 200, "2026-01-01"],
        ["role", "Packer", 320.5, "2027-04-01"],
        ["role", "Packer", 300, "2026-01-01"],
        ["person", "employee Test", 400, "2026-01-01"],
      ]);
      expect(list.choices!.role).toEqual([{ id: "Packer", name: "Packer" }]);
      expect(list.choices!.client).toEqual([{ id: a.client, name: "Buyer" }]);
      expect(list.choices!.person.map(({ name }) => name)).toContain("employee Test");
      expect(await page(query, auditor)).toMatchObject({ may_edit: false, found: 5, choices: null });
    });
  });

  it("can be put right and deleted, and refuse a second one from the same day", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      const id = await addRate(query, a, { level: "person", target: employee.id, amount: "400" });
      const again = { level: "person", target: employee.id, amount: "500", currency: "INR", starts_on: "2026-01-01" };
      expect(await refused(query, admin, save, [randomUUID(), again, true])).toContain("duplicate: starts_on");
      await asked(query, admin, save, [id, { amount: "450", currency: "USD", starts_on: "2026-02-01" }, false]);
      expect((await page(query, admin)).rates).toEqual([
        expect.objectContaining({ id, level: "person", amount: 450, currency: "USD", starts_on: "2026-02-01" }),
      ]);
      expect((await audited(query, a, "Rate changed"))[0]!.before_after).toMatchObject({ before: { amount: 400 } });
      await asked(query, admin, "public.rate_delete($1)", [id]);
      expect((await page(query, admin)).found).toBe(0);
      expect(await audited(query, a, "Rate deleted")).toHaveLength(1);
    });
  });

  it("refuse what can't be right, box by box, and what belongs to another company", async () => {
    await start(async (query, a, b) => {
      const { admin, employee } = a.people;
      const right = { level: "person", target: employee.id, amount: "400", currency: "INR", starts_on: "2026-01-01" };
      const wrong = (changes: Row) => refused(query, admin, save, [randomUUID(), { ...right, ...changes }, true]);
      expect(await wrong({ level: "team" })).toContain("invalid: level");
      expect(await wrong({ target: "" })).toContain("invalid: target");
      expect(await wrong({ level: "role", target: "Astronaut" })).toContain("invalid: target");
      for (const amount of ["", "-1", "1.234", "1e5", "1,200"])
        expect(await wrong({ amount })).toContain("invalid: amount");
      expect(await wrong({ starts_on: "" })).toContain("invalid: starts_on");
      expect(await wrong({ target: b.people.employee.id })).toContain("invalid: target");
      expect(await wrong({ level: "client", target: b.client })).toContain("invalid: target");
      expect(await wrong({ level: "project", target: b.projects.desk })).toContain("invalid: target");
      const id = await addRate(query, a, right);
      expect(await refused(query, b.people.admin, save, [id, right, false])).toContain("not_found");
      expect(await refused(query, b.people.admin, "public.rate_delete($1)", [id])).toContain("not_found");
    });
  });

  it("keep every exchange rate, typed by hand, with its day", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      const set = "public.exchange_rate_save($1, $2, $3)";
      await asked(query, admin, set, ["USD", "84.95", dayFromNow(-20)]);
      await asked(query, admin, set, ["USD", "85.1", yesterday]);
      await asked(query, admin, set, ["USD", "85.10", yesterday]);
      await asked(query, admin, set, ["AED", "23.131234", yesterday]);
      expect((await page(query, admin)).currencies).toEqual([
        { currency: "AED", history: [{ per_unit: 23.131234, starts_on: yesterday }] },
        {
          currency: "USD",
          history: [
            { per_unit: 85.1, starts_on: yesterday },
            { per_unit: 84.95, starts_on: dayFromNow(-20) },
          ],
        },
      ]);
      await asked(query, admin, set, ["USD", "85.2", yesterday]);
      expect((await page(query, admin)).currencies[1]!.history).toHaveLength(2);
      expect(await audited(query, a, "Exchange rate set")).toHaveLength(4);
      expect(await refused(query, admin, set, ["INR", "1", yesterday])).toContain("invalid: currency");
      expect(await refused(query, admin, set, ["USD", "0", yesterday])).toContain("invalid: per_unit");
      expect(await refused(query, admin, set, ["USD", "85", dayFromNow(1)])).toContain("invalid: starts_on");
    });
  });
});

describe("budgets", () => {
  type Page = {
    found: number;
    is_team: boolean;
    projects: (Budget & { code: string })[];
    weeks: { code: string; minutes: { week: string; minutes: number }[] } | null;
  };
  const page = (query: Query, person: Person, chosen?: string) =>
    asked<Page>(query, person, "public.budgets_page(1, $1)", [chosen ?? null]);
  const job = (query: Query) => query("select app.job_budgets()");
  const told = (query: Query, person: Person) =>
    query<{ facts: Row; link: string }>(
      "select facts, link from public.notifications where person_id = $1 and event = 'over_budget' order by created_at",
      [person.id],
    );

  it("say so once when 100 hours of 100 are used", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      await setBudget(query, a, "100");
      for (let day = 1; day <= 9; day++) await timed(query, a, "06:00", "w660", { day: dayFromNow(-day) });
      await job(query);
      expect(await told(query, admin)).toEqual([]);
      expect(await budgetOf(query, admin)).toMatchObject({ used_min: 5940, budget_min: 6000, is_over: false });
      await timed(query, a, "06:00", "w60", { day: dayFromNow(-10) });
      await job(query);
      await timed(query, a, "08:00", "w60", { day: dayFromNow(-10) });
      await job(query);
      await job(query);
      const facts = { code: "P001", name: "P001 work", budget_min: 6000, budget_amount: null, currency: "INR" };
      // The Admin, and the manager who owns the project.
      for (const person of [admin, lead]) expect(await told(query, person)).toEqual([{ facts, link: "/project-P001" }]);
      for (const person of [a.people.owner, a.people.manager, a.people.employee, a.people.auditor])
        expect(await told(query, person)).toEqual([]);
      expect(await query("select delivery from public.alerts where type = 'over_budget'")).toEqual([
        { delivery: "instant" },
      ]);
      expect(await budgetOf(query, admin)).toMatchObject({ used_min: 6060, is_over: true });
      // A bigger budget can be used up again.
      await setBudget(query, a, "102");
      await job(query);
      expect(await told(query, admin)).toHaveLength(1);
      await timed(query, a, "10:00", "w60", { day: dayFromNow(-10) });
      await job(query);
      expect(await told(query, admin)).toHaveLength(2);
    });
  });

  it("say so too when the money is used up, by time or by a new price", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      await setBudget(query, a, "100", "1000");
      await addRate(query, a, { level: "client", target: a.client, amount: "100" });
      await timed(query, a, "10:00", "w300");
      await job(query);
      expect(await told(query, admin)).toEqual([]);
      await addRate(query, a, { level: "project", target: a.projects.desk, amount: "200" });
      await job(query);
      expect(await told(query, admin)).toEqual([
        {
          facts: { code: "P001", name: "P001 work", budget_min: null, budget_amount: 1000, currency: "INR" },
          link: "/project-P001",
        },
      ]);
    });
  });

  it("say so to the roles of their alert rule, at once or in the daily email, from the company's own percentage", async () => {
    await start(async (query, a) => {
      const { admin, lead, owner } = a.people;
      await setBudget(query, a, "2", "1000");
      await addRate(query, a, { level: "client", target: a.client, amount: "100" });
      await timed(query, a, "10:00", "w96");
      await job(query);
      expect(await told(query, owner)).toEqual([]);
      await asked(query, admin, "public.alert_rule_switch('over_budget', false)");
      await asked(query, admin, "public.alert_rule_save('over_budget', $1)", [
        JSON.stringify({ limit: 80, send_to: ["super_admin", "manager"], delivery: "digest" }),
      ]);
      await job(query);
      expect(await told(query, owner)).toEqual([]);
      await asked(query, admin, "public.alert_rule_switch('over_budget', true)");
      await job(query);
      expect(await told(query, owner)).toMatchObject([
        { facts: { budget_min: 120, budget_amount: null, percent: 80 } },
      ]);
      expect(await told(query, lead)).toHaveLength(1);
      expect(await told(query, admin)).toEqual([]);
      expect(await query("select from app.digest_lines where user_id = $1", [owner.id])).toHaveLength(1);
      expect(await query("select from app.outbox where user_id = $1 and event = 'over_budget'", [owner.id])).toEqual(
        [],
      );
      const alerts = () =>
        query(
          "select detail ->> 'by' as by, delivery from public.alerts where entity_id = $1 and type = 'over_budget'",
          [a.id],
        );
      expect(await alerts()).toEqual([{ by: "hours", delivery: "digest" }]);
      // The money is another alert, and not for those who may not see it.
      await addRate(query, a, { level: "project", target: a.projects.desk, amount: "600" });
      await job(query);
      expect(await alerts()).toHaveLength(2);
      expect(await told(query, owner)).toHaveLength(2);
      expect(await told(query, lead)).toHaveLength(1);
    });
  });

  it("count a timer that is still running", async () => {
    await start(async (query, a) => {
      await setBudget(query, a, "1");
      await job(query);
      const [entry] = await query<{ id: string }>(
        `insert into public.timer_entries (entity_id, task_id, person_id, started_at, state)
         values ($1, $2, $3, now() - interval '61 minutes', 'running') returning id`,
        [a.id, a.task, a.people.employee.id],
      );
      await query(
        `insert into public.timer_segments (entity_id, timer_entry_id, from_at, kind)
         values ($1, $2, now() - interval '61 minutes', 'work')`,
        [a.id, entry!.id],
      );
      await job(query);
      expect(await told(query, a.people.admin)).toHaveLength(1);
    });
  });

  it("try again when telling failed", async () => {
    await start(async (query, a) => {
      await setBudget(query, a, "1");
      await timed(query, a, "10:00", "w60");
      await query("alter table public.alerts add constraint broken check (type <> 'over_budget') not valid");
      const [said] = await query<{ job_budgets: string }>("select app.job_budgets()");
      expect(said!.job_budgets).toContain("broken");
      await query("alter table public.alerts drop constraint broken");
      await job(query);
      expect(await told(query, a.people.admin)).toHaveLength(1);
    });
  });

  it("never tell a Manager what an hour costs, nor how much money is used", async () => {
    await start(async (query, a) => {
      const { lead, admin, auditor } = a.people;
      await setBudget(query, a, "10", "1000");
      await addRate(query, a, { level: "client", target: a.client, amount: "123.45" });
      await timed(query, a, "10:00", "w120");
      const line = { used_min: 120, budget_min: 600, budget_amount: 1000, is_over: false };
      expect(await budgetOf(query, lead)).toEqual(line);
      expect((await page(query, lead)).projects).toEqual([{ code: "P001", name: "P001 work", ...line }]);
      expect(await budgetOf(query, admin)).toEqual({ ...line, used_amount: 246.9, unpriced_min: 0 });
      expect(await budgetOf(query, auditor)).toBeUndefined();
      for (const what of ["rates", "exchange_rates"])
        expect(await asked(query, lead, `(select count(*) from public.${what})`)).toBe("0");
      expect(await refused(query, lead, "public.rates_page()")).toContain("not_yours");
    });
  });

  it("don't let a Manager find out by changing someone's time until the money is used up", async () => {
    await start(async (query, a) => {
      const { lead, admin, owner } = a.people;
      await setBudget(query, a, "10", "1000");
      await addRate(query, a, { level: "client", target: a.client, amount: "250" });
      const timer = await timed(query, a, "01:00", "w239");
      const lasts = (minutes: number) =>
        asked(query, owner, "public.timer_edit($1, $2, 'Forgot to stop it')", [timer, minutes]);
      const seen = async () => [(await budgetOf(query, lead))!.is_over, (await page(query, lead)).projects[0]!.is_over];
      await job(query);
      expect(await told(query, admin)).toHaveLength(0);
      await lasts(240);
      await job(query);
      expect((await budgetOf(query, admin))!.is_over).toBe(true);
      expect(await told(query, admin)).toMatchObject([{ facts: { budget_min: null, budget_amount: 1000 } }]);
      expect(await seen()).toEqual([false, false]);
      expect(await told(query, lead)).toEqual([]);
      expect(await refused(query, lead, "(select max(told_at) from public.budgets)")).toContain("permission denied");
      // The hours they do hear about. The Admin knows already.
      await lasts(600);
      await job(query);
      await job(query);
      expect(await seen()).toEqual([true, true]);
      expect(await told(query, lead)).toMatchObject([{ facts: { budget_min: 600, budget_amount: null } }]);
      expect(await told(query, admin)).toHaveLength(1);
      // Two alerts: a Manager finds the one about the hours in Alerts, and never the one about the money (M16).
      expect(
        await query("select detail ->> 'by' as by from public.alerts where type = 'over_budget' order by 1"),
      ).toEqual([{ by: "hours" }, { by: "money" }]);
    });
  });

  it("say so whatever it is that uses them up", async () => {
    const change = (work: (query: Query, a: Customer) => Promise<unknown>) =>
      start(async (query, a) => {
        const { employee, admin } = a.people;
        await query("update public.users set title = 'Packer' where id = $1", [employee.id]);
        await setBudget(query, a, "100", "1000");
        await addRate(query, a, { level: "client", target: a.client, amount: "10", currency: "USD" });
        await addRate(query, a, { level: "role", target: "Packer", amount: "1", currency: "USD" });
        await asked(query, admin, "public.exchange_rate_save('USD', '80', '2026-01-01')");
        await timed(query, a, "10:00", "w120");
        await job(query);
        expect(await told(query, admin)).toEqual([]);
        await work(query, a);
        await job(query);
        expect(await told(query, admin), String(work)).toHaveLength(1);
      });
    // Another designation, which has no rate of its own: then the client's.
    await change((query, a) => query("update public.users set title = 'Driver' where id = $1", [a.people.employee.id]));
    await change((query, a) =>
      asked(query, a.people.admin, "public.exchange_rate_save('USD', '900', $1)", [yesterday]),
    );
    await change(async (query, a) => {
      await query("update public.projects set archived_at = now() where id = $1", [a.projects.desk]);
      await asked(query, a.people.admin, "public.exchange_rate_save('USD', '900', $1)", [yesterday]);
      await job(query);
      expect(await told(query, a.people.admin)).toEqual([]);
      await query("update public.projects set archived_at = null where id = $1", [a.projects.desk]);
    });
    await change(async (query, a) => {
      const other = await addTask(query, a.people.admin, { title: "Sell", project_id: a.projects.sales });
      await timed(query, a, "13:00", "w1380", { task: other.id, day: dayFromNow(-9) });
      await job(query);
      expect(await told(query, a.people.admin)).toEqual([]);
      await query(
        `update public.tasks set project_id = $2, board_id = (select id from public.boards where project_id = $2 limit 1)
         where id = $1`,
        [other.id, a.projects.desk],
      );
    });
    await change(async (query, a) => {
      await query("update public.projects set client_id = null where id = $1", [a.projects.desk]);
      await query("update public.users set title = 'Driver' where id = $1", [a.people.employee.id]);
      await job(query);
      expect(await told(query, a.people.admin)).toEqual([]);
      await query("update public.projects set client_id = $2 where id = $1", [a.projects.desk, a.client]);
    });
    // A timer that is paused, not stopped.
    await change(async (query, a) => {
      const timer = await timed(query, a, "13:00", "w5980", { day: dayFromNow(-9) });
      await query(
        "update public.timer_entries set state = 'running', ended_at = null, stop_reason = null where id = $1",
        [timer],
      );
      await query("delete from app.budgets_to_look_at");
      await query("insert into app.budget_looks (project_id, looked_at) values ($1, now())", [a.projects.desk]);
      await job(query);
      expect(await told(query, a.people.admin)).toEqual([]);
      await query("update public.timer_entries set state = 'paused' where id = $1", [timer]);
    });
  });

  it("tell the Super Admin when no Admin can open the budget", async () => {
    await start(async (query, a) => {
      const { owner, admin } = a.people;
      await setBudget(query, a, "1");
      await query("update public.users set has_work_login = false where id = $1", [admin.id]);
      await timed(query, a, "10:00", "w60");
      await job(query);
      expect(await told(query, admin)).toEqual([]);
      expect(await told(query, owner)).toHaveLength(1);
    });
  });

  it("are read by whoever runs the project, not by whoever has a task in it", async () => {
    await start(async (query, a, b) => {
      const { owner, admin, manager, lead, employee, outsider } = a.people;
      await setBudget(query, a, "10");
      await addTask(query, admin, { title: "Help out", project_id: a.projects.desk, assignee_id: manager.id });
      expect(await asked(query, admin, "public.project_budget('p001')")).toMatchObject({
        may_edit: true,
        currency: "INR",
      });
      expect(await asked(query, lead, "public.project_budget('P001')")).toMatchObject({ may_edit: false });
      expect(await page(query, owner)).toMatchObject({ found: 1, is_team: false });
      expect(await page(query, lead)).toMatchObject({ found: 1, is_team: true });
      for (const person of [employee, outsider]) {
        expect(await asked(query, person, "public.project_budget('P001')")).toBeNull();
        expect(await refused(query, person, "public.budgets_page()")).toContain("not_yours");
        expect(await asked(query, person, "(select count(*) from public.budgets)")).toBe("0");
      }
      expect((await page(query, b.people.admin)).found).toBe(0);
      const save = ["public.budget_save($1, '5', '')", [a.projects.desk]] as [string, unknown[]];
      expect(await refused(query, lead, ...save)).toContain("not_yours");
      expect(await refused(query, outsider, ...save)).toContain("not_found");
      expect(await refused(query, b.people.admin, ...save)).toContain("not_found");
    });
  });

  it("keep their history when they change, and can be taken away", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      await setBudget(query, a, "100", "5000.50");
      await setBudget(query, a, "100", "5000.5");
      await setBudget(query, a, "120.5");
      expect(await budgetOf(query, admin)).toMatchObject({ budget_min: 7230, budget_amount: null });
      await setBudget(query, a, "");
      expect(await budgetOf(query, admin)).toBeUndefined();
      expect((await page(query, admin)).found).toBe(0);
      expect(await query("select minutes, amount::text from public.budgets order by place")).toEqual([
        { minutes: 6000, amount: "5000.50" },
        { minutes: 7230, amount: null },
        { minutes: null, amount: null },
      ]);
      expect((await audited(query, a, "Budget set")).map(({ before_after }) => before_after!.before)).toEqual([
        null,
        { minutes: 6000, amount: 5000.5 },
      ]);
      expect(await audited(query, a, "Budget removed")).toHaveLength(1);
      for (const hours of ["0", "-2", "ten", "1.234"])
        expect(await refused(query, admin, "public.budget_save($1, $2, '')", [a.projects.desk, hours])).toContain(
          "invalid: hours",
        );
      expect(await refused(query, admin, "public.budget_save($1, '', '0')", [a.projects.desk])).toContain(
        "invalid: amount",
      );
    });
  });

  it("show the hours of six weeks, of the chosen project or the one that is furthest", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      await setBudget(query, a, "100");
      await asked(query, admin, "public.budget_save($1, '10', '')", [a.projects.sales]);
      const other = await addTask(query, admin, { title: "Sell", project_id: a.projects.sales });
      await timed(query, a, "10:00", "w90");
      await timed(query, a, "10:00", "w30", { day: dayFromNow(-70) });
      await timed(query, a, "12:00", "w60", { task: other.id });
      const furthest = (await page(query, admin)).weeks!;
      expect(furthest).toMatchObject({ code: "P002" });
      const chosen = (await page(query, admin, "P001")).weeks!;
      expect(chosen.minutes).toHaveLength(6);
      expect(chosen.minutes.reduce((sum, { minutes }) => sum + minutes, 0)).toBe(90);
      expect((await page(query, admin, "P404")).weeks).toMatchObject({ code: "P002" });
      // The chosen one doesn't have to be on this page of the list.
      const second = await asked<Page>(query, admin, "public.budgets_page(2, 'P001', 1)");
      expect([second.projects.map(({ code }) => code), second.weeks!.code]).toEqual([["P002"], "P001"]);
      // Money counts as much as hours, for those who may know.
      await setBudget(query, a, "100", "100");
      await addRate(query, a, { level: "project", target: a.projects.desk, amount: "40" });
      expect((await page(query, admin)).weeks).toMatchObject({ code: "P001" });
      expect((await page(query, a.people.lead)).weeks).toMatchObject({ code: "P002" });
    });
  });

  it("go with a project that is deleted, and so do its rates", async () => {
    await start(async (query, a) => {
      await setBudget(query, a, "100");
      await addRate(query, a, { level: "project", target: a.projects.desk, amount: "10" });
      await asked(query, a.people.admin, "public.project_delete($1)", [a.projects.desk]);
      expect(await query("select from public.budgets where entity_id = $1", [a.id])).toEqual([]);
      expect(await query("select from public.rates where entity_id = $1", [a.id])).toEqual([]);
    });
  });
});
