import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { asServer, call, createPool, type Query, type Row } from "./client";
import { asked, refused, withTwoCustomers } from "./people-ask";
import type { Customer, Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const start: ReturnType<typeof withTwoCustomers> = (work) =>
  withTwoCustomers(pool)(async (query, a, b) => {
    await query(
      "delete from public.report_schedules; delete from public.export_jobs; delete from public.notifications; delete from app.outbox",
    );
    await work(query, a, b);
  });

type Schedule = { id: string; report: string; repeats: string; format: string; owner: string | null; to: string[] };
const outside = "auditor@outside.example";
const save = (query: Query, person: Person, to: Row[], changes: Row = {}) => {
  const typed = { id: randomUUID(), report: "worked", repeats: "daily", format: "xlsx", ...changes };
  return [
    typed.id as string,
    [typed.id, typed.report, typed.repeats, typed.format, JSON.stringify(to)] as unknown[],
    person,
    query,
  ] as const;
};
const saveIt = "public.schedule_save($1, $2, $3, $4, $5::jsonb)";
const add = async (query: Query, person: Person, to: Row[], changes: Row = {}) => {
  const [id, values] = save(query, person, to, changes);
  await asked(query, person, saveIt, values);
  return id;
};
const no = (query: Query, person: Person, to: Row[], changes: Row = {}) =>
  refused(query, person, saveIt, save(query, person, to, changes)[1]);
const list = async (query: Query, person: Person) =>
  (await asked<{ schedules: Schedule[] }>(query, person, "public.schedules_page()")).schedules;
const due = async (query: Query, id: string) => {
  await query("update public.report_schedules set next_at = now() - interval '1 minute' where id = $1", [id]);
  await query("select app.job_report_schedules()");
};
type Job = { id: string; report: string; format: string; path: string; from: string; to: string };
const send = async (query: Query, id: string) => {
  await due(query, id);
  const job = (await asServer(query, () => call<Job | null>(query, "public.export_take()")))!;
  await asServer(query, () => call(query, "public.export_done($1, $2, 1234)", [job.id, job.path]));
  return job;
};
const trail = (query: Query, a: Customer, action: string) =>
  query(
    "select actor_id, detail, before_after -> 'after' as after from public.audit_log where entity_id = $1 and action = $2",
    [a.id, action],
  );

describe("the email box", () => {
  type Found = { people: { id: string; name: string; email: string }[]; more: number };
  const find = (query: Query, person: Person, typed: string, chosen: string[] = []) =>
    asked<Found>(query, person, "public.email_people($1, $2)", [typed, chosen]);

  it("finds active users with an email by name, username, email, employee ID and designation", async () => {
    await start(async (query, a) => {
      const { admin, employee, lead } = a.people;
      await query("update public.users set employee_id = 'E-77', title = 'Store keeper' where id = $1", [employee.id]);
      for (const typed of ["empl", "EMPLOYEE te", "e-77", "store keep", "employee."]) {
        expect(
          (await find(query, admin, typed)).people.map((one) => one.id),
          typed,
        ).toEqual([employee.id]);
      }
      expect((await find(query, admin, "example.com")).people).toEqual([]);
      expect((await find(query, admin, "empl", [employee.id])).people).toEqual([]);
      expect(await find(query, admin, "  ")).toEqual({ people: [], more: 0 });
      await query("update public.users set status = 'deactivated' where id = $1", [lead.id]);
      expect((await find(query, admin, "lead")).people).toEqual([]);
    });
  });

  it("shows 8 and says how many more there are, first those whose name begins with it", async () => {
    await start(async (query, a) => {
      await query(
        `with made as (insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id, status)
           select entity_id, app.new_user_number(), 'Zed', n::text, role_id, home_location_id, area_id, 'active'
           from public.users cross join generate_series(1, 11) n where id = $1 returning entity_id, id, last_name)
         insert into public.user_logins (entity_id, user_id, username, email)
           select entity_id, id, 'zed.box' || last_name, 'zed.box' || last_name || '@example.com' from made`,
        [a.people.employee.id],
      );
      const { people, more } = await find(query, a.people.admin, "zed");
      expect([people.length, more]).toEqual([8, 3]);
      await query("update public.users set title = 'Helper of owner' where id = $1", [a.people.admin.id]);
      const names = (await find(query, a.people.admin, "owner")).people.map((one) => one.name);
      expect(names).toEqual(["owner Test", "admin Test"]);
    });
  });

  it("never finds anyone of another company, and is for those who can send", async () => {
    await start(async (query, a, b) => {
      const own = (await find(query, a.people.admin, "employee")).people.map((one) => one.id);
      expect(own).toEqual([a.people.employee.id]);
      expect(own).not.toContain(b.people.employee.id);
      expect(await refused(query, a.people.employee, "public.email_people('own')")).toBe("forbidden");
    });
  });
});

describe("a schedule", () => {
  it("is kept with its people and outside addresses, each once", async () => {
    await start(async (query, a) => {
      const { admin, lead, manager } = a.people;
      const [login] = await query<{ email: string }>("select email from public.user_logins where user_id = $1", [
        lead.id,
      ]);
      const id = await add(query, admin, [
        { user: manager.id },
        { user: manager.id },
        { email: `  ${login!.email.toUpperCase()} ` },
        { email: outside },
        { email: "Auditor@Outside.example" },
      ]);
      expect(await list(query, admin)).toMatchObject([
        {
          id,
          report: "worked",
          repeats: "daily",
          format: "xlsx",
          owner: null,
          to: ["lead Test", "manager Test", outside],
        },
      ]);
      expect(await trail(query, a, "Report scheduled")).toEqual([
        {
          actor_id: admin.id,
          detail: "worked",
          after: {
            report: "worked",
            repeats: "daily",
            format: "xlsx",
            to: ["lead Test", "manager Test"],
            outside_people: 1,
            outside_domains: ["outside.example"],
          },
        },
      ]);
    });
  });

  it("is refused without a recipient, with a wrong one, and for a report that isn't theirs", async () => {
    await start(async (query, a, b) => {
      const { admin, lead, employee } = a.people;
      const to = [{ user: admin.id }];
      expect(await no(query, admin, [])).toBe("invalid: to");
      expect(await no(query, admin, [{ email: "someone" }])).toBe("invalid: to");
      expect(await no(query, admin, [{ email: "a@b.example, c@d.example" }])).toBe("invalid: to");
      expect(await no(query, admin, [{ user: b.people.admin.id }])).toBe("invalid: to");
      expect(await no(query, admin, [{ user: "x" }])).toBe("invalid: to");
      expect(
        await no(
          query,
          admin,
          Array.from({ length: 21 }, (_, n) => ({ email: `n${n}@outside.example` })),
        ),
      ).toBe("invalid: to");
      expect(await no(query, admin, to, { repeats: "hourly" })).toBe("invalid: repeats");
      expect(await no(query, admin, to, { format: "csv" })).toBe("invalid: format");
      expect(await no(query, admin, to, { report: "salaries" })).toBe("invalid: report");
      expect(await no(query, lead, to, { report: "live" })).toBe("invalid: report");
      expect(await no(query, employee, to)).toBe("forbidden");
      expect(await list(query, admin)).toEqual([]);
    });
  });

  it("is made once when it is sent twice, and 20 for one person at most", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      const id = await add(query, admin, [{ user: admin.id }]);
      await add(query, admin, [{ user: admin.id }], { id });
      expect(await list(query, admin)).toHaveLength(1);
      for (let n = 0; n < 19; n++) await add(query, admin, [{ user: admin.id }]);
      expect(await no(query, admin, [{ user: admin.id }])).toBe("too_many");
    });
  });

  it("is seen and removed by its owner and by those who see the whole company", async () => {
    await start(async (query, a, b) => {
      const { admin, lead, manager } = a.people;
      const id = await add(query, lead, [{ user: lead.id }]);
      expect(await list(query, manager)).toEqual([]);
      expect(await list(query, b.people.admin)).toEqual([]);
      expect(await list(query, admin)).toMatchObject([{ id, owner: "lead Test" }]);
      for (const person of [manager, b.people.admin])
        expect(await refused(query, person, "public.schedule_remove($1)", [id])).toBe("not_found");
      await asked(query, admin, "public.schedule_remove($1)", [id]);
      expect(await list(query, lead)).toEqual([]);
      expect(await trail(query, a, "Report schedule removed")).toMatchObject([{ actor_id: admin.id }]);
    });
  });
});

