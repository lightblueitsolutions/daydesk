import { every, type PcShots } from "@/modules/capture/capture";
import type { Pc } from "@/modules/pcs/pc";

export type Shot = {
  id: string;
  at: string;
  pc: string;
  screen: number;
  /** A link to the small picture, for 5 minutes. Nothing where the file store isn't set up. */
  small: string | null;
  blurred: boolean;
  idle: boolean;
  /** What was in front, when the PC said so. */
  app: string | null;
  title: string | null;
};
/** One was due, but the screen was locked. */
export type Locked = { from: string; minutes: number; pc: string };

/** One hour of a day, for a person or for a PC whose pictures belong to nobody. */
export type ShotsDay = {
  choices: { key: string; name: string }[];
  /** A User ID or the number of a PC. Not called `key`: React keeps that name for itself, and the page wouldn't get it. */
  who: string;
  name: string;
  time_zone: string;
  /** How many months screenshots are kept, when the day is longer ago than that. */
  expired: number | null;
  off: boolean;
  blur: boolean;
  /** Given to those who may see the capture settings. */
  setting: (Pick<PcShots, "level" | "minutes"> & { use: Pc["use"]; location: string | null }) | null;
  hour: number | null;
  /** The minute of the clock at which this day began. */
  begins: number;
  /** The hours in which one was taken or due. */
  hours: { hour: number; shots: number }[];
  screens: { pc: string; screen: number }[];
  shots: Shot[];
  locked: Locked[];
};

export const shotsPage = "/mon-shots";
export const shotsAddress = (who: string, day: string, hour?: number) =>
  `${shotsPage}?${new URLSearchParams({ who, day, ...(hour !== undefined && { hour: String(hour) }) })}`;

/** A User ID, or the number of a PC. Nothing for anything else. */
export const whoFrom = (asked: unknown) =>
  typeof asked === "string" && /^([1-9]\d{7}|PC-\d{3,6})$/.test(asked) ? asked : null;
export const hourFrom = (asked: unknown) =>
  typeof asked === "string" && /^(1?\d|2[0-3])$/.test(asked) ? Number(asked) : null;

/**
 * The working day, or all 24 hours when something was taken outside it, or an hour outside it is open. Those run from the
 * first full hour of the day for the person, so `to` can be 25 for 1 in the night.
 */
export const hoursShown = (hours: ShotsDay["hours"], open: number | null, begins = 0) =>
  (begins > 7 * 60 && begins < 19 * 60) ||
  hours.some(({ hour, shots }) => (shots > 0 || hour === open) && (hour < 7 || hour > 18))
    ? { from: Math.ceil(begins / 60) % 24, to: (Math.ceil(begins / 60) % 24) + 23 }
    : { from: 7, to: 18 };

const isCompany = (level: PcShots["level"]) => level === "company" || level === "default";

/** "company default 5 min", or "10 min, set for this person". */
export function frequencyWords({ level, minutes, location }: NonNullable<ShotsDay["setting"]>) {
  if (isCompany(level)) return `company default ${every(minutes)}`;
  const from = { person: "this person", pc: "this PC", role: "their role", location: location ?? "—" }[
    level as "person" | "pc" | "role" | "location"
  ];
  return `${every(minutes)}, set for ${from}`;
}

/** Which setting switched something on or off, in brackets. Nothing for the company's own. `place` is a location. */
export function settingWords(setting: ShotsDay["setting"], place: string) {
  if (!setting || isCompany(setting.level)) return "";
  const from = {
    person: `person-level setting beats ${place}`,
    pc: "this PC's own setting",
    role: "setting of their role",
    location: `${setting.location} setting`,
  }[setting.level as "person" | "pc" | "role" | "location"];
  return ` (${from})`;
}

/** "3 screenshots · PC-019 (2 screens)". */
export function countWords(shots: number, screens: ShotsDay["screens"]) {
  const pcs = [...new Set(screens.map(({ pc }) => pc))].map((pc) => {
    const on = screens.filter((one) => one.pc === pc).length;
    return on > 1 ? `${pc} (${on} screens)` : pc;
  });
  return [`${shots} ${shots === 1 ? "screenshot" : "screenshots"}`, pcs.join(", ")].filter(Boolean).join(" · ");
}

export const hourLabel = (hour: number) => String(hour).padStart(2, "0");
export const hourSpan = (hour: number) => `${hourLabel(hour)}:00–${hourLabel(hour + 1)}:00`;

/** What was in front, on the bar of its picture. */
export const barOf = ({ app, title, pc }: Shot) => [app ?? pc, title].filter(Boolean).join(" — ");
