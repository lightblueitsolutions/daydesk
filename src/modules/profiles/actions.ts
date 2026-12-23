"use server";

import { count } from "@/lib/formats";
import { change } from "@/modules/settings/server";
import type { SaveResult } from "@/ui/form";
import { problemWords, recalculated, verdictWords, type Entry, type Imported, type SheetRow } from "./list";

const page = "/mon-profiles";
const refusals = {
  limit_reached: { problem: "This list is full. 10,000 apps and websites is the most." },
  too_many_tries: { problem: "Too many changes at once. Try again in a minute." },
};

/** Changes the group of one app or website, and every day that people see with it. */
export async function saveGroup(
  team: string | null,
  { kind, name, verdict }: Omit<Entry, "differs">,
): Promise<SaveResult> {
  const result = await change<boolean>(page, "profile_save", { team, kind, name, verdict }, refusals);
  return result.ok ? { ok: true, done: `${name} → ${verdictWords[verdict]} · ${recalculated(result.answer)}` } : result;
}

export async function startList(team: string): Promise<SaveResult> {
  return change(page, "profile_start", { team }, refusals);
}

/** Takes in the rows of a spreadsheet. Those that can't be read are named, and the rest is saved. */
export async function importList(team: string | null, rows: SheetRow[]): Promise<SaveResult> {
  const result = await change<Imported>(page, "profile_import", { team, rows }, refusals);
  if (!result.ok) return result;
  const { saved, problems, recounted } = result.answer;
  if (!saved) return { ok: false, fields: { file: problemWords(problems) } };
  const words = `${count(saved, "row")} · ${recalculated(recounted)}`;
  return problems.length
    ? { ok: true, unfinished: `${problemWords(problems)} Everything else is imported: ${words}.` }
    : { ok: true, done: `Imported ${words}` };
}
