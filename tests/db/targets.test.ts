import { afterAll, describe, expect, it } from "vitest";
import { createPool, type Query, type Row } from "./client";
import { asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";
import { dayFromNow } from "./worked";

const pool = createPool();
afterAll(() => pool.end());
/** Two customers without any targets but those of the test. */
const start: ReturnType<typeof withTwoCustomers> = (work) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await query("delete from public.targets; delete from public.daily_summaries");
    await work(query, a, b);
  });

const save = "public.target_save($1)";
type Typed = { for: "person" | "team" | "role"; who: string; worked?: string; productive?: string; tasks?: string };
const setTarget = (query: Query, person: Person, typed: Typed) => asked(query, person, save, [typed]);

type Hours = {
  number: string;
  name: string;
  worked: number | null;
  productive: number | null;
  worked_target: number | null;
  productive_target: number | null;
};
type Goal = {
  level: string;
  who: string;
  words: string;
  on_time: number;
  late: number;
  missed: number;
  status: string;
};
type Page = {
  may_edit: boolean;
  week: string;
  month: string;
  found: number;
  hours: Hours[];
  goals: Goal[];
  choices: Record<"person" | "team" | "role", { id: string; name: string }[]> | null;
};
const page = (query: Query, person: Person) => asked<Page>(query, person, "public.targets_page()");

/** A day of last week, from its Monday (0) on, and this month's days, in India. */
const lastWeek = (day: number) => dayFromNow(day - 7 - ((new Date(dayFromNow(0)).getUTCDay() + 6) % 7));
const lastMonday = lastWeek(0);
const today = dayFromNow(0);
const month = today.slice(0, 7);
/** A day of the month before this one, so that a test doesn't depend on today's date. */
const before = (day: number) => {
  const first = new Date(`${month}-01T00:00:00Z`);
  first.setUTCMonth(first.getUTCMonth() - 1);
  return `${first.toISOString().slice(0, 7)}-${String(day).padStart(2, "0")}`;
};

const worked = (query: Query, a: Customer, who: Person, day: string, minutes: number, productive: number) =>
  query(
    `insert into public.daily_summaries (entity_id, person_id, day, state, first_at, last_at, worked_min, productive_min, neutral_min)
     values ($1, $2, $3::date, 'complete', $3::date + time '04:00', $3::date + time '12:00', $4, $5, $4 - $5::int)`,
    [a.id, who.id, day, minutes, productive],
  );

async function task(query: Query, a: Customer, who: Person, more: { due?: string; done?: string; title?: string }) {
  await query(
    `insert into public.tasks (entity_id, project_id, board_id, sequence, code, type_id, title, assignee_id, created_by, due_on,
       status, completed_at)
     select $1, $2, $3, n, 'P001-TSK-' || lpad(n::text, 3, '0'), t.id, $4, $5, $5, $6::date, case when $7::date is null then 'todo' else 'done' end,
       ($7::date + time '12:00') at time zone 'Asia/Kolkata'
     from public.task_types t, (select max(sequence) + 1 as n from public.tasks where project_id = $2) s
     where t.entity_id = $1 and t.name = 'Task'`,
    [a.id, a.projects.desk, a.boards.desk, more.title ?? "Pack", who.id, more.due ?? null, more.done ?? null],
  );
}
/** The counts for one month, by the same report that the page of reports shows. */
const counts = async (query: Query, person: Person, day: string) =>
  (
    await asked<{ rows: Goal[] }>(query, person, "public.report_run('completion', $1)", [{ from: day, to: day }])
  ).rows.map(({ who, on_time, late, missed, status }) => ({ who, on_time, late, missed, status }));

