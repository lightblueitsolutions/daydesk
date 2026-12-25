import { shortDay } from "@/lib/formats";
import type { Mark } from "@/ui/marks";

/** What a person or a device did on one day, in minutes. */
export type Figures = {
  state: "complete" | "partial" | "no_data";
  first_at: string | null;
  last_at: string | null;
  worked: number;
  /** Nothing on a day for which the company discards idle time. */
  idle: number | null;
  idle_discarded: boolean;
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
  /** The part of the worked time outside the shift. */
  extra: number;
  /** Nothing without a shift. */
  late: boolean | null;
  shift_from: string | null;
  shift_to: string | null;
};

type Mode = "background" | "interactive";
type Now = "working" | "idle" | "private" | "offline" | "not_in_account" | "not_started" | "no_device";

export type Listed = {
  number: string;
  name: string;
  title: string | null;
  mode: Mode;
  own_mode: boolean;
  location: string;
  area: string;
  devices: number;
  day: Figures | null;
  now: Now;
};
/** One page of the list. `monitored` counts everyone, and `found` those whose name matches the filter. */
export type People = { hidden: number; monitored: number; found: number; people: Listed[] };
export const peopleOnAPage = 50;

type Verdict = "productive" | "neutral" | "unproductive";
export type Slot = { minute: number; kind: Verdict | "idle" | "break" | "private" | "locked"; device: string | null };

/** Something that happened, at its minute of the day. */
export type DayMark = { minute: number; words: string };

export type PersonDay = Omit<Listed, "devices" | "now"> & {
  teams: string[];
  time_zone: string;
  /** The minute of the clock at which this day began for the person. What they did before it stands at the day's end. */
  begins: number;
  from_at: string;
  to_at: string;
  /** Minutes of Private time that the company allows in a day. */
  private_limit: number;
  slots: Slot[];
  hours: { hour: number; keys: number; clicks: number }[];
  /** An app stands here twice when devices with different profiles judge it differently. `by`: the list that decided, for those who
   * may see it; the company's own has no name. */
  apps: {
    name: string;
    site: boolean;
    verdict: Verdict;
    detail: string | null;
    seconds: number;
    by?: { list: string | null } | null;
  }[];
  /** What didn't fit in the list. */
  more_apps: { count: number; seconds: number } | null;
  /** Empty for a role that doesn't open devices. */
  devices:
    | {
        number: string;
        windows_name: string;
        device_use: "personal" | "multi_user" | "shared" | null;
        ownership: "company" | "employee" | null;
        seat_state: "ok" | "waiting" | "unassigned";
        last_seen_at: string | null;
      }[]
    | null;
  /** The alerts about this person that were raised that day. Nothing for a role without alerts, and on one's own day. */
  alerts: { at: string; type: string; rule: string | null }[] | null;
  /** What an Interactive person said they were doing while the device was idle. */
  answers: { from: string; to: string; answer: IdleAnswer; note: string | null }[];
  week: { day: string; worked: number | null; productive: number | null }[];
};
export type IdleAnswer = "meeting" | "phone_call" | "break" | "away";
export const idleAnswerWords: Record<IdleAnswer, string> = {
  meeting: "Meeting",
  phone_call: "Phone call",
  break: "Break",
  away: "Away from desk for work",
};

export { modeWords } from "@/modules/devices/device";
export const verdictWords = { productive: "Productive", neutral: "Neutral", unproductive: "Unproductive" };
export const nowWords: Record<Now, [Mark, string]> = {
  working: ["success", "Working"],
  idle: ["warning", "Idle"],
  private: ["offline", "Private time"],
  offline: ["offline", "Offline"],
  not_in_account: ["offline", "Not in work account"],
  not_started: ["offline", "Not started"],
  no_device: ["offline", "No device"],
};

/** The figures of a day that has any. A day without data shows no numbers, and never zero. */
export const known = (day: Figures | null) => (day && day.state !== "no_data" ? day : null);

/** Of the time worked. Nothing for a day without any, such as one of Private time only. */
export const productiveShare = ({ productive, worked }: { productive: number; worked: number }) =>
  worked ? `${Math.round((productive / worked) * 100)}%` : null;

