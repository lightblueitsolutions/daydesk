"use server";

import { redirect } from "next/navigation";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { count } from "@/lib/formats";
import { getWords } from "@/modules/company/mine";
import { change } from "@/modules/settings/server";
import { failed, wayBack, words } from "@/modules/sign-in/server";
import type { FormAnswer, SaveResult } from "@/ui/form";
import { dayInWeek, emptyDays, lastWorkingDay, sheetsAddress, type UntaggedLine } from "./reconcile";
import { noTimeNow } from "@/modules/private-time/private-time";
import { minutesOf } from "./timer";
import type { TaskName } from "./work";

const untagged = "/work-untagged";

/** The tasks that someone's time could belong to. */
export async function getTasksToTag(person: string): Promise<TaskName[] | { problem: string }> {
  try {
    return await run<TaskName[]>(await asPerson(), "tasks_to_tag", { person_id: person });
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(untagged));
    const { task } = await getWords();
    return { problem: failed(error, `Couldn't load the ${task.many}. Try again.`).problem! };
  }
}

/** Says that worked time without a timer belongs to a task. */
export async function tagTime(
  line: Pick<UntaggedLine, "person_id" | "from" | "to">,
  task: string,
): Promise<SaveResult> {
  const terms = await getWords();
  const saved = await change(
    untagged,
    "untagged_confirm",
    { person_id: line.person_id, from_at: line.from, to_at: line.to, task_id: task },
    {
      changed: { problem: `This time has a ${terms.task.one} already. Reload the page.` },
      not_open: { problem: `This ${terms.task.one} is archived. Pick another.` },
      not_yours: { problem: `This ${terms.task.one} isn't theirs to spend time on. Pick another.` },
      ...noTimeNow,
    },
  );
  return saved.ok ? { ok: true } : saved;
}

const lockedSheet = {
  submitted_already: { problem: "This week is submitted already. Reload the page." },
  not_yours: { problem: "Your role has no timesheet." },
};

/** What the person says about one day: time added by hand, or the time to confirm. */
export async function saveDay(day: string, typed: FormData): Promise<SaveResult> {
  const minutes = minutesOf(words(typed, "time"));
  if (minutes === undefined) return { ok: false, fields: { time: "Enter a time such as 7h 30m, or 0." } };
  const saved = await change(
    sheetsAddress({ week: day }),
    "timesheet_day_save",
    { day, minutes, note: words(typed, "note") },
    {
      ...lockedSheet,
      ...noTimeNow,
      "invalid: minutes": { fields: { time: "Enter up to 24 hours." } },
      "invalid: note": { fields: { note: "Use up to 200 letters." } },
      "invalid: day": { problem: "This day hasn't begun yet." },
    },
  );
  return saved.ok ? { ok: true } : saved;
}

/** Takes back what the person said about a day. */
export async function clearDay(day: string): Promise<SaveResult> {
  const saved = await change(
    sheetsAddress({ week: day }),
    "timesheet_day_save",
    { day, minutes: null, note: "" },
    lockedSheet,
  );
  return saved.ok ? { ok: true } : saved;
}

/** Sends a week to its approver. */
export async function submitSheet(week: string): Promise<SaveResult> {
  const saved = await change<number>(
    sheetsAddress({ week }),
    "timesheet_submit",
    { week },
    {
      ...lockedSheet,
      no_approver: { problem: "No approver is set for this role. Ask your admin." },
      not_over: { problem: `This week can be sent from ${dayInWeek(lastWorkingDay(week))}.` },
    },
    "Couldn't submit. Try again.",
  );
  if (!saved.ok) return saved;
  return saved.answer ? { ok: false, problem: emptyDays(saved.answer) } : { ok: true };
}

/** Approves timesheets, or gives one back with the reason. */
export async function decideSheets(ids: string[], approve: boolean, note = ""): Promise<SaveResult> {
  const saved = await change<number>(
    "/work-timesheets",
    "timesheet_decide",
    { sheets: ids, approve, note },
    {
      changed: { problem: "Someone else has decided about this. Reload the page." },
      not_yours: { problem: "Your role can't approve this." },
      "invalid: note": { fields: { note: "Say why, in up to 500 letters." } },
    },
  );
  return saved.ok
    ? { ok: true, ...(ids.length > 1 && { done: `${count(saved.answer, "timesheet")} approved` }) }
    : saved;
}

/** Sends the report of the day that the form was opened for. What was typed stays in the boxes. */
export async function sendReport(_: FormAnswer, typed: FormData): Promise<FormAnswer> {
  const boxes = { finished: words(typed, "finished"), blocked: words(typed, "blocked"), plan: words(typed, "plan") };
  const long = "Use up to 2,000 letters.";
  const saved = await change(
    "/work-eod",
    "self_report_save",
    { ...boxes, on_day: words(typed, "day") || null },
    {
      empty: { fields: { finished: "Write something first." } },
      "invalid: finished": { fields: { finished: long } },
      "invalid: blocked": { fields: { blocked: long } },
      "invalid: plan": { fields: { plan: long } },
      "invalid: day": { problem: "This day is over. Copy what you wrote and reload the page." },
      not_yours: { problem: "Your role has no daily report." },
      switched_off: { problem: "Your company has switched this report off." },
    },
  );
  if (saved.ok) return { typed: boxes, done: typed.get("manager") ? "Report sent to your manager" : "Report sent" };
  const { problem, fields } = saved;
  return { typed: boxes, problem, fields };
}
