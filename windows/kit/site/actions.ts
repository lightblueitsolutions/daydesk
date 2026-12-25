import type { Defaults } from "@/modules/defaults/defaults";
import type { Mode, PersonDetails } from "@/modules/people/data";
import type { SaveResult } from "@/ui/form";
import { detailsOf, keep, names } from "./state";

/**
 * What the pages of this trial save. Everything goes to the stand-in server, which tells the device as the site does.
 * Nothing else that the pages could ask for is here, see vite.config.ts.
 */
export async function openUser(id: string): Promise<PersonDetails> {
  return detailsOf(id);
}
export async function saveUser(person: { id: string }, typed: FormData): Promise<SaveResult> {
  await keep({ mode: { [names[Number(person.id)]!]: (typed.get("mode") || null) as Mode | null } });
  return { ok: true };
}
export async function saveDefaults(changes: Partial<Defaults>): Promise<SaveResult> {
  if (changes.idle_after) await keep({ idle: changes.idle_after });
  return { ok: true };
}
export async function switchRule(id: string, is_on: boolean): Promise<SaveResult> {
  await keep({ rules: { [id]: is_on } });
  return { ok: true };
}
