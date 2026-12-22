import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, asServer, createPool, refusal, trial, type Query, type Row } from "./client";
import { createCustomer, createTwoCustomers, keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const orgA = "7302948156";
const withCustomer = (work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => work(query, await createCustomer(query, "Customer A", orgA)));

// Everything happens yesterday, in India, where the made-up customer's locations are.
const yesterday = new Date(Date.now() + 5.5 * 3_600_000 - 86_400_000).toISOString().slice(0, 10);
const at = (time: string, day = yesterday) => new Date(`${day}T${time}+05:30`);
const dayBefore = (days: number) => new Date(Date.parse(yesterday) - days * 86_400_000).toISOString().slice(0, 10);

type Minute = { at: string; account: string; state: string; keys?: number; clicks?: number; mouse?: boolean };
/** Minutes in a row from a time on. "k" is typing, "m" is the mouse, "." is no input, "p" is private, "l" is locked. */
const minutes = (from: string, marks: string, account = "someone", day = yesterday): Minute[] =>
  [...marks].map((mark, n) => ({
    at: new Date(at(from, day).getTime() + n * 60_000).toISOString(),
    account: printOf(account),
    state: mark === "p" ? "private" : mark === "l" ? "locked" : "active",
    keys: mark === "k" ? 40 : 0,
    clicks: mark === "m" ? 3 : 0,
    mouse: mark === "m",
  }));
const piece = (from: string, to: string, app: string, more: Row = {}) => ({
  id: randomUUID(),
  account: printOf("someone"),
  from: at(from).toISOString(),
  to: at(to).toISOString(),
  app,
  ...more,
});

type Sent = { minutes?: unknown[]; apps?: unknown[] };
const uploadCall = `select public.device_upload_batch(device_key => $1, batch_id => $2, events => '[]', minutes => $3,
  apps => $4) as reply`;
const uploadValues = (pc: string, sent: Sent) => [
  keyOf(orgA, pc),
  randomUUID(),
  JSON.stringify(sent.minutes ?? []),
  JSON.stringify(sent.apps ?? []),
];
const upload = (query: Query, pc: string, sent: Sent) =>
  as(query, null, async () => {
    const [row] = await query<{ reply: { refused: string[]; refused_minutes: string[] } }>(
      uploadCall,
      uploadValues(pc, sent),
    );
    return row!.reply;
  });
/** A Windows account that has signed in on a PC, matched to a person or not. */
const account = async (query: Query, a: Customer, pc: string, name: string, person?: Person, isWork = false) => {
  await query(
    "insert into public.pc_accounts (entity_id, pc_id, name, fingerprint, person_id, is_work_account) values ($1, $2, $3, $4, $5, $6)",
    [a.id, pc, name, printOf(name), person?.id ?? null, isWork],
  );
  await query("update public.pc_assignments set starts_at = now() - interval '30 days' where pc_id = $1", [pc]);
};

const theirPcs = (query: Query, person: Person) =>
  as(query, person.signIn, async () => (await query<{ id: string }>("select id from public.pcs")).map((row) => row.id));

/** The marks of a PC's minutes on a day, in order: "i" is idle, "a" is active. */
const kept = async (query: Query, pc: string, day = yesterday) =>
  (
    await query<{ state: string }>(
      "select state from public.activity_minutes where pc_id = $1 and minute_at >= $2 and minute_at < $3 order by minute_at",
      [pc, at("00:00", day), new Date(at("00:00", day).getTime() + 86_400_000)],
    )
  )
    .map((row) => row.state[0])
    .join("");

const runJobs = (query: Query) =>
  asServer(query, async () => (await query<{ failing: Row[] }>("select public.jobs_run() as failing"))[0]!.failing);
/** Works out the days that the uploads touched and gives one person's or PC's figures. */
const summary = async (query: Query, whose: string, day = yesterday) => {
  await query("select app.job_summaries()");
  const [row] = await query("select * from public.daily_summaries where coalesce(person_id, pc_id) = $1 and day = $2", [
    whose,
    day,
  ]);
  return row;
};

describe("idle time", () => {
  it("5 minutes without input are idle from the start of the gap; 4 are not", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("10:00", "kk....km.....m") });
      expect(await kept(query, a.pcs.employee)).toBe("aaaaaaaaiiiiia");
      expect(await summary(query, a.people.employee.id)).toMatchObject({ worked_min: 9, idle_min: 5 });
    });
  });

  it("a gap that began in an earlier upload counts from its start, also when the earlier part arrives last", async () => {
    await withCustomer(async (query, a) => {
      const gap = minutes("10:00", "k.....k");
      await upload(query, "employee", { minutes: gap.slice(0, 4) });
      expect(await kept(query, a.pcs.employee)).toBe("aaaa");
      await upload(query, "employee", { minutes: gap.slice(4) });
      expect(await kept(query, a.pcs.employee)).toBe("aiiiiia");
      await upload(query, "stores", { minutes: gap.slice(4) });
      await upload(query, "stores", { minutes: gap.slice(0, 4) });
      expect(await kept(query, a.pcs.stores)).toBe("aiiiiia");
    });
  });

  it("a missing minute, a locked screen or private time ends a gap", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("10:00", "k...l...p...") });
      await upload(query, "employee", { minutes: minutes("10:13", "...k") });
      expect(await kept(query, a.pcs.employee)).toBe("aaaalaaapaaaaaaa");
    });
  });

  it("follows the company's own limit", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.entities set idle_after_minutes = 2 where id = $1", [a.id]);
      await upload(query, "employee", { minutes: minutes("10:00", "k..k.k") });
      expect(await kept(query, a.pcs.employee)).toBe("aiiaaa");
    });
  });
});

