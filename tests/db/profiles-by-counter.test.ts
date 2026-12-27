import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, type Query, type Row } from "./client";
import { inScope, minutes, piece, upload as send, withDevicesOn } from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import { create, exclude, include, marksOf, read, say } from "./profile-calls";
import type { Customer, Person } from "./two-customers";

// The page that asks counter by counter what is work there (the owner's choice of 27 December 2026).
const pool = createPool();
afterAll(() => pool.end());
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    await query("delete from public.productivity_profiles where entity_id = $1", [a.id]);
    await query("delete from public.productivity_items where entity_id = $1", [a.id]);
    await query("delete from public.daily_summaries where entity_id = $1", [a.id]);
    await work(query, a);
  });
const withTwo = withTwoCustomers(pool);

const counter = minutes("10:00", "k", "counter")[0]!.account;
/** Yesterday: the employee at a device of their own, and somebody at the shared one in Stores. An area's profile is for its people
 * too, so the employee belongs to Sales here. */
const worked = async (query: Query, a: Customer) => {
  await query("update public.users set area_id = $2 where id = $1", [a.people.employee.id, a.areas.sales]);
  await send(query, "employee", {
    minutes: minutes("10:00", "k".repeat(30)),
    apps: [
      piece("10:00", "10:20", "Tally"),
      piece("10:20", "10:30", "Google Chrome", { address: "https://www.youtube.com/watch" }),
    ],
  });
  await send(query, "stores", {
    minutes: minutes("10:00", "k".repeat(30), "counter"),
    apps: [
      piece("10:00", "10:15", "Stock Keeper", { account: counter }),
      piece("10:15", "10:25", "WhatsApp.Root", { account: counter }),
      piece("10:25", "10:30", "Google Chrome", { account: counter, address: "https://m.youtube.com/watch" }),
    ],
  });
  await query("select app.job_summaries()");
};

type Sums = Record<"productive" | "neutral" | "unproductive" | "open", number>;
type Page = {
  profiles: { id: string | null; name: string | null; minutes: Sums; open: number }[];
  places: {
    kind: string;
    id: string;
    name: string;
    location: string | null;
    devices: number;
    people: number;
    has_profile: boolean;
  }[];
};
const page = (query: Query, by: Person) => asked<Page>(query, by, "public.profiles_page()");
const lineOf = async (query: Query, by: Person, name: string | null) => {
  const { minutes, open } = (await page(query, by)).profiles.find((one) => one.name === name)!;
  return { ...minutes, names: open };
};

type Used = {
  found: number;
  rows: { kind: string; name: string; minutes: number; also: string[]; is_part_of_windows: boolean; parts: Row[] }[];
  kinds: { name: string; verdict: string | null }[];
};
const used = (query: Query, by: Person, which: string, items: Row[] | null = null) =>
  asked<Used>(query, by, "public.profile_used($1, $2)", [which, items && JSON.stringify(items)]);
const namesIn = async (...how: Parameters<typeof used>) => (await used(...how)).rows.map(({ name }) => name);

type Job = { which: string; typed?: Row; moves?: boolean; rule?: Row };
type Made = {
  recounted: boolean;
  lists: { id: string | null; name: string | null; saved: number; rule: string | null }[];
};
const setUpCall = "public.profiles_set_up($1, $2)";
const setUp = (query: Query, by: Person, jobs: Job[], since = "today") =>
  asked<Made>(query, by, setUpCall, [JSON.stringify(jobs), since]);
const picksOf = async (query: Query, by: Person, which: string) =>
  (await read(query, by, which))!.scope.map(({ side, kind, target_id }) => [side, kind, target_id]);

