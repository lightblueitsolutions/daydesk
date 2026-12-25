import type { Query, Row } from "./client";
import { asked } from "./people-ask";
import type { Person } from "./two-customers";

/** From when on something counts. The website's own choice is "today"; most tests look at yesterday, so theirs is "all". */
export type Since = "today" | "month" | "last_month" | "all";
/** A profile, "company" for the list that is there for everyone, or "new". */
export type Which = string;

export type Entry = { kind: string; name: string; verdict: string; from_day: string | null };
export type Shown = {
  id: string | null;
  name: string | null;
  scope: Row[];
  entries: Entry[];
  updated_at: string | null;
  by: string | null;
};
export type Change = { kind?: string | null; name: string; verdict: string | null };
export type Typed = { name?: string; scope?: Row[]; changes?: Change[] };

export const putCall = "public.profile_put($1, $2, $3)";
export const put = (query: Query, by: Person, which: Which, typed: Typed, since: Since = "all") =>
  asked<{ id: string | null; saved: number; recounted: boolean }>(query, by, putCall, [
    which,
    JSON.stringify(typed),
    since,
  ]);
/** Puts one name on a list, or takes it off. */
export const say = (
  query: Query,
  by: Person,
  which: Which,
  name: string,
  verdict: string | null,
  since: Since = "all",
  kind: string | null = null,
) => put(query, by, which, { changes: [{ kind, name, verdict }] }, since);

export const include = (kind: string, target_id: string | null = null, location_ids: string[] | null = null) => ({
  side: "include",
  kind,
  target_id,
  location_ids,
});
export const exclude = (kind: string, target_id: string) => ({ ...include(kind, target_id), side: "exclude" });

export const create = async (
  query: Query,
  by: Person,
  name: string,
  scope: Row[] = [],
  marks: Record<string, string> = {},
  since: Since = "all",
) =>
  (
    await put(
      query,
      by,
      "new",
      { name, scope, changes: Object.entries(marks).map(([name, verdict]) => ({ name, verdict })) },
      since,
    )
  ).id!;

export const read = async (query: Query, by: Person, which: Which) =>
  (await asked<{ profile: Shown; may_change: boolean } | null>(query, by, "public.profile_read($1)", [which]))
    ?.profile ?? null;
/** What stands on a list, as "app Tally": "productive". */
export const marksOf = async (query: Query, by: Person, which: Which) =>
  Object.fromEntries(
    (await read(query, by, which))!.entries.map(({ kind, name, verdict }) => [`${kind} ${name}`, verdict]),
  );

export type Line = {
  id: string | null;
  name: string | null;
  scope: Row[];
  counts: Record<"productive" | "neutral" | "unproductive", number>;
  rest: string | null;
  people: number;
  devices: number;
  by: string | null;
};
export const list = (query: Query, by: Person) =>
  asked<{ may_change: boolean; profiles: Line[]; figures: Record<string, number> }>(
    query,
    by,
    "public.profiles_page()",
  );
export const namesOn = async (query: Query, by: Person) =>
  (await list(query, by)).profiles.filter(({ id }) => id).map(({ name }) => name);

export type Problem = { row: number; why: string; what: string | null };
export const upload = (query: Query, by: Person, rows: Row[], since: Since = "all") =>
  asked<{
    saved: number;
    recounted: boolean;
    profiles: { name: string | null; is_new: boolean; saved: number; is_for_nobody: boolean }[];
    problems: Problem[];
  }>(query, by, "public.profiles_upload($1, $2)", [JSON.stringify(rows), since]);

/** The profile of a team, straight in the tables. It is made when the team has none. */
export async function listOfTeam(query: Query, a: { id: string }, team: string) {
  const name = `Team ${team}`;
  const [there] = await query<{ id: string }>(
    "select id from public.productivity_profiles where entity_id = $1 and name = $2",
    [a.id, name],
  );
  if (there) return there.id;
  const [made] = await query<{ id: string; scope_set_id: string }>(
    "insert into public.productivity_profiles (entity_id, name) values ($1, $2) returning id, scope_set_id",
    [a.id, name],
  );
  await query(
    "insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id) values ($1, $2, 'include', 'team', $3)",
    [a.id, made!.scope_set_id, team],
  );
  return made!.id;
}
