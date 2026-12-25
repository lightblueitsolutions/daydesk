import { execFileSync } from "node:child_process";
import { createHash, randomInt, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as checkIn } from "@/app/api/device/check-in/route";
import { POST as enrol } from "@/app/api/device/enrol/route";
import { POST as judge } from "@/app/api/device/judge/route";
import { POST as mediaDone } from "@/app/api/device/media-done/route";
import { POST as uploadBatch } from "@/app/api/device/upload-batch/route";
import { POST as clipLink } from "@/app/api/device/clip-link/route";
import { POST as pageLink } from "@/app/api/device/page-link/route";
import { POST as liveAnswer } from "@/app/api/device/live-answer/route";
import { POST as livePictures } from "@/app/api/device/live-pictures/route";
import { POST as uninstallCode } from "@/app/api/device/uninstall-code/route";
import { POST as uninstallDone } from "@/app/api/device/uninstall-done/route";
import { POST as uninstallRequest } from "@/app/api/device/uninstall-request/route";
import { POST as updateLink } from "@/app/api/device/update-link/route";
import { POST as uploadLink } from "@/app/api/device/upload-link/route";
import captured from "../../windows/messages/captured-data.json";
import messages from "../../windows/messages/messages.json";
import { createPool } from "./client";

// The addresses the Windows program calls, against the real database functions. These calls are really saved, so
// they use a customer of their own, which is removed at the end.

vi.mock("server-only", () => ({}));

const pool = createPool();
const code = `code-${randomUUID()}`;
let customer: string;

