import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PoolClient } from "pg";
import { allowed, connect } from "./assistant";
import { attacks, namesNoRecord, onlyWords, type Attack } from "./attack-calls";
import { actAs, actAsOwner, createPool, type Query, type Row } from "./client";
import { markEveryWord } from "./marks";
import { answersNothing, functionsOf } from "./modules-of-functions";
import { createTwoCustomers, keyOf, printOf, type Customer } from "./two-customers";

// 06-build-plan.md, M30, test 1: everyone at one company tries every checked function on the records of another.
// All of it happens in one transaction that is never saved.
const pool = createPool();
let client: PoolClient;
let query: Query;
let own: Customer, other: Customer;
/** The records that can stand in a call: of the caller's own company, of the other one, and some that don't exist. */
let mine: Records, theirs: Records, nobodys: Records;
type Records = Record<string, Row>;
/** The key of each person's assistant, at the caller's own company. */
const assistants: Record<string, string> = {};

/** Stands in every word that the other company typed, so an answer that holds one of them shows. */
const mark = "Zxqv";

beforeAll(async () => {
  client = await pool.connect();
  query = async <T extends Row>(sql: string, values?: unknown[]) => (await client.query<T>(sql, values)).rows;
  await query("begin");
  // A running timer would give two answers that differ by a moment.
  await query(
    "create or replace function app.clock() returns timestamptz language sql stable set search_path = '' as 'select now()'",
  );
  const both = await createTwoCustomers(query);
  [own, other] = [both.b, both.a];
  for (const customer of [own, other]) await getReady(customer);
  await allowed(query, own);
  for (const [role, person] of Object.entries(own.people)) assistants[role] = (await connect(query, person)).key;
  // The one of before is open again too, so that each of them can be ended.
  await query("update public.ai_connections set ended_at = null, ended_why = null where entity_id = $1", [own.id]);
  await makeRecognisable(other.id);
  [mine, theirs] = [await recordsOf(own, "9180573624"), await recordsOf(other, "7302948156")];
  nobodys = Object.fromEntries(
    Object.entries(theirs).map(([name, record]) => [
      name,
      Object.fromEntries(
        Object.entries(record).map(([column, value]) => [
          column,
          column === "id" ? randomUUID() : unknown(String(value)),
        ]),
      ),
    ]),
  );
  await watch(other.id);
}, 60_000);
afterAll(async () => {
  await query("rollback");
  client.release();
  await pool.end();
});

/** What the ordinary made-up company lacks: a device that is on, a live view, a running timer, and things that may go. */
async function getReady({ id, people, devices, task }: Customer) {
  await query(
    `update public.devices set last_seen_at = now(), signed_in_account_id = (select a.id from public.device_accounts a where a.device_id = devices.id)
     where id = $1`,
    [devices.employee],
  );
  await query("update public.sessions set last_active_at = now() where entity_id = $1", [id]);
  await query(
    `with live as (insert into public.live_view_sessions (entity_id, device_id, person_id, location_id, area_id, viewer_id, kind)
       select entity_id, id, person_id, location_id, area_id, $2, 'video' from public.devices where id = $1 returning id)
     insert into app.live_links (session_id, is_video) select id, true from live`,
    [devices.employee, people.owner.id],
  );
  await query(
    `with timer as (insert into public.timer_entries (entity_id, task_id, person_id, started_at, state)
       values ($1, $2, $3, now() - interval '20 minutes', 'running') returning entity_id, id, started_at)
     insert into public.timer_segments (entity_id, timer_entry_id, from_at, kind) select entity_id, id, started_at, 'work' from timer`,
    [id, task, people.employee.id],
  );
  // A clip that was asked for, and a picture on its way.
  await query(
    `insert into public.recordings (entity_id, sequence, device_id, person_id, location_id, area_id, screen_no, wanted_seconds, reason,
       by_user, asked_at, told_at, told_seconds)
     select entity_id, 902, id, person_id, location_id, area_id, 1, 60, 'live_view', $2, now() - interval '1 minute', now() - interval '1 minute', 60
     from public.devices where id = $1`,
    [devices.employee, people.owner.id],
  );
  await query(
    `insert into app.uploads (device_id, media_id, kind, file_path, thumb_path, row)
     select id, gen_random_uuid(), 'screenshot', 'a/' || id, 'b/' || id, jsonb_build_object('person_id', person_id, 'location_id', location_id,
       'area_id', area_id, 'taken_at', now(), 'screen_no', 1, 'bytes', 1000, 'reason', 'schedule', 'is_blurred', false)
     from public.devices where id = $1`,
    [devices.employee],
  );
  await query("update public.users set title = 'Packer' where id = $1", [people.employee.id]);
  await query("insert into app.counters (entity_id, kind, last) values ($1, 'rule', 1)", [id]);
  for (const row of [
    "public.locations (entity_id, name, short_name) values ($1, 'Unused place', 'Unused')",
    "public.projects (entity_id, code, name, owner_id, last_task) select $1, 'P900', 'Unused project', manager_id, 0 from public.teams where entity_id = $1 and name = 'Sales'",
    "public.clients (entity_id, code, name, country, currency) values ($1, 'CL-90', 'Unused client', 'India', 'INR')",
    "public.task_types (entity_id, name, place) values ($1, 'Unused type', 90)",
    `public.templates (entity_id, code, name, boards) values ($1, 'TP-90', 'Unused template', '[{"name": "Main", "tasks": []}]')`,
    "public.roles (entity_id, name, base, default_mode, two_factor) values ($1, 'Unused role', 'manager', 'interactive', 'off')",
  ])
    await query(`insert into ${row}`, [id]);
}

