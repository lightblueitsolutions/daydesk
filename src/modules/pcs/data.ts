import "server-only";

import { asPerson, DatabaseRefusal } from "@/lib/database/clients";
import { startOfDay, whenOf, type Pc } from "./pc";

type Row = {
  id: string;
  number: string;
  windows_name: string;
  program_version: string;
  seat_state: Pc["seat"];
  pc_use: Pc["use"];
  ownership: Pc["ownership"];
  last_seen_at: string | null;
  clock_offset_seconds: number;
  person: { first_name: string; last_name: string | null } | null;
  area: { name: string; location: { name: string } } | null;
};

const columns = `id, number, windows_name, program_version, seat_state, pc_use, ownership, last_seen_at,
  clock_offset_seconds, person:users(first_name, last_name), area:areas(name, location:locations(name))`;

// The database gives at most this many rows at a time.
const PAGE = 1000;

const fromRow = (row: Row): Pc => ({
  number: row.number,
  windowsName: row.windows_name,
  programVersion: row.program_version,
  seat: row.seat_state,
  use: row.pc_use,
  ownership: row.ownership,
  person: row.person && [row.person.first_name, row.person.last_name].filter(Boolean).join(" "),
  location: row.area?.location.name ?? null,
  area: row.area?.name ?? null,
  lastSeenAt: row.last_seen_at,
  clockOffsetSeconds: row.clock_offset_seconds,
});

/** The PCs the signed-in person may see: new ones without a place first, then by location. */
export async function getPcs() {
  const person = await asPerson();
  const rows: Row[] = [];
  for (let from = 0; rows.length === from; from += PAGE) {
    const { data, error, status } = await person
      .from("pcs")
      .select(columns)
      .order("sequence")
      .range(from, from + PAGE - 1)
      .overrideTypes<Row[], { merge: false }>();
    if (error) throw new DatabaseRefusal(error.message, "pcs", status);
    rows.push(...data);
  }
  return rows.map(fromRow).sort((a, b) => (a.location ?? "").localeCompare(b.location ?? ""));
}

/** One PC by its number, with how often its program was stopped today. Nothing when the person may not see it. */
export async function getPc(number: string, timeZone: string) {
  const person = await asPerson();
  const { data, error, status } = await person
    .from("pcs")
    .select(columns)
    .eq("number", number)
    .maybeSingle()
    .overrideTypes<Row, { merge: false }>();
  if (error) throw new DatabaseRefusal(error.message, "pcs", status);
  if (!data) return null;
  const when = whenOf(new Date().toISOString(), timeZone);
  const stops = await person
    .from("pc_events")
    .select("id", { count: "exact", head: true })
    .eq("pc_id", data.id)
    .eq("kind", "tamper")
    .gte("happened_at", startOfDay(when).toISOString());
  if (stops.error) throw new DatabaseRefusal(stops.error.message, "pc_events", stops.status);
  return { pc: fromRow(data), stopsToday: stops.count ?? 0, when };
}

/** How many PCs need someone to set them up or find them a seat, for the menu. */
export async function countPcsToSettle() {
  const person = await asPerson();
  // Without an answer the menu shows no number. A page that needs the PCs says so itself.
  const { count } = await person.from("pcs").select("id", { count: "exact", head: true }).neq("seat_state", "ok");
  return count ?? 0;
}
