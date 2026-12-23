import { createHash, randomUUID } from "node:crypto";
import { as, asServer, call, type Query, type Row } from "./client";
import type { Customer, Person } from "./two-customers";

export const back = "https://ai.example/back";
/** What an AI app keeps for itself, and what it shows of it beforehand. */
export const proof = "a-made-up-proof-that-is-long-enough-for-the-rules";
export const challenge = createHash("sha256").update(proof).digest("base64url");

export type Keys = { key: string; renew: string; seconds: number };
export type Said = Partial<{
  answer: Row;
  refused: string;
  detail: string;
  failed: string;
  ended: true;
  wait_seconds: number;
}>;

/** Every role gets it, and every person switches it on. */
export const allowed = async (query: Query, a: Customer) => {
  await query("update public.roles set ai_allowed = true where entity_id = $1 and base <> 'super_admin'", [a.id]);
  await query("update public.user_logins set ai_on = true where entity_id = $1", [a.id]);
};
export const newApp = async (query: Query, called = "Claude", ip = randomUUID()) =>
  (
    await asServer(query, () =>
      call<{ id: string; name: string }>(query, "public.ai_app_add($1, $2, $3)", [called, [back], ip]),
    )
  ).id;
export const pressAllow = (query: Query, person: Person, app: string, session = person.signIn) =>
  as(
    query,
    person.signIn,
    () => call<string | null>(query, "public.ai_allow($1, $2, $3)", [app, back, challenge]),
    session,
  );
export const exchange = (query: Query, code: string | null, app: string, to = back, shown = challenge) =>
  asServer(query, () => call<Keys | null>(query, "public.ai_code_use($1, $2, $3, $4)", [code, app, to, shown]));
export const renew = (query: Query, key: string, app: string) =>
  asServer(query, () => call<Keys | null>(query, "public.ai_key_renew($1, $2)", [key, app]));

/** A person's assistant, connected the way a real one is. */
export async function connect(query: Query, person: Person, called = "Claude") {
  const app = await newApp(query, called);
  const keys = await exchange(query, await pressAllow(query, person, app), app);
  if (!keys) throw new Error("The assistant wasn't connected.");
  const [made] = await query<{ id: string }>(
    "select connection_id as id from app.ai_keys where key_hash = app.fingerprint($1)",
    [keys.key],
  );
  return { ...keys, app, id: made!.id };
}

/** The assistant uses a tool. It has no sign-in, only its key. */
export const withTool = (query: Query, key: string, tool: string | null, asked: Row = {}) =>
  as(query, null, () => call<Said>(query, "public.ai_use($1, $2, $3)", [key, tool, asked]));
