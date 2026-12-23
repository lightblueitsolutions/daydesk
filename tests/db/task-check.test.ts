import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createPool, type Query, type Row } from "./client";
import { addTask, asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
/** Two customers whose managers see only their own reportees. */
const start: ReturnType<typeof withTwoCustomers> = (work) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await query("update public.entities set reporting_chain = 'direct'");
    await work(query, a, b);
  });

// Everything happens yesterday, in India, where the made-up customers' locations are.
const yesterday = new Date(Date.now() + 5.5 * 3_600_000 - 86_400_000).toISOString().slice(0, 10);
const at = (time: string) => new Date(`${yesterday}T${time}+05:30`);
const after = (time: string, minutes: number) => new Date(at(time).getTime() + minutes * 60_000);

/** A timer on a task, that ran from a time on: "w40 p10 w20" is work, a pause and work again. */
async function timed(
  query: Query,
  a: Customer,
  from: string,
  parts: string,
  more: { task?: string; who?: Person } = {},
) {
  const { task = a.task, who = a.people.employee } = more;
  const lengths = parts
    .split(" ")
    .map((part) => ({ kind: part[0] === "w" ? "work" : "paused", lasts: +part.slice(1) }));
  const [entry] = await query<{ id: string }>(
    `insert into public.timer_entries (entity_id, task_id, person_id, started_at, ended_at, state, stop_reason)
     values ($1, $2, $3, $4, $5, 'stopped', 'person') returning id`,
    [
      a.id,
      task,
      who.id,
      at(from),
      after(
        from,
        lengths.reduce((sum, { lasts }) => sum + lasts, 0),
      ),
    ],
  );
  let begins = 0;
  for (const { kind, lasts } of lengths) {
    await query(
      "insert into public.timer_segments (entity_id, timer_entry_id, from_at, to_at, kind) values ($1, $2, $3, $4, $5)",
      [a.id, entry!.id, after(from, begins), after(from, (begins += lasts)), kind],
    );
  }
  return entry!.id;
}

/** What the employee's PC sent: "Tally 40, youtube.com 3, private 10". A name with a dot is a website, in a browser. */
async function used(query: Query, a: Customer, from: string, what: string) {
  let begins = 0;
  for (const part of what.split(", ")) {
    const [, name, lasts] = /^(.+) (\d+)$/.exec(part)!;
    const [starts, ends] = [after(from, begins), after(from, (begins += Number(lasts)))];
    const here = [a.id, a.pcs.employee, a.people.employee.id, a.locations.head, a.areas.stores, starts, ends];
    await query(
      `insert into public.activity_minutes (entity_id, pc_id, person_id, location_id, area_id, minute_at, state, keys)
       select $1, $2, $3, $4, $5, m, $8, $9 from generate_series($6::timestamptz, $7::timestamptz - interval '1 minute', '1 minute') m`,
      [...here, name === "private" ? "private" : "active", name === "private" ? 0 : 20],
    );
    if (name !== "private")
      await query(
        `insert into public.app_usage (entity_id, pc_id, person_id, location_id, area_id, started_at, ended_at, id, app_name, site_host)
         values ($1, $2, $3, $4, $5, $6, $7, gen_random_uuid(), $8, $9)`,
        [...here, name!.includes(".") ? "Google Chrome" : name, name!.includes(".") ? name : null],
      );
  }
}

/** The lists of a customer: Tally is productive already. */
async function lists(query: Query, a: Customer, items: [verdict: string, kind: string, name: string, team?: string][]) {
  for (const [verdict, kind, name, team] of items) {
    await query(
      "insert into public.productivity_groups (entity_id, team_id, verdict) values ($1, $2, $3) on conflict do nothing",
      [a.id, team ?? null, verdict],
    );
    await query(
      `insert into public.productivity_items (entity_id, group_id, kind, name)
       select $1, id, $4, $5 from public.productivity_groups
       where entity_id = $1 and team_id is not distinct from $2::uuid and verdict = $3`,
      [a.id, team ?? null, verdict, kind, name],
    );
  }
}
const common: Parameters<typeof lists>[2] = [
  ["neutral", "app", "Microsoft Teams"],
  ["neutral", "site", "web.whatsapp.com"],
  ["unproductive", "site", "youtube.com"],
];
const expected = (query: Query, a: Customer, ...names: string[]) =>
  asked(query, a.people.owner, "public.expected_save($1, $2)", [a.projects.desk, names]);
