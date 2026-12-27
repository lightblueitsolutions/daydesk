import { afterAll, describe, expect, it } from "vitest";
import { createPool, type Query, type Row } from "./client";
import { randomUUID } from "node:crypto";
import {
  account,
  at,
  dayBefore,
  forSeveral,
  minutes,
  piece,
  signedIn,
  upload,
  withDevicesOn,
  yesterday,
} from "./device-data";
import { asked, refused } from "./people-ask";
import { create, exclude, include, put, read } from "./profile-calls";
import { printOf, type Customer } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

/** Yesterday, everyone at their own device. No rule, no alert and no list is there yet. */
const withProfiles = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    for (const table of ["email_recipients", "rule_fires", "alerts", "rules", "productivity_items"])
      await query(`delete from public.${table} where entity_id = $1`, [a.id]);
    await query("delete from public.scope_items where entity_id = $1", [a.id]);
    await query("delete from app.outbox");
    await work(query, a);
  });

type Saved = { id: string; number: string };
/** Made 20 days ago. */
const rule = async (query: Query, a: Customer, trigger: Row, more: Row = {}) => {
  const made = await asked<Saved>(query, a.people.admin, "public.rule_save($1, $2)", [
    null,
    {
      name: "Outside the profile",
      type: "profile",
      trigger: { profile: "own", part: "unproductive", minutes: 5, ...trigger },
      scope: [include("all")],
      valid_mode: "always",
      actions: { shot1: true },
      ...more,
    },
  ]);
  await query(
    "update public.rules set created_at = now() - interval '20 days', active_since = now() - interval '9 days' where id = $1",
    [made.id],
  );
  return made;
};
const fires = (query: Query, a: Customer) =>
  query<{ what: string; at: Date; person: string | null }>(
    `select f.what, f.fired_at as at, u.first_name as person from public.rule_fires f left join public.users u on u.id = f.person_id
     where f.entity_id = $1 order by f.fired_at, f.what`,
    [a.id],
  );
const names = async (query: Query, a: Customer) => (await fires(query, a)).map(({ what }) => what);
const apps = (query: Query, device: string, ...pieces: Row[]) => upload(query, device, { apps: pieces });
/** What stands on the company's list. */
const company = (query: Query, a: Customer, marks: Record<string, string>) =>
  put(query, a.people.admin, "company", {
    changes: Object.entries(marks).map(([name, verdict]) => ({ name, verdict, ...(name === "*" && { kind: "rest" }) })),
  });
/** The same on the shared device, where another account is signed in. */
const atStores = (query: Query, ...pieces: Row[]) =>
  apps(query, "stores", ...pieces.map((one) => ({ ...one, account: printOf("counter") })));
/** A site in a browser. */
const site = (from: string, to: string, address: string) => piece(from, to, "Google Chrome", { address });