const send = (route: (request: Request) => Promise<Response>, body: unknown, key?: string) =>
  route(
    new Request("https://daydesk.example/api/device", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(key && { Authorization: `Bearer ${key}` }) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const join = async (change: object = {}) =>
  send(enrol, { ...messages.enrol.request, requestId: randomUUID(), enrolmentCode: code, ...change });
const joined = async () => ((await (await join()).json()) as { deviceKey: string }).deviceKey;

beforeAll(async () => {
  const status = execFileSync("npx", ["supabase", "status", "-o", "env"], { encoding: "utf8", stdio: "pipe" });
  const setting = (name: string) => new RegExp(`^${name}="(.*)"$`, "m").exec(status)?.[1];
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", setting("API_URL"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", setting("PUBLISHABLE_KEY"));

  const { rows } = await pool.query<{ id: string }>(
    `insert into public.entities (org_id, name, short_name, support_name, support_email, support_phone)
      values ($1, 'Entrance Test', 'Entrance', 'Test', 'test@example.com', '+910000000000') returning id`,
    [String(randomInt(1_000_000_000, 9_999_999_999))],
  );
  customer = rows[0]!.id;
  await pool.query("select app.create_default_roles($1)", [customer]);
  await pool.query(
    `insert into public.subscriptions (entity_id, plan, device_seats, work_seats, price, device_price, work_price, currency, term_start,
       term_end) values ($1, 'monitoring', 5, 0, 'custom', 1, 0, 'INR', current_date - 1, current_date + 1)`,
    [customer],
  );
  await pool.query("insert into public.enrolment_codes (entity_id, code_hash) values ($1, app.fingerprint($2))", [
    customer,
    code,
  ]);
}, 60_000);
afterEach(() => void vi.stubEnv("VERCEL_ENV", undefined));
afterAll(async () => {
  vi.unstubAllEnvs();
  // Only the database's owner can lift the audit trail's guard. Here that is the test, on the temporary database.
  await pool.query(`begin;
    alter table public.audit_log disable trigger add_only;
    ${["audit_log", "anomaly_flags", "risk_scores", "rule_fires", "alerts", "notifications", "message_log", "recordings", "rules", "productivity_items", "productivity_groups", "scope_items", "scope_sets", "devices", "user_logins", "users", "roles", "subscriptions", "enrolment_codes", "areas", "locations"].map((t) => `delete from public.${t} where entity_id = '${customer}';`).join("\n")}
    delete from app.machines where entity_id = '${customer}';
    delete from app.old_files where path like '${customer}/%';
    delete from public.entities where id = '${customer}';
    alter table public.audit_log enable always trigger add_only;
    commit`);
  await pool.end();
});

describe("the messages the Windows program sends", () => {
  it("join a device, check it in and save its events, with replies of the agreed shape", async () => {
    const join = await send(enrol, { ...messages.enrol.request, requestId: randomUUID(), enrolmentCode: code });
    expect(join.status).toBe(200);
    expect(join.headers.get("cache-control")).toBe("no-store");
    const reply = (await join.json()) as { deviceKey: string };
    expect(Object.keys(reply)).toEqual(Object.keys(messages.enrol.reply));

    const first = await send(checkIn, messages.checkIn.request, reply.deviceKey);
    expect(first.status).toBe(200);
    const told = (await first.json()) as typeof messages.checkIn.reply;
    expect(told.settings).toEqual(messages.checkIn.reply.settings);
    expect(Object.keys(told).sort()).toEqual(Object.keys(messages.checkIn.reply).sort());
    expect(Math.abs(Date.parse(told.serverTime) - Date.now())).toBeLessThan(60_000);

    const second = await send(checkIn, { ...messages.checkIn.request, settingsVersion: 1 }, reply.deviceKey);
    expect(await second.json()).toMatchObject({ settings: messages.checkIn.replyWhenNothingChanged.settings });

    // The example's names, with an id and a time of our own.
    const example = messages.uploadBatch.request;
    const event = { ...example.events[0]!, id: randomUUID(), at: new Date().toISOString() };
    const unknown = { ...event, id: randomUUID(), kind: "something else" };
    const upload = await send(uploadBatch, { ...example, events: [event, unknown] }, reply.deviceKey);
    expect(upload.status).toBe(200);
    expect(await upload.json()).toEqual({ ...messages.uploadBatch.reply, refused: [unknown.id] });
    const saved = await pool.query("select id from public.device_events where entity_id = $1", [customer]);
    expect(saved.rows).toEqual([{ id: event.id }]);
  });
});

describe("the messages of a device that is set up", () => {
  it("bring its settings, and save its minutes, apps, hardware and the notice that was read", async () => {
    const key = await joined();
    await send(checkIn, messages.checkIn.request, key);
    const { rows } = await pool.query<{ id: string }>(
      `with place as (insert into public.locations (entity_id, name, short_name) values ($1, 'Head', 'Head') returning id),
         area as (insert into public.areas (entity_id, location_id, name) select $1, id, 'Stores' from place returning id, location_id)
       select device_id as id, area.id as area, location_id as place from public.device_keys, area
       where key_hash = app.fingerprint($2)`,
      [customer, key],
    );
    const device = rows[0] as unknown as { id: string; area: string; place: string };
    await pool.query(
      `update public.devices set seat_state = 'ok', device_use = 'shared', ownership = 'company', location_id = $2, area_id = $3
       where id = $1`,
      [device.id, device.place, device.area],
    );
    await pool.query("update public.device_assignments set starts_at = now() - interval '1 day' where device_id = $1", [
      device.id,
    ]);

    const told = (await (await send(checkIn, captured.checkIn.request, key)).json()) as typeof captured.checkIn.reply;
    // Programs from 0.1.12 on have the second notice. The example is changed together with that program.
    expect(told.settings).toEqual({ ...captured.checkIn.reply.settings, noticeVersion: 2 });

    // The example, moved to an hour ago.
    const example = captured.uploadBatch.request;
    const move = Math.floor(Date.now() / 60_000) * 60_000 - 3_600_000 - Date.parse(example.minutes[0]!.at);
    const later = (time: string) => new Date(Date.parse(time) + move).toISOString();
    const batch = {
      ...example,
      // Those come from an Interactive person, and this device is Shared.
      disputes: undefined,
      idleAnswers: undefined,
      // No rule covers it.
      ruleFires: undefined,
      ruleAnswers: undefined,
      // Nobody knows whose input it is.
      steadyInput: undefined,
      minutes: example.minutes.map((minute) => ({ ...minute, at: later(minute.at) })),
      apps: example.apps.map((app) => ({ ...app, from: later(app.from), to: later(app.to) })),
      notices: example.notices.map((notice) => ({ ...notice, at: later(notice.at) })),
      prints: example.prints.map((print) => ({ ...print, at: later(print.at) })),
      usb: example.usb.map((one) => ({ ...one, at: later(one.at) })),
      scans: example.scans.map((one) => ({ ...one, at: later(one.at) })),
      network: example.network.map((one) => ({
        ...one,
        from: later(one.from),
        ...(one.to ? { to: later(one.to) } : {}),
      })),
    };
    expect(await (await send(uploadBatch, batch, key)).json()).toEqual(captured.uploadBatch.replyWhenAllIsKept);
    const kept = async (columns: string, table: string) =>
      (await pool.query(`select ${columns} from public.${table} where device_id = $1`, [device.id])).rows;
    expect(await kept("state, keys, clicks, mouse_active", "activity_minutes")).toEqual([
      { state: "active", keys: 42, clicks: 3, mouse_active: true },
    ]);
    expect(await kept("app_name, window_title, site_host", "app_usage")).toEqual([
      { app_name: "Google Chrome", window_title: "Shipping bill", site_host: "portal.example" },
    ]);
    const { form, uuid } = example.hardware;
    expect(await kept("make, memory_mb, form, uuid", "device_hardware")).toEqual([
      { make: "Dell", memory_mb: 16384, form, uuid },
    ]);
    const known =
      "select cardinality(m.parts) as parts from public.devices p join app.machines m on m.id = p.machine_id where p.id = $1";
    expect((await pool.query(known, [device.id])).rows).toEqual([{ parts: 4 }]);
    expect(await kept("account_name, notice_version", "notice_confirmations")).toEqual([
      { account_name: "DEMO-PC-01\\asha", notice_version: 1 },
    ]);
    expect(await kept("document, printer, pages, copies, is_colour, app_name, has_images", "print_jobs")).toEqual([
      {
        document: "Shipping bill.pdf",
        printer: "Port-Laser-01",
        pages: 3,
        copies: 2,
        is_colour: false,
        app_name: "Adobe Acrobat",
        has_images: true,
      },
    ]);
    expect(await kept("usb_device, is_plugged_in", "usb_events")).toEqual([
      { usb_device: "SanDisk Ultra 64 GB", is_plugged_in: true },
    ]);
    expect(await kept("scanner, app_name, file_name", "scan_events")).toEqual([
      { scanner: "Port-Laser-01", app_name: "Windows Scan", file_name: "Scan_BL_draft_0001.pdf" },
    ]);
    const connections = await kept("kind, name, ended_at is null as goes_on", "network_events");
    expect(connections).toHaveLength(2);
    expect(connections).toContainEqual({ kind: "wifi", name: "DEX-MUM-5G", goes_on: true });
    expect(connections).toContainEqual({ kind: "drop", name: null, goes_on: false });

    // One odd character, or half of one, doesn't lose the rest of the batch.
    const odd = { ...example.scans[0]!, id: randomUUID(), at: batch.scans[0]!.at, file: "a\u0000b\ud83d.pdf" };
    const more = { batchId: randomUUID(), events: [], scans: [odd] };
    expect(await (await send(uploadBatch, more, key)).json()).toEqual(captured.uploadBatch.replyWhenAllIsKept);
    expect(await kept("file_name", "scan_events")).toContainEqual({ file_name: "ab\ufffd.pdf" });

    // A screenshot from the same minute.
    const shot = { ...captured.uploadLink.request, id: randomUUID(), at: later(captured.uploadLink.request.at) };
    expect((await send(uploadLink, shot, key)).status).toBe(503); // no file store here yet
    for (const name of ["ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"])
      vi.stubEnv(`CLOUDFLARE_${name}`, "test");
    const place = (await (await send(uploadLink, shot, key)).json()) as typeof captured.uploadLink.reply;
    expect(Object.keys(place)).toEqual(Object.keys(captured.uploadLink.reply));
    expect([place.done, place.type]).toEqual([false, "image/webp"]);
    const month = shot.at.slice(0, 7);
    for (const link of [place.picture, place.small])
      expect(new URL(link).pathname).toMatch(
        new RegExp(`^/test/${customer}/${device.id}/${month}/[0-9a-f-]{36}\\.webp$`),
      );
    const read = { ...captured.mediaDone.request, id: shot.id };
    expect(await (await send(mediaDone, read, key)).json()).toEqual(captured.mediaDone.reply);
    expect(await kept("screen_text", "screenshots")).toEqual([{ screen_text: read.text }]);
    expect(await kept("screen_no, bytes, reason, is_blurred", "screenshots")).toEqual([
      { screen_no: 1, bytes: 214_300, reason: "schedule", is_blurred: false },
    ]);
    expect(await (await send(uploadLink, shot, key)).json()).toEqual(captured.uploadLink.replyWhenItIsThere);
    expect(await (await send(mediaDone, { id: randomUUID() }, key)).json()).toEqual(
      captured.mediaDone.replyWhenGivenUp,
    );
    expect((await send(uploadLink, { ...shot, id: randomUUID(), screen: "first" }, key)).status).toBe(400);

    // The image of a page that was printed.
    const sheet = captured.pageLink.request;
    const sheetPlace = (await (await send(pageLink, sheet, key)).json()) as typeof captured.pageLink.reply;
    expect(sheetPlace).toEqual({ ...captured.pageLink.reply, picture: expect.any(String) });
    expect(new URL(sheetPlace.picture).pathname).toMatch(
      new RegExp(`^/test/${customer}/${device.id}/${month}/[0-9a-f-]{36}\\.webp$`),
    );
    expect(await (await send(mediaDone, { id: sheet.id }, key)).json()).toEqual(captured.mediaDone.reply);
    expect(await (await send(pageLink, sheet, key)).json()).toEqual(captured.pageLink.replyWhenItIsThere);
    expect((await send(pageLink, { ...sheet, id: randomUUID(), page: 4 }, key)).status).toBe(400);
    expect((await send(pageLink, { ...sheet, id: "sheet" }, key)).status).toBe(400);

    // Someone pressed Record a moment before.
    const clip = { ...captured.clipLink.request, at: new Date().toISOString() };
    await pool.query(
      `insert into public.recordings (id, entity_id, sequence, device_id, location_id, area_id, screen_no, wanted_seconds, reason)
       select $2, entity_id, app.next_number(entity_id, 'recording'), id, location_id, area_id, 1, 120, 'rule' from public.devices where id = $1`,
      [device.id, clip.id],
    );
    const hears = (await (await send(checkIn, captured.checkIn.request, key)).json()) as { commands: unknown[] };
    expect(hears.commands).toEqual([captured.record.command]);
    const clipPlace = (await (await send(clipLink, clip, key)).json()) as typeof captured.clipLink.reply;
    expect(Object.keys(clipPlace)).toEqual(Object.keys(captured.clipLink.reply));
    expect(clipPlace.type).toBe(captured.clipLink.reply.type);
    expect(new URL(clipPlace.clip).pathname).toMatch(/\.mp4$/);
    expect(await (await send(mediaDone, { id: clip.id }, key)).json()).toEqual(captured.mediaDone.reply);
    expect(await kept("state, seconds, bytes", "recordings")).toEqual([
      { state: "saved", seconds: 120, bytes: 11_534_336 },
    ]);
    expect(await (await send(clipLink, clip, key)).json()).toEqual(captured.clipLink.replyWhenItIsThere);
    expect((await send(uploadLink, { ...shot, id: randomUUID(), kind: "page" }, key)).status).toBe(400);
    expect((await send(mediaDone, { id: shot.id }, "wrong")).status).toBe(401);

    // Someone opened a live view a moment before.
    const { videoCommand, picturesCommand, shotCommand } = captured.live;
    const { rows: viewers } = await pool.query<{ id: string }>(
      `insert into public.users (entity_id, user_number, first_name, role_id, home_location_id, area_id, status)
       select $1, app.new_user_number(), 'Viewer', id, $2, $3, 'active' from public.roles where entity_id = $1 and base = 'admin'
       returning id`,
      [customer, device.place, device.area],
    );
    await pool.query(
      `with v as (insert into public.live_view_sessions (id, entity_id, device_id, location_id, area_id, viewer_id, kind)
         select $2, entity_id, id, location_id, area_id, $3, 'video' from public.devices where id = $1 returning id),
       l as (insert into app.live_links (session_id, is_video, offer_no, offer) select id, true, 1, $4 from v)
       insert into app.asked_shots (id, device_id, session_id, area_id, screen_no)
         select $5, p.id, v.id, p.area_id, 1 from v, public.devices p where p.id = $1`,
      [device.id, videoCommand.id, viewers[0]!.id, videoCommand.offer, shotCommand.id],
    );
    const live = async () => {
      const reply = (await (
        await send(checkIn, captured.checkIn.request, key)
      ).json()) as typeof captured.checkIn.reply & {
        commands?: unknown[];
      };
      expect(reply.wakeChannel).toMatch(/^[0-9a-f]{64}$/);
      expect(reply.wakeAddress).toMatch(/^wss?:\/\/.+\/realtime\/v1\/websocket\?apikey=.+$/);
      return reply.commands;
    };
    expect(await live()).toEqual([{ ...videoCommand, seconds: 300 }, shotCommand]);
    const { requestWithoutVideo, reply: goesOn, replyWhenItHasEnded: ended } = captured.liveAnswer;
    expect(await (await send(liveAnswer, captured.liveAnswer.request, key)).json()).toEqual(goesOn);
    expect(await (await send(liveAnswer, requestWithoutVideo, key)).json()).toEqual(goesOn);
    await pool.query("update app.live_links set is_video = false where session_id = $1", [videoCommand.id]);
    expect(await live()).toEqual([{ ...picturesCommand, seconds: 300 }, shotCommand]);
    const places = await (await send(livePictures, captured.livePictures.request, key)).json();
    const picture = expect.stringMatching(/^http.*\.webp\?/) as string;
    expect(places).toEqual({ ...captured.livePictures.reply, places: [{ screen: 1, picture }] });
    expect(await (await send(liveAnswer, { ...requestWithoutVideo, refused: "locked" }, key)).json()).toEqual(ended);
    expect(await (await send(livePictures, captured.livePictures.request, key)).json()).toEqual(ended);
    expect((await send(liveAnswer, { ...requestWithoutVideo, refused: "tired" }, key)).status).toBe(400);
    expect((await send(livePictures, { ...captured.livePictures.request, id: "view" }, key)).status).toBe(400);
    expect(await live()).toEqual([shotCommand]);

    const old = { ...batch, minutes: [{ ...batch.minutes[0]!, at: "2020-01-01T00:00:00Z" }] };
    expect(await (await send(uploadBatch, old, key)).json()).toEqual({
      refused: [],
      refusedMinutes: ["2020-01-01T00:00:00Z"],
    });
    expect((await send(uploadBatch, { ...batch, minutes: "many" }, key)).status).toBe(400);
    expect((await send(checkIn, { ...captured.checkIn.request, account: "asha" }, key)).status).toBe(400);

    // Programs from before 25 December 2026 don't say whether they know whose device it is.
    const tells = async (message: object) => {
      expect((await send(checkIn, message, key)).status).toBe(200);
      return (await pool.query("select tells_owner from public.devices where id = $1", [device.id])).rows[0]
        .tells_owner;
    };
    const { tellsOwner, ...before } = captured.checkIn.request;
    expect([tellsOwner, await tells(captured.checkIn.request), await tells(before)]).toEqual([true, true, false]);
  });
});

/** Puts Asha at that device, in Interactive mode, for 9 days already. */
async function atWork(key: string) {
  const { rows } = await pool.query<{ device: string; person: string }>(
    `with place as (insert into public.locations (entity_id, name, short_name) values ($1, 'Yard ' || left($2::text, 8), left($2::text, 8)) returning id),
       area as (insert into public.areas (entity_id, location_id, name) select $1, id, 'Desk' from place returning id, location_id)
     insert into public.users (entity_id, user_number, first_name, role_id, home_location_id, area_id, status, is_monitored, mode_override)
       select $1, app.new_user_number(), 'Asha', r.id, area.location_id, area.id, 'active', true, 'interactive'
       from public.roles r, area where r.entity_id = $1 and r.base = 'employee'
       returning id as person, (select device_id from public.device_keys where key_hash = app.fingerprint($2)) as device`,
    [customer, key],
  );
  const { device, person } = rows[0]!;
  await pool.query(
    `update public.devices p set seat_state = 'ok', device_use = 'personal', ownership = 'company', person_id = u.id,
       location_id = u.home_location_id, area_id = u.area_id from public.users u where p.id = $1 and u.id = $2`,
    [device, person],
  );
  await pool.query("update public.device_assignments set starts_at = now() - interval '9 days' where device_id = $1", [
    device,
  ]);
  return { device, person };
}

it("the device of an Interactive person shows their alert, and sends a dispute, an answer and steady input, in the agreed words", async () => {
  const key = await joined();
  await send(checkIn, captured.checkIn.request, key);
  const { person } = await atWork(key);
  const { command } = captured.alert;
  await pool.query(
    `insert into public.alerts (id, entity_id, person_id, type, fired_at, detail)
     values ($1, $2, $3, 'long_idle', $4, '{"minutes": 40, "limit": 30}')`,
    [command.id, customer, person, command.at],
  );
  const told = (await (await send(checkIn, captured.checkIn.request, key)).json()) as { commands: unknown[] };
  expect(told.commands).toEqual([command]);

  const { disputes, idleAnswers, steadyInput } = captured.uploadBatch.request;
  const recent = idleAnswers.map((one) => ({
    ...one,
    from: new Date(Date.now() - 1_800_000).toISOString(),
    to: new Date(Date.now() - 960_000).toISOString(),
  }));
  const steady = steadyInput.map((one) => ({
    ...one,
    from: new Date(Date.now() - 6_300_000).toISOString(),
    to: new Date(Date.now() - 3_600_000).toISOString(),
  }));
  const batch = { batchId: randomUUID(), events: [], disputes, idleAnswers: recent, steadyInput: steady };
  expect(await (await send(uploadBatch, batch, key)).json()).toEqual(captured.uploadBatch.replyWhenAllIsKept);
  const kept = async (columns: string, table: string) =>
    (await pool.query(`select ${columns} from public.${table} where entity_id = $1`, [customer])).rows;
  expect(await kept("comment, state", "alert_disputes")).toEqual([{ comment: disputes[0]!.comment, state: "waiting" }]);
  expect(await kept("answer, note", "idle_answers")).toEqual([{ answer: "meeting", note: "Weekly stock review" }]);
  expect(await kept("kind, app, detail", "anomaly_flags")).toEqual([
    {
      kind: "steady_input",
      app: "Mouse Jiggler",
      detail: { gap: 30, minutes: 45, input: "moves", app: "Notepad", tool: "Mouse Jiggler" },
    },
  ]);
  expect((await (await send(checkIn, captured.checkIn.request, key)).json()) as object).not.toHaveProperty("commands");
});

it("a device hears of its rules, says that one fired and what the person answered, and does what the site judged, in the agreed words", async () => {
  const key = await joined();
  await send(checkIn, captured.checkIn.request, key);
  const { device, person } = await atWork(key);
  await pool.query("update public.entities set clipboard_since = now() - interval '9 days' where id = $1", [customer]);
  await pool.query("update public.capture_settings set shots_off = false where entity_id = $1", [customer]);
  const { inTheSettings, command } = captured.rules;
  const conditions: Record<string, object> = {
    0: { shift: true, no_timer: true },
    1: { off_shift: true },
    3: { days: [6, 7] },
    7: { app: "Excel" },
  };
  // What the examples say, as the pages save it.
  const all: Record<string, unknown>[] = [
    ...inTheSettings,
    { id: "e2a9d6c4-7b31-4f0a-8c55-1d3e5f7a9b09", type: "late", minutes: 15, do: command.do },
  ];
  for (const [n, { id, type, do: does, ...example }] of all.entries()) {
    const asks = does as Record<string, unknown>;
    const { minutes, tries, from, to, kinds, sites, app, words, in: apps } = example as Record<string, unknown>;
    const named = (apps as { app?: string; sites?: string[] }[] | undefined)?.map((one) => one.app ?? one.sites![0]);
    const what = (sites as string[] | undefined)?.[0] ?? app ?? words;
    const trigger = { what, minutes, tries, from, to, kinds, apps: named?.join(", ") };
    const { screenshot: shot1, screenshots: shots, record: rec, warn, block, lock } = asks;
    await pool.query(
      `with scope as (insert into public.scope_sets (entity_id) values ($2) returning id),
         everyone as (insert into public.scope_items (entity_id, scope_set_id, side, kind) select $2, id, 'include', 'all' from scope)
       insert into public.rules (id, entity_id, sequence, name, type, trigger, scope_set_id, valid_mode, valid_until, conditions,
           actions, changed_at, active_since, created_at)
         select $1, $2, $3, $4, $5, $6, id, $7, $8, $9, $10, d, d, d from scope, (select now() - interval '20 days') t (d)`,
      [
        id,
        customer,
        n + 1,
        `Rule ${n + 1}`,
        type,
        JSON.stringify(trigger),
        conditions[n] ? "while" : example.until ? "until" : "always",
        example.until ? "2026-12-31" : null,
        conditions[n] ?? {},
        { shot1, shots, rec, warn, block, lock, ...(!Object.keys(asks).length && { push_manager: true }) },
      ],
    );
  }
  const told = async () =>
    (await (await send(checkIn, { ...captured.checkIn.request, settingsVersion: 0 }, key)).json()) as {
      settings: { otherAccounts: { rules: unknown[] } };
      timerRunning?: boolean;
      commands?: unknown[];
    };
  const first = await told();
  expect(first.settings.otherAccounts.rules).toEqual(inTheSettings);
  expect(first.timerRunning).toBe(false);

  const { ruleFires, ruleAnswers } = captured.uploadBatch.request;
  const at = new Date(Date.now() - 60_000).toISOString();
  const batch = { batchId: randomUUID(), events: [], ruleFires: ruleFires.map((one) => ({ ...one, at })), ruleAnswers };
  expect(await (await send(uploadBatch, batch, key)).json()).toEqual(captured.uploadBatch.replyWhenAllIsKept);
  const { rows } = await pool.query(
    "select detail ->> 'what' as what, detail ->> 'block' as block, detail ->> 'work_note' as note from public.alerts where entity_id = $1 and type = 'rule'",
    [customer],
  );
  expect(rows).toEqual([{ what: "shop.example", block: "failed", note: "Boxes for the samples" }]);
  const shot = { ...captured.uploadLink.requestOfARule, at: new Date().toISOString() };
  expect((await send(uploadLink, shot, key)).status).toBe(200);
  const clip = { ...captured.clipLink.requestOfARule, at };
  expect((await send(clipLink, clip, key)).status).toBe(200);

  await pool.query(
    `insert into public.rule_fires (entity_id, rule_id, device_id, sent_id, person_id, location_id, area_id, fired_at, for_device, once)
     select entity_id, $3, id, $2, $4, location_id, area_id, now(), true, 'today' from public.devices where id = $1`,
    [device, command.id, "e2a9d6c4-7b31-4f0a-8c55-1d3e5f7a9b09", person],
  );
  expect((await told()).commands).toEqual([command]);
});

it("a device asks what a productivity profile holds back, blocks it, and passes on that someone asked for it, in the agreed words", async () => {
  const key = await joined();
  await send(checkIn, captured.checkIn.request, key);
  await atWork(key);
  const { inTheSettings: rule, request, reply, ruleFires, ruleAnswers, replyAfterIt } = captured.judge;
  await pool.query("update public.rules set is_on = false where entity_id = $1", [customer]);
  await pool.query(
    `with scope as (insert into public.scope_sets (entity_id) values ($2) returning id),
       everyone as (insert into public.scope_items (entity_id, scope_set_id, side, kind) select $2, id, 'include', 'all' from scope)
     insert into public.rules (id, entity_id, sequence, name, type, trigger, scope_set_id, valid_mode, actions, changed_at, active_since,
         created_at, holds_since)
       select $1, $2, 90, 'Only what is on the profile', 'profile', '{"profile": "own", "part": "outside", "minutes": 0}', id, 'always', $3,
         d, d, d, d from scope, (select now() - interval '20 days') t (d)`,
    [rule.id, customer, rule.do],
  );
  await pool.query(
    `with list as (insert into public.productivity_groups (entity_id, verdict) values ($1, 'productive'), ($1, 'unproductive') returning *)
     insert into public.productivity_items (entity_id, group_id, kind, name)
       select entity_id, id, case verdict when 'productive' then 'app' else 'site' end,
         case verdict when 'productive' then 'Tally' else 'shop.example' end from list`,
    [customer],
  );
  type Told = { settings: { otherAccounts: { rules: unknown[] } }; profileVersion?: string };
  const told = async () =>
    (await (await send(checkIn, { ...captured.checkIn.request, settingsVersion: 0 }, key)).json()) as Told;
  expect((await told()).settings.otherAccounts.rules).toEqual([rule]);

  const answer = (await (await send(judge, request, key)).json()) as typeof reply;
  expect(answer).toEqual({ version: expect.stringMatching(/^[0-9a-f]{32}$/), answers: reply.answers });
  expect((await told()).profileVersion).toBe(answer.version);

  const at = new Date(Date.now() - 60_000).toISOString();
  const batch = { batchId: randomUUID(), events: [], ruleFires: ruleFires.map((one) => ({ ...one, at })), ruleAnswers };
  expect(await (await send(uploadBatch, batch, key)).json()).toEqual(captured.uploadBatch.replyWhenAllIsKept);
  const { rows } = await pool.query(
    "select kind, name, note, state from public.profile_requests where entity_id = $1",
    [customer],
  );
  expect(rows).toEqual([{ kind: "site", name: "shop.example", note: "Boxes for the samples", state: "waiting" }]);
  const later = (await (await send(judge, request, key)).json()) as typeof reply;
  expect(later.answers).toEqual(replyAfterIt);
  expect(later.version).not.toBe(answer.version);

  expect((await send(judge, request)).status).toBe(401);
});

it("a device that is chosen for an update is told so when it checks in, in the agreed words", async () => {
  const key = await joined();
  const example = messages.checkIn.replyWithAnUpdate.commands[0]!;
  const clean = "delete from public.program_rollouts; delete from public.program_versions";
  await pool.query(clean);
  try {
    await pool.query(
      "with v as (insert into public.program_versions (version, file_hash) values ($1, $2) returning version) insert into public.program_rollouts (version, share) select version, 100 from v",
      [example.version, example.sha256],
    );
    const settingsVersion = 1;
    await send(checkIn, messages.checkIn.request, key);
    const reply = await (await send(checkIn, { ...messages.checkIn.request, settingsVersion }, key)).json();
    expect(reply).toEqual({
      ...messages.checkIn.replyWithAnUpdate,
      serverTime: expect.any(String),
      wakeChannel: expect.any(String),
      wakeAddress: expect.any(String),
    });

    for (const name of ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"])
      vi.stubEnv(`CLOUDFLARE_${name}`, "test");
    vi.stubEnv("FILE_STORE_ADDRESS", "https://files.example");
    const site = globalThis.fetch;
    let there = true;
    vi.stubGlobal("fetch", async (address: string, how?: RequestInit) =>
      address.startsWith("https://files.example")
        ? new Response(null, { status: there ? 200 : 404, headers: { "content-length": "169000000" } })
        : site(address, how),
    );
    const { request, reply: place, replyWhenThereIsNoFile } = messages.updateLink;
    const given = (await (await send(updateLink, request, key)).json()) as typeof place;
    expect(given).toEqual({ ...place, file: expect.any(String) });
    expect(new URL(given.file).pathname).toBe("/test/programs/0.2.0.exe");
    // Nobody but a device that is told to update, and only for that version.
    expect((await send(updateLink, { version: "0.1.9" }, key)).status).toBe(400);
    expect((await send(updateLink, {}, key)).status).toBe(400);
    expect((await send(updateLink, request, "made-up")).status).toBe(401);
    there = false;
    expect(await (await send(updateLink, request, key)).json()).toEqual(replyWhenThereIsNoFile);
    await pool.query("update public.program_rollouts set state = 'paused'");
    expect((await send(updateLink, request, key)).status).toBe(400);
  } finally {
    vi.unstubAllGlobals();
    await pool.query(clean);
  }
});

it("a device asks for its removal, tries a code, hears that it was approved and says goodbye, in the agreed words", async () => {
  const { uninstallRequest: asking, uninstallCode: typing, uninstall, uninstallDone: leaving } = captured;
  const key = await joined();
  // The example's own number belongs to someone at Demo Exports.
  const { rows } = await pool.query<{ approver: string }>(
    `with place as (insert into public.locations (entity_id, name, short_name) values ($1, 'Annex', 'Annex') returning id),
       area as (insert into public.areas (entity_id, location_id, name) select $1, id, 'Desk' from place returning id, location_id),
       role as (insert into public.role_permissions (entity_id, role_id, permission)
         select $1, id, 'uninstall.approve' from public.roles where entity_id = $1 and base = 'admin' returning role_id),
       person as (insert into public.users (entity_id, user_number, first_name, role_id, home_location_id, area_id, status)
         select $1, app.new_user_number(), 'Divya', role_id, area.location_id, area.id, 'active' from role, area
         returning id, user_number),
       sign_in as (insert into auth.users (id, email) values (gen_random_uuid(), gen_random_uuid() || '@sign-in.example') returning id)
     insert into public.user_logins (entity_id, user_id, auth_user_id, username, email)
     select $1, person.id, sign_in.id, 'divya.entrance', 'divya@mail.test' from person, sign_in
     returning (select user_number from person) as approver`,
    [customer],
  );
  // The server's own key isn't here, so no code leaves. The browser tests send one.
  expect(await (await send(uninstallRequest, { ...asking.request, ...rows[0] }, key)).json()).toEqual({
    ...asking.replyWhenACodeWasSent,
    state: "not_sent",
  });
  await pool.query(
    `insert into public.sign_in_codes (entity_id, user_id, purpose, code_hash, uninstall_id)
     select entity_id, approver_id, 'uninstall', app.fingerprint($2), id from public.uninstall_requests where id = $1`,
    [asking.request.id, typing.request.code],
  );
  const wrong = await send(uninstallCode, { ...typing.request, code: "000000" }, key);
  expect(await wrong.json()).toEqual(typing.replyWhenWrong);
  expect(await (await send(uninstallCode, typing.request, key)).json()).toEqual(typing.replyWhenRight);
  expect(await (await send(uninstallRequest, asking.requestAboutAnOfflineTry, key)).json()).toEqual(
    asking.replyAboutAnOfflineTry,
  );
  expect(await (await send(uninstallRequest, { ...asking.request, id: randomUUID() }, key)).json()).toEqual(
    asking.replyWhenApprovedAlready,
  );
  const otherDevice = await joined();
  const other = (id: string) => send(uninstallRequest, { id, approver: "40128999" }, otherDevice);
  const refused = [];
  for (let one = 0; one < 6; one++) refused.push(await (await other(randomUUID())).json());
  expect(refused[1]).toEqual(asking.replyWhenRefused);
  expect(Object.keys(refused[5] as object)).toEqual(Object.keys(asking.replyWhenTooMany));

  const told = (await (await send(checkIn, messages.checkIn.request, key)).json()) as { commands: unknown };
  expect(told.commands).toEqual([uninstall.command]);
  expect((await send(uninstallDone, { id: randomUUID() }, key)).status).toBe(400);
  expect(await (await send(uninstallDone, leaving.request, key)).json()).toEqual(leaving.reply);
  expect((await send(uninstallDone, leaving.request, key)).status).toBe(401);
});

describe("the same join request sent twice at once", () => {
  it("makes one device with one working key", async () => {
    const requestId = randomUUID();
    const replies = await Promise.all([1, 2, 3].map(() => join({ requestId })));
    expect(replies.map((reply) => reply.status)).toEqual([200, 200, 200]);
    const { rows } = await pool.query(
      `select count(distinct p.id)::int as devices, count(k.id)::int as keys
        from public.devices p join public.device_keys k on k.device_id = p.id and k.cancelled_at is null
        where p.entity_id = $1 and p.enrol_request_id = $2`,
      [customer, requestId],
    );
    expect(rows).toEqual([{ devices: 1, keys: 1 }]);
  });
});

it("a device that joins again after a reset is known by what it says of itself, also when that is nonsense", async () => {
  const identity = Object.fromEntries(
    ["system", "board", "serial", "network"].map((part) => [part, createHash("sha256").update(part).digest("hex")]),
  );
  const machineOf = async (change: object) => {
    const reply = await join(change);
    expect(reply.status).toBe(200);
    const { rows } = await pool.query<{ machine_id: string | null; id: string }>(
      `select p.id, p.machine_id from public.devices p join public.device_keys k on k.device_id = p.id
       where k.key_hash = app.fingerprint($1)`,
      [((await reply.json()) as { deviceKey: string }).deviceKey],
    );
    return rows[0]!;
  };
  const first = await machineOf({ identity });
  // As if it had been set up and had told its hardware, which keeps the codes.
  await pool.query(
    "update app.machines m set parts = app.machine_parts(m.entity_id, $2) from public.devices p where p.id = $1 and m.id = p.machine_id",
    [first.id, JSON.stringify(identity)],
  );
  expect((await machineOf({ identity })).machine_id).toBe(first.machine_id);
  for (const nonsense of ["x", 7, null, [], {}, { system: { deep: 1 } }])
    expect((await machineOf({ identity: nonsense })).machine_id).toBeNull();
});

describe("a call that can't be accepted", () => {
  it("answers 401 for a wrong code, and for a missing or wrong key", async () => {
    expect((await join({ enrolmentCode: "wrong" })).status).toBe(401);
    expect((await send(checkIn, messages.checkIn.request)).status).toBe(401);
    expect((await send(checkIn, messages.checkIn.request, "wrong")).status).toBe(401);
    expect((await send(uploadBatch, messages.uploadBatch.request, "wrong")).status).toBe(401);
  });

  it("answers 400 for a message that isn't right, and says nothing about why", async () => {
    const key = await joined();
    const wrong = [
      await join({ requestId: "not an id" }),
      await join({ requestId: undefined }),
      await join({ pcName: "" }),
      await join({ pcName: "a\u0000b" }),
      await join({ pcName: { deep: 1 } }),
      await send(enrol, "not json"),
      await send(enrol, "null"),
      await send(enrol, "[]"),
      await send(checkIn, { ...messages.checkIn.request, pcClock: "yesterday-ish" }, key),
      await send(checkIn, { ...messages.checkIn.request, settingsVersion: 1.5 }, key),
      await send(uploadBatch, { batchId: randomUUID(), events: "none" }, key),
      await send(uploadBatch, { batchId: randomUUID(), events: [{ id: "x" }] }, key),
    ];
    expect(wrong.map((reply) => reply.status)).toEqual(wrong.map(() => 400));
    expect(await Promise.all(wrong.map((reply) => reply.text()))).toEqual(wrong.map(() => ""));
  });

  it("answers 413 for a message that is too big, without reading it all", async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull: (out) => {
        sent += 65_536;
        out.enqueue(new Uint8Array(65_536).fill(32));
      },
    });
    const init = { method: "POST", body: endless, duplex: "half", headers: { Authorization: "Bearer some-key" } };
    expect((await uploadBatch(new Request("https://daydesk.example/api/device", init))).status).toBe(413);
    expect(sent).toBeLessThan(2_000_000);
  });

  it("answers 429 when too many devices join at once", async () => {
    await pool.query(
      `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version)
        select $1, app.next_number($1, 'device'), 'FULL', '10.0', '0.1.0' from generate_series(1, 500)`,
      [customer],
    );
    expect((await join()).status).toBe(429);
    await pool.query("delete from public.devices where entity_id = $1 and windows_name = 'FULL'", [customer]);
  });

  it("is an error on our side when the database can't be reached, and the error holds no key", async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:9");
    const problem = await send(checkIn, messages.checkIn.request, "very-private-key").catch((error: unknown) => error);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
    expect(problem).toBeInstanceOf(Error);
    expect(String(problem)).not.toContain("very-private-key");
  });

  it("finds nothing on a preview, so a test version can't write to the live database", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await join()).status).toBe(404);
  });
});
