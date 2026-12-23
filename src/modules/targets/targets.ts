import type { Mark } from "@/ui/marks";

export const targetLevels = ["person", "team", "role"] as const;
export type TargetLevel = (typeof targetLevels)[number];

/** Someone's hours in the last whole week, with what is expected of them. */
export type HoursLine = {
  number: string;
  name: string;
  title: string | null;
  worked: number | null;
  productive: number | null;
  worked_target: number | null;
  productive_target: number | null;
};

/** A monthly target for finishing tasks, and how it goes. */
export type Goal = {
  who: string;
  level: TargetLevel;
  words: string;
  on_time: number;
  late: number;
  missed: number;
  status: "on_track" | "behind" | "at_risk";
};

type Named = { id: string; name: string };
/** What someone has now. */
export type TargetNow = {
  for: TargetLevel;
  who: string;
  worked_hours: number | null;
  productive_hours: number | null;
  tasks: string | null;
};
export type TargetsPage = {
  may_edit: boolean;
  week: string;
  month: string;
  found: number;
  goals_found: number;
  /** The same for everyone on the page, or nothing. */
  worked_target: number | null;
  productive_target: number | null;
  hours: HoursLine[];
  goals: (Goal & { id: string })[];
  choices: Record<TargetLevel, Named[]> | null;
  now: TargetNow[];
};
export const targetsOnAPage = 50;

export const goalStates: Record<Goal["status"], [string, Mark]> = {
  on_track: ["On track", "success"],
  behind: ["Behind", "warning"],
  at_risk: ["At risk", "danger"],
};
export const goalLevel = ({ level, who }: Pick<Goal, "level" | "who">) => (level === "role" ? `Role: ${who}` : who);

export const targetsPage = "/mon-targets";
export const targetsAddress = ({ page = 1, goals = 1 }) => {
  const asked = new URLSearchParams({
    ...(page > 1 && { page: `${page}` }),
    ...(goals > 1 && { goals: `${goals}` }),
  });
  return asked.size ? `${targetsPage}?${asked}` : targetsPage;
};

/** 45h, for a whole number of hours, and 37.5h. */
export const hourWords = (minutes: number) => `${+(minutes / 60).toFixed(2)}h`;

/** "target 45h worked, 32h productive", when everyone has the same. */
export function commonWords({
  worked_target,
  productive_target,
}: Pick<TargetsPage, "worked_target" | "productive_target">) {
  const parts = [
    worked_target && `${hourWords(worked_target)} worked`,
    productive_target && `${hourWords(productive_target)} productive`,
  ].filter(Boolean);
  return parts.length ? ` (target ${parts.join(", ")})` : "";
}

/** How much of a target is reached, in percent and at most 100. Nothing without one. */
export const reached = (done: number | null, wanted: number | null) =>
  wanted ? Math.min(100, ((done ?? 0) / wanted) * 100) : undefined;

/** What the boxes start with: what this person, team or role has now. */
export const targetNow = (now: TargetNow[], level: TargetLevel, who: string) =>
  now.find((one) => one.for === level && one.who.toLowerCase() === who.trim().toLowerCase());