const ownList = async (query: Query, task: string) =>
  (
    await query<{ name: string }>("select name from public.expected_apps where task_id = $1 order by created_at", [
      task,
    ])
  ).map(({ name }) => name);

const check = (query: Query) => query("select app.job_task_checks()");
/** The quarter of an hour goes by. */
const later = async (query: Query) => {
  await query("update app.checked_timers set checked_at = checked_at - interval '16 minutes'");
  await check(query);
};
const found = async (query: Query, timer: string) =>
  (
    await query<{ words: string }>(
      `select app_or_site || ' ' || minutes || ' ' || tier || ' ' || state as words from public.task_checks
       where timer_entry_id = $1 order by app_or_site`,
      [timer],
    )
  ).map(({ words }) => words);

type Line = {
  id: string;
  who: string;
  code: string;
  app: string | null;
  minutes: number;
  tier: string;
  state: string;
} & Row;
type Page = {
  open: number;
  found: number;
  off_for: number;
  has_pcs: boolean;
  may_decide: boolean;
  lines: Line[];
} & Row;
const page = (query: Query, person: Person, show = "open", day = yesterday) =>
  asked<Page>(query, person, "public.checks_page($1, $2, 1)", [day, show]);
type TaskPage = { expected: { from_project: string[]; own: string[]; may_edit: boolean } | null; flags: Line[] | null };

