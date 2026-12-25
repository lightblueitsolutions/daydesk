import type { Modules } from "@/modules/me/modules";
import type { ReportName } from "@/modules/reports/reports";
import type { Words } from "@/modules/words/words";
import type { IconName } from "@/ui/icon";
import { toolNames, type ToolName } from "./activity";
import { reportModules, toolsFor } from "./tools";

/** What decides which tools answer this person. The database asks the same again with each call. */
export type Allowed = {
  has: Modules;
  rights: string[];
  /** They have a Work login. */
  works: boolean;
  /** Their role is one that looks after others. An Employee sees only their own day, whatever else their role allows. */
  others: boolean;
  /** Their role may change something. */
  changes: boolean;
  /** The reports that they may open. */
  reports: ReportName[];
};

const needs: Partial<Record<ToolName, string>> = {
  working_now: "monitoring.view",
  people_on_day: "monitoring.view",
  person_on_day: "monitoring.view",
  list_alerts: "alerts.view",
  run_report: "reports.view",
};

/** What a question about others is answered with. */
const aboutOthers: ToolName[] = ["working_now", "people_on_day", "person_on_day", "list_alerts", "run_report"];

/** The tools that do something for this person. An assistant sees the others too, and is refused. */
export const toolsOf = (words: Words, { has, rights, works, others, changes, reports }: Allowed) =>
  toolsFor(words, has).filter(
    ({ name, of, changes: writes }) =>
      (!needs[name] || rights.includes(needs[name])) &&
      (of !== "work" || works) &&
      (name !== "list_timesheets" || others) &&
      (!writes || changes) &&
      (name !== "run_report" || reports.length > 0),
  );

/** What each tool does, for the person who reads the page. */
export const abilities = (words: Words, reports: number): Record<ToolName, string> => {
  const { task, project, location, team } = words;
  return {
    about_me: "Your name, role and company, and today's date there",
    my_work: `Your own ${task.many}: open, done, watched and favourites`,
    list_projects: `The ${project.many} that you can see, with status and dates`,
    read_project: `Owner, ${team.one}, client, dates and status of one ${project.one}`,
    list_tasks: `All that you can see, or those that are due this week or overdue`,
    read_task: "Its details, steps, comments and history",
    list_timesheets: "The timesheets of a week, with their status",
    working_now: `Who is active, idle or away at each ${location.one}`,
    people_on_day: "Everyone's working time on one day",
    person_on_day: "When someone worked, and with which apps and sites",
    list_alerts: "New, disputed and resolved alerts about people and devices",
    run_report: `Any of your ${reports} reports, over up to a year`,
    add_task: "With a person, a due day, a priority and an estimate",
    change_task: "Its name, status, person, days, priority or estimate",
    add_comment: `Under a ${task.one}, in your name`,
    start_timer: `On one of your ${task.many}`,
    stop_timer: "The one that is running",
  };
};

/** What no assistant can do, whoever connected it. */
export const never = (has: Modules) => [
  "Delete anything",
  "Change settings, roles or people",
  "Approve or decide anything",
  ...(has.monitoring ? ["See screenshots, recordings, printed pages or live view"] : []),
  "See more than you can see yourself",
];

type Idea = {
  id: string;
  group: IdeaGroup;
  icon: IconName;
  title: string;
  /** What to say. A part in [square brackets] is for the person to fill in. */
  say: string;
  uses: ToolName[];
  reports?: ReportName[];
};
export const ideaGroups = [
  ["day", "Start the day"],
  ["people", "People"],
  ["work", "Work"],
  ["reports", "Reports"],
  ["change", "Get things done"],
] as const satisfies readonly (readonly [string, string])[];
export type IdeaGroup = (typeof ideaGroups)[number][0];