describe("a rule about what a profile says", () => {
  it("fires for what is unproductive, once for each stretch, at the minute it says", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive", Tally: "productive" });
      await rule(query, a, {});
      await apps(
        query,
        "employee",
        piece("10:00", "10:20", "Tally"),
        site("10:20", "10:23", "https://www.youtube.com/watch?v=1"),
        site("10:23", "10:30", "https://youtube.com/feed"),
        // Too short.
        site("11:00", "11:04", "https://youtube.com/feed"),
        piece("11:04", "11:30", "Something new"),
      );
      expect(await fires(query, a)).toMatchObject([{ what: "youtube.com", at: at("10:25") }]);
      const [alert] = await query<{ detail: Row }>(
        "select detail from public.alerts where entity_id = $1 and type = 'rule'",
        [a.id],
      );
      expect(alert!.detail).toMatchObject({
        rule_type: "profile",
        what: "youtube.com",
        part: "unproductive",
        whose: "own",
        minutes: 5,
      });
    }));

  it("sums what comes in several parts, and never tells twice of the same stretch", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive" });
      await rule(query, a, {});
      await apps(query, "employee", site("10:00", "10:04", "https://youtube.com/1"));
      expect(await fires(query, a)).toEqual([]);
      await apps(query, "employee", site("10:04", "10:09", "https://youtube.com/1"));
      await apps(query, "employee", site("10:09", "10:40", "https://youtube.com/1"));
      await apps(query, "employee", site("10:40", "11:30", "https://youtube.com/1"));
      expect(await fires(query, a)).toMatchObject([{ at: at("10:05") }]);
      // Parts that come in another order.
      await apps(query, "employee", site("13:03", "13:20", "https://youtube.com/1"));
      await apps(query, "employee", site("13:00", "13:03", "https://youtube.com/1"));
      expect(await fires(query, a)).toHaveLength(2);
    }));

  it("fires as something opens, when it says 0 minutes", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive" });
      await rule(query, a, { minutes: 0 });
      await apps(
        query,
        "employee",
        site("10:00", "10:01", "https://youtube.com/1"),
        piece("10:01", "10:30", "Tally"),
        site("10:30", "10:31", "https://youtube.com/1"),
      );
      expect(await fires(query, a)).toMatchObject([{ at: at("10:00") }, { at: at("10:30") }]);
    }));

  it("outside: what no list names, but never Windows' own parts, DayDesk or an empty browser", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { Tally: "productive", Notepad: "neutral", Solitaire: "unproductive" });
      await rule(query, a, { part: "outside", minutes: 0 });
      await apps(
        query,
        "employee",
        piece("10:00", "10:05", "Tally"),
        piece("10:05", "10:10", "Notepad"),
        piece("10:10", "10:15", "Windows Explorer"),
        piece("10:15", "10:20", "DayDesk"),
        piece("10:20", "10:25", "Google Chrome"),
        site("10:25", "10:30", "https://www.daydesk.in/me"),
        piece("10:30", "10:35", "Task Manager"),
        piece("10:35", "10:40", "Tally"),
        piece("10:40", "10:45", "Solitaire"),
        piece("10:45", "10:50", "Tally"),
        piece("10:50", "10:55", "Some Game"),
      );
      expect(await names(query, a)).toEqual(["Solitaire", "Some Game"]);
    }));

  it.each([
    "Change Computer Performance Settings",
    "Change Printing Settings",
    "File Picker UI Host",
    "User Account Control Panel Host",
    "Windows Problem Reporting",
  ])("outside: never %s, a window that Windows opens by itself", (own) =>
    withProfiles(async (query, a) => {
      await company(query, a, { Tally: "productive" });
      await rule(query, a, { part: "outside", minutes: 0 });
      await apps(
        query,
        "employee",
        piece("10:00", "10:05", own),
        piece("10:05", "10:10", "Tally"),
        piece("10:10", "10:15", "Windows PowerShell"),
      );
      expect(await names(query, a)).toEqual(["Windows PowerShell"]);
    }),
  );

  it("outside: never Ulaa without a website, but a website in it that no list names", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { Tally: "productive" });
      await rule(query, a, { part: "outside", minutes: 0 });
      await apps(
        query,
        "employee",
        piece("10:00", "10:05", "Ulaa"),
        piece("10:05", "10:10", "Tally"),
        piece("10:10", "10:15", "Ulaa", { address: "https://game.example/play" }),
      );
      expect(await names(query, a)).toEqual(["game.example"]);
    }));

  it("everything else on the profile says whether there is an outside", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { Tally: "productive", "*": "productive" });
      await rule(query, a, { part: "outside", minutes: 0 });
      await apps(query, "employee", piece("10:00", "10:05", "Some Game"));
      expect(await names(query, a)).toEqual([]);
      await put(query, a.people.admin, "company", { changes: [{ kind: "rest", name: "*", verdict: "unproductive" }] });
      await apps(query, "employee", piece("11:00", "11:05", "Some Game"), piece("11:06", "11:10", "Windows Explorer"));
      expect(await names(query, a)).toEqual(["Some Game"]);
    }));

  it("stays quiet where there is no profile at all", () =>
    withProfiles(async (query, a) => {
      await rule(query, a, { part: "outside", minutes: 0 });
      await apps(query, "employee", piece("10:00", "10:30", "Some Game"));
      expect(await names(query, a)).toEqual([]);
    }));

  it("follows the closest profile of each person and device", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive" });
      await create(query, a.people.admin, "Film makers", [include("person", a.people.employee.id)], {
        "youtube.com": "productive",
      });
      await rule(query, a, {});
      await apps(query, "employee", site("10:00", "10:30", "https://youtube.com/1"));
      await atStores(query, site("10:00", "10:30", "https://youtube.com/1"));
      expect(await fires(query, a)).toMatchObject([{ person: null }]);
    }));

  it("one profile: everything it lists, whatever its mark, and nothing that only the company's list says", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { Solitaire: "unproductive" });
      const social = await create(query, a.people.admin, "Keep away", [], { "facebook.com": "neutral" });
      await rule(query, a, { profile: social, part: "listed", minutes: 0 });
      await apps(
        query,
        "employee",
        site("10:00", "10:05", "https://www.facebook.com/x"),
        piece("10:06", "10:10", "Solitaire"),
      );
      expect(await names(query, a)).toEqual(["facebook.com"]);
    }));

  it("keeps its conditions, its end and its days off", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive" });
      const day = new Date(`${yesterday}T12:00Z`).getUTCDay() || 7;
      await rule(query, a, {}, { valid_mode: "while", conditions: { days: [(day % 7) + 1] } });
      await apps(query, "employee", site("10:00", "10:30", "https://youtube.com/1"));
      expect(await names(query, a)).toEqual([]);
    }));

  it("says nothing of before it was made", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive" });
      const { id } = await rule(query, a, {});
      await query("update public.rules set active_since = $2 where id = $1", [id, at("10:10")]);
      await apps(query, "employee", site("10:00", "10:12", "https://youtube.com/1"));
      expect(await names(query, a)).toEqual([]);
      // The 2 minutes since then do count.
      await apps(query, "employee", site("10:12", "10:20", "https://youtube.com/1"));
      expect(await fires(query, a)).toMatchObject([{ at: at("10:15") }]);
    }));

  it("begins to count when its hours begin, also in the middle of a visit", () =>
    withProfiles(async (query, a) => {
      await query("delete from public.shifts where entity_id = $1", [a.id]);
      await query(
        "insert into public.shifts (entity_id, team_id, name, starts, ends) values ($1, $2, 'Day', '09:00', '18:00')",
        [a.id, a.teams.desk],
      );
      await company(query, a, { "youtube.com": "unproductive" });
      const whole = [site("08:50", "09:30", "https://youtube.com/1"), site("17:40", "18:30", "https://youtube.com/1")];
      await rule(query, a, {}, { name: "At work", valid_mode: "while", conditions: { shift: true } });
      await rule(query, a, {}, { name: "After work", valid_mode: "while", conditions: { off_shift: true } });
      await apps(query, "employee", ...whole);
      const said = await query<{ name: string; at: Date }>(
        `select r.name, f.fired_at as at from public.rule_fires f join public.rules r on r.id = f.rule_id
         where f.entity_id = $1 order by f.fired_at`,
        [a.id],
      );
      expect(said).toEqual([
        { name: "After work", at: at("08:55") },
        { name: "At work", at: at("09:05") },
        { name: "At work", at: at("17:45") },
        { name: "After work", at: at("18:05") },
      ]);
    }));

  it("knows a night shift, and the days that it is for", () =>
    withProfiles(async (query, a) => {
      await query("delete from public.shifts where entity_id = $1", [a.id]);
      await query(
        "insert into public.shifts (entity_id, team_id, name, starts, ends) values ($1, $2, 'Night', '22:00', '06:00')",
        [a.id, a.teams.desk],
      );
      const { id } = await rule(query, a, {}, { valid_mode: "while", conditions: { shift: true } });
      const times = async (conditions: Row) => {
        await query("update public.rules set conditions = $2 where id = $1", [id, conditions]);
        const [row] = await query<{ times: string[]; same: boolean }>(
          `with t as (select app.rule_times(r, $2, $3, $4, $5) as times, r from public.rules r where r.id = $1)
           select array(select to_char(lower(s) at time zone 'Asia/Kolkata', 'HH24:MI') || '-' || to_char(upper(s) at time zone 'Asia/Kolkata', 'HH24:MI')
               from unnest(t.times) s) as times,
             -- What a single moment says is the same.
             (select bool_and((m <@ t.times) = app.rule_holds(t.r, $2, $3, m)) from generate_series($4::timestamptz, $5::timestamptz - interval '1 minute', interval '7 minutes') m) as same
           from t`,
          [id, a.devices.employee, a.people.employee.id, at("00:00"), at("23:59")],
        );
        expect(row!.same).toBe(true);
        return row!.times;
      };
      expect(await times({ shift: true })).toEqual(["00:00-06:00", "22:00-23:59"]);
      expect(await times({ off_shift: true })).toEqual(["06:00-22:00"]);
      const day = new Date(`${yesterday}T12:00Z`).getUTCDay() || 7;
      expect(await times({ days: [day] })).toEqual(["00:00-23:59"]);
      expect(await times({ days: [(day % 7) + 1], shift: true })).toEqual([]);
    }));

  it.each([
    ["in the same upload", (visit: Row, away: Row) => [{ apps: [visit], ...away }]],
    ["later", (visit: Row, away: Row) => [{ apps: [visit] }, away]],
    ["before", (visit: Row, away: Row) => [away, { apps: [visit] }]],
  ])("never says what was used in Private time that is told %s", (_, order) =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive" });
      await rule(query, a, {});
      const marked = { minutes: minutes("10:00", "p".repeat(20)) };
      const logged = {
        logs: {
          privateTimes: [{ id: randomUUID(), account: printOf("someone"), from: at("12:00"), to: at("12:20") }],
        },
      };
      for (const sent of order(site("10:00", "10:20", "https://youtube.com/1"), marked))
        await upload(query, "employee", sent);
      for (const sent of order(site("12:00", "12:20", "https://youtube.com/1"), logged))
        await upload(query, "employee", sent);
      expect(await fires(query, a)).toEqual([]);
      expect(await query("select id from public.alerts where entity_id = $1 and type = 'rule'", [a.id])).toEqual([]);
    }),
  );

  it("counts only the minutes around Private time", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive" });
      await rule(query, a, {});
      await upload(query, "employee", { minutes: minutes("10:03", "p".repeat(10)) });
      await apps(query, "employee", site("10:00", "10:17", "https://youtube.com/1"));
      expect(await fires(query, a)).toEqual([]);
      await apps(query, "employee", site("10:17", "10:25", "https://youtube.com/1"));
      expect(await fires(query, a)).toMatchObject([{ at: at("10:18") }]);
    }));

  it("judges a night's upload by what each of its days had on the list", () =>
    withProfiles(async (query, a) => {
      const before = (from: string, to: string, address: string) => ({
        ...site(from, to, address),
        from: at(from, dayBefore(1)).toISOString(),
        to: at(to, dayBefore(1)).toISOString(),
      });
      await company(query, a, { "facebook.com": "unproductive" });
      await query("update public.productivity_items set from_day = $2 where entity_id = $1", [a.id, yesterday]);
      await rule(query, a, {});
      await apps(
        query,
        "employee",
        before("20:00", "20:30", "https://facebook.com/1"),
        site("10:00", "10:30", "https://facebook.com/1"),
      );
      expect(await fires(query, a)).toMatchObject([{ at: at("10:05") }]);
    }));

  it("lets two rules each say their own, and says nothing of someone who isn't monitored", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive" });
      await rule(query, a, {});
      await rule(query, a, { profile: "company", part: "outside", minutes: 10 });
      await apps(query, "employee", site("10:00", "10:30", "https://youtube.com/1"));
      expect(await fires(query, a)).toMatchObject([{ at: at("10:05") }, { at: at("10:10") }]);
      await query("update public.users set is_monitored = false where id = $1", [a.people.employee.id]);
      await apps(query, "employee", site("12:00", "12:30", "https://youtube.com/1"));
      expect(await fires(query, a)).toHaveLength(2);
    }));

  it("is about whoever is signed in on a device for several, and knows a private window", () =>
    withProfiles(async (query, a) => {
      await forSeveral(query, a);
      await signedIn(query, a, a.devices.stores, "lead", a.people.lead);
      await account(query, a, a.devices.stores, "unknown");
      await company(query, a, { "youtube.com": "unproductive" });
      await rule(query, a, {});
      await apps(
        query,
        "stores",
        { ...site("10:00", "10:30", "https://youtube.com/1"), account: printOf("lead"), privateWindow: true },
        { ...site("11:00", "11:30", "https://youtube.com/1"), account: printOf("unknown") },
      );
      expect(await fires(query, a)).toMatchObject([{ person: "lead", what: "youtube.com" }]);
    }));

  it("never costs a device its upload when it goes wrong", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive" });
      const broken = await rule(query, a, {});
      await rule(query, a, {});
      await query(`update public.rules set trigger = trigger || '{"minutes": "many"}' where id = $1`, [broken.id]);
      const { refused: no } = await apps(query, "employee", site("10:00", "10:30", "https://youtube.com/1"));
      expect(no).toEqual([]);
      expect(
        await query("select id from public.app_usage where entity_id = $1 and site_host = 'youtube.com'", [a.id]),
      ).toHaveLength(1);
      expect(await fires(query, a)).toHaveLength(1);
    }));

  it("isn't sent to the device, so every version of the program goes on as before", () =>
    withProfiles(async (query, a) => {
      await rule(query, a, {});
      const [row] = await query<{ told: boolean }>(
        `select bool_or(app.is_for_device(r, d)) as told from public.rules r join public.devices d on d.entity_id = r.entity_id
         where r.entity_id = $1`,
        [a.id],
      );
      expect(row!.told).toBe(false);
    }));

  it("asks a device to act only for what was a moment ago", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive" });
      await rule(query, a, {}, { actions: { lock: true, email_manager: true } });
      await apps(query, "employee", site("10:00", "10:30", "https://youtube.com/1"));
      const commands = async () =>
        (
          await query<{ told: Row[] }>(
            "select app.rule_commands(d) as told from public.devices d where d.id = any (select device_id from public.rule_fires where entity_id = $1)",
            [a.id],
          )
        )[0]!.told;
      expect(await commands()).toEqual([]);
      await query("update public.rule_fires set fired_at = now() - interval '3 minutes' where entity_id = $1", [a.id]);
      expect(await commands()).toMatchObject([{ type: "profile", do: { lock: true } }]);
      // An older one of the same alert doesn't stand in its way, whichever comes first.
      for (const id of ["00000000-0000-4000-8000-000000000001", "ffffffff-ffff-4fff-bfff-ffffffffffff"])
        await query(
          `insert into public.rule_fires (id, entity_id, rule_id, device_id, sent_id, person_id, location_id, area_id, fired_at, for_device, alert_id)
           select $2, entity_id, rule_id, device_id, $2, person_id, location_id, area_id, now() - interval '19 minutes', true, alert_id
           from public.rule_fires where entity_id = $1 limit 1`,
          [a.id, id],
        );
      expect(await commands()).toHaveLength(1);
    }));
});