describe("targets for hours", () => {
  it("compare the last complete week with what is expected of a person", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await worked(query, a, employee, lastMonday, 480, 300);
      await setTarget(query, admin, { for: "person", who: employee.id, worked: "45", productive: "32.5" });
      const { hours, week, found, may_edit } = await page(query, admin);
      expect({ week, found, may_edit }).toEqual({ week: lastMonday, found: 1, may_edit: true });
      expect(hours).toMatchObject([
        { name: "employee Test", worked: 480, productive: 300, worked_target: 2700, productive_target: 1950 },
      ]);
    });
  });

  it("for a team count for its members, and a person's own comes first", async () => {
    await start(async (query, a) => {
      const { admin, employee, lead } = a.people;
      await setTarget(query, admin, { for: "team", who: a.teams.desk, worked: "40" });
      await setTarget(query, admin, { for: "team", who: a.teams.sales, worked: "30" });
      const targets = async () =>
        Object.fromEntries((await page(query, admin)).hours.map((line) => [line.name, line.worked_target]));
      expect(await targets()).toEqual({ "employee Test": 2400, "lead Test": 1800 });
      await setTarget(query, admin, { for: "person", who: employee.id, worked: "20" });
      expect(await targets()).toEqual({ "employee Test": 1200, "lead Test": 1800 });
      // Someone in two teams has the lower one.
      await query("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
        a.id,
        a.teams.desk,
        lead.id,
      ]);
      expect(await targets()).toEqual({ "employee Test": 1200, "lead Test": 1800 });
    });
  });

  it("go away when every box is emptied, and each change is written down", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      const about = { for: "person", who: employee.id } as const;
      await setTarget(query, admin, { ...about, worked: "45", productive: "32" });
      await setTarget(query, admin, { ...about, worked: "40", productive: "32" });
      await setTarget(query, admin, about);
      expect(await page(query, admin)).toMatchObject({ found: 0, hours: [], goals: [] });
      const lines = await query<{ detail: string; before_after: Row }>(
        "select detail, before_after from public.audit_log where entity_id = $1 and action = 'Target changed' order by created_at, cmin::text::bigint",
        [a.id],
      );
      expect(lines).toMatchObject([
        { detail: "employee Test", before_after: { after: { worked_hours: 45, productive_hours: 32 } } },
        { before_after: { before: { worked_hours: 45 }, after: { worked_hours: 40 } } },
        { before_after: { before: { worked_hours: 40, productive_hours: 32 }, after: { worked_hours: null } } },
      ]);
    });
  });

  it("keep the old one for the weeks before a change", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      // Up to the Saturday of last week, which leaves that week unfinished on every day of this one, also on a Sunday.
      const [monday, saturday] = [lastWeek(-7), lastWeek(5)];
      await worked(query, a, employee, monday, 480, 300);
      await setTarget(query, admin, { for: "person", who: employee.id, worked: "45" });
      await query("update public.targets set starts_on = $1::date - 30", [lastMonday]);
      await setTarget(query, admin, { for: "person", who: employee.id, worked: "20" });
      const { rows } = await asked<{ rows: Row[] }>(query, admin, "public.report_run('targets', $1)", [
        { from: monday, to: saturday },
      ]);
      expect(rows).toMatchObject([{ week: monday, worked: 480, worked_target: 2700 }]);
      const { rows: _, ...about } = await asked<Row>(query, admin, "public.report_run('targets', $1)", [
        { from: monday, to: saturday },
      ]);
      // Nobody has one for productive hours, so there is no column for it.
      expect(about).toMatchObject({ has_worked: true, has_productive: false });
      // The page compares with what holds now.
      expect((await page(query, admin)).hours).toMatchObject([{ worked_target: 1200 }]);
    });
  });

  it("refuse what isn't a number of hours, a target of nobody, and hours for a role", async () => {
    await start(async (query, a, b) => {
      const { admin, employee } = a.people;
      const tried = (typed: Row) => refused(query, admin, save, [typed]);
      const person = { for: "person", who: employee.id };
      expect(await tried({ ...person, worked: "a lot" })).toBe("invalid: worked");
      expect(await tried({ ...person, worked: "169" })).toBe("invalid: worked");
      expect(await tried({ ...person, worked: "0" })).toBe("invalid: worked");
      expect(await tried({ ...person, productive: "-1" })).toBe("invalid: productive");
      expect(await tried({ ...person, worked: "30", productive: "31" })).toBe("invalid: productive");
      expect(await tried({ for: "person", who: b.people.employee.id, worked: "40" })).toBe("invalid: who");
      expect(await tried({ for: "team", who: b.teams.desk, worked: "40" })).toBe("invalid: who");
      expect(await tried({ for: "role", who: "Nobody has this", tasks: "5 tasks a month" })).toBe("invalid: who");
      expect(await tried({ for: "person", who: "", worked: "40" })).toBe("invalid: who");
      expect(await tried({ for: "company", who: a.id, worked: "40" })).toBe("invalid: for");
      await query("update public.users set title = 'Clerk' where id = $1", [employee.id]);
      expect(await tried({ for: "role", who: "Clerk", worked: "40" })).toBe("invalid: worked");
    });
  });
});