describe("the page", () => {
  it("has a line for each area with shared devices and for each team, and says which of them have a profile", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const places = async () =>
        (await page(query, admin)).places.map(({ kind, id, devices, people, has_profile }) => [
          kind,
          id,
          devices,
          people,
          has_profile,
        ]);
      const before = await places();
      expect(before).toContainEqual(["area", a.areas.stores, 1, 0, false]);
      expect(before.filter(([kind]) => kind === "area")).toHaveLength(1);
      const desk = before.find(([, id]) => id === a.teams.desk)!;
      expect(desk).toMatchObject(["team", a.teams.desk, 0, expect.any(Number), false]);
      expect(desk[3]).toBeGreaterThan(0);

      const profile = await create(query, admin, "Stores", [include("area", a.areas.stores)]);
      expect(await places()).toContainEqual(["area", a.areas.stores, 1, 0, true]);
      // One for the device itself is as good.
      await asked(query, admin, "public.profile_put($1, $2)", [
        profile,
        JSON.stringify({ scope: [include("device", a.devices.stores), include("team", a.teams.desk)] }),
      ]);
      expect(await places()).toContainEqual(["area", a.areas.stores, 1, 0, true]);
      expect((await places()).find(([, id]) => id === a.teams.desk)![4]).toBe(true);
    });
  });

  it("shows for each profile how the last 30 days look with the answers of now, and what has none", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      await worked(query, a);
      expect(await lineOf(query, admin, null)).toEqual({
        productive: 0,
        neutral: 0,
        unproductive: 0,
        open: 60,
        names: 5,
      });
      // From today on, so yesterday's report stays. The page looks at it with the answers of now.
      await create(
        query,
        admin,
        "Stores",
        [include("area", a.areas.stores)],
        { "Stock Keeper": "productive" },
        "today",
      );
      expect(await lineOf(query, admin, "Stores")).toEqual({
        productive: 15,
        neutral: 0,
        unproductive: 0,
        open: 15,
        names: 2,
      });
      await say(query, admin, "company", "youtube.com", "unproductive", "today");
      expect(await lineOf(query, admin, "Stores")).toEqual({
        productive: 15,
        neutral: 0,
        unproductive: 5,
        open: 10,
        names: 1,
      });
      expect(await lineOf(query, admin, null)).toEqual({
        productive: 15,
        neutral: 0,
        unproductive: 15,
        open: 30,
        names: 2,
      });
      // Everything else has an answer too.
      await say(query, admin, "company", "*", "neutral", "today", "rest");
      expect(await lineOf(query, admin, null)).toEqual({
        productive: 15,
        neutral: 30,
        unproductive: 15,
        open: 0,
        names: 0,
      });
      const [report] = await query(
        "select sum(productive_min)::int as p from public.daily_summaries where entity_id = $1",
        [a.id],
      );
      expect(report).toEqual({ p: 0 });
    });
  });

  it("counts for many at once what it counts for one", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee, outsider, lead } = a.people;
      await create(query, admin, "One", [include("person", employee.id), include("area", a.areas.sales)]);
      await create(query, admin, "Two", [include("location", a.locations.head), exclude("team", a.teams.desk)]);
      await create(query, admin, "Three", [include("device", a.devices.stores), include("all")]);
      await create(query, admin, "Four", [include("same_area", a.areas.sales, [a.locations.head, a.locations.branch])]);
      await create(query, admin, "Five", [include("all"), exclude("device", a.devices.employee)]);
      await create(query, admin, "Six", [include("team", a.teams.desk)]);
      const persons = [employee.id, outsider.id, lead.id, null, employee.id, null];
      const devices = [a.devices.employee, null, a.devices.stores, a.devices.stores, null, a.devices.employee];
      const [many] = await query<{ all: Row[] }>(
        `select jsonb_agg(jsonb_build_array(unit, list, level) order by unit, level, list) as all
         from app.lists_of_units($1, $2::uuid[], $3::uuid[])`,
        [a.id, persons, devices],
      );
      const [each] = await query<{ all: Row[] }>(
        `select jsonb_agg(jsonb_build_array(n, l.list, l.level) order by n, l.level, l.list) as all
         from unnest($2::uuid[], $3::uuid[]) with ordinality u (person, device, n)
         cross join lateral app.lists_over($1, u.person, coalesce((select x.area_id from public.users x where x.id = u.person),
           (select x.area_id from public.devices x where x.id = u.device)), app.teams_of($1, u.person), u.device) l`,
        [a.id, persons, devices],
      );
      expect(many!.all.length).toBeGreaterThan(10);
      expect(many).toEqual(each);
    });
  });
});

