import { count } from "@/lib/formats";
import type { Words } from "@/modules/words/words";

export type InUse = { devices: number; people: number };

/** Why a location can't be deleted yet. */
export const stillInUse = ({ devices, people }: InUse, { location }: Words) =>
  `This ${location.one} still has ${[devices && count(devices, "device"), people && count(people, "person", "people")]
    .filter(Boolean)
    .join(" and ")}. Move them first.`;
