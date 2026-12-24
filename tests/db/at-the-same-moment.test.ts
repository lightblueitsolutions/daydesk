import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createPool, type Query, type Row } from "./client";
import { withTool } from "./assistant";
import { demoAsInThePrototype } from "./demo-seats";

// Two connections at once, on Demo Exports, whose PC-029 waits for a seat. Nothing here is kept.
const pool = createPool();
const demo = "(select id from public.entities where org_id = '4820193756')";
const pcNamed = (number: string) => `(select id from public.pcs where number = '${number}' and entity_id = ${demo})`;

/** Two transactions side by side. `waits` says when the first one stands still for something the second one holds. */
async function together(work: (one: Query, two: Query, waits: () => Promise<unknown>) => Promise<void>) {
  const clients = [await pool.connect(), await pool.connect()] as const;
  const [one, two] = clients.map(
    (client): Query =>
      async <R extends Row>(sql: string, values?: unknown[]) =>
        (await client.query<R>(sql, values)).rows,
  ) as [Query, Query];
  try {
    for (const query of [one, two]) await query("begin");
    const [{ pid }] = (await one("select pg_backend_pid() as pid")) as [{ pid: number }];
    const waits = () =>
      expect
        .poll(async () => (await pool.query("select wait_event_type from pg_stat_activity where pid = $1", [pid])).rows)
        .toEqual([{ wait_event_type: "Lock" }]);
    await work(one, two, waits);
  } finally {
    for (const client of clients) {
      await client.query("rollback");
      client.release();
    }
  }
}

/** Signs someone of Demo Exports in, for one transaction. */
async function signedIn(query: Query, base = "super_admin", place = 0) {
  const signIn = randomUUID();
  await query("insert into auth.users (id, email) values ($1, $2)", [signIn, `${signIn}@sign-in.example`]);
  await query("insert into auth.sessions (id, user_id) values ($1, $1)", [signIn]);
  const [owner] = await query(
    `select u.id from public.users u join public.roles r on r.id = u.role_id
     where u.entity_id = ${demo} and r.base = $1 and u.has_work_login order by u.user_number offset $2 limit 1`,
    [base, place],
  );
  await query("update public.user_logins set auth_user_id = $1 where user_id = $2", [signIn, owner!.id]);
  await query(
    `insert into public.sessions (entity_id, user_id, auth_session_id, second_step_at, second_step_method)
     values (${demo}, $2, $1, now(), 'app')`,
    [signIn, owner!.id],
  );
  return signIn;
}

const clean = () => pool.query("delete from public.program_rollouts; delete from public.program_versions");
beforeAll(async () => {
  await clean();
  await pool.query(["begin", ...demoAsInThePrototype, "commit"].join("; "));
});
afterAll(async () => {
  await clean();
  // As every other test expects it.
  await pool.query(`update public.subscriptions set pc_seats = 31 where entity_id = ${demo}`);
  await pool.query(
    `update public.seat_requests set state = 'approved', decided_at = now() where entity_id = ${demo} and sequence = 7`,
  );
  await pool.end();
});