describe("a minute", () => {
  it("sent twice is kept once, as it was the first time", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("10:00", "kk") });
      expect(await upload(query, "employee", { minutes: minutes("10:00", "ll") })).toEqual({
        refused: [],
        refused_minutes: [],
      });
      expect(await kept(query, a.pcs.employee)).toBe("aa");
    });
  });

  it("in private or with the screen locked holds no counts, whatever the program sends", async () => {
    await withCustomer(async (query, a) => {
      const loud = minutes("10:00", "pl").map((minute) => ({ ...minute, keys: 50, clicks: 9, mouse: true }));
      await upload(query, "employee", { minutes: loud });
      expect(await summary(query, a.people.employee.id)).toMatchObject({
        private_min: 1,
        worked_min: 0,
        idle_min: 0,
        keys: 0,
        clicks: 0,
        mouse_min: 0,
        first_at: null,
      });
    });
  });

  it("in the future, over 10 days old, or that can't be read is refused, and the rest are kept", async () => {
    await withCustomer(async (query, a) => {
      const [good] = minutes("10:00", "k");
      const wrong = [
        { ...good!, at: new Date(Date.now() + 120_000).toISOString() },
        { ...good!, at: new Date(Date.now() - 11 * 86_400_000).toISOString() },
        { ...good!, at: "yesterday-ish" },
        { ...good!, at: at("10:05").toISOString(), state: "idle" },
      ];
      const reply = await upload(query, "employee", { minutes: [good, ...wrong] });
      expect(reply.refused_minutes.sort()).toEqual(wrong.map((minute) => minute.at).sort());
      expect(await kept(query, a.pcs.employee)).toBe("a");
    });
  });

  it("can't bring a count that nobody types", async () => {
    await withCustomer(async (query, a) => {
      const [minute] = minutes("10:00", "k");
      await upload(query, "employee", { minutes: [{ ...minute, keys: 2_000_000_000, clicks: -5 }] });
      expect(await summary(query, a.people.employee.id)).toMatchObject({ keys: 5000, clicks: 0 });
    });
  });
});

describe("who gets the credit", () => {
  it("the person who had the PC at that moment, also when the data arrives after it changed hands", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.pcs set person_id = $2, area_id = $3 where id = $1", [
        a.pcs.employee,
        a.people.lead.id,
        a.areas.sales,
      ]);
      await query("update public.pc_assignments set ends_at = $2 where pc_id = $1 and ends_at is not null", [
        a.pcs.employee,
        at("12:00"),
      ]);
      await query("update public.pc_assignments set starts_at = $2 where pc_id = $1 and ends_at is null", [
        a.pcs.employee,
        at("12:00"),
      ]);
      await upload(query, "employee", { minutes: minutes("11:58", "kkkkk") });
      expect(await summary(query, a.people.employee.id)).toMatchObject({ worked_min: 2 });
      expect(await summary(query, a.people.lead.id)).toMatchObject({ worked_min: 3 });
    });
  });

  it("on a Shared PC the PC itself; on a Multi-user PC the account's person, or the PC while it is unmatched", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "stores", { minutes: minutes("09:00", "kk") });
      expect(await summary(query, a.pcs.stores)).toMatchObject({ person_id: null, worked_min: 2 });
      await query("update public.pcs set pc_use = 'multi_user' where id = $1", [a.pcs.stores]);
      await query("delete from public.pc_assignments where pc_id = $1 and ends_at is not null", [a.pcs.stores]);
      await account(query, a, a.pcs.stores, "one", a.people.employee);
      await upload(query, "stores", {
        minutes: [...minutes("10:00", "kkk", "one"), ...minutes("10:05", "k", "stranger")],
      });
      expect(await summary(query, a.people.employee.id)).toMatchObject({ worked_min: 3 });
      expect(await summary(query, a.pcs.stores)).toMatchObject({ worked_min: 3 });
    });
  });

  it("nobody for a person who isn't monitored, a private account on an employee's own PC, or a PC not set up", async () => {
    await withCustomer(async (query, a) => {
      const sent = { minutes: minutes("10:00", "k"), apps: [piece("10:00", "10:01", "Notepad")] };
      const refusedAll = { refused: [sent.apps[0]!.id], refused_minutes: [sent.minutes[0]!.at] };
      expect(await upload(query, "unassigned", sent)).toEqual(refusedAll);
      await query("update public.users set is_monitored = false where id = $1", [a.people.employee.id]);
      expect(await upload(query, "employee", sent)).toEqual(refusedAll);
      await query("update public.users set is_monitored = true where id = $1", [a.people.employee.id]);
      await query("update public.pcs set ownership = 'employee' where id = $1", [a.pcs.employee]);
      await query("delete from public.pc_assignments where pc_id = $1 and ends_at is not null", [a.pcs.employee]);
      await account(query, a, a.pcs.employee, "work", undefined, true);
      expect(await upload(query, "employee", sent)).toEqual(refusedAll);
      expect(await upload(query, "employee", { minutes: minutes("10:00", "k", "work") })).toEqual({
        refused: [],
        refused_minutes: [],
      });
      expect(await summary(query, a.people.employee.id)).toMatchObject({ worked_min: 1 });
    });
  });
});