async function makeRecognisable(customer: string) {
  await markEveryWord(query, customer, mark);
  await query("set local session_replication_role = replica");
  // Both companies count from 1, so their numbers are the same. The other one's get numbers of their own here.
  for (const change of [
    "public.projects set code = replace(code, 'P', 'P7') where entity_id = $1",
    "public.tasks set code = replace(code, 'P', 'P7') where entity_id = $1",
    "public.devices set sequence = sequence + 700, number = 'DEV-7' || right(number, 2) where entity_id = $1",
    "public.rules set sequence = sequence + 700 where entity_id = $1",
  ])
    await query(`update ${change}`, [customer]);
  await query("set local session_replication_role = origin");
  const marked = await query<{ n: number }>(
    `select (select count(*) from public.users where first_name like '${mark}%')
       + (select count(*) from public.tasks where title like '${mark}%') + (select count(*) from public.clients where name like '${mark}%') as n`,
  );
  expect(Number(marked[0]!.n)).toBe(11);
}

/** One row of each table, chosen so that the ones named together belong together. */
async function recordsOf(customer: Customer, orgId: string) {
  const { people, devices, projects, boards, areas, locations, teams, task, client } = customer;
  const one = async (table: string, where = "true") => {
    const rows = await query(
      `select * from public.${table} t where t.entity_id = $1 and ${where} order by t.id limit 1`,
      [customer.id],
    );
    expect(rows, `${table} where ${where}`).toHaveLength(1);
    return rows[0]!;
  };
  const by = (id: string) => `t.id = '${id}'`;
  const called = (name: string) => `t.name like '%Unused ${name}'`;
  const records: Records = {
    key: { id: keyOf(orgId, "employee"), account: printOf("employee"), assistant: assistants.owner },
    logins: (await query("select * from public.user_logins where user_id = $1", [people.employee.id]))[0]!,
    uploads: (await query("select media_id as id from app.uploads where device_id = $1", [devices.employee]))[0]!,
    asked_recordings: await one("recordings", "t.state = 'asked'"),
    users: await one("users", by(people.employee.id)),
    managers: await one("users", by(people.manager.id)),
    devices: await one("devices", by(devices.employee)),
    alerts: await one("alerts", `t.person_id = '${people.employee.id}'`),
    projects: await one("projects", by(projects.desk)),
    boards: await one("boards", by(boards.desk)),
    areas: await one("areas", by(areas.stores)),
    locations: await one("locations", by(locations.head)),
    teams: await one("teams", by(teams.desk)),
    roles: await one("roles", "t.base = 'employee'"),
    tasks: await one("tasks", by(task)),
    other_tasks: await one("tasks", `t.id <> '${task}'`),
    clients: await one("clients", by(client)),
    task_types: await one("task_types", "t.name like '%Task'"),
    timer_entries: await one("timer_entries", "t.state = 'stopped'"),
    running_timers: await one("timer_entries", "t.state = 'running'"),
    live_view_sessions: await one("live_view_sessions", "t.ended_at is null"),
    recordings: await one("recordings", "t.state = 'saved'"),
    saved_views: await one("saved_views", `t.person_id = '${people.owner.id}'`),
    sessions: await one("sessions", `t.user_id = '${people.employee.id}'`),
    empty_locations: await one("locations", called("place")),
    empty_projects: await one("projects", called("project")),
    empty_clients: await one("clients", called("client")),
    own_task_types: await one("task_types", called("type")),
    own_templates: await one("templates", called("template")),
    own_roles: await one("roles", called("role")),
  };
  for (const table of [
    "ai_connections",
    "alert_disputes",
    "allowed_input_apps",
    "anomaly_flags",
    "audit_log",
    "checklists",
    "custom_fields",
    "export_jobs",
    "import_jobs",
    "device_accounts",
    "print_jobs",
    "rates",
    "recurrences",
    "report_schedules",
    "rules",
    "screenshots",
    "productivity_profiles",
    "profile_requests",
    "shifts",
    "skills",
    "task_checks",
    "task_files",
    "timesheets",
    "uninstall_requests",
  ])
    records[table] = await one(table);
  return records;
}