describe("a rule for one device", () => {
  it("covers a shared device that was picked, about nobody", () =>
    withProfiles(async (query, a) => {
      await create(query, a.people.admin, "Billing", [include("device", a.devices.stores)], {
        "youtube.com": "unproductive",
      });
      const scope = [include("device", a.devices.stores)];
      await rule(query, a, {}, { scope });
      await apps(query, "employee", site("10:00", "10:30", "https://youtube.com/1"));
      await atStores(query, site("10:00", "10:30", "https://youtube.com/1"));
      expect(await fires(query, a)).toMatchObject([{ what: "youtube.com", person: null }]);
      const preview = await asked<Row>(query, a.people.admin, "public.rule_preview($1, $2, $3)", [
        "profile",
        { profile: "own", part: "unproductive", minutes: 5 },
        JSON.stringify(scope),
      ]);
      expect(preview).toMatchObject({ people: 0, devices: 1, shared: 1, would_have_fired: 1 });
    }));

  it("leaves out a device that was picked for that", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive" });
      const scope = [include("all"), exclude("device", a.devices.employee)];
      await rule(query, a, {}, { scope });
      await apps(query, "employee", site("10:00", "10:30", "https://youtube.com/1"));
      await atStores(query, site("10:00", "10:30", "https://youtube.com/1"));
      expect(await fires(query, a)).toHaveLength(1);
      const [listed] = (await asked<{ rules: { scope: Row[] }[] }>(query, a.people.admin, "public.rules_page()")).rules;
      expect(listed!.scope).toMatchObject([
        { kind: "all" },
        { side: "exclude", kind: "device", label: expect.stringMatching(/^DEV-/) },
      ]);
    }));
});