describe("what the check finds in a timer", () => {
  it("nothing for an expected app, a flag after 10 minutes for an allowed one, and after 2 for any other", async () => {
    await start(async (query, a) => {
      await lists(query, a, common);
      await expected(query, a, "Tally", "gst.gov.in");
      const timer = await timed(query, a, "10:00", "w180");
      await used(
        query,
        a,
        "10:00",
        "Tally 60, services.gst.gov.in 20, Microsoft Teams 10, web.whatsapp.com 11, youtube.com 2, www.youtube.com 1, Solitaire 2, chess.example 3",
      );
      await check(query);
      expect(await found(query, timer)).toEqual([
        "chess.example 3 not_allowed open",
        "services.gst.gov.in 20 expected fine",
        "Tally 60 expected fine",
        "web.whatsapp.com 11 allowed_not_expected open",
        "youtube.com 3 not_allowed open",
      ]);
    });
  });

  it("only what was used while the timer ran, and private time shows as private", async () => {
    await start(async (query, a) => {
      await lists(query, a, common);
      await expected(query, a, "Tally");
      const timer = await timed(query, a, "10:00", "w10 p20 w30");
      await used(
        query,
        a,
        "09:30",
        "youtube.com 30, Tally 8, youtube.com 2, youtube.com 20, Tally 10, private 15, Tally 5, youtube.com 30",
      );
      await check(query);
      expect(await found(query, timer)).toEqual(["Private time 15 private fine", "Tally 23 expected fine"]);
    });
  });

  it("without an expected list there are no flags, and a task adds to the list of its project", async () => {
    await start(async (query, a) => {
      await lists(query, a, common);
      const first = await timed(query, a, "10:00", "w30");
      await used(query, a, "10:00", "youtube.com 30, Tally 30");
      await check(query);
      expect(await found(query, first)).toEqual([]);

      await expected(query, a, "Tally");
      await asked(query, a.people.lead, "public.expected_change($1, 'https://www.youtube.com/watch?v=1', true)", [
        a.task,
      ]);
      expect(await ownList(query, a.task)).toEqual(["youtube.com"]);
      const second = await timed(query, a, "10:30", "w30");
      await check(query);
      expect(await found(query, second)).toEqual(["Tally 30 expected fine"]);
      await later(query);
      const alone = await addTask(query, a.people.employee);
      const third = await timed(query, a, "10:00", "w20", { task: alone.id });
      await check(query);
      expect(await found(query, third)).toEqual([]);
    });
  });

  it("a team's list and limits count for its people, then the person's own, and first of all the task's", async () => {
    await start(async (query, a) => {
      await lists(query, a, [...common, ["productive", "site", "youtube.com", a.teams.desk]]);
      await expected(query, a, "Tally");
      const timer = await timed(query, a, "10:00", "w60");
      await used(query, a, "10:00", "youtube.com 12, Solitaire 4, Tally 44");
      await check(query);
      const flags = async () => (await found(query, timer)).filter((words) => words.endsWith("open"));
      expect(await flags()).toEqual(["Solitaire 4 not_allowed open", "youtube.com 12 allowed_not_expected open"]);

      const limit = async (kind: string, id: string, long: number | null, short: number | null) => {
        await asked(query, a.people.owner, "public.check_limits_save($1, $2, $3, $4)", [kind, id, long, short]);
        await query("delete from app.checked_timers");
        await check(query);
        return flags();
      };
      expect(await limit("team", a.teams.desk, 15, null)).toEqual(["Solitaire 4 not_allowed open"]);
      expect(await limit("person", a.people.employee.id, null, 5)).toEqual([]);
      expect(await limit("task", a.task, 5, 3)).toHaveLength(2);
      expect(await limit("task", a.task, null, null)).toEqual([]);
      // Of two teams, the more allowing one.
      await query("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
        a.id,
        a.teams.sales,
        a.people.employee.id,
      ]);
      expect(await limit("team", a.teams.sales, 11, null)).toEqual([]);
    });
  });

  it("nobody without a PC, without monitoring or with the check off is checked", async () => {
    await start(async (query, a) => {
      await expected(query, a, "Tally");
      await used(query, a, "10:00", "youtube.com 60");
      const { employee } = a.people;
      const off = async (sql: string, back: string, id: string) => {
        await query(sql, [id]);
        const timer = await timed(query, a, "10:00", "w60");
        await check(query);
        expect(await found(query, timer), sql).toEqual([]);
        expect((await page(query, a.people.owner)).open).toBe(0);
        const without = (await page(query, a.people.owner)).off_for;
        await query(back, [id]);
        expect((await page(query, a.people.owner)).off_for, sql).toBeLessThan(without);
        await query("delete from public.timer_segments where timer_entry_id = $1", [timer]);
        await query("delete from public.timer_entries where id = $1", [timer]);
      };
      const user = (change: string) => `update public.users set ${change} where id = $1`;
      await off(user("task_check_on = false"), user("task_check_on = true"), employee.id);
      await off(user("is_monitored = false"), user("is_monitored = true"), employee.id);
      const company = (on: boolean) => `update public.entities set task_check_on = ${on} where id = $1`;
      await off(company(false), company(true), a.id);
    });
  });

  it("switched on again, it counts from that moment and not for the past", async () => {
    await start(async (query, a) => {
      await expected(query, a, "Tally");
      await used(query, a, "10:00", "youtube.com 30, chess.example 30");
      const timer = await timed(query, a, "10:00", "w60");
      await check(query);
      expect(await found(query, timer)).toHaveLength(2);
      await query("update public.users set task_check_on = false where id = $1", [a.people.employee.id]);
      await query("update public.users set task_check_on = true where id = $1", [a.people.employee.id]);
      const other = await timed(query, a, "10:00", "w60");
      await check(query);
      expect(await found(query, other)).toEqual([]);
      // As if it had been switched on in the middle of the timer.
      await query("update public.users set task_check_from = $2 where id = $1", [
        a.people.employee.id,
        after("10:00", 40),
      ]);
      await query("delete from app.checked_timers");
      await check(query);
      expect(await found(query, other)).toEqual(["chess.example 20 not_allowed open"]);
      expect(await found(query, timer)).toEqual([
        "chess.example 30 not_allowed open",
        "youtube.com 30 not_allowed open",
      ]);
    });
  });

  it("looks again when the PC sends its day later, and when someone corrects the time", async () => {
    await start(async (query, a) => {
      await expected(query, a, "Tally");
      const timer = await timed(query, a, "10:00", "w60");
      await check(query);
      expect(await found(query, timer)).toEqual([]);
      await used(query, a, "10:00", "Tally 20, youtube.com 40");
      await later(query);
      expect(await found(query, timer), "nothing says that its day changed").toEqual([]);
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      await query("update public.daily_summaries set updated_at = now() + interval '1 second' where person_id = $1", [
        a.people.employee.id,
      ]);
      await later(query);
      expect(await found(query, timer)).toEqual(["Tally 20 expected fine", "youtube.com 40 not_allowed open"]);
      await asked(query, a.people.owner, "public.timer_edit($1, 30, 'Went home')", [timer]);
      await check(query);
      expect(await found(query, timer)).toEqual(["Tally 20 expected fine", "youtube.com 10 not_allowed open"]);
    });
  });

  it("a corrected time is never shorter than what is flagged in it, however long ago it was", async () => {
    await start(async (query, a) => {
      await expected(query, a, "Tally");
      await used(query, a, "10:00", "youtube.com 40, Tally 20");
      const [nothing, old] = [await timed(query, a, "10:00", "w40"), await timed(query, a, "10:00", "w41")];
      await check(query);
      await asked(query, a.people.owner, "public.timer_edit($1, 0, 'Never started')", [nothing]);
      expect(await found(query, nothing)).toEqual([]);
      await check(query);
      expect(await found(query, nothing)).toEqual([]);
      // By then the activity itself may be gone, so there is nothing to compare with again.
      await query("update public.timer_entries set started_at = started_at - interval '20 days' where id = $1", [old]);
      await query("delete from public.app_usage where entity_id = $1", [a.id]);
      await asked(query, a.people.owner, "public.timer_edit($1, 15, 'Went home')", [old]);
      await check(query);
      expect(await found(query, old)).toEqual(["youtube.com 15 not_allowed open"]);
    });
  });

  it("a timer that still runs is checked every quarter of an hour, and one that ended no more", async () => {
    await start(async (query, a) => {
      await expected(query, a, "Tally");
      await used(query, a, "10:00", "youtube.com 60");
      const ended = await timed(query, a, "08:00", "w30");
      const timer = await timed(query, a, "10:00", "w10");
      await query(
        "update public.timer_entries set state = 'running', ended_at = null, stop_reason = null where id = $1",
        [timer],
      );
      await query("update public.timer_segments set to_at = null where timer_entry_id = $1", [timer]);
      const now = (time: string) =>
        query(
          `create or replace function app.clock() returns timestamptz language sql stable as $$ select '${at(time).toISOString()}'::timestamptz $$`,
        );
      const looked = async (id: string) =>
        (await query<{ at: Date }>("select checked_at as at from app.checked_timers where timer_id = $1", [id]))[0]!.at;
      await now("10:05");
      await check(query);
      expect(await found(query, timer)).toEqual(["youtube.com 5 not_allowed open"]);
      await now("10:15");
      await check(query);
      expect(await found(query, timer), "ten minutes later").toEqual(["youtube.com 5 not_allowed open"]);
      await now("10:20");
      await check(query);
      expect(await found(query, timer)).toEqual(["youtube.com 20 not_allowed open"]);
      expect(await looked(timer)).toEqual(at("10:20"));
      expect(await looked(ended)).toEqual(at("10:05"));
    });
  });

  it("an ended timer waits an hour while its day goes on, and looks once more when the day is over", async () => {
    await start(async (query, a) => {
      await expected(query, a, "Tally");
      const timer = await timed(query, a, "10:00", "w30");
      await check(query);
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      await used(query, a, "10:00", "youtube.com 30");
      const changed = (goesOn: boolean) =>
        query(
          "update public.daily_summaries set updated_at = now() + interval '1 second', day_to = case when $2 then now() + interval '1 hour' else now() - interval '1 minute' end where person_id = $1",
          [a.people.employee.id, goesOn],
        );
      await changed(true);
      await later(query);
      expect(await found(query, timer)).toEqual([]);
      await query("update app.checked_timers set checked_at = checked_at - interval '1 hour'");
      await check(query);
      expect(await found(query, timer)).toEqual(["youtube.com 30 not_allowed open"]);
      await query("delete from public.task_checks where timer_entry_id = $1", [timer]);
      await query("update app.checked_timers set checked_at = now()");
      await changed(false);
      await later(query);
      expect(await found(query, timer)).toEqual(["youtube.com 30 not_allowed open"]);
      // The day of another person, or another day, is nothing to it.
      await query("delete from public.task_checks where timer_entry_id = $1", [timer]);
      await query("update app.checked_timers set checked_at = now()");
      await query("update public.daily_summaries set day_from = $2, day_to = $3 where person_id = $1", [
        a.people.employee.id,
        after("10:00", 60),
        after("10:00", 90),
      ]);
      await later(query);
      expect(await found(query, timer)).toEqual([]);
    });
  });

  it("a moment of private time is no result, and spoils none", async () => {
    await start(async (query, a) => {
      await expected(query, a, "Tally");
      await used(query, a, "10:00", "private 1, youtube.com 9");
      const timer = await timed(query, a, "10:00", "w10");
      await query("update public.timer_entries set started_at = started_at + interval '59.7 seconds' where id = $1", [
        timer,
      ]);
      await query(
        "update public.timer_segments set from_at = from_at + interval '59.7 seconds' where timer_entry_id = $1",
        [timer],
      );
      const [answer] = await query<{ problem: string | null }>("select app.job_task_checks() as problem");
      expect(answer!.problem).toBeNull();
      expect(await found(query, timer)).toEqual(["youtube.com 9 not_allowed open"]);
    });
  });

  it("on an employee's own PC the flag says that it was the work account", async () => {
    await start(async (query, a) => {
      await expected(query, a, "Tally");
      await query("update public.pc_assignments set ownership = 'employee' where pc_id = $1", [a.pcs.employee]);
      await used(query, a, "10:00", "youtube.com 5");
      await timed(query, a, "10:00", "w10");
      await check(query);
      expect((await page(query, a.people.owner)).lines).toMatchObject([{ app: "youtube.com", is_work_account: true }]);
    });
  });

  it("one timer that can't be checked doesn't keep the others waiting", async () => {
    await start(async (query, a) => {
      await expected(query, a, "Tally");
      await used(query, a, "10:00", "youtube.com 60");
      const bad = await timed(query, a, "10:00", "w10");
      const good = await timed(query, a, "10:20", "w10");
      await query(`create or replace function app.day_of(person uuid, pc uuid, at timestamptz) returns date language plpgsql stable as $$
        begin if at = '${at("10:00").toISOString()}' then raise exception 'broken'; end if; return '${yesterday}'; end $$`);
      const [answer] = await query<{ problem: string }>("select app.job_task_checks() as problem");
      expect(answer!.problem).toContain("broken");
      expect([await found(query, bad), await found(query, good)]).toEqual([[], ["youtube.com 10 not_allowed open"]]);
    });
  });
});

