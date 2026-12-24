import { deviceNumber } from "@/modules/devices/number";
import { every, type DeviceShots } from "@/modules/capture/capture";
import type { Device } from "@/modules/devices/device";

export type Shot = {
  id: string;
  at: string;
  device: string;
  screen: number;
  /** A link to the small picture, for 5 minutes. Nothing where the file store isn't set up. */
  small: string | null;
  blurred: boolean;
  idle: boolean;
  /** What was in front, when the device said so. */
  app: string | null;
  title: string | null;
};
/** One was due, but the screen was locked. */
export type Locked = { from: string; minutes: number; device: string };

/** One hour of a day, for a person or for a device whose pictures belong to nobody. */
export type ShotsDay = {
  choices: { key: string; name: string }[];
  /** A User ID or the number of a device. Not called `key`: React keeps that name for itself, and the page wouldn't get it. */
  who: string;
  name: string;
  time_zone: string;
  /** How many months screenshots are kept, when the day is longer ago than that. */
  expired: number | null;
  off: boolean;
  blur: boolean;
  /** Given to those who may see the capture settings. */
  setting: (Pick<DeviceShots, "level" | "minutes"> & { use: Device["use"]; location: string | null }) | null;
  hour: number | null;
  /** The minute of the clock at which this day began. */
  begins: number;
  /** The hours in which one was taken or due. */
  hours: { hour: number; shots: number }[];
  screens: { device: string; screen: number }[];
  shots: Shot[];
  locked: Locked[];
};

export const shotsPage = "/mon-shots";
export const shotsAddress = (who: string, day: string, hour?: number) =>
  `${shotsPage}?${new URLSearchParams({ who, day, ...(hour !== undefined && { hour: String(hour) }) })}`;

/** A User ID, or the number of a device. Nothing for anything else. */
export const whoFrom = (asked: unknown) =>
  typeof asked === "string" ? (/^[1-9]\d{7}$/.test(asked) ? asked : (deviceNumber(asked) ?? null)) : null;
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

const isCompany = (level: DeviceShots["level"]) => level === "company" || level === "default";

/** "company default 5 min", or "10 min, set for this person". */
export function frequencyWords({ level, minutes, location }: NonNullable<ShotsDay["setting"]>) {
  if (isCompany(level)) return `company default ${every(minutes)}`;
  const from = { person: "this person", device: "this device", role: "their role", location: location ?? "—" }[
    level as "person" | "device" | "role" | "location"
  ];
  return `${every(minutes)}, set for ${from}`;
}

/** Which setting switched something on or off, in brackets. Nothing for the company's own. `place` is a location. */
export function settingWords(setting: ShotsDay["setting"], place: string) {
  if (!setting || isCompany(setting.level)) return "";
  const from = {
    person: `person-level setting beats ${place}`,
    device: "this device's own setting",
    role: "setting of their role",
    location: `${setting.location} setting`,
  }[setting.level as "person" | "device" | "role" | "location"];
  return ` (${from})`;
}

/** "3 screenshots · DEV-019 (2 screens)". */
export function countWords(shots: number, screens: ShotsDay["screens"]) {
  const devices = [...new Set(screens.map(({ device }) => device))].map((device) => {
    const on = screens.filter((one) => one.device === device).length;
    return on > 1 ? `${device} (${on} screens)` : device;
  });
  return [`${shots} ${shots === 1 ? "screenshot" : "screenshots"}`, devices.join(", ")].filter(Boolean).join(" · ");
}

export const hourLabel = (hour: number) => String(hour).padStart(2, "0");
export const hourSpan = (hour: number) => `${hourLabel(hour)}:00–${hourLabel(hour + 1)}:00`;

/** What was in front, on the bar of its picture. */
export const barOf = ({ app, title, device }: Shot) => [app ?? device, title].filter(Boolean).join(" — ");
