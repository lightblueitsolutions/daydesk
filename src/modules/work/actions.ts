"use server";

import { redirect } from "next/navigation";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { fileStoreIsSetUp, uploadLink, viewLink } from "@/lib/file-store/store";
import { getWords } from "@/modules/company/mine";
import { change } from "@/modules/settings/server";
import { failed, wayBack, words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import { hoursToMinutes, type Status } from "./work";

type Refusals = NonNullable<Parameters<typeof change>[3]>;

/** The code of what was added, or what to fix. */
export type Added = { ok: true; code: string } | Extract<SaveResult, { ok: false }>;

const picked = (typed: FormData, name: string) => words(typed, name) || null;

async function projectRefusals(): Promise<Refusals> {
  const { project } = await getWords();
  return {
    "invalid: name": { fields: { name: "Enter a name of 2 to 120 letters." } },
    "invalid: code": { fields: { code: "Use 2 to 10 letters and digits, such as P010." } },
    "duplicate: code": { fields: { code: "That code is already used." } },
    "invalid: parent": { fields: { parent: `This would put the ${project.one} under itself. Pick another.` } },
    "invalid: client": { fields: { client: "This client was removed. Pick another." } },
    // words-ok: a code of the database
    "invalid: team": { fields: { team: "You can't use this one now. Pick another." } },
    "invalid: owner": { fields: { owner: "This person can't own it now. Pick another." } },
    "invalid: start_on": { fields: { start_on: "Enter a date." } },
    "invalid: due_on": { fields: { due_on: "The due date is before the start." } },
    "invalid: boards": { fields: { boards: "Give each board a name of up to 60 letters." } },
    "duplicate: boards": { fields: { boards: "Two boards have the same name." } },
    "in_use: boards": { fields: { boards: "A board that isn't empty can't be removed." } },
    not_yours: { problem: `Your role can't change this ${project.one}.` },
  };
}

async function taskRefusals(): Promise<Refusals> {
  const { project, task } = await getWords();
  return {
    "invalid: title": { fields: { title: "Enter a title of up to 200 letters." } },
    "invalid: description": { fields: { description: "This is too long. Shorten it to 20,000 letters." } },
    // words-ok: a code of the database
    "invalid: project": { fields: { project: `This ${project.one} isn't open to you now. Pick another.` } },
    "invalid: board": { fields: { board: "This board was removed. Pick another." } },
    "invalid: type": { fields: { type: "This type was removed. Pick another." } },
    "invalid: assignee": { fields: { assignee: "This person can't get it now. Pick another." } },
    "invalid: start_on": { fields: { start_on: "Enter a date." } },
    "invalid: due_on": { fields: { due_on: "The due date is before the start." } },
    "invalid: estimate": { fields: { estimate: "Enter hours, such as 2 or 1.5." } },
    "invalid: labels": { fields: { labels: "Use up to 20 labels of up to 30 letters each." } },
    "invalid: parent": { fields: { parent: `This can't be the parent now. Pick another.` } },
    not_yours: { problem: `Your role can't change this ${task.one}.` },
  };
}

/** Adds a project under the ID that its pop-up made, so that sending it twice adds it once. */
export async function addProject(id: string, typed: FormData): Promise<Added> {
  const saved = await change<string>(
    "/work-projects",
    "project_save",
    {
      project_id: id,
      is_new: true,
      typed: {
        name: words(typed, "name"),
        code: words(typed, "code"),
        parent_id: picked(typed, "parent"),
        client_id: picked(typed, "client"),
        team_id: picked(typed, "team"),
        start_on: picked(typed, "start_on"),
        due_on: picked(typed, "due_on"),
        is_billable: typed.has("is_billable"),
      },
    },
    await projectRefusals(),
  );
  return saved.ok ? { ok: true, code: saved.answer } : saved;
}

export async function saveProject(id: string, code: string, typed: FormData): Promise<SaveResult> {
  const ids = typed.getAll("board_id").map(String);
  const names = typed.getAll("board").map((name) => String(name).trim());
  const saved = await change(
    `/project-${code}`,
    "project_save",
    {
      project_id: id,
      is_new: false,
      typed: {
        name: words(typed, "name"),
        status: words(typed, "status"),
        parent_id: picked(typed, "parent"),
        client_id: picked(typed, "client"),
        team_id: picked(typed, "team"),
        owner_id: picked(typed, "owner"),
        start_on: picked(typed, "start_on"),
        due_on: picked(typed, "due_on"),
        is_billable: typed.has("is_billable"),
        boards: names.map((name, place) => ({ id: ids[place] || null, name })),
      },
    },
    await projectRefusals(),
  );
  return saved.ok ? { ok: true } : saved;
}

export async function archiveProject(id: string, code: string, archived: boolean): Promise<SaveResult> {
  const saved = await change(
    `/project-${code}`,
    "project_archive",
    { project_id: id, archived },
    await projectRefusals(),
  );
  return saved.ok ? { ok: true } : saved;
}

const wrongEstimate: Extract<SaveResult, { ok: false }> = {
  ok: false,
  fields: { estimate: "Enter hours, such as 2 or 1.5." },
};

/** Adds a task under the ID that its pop-up made, so that sending it twice adds it once. */
export async function addTask(id: string, typed: FormData): Promise<Added> {
  const estimate = hoursToMinutes(words(typed, "estimate"));
  if (estimate === undefined) return wrongEstimate;
  const saved = await change<string>(
    "/work-tasks",
    "task_save",
    {
      task_id: id,
      is_new: true,
      typed: {
        title: words(typed, "title"),
        project_id: picked(typed, "project"),
        board_id: picked(typed, "board"),
        type_id: picked(typed, "type"),
        assignee_id: picked(typed, "assignee"),
        priority: words(typed, "priority"),
        due_on: picked(typed, "due_on"),
        estimate_min: estimate,
      },
    },
    await taskRefusals(),
  );
  return saved.ok ? { ok: true, code: saved.answer } : saved;
}

export async function addSubtask(
  id: string,
  parent: { id: string; code: string },
  assignee: string,
  title: string,
): Promise<SaveResult> {
  const saved = await change(
    `/task-${parent.code}`,
    "task_save",
    { task_id: id, is_new: true, typed: { title, parent_id: parent.id, assignee_id: assignee } },
    await taskRefusals(),
  );
  return saved.ok ? { ok: true } : saved.fields ? { ok: false, problem: Object.values(saved.fields)[0] } : saved;
}

export async function saveTask(id: string, code: string, typed: FormData): Promise<SaveResult> {
  const estimate = hoursToMinutes(words(typed, "estimate"));
  if (estimate === undefined) return wrongEstimate;
  const labels = words(typed, "labels")
    .split(",")
    .map((label) => label.trim())
    .filter(Boolean);
  const saved = await change(
    `/task-${code}`,
    "task_save",
    {
      task_id: id,
      is_new: false,
      typed: {
        title: words(typed, "title"),
        description: words(typed, "description"),
        board_id: picked(typed, "board"),
        type_id: picked(typed, "type"),
        assignee_id: picked(typed, "assignee"),
        priority: words(typed, "priority"),
        start_on: picked(typed, "start_on"),
        due_on: picked(typed, "due_on"),
        estimate_min: estimate,
        labels,
        is_billable: typed.has("is_billable"),
      },
    },
    await taskRefusals(),
  );
  return saved.ok ? { ok: true } : saved;
}

async function changeTask(code: string, name: string, values: Record<string, unknown>): Promise<SaveResult> {
  const saved = await change(`/task-${code}`, name, values, await taskRefusals());
  return saved.ok ? { ok: true } : saved;
}

export const moveTask = async (id: string, code: string, to: Status) =>
  changeTask(code, "task_move", { task_id: id, to_status: to });
export const setParent = async (id: string, code: string, typed: FormData) =>
  changeTask(code, "task_save", { task_id: id, is_new: false, typed: { parent_id: picked(typed, "parent") } });
export const watchTask = async (id: string, code: string, watching: boolean) =>
  changeTask(code, "task_watch", { task_id: id, watching });
export const archiveTask = async (id: string, code: string, archived: boolean) =>
  changeTask(code, "task_archive", { task_id: id, archived });

export async function addComment(
  id: string,
  task: { id: string; code: string },
  said: string,
  mentioned: string[],
): Promise<SaveResult> {
  const saved = await change(
    `/task-${task.code}`,
    "comment_add",
    { comment_id: id, task_id: task.id, words: said, mentioned },
    { "invalid: words": { problem: "Shorten the comment to 5,000 letters." } },
  );
  return saved.ok ? { ok: true } : saved;
}

const noStore = "Files aren't available on preview links.";
const fileProblem = "Couldn't attach the file. Try again.";

/** Where the browser may put a file, for the next 5 minutes. */
export async function startFile(
  id: string,
  task: { id: string; code: string },
  file: { name: string; size: number; type: string },
): Promise<{ link: string } | { problem: string }> {
  if (!fileStoreIsSetUp()) return { problem: noStore };
  const type = file.type || "application/octet-stream";
  const started = await change<string>(
    `/task-${task.code}`,
    "file_start",
    { file_id: id, task_id: task.id, called: file.name, bytes: file.size, kind: type },
    {
      too_large: { problem: "File too large. Maximum 25 MB." },
      limit_reached: { problem: "200 files are attached already. That is the most." },
      "invalid: file": { problem: "This file is empty." },
    },
  );
  return started.ok
    ? { link: uploadLink(started.answer, type, file.size) }
    : { problem: started.problem ?? fileProblem };
}

/** Shows a file that has arrived whole. */
export async function finishFile(id: string, code: string): Promise<SaveResult> {
  const saved = await change(`/task-${code}`, "file_arrived", { file_id: id });
  return saved.ok ? { ok: true } : { ok: false, problem: fileProblem };
}

/** A link that saves one file on the person's computer. */
export async function openFile(id: string, code: string): Promise<{ link: string } | { problem: string }> {
  if (!fileStoreIsSetUp()) return { problem: noStore };
  try {
    const file = await run<{ path: string; name: string } | null>(await asPerson(), "file_open", { file_id: id });
    return file
      ? { link: viewLink(file.path, file.name) }
      : { problem: "Someone else has removed this. Reload the page." };
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(`/task-${code}`));
    return { problem: failed(error, "Couldn't open the file. Try again.").problem! };
  }
}