/** Words a minute: 5 key presses are a word, over typing minutes only. Nothing under 5 of those. */
export const typingSpeed = ({ typing_keys, typing }: Pick<Figures, "typing_keys" | "typing">) =>
  typing < 5 ? null : Math.round(typing_keys / 5 / typing);

/** Clicks a minute, over the minutes in which the mouse was used. */
export const clickRate = ({ clicks, mouse }: Pick<Figures, "clicks" | "mouse">) =>
  mouse ? Math.round(clicks / mouse) : null;

/** What people typed and clicked over a period. */
export type Input = Pick<Figures, "keys" | "typing_keys" | "typing" | "clicks" | "mouse">;
type Named = { number: string; name: string; /** The first name. */ short: string };
/** One page of the list, and of everyone: whether there was any input, and the 12 who type fastest. */
export type Typed = {
  found: number;
  any: boolean;
  people: { number: string; name: string; title: string | null; input: Input | null }[];
  fastest: (Named & Pick<Input, "typing_keys" | "typing">)[];
};

/** The first name, or the whole one when somebody else there has the same. */
export const nameAmong = ({ number, name, short }: Named, people: Named[]) =>
  people.some((other) => other.number !== number && other.short === short) ? name : short;

const DAY = 86_400_000;

/** 2026-12-21, on the clock of that time zone. */
export const dateIn = (timeZone: string, moment = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(moment);

export const daysAfter = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

/** Mon 21 Dec. */
export function dayLabel(date: string, today: string) {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }).format(new Date(date));
  const label = `${weekday} ${shortDay(date, today)}`;
  return date === today ? `${label} (today)` : label;
}

/** Whether it is a real date, written as 2026-12-21. */
export const isDate = (text: unknown): text is string =>
  typeof text === "string" &&
  /^20\d\d-\d\d-\d\d$/.test(text) &&
  !Number.isNaN(Date.parse(text)) &&
  daysAfter(text, 0) === text;

/** The day an address asks for. Yesterday when it asks for none, or for one that can't be shown. */
export const chosenDay = (asked: string | string[] | undefined, today: string) =>
  isDate(asked) && asked <= today ? asked : daysAfter(today, -1);

/** The reader's today, or the day after when the address asks for it and it has begun somewhere on earth already. */
export const latestDay = (asked: string | string[] | undefined, today: string) =>
  isDate(asked) && asked > today && asked <= dateIn("Pacific/Kiritimati") ? asked : today;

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

/** How many minutes after the beginning of a day, for a minute of the clock. */
export const placeOf = (minute: number, begins: number) => (minute - begins + 1440) % 1440;

/**
 * From 07:00 to 23:00, or the whole day for someone who did anything outside that. A device left on isn't that. The whole day
 * runs from the minute at which it began for the person, so `to` can be 1560 for 2 in the night.
 */
export const hoursShown = (slots: Slot[], marks: DayMark[] = [], begins = 0) => {
  const isWhole =
    (begins > 7 * 60 && begins < 23 * 60) ||
    [...slots.filter(({ kind }) => kind !== "locked" && kind !== "idle"), ...marks].some(
      ({ minute }) => minute < 7 * 60 || minute >= 23 * 60,
    );
  if (!isWhole) return { from: 7 * 60, to: 23 * 60, axis: ["07:00", "10:00", "13:00", "16:00", "19:00", "23:00"] };
  const from = Math.floor(begins / 10) * 10;
  return {
    from,
    to: from + 1440,
    axis: [0, 6, 12, 18, 24].map((after) => clock(from ? (from + after * 60) % 1440 : after * 60)),
  };
};

/** The hours that have a column. The one in which a day ends and begins stands at its end. */
export const columnHours = ({ from, to }: { from: number; to: number }) =>
  // The column of 23:00 has its place too, as in the bar's last label.
  Array.from({ length: Math.min(24, (to - from) / 60 + 1) }, (_, n) => (Math.ceil(from / 60) + n) % 24);

/** The list, on the day that the person's page shows. */
export const backToPeople = (day?: string) => ({
  href: day ? `/mon-people?day=${day}` : "/mon-people",
  label: "People",
});

/** A User ID from an address. Nothing when nobody can have it. */
export const userNumber = (typed: string) => (/^[1-9]\d{7}$/.test(typed) ? typed : undefined);
