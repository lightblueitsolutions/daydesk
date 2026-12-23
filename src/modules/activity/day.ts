import type { Mark } from "@/ui/marks";

/** What a person or a PC did on one day, in minutes. */
export type Figures = {
  state: "complete" | "partial" | "no_data";
  first_at: string | null;
  last_at: string | null;
  worked: number;
  idle: number;
  /** A part of idle. */
  break: number;
  private: number;
  productive: number;
  unproductive: number;
  keys: number;
  typing_keys: number;
  typing: number;
  clicks: number;
  mouse: number;
};

type Mode = "background" | "interactive";
type Now = "working" | "idle" | "private" | "offline" | "not_in_account" | "not_started" | "no_pc";

export type Listed = {
  number: string;
  name: string;
  title: string | null;
  mode: Mode;
  own_mode: boolean;
  location: string;
  area: string;
  pcs: number;
  day: Figures | null;
  now: Now;
};
/** One page of the list. `monitored` counts everyone, and `found` those whose name matches the filter. */
export type People = { hidden: number; monitored: number; found: number; people: Listed[] };
export const peopleOnAPage = 50;

type Verdict = "productive" | "neutral" | "unproductive";
export type Slot = { minute: number; kind: Verdict | "idle" | "break" | "private" | "locked"; pc: string | null };

export type PersonDay = Omit<Listed, "pcs" | "now"> & {
  teams: string[];
  time_zone: string;
  slots: Slot[];
  hours: { hour: number; keys: number; clicks: number }[];
  apps: { name: string; site: boolean; verdict: Verdict; detail: string | null; seconds: number }[];
  /** What didn't fit in the list. */
  more_apps: { count: number; seconds: number } | null;
  /** Empty for a role that doesn't open PCs. */
  pcs:
    | {
        number: string;
        windows_name: string;
        pc_use: "personal" | "multi_user" | "shared" | null;
        ownership: "company" | "employee" | null;
        seat_state: "ok" | "waiting" | "unassigned";
        last_seen_at: string | null;
      }[]
    | null;
  week: { day: string; worked: number | null; productive: number | null }[];
};

export const modeWords = { background: "Background", interactive: "Interactive" };
export const verdictWords = { productive: "Productive", neutral: "Neutral", unproductive: "Unproductive" };
export const nowWords: Record<Now, [Mark, string]> = {
  working: ["success", "Working"],
  idle: ["warning", "Idle"],
  private: ["offline", "Private time"],
  offline: ["offline", "Offline"],
  not_in_account: ["offline", "Not in work account"],
  not_started: ["offline", "Not started"],
  no_pc: ["offline", "No PC"],
};

/** The figures of a day that has any. A day without data shows no numbers, and never zero. */
export const known = (day: Figures | null) => (day && day.state !== "no_data" ? day : null);

/** Of the time worked. Nothing for a day without any, such as one of Private time only. */
export const productiveShare = ({ productive, worked }: { productive: number; worked: number }) =>
  worked ? `${Math.round((productive / worked) * 100)}%` : null;

/** Words a minute: 5 key presses are a word, over typing minutes only. Nothing under 5 of those. */
export const typingSpeed = ({ typing_keys, typing }: Figures) =>
  typing < 5 ? null : Math.round(typing_keys / 5 / typing);

/** Clicks a minute, over the minutes in which the mouse was used. */
export const clickRate = ({ clicks, mouse }: Figures) => (mouse ? Math.round(clicks / mouse) : null);

const DAY = 86_400_000;

/** 2026-12-21, on the clock of that time zone. */
export const dateIn = (timeZone: string, moment = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(moment);

export const daysAfter = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

/** Mon 21 Dec. With the year when it isn't this one's. */
export function dayLabel(date: string, today: string) {
  const words = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(new Date(date));
  const year = date.slice(0, 4) === today.slice(0, 4) ? "" : ` ${date.slice(0, 4)}`;
  const label = `${words({ weekday: "short" })} ${words({ day: "numeric" })} ${words({ month: "short" })}${year}`;
  return date === today ? `${label} (today)` : label;
}

/** The day an address asks for. Yesterday when it asks for none, or for one that can't be shown. */
export function chosenDay(asked: string | string[] | undefined, today: string) {
  const real =
    typeof asked === "string" &&
    /^20\d\d-\d\d-\d\d$/.test(asked) &&
    !Number.isNaN(Date.parse(asked)) &&
    daysAfter(asked, 0) === asked;
  return real && asked <= today ? asked : daysAfter(today, -1);
}

/** The days to choose from: today and the 30 before it, and the chosen one when it is older. */
export function daysToChoose(chosen: string, today: string) {
  const days = Array.from({ length: 31 }, (_, ago) => daysAfter(today, ago - 30));
  return chosen < days[0]! ? [chosen, ...days] : days;
}

/** 09:02, for a minute of the day. */
export const clock = (minute: number) =>
  [Math.floor(minute / 60), minute % 60].map((part) => String(part).padStart(2, "0")).join(":");

/** 09:02, for a moment. */
export const clockIn = (moment: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(moment),
  );

/** From 07:00 to 23:00, or the whole day for someone who did anything outside that. A PC left on isn't that. */
export const hoursShown = (slots: Slot[]) =>
  slots.some(({ minute, kind }) => (minute < 7 * 60 || minute >= 23 * 60) && kind !== "locked" && kind !== "idle")
    ? { from: 0, to: 24, axis: ["00:00", "06:00", "12:00", "18:00", "24:00"] }
    : { from: 7, to: 23, axis: ["07:00", "10:00", "13:00", "16:00", "19:00", "23:00"] };

/** The list, on the day that the person's page shows. */
export const backToPeople = (day?: string) => ({
  href: day ? `/mon-people?day=${day}` : "/mon-people",
  label: "People",
});

/** A User ID from an address. Nothing when nobody can have it. */
export const userNumber = (typed: string) => (/^[1-9]\d{7}$/.test(typed) ? typed : undefined);
