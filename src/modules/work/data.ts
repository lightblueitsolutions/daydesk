import "server-only";

import { cache } from "react";
import { asPerson, run } from "@/lib/database/clients";
import { getMe } from "@/modules/me/data";
import type { Choices, Filter, Project, ProjectsPage, Task, TasksPage, WorkMenu } from "./work";

/** What the Work menu holds. Nothing for someone without a Work login. */
export const getWorkMenu = cache(async () => run<WorkMenu | null>(await asPerson(), "work_menu"));

/** Who opened a page of Work. Nobody when Work isn't theirs. */
export async function openWork() {
  const [me, menu] = await Promise.all([getMe(), getWorkMenu()]);
  return menu && me;
}

export const getProjects = async (page: number) => run<ProjectsPage>(await asPerson(), "projects_page", { page });

/** One project by its code. Nothing when the person may not see it. */
export const getProject = async (called: string) => run<Project | null>(await asPerson(), "project_page", { called });

export const getTasks = async (asked: { show: Filter; page: number; project?: string; board?: string }) =>
  run<TasksPage>(await asPerson(), "tasks_page", {
    show: asked.show,
    page: asked.page,
    in_project: asked.project ?? null,
    on_board: asked.board ?? null,
  });

/** One task by its ID. Nothing when the person may not see it. */
export const getTask = async (called: string) => run<Task | null>(await asPerson(), "task_page", { called });

export const getChoices = async () => run<Choices>(await asPerson(), "work_choices");
