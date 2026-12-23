"use server";

import { redirect } from "next/navigation";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { fileStoreIsSetUp, uploadLink, viewLink } from "@/lib/file-store/store";
import { getWords } from "@/modules/company/mine";
import { change } from "@/modules/settings/server";
import { failed, wayBack, words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import {
  boardsAsSent,
  hoursToMinutes,
  onlyChanged,
  tasksAddress,
  type Look,
  type projectBoxes,
  type Status,
  type taskBoxes,
} from "./work";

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
    "invalid: first_task_after": { fields: { first_task_after: "Enter a number of days, such as 0." } },
    already_added: { problem: `This ${project.one} was created already, with its first code. Close this to see it.` },
    has_time: { problem: `This ${project.one} has logged time. Archive it instead.` },
    has_children: {
      problem: `This ${project.one} has sub-${project.many}. Move or delete them first. Some may be archived, or not open to you.`,
    },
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
    "repeats: parent": {
      fields: { parent: `This ${task.one} repeats, so it can't go under another. Stop repeating it first.` },
    },
    "invalid: fields": { problem: "A field was removed or moved elsewhere. Close this and try again." },
    "invalid: blocked_by": { fields: { blocked_by: `This ${task.one} isn't open to you now. Pick another.` } },
    circle: { fields: { blocked_by: `This would make the ${task.one} depend on itself.` } },
    "invalid: words": { problem: "Enter up to 200 letters." },
    limit_reached: { problem: "There are 100 items already. That is the most." },
    not_done: { problem: `This ${task.one} isn't done any more. Reload the page.` },
    "invalid: due_in": { fields: { due_in: "Enter a number of days, such as 3." } },
    // words-ok: a code of the database
    already_added: {
      problem: `This ${task.one} was created already, in its first ${project.one}. Close this to see it.`,
    },
    not_yours: { problem: `Your role can't change this ${task.one}.` },
  };
}

/**
 * Adds a project under the ID that its pop-up made, so that sending it twice adds it once. With a template it gets a copy
 * of what that holds.
 */