describe("seats", () => {
  const seat = async (query: Query, pc: string) =>
    (await query(`select seat_state from public.pcs where id = ${pcNamed(pc)}`))[0]!.seat_state;
  const paySeats = (query: Query, change: string) =>
    query(`update public.subscriptions set pc_seats = ${change} where entity_id = ${demo}`);

  it("an approval and an Admin who saves a waiting PC don't stop each other", async () => {
    await together(async (admin, approval, waits) => {
      const signIn = await signedIn(admin);
      const [pc] = await admin(`select id, area_id from public.pcs where id = ${pcNamed("PC-029")}`);

      await paySeats(approval, "pc_seats");
      const saved = as(admin, signIn, () =>
        admin("select public.pc_assign($1, 'shared', 'company', null, $2, '{}')", [pc!.id, pc!.area_id]),
      );
      await waits();
      await paySeats(approval, "pc_seats + 1");
      expect(await seat(approval, "PC-029")).toBe("ok");
      await approval("rollback");
      await saved;
      expect(await seat(admin, "PC-029")).toBe("waiting");
    });
  });

  it.each([
    ["who leaves", "select public.user_deactivate($1)"],
    ["whose details are saved", "select public.user_update($1, $2)"],
    ["who comes back", "select public.user_reactivate($1)"],
  ])("a person %s and an Admin who gives them a PC don't stop each other", async (_, change) => {
    await together(async (admin, assigning, waits) => {
      const signIn = await signedIn(admin);
      const [person] = await admin(
        `select u.id, to_jsonb(u) || to_jsonb(l) || jsonb_build_object('manager_id', u.reporting_manager_id) as typed
         from public.users u join public.user_logins l on l.user_id = u.id
         where u.entity_id = ${demo} and l.username = 'rahul.v'`,
      );
      if (change.includes("reactivate")) {
        // They left long ago: without the trigger, which would hold the seats already now.
        await admin("set local session_replication_role = replica");
        await admin("update public.users set status = 'deactivated' where id = $1", [person!.id]);
        await admin("set local session_replication_role = origin");
      }
      await paySeats(assigning, "pc_seats");
      const values = change.includes("$2") ? [person!.id, person!.typed] : [person!.id];
      const changed = as(admin, signIn, () => admin(change, values));
      await waits();
      // The PC names the person, which takes this.
      await assigning("set local lock_timeout = '1s'");
      await assigning("select from public.users where id = $1 for key share", [person!.id]);
      await assigning("rollback");
      await changed;
    });
  });

  it("someone who joins and an Admin who saves their details don't stop each other", async () => {
    await together(async (admin, joining, waits) => {
      const signIn = await signedIn(admin);
      const [person] = await admin(
        `select u.id, to_jsonb(u) || to_jsonb(l) || jsonb_build_object('manager_id', u.reporting_manager_id) as typed
         from public.users u join public.user_logins l on l.user_id = u.id
         where u.entity_id = ${demo} and l.username = 'rahul.v'`,
      );
      // The order in which joining and signing in take them.
      await joining("select from public.user_logins where user_id = $1 for update", [person!.id]);
      const saved = as(admin, signIn, () => admin("select public.user_update($1, $2)", [person!.id, person!.typed]));
      await waits();
      await joining("set local lock_timeout = '1s'");
      await joining("update public.users set last_active_at = now() where id = $1", [person!.id]);
      await joining("rollback");
      await saved;
    });
  });

  it.each(["invite_finish($1, $2)", "user_first_password($1, $2, true)"])(
    "an invitation that is taken back at that moment lets nobody in: %s",
    async (join) => {
      const link = randomUUID();
      const person = "(select user_id from public.user_logins where username = 'rahul.v')";
      await pool.query(
        `insert into public.invitations (entity_id, user_id, token_hash, invited_by) values (${demo}, ${person}, $1, ${person})`,
        [link],
      );
      try {
        await together(async (joining, admin, waits) => {
          const signIn = randomUUID();
          await joining("insert into auth.users (id, email) values ($1, $2)", [signIn, `${signIn}@sign-in.example`]);
          await admin(`select from public.user_logins where user_id = ${person} for update`);
          await admin("update public.invitations set cancelled_at = now() where token_hash = $1", [link]);
          const joined = joining(`select public.${join}`, [link, signIn]).then(
            () => "in",
            (error: Error) => error.message,
          );
          await waits();
          await admin("commit");
          expect(await joined).toBe("expired");
        });
      } finally {
        await pool.query("delete from public.invitations where token_hash = $1", [link]);
      }
    },
  );

  it("a PC that turns out to be an earlier one and an Admin who sets it up don't stop each other", async () => {
    await together(async (admin, uploading, waits) => {
      const signIn = await signedIn(admin);
      const key = randomUUID();
      const identity = Object.fromEntries(["system", "board"].map((part) => [part, "ab".repeat(32)]));
      const pc = pcNamed("PC-003");
      // Kept, as both have to see it, and taken back below.
      await pool.query(
        `insert into public.device_keys (entity_id, pc_id, key_hash) values (${demo}, ${pc}, app.fingerprint($1))`,
        [key],
      );
      try {
        await uploading("select app.hold_for_machine($1, $2)", [key, { identity }]);
        const saved = as(admin, signIn, () => admin(`select public.pc_key_cancel(${pc})`));
        // The Admin waits for the seats, and doesn't hold the PC meanwhile.
        await waits();
        await uploading("set local lock_timeout = '1s'");
        await uploading("select app.pc_of_key($1)", [key]);
        await uploading("rollback");
        await saved;
      } finally {
        await admin("rollback");
        await pool.query("delete from public.device_keys where key_hash = app.fingerprint($1)", [key]);
      }
    });
  });

  it("fewer seats and someone who leaves don't stop each other", async () => {
    await together(async (leaving, fewer, waits) => {
      await paySeats(fewer, "pc_seats");
      const left = leaving(
        `update public.users set status = 'deactivated'
         where id = (select person_id from public.pcs where id = ${pcNamed("PC-003")})`,
      );
      await waits();
      await paySeats(fewer, "1");
      await fewer("rollback");
      await left;
      expect(await seat(leaving, "PC-003")).toBe("unassigned");
      expect(await seat(leaving, "PC-029")).toBe("ok");
    });
  });
});