describe("a day's figures", () => {
  it("someone on two PCs at once counts once, on the PC with more input", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.pcs set pc_use = 'multi_user' where id = $1", [a.pcs.stores]);
      await query("delete from public.pc_assignments where pc_id = $1 and ends_at is not null", [a.pcs.stores]);
      await account(query, a, a.pcs.stores, "one", a.people.employee);
      await upload(query, "employee", {
        minutes: minutes("10:00", "k.k"),
        apps: [piece("10:00", "10:03", "Tally")],
      });
      await upload(query, "stores", {
        minutes: minutes("10:00", ".kl", "one"),
        apps: [piece("10:00", "10:03", "Solitaire", { account: printOf("one") })],
      });
      const [group] = await query<{ id: string }>(
        "insert into public.productivity_groups (entity_id, verdict) values ($1, 'unproductive') returning id",
        [a.id],
      );
      await query(
        "insert into public.productivity_items (entity_id, group_id, kind, name) values ($1, $2, 'app', 'Solitaire')",
        [a.id, group!.id],
      );
      expect(await summary(query, a.people.employee.id)).toMatchObject({
        worked_min: 3,
        keys: 120,
        productive_min: 2,
        unproductive_min: 1,
      });
    });
  });

  it("holds attendance, typing minutes of at least 10 presses, clicks and mouse minutes", async () => {
    await withCustomer(async (query, a) => {
      const sent = minutes("10:00", "k.mlk");
      sent[1]!.keys = 9;
      await upload(query, "employee", { minutes: sent });
      expect(await summary(query, a.people.employee.id)).toMatchObject({
        first_at: at("10:00"),
        last_at: at("10:05"),
        worked_min: 4,
        keys: 89,
        typing_keys: 80,
        typing_min: 2,
        clicks: 3,
        mouse_min: 1,
        state: "complete",
      });
    });
  });

  it("run from midnight to midnight where the person works, and today is only part of a day", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("23:58", "kkkk", "someone", dayBefore(1)) });
      expect(await summary(query, a.people.employee.id, dayBefore(1))).toMatchObject({ worked_min: 2 });
      expect(await summary(query, a.people.employee.id)).toMatchObject({ worked_min: 2, first_at: at("00:00") });
      const now = [{ ...minutes("10:00", "k")[0]!, at: new Date(Date.now() - 1000).toISOString() }];
      await upload(query, "employee", { minutes: now });
      const today = new Date(Date.now() - 1000 + 5.5 * 3_600_000).toISOString().slice(0, 10);
      expect(await summary(query, a.people.employee.id, today)).toMatchObject({ worked_min: 1, state: "partial" });
    });
  });

  it("worked out again gives the same, and a late upload changes them", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("10:00", "kk") });
      const first = await summary(query, a.people.employee.id);
      await query("select app.sum_day($1, $2, null, $3)", [a.id, a.people.employee.id, yesterday]);
      expect(await summary(query, a.people.employee.id)).toEqual({ ...first, id: expect.any(String) as string });
      await upload(query, "employee", { minutes: minutes("11:00", "k") });
      expect(await summary(query, a.people.employee.id)).toMatchObject({ worked_min: 3 });
    });
  });
});

