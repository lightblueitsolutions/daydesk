"use server";

import { redirect } from "next/navigation";
import { asPerson, DatabaseRefusal, run, sessionEnded } from "@/lib/database/clients";
import { count } from "@/lib/formats";
import { change } from "@/modules/settings/server";
import { failed, wayBack } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import {
  mostRows,
  problemWords,
  recalculated,
  verdictWords,
  type Candidate,
  type Entry,
  type Imported,
  type SheetRow,
  type Verdict,
} from "./list";
import { templateRows, templates } from "./templates";

// `list` is a team's or a profile's, and null for the company's own.
const page = "/mon-profiles";
const refusals = {
  limit_reached: { problem: "This list is full. 10,000 apps and websites is the most." },
  too_many_tries: { problem: "Too many changes at once. Try again in a minute." },
};
const tooLong = "Use at most 120 letters for a name.";
const nameRefusals = {
  ...refusals,
  limit_reached: { problem: "There are 100 profiles already, which is the most. Remove one first." },
  "invalid: name": { fields: { name: "Enter a name of 2 to 60 letters." } },
  "duplicate: name": { fields: { name: "There is a profile with this name already." } },
};
const appsAndSites = (amount: number) => count(amount, "app or website", "apps and websites");

/** Changes the group of one app or website, and every day that people see with it. */
export async function saveGroup(
  list: string | null,
  { kind, name, verdict }: Pick<Entry, "name" | "verdict"> & { kind: Entry["kind"] | null },
): Promise<SaveResult> {
  const result = await change<boolean>(
    page,
    "profile_save",
    { team: list, kind, name, verdict },
    {
      ...refusals,
      "invalid: name": { fields: { names: tooLong } },
    },
  );
  return result.ok ? { ok: true, done: `${name} → ${verdictWords[verdict]} · ${recalculated(result.answer)}` } : result;
}

/** Puts apps and websites on a list by hand, one on each line. Which of the two each is, the database works out. */
export async function addNames(list: string | null, typed: FormData): Promise<SaveResult> {
  const bad = (names: string): SaveResult => ({ ok: false, fields: { names } });
  const verdict = String(typed.get("verdict")) as Verdict;
  const names = String(typed.get("names"))
    .split("\n")
    .map((name) => name.trim());
  const rows = names.flatMap((name, at) => (name ? [{ row: at + 1, name: name.slice(0, 300), group: verdict }] : []));
  if (!rows.length) return bad("Enter an app or a website.");
  if (rows.length > mostRows) return bad("5,000 is the most at a time.");
  if (rows.length === 1) return saveGroup(list, { kind: null, name: rows[0]!.name, verdict });
  const result = await change<Imported>(page, "profile_import", { team: list, rows }, refusals);
  if (!result.ok) return result;
  const { saved, problems, recounted } = result.answer;
  const unread = problems.length && `${tooLong} Too long: line ${problems.map(({ row }) => row).join(", ")}.`;
  if (!saved) return bad(unread || "Enter an app or a website.");
  const words = `${appsAndSites(saved)} → ${verdictWords[verdict]} · ${recalculated(recounted)}`;
  return unread ? { ok: true, unfinished: `${unread} Everything else is added: ${words}.` } : { ok: true, done: words };
}

/** Takes an app or website off a list. */
export async function removeName(list: string | null, { kind, name }: Entry): Promise<SaveResult> {
  const result = await change<{ verdict: Verdict | null; recounted: boolean }>(
    page,
    "profile_remove",
    { team: list, kind, name },
    refusals,
  );
  if (!result.ok) return result;
  const { verdict, recounted } = result.answer;
  // Whoever has a profile follows their own team there, so no one word fits all of them.
  const now = verdict && `now ${verdictWords[verdict].toLowerCase()}`;
  return { ok: true, done: [`${name} removed`, now, recalculated(recounted)].filter(Boolean).join(" · ") };
}

/** Adds what a template has and the list doesn't. */
export async function fillFromTemplate(list: string | null, typed: FormData): Promise<SaveResult> {
  const template = templates.find(({ id }) => id === typed.get("template"));
  if (!template) return { ok: false, fields: { template: "Choose a template." } };
  const result = await change<Imported>(
    page,
    "profile_import",
    { team: list, rows: templateRows(template), only_new: true },
    refusals,
  );
  if (!result.ok) return result;
  const { saved, kept, recounted } = result.answer;
  if (!saved) return { ok: true, done: "Everything in this template is on the list already" };
  return {
    ok: true,
    done: [`${appsAndSites(saved)} added`, kept && `${kept} stayed as they were`, recalculated(recounted)]
      .filter(Boolean)
      .join(" · "),
  };
}

export async function startList(team: string): Promise<SaveResult> {
  return change(page, "profile_start", { team }, refusals);
}

/** Makes a profile: empty, from a template, or as a copy of a list. */
export async function createProfile(typed: FormData): Promise<SaveResult & { id?: string }> {
  const [from, of] = String(typed.get("from")).split(" ");
  const template = from === "template" && templates.find(({ id }) => id === of);
  const result = await change<string>(
    page,
    "profile_create",
    {
      called: String(typed.get("name")),
      copy_of: from === "list" ? of : null,
      rows: template ? templateRows(template) : [],
    },
    nameRefusals,
  );
  return result.ok ? { ok: true, id: result.answer } : result;
}

export const renameProfile = async (profile: string, typed: FormData): Promise<SaveResult> =>
  change(page, "profile_rename", { profile, called: String(typed.get("name")) }, nameRefusals);

export const removeProfile = async (profile: string): Promise<SaveResult> =>
  change(page, "profile_end", { profile }, refusals);

/** Everyone whom a profile can be given to. */
export async function peopleFor(profile: string): Promise<{ people: Candidate[] } | { problem: string }> {
  try {
    return { people: await run<Candidate[]>(await asPerson(), "profile_people", { profile }) };
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(page));
    if (error instanceof DatabaseRefusal && error.code === "not_found")
      return { problem: "Someone else has removed this profile. Reload the page." };
    return { problem: failed(error, "Couldn't open the people. Try again.").problem! };
  }
}

/** Only those who change are named, so that nobody undoes what someone else did meanwhile. */
export async function savePeople(profile: string, given: string[], taken: string[]): Promise<SaveResult> {
  return change(
    page,
    "profile_people_save",
    { profile, given, taken },
    {
      ...refusals,
      "invalid: people": { problem: "Someone you ticked has left. Close this and open it again." },
    },
  );
}

/** Takes in the rows of a spreadsheet. Those that can't be read are named, and the rest is saved. */
export async function importList(list: string | null, rows: SheetRow[]): Promise<SaveResult> {
  const result = await change<Imported>(page, "profile_import", { team: list, rows }, refusals);
  if (!result.ok) return result;
  const { saved, problems, recounted } = result.answer;
  if (!saved) return { ok: false, fields: { file: problemWords(problems) } };
  const words = `${count(saved, "row")} · ${recalculated(recounted)}`;
  return problems.length
    ? { ok: true, unfinished: `${problemWords(problems)} Everything else is imported: ${words}.` }
    : { ok: true, done: `Imported ${words}` };
}
