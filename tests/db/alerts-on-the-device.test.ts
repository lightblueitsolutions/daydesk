import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, type Query, type Row } from "./client";
import { account, at, minutes, piece, signedIn, upload, withDevicesOn, yesterday } from "./device-data";
import { asked } from "./people-ask";
import { keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

/** The employee is at their own device, with their own Windows account. Nothing has been raised yet. */
const atTheDevice = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    await query("delete from public.alerts where entity_id = $1", [a.id]);
    await query("delete from public.notifications where entity_id = $1", [a.id]);
    await query("delete from public.idle_answers where entity_id = $1", [a.id]);
    await work(query, a);
  });

const setMode = (query: Query, person: Person, mode: "interactive" | "background") =>
  query("update public.users set mode_override = $2 where id = $1", [person.id, mode]);
const raise = async (query: Query, a: Customer, person: Person | null, more: Row = {}) => {
  const [made] = await query<{ id: string }>(
    `insert into public.alerts (entity_id, person_id, device_id, type, fired_at, detail, created_at)
     values ($1, $2, $3, $4, coalesce($5::timestamptz, now()), '{"minutes": 40, "limit": 30}', coalesce($6::timestamptz, now()))
     returning id`,
    [a.id, person?.id, more.device, more.type ?? "long_idle", more.at, more.made],
  );
  return made!.id;
};
type Command = { name: string; id: string; type?: string; detail?: Row; zone?: string; disputable?: boolean };
/** What the device hears about alerts when it checks in with this Windows account. */
const hears = (query: Query, device = "employee", name: string | null = "someone") =>
  as(query, null, async () => {
    const [row] = await query<{ reply: { commands?: Command[] } }>(
      `select public.device_check_in(device_key => $1, settings_version => null, program_version => '0.3.0', device_clock => now(),
         account => $2) as reply`,
      [keyOf("7302948156", device), name && JSON.stringify({ name, fingerprint: printOf(name) })],
    );
    return (row!.reply.commands ?? []).filter((command) => command.name === "alert");
  });
const ids = async (heard: Promise<Command[]>) => (await heard).map(({ id }) => id);