describe("when it goes out", () => {
  it.each([
    ["daily", "2026-12-23 07:59", "2026-12-23 08:00"],
    ["daily", "2026-12-23 08:00", "2026-12-24 08:00"],
    ["weekly", "2026-12-23 09:00", "2026-12-28 08:30"],
    ["weekly", "2026-12-28 08:29", "2026-12-28 08:30"],
    ["monthly", "2026-12-01 08:00", "2027-01-01 08:00"],
    ["monthly", "2027-01-31 12:00", "2027-02-01 08:00"],
  ])("%s, after %s: %s", async (repeats, since, next) => {
    const [row] = (
      await pool.query(
        "select to_char(app.next_report_at($1, 'Asia/Kolkata', $2::timestamp at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') as next",
        [repeats, since],
      )
    ).rows;
    expect(row.next).toBe(next);
  });

  it.each([
    ["daily", "2026-12-23", "[2026-12-22,2026-12-23)"],
    ["weekly", "2026-12-28", "[2026-12-21,2026-12-28)"],
    ["monthly", "2027-01-01", "[2026-12-01,2027-01-01)"],
  ])("%s on %s is about %s", async (repeats, today, days) => {
    const [row] = (await pool.query("select app.report_period($1, $2::date)::text as days", [repeats, today])).rows;
    expect(row.days).toBe(days);
  });

  it("asks for one file, about the days before, and moves on to the next time", async () => {
    await start(async (query, a) => {
      const id = await add(query, a.people.admin, [{ user: a.people.admin.id }], { format: "pdf" });
      await query("select app.job_report_schedules()");
      expect(await query("select 1 from public.export_jobs")).toEqual([]);
      await due(query, id);
      await query("select app.job_report_schedules()");
      expect(
        await query(
          `select report, format, is_scheduled, filters ->> 'from' = (app.today() - 1)::text as from_yesterday,
             filters ->> 'to' = (app.today() - 1)::text as to_yesterday from public.export_jobs`,
        ),
      ).toEqual([{ report: "worked", format: "pdf", is_scheduled: true, from_yesterday: true, to_yesterday: true }]);
      expect(await query("select next_at > now() as later from public.report_schedules")).toEqual([{ later: true }]);
    });
  });

  it("ends when its owner may no longer read the report, and pauses while the company is locked", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const id = await add(query, lead, [{ user: admin.id }]);
      await query("update public.entities set status = 'locked', locked_at = now() where id = $1", [a.id]);
      await due(query, id);
      expect(await query("select 1 from public.export_jobs")).toEqual([]);
      await query("update public.entities set status = 'active', locked_at = null where id = $1", [a.id]);
      await query(
        "delete from public.role_permissions where permission = 'reports.schedule' and role_id = (select role_id from public.users where id = $1)",
        [lead.id],
      );
      await due(query, id);
      expect(await query("select 1 from public.report_schedules")).toEqual([]);
      expect(await query("select 1 from public.export_jobs")).toEqual([]);
      expect(await trail(query, a, "Report schedule removed")).toMatchObject([{ actor_id: null }]);
    });
  });

  it("waits behind what people asked for themselves", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      await due(query, await add(query, admin, [{ user: admin.id }]));
      await asked(query, admin, "public.report_make($1, 'prints', '{}')", [randomUUID()]);
      const take = () => asServer(query, () => call<Job>(query, "public.export_take()"));
      expect((await take()).report).toBe("prints");
      expect((await take()).report).toBe("worked");
    });
  });
});

