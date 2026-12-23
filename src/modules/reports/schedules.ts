import type { Format, ReportName } from "./reports";

/** Reports that are sent by themselves. */
export const repeats = [
  { value: "daily", label: "Daily 08:00" },
  { value: "weekly", label: "Weekly, Mondays 08:30" },
  { value: "monthly", label: "Monthly, day 1" },
] as const;
export type Repeats = (typeof repeats)[number]["value"];
export const repeatWords = (asked: Repeats) => repeats.find(({ value }) => value === asked)!.label;

export type Schedule = {
  id: string;
  report: ReportName;
  repeats: Repeats;
  format: Format;
  /** Whose it is, when it is someone else's. */
  owner: string | null;
  to: string[];
};
export type SchedulesPage = {
  schedules: Schedule[];
  /** Those that this person may open, and so may send. */
  reports: ReportName[];
  me: { id: string; name: string; email: string };
};

export const formatWords: Record<Format, string> = { xlsx: "Excel", pdf: "PDF" };