describe("alerts on the device", () => {
  it("shows an Interactive person their own alert", () =>
    atTheDevice(async (query, a) => {
      const id = await raise(query, a, a.people.employee);
      expect(await hears(query)).toEqual([
        expect.objectContaining({
          name: "alert",
          id,
          type: "long_idle",
          detail: { minutes: 40, limit: 30 },
          zone: "Asia/Kolkata",
        }),
      ]);
    }));

  it("says it for 10 minutes, in case an answer got lost, and then never again", () =>
    atTheDevice(async (query, a) => {
      const id = await raise(query, a, a.people.employee);
      expect(await ids(hears(query))).toEqual([id]);
      await query("update public.alerts set shown_at = now() - interval '9 minutes' where id = $1", [id]);
      expect(await ids(hears(query))).toEqual([id]);
      await query("update public.alerts set shown_at = now() - interval '10 minutes' where id = $1", [id]);
      expect(await hears(query)).toEqual([]);
    }));

  it("shows nothing to someone in Background mode", () =>
    atTheDevice(async (query, a) => {
      await setMode(query, a.people.employee, "background");
      const id = await raise(query, a, a.people.employee);
      expect(await hears(query)).toEqual([]);
      expect(await query("select shown_at from public.alerts where id = $1", [id])).toEqual([{ shown_at: null }]);
    }));

  it("shows nobody else's, and nothing about a device alone", () =>
    atTheDevice(async (query, a) => {
      await raise(query, a, a.people.manager);
      await raise(query, a, null, { type: "device_silent", device: a.devices.employee });
      expect(await hears(query)).toEqual([]);
    }));

  it("shows nothing on someone's own device while another Windows account is used there too", () =>
    atTheDevice(async (query, a) => {
      expect(await hears(query)).toEqual([]);
      const id = await raise(query, a, a.people.employee);
      const [says1, idle] = [
        says(id, { account: printOf("colleague") }),
        answer("10:00", "10:30", { account: printOf("colleague") }),
      ];
      expect(await hears(query, "employee", "colleague")).toEqual([]);
      expect((await send(query, { disputes: [says1], idleAnswers: [idle] })).refused.sort()).toEqual(
        [says1.id, idle.id].sort(),
      );
      // Whose of the two is whose can't be known.
      expect(await hears(query)).toEqual([]);
      await query(
        "update public.device_accounts set last_used_at = now() - interval '8 days' where device_id = $1 and name = 'colleague'",
        [a.devices.employee],
      );
      expect(await ids(hears(query))).toEqual([id]);
    }));

  it("shows nothing while nobody is signed in to Windows, or on a shared device", () =>
    atTheDevice(async (query, a) => {
      await raise(query, a, a.people.employee);
      expect(await hears(query, "employee", null)).toEqual([]);
      expect(await hears(query, "stores", "counter")).toEqual([]);
    }));

  it("shows nothing in a private account of an employee's own device", () =>
    atTheDevice(async (query, a) => {
      await query("update public.devices set ownership = 'employee' where id = $1", [a.devices.employee]);
      await query(
        "update public.device_assignments set ownership = 'employee', starts_at = now() - interval '30 days' where device_id = $1",
        [a.devices.employee],
      );
      await account(query, a, a.devices.employee, "work", undefined, true);
      const id = await raise(query, a, a.people.employee);
      await signedIn(query, a, a.devices.employee, null);
      expect(await hears(query)).toEqual([]);
      expect(await ids(hears(query, "employee", "work"))).toEqual([id]);
    }));

  it("leaves out a try to remove DayDesk, which that window has told already", () =>
    atTheDevice(async (query, a) => {
      await raise(query, a, a.people.employee, { type: "uninstall", device: a.devices.employee });
      expect(await hears(query)).toEqual([]);
    }));

  it("leaves out what is a day old, and what was dealt with before the person came", () =>
    atTheDevice(async (query, a) => {
      await raise(query, a, a.people.employee, { made: at("00:00", "2026-01-05") });
      const done = await raise(query, a, a.people.employee);
      await query("update public.alerts set state = 'resolved', resolved_at = now() where id = $1", [done]);
      expect(await hears(query)).toEqual([]);
    }));

  it("shows the 5 newest first, and the others after those", () =>
    atTheDevice(async (query, a) => {
      const all: string[] = [];
      for (let n = 0; n < 7; n++)
        all.push(await raise(query, a, a.people.employee, { at: new Date(Date.now() - n * 60_000) }));
      expect((await ids(hears(query))).sort()).toEqual(all.slice(0, 5).sort());
      await query("update public.alerts set shown_at = now() - interval '1 hour' where shown_at is not null");
      expect((await ids(hears(query))).sort()).toEqual(all.slice(5).sort());
    }));
});

const send = (query: Query, logs: Row, device = "employee") => upload(query, device, { logs });
const says = (alert: string, more: Row = {}) => ({
  id: randomUUID(),
  account: printOf("someone"),
  alert,
  comment: "I was at the bank for the company deposit.",
  ...more,
});
const disputes = (query: Query, a: Customer) =>
  query<{ comment: string; state: string }>(
    "select comment, state from public.alert_disputes where entity_id = $1 and alert_id in (select id from public.alerts where created_at = now())",
    [a.id],
  );

