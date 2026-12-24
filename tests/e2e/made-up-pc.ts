import { createHash, randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import sharp from "sharp";
import { sql } from "./people";
import { sitePort } from "./stand-ins";

// A PC that isn't there: it says what the Windows program says, to the same addresses.

const site = `http://127.0.0.1:${sitePort}`;
export const hash = (text: string) => createHash("sha256").update(text).digest("hex");
/** Yesterday in India, where the made-up customers are. */
/** Asked each time, because a run of all tests can go on past midnight. */
const yesterday = () => new Date(Date.now() + 5.5 * 3_600_000 - 86_400_000).toISOString().slice(0, 10);
export const at = (time: string) => new Date(`${yesterday()}T${time}+05:30`).toISOString();

/** A PC of the person's own, that has been theirs for a month. */
export async function newPc(customer: { id: string }, person: { id: string }) {
  const key = randomUUID();
  const [pc] = await sql<{ id: string }>(
    `with place as (select a.id, a.location_id from public.areas a where a.entity_id = $1 limit 1),
       seats as (insert into public.subscriptions (entity_id, plan, pc_seats, work_seats, pc_price, work_price, price, currency,
           term_start, term_end)
         values ($1, 'both', 5, 5, 1, 1, 'custom', 'INR', current_date - 1, current_date + 300))
     insert into public.pcs (entity_id, sequence, windows_name, windows_version, program_version, seat_state, pc_use, ownership,
         person_id, location_id, area_id)
       select $1, app.next_number($1, 'pc'), 'SHOTS-01', '10.0', '0.2.0', 'ok', 'personal', 'company', $2, location_id, id
       from place returning id`,
    [customer.id, person.id],
  );
  await sql("update public.pc_assignments set starts_at = now() - interval '30 days' where pc_id = $1", [pc!.id]);
  await sql("insert into public.device_keys (entity_id, pc_id, key_hash) values ($1, $2, app.fingerprint($3))", [
    customer.id,
    pc!.id,
    key,
  ]);
  return { id: pc!.id, key };
}
export const tell = async (pc: { key: string }, address: string, message: object) => {
  const reply = await fetch(`${site}/api/device/${address}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${pc.key}` },
    body: JSON.stringify(message),
  });
  expect(reply.status, address).toBe(200);
  return reply.json();
};

/** Puts a file in its place in the store. */
export async function send(link: string, type: string, file: Buffer<ArrayBuffer>) {
  expect((await fetch(link, { method: "PUT", body: file, headers: { "Content-Type": type } })).status).toBe(200);
}

/** Black lines on white, as sharp as text. */
export const picture = async (width: number) => {
  const height = Math.round((width * 9) / 16);
  const raw = Buffer.from(Array.from({ length: width * height }, (_, n) => (Math.floor(n / width) % 8 < 4 ? 20 : 250)));
  return sharp(raw, { raw: { width, height, channels: 1 } })
    .webp()
    .toBuffer();
};
/** Does all that the Windows program does for one screenshot. Without `text` it couldn't read what stands on it. */
export async function take(pc: { key: string }, time: string, more: object = {}, text?: string) {
  const [whole, small] = await Promise.all([picture(1280), picture(320)]);
  const id = randomUUID();
  const place = await tell(pc, "upload-link", {
    id,
    kind: "screenshot",
    at: at(time),
    account: hash("someone"),
    screen: 1,
    bytes: whole.length,
    smallBytes: small.length,
    blurred: false,
    reason: "schedule",
    ...more,
  });
  await send(place.picture, place.type, whole);
  await send(place.small, place.type, small);
  expect(await tell(pc, "media-done", { id, text })).toEqual({ saved: true });
}