describe("what a manager decides", () => {
  const flagged = (work: (query: Query, a: Customer, b: Customer, timer: string) => Promise<void>) =>
    start(async (query, a, b) => {
      await lists(query, a, common);
      await expected(query, a, "Tally");
      const timer = await timed(query, a, "10:00", "w60");
      await used(query, a, "10:00", "Tally 20, youtube.com 20, web.whatsapp.com 20");
      await check(query);
      await work(query, a, b, timer);
    });
  const flagOf = async (query: Query, person: Person, app: string) =>
    (await page(query, person, "all")).lines.find((line) => line.app === app)!.id;
  const decide = "public.check_decide($1, $2)";

  it("accepting once clears that flag only", async () => {
    await flagged(async (query, a, _, timer) => {
      const { lead } = a.people;
      await asked(query, lead, decide, [await flagOf(query, lead, "youtube.com"), "accept_once"]);
      expect((await page(query, lead)).lines).toMatchObject([{ app: "web.whatsapp.com", state: "open" }]);
      expect((await page(query, lead, "accepted")).lines).toMatchObject([
        { app: "youtube.com", state: "accepted_once", decided_by: "lead Test" },
      ]);
      // The next look leaves it alone, and the next timer is flagged again.
      await query("delete from app.checked_timers");
      const next = await timed(query, a, "10:20", "w20");
      await check(query);
      expect(await found(query, timer)).toContain("youtube.com 20 not_allowed accepted_once");
      expect(await found(query, next)).toEqual(["youtube.com 20 not_allowed open"]);
      expect(await ownList(query, a.task)).toEqual([]);
    });
  });

  it("adding to the expected list also stops it next time", async () => {
    await flagged(async (query, a) => {
      const { lead, owner } = a.people;
      const id = await flagOf(query, lead, "youtube.com");
      await asked(query, lead, decide, [id, "add_to_list"]);
      expect(await ownList(query, a.task)).toEqual(["youtube.com"]);
      const next = await timed(query, a, "10:20", "w20");
      await check(query);
      expect(await found(query, next)).toEqual(["youtube.com 20 expected fine"]);
      expect((await page(query, lead, "fine")).lines.map(({ state }) => state)).toContain("added_to_list");
      expect(await refused(query, owner, decide, [id, "accept_once"])).toBe("decided_already");
      const actions = await query<{ action: string }>(
        "select action from public.audit_log where entity_id = $1 and action like any (array['Expected%', 'Flag%']) order by created_at, cmin::text::bigint",
        [a.id],
      );
      expect(actions.map(({ action }) => action)).toEqual([
        "Expected apps changed",
        "Expected apps changed",
        "Flag added to the expected list",
      ]);
    });
  });

  it("the audit trail names the flag but not what was in it, because the person may read that trail", async () => {
    await flagged(async (query, a) => {
      const id = await flagOf(query, a.people.owner, "youtube.com");
      await asked(query, a.people.owner, decide, [id, "accept_once"]);
      expect(
        await query(
          "select target_id, detail, before_after from public.audit_log where entity_id = $1 and action = 'Flag accepted once'",
          [a.id],
        ),
      ).toEqual([{ target_id: id, detail: "P001-TSK-001 Count the boxes", before_after: null }]);
    });
  });

  it("only who may change the task puts something on its list", async () => {
    await flagged(async (query, a) => {
      const { lead, owner } = a.people;
      const id = await flagOf(query, lead, "youtube.com");
      const mayAdd = async (person: Person) =>
        (await page(query, person)).lines.find((line) => line.id === id)!.may_add;
      expect([await mayAdd(owner), await mayAdd(lead)]).toEqual([true, true]);
      await query("update public.tasks set archived_at = now() where id = $1", [a.task]);
      expect(await mayAdd(lead)).toBe(false);
      expect(await refused(query, lead, decide, [id, "add_to_list"])).toBe("not_yours");
      await asked(query, lead, decide, [id, "accept_once"]);
    });
  });

  it("only those with the right decide, about people they see, and nobody about themselves", async () => {
    await flagged(async (query, a, b) => {
      const { employee, manager, auditor, owner, lead } = a.people;
      const id = await flagOf(query, owner, "youtube.com");
      const choice = [id, "accept_once"];
      expect(await refused(query, employee, decide, choice)).toBe("not_yours");
      expect(await refused(query, auditor, decide, choice)).toBe("not_yours");
      expect(await refused(query, manager, decide, choice)).toBe("not_found");
      expect(await refused(query, b.people.owner, decide, choice)).toBe("not_found");
      expect(await refused(query, lead, decide, [randomUUID(), "accept_once"])).toBe("not_found");
      expect(await refused(query, lead, decide, [id, "delete"])).toBe("invalid: choice");
      // Someone whose role reads the check still learns nothing about themselves.
      await query("update public.users set role_id = (select role_id from public.users where id = $1) where id = $2", [
        lead.id,
        employee.id,
      ]);
      expect(await page(query, employee, "all")).toMatchObject({ open: 0, lines: [] });
      expect(await refused(query, employee, decide, choice)).toBe("not_found");
      const about = await asked<TaskPage>(query, employee, "public.task_page('P001-TSK-001')");
      expect(about.flags).toEqual([]);
    });
  });
});