it("Record waits for that PC's check-in, so both see the same clips", async () => {
  await together(async (admin, checkIn, waits) => {
    const signIn = await signedIn(admin);
    await checkIn(`select from public.pcs where id = ${pcNamed("PC-001")} for no key update`);
    const started = as(admin, signIn, () => admin(`select public.record_start(${pcNamed("PC-001")})`)).then(
      () => "started",
      (error: Error) => error.message,
    );
    await waits();
    await checkIn("rollback");
    // The made-up PC isn't online.
    expect(await started).toMatch(/offline|not_found/);
  });
});

it("a PC is told about an update while the jobs that watch it are still at work", async () => {
  await pool.query("insert into public.program_versions (version, file_hash) values ('91.0.0', $1)", ["a".repeat(64)]);
  await pool.query("insert into public.program_rollouts (version, share) values ('91.0.0', 100)");
  await together(async (jobs, checkIn) => {
    await jobs("select app.job_rollout()");
    // Less than the time that a check-in gets.
    await checkIn("set local lock_timeout = '1s'");
    const [told] = await checkIn(
      `select app.commands_for(p) as commands from public.pcs p where p.id = ${pcNamed("PC-001")}`,
    );
    expect(told!.commands).toMatchObject([{ name: "update", version: "91.0.0" }]);
  });
});

describe("two people who add a task at the same moment", () => {
  const add = (query: Query, signIn: string, project: string | null) =>
    as(query, signIn, async () => {
      const [who] = await query("select app.my_user_id() as id");
      const [task] = await query("select public.task_save(gen_random_uuid(), $1, true) as code", [
        { title: "At the same moment", project_id: project, assignee_id: who!.id },
      ]);
      return task!.code;
    });

  it.each([
    ["in a project", "P004-TSK-"],
    ["outside every project", "TSK-"],
  ])("%s wait for each other's ID", async (_, start) => {
    await together(async (one, two, waits) => {
      const signIn = await signedIn(two);
      const [project] = await two(
        `select id from public.projects where entity_id = ${demo} and code = 'P004' and ${start !== "TSK-"}`,
      );
      const first = await add(two, signIn, project?.id as string);
      expect(first).toMatch(new RegExp(`^${start}\\d+$`));
      expect(await add(two, signIn, project?.id as string)).not.toBe(first);

      const [customer] = await one(`select ${demo} as id`);
      const number = project
        ? one("select app.next_task_number($1) as number", [project.id])
        : one("select app.next_number($1, 'task') as number", [customer!.id]);
      await waits();
      await two("rollback");
      // The second one took the first one's numbers back, so they are free again.
      expect(`${start}${String((await number)[0]!.number).padStart(project ? 3 : 4, "0")}`).toBe(first);
    });
  });
});