describe("apps and websites", () => {
  const usage = (query: Query, pc: string) =>
    query(
      `select app_name, window_title, site_host, site_address, is_private_window from public.app_usage
       where pc_id = $1 and started_at > now() - interval '3 days' order by started_at`,
      [pc],
    );

  it("a private window keeps its app and its website, never its title", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", {
        apps: [
          piece("10:00", "10:05", "Google Chrome", {
            title: "Something personal",
            address: "https://news.example/today",
            privateWindow: true,
          }),
          piece("10:05", "10:06", "Google Chrome", { title: "Something else", privateWindow: true }),
        ],
      });
      const chrome = { app_name: "Google Chrome", window_title: null, is_private_window: true };
      expect(await usage(query, a.pcs.employee)).toEqual([
        { ...chrome, site_host: "news.example", site_address: "https://news.example/today" },
        { ...chrome, site_host: null, site_address: null },
      ]);
    });
  });

  it.each([
    ["https://user:secret@Shop.Example:8443/cart?x=1", "shop.example", "https://Shop.Example:8443/cart?x=1"],
    ["mail.example/inbox", "mail.example", "mail.example/inbox"],
    ["https://shop.example/a@b", "shop.example", "https://shop.example/a@b"],
    ["file:///C:/Users/me/salary.pdf", null, null],
    ["chrome://settings/passwords", null, null],
    ["how to ask for a rise", null, null],
    ["C:\\Users\\me", null, null],
    ["", null, null],
  ])("the address %j is kept as the site %j", async (address, site, stored) => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", { apps: [piece("10:00", "10:05", "Edge", { address })] });
      expect(await usage(query, a.pcs.employee)).toMatchObject([{ site_host: site, site_address: stored }]);
    });
  });

  it("a piece that is over an hour, ends before it starts, or has no app is refused; a repeat is kept once", async () => {
    await withCustomer(async (query, a) => {
      const wrong = [
        piece("10:00", "11:01", "Tally"),
        piece("10:00", "10:00", "Tally"),
        piece("10:00", "10:05", " "),
        piece("10:00", "10:05", "Tally", { to: "later" }),
      ];
      const good = piece("10:00", "11:00", "Tally");
      const reply = await upload(query, "employee", { apps: [good, ...wrong] });
      expect(reply.refused.sort()).toEqual(wrong.map((one) => one.id).sort());
      await upload(query, "employee", { apps: [good] });
      expect(await usage(query, a.pcs.employee)).toHaveLength(1);
    });
  });
});

describe("productive, neutral or unproductive", () => {
  const list = async (query: Query, a: Customer, verdict: string, items: [string, string][], team?: string) => {
    const [group] = await query<{ id: string }>(
      `insert into public.productivity_groups (entity_id, verdict, team_id) values ($1, $2, $3)
       on conflict (entity_id, team_id, verdict) do update set verdict = excluded.verdict returning id`,
      [a.id, verdict, team ?? null],
    );
    for (const [kind, name] of items)
      await query("insert into public.productivity_items (entity_id, group_id, kind, name) values ($1, $2, $3, $4)", [
        a.id,
        group!.id,
        kind,
        name,
      ]);
  };
  const verdict = async (query: Query, a: Customer, person: Person | null, app: string, site: string | null) =>
    (await query("select app.verdict_of($1, $2, $3, $4) as v", [a.id, person?.id ?? null, app, site]))[0]!.v;

  it("a website is judged by its own address, the closest match wins, and an app on no list is neutral", async () => {
    await withCustomer(async (query, a) => {
      await list(query, a, "productive", [
        ["app", "Google Chrome"],
        ["site", "docs.portal.example"],
      ]);
      await list(query, a, "unproductive", [["site", "portal.example"]]);
      const judge = (app: string, site: string | null) => verdict(query, a, a.people.employee, app, site);
      expect(await judge("google chrome", null)).toBe("productive");
      expect(await judge("Google Chrome", "other.example")).toBe("neutral");
      expect(await judge("Google Chrome", "www.portal.example")).toBe("unproductive");
      expect(await judge("Google Chrome", "docs.portal.example")).toBe("productive");
      expect(await judge("Google Chrome", "notportal.example")).toBe("neutral");
      expect(await judge("Paint", null)).toBe("neutral");
      await list(query, a, "unproductive", [["site", "games.docs.portal.example"]]);
      expect(await judge("Google Chrome", "games.docs.portal.example")).toBe("unproductive");
    });
  });

  it("a team's list beats the company's, and the more allowing one wins when teams disagree", async () => {
    await withCustomer(async (query, a) => {
      await list(query, a, "unproductive", [["app", "Photoshop"]]);
      const judge = () => verdict(query, a, a.people.employee, "Photoshop", null);
      expect(await judge()).toBe("unproductive");
      await list(query, a, "neutral", [["app", "Photoshop"]], a.teams.desk);
      expect(await judge()).toBe("neutral");
      await query("insert into public.team_members (entity_id, team_id, user_id) values ($1, $2, $3)", [
        a.id,
        a.teams.sales,
        a.people.employee.id,
      ]);
      await list(query, a, "productive", [["app", "Photoshop"]], a.teams.sales);
      expect(await judge()).toBe("productive");
      expect(await verdict(query, a, null, "Photoshop", null)).toBe("unproductive"); // A Shared PC has no team.
      await list(query, a, "productive", [["app", "Paint"]]);
      await list(query, a, "unproductive", [["app", "Paint"]], a.teams.desk);
      expect(await verdict(query, a, a.people.employee, "Paint", null)).toBe("unproductive");
    });
  });

  it("each worked minute goes to what was in front longest, and idle minutes to none", async () => {
    await withCustomer(async (query, a) => {
      await list(query, a, "unproductive", [["app", "Solitaire"]]);
      await upload(query, "employee", {
        minutes: minutes("10:00", "kkkk.....k"),
        apps: [
          piece("10:00", "10:01:20", "Tally"),
          piece("10:01:20", "10:02:50", "Solitaire"),
          piece("10:02:50", "10:10", "Tally"),
        ],
      });
      expect(await summary(query, a.people.employee.id)).toMatchObject({
        worked_min: 5,
        idle_min: 5,
        productive_min: 3,
        unproductive_min: 2,
        neutral_min: 0,
      });
    });
  });
});