describe("a dispute from the device", () => {
  it("goes to the one who decides, as one from My alerts does", () =>
    atTheDevice(async (query, a) => {
      const alert = await raise(query, a, a.people.employee);
      expect((await send(query, { disputes: [says(alert)] })).refused).toEqual([]);
      expect(await disputes(query, a)).toEqual([
        { comment: "I was at the bank for the company deposit.", state: "waiting" },
      ]);
      expect(await query("select state from public.alerts where id = $1", [alert])).toEqual([{ state: "disputed" }]);
      expect(await query("select from public.notifications where event = 'dispute_opened'")).not.toEqual([]);
    }));

  it("is saved once when it is sent again, also after the answer", () =>
    atTheDevice(async (query, a) => {
      const alert = await raise(query, a, a.people.employee);
      const same = says(alert);
      await send(query, { disputes: [same] });
      expect((await send(query, { disputes: [same] })).refused).toEqual([]);
      await query("update public.alert_disputes set state = 'rejected', decided_at = now() where alert_id = $1", [
        alert,
      ]);
      expect((await send(query, { disputes: [same] })).refused).toEqual([]);
      expect(await disputes(query, a)).toEqual([expect.objectContaining({ state: "rejected" })]);
      const other = says(alert, { comment: "And another thing" });
      expect((await send(query, { disputes: [other] })).refused).toEqual([other.id]);
    }));

  it("is refused without losing the rest: of someone else's alert, without words, in Background mode", () =>
    atTheDevice(async (query, a) => {
      const mine = await raise(query, a, a.people.employee);
      const theirs = await raise(query, a, a.people.manager);
      const wrong = [
        says(theirs),
        says(randomUUID()),
        says("the alert"),
        says(mine, { comment: " " }),
        says(mine, { comment: undefined }),
        says(mine, { comment: "x".repeat(501) }),
      ];
      const right = says(mine);
      const reply = await send(query, { disputes: [...wrong, right] });
      expect(reply.refused.sort()).toEqual(wrong.map(({ id }) => id).sort());
      expect(await disputes(query, a)).toHaveLength(1);

      await setMode(query, a.people.employee, "background");
      const later = says(await raise(query, a, a.people.employee));
      expect((await send(query, { disputes: [later] })).refused).toEqual([later.id]);
    }));
});

const answer = (from: string, to: string, more: Row = {}) => ({
  id: randomUUID(),
  account: printOf("someone"),
  from: at(from).toISOString(),
  to: at(to).toISOString(),
  answer: "meeting",
  ...more,
});
const kept = (query: Query, a: Customer) =>
  query<{ answer: string; note: string | null }>(
    `select to_char(started_at at time zone 'Asia/Kolkata', 'HH24:MI') as from, answer, note from public.idle_answers
     where device_id = $1 and created_at = now() order by started_at`,
    [a.devices.employee],
  );
type Answered = { from: string; to: string; answer: string; note: string | null };
const day = async (query: Query, a: Customer, by: Person) => {
  const [who] = await query<{ user_number: string }>("select user_number from public.users where id = $1", [
    a.people.employee.id,
  ]);
  return (await asked<{ answers: Answered[] }>(query, by, "public.person_day($1, $2)", [who!.user_number, yesterday]))
    .answers;
};

