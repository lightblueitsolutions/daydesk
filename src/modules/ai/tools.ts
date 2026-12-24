import { z } from "zod";
import { alertTabs } from "@/modules/alerts/alerts";
import type { Modules } from "@/modules/me/modules";
import { aboutReports, reportNames, type ReportName } from "@/modules/reports/reports";
import type { Words } from "@/modules/words/words";
import { toolNames, type ToolName } from "./activity";

/**
 * Everything that an assistant can do, in the company's own words. The names stay the same for everyone, because an
 * assistant keeps them. Each is a line in the database's app.ai_tools, which decides what it runs. Nothing here deletes,
 * sends, pays, changes a setting or shows a picture of a screen.
 */
type Tool = { name: ToolName; of?: keyof Modules; title: string; about: string; changes?: true; takes: z.ZodRawShape };

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe("A day, as YYYY-MM-DD.");
const page = z.number().int().min(1).max(100_000).optional().describe("Which page of a long list. The first is 1.");
const person = z.string().regex(/^\d+$/).max(20).describe("A person's User ID, which is a number.");
const short = (about: string) => z.string().min(1).max(200).describe(about);

/** What a company must have bought for a report, as app.report_modules has it. */
export const reportModules: Record<ReportName, (keyof Modules)[]> = {
  attendance: ["monitoring"],
  worked: ["monitoring"],
  productivity: ["monitoring"],
  apps: ["monitoring"],
  input: ["monitoring"],
  alerts: ["monitoring"],
  tasktime: ["work"],
  recon: ["monitoring", "work"],
  timesheets: ["work"],
  estimates: ["work"],
  budgets: ["work"],
  targets: ["monitoring"],
  completion: ["work"],
  prints: ["monitoring"],
  usb: ["monitoring"],
  live: ["monitoring"],
  private: ["monitoring"],
  devices: ["monitoring"],
};

/** The tools for the modules that the company has bought. */
export function toolsFor(words: Words, has: Modules = { monitoring: true, work: true }): Tool[] {
  const names = toolNames(words);
  const { task, project, area, location } = words;
  const code = short(`The ID of the ${task.one}, such as P001-TSK-001.`);
  const projectCode = short(`The ID of the ${project.one}, such as P001.`);
  const reports = aboutReports(words);
  const offered = reportNames.filter((name) => reportModules[name].every((module) => has[module]));
  const details = {
    description: z.string().max(20_000).optional().describe(`What the ${task.one} is about.`),
    assignee: person.optional().describe("The User ID of the person who should do it."),
    priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
    start_on: day.nullable().optional(),
    due_on: day.nullable().optional(),
    estimate_min: z
      .number()
      .int()
      .min(0)
      .max(600_000)
      .nullable()
      .optional()
      .describe("How long it should take, in minutes."),
  };
  const tools: Omit<Tool, "title">[] = [
    {
      name: "about_me",
      about: `Who the person is: name, User ID, role, company, ${has.work ? "today's date there, and the timer that is running" : "and today's date there"}.`,
      takes: {},
    },
    {
      name: "my_work",
      of: "work",
      about: `The person's own ${task.many}: open, done, watched or favourites.`,
      takes: { tab: z.enum(["open", "done", "watching", "favourites"]).optional(), page },
    },
    {
      name: "list_projects",
      of: "work",
      about: `The ${project.many} that the person can see, with their status and dates.`,
      takes: { page },
    },
    {
      name: "read_project",
      of: "work",
      about: `One ${project.one}: its owner, ${words.team.one}, client, dates, status and what it is a part of.`,
      takes: { project: projectCode },
    },
    {
      name: "list_tasks",
      of: "work",
      about: `The ${task.many} that the person can see: all, their own, due this week or overdue.`,
      takes: {
        show: z.enum(["all", "mine", "week", "overdue"]).optional(),
        project: projectCode.optional(),
        page,
      },
    },
    {
      name: "read_task",
      of: "work",
      about: `One ${task.one} with its details, steps, comments and history.`,
      takes: { task: code },
    },
    {
      name: "list_timesheets",
      of: "work",
      about: "The timesheets of a week, for the people whom the person can see.",
      takes: { day: day.describe("Any day of that week, as YYYY-MM-DD."), page },
    },
    {
      name: "working_now",
      of: "monitoring",
      about: `Who is active, idle or away at this moment, among the people whom the person can see: up to 50 at each ${location.one}. Name one ${location.one} to page through all of its people.`,
      takes: { location: short(`The name of a ${location.one}.`).optional(), page },
    },
    {
      name: "people_on_day",
      of: "monitoring",
      about: `Each person's working time on one day, with their ${area.one} and ${location.one}. It also finds a User ID by name.`,
      takes: { day, find: short("A part of a name.").optional(), page },
    },
    {
      name: "person_on_day",
      of: "monitoring",
      about: "One person's day: when they worked, and with which apps and sites.",
      takes: { person, day },
    },
    {
      name: "list_alerts",
      of: "monitoring",
      about: "Alerts about the people and devices that the person can see.",
      takes: { tab: z.enum(alertTabs.map(([tab]) => tab) as [string, ...string[]]).optional(), page },
    },
    {
      name: "run_report",
      about: `A report over some days, a year at most. ${offered
        .map((name) => `${name}: ${reports[name][0]} (${reports[name][1]})`)
        .join(". ")}. The person's role decides which ones open.`,
      takes: {
        report: z.enum(offered),
        from: day,
        to: day,
        person: person.optional(),
        ...(has.work && { project: projectCode.optional() }),
        page,
      },
    },
    {
      name: "add_task",
      of: "work",
      about: `Adds a ${task.one} in the person's name. Whoever is to do it is told. Without an assignee it is the person's own.`,
      changes: true,
      takes: { title: short(`What the ${task.one} is called.`), project: projectCode.optional(), ...details },
    },
    {
      name: "change_task",
      of: "work",
      about: `Changes a ${task.one}. Only what is given changes.`,
      changes: true,
      takes: {
        task: code,
        title: short("Its new name.").optional(),
        status: z.enum(["todo", "in_progress", "in_review", "done"]).optional(),
        ...details,
      },
    },
    {
      name: "add_comment",
      of: "work",
      about: `Writes a comment under a ${task.one} in the person's name. Others can read it at once.`,
      changes: true,
      takes: { task: code, words: z.string().min(1).max(5000) },
    },
    {
      name: "start_timer",
      of: "work",
      about: `Starts the person's timer on a ${task.one}. One that runs on another ${task.one} stops.`,
      changes: true,
      takes: { task: code },
    },
    { name: "stop_timer", of: "work", about: "Stops the person's running timer.", changes: true, takes: {} },
  ];
  return tools.filter(({ of }) => !of || has[of]).map((tool) => ({ ...tool, title: names[tool.name] }));
}

/** Why something wasn't done, for the assistant to pass on. */
export function whyNot(refused: string, detail?: string) {
  const [reason, box] = [refused.split(":")[0]!, refused.includes(":") ? refused.split(": ")[1] : detail];
  const words: Record<string, string> = {
    not_found: "There is nothing with this name or number that this person can see.",
    forbidden: "This person's role doesn't allow this.",
    not_yours: "This person can see it, but may not change it.",
    not_running: "No timer is running.",
    private_time: "Private time is on. No time can be logged until the person ends it on their computer.",
    invalid: box
      ? `"${box}" can't be used like this. Check it and try again.`
      : "Something in it can't be read. Check it.",
    changed: "Someone else changed it at the same moment. Read it again first.",
  };
  return words[reason] ?? `DayDesk refused this: ${refused}.`;
}
