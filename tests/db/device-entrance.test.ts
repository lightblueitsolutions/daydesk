import { execFileSync } from "node:child_process";
import { randomInt, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as checkIn } from "@/app/api/device/check-in/route";
import { POST as enrol } from "@/app/api/device/enrol/route";
import { POST as uploadBatch } from "@/app/api/device/upload-batch/route";
import messages from "../../windows/messages/messages.json";
import { createPool } from "./client";

// The three addresses the Windows program calls, against the real database functions. These calls are really saved, so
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
    ${["audit_log", "alerts", "pcs", "enrolment_codes"].map((t) => `delete from public.${t} where entity_id = '${customer}';`).join("\n")}
    delete from public.entities where id = '${customer}';
    alter table public.audit_log enable always trigger add_only;
    commit`);
  await pool.end();
});

describe("the messages the Windows program sends", () => {
  it("join a PC, check it in and save its events, with replies of the agreed shape", async () => {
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
    const saved = await pool.query("select id from public.pc_events where entity_id = $1", [customer]);
    expect(saved.rows).toEqual([{ id: event.id }]);
  });
});

describe("the same join request sent twice at once", () => {
  it("makes one PC with one working key", async () => {
    const requestId = randomUUID();
    const replies = await Promise.all([1, 2, 3].map(() => join({ requestId })));
    expect(replies.map((reply) => reply.status)).toEqual([200, 200, 200]);
    const { rows } = await pool.query(
      `select count(distinct p.id)::int as pcs, count(k.id)::int as keys
        from public.pcs p join public.device_keys k on k.pc_id = p.id and k.cancelled_at is null
        where p.entity_id = $1 and p.enrol_request_id = $2`,
      [customer, requestId],
    );
    expect(rows).toEqual([{ pcs: 1, keys: 1 }]);
  });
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
    expect(sent).toBeLessThan(1_000_000);
  });

  it("answers 429 when too many PCs join at once", async () => {
    await pool.query(
      `insert into public.pcs (entity_id, sequence, windows_name, windows_version, program_version)
        select $1, app.next_number($1, 'pc'), 'FULL', '10.0', '0.1.0' from generate_series(1, 500)`,
      [customer],
    );
    expect((await join()).status).toBe(429);
    await pool.query("delete from public.pcs where entity_id = $1 and windows_name = 'FULL'", [customer]);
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
