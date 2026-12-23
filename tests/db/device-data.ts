import { randomUUID } from "node:crypto";
import { as, type Query, type Row } from "./client";
import { keyOf, printOf, type Customer, type Person } from "./two-customers";

/** The made-up customer whose PCs send what is below. */
export const orgA = "7302948156";

// Everything happens yesterday, in India, where the made-up customer's locations are.
export const yesterday = new Date(Date.now() + 5.5 * 3_600_000 - 86_400_000).toISOString().slice(0, 10);
export const at = (time: string, day = yesterday) => new Date(`${day}T${time}+05:30`);
export const dayBefore = (days: number) =>
  new Date(Date.parse(yesterday) - days * 86_400_000).toISOString().slice(0, 10);

export type Minute = { at: string; account: string; state: string; keys?: number; clicks?: number; mouse?: boolean };
/** Minutes in a row from a time on. "k" is typing, "m" is the mouse, "." is no input, "p" is private, "l" is locked. */
export const minutes = (from: string, marks: string, account = "someone", day = yesterday): Minute[] =>
  [...marks].map((mark, n) => ({
    at: new Date(at(from, day).getTime() + n * 60_000).toISOString(),
    account: printOf(account),
    state: mark === "p" ? "private" : mark === "l" ? "locked" : "active",
    keys: mark === "k" ? 40 : 0,
    clicks: mark === "m" ? 3 : 0,
    mouse: mark === "m",
  }));
export const piece = (from: string, to: string, app: string, more: Row = {}) => ({
  id: randomUUID(),
  account: printOf("someone"),
  from: at(from).toISOString(),
  to: at(to).toISOString(),
  app,
  ...more,
});

export type Sent = { minutes?: unknown[]; apps?: unknown[] };
export const uploadCall = `select public.device_upload_batch(device_key => $1, batch_id => $2, events => '[]', minutes => $3,
  apps => $4) as reply`;
export const uploadValues = (pc: string, sent: Sent) => [
  keyOf(orgA, pc),
  randomUUID(),
  JSON.stringify(sent.minutes ?? []),
  JSON.stringify(sent.apps ?? []),
];
export const upload = (query: Query, pc: string, sent: Sent) =>
  as(query, null, async () => {
    const [row] = await query<{ reply: { refused: string[]; refused_minutes: string[] } }>(
      uploadCall,
      uploadValues(pc, sent),
    );
    return row!.reply;
  });
/** A Windows account that has signed in on a PC, matched to a person or not. */
export const account = async (query: Query, a: Customer, pc: string, name: string, person?: Person, isWork = false) => {
  const [made] = await query<{ id: string }>(
    `insert into public.pc_accounts (entity_id, pc_id, name, fingerprint, person_id, is_work_account)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [a.id, pc, name, printOf(name), person?.id ?? null, isWork],
  );
  await query("update public.pc_assignments set starts_at = now() - interval '30 days' where pc_id = $1", [pc]);
  return made!.id;
};