describe("the pages", () => {
  it("show the day, the timers that stopped by themselves, and nothing to an employee", async () => {
    await start(async (query, a, b) => {
      const { owner, lead, manager, employee, auditor } = a.people;
      const timer = await timed(query, a, "08:00", "w600");
      await query("update public.timer_entries set stop_reason = 'safety', safety_hours = 10 where id = $1", [timer]);
      const all = await page(query, lead);
      expect(all).toMatchObject({
        open: 1,
        found: 1,
        any: true,
        long: 10,
        short: 2,
        may_decide: true,
        may_edit_time: true,
        has_pcs: true,
      });
      expect(all.lines).toMatchObject([
        {
          id: timer,
          who: "employee Test",
          code: "P001-TSK-001",
          app: null,
          minutes: 600,
          tier: "stopped",
          state: "open",
        },
      ]);
      expect((await page(query, auditor)).may_decide).toBe(false);
      expect((await page(query, manager)).lines).toEqual([]);
      expect((await page(query, b.people.owner)).lines).toEqual([]);
      expect(await page(query, owner, "open", "2026-01-01")).toMatchObject({ any: false, lines: [] });
      expect(await page(query, owner, "accepted")).toMatchObject({ any: true, found: 0, lines: [] });
      expect(await refused(query, employee, "public.checks_page($1, 'open', 1)", [yesterday])).toBe("not_yours");
      await asked(query, owner, "public.timer_edit($1, 480, 'Left at four')", [timer]);
      expect((await page(query, lead)).lines).toEqual([]);
      expect((await page(query, lead, "fine")).lines).toMatchObject([
        { state: "fine", decided_by: "owner Test", minutes: 480 },
      ]);
    });
  });

  it("show as many at once as asked for, one page after the other", async () => {
    await start(async (query, a) => {
      await expected(query, a, "Tally");
      await used(query, a, "10:00", "youtube.com 5, chess.com 5, shop.example 5");
      await timed(query, a, "10:00", "w15");
      await check(query);
      const some = async (nr: number) =>
        (await asked<Page>(query, a.people.lead, "public.checks_page($1, 'open', $2, 2)", [yesterday, nr])).lines.map(
          ({ app }) => app,
        );
      expect([await some(1), await some(2), await some(3)]).toEqual([
        ["chess.com", "shop.example"],
        ["youtube.com"],
        [],
      ]);
    });
  });

  it("say how many timed tasks had no expected list", async () => {
    await start(async (query, a) => {
      await timed(query, a, "10:00", "w15");
      await timed(query, a, "11:00", "w15");
      expect(await page(query, a.people.lead)).toMatchObject({ any: false, no_list: 1 });
      expect(await page(query, a.people.manager)).toMatchObject({ no_list: 0 });
      await asked(query, a.people.lead, "public.expected_change($1, 'Tally', true)", [a.task]);
      expect(await page(query, a.people.lead)).toMatchObject({ no_list: 0 });
    });
  });

  it("say when nobody has a PC", async () => {
    await start(async (query, a) => {
      await query("update public.pc_assignments set ends_at = now() where entity_id = $1", [a.id]);
      expect(await page(query, a.people.owner)).toMatchObject({ has_pcs: false, off_for: 6 });
    });
  });

  it("the expected list is on the pages of a project and a task, for those with the right", async () => {
    await start(async (query, a) => {
      const { lead, employee } = a.people;
      await expected(query, a, " Tally ", "tally", "", "https://GST.gov.in/login", "Paint.NET");
      await asked(query, lead, "public.expected_change($1, 'Adobe Acrobat', true)", [a.task]);
      const project = await asked<{ expected: Row | null }>(query, lead, "public.project_page('P001')");
      expect(project.expected).toEqual({ names: ["Tally", "gst.gov.in", "Paint.NET"], may_edit: true });
      const about = (person: Person) => asked<TaskPage>(query, person, "public.task_page('P001-TSK-001')");
      expect((await about(lead)).expected).toEqual({
        from_project: ["Tally", "gst.gov.in", "Paint.NET"],
        own: ["Adobe Acrobat"],
        may_edit: true,
      });
      expect(await about(employee)).toMatchObject({ expected: null, flags: null });
      expect((await asked<{ expected: null }>(query, employee, "public.project_page('P001')")).expected).toBeNull();
      await asked(query, lead, "public.expected_change($1, 'adobe acrobat', false)", [a.task]);
      expect(await ownList(query, a.task)).toEqual([]);
      await query("delete from public.role_permissions where entity_id = $1 and permission = 'checks.decide'", [a.id]);
      expect((await about(lead)).expected).toMatchObject({ may_edit: false });
    });
  });

  it("the menu counts yesterday's open flags for those who may see them", async () => {
    await start(async (query, a) => {
      await expected(query, a, "Tally");
      await used(query, a, "10:00", "youtube.com 5");
      await timed(query, a, "10:00", "w10");
      await check(query);
      const flags = async (person: Person) =>
        (await asked<{ flags: number | null }>(query, person, "public.work_menu()")).flags;
      expect(await flags(a.people.lead)).toBe(1);
      expect(await flags(a.people.manager)).toBe(0);
      expect(await flags(a.people.employee)).toBeNull();
    });
  });
});