describe("what those computers used", () => {
  it("comes with what every other list says, and only from those whom the profile is for", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      await worked(query, a);
      const stores = [include("area", a.areas.stores)];
      expect(await used(query, admin, "new", stores)).toEqual({
        found: 3,
        kinds: [],
        rows: [
          {
            kind: "app",
            name: "Stock Keeper",
            minutes: 15,
            also: ["stock keeper"],
            is_part_of_windows: false,
            parts: [{ minutes: 15 }],
          },
          {
            ...{ kind: "app", name: "WhatsApp.Root", minutes: 10, is_part_of_windows: false, parts: [{ minutes: 10 }] },
            also: ["whatsapp", "whatsapp beta", "whatsapp desktop", "whatsapp for windows"],
          },
          {
            kind: "site",
            name: "m.youtube.com",
            minutes: 5,
            also: [],
            is_part_of_windows: false,
            parts: [{ minutes: 5 }],
          },
        ],
      });
      expect(await used(query, admin, "new", [])).toEqual({ found: 0, rows: [], kinds: [] });
      expect(await namesIn(query, admin, "company")).toEqual([
        "Tally",
        "Stock Keeper",
        "WhatsApp.Root",
        "youtube.com",
        "m.youtube.com",
      ]);

      // A wider one counts where the profile says nothing, and a closer one goes before it.
      await say(query, admin, "company", "youtube.com", "unproductive");
      await create(query, admin, "Head Office", [include("location", a.locations.head)], { WhatsApp: "neutral" });
      await create(query, admin, "That device", [include("device", a.devices.stores)], {
        "Stock Keeper": "productive",
      });
      const answers = await used(query, admin, "new", stores);
      expect(answers.rows.map(({ parts }) => parts)).toEqual([
        [{ minutes: 15, closer: "productive", closer_by: "That device" }],
        [{ minutes: 10, wider: "neutral", wider_by: "Head Office" }],
        [{ minutes: 5, wider: "unproductive", by_company: true }],
      ]);
      // youtube.com is a website of that kind, so an answer for the whole kind would go over it.
      expect(answers.kinds).toEqual([{ name: "Video and music", verdict: null }]);
      await say(query, admin, "company", "Video and music", "neutral", "today", "category");
      expect((await used(query, admin, "new", stores)).kinds).toEqual([
        { name: "Video and music", verdict: "neutral" },
      ]);
      expect((await used(query, admin, "company")).kinds).toEqual([]);
    });
  });

  it("of a saved one leaves out what it says itself, and follows the picks that are being changed", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      await worked(query, a);
      const profile = await create(query, admin, "Stores", [include("area", a.areas.stores)], {
        "Stock Keeper": "productive",
      });
      const answers = await used(query, admin, profile);
      expect(answers.rows.map(({ name, parts }) => [name, parts])).toEqual([
        ["Stock Keeper", [{ minutes: 15 }]],
        ["WhatsApp.Root", [{ minutes: 10 }]],
        ["m.youtube.com", [{ minutes: 5 }]],
      ]);
      expect(await namesIn(query, admin, profile, [include("person", employee.id)])).toEqual(["Tally", "youtube.com"]);
      expect(await namesIn(query, admin, profile, [include("all"), exclude("person", employee.id)])).toEqual([
        "Stock Keeper",
        "WhatsApp.Root",
        "m.youtube.com",
      ]);
    });
  });

  it("is told only about those whom the reader sees, and only what is a list of theirs has a name", async () => {
    await withTwo(async (query, a, b) => {
      const { admin, manager, employee, outsider } = a.people;
      const mine = await create(query, admin, "Mine", [include("area", a.areas.stores)]);
      const theirs = await create(query, b.people.admin, "Theirs");
      const far = await create(query, admin, "Far", [include("area", a.areas.sales), include("person", outsider.id)]);
      for (const call of ["profile_used('new', '[]')", `profile_used('${mine}', '[]')`, "profiles_set_up('[]')"]) {
        expect(await refused(query, manager, `public.${call}`), call).toBe("forbidden");
        expect(await refused(query, employee, `public.${call}`), call).toBe("forbidden");
      }
      expect(await refused(query, employee, "public.profile_used('company')")).toBe("forbidden");
      expect(await refused(query, admin, "public.profile_used($1)", [theirs])).toBe("not_found");
      expect(await refused(query, admin, "public.profile_used('x')")).toBe("not_found");
      expect(await refused(query, admin, "public.profile_used(null)")).toBe("invalid: which");
      expect(
        await refused(query, admin, "public.profile_used('new', $1)", [
          JSON.stringify([include("device", b.devices.stores)]),
        ]),
      ).toBe("invalid: scope");
      expect(await refused(query, admin, setUpCall, [JSON.stringify([{ which: theirs, typed: {} }]), "today"])).toBe(
        "not_found",
      );
      expect(await refused(query, admin, "public.profile_decides(null, null, 'Tally', $1)", [b.areas.stores])).toBe(
        "not_found",
      );
      expect(await refused(query, admin, "public.profile_decides(null, null, 'Tally', null, $1)", [b.teams.desk])).toBe(
        "not_found",
      );

      // Someone with a part of the company reads the used apps of that part.
      await worked(query, a);
      await inScope(query, a, manager, a.areas.sales);
      expect(await refused(query, manager, "public.profile_used($1)", [mine])).toBe("not_found");
      for (const which of [far, "company"])
        expect(await namesIn(query, manager, which), which).toEqual(["Tally", "youtube.com"]);
      const line = (await page(query, manager)).places;
      expect(line.filter(({ kind }) => kind === "area")).toEqual([]);
    });
  });
});

