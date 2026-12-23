"use server";

import { getWords } from "@/modules/company/mine";
import { change } from "@/modules/settings/server";
import { words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import type { TemplateBoard } from "./setup";

type Refusals = NonNullable<Parameters<typeof change>[3]>;

async function set(address: string, name: string, values: Record<string, unknown>, refusals?: Refusals) {
  const saved = await change(address, name, values, refusals);
  return (saved.ok ? { ok: true } : saved) satisfies SaveResult;
}

/** What someone typed as a list, one on each line or with commas. */
const listOf = (typed: string, between: RegExp) =>
  typed
    .split(between)
    .map((one) => one.trim())
    .filter(Boolean);

const templateRefusals: Refusals = {
  "invalid: name": { fields: { name: "Enter a name of 2 to 120 letters." } },
  "invalid: boards": { fields: { boards: "Give each board a name of up to 60 letters." } },
  "duplicate: boards": { fields: { boards: "Two boards have the same name." } },
  // words-ok: a code of the database
  "invalid: tasks": { fields: { boards: "Something in the lists doesn't fit. Check each line." } },
  // words-ok: a code of the database
  "limit_reached: tasks": { problem: "This is too big for a template. The most is 200 lines." },
  limit_reached: { problem: "There are 100 templates already. Remove one first." },
  not_yours: { problem: "Your role can't change templates." },
  changed: { problem: "Someone else changed this template meanwhile. Close this and open it again." },
};

/** Adds a template under the ID that its pop-up made, or changes the one that was shown. */
export const saveTemplate = async (
  id: string,
  shown: { changed_at?: string } | undefined,
  name: string,
  boards: TemplateBoard[],
) =>
  set(
    "/work-templates",
    "template_save",
    { template_id: id, is_new: !shown, typed: { name, boards, changed_at: shown?.changed_at } },
    templateRefusals,
  );
export const removeTemplate = async (id: string) =>
  set("/work-templates", "template_remove", { template_id: id }, templateRefusals);
export const templateFromProject = async (id: string, project: { id: string; code: string }, typed: FormData) =>
  set(
    `/project-${project.code}`,
    "template_from_project",
    { template_id: id, project_id: project.id, name: words(typed, "name") },
    templateRefusals,
  );

/** Makes a task repeat, or changes how it does. */
export async function saveRecurring(id: string, isNew: boolean, typed: FormData): Promise<SaveResult> {
  const { task } = await getWords();
  return set(
    "/work-recurring",
    "recurrence_save",
    {
      recurrence_id: id,
      is_new: isNew,
      typed: {
        task_id: words(typed, "task") || null,
        repeats: words(typed, "repeats"),
        on_day: words(typed, "on_day") || null,
        every_days: words(typed, "every_days") || null,
        ends_on: words(typed, "ends_on") || null,
      },
    },
    {
      // words-ok: a code of the database
      "invalid: task": { fields: { task: `This ${task.one} can't repeat now. Pick another.` } },
      already_added: { fields: { task: `This ${task.one} repeats already.` } },
      "invalid: on_day": { fields: { on_day: "Enter a day from 1 to 31." } },
      "invalid: every_days": { fields: { every_days: "Enter 1 to 365 days." } },
      "invalid: ends_on": { fields: { ends_on: "Pick today or a later day." } },
      not_yours: { problem: `Your role can't change this ${task.one}.` },
    },
  );
}
export const stopRecurring = async (id: string) => set("/work-recurring", "recurrence_stop", { recurrence_id: id });

const duplicate: Refusals = { "duplicate: name": { fields: { name: "This name is used already." } } };
const inUse = (what: string): Refusals => ({ in_use: { problem: `This ${what} is in use, so it can't be removed.` } });

/** Adds one of the company's own fields, or changes one. */
export async function saveField(id: string, isNew: boolean, typed: FormData): Promise<SaveResult> {
  const { project, task } = await getWords();
  return set(
    "/work-fields",
    "field_save",
    {
      field_id: id,
      is_new: isNew,
      typed: {
        name: words(typed, "name"),
        kind: words(typed, "kind"),
        choices: listOf(words(typed, "choices"), /\n/),
        projects: words(typed, "used_on") === "some" ? listOf(words(typed, "projects"), /[,\s]/) : null,
      },
    },
    {
      ...duplicate,
      "invalid: name": { fields: { name: "Enter a name of up to 60 letters." } },
      "invalid: choices": { fields: { choices: "Enter 1 to 100 different choices, one on each line." } },
      "in_use: choices": {
        fields: {
          choices: `Some ${task.many} have a choice that you took out. Put it back, or change it there first.`,
        },
      },
      // words-ok: a code of the database
      "invalid: projects": { fields: { projects: `Enter the codes of your ${project.many}, such as P001, P005.` } },
      limit_reached: { problem: "There are 50 fields already. Remove one first." },
    },
  );
}
export const removeField = async (id: string) => set("/work-fields", "field_remove", { field_id: id }, inUse("field"));

export const saveType = async (id: string, isNew: boolean, typed: FormData) =>
  set(
    "/work-fields",
    "task_type_save",
    { type_id: id, is_new: isNew, name: words(typed, "name") },
    {
      ...duplicate,
      "invalid: name": { fields: { name: "Enter a name of up to 30 letters." } },
      limit_reached: { problem: "There are 50 types already. Remove one first." },
    },
  );
export const removeType = async (id: string) =>
  set(
    "/work-fields",
    "task_type_remove",
    { type_id: id },
    { in_use: { problem: "This type is in use, maybe in a template, so it can't be removed." } },
  );

export const saveSkill = async (id: string, isNew: boolean, typed: FormData) =>
  set(
    "/work-fields",
    "skill_save",
    { skill_id: id, is_new: isNew, name: words(typed, "name") },
    {
      ...duplicate,
      "invalid: name": { fields: { name: "Enter a name of up to 60 letters." } },
      limit_reached: { problem: "There are 200 skills already. Remove one first." },
    },
  );
export const removeSkill = async (id: string) => set("/work-fields", "skill_remove", { skill_id: id });

export const restore = async (kind: "project" | "task", id: string) =>
  kind === "project"
    ? set("/work-org", "project_archive", { project_id: id, archived: false })
    : set("/work-org", "task_archive", { task_id: id, archived: false });