describe("two parents that are set at the same moment", () => {
  const free = {
    projects: "parent_id is null",
    tasks:
      "project_id is null and parent_id is null and not exists (select from public.tasks s where s.parent_id = one.id)",
  };
  it.each([
    [
      "projects",
      "public.project_save",
      "select pg_advisory_xact_lock(hashtextextended('project parents ' || $1, 0)), $2::uuid",
    ],
    ["tasks", "public.task_save", "select from public.tasks where id = $2 and entity_id = $1 for no key update"],
  ] as const)("of %s wait for each other instead of failing", async (kind, save, hold) => {
    await together(async (one, other, waits) => {
      const [first, second] = (await other(
        `select one.id from public.${kind} one where entity_id = ${demo} and ${free[kind]} order by id limit 2`,
      )) as [{ id: string }, { id: string }];
      const [mine, theirs] = [await signedIn(one, "admin"), await signedIn(other)];
      const under = (query: Query, signIn: string, id: string, parent: string) =>
        as(query, signIn, () => query(`select ${save}($1, $2, false)`, [id, { parent_id: parent }]));
      const [customer] = await other(`select ${demo} as id`);
      await other(hold, [customer!.id, first.id]);
      const late = under(one, mine, second.id, first.id);
      await waits();
      await other("set local lock_timeout = '1s'");
      await under(other, theirs, first.id, second.id);
      await other("rollback");
      await late;
      expect(await one(`select parent_id from public.${kind} where id = $1`, [second.id])).toEqual([
        { parent_id: first.id },
      ]);
    });
  });
});