describe("a scheduled report", () => {
  it("goes to an outside address with a link of its own, and is in the audit trail", async () => {
    await start(async (query, a) => {
      const { admin, lead, manager } = a.people;
      const job = await send(query, await add(query, admin, [{ user: lead.id }, { email: outside }]));
      const messages = await query<{ outside_email: string; link: string; facts: Row }>(
        "select outside_email, link, facts from app.outbox where outside_email is not null",
      );
      expect(messages).toMatchObject([{ outside_email: outside, facts: { name: "worked", days: 7 } }]);
      const token = messages[0]!.link.replace("/shared/", "");
      expect(token).toMatch(/^[0-9a-f]{64}$/);
      const shared = (key: string) => asServer(query, () => call<Row | null>(query, "public.export_shared($1)", [key]));
      expect(await shared(token)).toMatchObject({ path: job.path, report: "worked", format: "xlsx" });
      expect(await shared("0".repeat(64))).toBeNull();
      expect(await query("select 1 from app.file_links where token_hash = $1", [token])).toEqual([]);

      const sends = await trail(query, a, "Report sent outside");
      expect(sends).toMatchObject([
        { actor_id: admin.id, detail: "worked", after: { outside_domain: "outside.example" } },
      ]);

      const open = (person: Person) => asked<Row | null>(query, person, "public.export_open($1)", [job.id]);
      expect(await open(lead)).toMatchObject({ path: job.path });
      expect(await open(manager)).toBeNull();
      expect(await query("select event, link from public.notifications where person_id = $1", [lead.id])).toEqual([
        { event: "report_ready", link: `/rep-file-${job.id}` },
      ]);

      await query("update public.entities set status = 'locked', locked_at = now() where id = $1", [a.id]);
      expect(await shared(token)).toBeNull();
      await query("update public.entities set status = 'active', locked_at = null where id = $1", [a.id]);
      await query("update public.export_jobs set ends_at = now() - interval '1 second'");
      expect(await shared(token)).toBeNull();
    });
  });

  it("isn't sent outside, nor noted, while the company has switched that email off", async () => {
    await start(async (query, a) => {
      await query(
        "insert into public.notification_settings (entity_id, event, channel, is_on) values ($1, 'report.scheduled', 'email', false)",
        [a.id],
      );
      await send(query, await add(query, a.people.admin, [{ email: outside }]));
      expect(await query("select 1 from app.outbox")).toEqual([]);
      expect(await query("select 1 from app.file_links")).toEqual([]);
      expect(await trail(query, a, "Report sent outside")).toEqual([]);
    });
  });

  it("goes to nobody when the schedule was removed meanwhile", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      const id = await add(query, admin, [{ user: admin.id }, { email: outside }]);
      await due(query, id);
      const job = (await asServer(query, () => call<Job>(query, "public.export_take()")))!;
      await asked(query, admin, "public.schedule_remove($1)", [id]);
      await asServer(query, () => call(query, "public.export_done($1, $2, 1234)", [job.id, job.path]));
      expect(await query("select 1 from app.outbox")).toEqual([]);
      expect(await query("select 1 from public.notifications")).toEqual([]);
    });
  });
});