export async function addProject(id: string, typed: FormData): Promise<Added> {
  const template = picked(typed, "template");
  const saved = await change<string>(
    "/work-projects",
    template ? "template_apply" : "project_save",
    {
      project_id: id,
      ...(template ? { template_id: template } : { is_new: true }),
      typed: {
        ...(template && { first_task_after: words(typed, "first_task_after") }),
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

/** Changes a project. `shown` is what the form held at first: only what differs from it is saved. */
export async function saveProject(
  id: string,
  code: string,
  shown: ReturnType<typeof projectBoxes>,
  typed: FormData,
): Promise<SaveResult> {
  const ids = typed.getAll("board_id").map(String);
  const boards = typed.getAll("board").map((name, place) => ({ id: ids[place] || null, name: String(name).trim() }));
  const saved = await change(
    `/project-${code}`,
    "project_save",
    {
      project_id: id,
      is_new: false,
      typed: {
        ...onlyChanged(
          {
            name: words(typed, "name"),
            status: words(typed, "status"),
            parent_id: picked(typed, "parent"),
            client_id: picked(typed, "client"),
            team_id: picked(typed, "team"),
            owner_id: picked(typed, "owner"),
            start_on: picked(typed, "start_on"),
            due_on: picked(typed, "due_on"),
            is_billable: typed.has("is_billable"),
          },
          shown,
        ),
        ...boardsAsSent(boards, shown.boards),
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

export async function deleteProject(id: string): Promise<SaveResult> {
  const saved = await change("/work-projects", "project_delete", { project_id: id }, await projectRefusals());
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
        due_in: picked(typed, "due_in"),
        estimate_min: estimate,
        ...(typed.has("status") && { status: words(typed, "status") }),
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

/** Changes a task, in the same way as a project. */
export async function saveTask(
  id: string,
  code: string,
  shown: ReturnType<typeof taskBoxes>,
  typed: FormData,
): Promise<SaveResult> {
  const estimate = hoursToMinutes(words(typed, "estimate"));
  if (estimate === undefined) return wrongEstimate;
  const labels = words(typed, "labels")
    .split(",")
    .map((label) => label.trim())
    .filter(Boolean);
  const fields = Object.fromEntries(Object.keys(shown.fields).map((field) => [field, picked(typed, `own-${field}`)]));
  const wrongValues = Object.keys(fields).map((field) => [
    `invalid: own ${field}`,
    { fields: { [`own-${field}`]: "This doesn't fit. Pick from the list, or enter a number such as 1250 or 12.5." } },
  ]);
  const saved = await change(
    `/task-${code}`,
    "task_save",
    {
      task_id: id,
      is_new: false,
      typed: onlyChanged(
        {
          title: words(typed, "title"),
          // A browser sends each new line as two letters.
          description: words(typed, "description").replaceAll("\r\n", "\n") || null,
          board_id: picked(typed, "board"),
          type_id: picked(typed, "type"),
          assignee_id: picked(typed, "assignee"),
          priority: words(typed, "priority"),
          start_on: picked(typed, "start_on"),
          due_on: picked(typed, "due_on"),
          estimate_min: estimate,
          labels,
          is_billable: typed.has("is_billable"),
          fields: onlyChanged(fields, shown.fields),
        },
        { ...shown, fields: {} },
      ),
    },
    { ...(await taskRefusals()), ...Object.fromEntries(wrongValues) },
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
export const addDependency = async (id: string, code: string, typed: FormData) =>
  changeTask(code, "dependency_add", { task_id: id, blocked_by_id: picked(typed, "blocked_by") });
export const removeDependency = async (id: string, code: string, blocker: string) =>
  changeTask(code, "dependency_remove", { task_id: id, blocked_by_id: blocker });
export const addChecklistItem = async (id: string, task: { id: string; code: string }, said: string) =>
  changeTask(task.code, "checklist_item_add", { item_id: id, task_id: task.id, words: said });
export const tickChecklistItem = async (id: string, code: string, done: boolean) =>
  changeTask(code, "checklist_item_tick", { item_id: id, done });
export const removeChecklistItem = async (id: string, code: string) =>
  changeTask(code, "checklist_item_remove", { item_id: id });
export const giveFeedback = async (id: string, code: string, score: number) =>
  changeTask(code, "task_feedback", { task_id: id, score });
export const watchTask = async (id: string, code: string, watching: boolean) =>
  changeTask(code, "task_watch", { task_id: id, watching });
export const archiveTask = async (id: string, code: string, archived: boolean) =>
  changeTask(code, "task_archive", { task_id: id, archived });

export const markFavourite = async (id: string, favourite: boolean): Promise<SaveResult> => {
  const saved = await change("/work-my", "task_favourite", { task_id: id, favourite });
  return saved.ok ? { ok: true } : saved;
};

/** Keeps the way a list of tasks looks now. The same name again takes the place of the older one. */
export async function saveView(
  id: string,
  place: { path: string; project?: string },
  { view, show, board }: Look,
  typed: FormData,
): Promise<SaveResult> {
  const saved = await change(
    tasksAddress(place.path, { view, show, board }),
    "saved_view_save",
    {
      view_id: id,
      typed: { name: words(typed, "name"), layout: view, show, project_id: place.project, board_id: board },
    },
    {
      "invalid: name": { fields: { name: "Enter a name of up to 60 letters." } },
      "invalid: board": { problem: "This board was removed. Reload the page." },
      limit_reached: { problem: "You have 30 saved views, which is the most. Remove one first." },
    },
  );
  return saved.ok ? { ok: true } : saved;
}

export async function removeView(id: string, path: string): Promise<SaveResult> {
  const saved = await change(path, "saved_view_remove", { view_id: id });
  return saved.ok ? { ok: true } : saved;
}

/** Adds a comment, and says how many people it told. */
export async function addComment(
  id: string,
  task: { id: string; code: string },
  said: string,
  mentioned: string[],
): Promise<SaveResult> {
  const saved = await change<number>(
    `/task-${task.code}`,
    "comment_add",
    { comment_id: id, task_id: task.id, words: said, mentioned },
    { "invalid: words": { problem: "Shorten the comment to 5,000 letters." } },
  );
  if (!saved.ok) return saved;
  if (saved.answer) return { ok: true, done: "Comment posted · mentioned people are notified" };
  return { ok: true, done: /@\p{L}/u.test(said) ? "Comment posted · nobody was notified" : "Comment posted" };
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