describe("targets for tasks", () => {
  it("say what was on time, late and missed in a month", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await setTarget(query, admin, { for: "person", who: employee.id, tasks: "4 tasks a month" });
      await task(query, a, employee, { due: before(10), done: before(9) });
      await task(query, a, employee, { due: before(10), done: before(10) });
      await task(query, a, employee, { done: before(12) });
      await task(query, a, employee, { due: before(10), done: before(14) });
      await task(query, a, employee, { due: before(20) });
      // Finished only after the month was over: it was missed.
      await task(query, a, employee, { due: before(21), done: today });
      expect(await counts(query, admin, before(15))).toEqual([
        { who: "employee Test", on_time: 3, late: 1, missed: 2, status: "behind" },
      ]);
    });
  });

  it("are on track, behind or at risk", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      const status = async (tasks: string) => {
        await setTarget(query, admin, { for: "person", who: employee.id, tasks });
        return (await counts(query, admin, before(15)))[0]?.status;
      };
      for (const day of [3, 4, 5]) await task(query, a, employee, { due: before(day), done: before(day) });
      expect(await status("3 tasks a month")).toBe("on_track");
      expect(await status("4 tasks a month")).toBe("behind");
      expect(await status("5 tasks a month")).toBe("at_risk");
      await task(query, a, employee, { due: before(6) });
      expect(await status("3 tasks a month")).toBe("behind");
    });
  });

  it("with a day of the month want everything finished by then", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await setTarget(query, admin, { for: "team", who: a.teams.desk, tasks: "GST tasks by the 11th" });
      await task(query, a, employee, { title: "GST return", due: before(20), done: before(11) });
      await task(query, a, employee, { title: "Paint the wall", due: before(5) });
      const seen = () => counts(query, admin, before(15));
      expect(await seen()).toEqual([{ who: "Desk", on_time: 1, late: 0, missed: 0, status: "on_track" }]);
      await task(query, a, employee, { title: "File the gst papers", due: before(20), done: before(12) });
      expect(await seen()).toMatchObject([{ on_time: 1, late: 1, missed: 0, status: "behind" }]);
      await task(query, a, employee, { title: "Pay GST", due: before(20) });
      expect(await seen()).toMatchObject([{ on_time: 1, late: 1, missed: 1, status: "at_risk" }]);
    });
  });

  it("count tasks by a word in their title, their label or their type", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await setTarget(query, admin, { for: "person", who: employee.id, tasks: "2 design tasks a month" });
      await task(query, a, employee, { title: "Design a card", done: before(4) });
      await task(query, a, employee, { title: "Redesigned", done: before(4) });
      await task(query, a, employee, { title: "Draw", done: before(4) });
      await query(
        `insert into public.task_labels (entity_id, task_id, label) select entity_id, id, 'Design' from public.tasks where title = 'Draw'`,
      );
      expect(await counts(query, admin, before(15))).toMatchObject([{ on_time: 2, status: "on_track" }]);
    });
  });

  it("for a role are about everyone who has that designation", async () => {
    await start(async (query, a) => {
      const { admin, employee, outsider, lead } = a.people;
      await query("update public.users set title = 'Clerk' where id = any ($1)", [[employee.id, outsider.id]]);
      await setTarget(query, admin, { for: "role", who: "clerk", tasks: "2 tasks a month" });
      await task(query, a, employee, { done: before(4) });
      await task(query, a, outsider, { done: before(4) });
      expect(await counts(query, admin, before(15))).toMatchObject([{ who: "Clerk", on_time: 2 }]);
      // Half of the clerks would make a wrong number.
      expect(await counts(query, lead, before(15))).toEqual([]);
    });
  });

  it("are read as they are typed, also in the company's own word, and refused when they can't be", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      const tried = (tasks: string) => refused(query, admin, save, [{ for: "person", who: employee.id, tasks }]);
      for (const words of ["20 tasks a month", "1 task per month", " 8  Design tasks a month ", "Tasks by the 3rd"])
        expect(await tried(words), words).toBeUndefined();
      for (const words of ["Work hard", "0 tasks a month", "20", "tasks by the 32nd", "5 jobs a month"])
        expect(await tried(words), words).toBe("invalid: tasks");
      await query(
        "insert into public.terminology (entity_id, word, singular, plural) values ($1, 'task', 'Job', 'Jobs')",
        [a.id],
      );
      expect(await tried("5 jobs a month")).toBeUndefined();
    });
  });
});