describe("a day that changed later", () => {
  it("idle time that reaches back over midnight corrects the day before too", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("23:56", "....", "someone", dayBefore(1)) });
      expect(await summary(query, a.people.employee.id, dayBefore(1))).toMatchObject({ worked_min: 4, idle_min: 0 });
      await upload(query, "employee", { minutes: minutes("00:00", "..k") });
      expect(await summary(query, a.people.employee.id, dayBefore(1))).toMatchObject({ worked_min: 0, idle_min: 4 });
      expect(await summary(query, a.people.employee.id)).toMatchObject({ worked_min: 1, idle_min: 2 });
    });
  });

  it("a day off isn't called offline any more once the PC is in contact again", async () => {
    await withCustomer(async (query, a) => {
      await query("update public.pcs set last_seen_at = $2 where id = $1", [a.pcs.employee, at("18:00", dayBefore(1))]);
      await query("select app.job_day_close()");
      expect(await summary(query, a.people.employee.id)).toMatchObject({ state: "no_data" });
      await as(query, null, () =>
        query("select public.device_check_in($1, 0, '0.2.0', now())", [keyOf(orgA, "employee")]),
      );
      expect(await summary(query, a.people.employee.id)).toBeUndefined();
    });
  });
});

describe("a day with nothing", () => {
  const offline = (query: Query, pc: string) =>
    query("update public.pcs set last_seen_at = $2 where id = $1", [pc, at("08:00", dayBefore(2))]);

  it("says there is no data when the PC was offline, and nothing at all when the PC reported since", async () => {
    await withCustomer(async (query, a) => {
      await offline(query, a.pcs.employee);
      await query("update public.pcs set last_seen_at = now() where id = $1", [a.pcs.stores]);
      await query("select app.job_day_close()");
      expect(await summary(query, a.people.employee.id)).toMatchObject({ state: "no_data", worked_min: 0 });
      expect(await summary(query, a.pcs.stores)).toBeUndefined();
      expect(await summary(query, a.people.outsider.id)).toBeUndefined(); // Has no PC.
      await upload(query, "employee", { minutes: minutes("10:00", "k") });
      expect(await summary(query, a.people.employee.id)).toMatchObject({ state: "complete", worked_min: 1 });
    });
  });

  it("on a Multi-user PC it is said of its people, never of the PC", async () => {
    await withCustomer(async (query, a) => {
      await offline(query, a.pcs.stores);
      await query("update public.pcs set pc_use = 'multi_user' where id = $1", [a.pcs.stores]);
      await query("delete from public.pc_assignments where pc_id = $1 and pc_use = 'shared'", [a.pcs.stores]);
      await account(query, a, a.pcs.stores, "outsider", a.people.outsider);
      await query("select app.job_day_close()");
      expect(await summary(query, a.people.outsider.id)).toMatchObject({ state: "no_data" });
      expect(await summary(query, a.pcs.stores)).toBeUndefined();
    });
  });

  it("each location's day is closed once", async () => {
    await withCustomer(async (query, a) => {
      await offline(query, a.pcs.employee);
      const waiting = () => query("select from app.days_to_sum where entity_id = $1", [a.id]);
      await query("select app.job_day_close()");
      expect(await waiting()).toHaveLength(2);
      await query("delete from app.days_to_sum");
      await query("select app.job_day_close()");
      expect(await waiting()).toHaveLength(0);
      // The scheduler was down for two days.
      await query("update app.closed_days set day = day - 2");
      await query("select app.job_day_close()");
      expect(await waiting()).toHaveLength(4);
    });
  });
});