describe("the task timer", () => {
  /** A made-up employee of Demo Exports, signed in on both connections, with two tasks of their own. */
  const twoTabs = (
    work: (
      one: Query,
      two: Query,
      waits: () => Promise<unknown>,
      who: { person: string; tasks: string[] },
    ) => Promise<void>,
  ) =>
    together(async (one, two, waits) => {
      const signIn = randomUUID();
      const [person] = await pool
        .query(
          `select u.id from public.users u join public.roles r on r.id = u.role_id
           where u.entity_id = ${demo} and r.base = 'employee' and u.has_work_login and app.sees_own_activity(u) order by u.user_number limit 1`,
        )
        .then(({ rows }) => rows as { id: string }[]);
      const [login] = (await pool.query("select auth_user_id from public.user_logins where user_id = $1", [person!.id]))
        .rows as { auth_user_id: string | null }[];
      const tasks = [randomUUID(), randomUUID()];
      const say = (sql: string, values: unknown[]) => pool.query(sql, values);
      // Both connections must see all this, so it is really there until the test is over.
      await say("insert into auth.users (id, email) values ($1, $2)", [signIn, `${signIn}@sign-in.example`]);
      await say("insert into auth.sessions (id, user_id) values ($1, $1)", [signIn]);
      await say("update public.user_logins set auth_user_id = $1 where user_id = $2", [signIn, person!.id]);
      await say(
        `insert into public.sessions (entity_id, user_id, auth_session_id, second_step_at, second_step_method)
         values (${demo}, $2, $1, now(), 'app')`,
        [signIn, person!.id],
      );
      for (const [place, task] of tasks.entries())
        await say(
          `insert into public.tasks (id, entity_id, sequence, code, type_id, title, assignee_id, created_by)
           select $1, ${demo}, $3::int, 'TSK-' || $3::int, t.id, 'Two tabs', $2, $2 from public.task_types t
           where t.entity_id = ${demo} and t.name = 'Task'`,
          [task, person!.id, 990_001 + place],
        );
      try {
        const inTab =
          (query: Query): Query =>
          (sql, values) =>
            as(query, signIn, () => query(sql, values));
        await work(inTab(one), inTab(two), waits, { person: person!.id, tasks });
      } finally {
        for (const query of [one, two]) await query("rollback");
        await say(
          `delete from public.timer_segments s using public.timer_entries e
           where e.id = s.timer_entry_id and e.task_id = any ($1)`,
          [tasks],
        );
        for (const table of ["timer_entries", "task_history", "task_watchers"])
          await say(`delete from public.${table} where task_id = any ($1)`, [tasks]);
        await say("delete from public.tasks where id = any ($1)", [tasks]);
        await say("delete from public.sessions where auth_session_id = $1", [signIn]);
        await say("update public.user_logins set auth_user_id = $1 where user_id = $2", [
          login!.auth_user_id,
          person!.id,
        ]);
        await say("delete from auth.users where id = $1", [signIn]);
      }
    });

  it("Start in two tabs at once leaves one timer running", async () => {
    await twoTabs(async (one, two, waits, { person, tasks }) => {
      await two("select public.timer_start($1)", [tasks[1]]);
      const first = one<{ answer: Row }>("select public.timer_start($1) as answer", [tasks[0]]);
      await waits();
      await two("commit");
      expect((await first)[0]!.answer).toMatchObject({ did: "started", stopped: "TSK-990002" });
      await one("commit");
      expect(
        (
          await pool.query(
            `select t.code, e.state, e.stop_reason from public.timer_entries e join public.tasks t on t.id = e.task_id
             where e.person_id = $1 and e.task_id = any ($2) order by e.started_at`,
            [person, tasks],
          )
        ).rows,
      ).toEqual([
        { code: "TSK-990002", state: "stopped", stop_reason: "other_task" },
        { code: "TSK-990001", state: "running", stop_reason: null },
      ]);
    });
  });

  it("two who confirm the same untagged time at once make it one time", async () => {
    await twoTabs(async (one, two, waits, { person, tasks }) => {
      const from = "date_trunc('hour', now()) - interval '26 hours'";
      const minutes = `pc_id = ${pcNamed("PC-029")} and person_id = $1 and minute_at between ${from} and ${from} + interval '9 minutes'`;
      await pool.query(
        `insert into public.activity_minutes (entity_id, pc_id, person_id, location_id, area_id, minute_at, state, keys)
         select p.entity_id, p.id, $1, p.location_id, p.area_id, ${from} + m * interval '1 minute', 'active', 20
         from public.pcs p, generate_series(0, 9) m where p.id = ${pcNamed("PC-029")}`,
        [person],
      );
      try {
        const confirm = `select public.untagged_confirm($1, ${from}, ${from} + interval '10 minutes', $2)`;
        await two(confirm, [person, tasks[1]]);
        const first = one(confirm, [person, tasks[0]]).catch((error: Error) => error.message);
        await waits();
        await two("commit");
        expect(await first).toBe("changed");
        const { rows } = await pool.query("select task_id from public.timer_entries where task_id = any ($1)", [tasks]);
        expect(rows).toEqual([{ task_id: tasks[1] }]);
      } finally {
        await pool.query(`delete from public.activity_minutes where ${minutes}`, [person]);
      }
    });
  });

  it("someone who is deactivated while they press Start has no timer afterwards", async () => {
    await twoTabs(async (one, two, waits, { person, tasks }) => {
      // As user_deactivate does it: the person is held first, then changed.
      await two("select 1");
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query("select from public.users where id = $1 for update", [person]);
        const started = one("select public.timer_start($1)", [tasks[0]]).catch((error: Error) => error.message);
        await waits();
        await client.query("update public.users set status = 'deactivated' where id = $1", [person]);
        await client.query("commit");
        expect(await started).toBe("forbidden");
      } finally {
        await client.query("rollback");
        client.release();
        await pool.query("update public.users set status = 'active' where id = $1", [person]);
      }
    });
  });
});

describe("a timesheet", () => {
  it("that two approvers decide about at once is decided once", async () => {
    const id = randomUUID();
    await pool.query(
      `insert into public.timesheets (id, entity_id, person_id, week_start, state, submitted_at)
       select $1, ${demo}, u.id, '2025-01-06', 'submitted', now() from public.users u join public.roles r on r.id = u.role_id
       where u.entity_id = ${demo} and r.base = 'employee' order by u.user_number limit 1`,
      [id],
    );
    // Any Manager may decide, for as long as this test runs.
    const approver = (kind: string) =>
      pool.query(
        `update public.approver_settings set kind = $1
         where role_id = (select id from public.roles where entity_id = ${demo} and name = 'Employee')`,
        [kind],
      );
    try {
      await approver("manager");
      await together(async (one, two, waits) => {
        const [first, second] = [await signedIn(one, "manager"), await signedIn(two, "manager", 1)];
        const decide = "select public.timesheet_decide(array[$1::uuid], $2, $3)";
        await as(two, second, () => two(decide, [id, false, "Friday is missing"]));
        const late = as(one, first, () => one(decide, [id, true, ""])).catch((error: Error) => error.message);
        await waits();
        await two("commit");
        expect(await late).toBe("changed");
        await one("rollback");
        const { rows } = await pool.query("select state from public.timesheets where id = $1", [id]);
        expect(rows).toEqual([{ state: "returned" }]);
        // What the second one's sign-in left behind.
        await pool.query("update public.user_logins set auth_user_id = null where auth_user_id = $1", [second]);
        await pool.query("delete from public.sessions where auth_session_id = $1", [second]);
        await pool.query("delete from auth.users where id = $1", [second]);
      });
    } finally {
      await approver("reporting_manager");
      await pool.query("delete from public.timesheets where id = $1", [id]);
    }
  });
});

