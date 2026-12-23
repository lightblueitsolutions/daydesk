"use server";

import { redirect } from "next/navigation";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { getWords } from "@/modules/company/mine";
import { change } from "@/modules/settings/server";
import { failed, wayBack, words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import type { Limited } from "./checks";

const home = "/work-check";
const notYours = { not_yours: { problem: "Your role can't change this." } };
const wrongApp = { "invalid: name": { fields: { name: "Enter an app or website of up to 120 letters." } } };

/** Accepts one flag this once, or puts what it is about on the expected list of its task. */
export async function decideFlag(id: string, choice: "accept_once" | "add_to_list"): Promise<SaveResult> {
  const { task } = await getWords();
  const saved = await change(
    home,
    "check_decide",
    { check_id: id, choice },
    {
      ...notYours,
      decided_already: { problem: "Someone else has decided about this. Reload the page." },
      limit_reached: { problem: `This ${task.one} expects 100 already. That is the most.` },
    },
  );
  return saved.ok ? { ok: true } : saved;
}

/** What may have limits of its own: teams and people for an Admin, and the open tasks that the person may change. */
export async function getLimits(): Promise<Limited[] | { problem: string }> {
  try {
    return await run<Limited[]>(await asPerson(), "check_limits_list");
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(home));
    return { problem: failed(error, "Couldn't load the limits. Try again.").problem! };
  }
}

/** The limits of one of them. An empty box follows the next level. */
export async function saveLimits(kind: Limited["kind"], typed: FormData): Promise<SaveResult> {
  const [long, short] = ["long", "short"].map((box) => (words(typed, box) ? Number(words(typed, box)) : null));
  const [wrongLong, wrongShort] = ["Enter 1 to 120 minutes, or nothing.", "Enter 1 to 60 minutes, or nothing."];
  if (!Number.isInteger(long ?? 1)) return { ok: false, fields: { long: wrongLong! } };
  if (!Number.isInteger(short ?? 1)) return { ok: false, fields: { short: wrongShort! } };
  const saved = await change(
    home,
    "check_limits_save",
    { kind, record_id: words(typed, "record"), long_minutes: long, short_minutes: short },
    {
      ...notYours,
      "invalid: long": { fields: { long: wrongLong! } },
      "invalid: short": { fields: { short: wrongShort! } },
    },
  );
  return saved.ok ? { ok: true } : saved;
}

/** The whole expected list of a project, one name on each line. */
export async function saveExpected(project: { id: string; code: string }, typed: FormData): Promise<SaveResult> {
  const saved = await change(
    `/project-${project.code}`,
    "expected_save",
    { project_id: project.id, names: words(typed, "names").split(/\r?\n/) },
    { ...notYours, "invalid: names": { fields: { names: "Use up to 100 lines of up to 120 letters each." } } },
  );
  return saved.ok ? { ok: true } : saved;
}

/** Puts one app or website on the list of a task, or takes it off. */
export async function changeExpected(
  task: { id: string; code: string },
  name: string,
  putOn: boolean,
): Promise<SaveResult> {
  const saved = await change(
    `/task-${task.code}`,
    "expected_change",
    { task_id: task.id, name, put_on: putOn },
    { ...notYours, ...wrongApp, limit_reached: { problem: "There are 100 already. That is the most." } },
  );
  return saved.ok ? { ok: true } : saved;
}