describe("the idle question", () => {
  it("keeps what someone says they were doing, and shows it on their day", () =>
    atTheDevice(async (query, a) => {
      const sent = [
        answer("10:52", "11:06", { note: "Weekly stock review" }),
        answer("12:00", "12:20", { answer: "phone_call", note: " " }),
        answer("15:00", "15:10", { answer: "break" }),
        answer("16:00", "17:00", { answer: "away" }),
      ];
      expect((await send(query, { idleAnswers: sent })).refused).toEqual([]);
      expect((await send(query, { idleAnswers: sent })).refused).toEqual([]);
      expect(await kept(query, a)).toEqual([
        { from: "10:52", answer: "meeting", note: "Weekly stock review" },
        { from: "12:00", answer: "phone_call", note: null },
        { from: "15:00", answer: "break", note: null },
        { from: "16:00", answer: "away", note: null },
      ]);
      const shown = await day(query, a, a.people.admin);
      expect(shown.map((one) => [Date.parse(one.from), Date.parse(one.to), one.answer, one.note])).toEqual(
        sent.map((one, n) => [Date.parse(one.from), Date.parse(one.to), one.answer, n ? null : "Weekly stock review"]),
      );
    }));

  it("refuses an answer that no question can have had", () =>
    atTheDevice(async (query, a) => {
      const wrong = [
        answer("10:00", "10:30", { answer: "asleep" }),
        answer("10:00", "10:30", { answer: undefined }),
        answer("10:30", "10:00"),
        answer("10:00", "10:30", { to: undefined }),
        { ...answer("10:00", "10:30"), from: at("10:00", "2026-01-05").toISOString() },
        { ...answer("10:00", "10:30"), to: new Date(Date.now() + 86_400_000).toISOString() },
        answer("10:00", "10:30", { account: undefined, id: randomUUID(), answer: "nothing" }),
      ];
      expect((await send(query, { idleAnswers: wrong })).refused.sort()).toEqual(wrong.map(({ id }) => id).sort());
      expect(await kept(query, a)).toEqual([]);
    }));

  it("isn't asked for on someone's own device while another Windows account is used there too, as no answer is taken then", () =>
    atTheDevice(async (query, a) => {
      const idleAfter = (name: string) =>
        as(query, null, async () => {
          const [row] = await query<{ reply: { settings: Row } }>(
            `select public.device_check_in(device_key => $1, settings_version => null, program_version => '0.3.0', device_clock => now(),
               account => $2) as reply`,
            [keyOf("7302948156", "employee"), JSON.stringify({ name, fingerprint: printOf(name) })],
          );
          return row!.reply.settings.idleAfterMinutes;
        });
      const [company] = await query<{ minutes: number }>(
        "select idle_after_minutes as minutes from public.entities where id = $1",
        [a.id],
      );
      expect(await idleAfter("someone")).toBe(company!.minutes);
      await idleAfter("colleague");
      expect(await idleAfter("someone")).toBeNull();
      await query(
        "update public.device_accounts set last_used_at = now() - interval '8 days' where device_id = $1 and name = 'colleague'",
        [a.devices.employee],
      );
      expect(await idleAfter("someone")).toBe(company!.minutes);
    }));

  it("isn't for people in Background mode, for a shared device or for someone who isn't monitored", () =>
    atTheDevice(async (query, a) => {
      const shared = answer("10:00", "10:30", { account: printOf("counter") });
      expect((await send(query, { idleAnswers: [shared] }, "stores")).refused).toEqual([shared.id]);
      await setMode(query, a.people.employee, "background");
      const quiet = answer("10:00", "10:30");
      expect((await send(query, { idleAnswers: [quiet] })).refused).toEqual([quiet.id]);
      await setMode(query, a.people.employee, "interactive");
      await query("update public.users set is_monitored = false where id = $1", [a.people.employee.id]);
      expect((await send(query, { idleAnswers: [quiet] })).refused).toEqual([quiet.id]);
    }));

  it("keeps nothing that began in Private time, whichever comes first", () =>
    atTheDevice(async (query, a) => {
      const early = answer("10:01", "10:30");
      await send(query, { idleAnswers: [early] });
      expect(await kept(query, a)).toHaveLength(1);
      await upload(query, "employee", { minutes: minutes("10:00", "ppp") });
      expect(await kept(query, a)).toEqual([]);
      const late = answer("10:02", "10:30");
      expect((await send(query, { idleAnswers: [late] })).refused).toEqual([late.id]);
    }));

  it("cuts a long note, and stops a copied key that sends without end", () =>
    atTheDevice(async (query, a) => {
      await send(query, { idleAnswers: [answer("10:00", "10:30", { note: "x".repeat(400) })] });
      expect((await kept(query, a))[0]!.note).toHaveLength(200);
      const many = () =>
        Array.from({ length: 100 }, (_, n) => ({
          ...answer("10:00", "10:30"),
          from: new Date(at("11:00").getTime() + n * 1000).toISOString(),
          to: at("12:00").toISOString(),
        }));
      for (let n = 0; n < 4; n++) await send(query, { idleAnswers: many() });
      await expect(send(query, { idleAnswers: many() })).resolves.toBeTruthy();
      await expect(send(query, { idleAnswers: many() })).rejects.toThrow("limit_reached");
    }));

  it("changes no figure: idle stays idle", () =>
    atTheDevice(async (query, a) => {
      await upload(query, "employee", {
        minutes: minutes("10:00", "k" + ".".repeat(20) + "k"),
        apps: [piece("10:00", "10:22", "Microsoft Excel")],
      });
      const figures = async () => {
        await query("select app.job_summaries()");
        return query(
          "select worked_min, idle_min, break_min from public.daily_summaries where person_id = $1 and day = $2",
          [a.people.employee.id, yesterday],
        );
      };
      const before = await figures();
      expect(before).toHaveLength(1);
      await send(query, { idleAnswers: [answer("10:01", "10:21", { answer: "break" })] });
      expect(await figures()).toEqual(before);
    }));
});
