import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { as, trial, type Query, type Row } from "./client";
import { createCustomer, keyOf, printOf, type Customer, type Person } from "./two-customers";

/** The made-up customer whose devices send what is below. */
export const orgA = "7302948156";

// Everything happens yesterday, in India, where the made-up customer's locations are.
const dayAt = (hours: number) => new Date(Date.now() + hours * 3_600_000 - 86_400_000).toISOString().slice(0, 10);
export const yesterday = dayAt(5.5);
/** The newest day that is closed. That happens 2 hours after its end, so until 2 at night it is the day before yesterday. */
export const closedDay = dayAt(3.5);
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
export const uploadValues = (device: string, sent: Sent) => [
  keyOf(orgA, device),
  randomUUID(),
  JSON.stringify(sent.minutes ?? []),
  JSON.stringify(sent.apps ?? []),
  JSON.stringify(sent.logs ?? {}),
];
export const upload = (query: Query, device: string, sent: Sent) =>
  as(query, null, async () => {
    const [row] = await query<{ reply: { refused: string[]; refused_minutes: string[] } }>(
      uploadCall,
      uploadValues(device, sent),
    );
    return row!.reply;
  });
/** A Windows account that has signed in on a device, matched to a person or not. */
export const account = async (
  query: Query,
  a: Customer,
  device: string,
  name: string,
  person?: Person,
  isWork = false,
) => {
  const [made] = await query<{ id: string }>(
    `insert into public.device_accounts (entity_id, device_id, name, fingerprint, person_id, is_work_account)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [a.id, device, name, printOf(name), person?.id ?? null, isWork],
  );
  await query("update public.device_assignments set starts_at = now() - interval '30 days' where device_id = $1", [
    device,
  ]);
  return made!.id;
};

/** Customer A, with someone signed in on the employee's device and on the Shared one, both online. */
export const withDevicesOn = (pool: Pool, work: (query: Query, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => {
    const a = await createCustomer(query, "Customer A", orgA);
    for (const [device, name] of [
      [a.devices.employee, "someone"],
      [a.devices.stores, "counter"],
    ] as const)
      await query("update public.devices set signed_in_account_id = $2, last_seen_at = now() where id = $1", [
        device,
        await account(query, a, device, name),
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

/** The device in Stores as a Multi-user one, as if it had always been that. */
export const forSeveral = async (query: Query, a: Customer) => {
  await query("update public.devices set device_use = 'multi_user' where id = $1", [a.devices.stores]);
  await query("delete from public.device_assignments where device_id = $1 and ends_at is not null", [a.devices.stores]);
};
/** Someone signs in to Windows there: with an account that is known already, with a new one, or nobody. */
export const signedIn = async (query: Query, a: Customer, device: string, name: string | null, person?: Person) => {
  const [known] = await query<{ id: string }>(
    "select id from public.device_accounts where device_id = $1 and name = $2",
    [device, name],
  );
  await query("update public.devices set signed_in_account_id = $2 where id = $1", [
    device,
    known?.id ?? (name && (await account(query, a, device, name, person))),
  ]);
};