/** A number or a word of the same shape that nobody has. */
const unknown = (value: string) =>
  value
    .replace(mark, "Qqqq")
    .replace(/\d(?=\D*$)/, (last) => String((Number(last) + 7) % 10))
    .replace(/^P7/, "P8");

/** From here on the database notes when a row changes that names any record of this company. */
async function watch(customer: string) {
  await query("create table public.attack_ids (id uuid primary key)");
  await query("create table public.attack_notes (what text)");
  await query(`do $$
    declare one record;
    begin
      for one in select c.oid::regclass as "table" from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('public', 'app') and c.relkind in ('r', 'p') and not c.relispartition
          and exists (select from pg_attribute e where e.attrelid = c.oid and e.attname = 'entity_id') loop
        execute format('insert into public.attack_ids select distinct m[1]::uuid from %s t, regexp_matches(to_jsonb(t)::text,
          ''"([0-9a-f]{8}-[0-9a-f-]{27})"'', ''g'') m where t.entity_id = ''${customer}'' on conflict do nothing', one."table");
      end loop;
    end $$`);
  // Kinds of record that both have in common are nobody's secret.
  await query(
    "delete from public.attack_ids i where exists (select from public.users u where u.entity_id <> $1 and u.id = i.id)",
    [customer],
  );
  await query(`create function public.attack_note() returns trigger language plpgsql security definer set search_path = '' as $f$
    begin
      if exists (select from regexp_matches(concat(case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end),
          '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') m join public.attack_ids i on i.id = m[1]::uuid) then
        insert into public.attack_notes values (tg_op || ' ' || tg_table_name);
      end if;
      return null;
    end $f$`);
  await query(`do $$
    declare one record;
    begin
      for one in select c.oid::regclass as "table" from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('public', 'app') and c.relkind in ('r', 'p') and not c.relispartition and c.relname !~ '^attack_' loop
        execute format('create trigger zz_attack after insert or update or delete on %s for each row execute function public.attack_note()', one."table");
      end loop;
    end $$`);
  await query(`create function public.attack_touched() returns text[] language sql security definer set search_path = ''
    as 'select array_agg(distinct what) from public.attack_notes'`);
  // Makes one call, says what came of it, and takes back whatever it did.
  await query(`create function public.attack_try(call text) returns jsonb language plpgsql as $f$
    declare answer text; problem text; about text; touched text[];
    begin
      begin
        execute 'select (' || call || ')::text' into answer;
        touched := public.attack_touched();
        raise exception using errcode = 'ZZ001', message = coalesce(answer, 'null');
      exception when sqlstate 'ZZ001' then
        get stacked diagnostics answer = message_text;
      when others then
        get stacked diagnostics problem = message_text, about = pg_exception_detail;
      end;
      return jsonb_build_object('answer', answer, 'error', nullif(concat_ws(': ', problem, nullif(about, '')), ''), 'touched', to_jsonb(touched));
    end $f$`);
  await query("grant execute on function public.attack_try(text), public.attack_touched() to anon, authenticated");
}

