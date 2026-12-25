import type { Words } from "@/modules/words/words";

export type Side = "include" | "exclude";
export type Kind = "all" | "location" | "area" | "same_area" | "team" | "device" | "person";

/** One thing that was picked. */
export type ScopeItem = {
  side: Side;
  kind: Kind;
  target_id: string | null;
  /** For the same area in several locations: which ones. */
  location_ids: string[] | null;
  /** Their names. */
  places: string[] | null;
  /** Its name. Empty for something that the reader doesn't see. */
  label: string | null;
};

export type ScopePreview = {
  people: { id: string; name: string; location: string; mode: "background" | "interactive" | null }[];
  /** Nothing in a company without Monitoring. */
  devices: number | null;
};

/** The words on the small label of something that was picked. */
export function itemWords({ kind, label, places }: ScopeItem, { location, area, team }: Words) {
  if (kind === "all") return "Whole company";
  const word = {
    ...{ location, area, same_area: area, team },
    device: { One: "Device", one: "device" },
    person: { One: "", one: "person" },
  }[kind];
  if (label === null) return `One ${word.one} you can't see`;
  if (kind === "same_area") return `${label} in ${places?.join(", ")}`;
  return kind === "person" ? label : `${word.One}: ${label}`;
}

/** What the database needs of it. */
export const itemsToSend = (items: ScopeItem[]) =>
  items.map(({ side, kind, target_id, location_ids }) => ({ side, kind, target_id, location_ids }));