/** Questions that the tools can answer, for the page. Each names what it needs, and shows only to people who have that. */
const allIdeas = ({ task, project, location }: Words): Idea[] => [
  {
    id: "briefing",
    group: "day",
    icon: "sun",
    title: "Morning briefing",
    say: `Give me yesterday in DayDesk in five lines: who worked and for how long, new alerts, and overdue ${task.many}.`,
    uses: ["people_on_day", "list_alerts", "list_tasks"],
  },
  {
    id: "now",
    group: "day",
    icon: "clock",
    title: "Who is working now",
    say: `Who is active, idle or away in DayDesk right now? Show it for each ${location.one}.`,
    uses: ["working_now"],
  },
  {
    id: "plan",
    group: "day",
    icon: "checkbox",
    title: "My plan for today",
    say: `Look at my open ${task.many} in DayDesk and suggest an order for today. Put what is due first on top.`,
    uses: ["my_work"],
  },
  {
    id: "alerts",
    group: "day",
    icon: "bell",
    title: "New alerts",
    say: "Group the new alerts in DayDesk by person, and tell me which three to look at first and why.",
    uses: ["list_alerts"],
  },
  {
    id: "late",
    group: "people",
    icon: "history",
    title: "Late starts",
    say: "Who started late yesterday in DayDesk? Show when each shift began, when the person started and the difference.",
    uses: ["people_on_day"],
  },
  {
    id: "compare",
    group: "people",
    icon: "compare",
    title: "This week against last week",
    say: "Compare worked and productive time per person in DayDesk for this week and last week. Put the biggest changes first.",
    uses: ["run_report"],
    reports: ["productivity"],
  },
  {
    id: "person",
    group: "people",
    icon: "user",
    title: "One person's day",
    say: "How did [name]'s day go yesterday in DayDesk? Tell me the start, the end, and where most of the time went.",
    uses: ["people_on_day", "person_on_day"],
  },
  {
    id: "apps",
    group: "people",
    icon: "window",
    title: "Where the time goes",
    say: "Which apps and websites took the most time last week in DayDesk? Show the ten biggest with their hours.",
    uses: ["run_report"],
    reports: ["apps"],
  },
  {
    id: "overdue",
    group: "work",
    icon: "warning",
    title: "What is late",
    say: `List the overdue ${task.many} in DayDesk by person, the oldest first, and say how many days late each one is.`,
    uses: ["list_tasks"],
  },
  {
    id: "project",
    group: "work",
    icon: "folder",
    title: `How a ${project.one} is doing`,
    say: `How is ${project.one} [P001] doing in DayDesk? Tell me what is done, what is late and what comes next.`,
    uses: ["read_project", "list_tasks"],
  },
  {
    id: "catch-up",
    group: "work",
    icon: "message",
    title: `Catch up on a ${task.one}`,
    say: `Read ${task.one} [P001-TSK-001] in DayDesk with its comments. What was decided, and what is still open?`,
    uses: ["read_task"],
  },
  {
    id: "sheets",
    group: "work",
    icon: "calendar",
    title: "Timesheets to chase",
    say: "Whose timesheets for last week aren't approved yet in DayDesk? Write a short, friendly reminder that I can send.",
    uses: ["list_timesheets"],
  },
  {
    id: "week",
    group: "reports",
    icon: "document",
    title: "One page for the week",
    say: "Write one page about last week from DayDesk for our management: attendance, hours worked, productivity, and what needs attention.",
    uses: ["run_report"],
    reports: ["attendance", "productivity"],
  },
  {
    id: "estimates",
    group: "reports",
    icon: "chart",
    title: "Estimates against real time",
    say: `Which ${task.many} took much longer than estimated this month in DayDesk? Do you see a pattern?`,
    uses: ["run_report"],
    reports: ["estimates"],
  },
  {
    id: "budgets",
    group: "reports",
    icon: "receipt",
    title: "Budgets at risk",
    say: `Run the budget report in DayDesk for this month. Which ${project.many} are close to their limit or over it?`,
    uses: ["run_report"],
    reports: ["budgets"],
  },
  {
    id: "prints",
    group: "reports",
    icon: "layers",
    title: "Yesterday's printing",
    say: "Run the print report in DayDesk for yesterday. Which were the five largest jobs, and who printed them?",
    uses: ["run_report"],
    reports: ["prints"],
  },
  {
    id: "notes",
    group: "change",
    icon: "plus",
    title: `Notes into ${task.many}`,
    say: `Turn these notes into DayDesk ${task.many} with a person and a due day each. Show me the list, and whom you couldn't find, before you add anything: [paste your notes]`,
    uses: ["add_task", "people_on_day"],
  },
  {
    id: "own-notes",
    group: "change",
    icon: "plus",
    title: `Notes into my ${task.many}`,
    say: `Turn these notes into DayDesk ${task.many} for me, with a due day each. Show me the list before you add anything: [paste your notes]`,
    uses: ["add_task"],
  },
  {
    id: "move",
    group: "change",
    icon: "swap",
    title: "Move the due days",
    say: `Move all my ${task.many} in DayDesk that are due today to tomorrow, except the urgent ones. Ask me before you change them.`,
    uses: ["my_work", "change_task"],
  },
  {
    id: "update",
    group: "change",
    icon: "message",
    title: "Write an update",
    say: `Add a comment to ${task.one} [P001-TSK-001] in DayDesk that says where it stands: [what happened]`,
    uses: ["add_comment"],
  },
  {
    id: "timer",
    group: "change",
    icon: "play",
    title: "Start my timer",
    say: `Start my timer in DayDesk on the ${task.one} about [a few words of its name].`,
    uses: ["my_work", "start_timer"],
  },
];

export function ideasFor(words: Words, allowed: Allowed): (Idea & { with: string[] })[] {
  const mine = toolsOf(words, allowed).map(({ name }) => name);
  const names = toolNames(words);
  return allIdeas(words)
    .filter(
      ({ uses, reports = [] }) =>
        uses.every((tool) => mine.includes(tool)) &&
        (allowed.others || !uses.some((tool) => aboutOthers.includes(tool))) &&
        reports.every(
          (name) => allowed.reports.includes(name) && reportModules[name].every((module) => allowed.has[module]),
        ),
    )
    .filter(({ id }, _, all) => id !== "own-notes" || !all.some((one) => one.id === "notes"))
    .map((idea) => ({ ...idea, with: idea.uses.map((tool) => names[tool]) }));
}

/** One of each group in turn, so that the first few are of every kind. */
export const mixed = <Idea extends { group: string }>(ideas: Idea[]) =>
  ideas
    .map((idea, place) => ({ idea, turn: ideas.slice(0, place).filter(({ group }) => group === idea.group).length }))
    .sort((one, other) => one.turn - other.turn)
    .map(({ idea }) => idea);