describe("who sees the activity", () => {
  it("those with the right, for the people and PCs they see, and an Employee nothing", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "employee", { minutes: minutes("10:00", "k"), apps: [piece("10:00", "10:01", "Tally")] });
      await upload(query, "stores", { minutes: minutes("10:00", "k"), apps: [piece("10:00", "10:01", "Tally")] });
      await query("select app.job_summaries()");
      const seen = (person: Person, table: string) =>
        as(query, person.signIn, async () =>
          (
            await query<{ whose: string }>(`select distinct coalesce(person_id, pc_id) as whose from public.${table}`)
          ).map((row) => row.whose),
        );
      for (const table of ["activity_minutes", "app_usage", "daily_summaries"]) {
        expect((await seen(a.people.admin, table)).sort()).toEqual([a.people.employee.id, a.pcs.stores].sort());
        expect(await seen(a.people.manager, table)).toEqual([a.people.employee.id]);
        for (const nobody of [a.people.employee, a.people.auditor]) expect(await seen(nobody, table)).toEqual([]);
      }
    });
  });

  it("what belongs to nobody follows the Area where it happened, not what became of the PC", async () => {
    await withCustomer(async (query, a) => {
      await upload(query, "stores", {
        minutes: minutes("10:00", "k"),
        apps: [piece("10:00", "10:01", "Tally", { title: "Before" })],
      });
      await query("select app.job_summaries()");
      await query("update public.pcs set pc_use = 'personal', person_id = $2 where id = $1", [
        a.pcs.stores,
        a.people.lead.id,
      ]);
      const seen = async () => {
        const counts = [];
        for (const table of ["activity_minutes", "app_usage", "daily_summaries"])
          counts.push(
            (
              await as(query, a.people.manager.signIn, () =>
                query(`select from public.${table} where pc_id = $1`, [a.pcs.stores]),
              )
            ).length,
          );
        return counts;
      };
      expect(await theirPcs(query, a.people.manager)).toContain(a.pcs.stores);
      expect(await seen()).toEqual([0, 0, 0]);
      await query(
        "insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id) values ($1, $2, 'include', 'area', $3)",
        [a.id, a.managerScope, a.areas.stores],
      );
      expect(await seen()).toEqual([1, 1, 1]);
    });
  });

  it("nobody reaches the monthly tables behind the rules", async () => {
    await withCustomer(async (query, a) => {
      const month = new Date().toISOString().slice(0, 7).replace("-", "_");
      for (const table of ["activity_minutes", "app_usage"])
        for (const work of [
          (sql: string) => as(query, a.people.owner.signIn, () => refusal(query, sql)),
          (sql: string) => asServer(query, () => refusal(query, sql)),
        ])
          expect(await work(`select from app.${table}_${month}`)).toContain("permission denied");
    });
  });
});

describe("a table full of other people's minutes", () => {
  it("one day is worked out from the index alone", async () => {
    await trial(pool, async (query) => {
      const read = async () => {
        const [row] = await query<{ scanned: string; fetched: string }>(
          `select sum(seq_tup_read) as scanned, sum(coalesce(idx_tup_fetch, 0)) as fetched
           from pg_stat_xact_all_tables where schemaname = 'app' and relname ~ '^(activity_minutes|app_usage)_'`,
        );
        return { scanned: Number(row!.scanned), fetched: Number(row!.fetched) };
      };
      await query("analyze public.activity_minutes, public.app_usage");
      const [lead] = await query<{ customer: string; person: string; pc: string }>(
        `select s.entity_id as customer, s.person_id as person,
           (select p.pc_id from public.daily_summaries p join public.entities e on e.id = p.entity_id and e.is_demo
            where p.pc_id is not null and p.state = 'complete' limit 1) as pc
         from public.daily_summaries s join public.entities e on e.id = s.entity_id and e.is_demo
         where s.day = '2026-12-21' and s.state = 'complete' and s.person_id is not null limit 1`,
      );
      const before = await read();
      await query("select app.sum_day($1, $2, null, '2026-12-21')", [lead!.customer, lead!.person]);
      await query("select app.sum_day($1, null, $2, '2026-12-21')", [lead!.customer, lead!.pc]);
      const after = await read();
      expect(after.scanned - before.scanned).toBe(0);
      expect(after.fetched - before.fetched).toBeGreaterThan(100);
      expect(after.fetched - before.fetched).toBeLessThan(10_000);
    });
  });
});

