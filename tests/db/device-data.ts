import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { as, trial, type Query, type Row } from "./client";
import { zoneWithMidday } from "../midday";
import { createCustomer, keyOf, printOf, type Customer, type Person } from "./two-customers";

/** The made-up customer whose PCs send what is below. */
export const orgA = "7302948156";

// Everything happens yesterday, in India, where the made-up customer's locations are. A day is closed at 02:00, so before
// that hour the last closed day is the one before.
export const yesterday = new Date(Date.now() + (5.5 - 2 - 24) * 3_600_000).toISOString().slice(0, 10);
/** So many days after today, by the clock there. */
export const dayFromNow = (days: number) =>
  new Date(Date.now() + (5.5 + days * 24) * 3_600_000).toISOString().slice(0, 10);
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

export type Sent = { minutes?: unknown[]; apps?: unknown[]; logs?: Record<string, unknown> };
export const uploadCall = `select public.device_upload_batch(device_key => $1, batch_id => $2, events => '[]', minutes => $3,
  apps => $4, logs => $5) as reply`;
export const uploadValues = (pc: string, sent: Sent) => [
  keyOf(orgA, pc),
  randomUUID(),
  JSON.stringify(sent.minutes ?? []),
  JSON.stringify(sent.apps ?? []),
  JSON.stringify(sent.logs ?? {}),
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

/** Moves the made-up customer to where it is the middle of the day now. */
export const whereItIsMidday = (query: Query, a: Customer) =>
  query("update public.locations set time_zone = $2 where entity_id = $1", [a.id, zoneWithMidday()]);

/** Customer A, with someone signed in on the employee's PC and on the Shared one, both online. */
export const withPcsOn = (pool: Pool, work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => {
    const a = await createCustomer(query, "Customer A", orgA);
    for (const [pc, name] of [
      [a.pcs.employee, "someone"],
      [a.pcs.stores, "counter"],
    ] as const)
      await query("update public.pcs set signed_in_account_id = $2, last_seen_at = now() where id = $1", [
        pc,
        await account(query, a, pc, name),
      ]);
    await work(query, a);
  });

export const allow = (query: Query, person: Person, ...rights: string[]) =>
  query(
    `insert into public.role_permissions (entity_id, role_id, permission)
     select entity_id, role_id, unnest($2::text[]) from public.users where id = $1`,
    [person.id, rights],
  );

/** Gives someone a viewing scope with one area in it. */
export const inScope = async (query: Query, a: Customer, person: Person, area: string) => {
  const [scope] = await query<{ id: string }>("insert into public.scope_sets (entity_id) values ($1) returning id", [
    a.id,
  ]);
  await query(
    "insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id) values ($1, $2, 'include', 'area', $3)",
    [a.id, scope!.id, area],
  );
  await query("update public.users set scope_set_id = $2 where id = $1", [person.id, scope!.id]);
};

/** The PC in Stores as a Multi-user one, as if it had always been that. */
export const forSeveral = async (query: Query, a: Customer) => {
  await query("update public.pcs set pc_use = 'multi_user' where id = $1", [a.pcs.stores]);
  await query("delete from public.pc_assignments where pc_id = $1 and ends_at is not null", [a.pcs.stores]);
};
/** Someone signs in to Windows there: with an account that is known already, with a new one, or nobody. */
export const signedIn = async (query: Query, a: Customer, pc: string, name: string | null, person?: Person) => {
  const [known] = await query<{ id: string }>("select id from public.pc_accounts where pc_id = $1 and name = $2", [
    pc,
    name,
  ]);
  await query("update public.pcs set signed_in_account_id = $2 where id = $1", [
    pc,
    known?.id ?? (name && (await account(query, a, pc, name, person))),
  ]);
};
