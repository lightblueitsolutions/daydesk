import "server-only";

import { cache } from "react";
import * as Sentry from "@sentry/nextjs";
import { asPerson, refusedWith, run, sessionEnded } from "@/lib/database/clients";
import { within } from "@/lib/within";
import { getMe } from "@/modules/me/data";
import {
  onABoard,
  onAPage,
  type Choices,
  type Look,
  type MyTab,
  type MyWork,
  type Project,
  type ProjectsPage,
  type Task,
  type TasksPage,
  type WorkHome,
  type WorkMenu,
} from "./work";
import type { BudgetsPage, ClientsPage, ProjectBudget, RatesPage } from "./billing";
import type { ChecksPage, Shown } from "./checks";
import {
  peopleAtOnce,
  type EstimatesPage,
  type ReportsPage,
  type Sheet,
  type SheetsPage,
  type UntaggedPage,
} from "./reconcile";
import type { TimerNow } from "./timer";
import type { ArchivePage, FieldsPage, OrgPerson, RecurringPage, TemplatesPage } from "./setup";

/** What the Work menu holds. Nothing for someone without a Work login. */
export const getWorkMenu = cache(async () => run<WorkMenu | null>(await asPerson(), "work_menu"));

/** The person's timer now, "ended" when nobody with a Work login is signed in, and nothing without an answer in time. */
export async function askTimer(): Promise<TimerNow | "ended" | undefined> {
  const asked = asPerson()
    .then(async (person) => (await run<TimerNow | null>(person, "my_timer")) ?? ("ended" as const))
    .catch((error) => {
      if (sessionEnded(error)) return "ended" as const;
      Sentry.captureException(error);
    });
  return within(2_000, asked);
}

/** Who opened a page of Work. Nobody when Work isn't theirs. */
export async function openWork() {
  const [me, menu] = await Promise.all([getMe(), getWorkMenu()]);
  return menu && me;
}

export const getProjects = async (page: number) => run<ProjectsPage>(await asPerson(), "projects_page", { page });

/** One project by its code. Nothing when the person may not see it. */
export const getProject = async (called: string) => run<Project | null>(await asPerson(), "project_page", { called });

export const getHome = async () => run<WorkHome>(await asPerson(), "work_home");

export const getMyWork = async (asked: { tab: MyTab; page: number }) => run<MyWork>(await asPerson(), "my_work", asked);

export const getTasks = async (asked: Look & { project?: string }) =>
  run<TasksPage>(await asPerson(), "tasks_page", {
    show: asked.show,
    page: asked.page,
    in_project: asked.project ?? null,
    on_board: asked.board ?? null,
    per_page: asked.view === "board" ? onABoard : onAPage,
    // Finished tasks would push the open ones off the first page, and stretch the dates of the Gantt view.
    open_first: asked.view === "board" || asked.view === "gantt",
  });

/** One task by its ID. Nothing when the person may not see it. */
export const getTask = async (called: string) => run<Task | null>(await asPerson(), "task_page", { called });

export const getChoices = cache(async () => run<Choices>(await asPerson(), "work_choices"));

export const getTemplates = async () => run<TemplatesPage>(await asPerson(), "templates_page", { with_content: true });

export const getRecurring = async (page: number) => run<RecurringPage>(await asPerson(), "recurrences_page", { page });

export const getFields = async () => run<FieldsPage>(await asPerson(), "fields_page");

export const getOrgChart = async () => run<OrgPerson[]>(await asPerson(), "org_chart");

/** Archived projects and tasks, the newest first. */
export const getArchive = async (page: number) => run<ArchivePage>(await asPerson(), "archive_page", { page });

/** What the task-vs-activity check found on one day. */
export const getChecks = async (asked: { day: string; show: Shown; page: number; size?: number }) =>
  run<ChecksPage>(await asPerson(), "checks_page", {
    on_day: asked.day,
    show: asked.show,
    page: asked.page,
    per_page: asked.size ?? onAPage,
  });

export const getEstimates = async (page: number) =>
  run<EstimatesPage>(await asPerson(), "estimates_page", { page, per_page: onAPage });

/** Worked time without a timer on one day. */
export const getUntagged = async (asked: { day: string; page: number }) =>
  run<UntaggedPage>(await asPerson(), "untagged_page", { on_day: asked.day, page: asked.page, per_page: peopleAtOnce });

/** One week of the person who asks, or of someone else. Nothing for those who have no timesheet, or none that the
 * person may read. */
export const getSheet = async (week: string, person?: string) =>
  run<Sheet | null>(await asPerson(), "timesheet_page", { week, person_id: person ?? null }).catch((error) => {
    if (refusedWith(error, "not_found")) return null;
    throw error;
  });

/** The timesheets of others. Nothing for an Employee, who has only their own. */
export const getSheets = async (asked: { week: string; page: number; size?: number }) =>
  run<SheetsPage>(await asPerson(), "timesheets_page", {
    week: asked.week,
    page: asked.page,
    per_page: asked.size ?? onAPage,
  }).catch((error) => {
    if (refusedWith(error, "not_yours")) return undefined;
    throw error;
  });

export const getReports = async (asked: { day: string; page: number }) =>
  run<ReportsPage>(await asPerson(), "reports_page", { on_day: asked.day, page: asked.page, per_page: onAPage });

export const getClients = async (asked: { page: number; archived: number }) =>
  run<ClientsPage>(await asPerson(), "clients_page", {
    page: asked.page,
    archived_page: asked.archived,
    per_page: onAPage,
  });

export const getRates = async (page: number) =>
  run<RatesPage>(await asPerson(), "rates_page", { page, per_page: onAPage });

/** The budget of one project. Nothing for someone whose role doesn't read it. */
export const getProjectBudget = async (code: string) =>
  run<ProjectBudget | null>(await asPerson(), "project_budget", { code });

export const getBudgets = async (asked: { page: number; chosen?: string }) =>
  run<BudgetsPage>(await asPerson(), "budgets_page", {
    page: asked.page,
    chosen: asked.chosen ?? null,
    per_page: onAPage,
  });
