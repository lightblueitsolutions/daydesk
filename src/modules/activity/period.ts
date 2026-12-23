import { shortDay } from "@/lib/formats";
import { daysAfter, isDate } from "./day";

export const periods = [
  ["today", "Today"],
  ["1", "1 day"],
  ["7", "7 days"],
  ["10", "10 days"],
  ["30", "30 days"],
  ["all", "All time"],
] as const;
export type PeriodKey = (typeof periods)[number][0];

/** From one day to another, both included. All time has neither. */
export type Period = { key: PeriodKey | "custom"; from: string | null; to: string | null };

/** A number of days ends yesterday, because today isn't over. */
export function periodOf(key: PeriodKey, today: string): Period {
  if (key === "today") return { key, from: today, to: today };
  if (key === "all") return { key, from: null, to: null };
  return { key, from: daysAfter(today, -Number(key)), to: daysAfter(today, -1) };
}

/** What an address asks for: one of the periods, or two days. Otherwise 7 days. */
export function periodAsked(asked: Partial<Record<"period" | "from" | "to", string | string[]>>, today: string) {
  const { from, to } = asked;
  if (isDate(from) && isDate(to) && from <= to && to <= today) return { key: "custom", from, to } satisfies Period;
  return periodOf(periods.find(([key]) => key === asked.period)?.[0] ?? "7", today);
}

export const addressOf = ({ key, from, to }: Period) =>
  new URLSearchParams(key === "custom" ? { from: from!, to: to! } : { period: key }).toString();

/** 1 Dec to 4 Dec. */
export const periodWords = ({ from, to }: { from: string; to: string }, today: string) =>
  [...new Set([from, to])].map((day) => shortDay(day, today)).join(" to ");

/** Reads the two boxes for any other period. */
export function daysTyped(typed: FormData, today: string): Period | { fields: Record<string, string> } {
  const [from, to] = [typed.get("from"), typed.get("to")];
  const wrong = (day: unknown) =>
    !isDate(day) ? "Choose a day." : day > today ? "Choose a day up to today." : undefined;
  const mistakes = Object.entries({ from: wrong(from), to: wrong(to) }).filter(([, mistake]) => mistake);
  if (mistakes.length) return { fields: Object.fromEntries(mistakes) as Record<string, string> };
  if (to! < from!) return { fields: { to: "Choose the first day or a later one." } };
  return { key: "custom", from: from as string, to: to as string };
}