describe("one upload", () => {
  it("a week's minutes and 1,000 pieces fit the 3 seconds a device's call may take", async () => {
    await withCustomer(async (query, a) => {
      const from = Date.now() - 3 * 86_400_000;
      const time = (n: number) => new Date(from + n * 60_000).toISOString();
      const many = Array.from({ length: 1500 }, (_, n) => ({ ...minutes("10:00", "k")[0]!, at: time(n) }));
      const apps = Array.from({ length: 1000 }, (_, n) => ({
        ...piece("10:00", "10:01", "Tally", { address: `https://site${n % 50}.example/${n}` }),
        from: time(n),
        to: time(n + 1),
      }));
      await query("set local statement_timeout = '2s'");
      expect(await upload(query, "employee", { minutes: many, apps })).toEqual({ refused: [], refused_minutes: [] });
      await query("select app.job_summaries()");
      expect(
        await query("select sum(worked_min)::int as worked from public.daily_summaries where person_id = $1", [
          a.people.employee.id,
        ]),
      ).toEqual([{ worked: 1500 }]);
    });
  });

  it("that is too long or comes too often is refused whole", async () => {
    await withCustomer(async (query) => {
      const attempt = (sent: Sent) => as(query, null, () => refusal(query, uploadCall, uploadValues("employee", sent)));
      expect(await attempt({ minutes: Array(1501).fill(minutes("10:00", "k")[0]) })).toBe("invalid");
      expect(await attempt({ apps: Array(1001).fill(piece("10:00", "10:01", "Tally")) })).toBe("invalid");
      expect(await attempt({ apps: [{ ...piece("10:00", "10:01", "Tally"), id: "7" }] })).toBe("invalid");
      for (let n = 0; n < 120; n++) await upload(query, "employee", {});
      expect(await attempt({})).toBe("limit_reached");
      expect(await upload(query, "stores", {})).toEqual({ refused: [], refused_minutes: [] });
    });
  });

  it("one PC can keep 10,000 pieces a day, so a copied key can't keep the summaries busy", async () => {
    await withCustomer(async (query, a) => {
      await query(
        `insert into public.app_usage (entity_id, pc_id, person_id, location_id, area_id, id, started_at, ended_at, app_name)
         select $1, $2, $3, $4, $5, gen_random_uuid(), $6::timestamptz + n * interval '1 second',
           $6::timestamptz + n * interval '1 second' + interval '1 hour', 'Tally' from generate_series(1, 9999) n`,
        [a.id, a.pcs.employee, a.people.employee.id, a.locations.head, a.areas.stores, at("10:00")],
      );
      await upload(query, "employee", { minutes: minutes("10:00", "k".repeat(240)) });
      const [last, over] = [piece("14:00", "14:01", "Tally"), piece("14:01", "14:02", "Tally")];
      expect((await upload(query, "employee", { apps: [last, over] })).refused).toEqual([over.id]);
      await query("set local statement_timeout = '3s'");
      expect(await summary(query, a.people.employee.id)).toMatchObject({ worked_min: 240 });
    });
  });

  it("the messages of the first program version still work", async () => {
    await withCustomer(async (query) => {
      const reply = await as(query, null, () =>
        query("select public.device_upload_batch($1, $2, '[]') as reply", [keyOf(orgA, "employee"), randomUUID()]),
      );
      expect(reply).toMatchObject([{ reply: { refused: [] } }]);
    });
  });
});

