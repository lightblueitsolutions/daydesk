import type { Device } from "@/modules/devices/device";

/** The levels in the order in which they win. A person's own setting comes before the device's. */
export type Level = "person" | "device" | "role" | "location" | "company";
export type Use = NonNullable<Device["use"]>;

type Shots = { minutes: number; blur: boolean; off: boolean };
export type CaptureSetting = Shots & {
  level: Level;
  /** An id, or the kind of device for the company's own. */
  target: string;
  /** Empty for the company's own. */
  name: string | null;
  /** Tells two people of the same name apart. */
  more: string | null;
  /** It is about the person who reads it, so someone else has to change it. */
  own: boolean;
};
/** What else can have a setting of its own. */
export type CaptureChoice = Pick<CaptureSetting, "target" | "more"> & {
  level: Exclude<Level, "company">;
  name: string;
};
export type CaptureSettings = {
  settings: CaptureSetting[];
  /** Given to those who may change them. */
  choices: CaptureChoice[] | null;
};

/** The name, and the number of a person who shares it with someone in the list. */
export const nameAmong = (one: { name: string | null; more: string | null }, all: { name: string | null }[]) =>
  one.more && all.filter(({ name }) => name === one.name).length > 1 ? `${one.name} · ${one.more}` : one.name;

/** In minutes, as the database allows them. */
export const frequencies = [1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 150, 180, 210, 240];
export const every = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : minutes === 60 ? "1 hour" : `${minutes / 60} hours`;

/** The setting that holds on one device, and where it comes from. */
export type DeviceShots = Shots & { level: Level | "default" };

export function shotsWords({ level, minutes, blur, off }: DeviceShots, use: Device["use"], location: string | null) {
  // Each person's own setting or role's can come first there.
  if (use === "multi_user") return "Per account";
  const from = {
    person: "person",
    device: "this device",
    role: "role",
    location: location ?? "—",
    company: use === "shared" ? "company default, Shared" : "company default",
  }[level === "default" ? "company" : level];
  return `${off ? "Off" : every(minutes) + (blur ? ", blurred" : "")} (${from})`;
}

/** What is on for the whole company besides screenshots. */
export type Switches = { clipboard: boolean; location: boolean; live_sound: boolean };
export const switchNames: Record<keyof Switches, string> = {
  clipboard: "Clipboard logging",
  location: "Location snapshots", // words-ok: the name of a page
  live_sound: "Live view sound",
};