it("a client or a rate that is sent twice at once is added once", async () => {
  for (const [name, table, typed] of [
    ["client_save", "clients", { name: "Northwind", currency: "INR" }],
    ["rate_save", "rates", { level: "role", target: "Packer", amount: "10", currency: "INR", starts_on: "2020-01-01" }],
  ] as const)
    await together(async (one, two, waits) => {
      const id = randomUUID();
      const send = async (query: Query, base: string) => {
        const signIn = await signedIn(query, base);
        return () => as(query, signIn, () => query(`select public.${name}($1, $2, true)`, [id, typed]));
      };
      const [first, second] = [await send(two, "super_admin"), await send(one, "admin")];
      if (table === "rates")
        for (const query of [one, two])
          await query(
            `update public.users set title = 'Packer' where id = (select u.id from public.users u join public.roles r on r.id = u.role_id
             where u.entity_id = ${demo} and r.base = 'employee' order by u.user_number offset $1 limit 1)`,
            [query === one ? 0 : 1],
          );
      await first();
      const again = second();
      await waits();
      // For the first one to finish, before it looks whether there is one. Not when it is already putting it in.
      const waiting = `select wait_event from pg_stat_activity where query like '%${name}(%' and wait_event_type = 'Lock'`;
      expect((await pool.query(waiting)).rows).toEqual([{ wait_event: "advisory" }]);
      await two("rollback");
      await two("begin");
      await again;
      expect(await one(`select from public.${table} where id = $1`, [id])).toHaveLength(1);
    });
});

it("a long call of an assistant holds up neither another call nor whoever ends it, and there are never too many", async () => {
  const [key, connection] = [`dda_${"a".repeat(64)}`, randomUUID()];
  const { rows } = await pool.query(
    `select u.id from public.users u join public.roles r on r.id = u.role_id
     where u.entity_id = ${demo} and r.base = 'super_admin' and u.status = 'active' order by u.user_number limit 1`,
  );
  const person = rows[0]!.id;
  try {
    await pool.query("update public.user_logins set ai_on = true where user_id = $1", [person]);
    await pool.query(
      `insert into public.ai_connections (id, entity_id, person_id, app_name, second_step, last_used_at)
       values ($1, ${demo}, $2, 'Together', true, now())`,
      [connection, person],
    );
    await pool.query(
      `insert into app.ai_keys (connection_id, key_hash, key_until, renew_hash, renew_until)
       values ($1, app.fingerprint($2), now() + interval '1 hour', 'together', now() + interval '1 hour')`,
      [connection, key],
    );
    await together(async (one, two) => {
      await two("set local lock_timeout = '1s'");
      expect(await withTool(one, key, "about_me")).toHaveProperty("answer");
      expect(await withTool(two, key, "about_me")).toHaveProperty("answer");
      expect(await two("select app.end_ai(array[$1::uuid], 'person') as ended", [connection])).toEqual([{ ended: 1 }]);
    });
    await together(async (one, two) => {
      await two("select pg_advisory_xact_lock(hashtextextended('ai person:' || $1, n)) from generate_series(1, 4) n", [
        person,
      ]);
      expect(await withTool(one, key, "about_me")).toEqual({ wait_seconds: 5 });
    });
  } finally {
    await pool.query("delete from public.ai_connections where id = $1", [connection]);
    await pool.query("update public.user_logins set ai_on = false where user_id = $1", [person]);
  }
});