describe("a recipient who leaves", () => {
  const leave = (query: Query, person: Person) =>
    query("update public.users set status = 'deactivated' where id = $1", [person.id]);

  it("is removed from the schedule, and the others stay", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      await add(query, admin, [{ user: lead.id }, { email: outside }]);
      await leave(query, lead);
      expect((await list(query, admin))[0]!.to).toEqual([outside]);
    });
  });

  it("ends a schedule that nobody else is on, and those that they set up", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      await add(query, admin, [{ user: lead.id }]);
      await add(query, lead, [{ user: admin.id }]);
      const stays = await add(query, admin, [{ user: admin.id }]);
      await leave(query, lead);
      expect((await list(query, admin)).map((one) => one.id)).toEqual([stays]);
      expect(await trail(query, a, "Report schedule removed")).toHaveLength(2);
    });
  });

  it("is removed when they were added by their address, before they accepted their invitation or after", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const [login] = await query<{ email: string }>("select email from public.user_logins where user_id = $1", [
        lead.id,
      ]);
      await query("update public.users set status = 'invited' where id = $1", [lead.id]);
      await add(query, admin, [{ email: login!.email }, { user: admin.id }]);
      expect((await list(query, admin))[0]!.to).toEqual(["admin Test", "lead Test"]);
      // Added as someone outside, before they became a user.
      const early = await add(query, admin, [{ email: outside }]);
      await query("update public.email_recipients set outside_email = $2 where report_schedule_id = $1", [
        early,
        login!.email,
      ]);
      await query("update public.users set status = 'active' where id = $1", [lead.id]);
      await leave(query, lead);
      expect((await list(query, admin)).map((one) => one.to)).toEqual([["admin Test"]]);
    });
  });
});

describe("a link that went outside", () => {
  it("ends with its schedule, and when the owner leaves", async () => {
    await start(async (query, a) => {
      const { admin, lead } = a.people;
      const links = async () => (await query("select 1 from app.file_links")).length;
      const id = await add(query, admin, [{ email: outside }]);
      await send(query, id);
      expect(await links()).toBe(1);
      await asked(query, admin, "public.schedule_remove($1)", [id]);
      expect(await links()).toBe(0);
      await send(query, await add(query, lead, [{ email: outside }]));
      expect(await links()).toBe(1);
      await query("update public.users set status = 'deactivated' where id = $1", [lead.id]);
      expect(await links()).toBe(0);
    });
  });
});

describe("an owner who moves to another time zone", () => {
  it("doesn't send the same days twice", async () => {
    await start(async (query, a) => {
      const id = await add(query, a.people.admin, [{ user: a.people.admin.id }]);
      await due(query, id);
      // West of here it was still the day before, so the same days came round again.
      await due(query, id);
      expect(await query("select 1 from public.export_jobs")).toHaveLength(1);
      expect(await query("select next_at > now() as later from public.report_schedules")).toEqual([{ later: true }]);
    });
  });
});

describe("the limit of 3 reports that wait", () => {
  it("doesn't count those that go out by themselves", async () => {
    await start(async (query, a) => {
      const { admin } = a.people;
      for (let n = 0; n < 3; n++) await due(query, await add(query, admin, [{ user: admin.id }]));
      for (let n = 0; n < 3; n++) await asked(query, admin, "public.report_make($1, 'prints', '{}')", [randomUUID()]);
      expect(await refused(query, admin, "public.report_make($1, 'prints', '{}')", [randomUUID()])).toBe("too_many");
    });
  });
});
