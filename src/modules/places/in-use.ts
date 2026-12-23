import { count } from "@/lib/formats";
import type { Words } from "@/modules/words/words";

export type InUse = { pcs: number; people: number };

/** Why a location can't be deleted yet. */
export const stillInUse = ({ pcs, people }: InUse, { location }: Words) =>
  `This ${location.one} still has ${[pcs && count(pcs, "PC"), people && count(people, "person", "people")]
    .filter(Boolean)
    .join(" and ")}. Move them first.`;