it("two ticks at once never take the same message", async () => {
  await together(async (one, two) => {
    const take = async (query: Query) =>
      (await query<{ taken: { id: string }[] }>("select public.messages_take('{email}') as taken"))[0]!.taken;
    await pool.query(
      `insert into app.outbox (channel, event, message, outside_email, entity_id, facts, next_at)
       select 'email', 'report_ready', 'report.scheduled',
         'someone@mail.test', ${demo}, '{"test": true}', now() - interval '1 hour' from generate_series(1, 30)`,
    );
    try {
      const [first, second] = [await take(one), await take(two)];
      expect(first).toHaveLength(20);
      expect(second.length).toBeGreaterThanOrEqual(10);
      expect(new Set([...first, ...second].map(({ id }) => id)).size).toBe(first.length + second.length);
    } finally {
      await one("rollback");
      await two("rollback");
      await pool.query("delete from app.outbox where facts = '{\"test\": true}'");
    }
  });
});

it("two flags about one person at the same moment both count in their risk score", async () => {
  const { rows } = await pool.query(
    `select u.id from public.users u where u.entity_id = ${demo} and not exists (select from public.risk_scores r where r.person_id = u.id)
     order by u.user_number limit 1`,
  );
  const person = rows[0]!.id;
  const flag = (query: Query, kind: string) =>
    query(
      `insert into public.anomaly_flags (entity_id, person_id, kind, day, mark, started_at, detail)
       values (${demo}, $1, $2, current_date - 1, 'together', now(), '{}')`,
      [person, kind],
    );
  try {
    await together(async (one, two, waits) => {
      await flag(two, "other_user");
      const late = flag(one, "steady_input");
      await waits();
      await two("commit");
      await late;
      expect(await one("select score from public.risk_scores where person_id = $1", [person])).toEqual([{ score: 65 }]);
    });
  } finally {
    await pool.query("delete from public.anomaly_flags where mark = 'together'");
    await pool.query("delete from public.risk_scores where person_id = $1", [person]);
  }
});

describe("a productivity profile", () => {
  const profile = randomUUID();
  const clear = () => pool.query("delete from public.productivity_profiles where id = $1", [profile]);
  beforeAll(async () => {
    await pool.query(
      `insert into public.productivity_profiles (id, entity_id, name) values ($1, ${demo}, 'At the same moment')`,
      [profile],
    );
  });
  afterAll(clear);
  const rahul = `(select l.user_id from public.user_logins l join public.users u on u.id = l.user_id
    where u.entity_id = ${demo} and l.username = 'rahul.v')`;

  it("that is given in User Master and on its own page at once stops neither", async () => {
    await together(async (page, form, waits) => {
      const signIn = await signedIn(page);
      const [person] = await page(`select ${rahul} as id`);
      // What saving a person holds, in its order.
      await form(`select app.hold_seats(${demo})`);
      await form("select from public.users where id = $1 for update", [person!.id]);
      const saved = as(page, signIn, () =>
        page("select public.profile_people_save($1, $2, '{}')", [profile, [person!.id]]),
      );
      await waits();
      await form(
        `insert into public.productivity_profile_people (entity_id, user_id, profile_id) values (${demo}, $1, $2)`,
        [person!.id, profile],
      );
      await form("rollback");
      await saved;
    });
  });

  it("that is removed while someone gets it stays with nobody", async () => {
    await together(async (remover, giver, waits) => {
      const signIn = await signedIn(remover);
      await giver("select from public.productivity_profiles where id = $1 for share", [profile]);
      await giver(
        `insert into public.productivity_profile_people (entity_id, user_id, profile_id) values (${demo}, ${rahul}, $1)`,
        [profile],
      );
      const removed = as(remover, signIn, () => remover("select public.profile_end($1)", [profile]));
      await waits();
      await giver("commit");
      await removed;
      expect(
        await remover("select from public.productivity_profile_people where profile_id = $1", [profile]),
      ).toHaveLength(0);
    });
  });
});