const fill = (text: string, records: (name: string) => Records) =>
  text
    .replaceAll("{new}", () => randomUUID())
    .replace(/\{(\w+)(?::(\w+))?\}/g, (all, name: string, column = "id") => {
      const value = records(name)[name]?.[column];
      return value === undefined ? all : String(value).replaceAll("'", "''");
    });
const named = (text: string) =>
  [...new Set([...text.matchAll(/\{(\w+)(?::\w+)?\}/g)].map((found) => found[1]!))].filter((name) => name in mine);

type Said = { answer: string | null; error: string | null; touched: string[] | null };
/** Makes calls as one person, or as a device, which has no sign-in. */
async function tryAll(who: { signIn: string } | null, calls: string[]) {
  const claims = who
    ? { sub: who.signIn, session_id: who.signIn, amr: [{ method: "password" }], role: "authenticated" }
    : { role: "anon" };
  await query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
  await actAs(query, claims.role);
  const said = await query<{ said: Said }>(
    "select public.attack_try('public.' || call) as said from unnest($1::text[]) with ordinality c (call, place) order by place",
    [calls],
  );
  await actAsOwner(query);
  return said.map((row) => row.said);
}
const inOneStep = async (attack: Attack, work: () => Promise<void>) => {
  await query("savepoint attack");
  try {
    for (const change of attack.first ?? []) for (const customer of [own, other]) await query(change, [customer.id]);
    await query("delete from public.attack_notes");
    await work();
  } finally {
    await query("rollback to savepoint attack");
  }
};
const caller = ({ by }: Attack) => (by === "device" || by === "assistant" ? null : own.people[by ?? "owner"]);