describe("targets of people who left, and of tasks that were put away", () => {
  it("a team keeps its past months, and only those", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await setTarget(query, admin, { for: "team", who: a.teams.desk, tasks: "1 task a month" });
      await setTarget(query, admin, { for: "person", who: employee.id, tasks: "1 task a month" });
      await task(query, a, employee, { done: before(4) });
      await task(query, a, employee, { done: today });
      await query("update public.users set status = 'deactivated' where id = $1", [employee.id]);
      const past = await counts(query, admin, before(15));
      expect(past).toHaveLength(2);
      expect(past).toContainEqual({ who: "Desk", on_time: 1, late: 0, missed: 0, status: "on_track" });
      const now = await counts(query, admin, today);
      expect(now.map(({ who }) => who)).not.toContain("employee Test");
      expect(now.reduce((sum, { on_time }) => sum + on_time, 0)).toBe(0);
    });
  });

  it("a finished task still counts when it is archived, an unfinished one doesn't", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      await setTarget(query, admin, { for: "person", who: employee.id, tasks: "1 task a month" });
      await task(query, a, employee, { done: before(4), title: "Kept" });
      await task(query, a, employee, { due: before(4), title: "Dropped" });
      await query("update public.tasks set archived_at = now() where title in ('Kept', 'Dropped')");
      expect(await counts(query, admin, before(15))).toEqual([
        { who: "employee Test", on_time: 1, late: 0, missed: 0, status: "on_track" },
      ]);
    });
  });

  it("nobody is behind on the first day of a month", async () => {
    await start(async (query, a) => {
      const { admin, employee } = a.people;
      const status = async (tasks: string, on: string) => {
        await setTarget(query, admin, { for: "person", who: employee.id, tasks });
        const [goal] = await query<{ status: string }>("select status from app.goals_in($1, $2, $3::date, $3::date)", [
          a.id,
          [employee.id],
          on,
        ]);
        return goal!.status;
      };
      await query("update public.tasks set assignee_id = null where entity_id = $1", [a.id]);
      // The month after the next, so that a target set today holds in it.
      const ahead = new Date(`${month}-01T00:00:00Z`);
      ahead.setUTCMonth(ahead.getUTCMonth() + 2);
      const on = (n: number) => `${ahead.toISOString().slice(0, 7)}-${String(n).padStart(2, "0")}`;
      expect(await status("1 task a month", on(1))).toBe("on_track");
      expect(await status("20 tasks a month", on(1))).toBe("on_track");
      expect(await status("1 task a month", on(27))).toBe("on_track");
      expect(await status("20 tasks a month", on(15))).toBe("at_risk");
    });
  });
});

describe("who sets and sees targets", () => {
  it("a Manager sets them for their own people and teams only", async () => {
    await start(async (query, a) => {
      const { lead, employee, outsider, auditor, manager } = a.people;
      await setTarget(query, lead, { for: "person", who: employee.id, worked: "45" });
      await setTarget(query, lead, { for: "team", who: a.teams.desk, tasks: "9 tasks a month" });
      const { choices, may_edit, hours, goals } = await page(query, lead);
      expect(may_edit).toBe(true);
      expect(choices?.person.map(({ name }) => name)).toContain("employee Test");
      expect(choices?.person.map(({ name }) => name)).not.toContain("outsider Test");
      expect(choices?.role).toEqual([]);
      expect(hours).toHaveLength(1);
      expect(goals).toHaveLength(1);
      const tried = (person: Person, typed: Typed) => refused(query, person, save, [typed]);
      expect(await tried(lead, { for: "person", who: outsider.id, worked: "45" })).toBe("invalid: who");
      expect(await tried(lead, { for: "team", who: a.teams.sales, worked: "45" })).toBe("invalid: who");
      expect(await tried(auditor, { for: "person", who: employee.id, worked: "45" })).toBe("not_yours");
      expect(await tried(employee, { for: "person", who: employee.id, worked: "1" })).toBe("not_yours");
      // Nobody lowers what is expected of themselves.
      expect(await tried(lead, { for: "person", who: lead.id, worked: "1" })).toBe("invalid: who");
      expect((await page(query, manager)).may_edit).toBe(true);
    });
  });

  it("shows each person only those they see, and an Employee none", async () => {
    await start(async (query, a, b) => {
      const { admin, employee, outsider, lead, auditor } = a.people;
      await setTarget(query, admin, { for: "person", who: employee.id, worked: "45" });
      await setTarget(query, admin, { for: "person", who: outsider.id, worked: "45", tasks: "2 tasks a month" });
      const names = async (person: Person) => (await page(query, person)).hours.map(({ name }) => name);
      expect(await names(admin)).toEqual(["employee Test", "outsider Test"]);
      expect(await names(lead)).toEqual(["employee Test"]);
      expect((await page(query, lead)).goals).toEqual([]);
      expect(await page(query, auditor)).toMatchObject({ may_edit: false, choices: null, hours: [] });
      expect(await names(b.people.admin)).toEqual([]);
      expect(await refused(query, employee, "public.targets_page()")).toBe("forbidden");
      const seen = await asked<number>(query, lead, "(select count(*)::int from public.targets)");
      expect(seen).toBe(1);
      expect(await asked<number>(query, employee, "(select count(*)::int from public.targets)")).toBe(0);
    });
  });
});