describe("saving one", () => {
  it.each([
    ["no profile", { profile: null }],
    ["a profile that isn't there", { profile: "00000000-0000-4000-8000-000000000000" }],
    ["everything on one's own", { profile: "own", part: "listed" }],
    ["another part", { part: "all" }],
    ["too many minutes", { minutes: 721 }],
  ])("refuses %s", (_, trigger) =>
    withProfiles(async (query, a) => {
      await expect(rule(query, a, trigger)).rejects.toThrow("invalid: trigger");
    }),
  );

  it("refuses another company's profile", () =>
    withProfiles(async (query, a) => {
      const [other] = await query<{ id: string }>(
        `insert into public.productivity_profiles (entity_id, name) select id, 'Theirs' from public.entities where id <> $1 limit 1 returning id`,
        [a.id],
      );
      await expect(rule(query, a, { profile: other!.id })).rejects.toThrow("invalid: trigger");
    }));

  it("names the profile in the list, the audit trail and on the profile, which can't go while a rule names it", () =>
    withProfiles(async (query, a) => {
      const billing = await create(query, a.people.admin, "Billing", [include("all")], { Tally: "productive" });
      const { id, number } = await rule(query, a, { profile: billing, part: "outside" });
      const { rules } = await asked<{ rules: Row[] }>(query, a.people.admin, "public.rules_page()");
      expect(rules).toMatchObject([{ profile_name: "Billing", trigger: { profile: billing } }]);
      const [line] = await query<{ said: string }>(
        "select before_after::text as said from public.audit_log where entity_id = $1 and action = 'Rule created' order by id desc limit 1",
        [a.id],
      );
      expect(line!.said).toContain('"profile": "Billing"');
      expect(await asked(query, a.people.admin, "public.profile_read($1)", [billing])).toMatchObject({
        rules: [{ number, state: "active" }],
      });
      expect(await refused(query, a.people.admin, "public.profile_end($1)", [billing])).toBe("in_use");
      await asked(query, a.people.admin, "public.rule_delete($1)", [id]);
      await asked(query, a.people.admin, "public.profile_end($1)", [billing]);
      expect(await read(query, a.people.admin, billing)).toBeNull();
    }));

  it("keeps the name of a profile from someone who doesn't see whom it is for", () =>
    withProfiles(async (query, a) => {
      const hidden = await create(query, a.people.admin, "For one person", [include("person", a.people.outsider.id)]);
      const seen = await create(query, a.people.admin, "For the desk", [include("person", a.people.employee.id)]);
      const other = await rule(query, a, { profile: seen });
      const { number } = await rule(query, a, { profile: hidden });
      const nameOf = async (by: typeof a.people.lead, which: string) =>
        (await asked<{ rule: Row }>(query, by, "public.rule_page($1)", [which])).rule.profile_name;
      expect(await nameOf(a.people.admin, number)).toBe("For one person");
      expect(await nameOf(a.people.lead, number)).toBeNull();
      expect(await nameOf(a.people.lead, other.number)).toBe("For the desk");
      expect(JSON.stringify(await asked(query, a.people.lead, "public.rules_page()"))).not.toContain("For one person");
    }));

  it("counts how often it would have fired, for people with different profiles at once", () =>
    withProfiles(async (query, a) => {
      await company(query, a, { "youtube.com": "unproductive" });
      await create(query, a.people.admin, "Film makers", [include("person", a.people.employee.id)], {
        "youtube.com": "productive",
        Tally: "unproductive",
      });
      await apps(
        query,
        "employee",
        site("10:00", "10:30", "https://youtube.com/1"),
        piece("11:00", "11:10", "Tally"),
        piece("12:00", "12:10", "Tally"),
      );
      await atStores(query, site("10:00", "10:30", "https://youtube.com/1"), piece("11:00", "11:10", "Tally"));
      const count = async (trigger: Row) =>
        (
          await asked<{ would_have_fired: number }>(query, a.people.admin, "public.rule_preview($1, $2, $3)", [
            "profile",
            { profile: "own", part: "unproductive", minutes: 5, ...trigger },
            JSON.stringify([include("all")]),
          ])
        ).would_have_fired;
      expect(await count({})).toBe(3);
      expect(await count({ minutes: 20 })).toBe(1);
      expect(await count({ profile: "company" })).toBe(2);
    }));
});