describe("the background jobs", () => {
  it("run for the server only", async () => {
    await trial(pool, async (query) => {
      const { a } = await createTwoCustomers(query);
      for (const signIn of [null, a.people.owner.signIn])
        expect(await as(query, signIn, () => refusal(query, "select public.jobs_run()"))).toContain(
          "permission denied",
        );
      expect(await runJobs(query)).toEqual([]);
    });
  });

  it("a failing one never stops the others, and is reported once, after 3 tries", async () => {
    await withCustomer(async (query, a) => {
      await query(
        "create or replace function app.job_day_close() returns text language plpgsql as $$ begin raise exception 'broken'; end $$",
      );
      await query("update app.jobs set last_done_at = null, failed_times = 0"); // The browser tests may just have run them.
      await upload(query, "employee", { minutes: minutes("10:00", "k") });
      const replies = [];
      for (let n = 0; n < 4; n++) replies.push(await runJobs(query));
      expect(replies).toEqual([[], [], [{ job: "day_close", problem: "P0001" }], []]);
      expect(
        await query("select worked_min from public.daily_summaries where person_id = $1 and day = $2", [
          a.people.employee.id,
          yesterday,
        ]),
      ).toEqual([{ worked_min: 1 }]);
    });
  });

  it("a day that can't be worked out goes to the back of the queue, and the others go on", async () => {
    await withCustomer(async (query, a) => {
      await query("delete from app.days_to_sum");
      await upload(query, "employee", { minutes: minutes("10:00", "k") });
      await upload(query, "stores", { minutes: minutes("10:00", "k") });
      const [works] = await query<{ words: string }>(
        "select pg_get_functiondef('app.zone_of(uuid, uuid)'::regprocedure) as words",
      );
      await query(
        `create or replace function app.zone_of(person uuid, pc uuid) returns text language plpgsql stable as $$
         begin if person = '${a.people.employee.id}' then raise exception 'broken'; end if; return 'Asia/Kolkata'; end $$`,
      );
      const waiting = () =>
        query("select tries, due_at > now() as later from app.days_to_sum where person_id = $1", [
          a.people.employee.id,
        ]);
      expect(await runJobs(query)).toEqual([]);
      expect(await waiting()).toEqual([{ tries: 1, later: true }]);
      expect(await query("select from public.daily_summaries where pc_id = $1", [a.pcs.stores])).toHaveLength(1);
      await query("update app.days_to_sum set due_at = now()");
      expect(await runJobs(query)).toEqual([]);
      await query("update app.days_to_sum set due_at = now()");
      expect(await runJobs(query)).toEqual([{ job: "summaries", problem: "P0001" }]);
      await query(works!.words);
      await query("update app.days_to_sum set due_at = now()");
      expect(await summary(query, a.people.employee.id)).toMatchObject({ worked_min: 1 });
      expect(await waiting()).toEqual([]);
    });
  });

  it("a day that takes too long doesn't stop the scheduler", async () => {
    await withCustomer(async (query) => {
      await upload(query, "employee", { minutes: minutes("10:00", "k") });
      await query(
        `create or replace function app.sum_day(customer uuid, person uuid, pc uuid, day date) returns void
         language plpgsql as $$ begin perform pg_sleep(5); end $$`,
      );
      await query("set local statement_timeout = '500ms'");
      expect(await runJobs(query)).toEqual([]);
      expect(await query("select from app.days_to_sum where tries = 1")).toHaveLength(1);
    });
  });

  it("never wait for an upload, nor an upload for them", async () => {
    await trial(pool, async (jobs) => {
      const [demo] = await jobs<{ customer: string; pc: string; person: string }>(
        `select p.entity_id as customer, p.id as pc, u.id as person from public.pcs p
         join public.entities e on e.id = p.entity_id and e.is_demo
         join public.users u on u.entity_id = e.id and u.user_number = '40128338' where p.number = 'PC-023'`,
      );
      await jobs("insert into app.days_to_sum (entity_id, pc_id, day) values ($1, $2, '2026-12-21')", [
        demo!.customer,
        demo!.pc,
      ]);
      await jobs("select app.job_summaries()"); // It now holds what it has read and written, until it ends.
      await trial(pool, async (program) => {
        await program("set local lock_timeout = '500ms'");
        await program(
          "insert into public.device_keys (entity_id, pc_id, key_hash) values ($1, $2, app.fingerprint('side-by-side'))",
          [demo!.customer, demo!.pc],
        );
        const sent = await as(program, null, () =>
          program<{ reply: Row }>(uploadCall, [
            "side-by-side",
            randomUUID(),
            JSON.stringify(minutes("10:00", "k")),
            "[]",
          ]),
        );
        expect(sent[0]!.reply).toEqual({ refused: [], refused_minutes: [] });
        await jobs("set local lock_timeout = '500ms'");
        await jobs("select app.sum_day($1, null, $2, '2026-12-18')", [demo!.customer, demo!.pc]);
      });
    });
  });

  it("make room for the coming months, so nothing is ever turned away", async () => {
    await trial(pool, async (query) => {
      await query("select app.make_slices('2027-11-01', '2028-02-01')");
      await query("select app.make_slices('2027-11-01', '2028-02-01')"); // Again changes nothing.
      const names = await query("select relname from pg_class where relname ~ '_(2027_1[12]|2028_0[12])$' order by 1");
      expect(names.map((row) => row.relname)).toEqual(
        ["activity_minutes", "app_usage"].flatMap((table) =>
          ["2027_11", "2027_12", "2028_01", "2028_02"].map((month) => `${table}_${month}`),
        ),
      );
    });
  });
});