describe("who changes what is expected", () => {
  it("whoever runs the project or may change the task, and has the right", async () => {
    await start(async (query, a, b) => {
      const { employee, auditor, lead } = a.people;
      const [save, add] = ["public.expected_save($1, '{Tally}')", "public.expected_change($1, 'Tally', true)"];
      expect(await refused(query, employee, save, [a.projects.desk])).toBe("not_yours");
      expect(await refused(query, employee, add, [a.task])).toBe("not_yours");
      expect(await refused(query, auditor, save, [a.projects.desk])).toBe("not_yours");
      expect(await refused(query, b.people.owner, save, [a.projects.desk])).toBe("not_found");
      expect(await refused(query, b.people.owner, add, [a.task])).toBe("not_found");
      expect(await refused(query, lead, "public.expected_change($1, ' ', true)", [a.task])).toBe("invalid: name");
      expect(await refused(query, lead, "public.expected_save($1, $2)", [a.projects.desk, ["x".repeat(121)]])).toBe(
        "invalid: names",
      );
    });
  });

  it("limits: a task's by whoever decides about flags, a team's and a person's by an Admin", async () => {
    await start(async (query, a, b) => {
      const { lead, admin, employee } = a.people;
      const save = "public.check_limits_save($1, $2, $3, $4)";
      expect(await refused(query, lead, save, ["team", a.teams.desk, 5, 5])).toBe("not_yours");
      expect(await refused(query, lead, save, ["person", employee.id, 5, 5])).toBe("not_yours");
      expect(await refused(query, employee, save, ["task", a.task, 5, 5])).toBe("not_yours");
      expect(await refused(query, b.people.owner, save, ["team", a.teams.desk, 5, 5])).toBe("not_found");
      expect(await refused(query, b.people.owner, save, ["person", employee.id, 5, 5])).toBe("not_found");
      expect(await refused(query, b.people.owner, save, ["task", a.task, 5, 5])).toBe("not_found");
      expect(await refused(query, admin, save, ["team", a.teams.desk, 121, 5])).toBe("invalid: long");
      expect(await refused(query, admin, save, ["team", a.teams.desk, 5, 0])).toBe("invalid: short");
      await asked(query, lead, save, ["task", a.task, 20, null]);
      await asked(query, admin, save, ["team", a.teams.desk, null, 4]);
      type Limit = { kind: string; id: string; name: string; long: number | null; short: number | null };
      const list = (person: Person) => asked<Limit[]>(query, person, "public.check_limits_list()");
      const own = (await list(lead)).filter(({ long, short }) => long || short);
      expect(own).toEqual([{ kind: "task", id: a.task, name: "P001-TSK-001 Count the boxes", long: 20, short: null }]);
      expect((await list(lead)).every(({ kind }) => kind === "task")).toBe(true);
      expect((await list(admin)).find(({ id }) => id === a.teams.desk)).toMatchObject({ name: "Desk", short: 4 });
      // Saving the same again writes nothing.
      const written = async () =>
        (
          await query("select from public.audit_log where entity_id = $1 and action = 'Off-task limits changed'", [
            a.id,
          ])
        ).length;
      const before = await written();
      await asked(query, lead, save, ["task", a.task, 20, null]);
      expect(await written()).toBe(before);
    });
  });

  it("a copy of a task that repeats expects the same apps, and so do its subtasks", async () => {
    await start(async (query, a) => {
      const [first] = await query<{ id: string; recurrence_id: string }>(
        "select id, recurrence_id from public.tasks where entity_id = $1 and recurrence_id is not null",
        [a.id],
      );
      const [part] = await query<{ id: string }>(
        `insert into public.tasks (entity_id, project_id, board_id, sequence, code, type_id, title, assignee_id, created_by, parent_id)
         select entity_id, project_id, board_id, 901, 'P002-TSK-901', type_id, 'A part', assignee_id, created_by, id
         from public.tasks where id = $1 returning id`,
        [first!.id],
      );
      await query("insert into public.expected_apps (entity_id, task_id, name) values ($1, $2, 'Adobe Acrobat')", [
        a.id,
        part!.id,
      ]);
      await query("update public.tasks set idle_pause = 'off' where id = $1", [first!.id]);
      await query("update public.recurrences set next_on = current_date, ends_on = null where id = $1", [
        first!.recurrence_id,
      ]);
      await query("select app.make_copy(r, now() + interval '1 day') from public.recurrences r where id = $1", [
        first!.recurrence_id,
      ]);
      const [copy] = await query<{ id: string; idle_pause: string }>(
        "select id, idle_pause from public.tasks where recurrence_id = $1 and id <> $2",
        [first!.recurrence_id, first!.id],
      );
      expect(copy!.idle_pause).toBe("off");
      expect(await ownList(query, copy!.id)).toEqual(["Abacus"]);
      expect(await query("select long_minutes from public.check_limits where task_id = $1", [copy!.id])).toEqual([
        { long_minutes: 30 },
      ]);
      const [copied] = await query<{ id: string }>("select id from public.tasks where parent_id = $1", [copy!.id]);
      expect(await ownList(query, copied!.id)).toEqual(["Adobe Acrobat"]);
    });
  });
});