describe("which list decides", () => {
  it("can be asked for an area, a team or everywhere", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      await say(query, admin, "company", "youtube.com", "unproductive");
      await create(query, admin, "Stores", [include("area", a.areas.stores)], { "youtube.com": "neutral" });
      await create(query, admin, "Desk", [include("team", a.teams.desk)], { "youtube.com": "productive" });
      const says = async (area: string | null, team: string | null, everyone = false) => {
        const { verdict, chain } = await asked<{ verdict: string; chain: Row[] }>(
          query,
          admin,
          "public.profile_decides(null, null, 'https://youtube.com/x', $1, $2, $3)",
          [area, team, everyone],
        );
        return [verdict, chain.find(({ decides }) => decides)?.list];
      };
      expect(await says(a.areas.stores, null)).toEqual(["neutral", "Stores"]);
      expect(await says(null, a.teams.desk)).toEqual(["productive", "Desk"]);
      expect(await says(null, null, true)).toEqual(["unproductive", null]);
      expect(await refused(query, admin, "public.profile_decides(null, null, 'youtube.com')")).toBe("invalid: who");
    });
  });
});

describe("saving", () => {
  it("makes and changes several at once, and nothing at all when one of them can't be saved", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const made = await setUp(query, admin, [
        {
          which: "new",
          typed: {
            name: "Stores",
            scope: [include("area", a.areas.stores)],
            changes: [{ name: "Tally", verdict: "productive" }],
          },
        },
        { which: "company", typed: { changes: [{ kind: "category", name: "Games", verdict: "unproductive" }] } },
      ]);
      expect(made).toMatchObject({
        recounted: true,
        lists: [
          { name: "Stores", saved: 1, rule: null },
          { id: null, saved: 1, rule: null },
        ],
      });
      const stores = made.lists[0]!.id!;
      expect(await marksOf(query, admin, stores)).toEqual({ "app Tally": "productive" });
      const jobs = [
        { which: stores, typed: { changes: [{ name: "Tally", verdict: "neutral" }] } },
        { which: "new", typed: { name: "stores" } },
      ];
      await query("savepoint before");
      expect(await refused(query, admin, setUpCall, [JSON.stringify(jobs), "today"])).toBe("duplicate: name");
      expect(await marksOf(query, admin, stores)).toEqual({ "app Tally": "productive" });
      expect(await marksOf(query, admin, "company")).toEqual({ "category Games": "unproductive" });
      expect(await refused(query, admin, "public.profiles_set_up('{}')")).toBe("invalid: jobs");
    });
  });

  it("takes what is picked now off the profile that had it, which stays with everything in it", async () => {
    await withDevices(async (query, a) => {
      const { admin, employee } = a.people;
      const old = await create(
        query,
        admin,
        "Old",
        [include("area", a.areas.stores), include("team", a.teams.desk), exclude("person", employee.id)],
        {
          Tally: "productive",
        },
      );
      const twice = await create(query, admin, "Twice", [include("team", a.teams.desk)]);
      // Without being asked to, nothing moves.
      await setUp(query, admin, [
        { which: twice, typed: { scope: [include("team", a.teams.desk), include("person", employee.id)] } },
      ]);
      expect(await picksOf(query, admin, old)).toHaveLength(3);
      const made = await setUp(query, admin, [
        {
          which: "new",
          moves: true,
          typed: { name: "Counter", scope: [include("area", a.areas.stores), exclude("team", a.teams.desk)] },
        },
      ]);
      expect(await picksOf(query, admin, old)).toEqual([
        ["include", "team", a.teams.desk],
        ["exclude", "person", employee.id],
      ]);
      expect(await picksOf(query, admin, made.lists[0]!.id!)).toHaveLength(2);
      // Both had the team before, and only what is new here moves.
      await setUp(query, admin, [
        {
          which: twice,
          moves: true,
          typed: { scope: [include("team", a.teams.desk), include("area", a.areas.stores)] },
        },
      ]);
      expect(await picksOf(query, admin, old)).toHaveLength(2);
      expect(await picksOf(query, admin, made.lists[0]!.id!)).toEqual([["exclude", "team", a.teams.desk]]);
      expect(await marksOf(query, admin, old)).toEqual({ "app Tally": "productive" });
      const trail = await query(
        "select detail from public.audit_log where entity_id = $1 and action = 'Productivity profile changed'",
        [a.id],
      );
      expect(trail.map(({ detail }) => detail)).toContain("Counter profile");
    });
  });

  it("can make the rule for what is unproductive there, which the profile then names", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const scope = [include("area", a.areas.stores)];
      // The rule that is there already took a number without asking for it.
      await query("select app.next_number($1, 'rule')", [a.id]);
      const made = await setUp(query, admin, [
        {
          which: "new",
          typed: { name: "Stores", scope, changes: [{ name: "youtube.com", verdict: "unproductive" }] },
          rule: { name: "Stores: block", minutes: 0, actions: { block: true, trial: true } },
        },
        { which: "company", rule: { name: "Everywhere", minutes: 10, actions: { push_users: [admin.id] } } },
      ]);
      expect(made.lists.map(({ rule }) => rule)).toEqual([
        expect.stringMatching(/^RL-/),
        expect.stringMatching(/^RL-/),
      ]);
      const rules = await query(
        "select name, type, trigger, actions, valid_mode from public.rules where entity_id = $1 and name in ('Stores: block', 'Everywhere') order by name desc",
        [a.id],
      );
      expect(rules).toEqual([
        {
          ...{ name: "Stores: block", type: "profile", valid_mode: "always", actions: { block: true, trial: true } },
          trigger: { profile: "own", part: "unproductive", minutes: 0 },
        },
        {
          ...{ name: "Everywhere", type: "profile", valid_mode: "always", actions: { push_users: [admin.id] } },
          trigger: { profile: "company", part: "unproductive", minutes: 10 },
        },
      ]);
      const named = async (which: string) =>
        (await asked<{ rules: { name: string }[] }>(query, admin, "public.profile_read($1)", [which])).rules.map(
          ({ name }) => name,
        );
      expect(await named(made.lists[0]!.id!)).toEqual(["Stores: block"]);
      expect(await named("company")).toEqual(["Everywhere"]);
      const other = await create(query, admin, "Desk", [include("team", a.teams.desk)]);
      expect(await named(other)).toEqual([]);
      // Whoever may not make rules saves nothing with one.
      await query("delete from public.role_permissions where entity_id = $1 and permission = 'rules.manage'", [a.id]);
      const jobs = [
        { which: other, typed: { name: "Other name" }, rule: { name: "No", minutes: 0, actions: { warn: true } } },
      ];
      expect(await refused(query, admin, setUpCall, [JSON.stringify(jobs), "today"])).toBe("forbidden");
      expect((await read(query, admin, other))!.name).toBe("Desk");
    });
  });

  it("gives the page what can be picked and what the other profiles have", async () => {
    await withDevices(async (query, a) => {
      const { admin } = a.people;
      const one = await create(query, admin, "Stores", [include("area", a.areas.stores)]);
      const two = await create(query, admin, "Desk", [include("team", a.teams.desk)]);
      type Read = { places: Page["places"]; others: { id: string; name: string; scope: Row[] }[] };
      const said = await asked<Read>(query, admin, "public.profile_read($1)", [one]);
      expect(said.places).toContainEqual({
        kind: "area",
        id: a.areas.stores,
        name: "Stores",
        location: "Head",
        devices: 1,
        people: 0,
      });
      expect(said.others).toMatchObject([
        { id: two, name: "Desk", scope: [{ kind: "team", target_id: a.teams.desk }] },
      ]);
      const fresh = await asked<Read>(query, admin, "public.profile_read('new')");
      expect(fresh.others.map(({ name }) => name)).toEqual(["Desk", "Stores"]);
      const rows = await as(query, admin.signIn, () => query("select 1 from public.productivity_profiles"));
      expect(rows).toHaveLength(2);
    });
  });
});
