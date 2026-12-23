import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import { fileStoreIsSetUp, viewLink } from "@/lib/file-store/store";
import type { Shot, ShotsDay } from "./shots";

type Stored = Omit<ShotsDay, "shots"> & { shots: (Omit<Shot, "small"> & { thumb_path: string })[] };

/**
 * One hour of screenshots with a link to each small picture. Without `who` it is the first person in the list. Nothing
 * when the signed-in person may not see them, and no `key` when there is nobody to show.
 */
export async function getShotsDay(who: string | null, day: string, hour: number | null) {
  const found = await run<Stored | { choices: []; key?: undefined } | null>(await asPerson(), "shots_day", {
    who,
    on_day: day,
    hour,
  });
  if (!found?.key) return found as null | { choices: []; key?: undefined };
  const ready = fileStoreIsSetUp();
  const shots = found.shots.map(({ thumb_path, ...shot }) => ({ ...shot, small: ready ? viewLink(thumb_path) : null }));
  return { ...found, shots } satisfies ShotsDay;
}