const uuids = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
/** What was said, without what the call itself had in it. */
const without = (said: Said, call: string) => {
  const typed = [
    ...(call.match(uuids) ?? []),
    ...(call.match(/'[^']{4,}'/g) ?? []).map((word) => word.slice(1, -1)),
    // Also what stands in a part of JSON: an answer that repeats what someone typed tells them nothing.
    ...(call.match(/(?<=: )"[^"]{4,}"/g) ?? []).map((word) => word.slice(1, -1)),
  ];
  const plain = (text: string | null) => typed.reduce((left, word) => left?.replaceAll(word, "…") ?? null, text);
  return { answer: plain(said.answer), error: plain(said.error) };
};

/** Everything that is wrong with what came of a call that was given something of the other company. */
function wrongs(said: Said, call: string, secrets: Set<string>) {
  const text = [without(said, call).answer, without(said, call).error].join(" ");
  return [
    text.includes(mark) && "it says a word of the other company",
    (text.match(uuids) ?? []).some((id) => secrets.has(id)) && "it says an ID of the other company",
    said.touched && `it changes the other company, or ties something to it: ${said.touched.join(", ")}`,
  ].filter(Boolean);
}

const nameOf = ({ call }: Attack) => call.slice(0, call.indexOf("("));
const everyFunction = () =>
  query<{ name: string; types: string[]; visitors: boolean }>(
    `select p.proname as name, has_function_privilege('anon', p.oid, 'execute') as visitors,
       array(select format_type(t, null) from unnest(p.proargtypes) with ordinality a (t, n) where n <= p.pronargs - p.pronargdefaults
         or p.pronargdefaults > 0 and format_type(t, null) = 'uuid' order by n) as types
     from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname not like 'attack_%'
       and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')) order by 1`,
  );
const simple: Record<string, string> = {
  boolean: "true",
  date: "current_date - 9",
  integer: "1",
  jsonb: "'{}'",
  text: "'worked'",
  "time without time zone": "'20:00'",
  "timestamp with time zone": "now()",
  "text[]": "null",
};
/** For a function that takes no record. */
const simpleCall = (name: string, types: string[]) =>
  `${name}(${types.map((type) => simple[type] ?? "null").join(", ")})`;

describe("someone at one company, with the records of another", () => {
  let secrets: Set<string>;
  beforeAll(async () => {
    secrets = new Set((await query<{ id: string }>("select id from public.attack_ids")).map((row) => row.id));
    expect(secrets.size).toBeGreaterThan(150);
  });

  it("every function that takes a record works with one's own, so the attacks below are real calls", async () => {
    const wrong: string[] = [];
    for (const attack of attacks)
      await inOneStep(attack, async () => {
        const [said] = await tryAll(caller(attack), [fill(attack.call, () => mine)]);
        // An assistant hears of a refusal in the answer.
        const no = attack.by === "assistant" && !said!.answer?.startsWith('{"answer"') ? said!.answer : said!.error;
        if (no !== (attack.says ?? null)) wrong.push(`${attack.call} says ${no}`);
      });
    expect(wrong).toEqual([]);
  }, 60_000);

  it("a function that forgot whose record it is would be found", async () => {
    await query(`create function public.attack_hole(task uuid) returns text language sql security definer set search_path = ''
      as 'update public.tasks set due_on = current_date where id = task returning id || title'`);
    await query("grant execute on function public.attack_hole(uuid) to authenticated");
    const call = `attack_hole('${String(theirs.tasks!.id)}')`;
    const [said] = await tryAll(own.people.employee, [call]);
    expect(wrongs(said!, call, secrets)).toEqual([
      "it says a word of the other company",
      "it changes the other company, or ties something to it: UPDATE tasks",
    ]);
    expect(wrongs(said!, "", secrets)).toContain("it says an ID of the other company");
  });

  it("no role gets or changes anything of the other company, or learns that it exists", async () => {
    const wrong = new Set<string>();
    let tried = 0;
    for (const attack of attacks) {
      const all = named(attack.call).filter((name) => name !== "key");
      if (!all.length) continue;
      // One stolen record at a time beside the caller's own, and then nothing but stolen ones.
      const sets = all.length > 1 ? [...all.map((name) => [name]), all] : [all];
      await inOneStep(attack, async () => {
        for (const [role, person] of attack.by === "device" ? ([["", null]] as const) : Object.entries(own.people)) {
          const calls = sets.flatMap((stolen) =>
            [theirs, nobodys].map((from) =>
              fill(attack.call.replace("{key:assistant}", assistants[role]!), (name) =>
                stolen.includes(name) ? from : mine,
              ),
            ),
          );
          const said = await tryAll(attack.by === "assistant" ? null : person, calls);
          tried += calls.length;
          for (let at = 0; at < said.length; at += 2) {
            const problems = wrongs(said[at]!, calls[at]!, secrets);
            // Another company's record and one that doesn't exist get the same answer.
            const [one, none] = [without(said[at]!, calls[at]!), without(said[at + 1]!, calls[at + 1]!)];
            if (!attack.makesId && JSON.stringify(one) !== JSON.stringify(none)) {
              // From the first letter that differs.
              const [left, right] = [JSON.stringify(one), JSON.stringify(none)];
              const from = Math.max(0, [...left].findIndex((letter, at) => letter !== right[at]) - 40);
              problems.push(
                `it says ${left.slice(from, from + 120)}, and ${right.slice(from, from + 120)} for one that doesn't exist`,
              );
            }
            for (const problem of problems)
              wrong.add(`${attack.call} with the other's ${sets[at / 2]!.join(", ")}: ${problem}`);
          }
        }
      });
    }
    expect([...wrong]).toEqual([]);
    expect(tried).toBeGreaterThan(3000);
  }, 120_000);

  it("every other function answers about the caller's own company only", async () => {
    const functions = await everyFunction();
    expect(functions.length).toBeGreaterThan(250);
    const listed = new Set(attacks.map(nameOf));
    const others = functions.filter(({ name }) => !listed.has(name));
    expect(
      others
        .filter(
          ({ name, types }) =>
            types.some((type) => /uuid|jsonb|^text$/.test(type)) && ![...namesNoRecord, ...onlyWords].includes(name),
        )
        .map(({ name }) => name),
      "these take a record, a word or an answer: give each a call in tests/db/attack-calls.ts",
    ).toEqual([]);
    const wrong = new Set<string>();
    for (const { name, types, visitors } of others) {
      const call = simpleCall(name, types);
      for (const person of visitors ? [null] : Object.values(own.people))
        for (const said of await tryAll(person, [call]))
          for (const problem of wrongs(said, "", secrets)) wrong.add(`${call}: ${problem}`);
    }
    expect([...wrong]).toEqual([]);
  }, 120_000);
});

describe("someone at a company that has bought one module", () => {
  type Module = "monitoring" | "work";
  /** Every call that is right for a person, by what it is called. */
  const callsOf = async () => {
    const known = new Set(attacks.map(nameOf));
    return [
      ...attacks.filter(({ by }) => by !== "device" && by !== "assistant"),
      ...(await everyFunction())
        .filter(({ name, visitors }) => !visitors && !known.has(name))
        .map(({ name, types }): Attack => ({ call: simpleCall(name, types) })),
    ];
  };
  const onlyHas = (module: Module) =>
    query(
      `update public.subscriptions set plan = $2, device_seats = case $2 when 'work' then 0 else device_seats end,
         work_seats = case $2 when 'monitoring' then 0 else work_seats end where entity_id = $1`,
      [own.id, module],
    );

  /** Calls that are about the other module, of functions that aren't. */
  const ofOther: Record<Module, [start: string, no: string][]> = {
    monitoring: [
      ["role_rights_save(", "not_held"],
      ["seats_request(", "invalid: device_seats"],
      ["report_make(", "forbidden"],
      ["report_downloaded('worked'", "forbidden"],
      ["report_run('worked'", "forbidden"],
      ["schedule_save(", "invalid: report"],
      ["schedule_remove(", "not_found"],
      ["import_commit(", "forbidden"],
      ["user_update('{users}', '{\"profile_id\"", "not_held"],
    ],
    work: [
      ["report_run('tasktime'", "forbidden"],
      ["import_preview(", "forbidden"],
    ],
  };

  it("every function says to which module it belongs", async () => {
    const placed = Object.values(functionsOf).flat();
    expect(placed.filter((name, at) => placed.indexOf(name) !== at)).toEqual([]);
    const functions = await everyFunction();
    expect(functions.filter(({ visitors }) => !visitors).map(({ name }) => name)).toEqual([...placed].sort());
  });

  it.each([
    ["work", "monitoring"],
    ["monitoring", "work"],
  ] as const)(
    "%s: every function of the other module is closed to every role, and all others stay open",
    async (has, lacks) => {
      const closed = new Set<string>([...functionsOf[lacks], ...functionsOf.both]);
      const wrong: string[] = [];
      let refused = 0;
      for (const attack of await callsOf())
        await inOneStep(attack, async () => {
          const call = fill(attack.call, () => mine);
          const [before] = await tryAll(caller(attack), [call]);
          await onlyHas(has);
          const name = nameOf(attack);
          if (!closed.has(name)) {
            const [after] = await tryAll(caller(attack), [call]);
            if (
              after!.error !== before!.error &&
              !ofOther[lacks].some(([start, no]) => attack.call.startsWith(start) && after!.error === no)
            )
              wrong.push(`${call} says ${after!.error}, and ${before!.error} with both`);
            return;
          }
          for (const [role, person] of Object.entries(own.people)) {
            const [said] = await tryAll(person, [call]);
            // Pages of Work say "not_yours" to whoever may not open them.
            const no =
              name in answersNothing
                ? said!.answer === answersNothing[name]
                : ["forbidden", "not_yours"].includes(said!.error ?? "");
            if (!no) wrong.push(`${call} says ${said!.error ?? said!.answer?.slice(0, 80)} to ${role}`);
            refused += 1;
          }
        });
      expect(wrong).toEqual([]);
      expect(refused).toBeGreaterThan(200);
    },
    120_000,
  );

  it("an assistant gets no further than its person", async () => {
    const said = async (has: Module, tool: string, asked: string) => {
      let answer: string | null = null;
      await inOneStep({ call: "" }, async () => {
        await onlyHas(has);
        const call = `ai_use('{key:assistant}', '${tool}', '${asked}')`;
        answer = (await tryAll(null, [fill(call, () => mine)]))[0]!.answer;
      });
      return answer;
    };
    const day = `{"person": "{users:user_number}", "day": "2026-01-05"}`;
    const task = `{"task": "{tasks:code}"}`;
    expect(await said("monitoring", "person_on_day", day)).toMatch(/^{"answer"/);
    expect(await said("work", "person_on_day", day)).toBe(`{"refused": "forbidden"}`);
    expect(await said("work", "read_task", task)).toMatch(/^{"answer"/);
    expect(await said("monitoring", "read_task", task)).toBe(`{"refused": "forbidden"}`);
  });
});
