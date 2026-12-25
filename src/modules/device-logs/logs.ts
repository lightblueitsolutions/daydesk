import { lasted } from "@/lib/formats";
import { addressOf, type Period } from "@/modules/activity/period";
import type { Hardware, Device } from "@/modules/devices/device";

/** What each entry of a log has. Without a person it is of a shared device, or of a Windows account that isn't matched yet. */
type Entry = { id: string; at: string; time_zone: string; device: string; person: string | null };
export type Log<Row> = { found: number; more: boolean; rows: Row[] };

export type Usb = Entry & { usb_device: string; event: "plugged_in" | "removed" };
export type Scan = Entry & { scanner: string; app: string | null; file: string | null };
/** A picture that was copied has no text: it isn't kept. */
export type Copy = Entry & { text: string | null; image: boolean };
export type Snapshot = Entry & { place: string | null };
/** Attempts in a row at one account. No account: none on that device has the name that was typed. */
export type SignIns = Entry & { account: string | null; attempts: number };
export type Connection = Entry &
  Pick<Hardware, "form" | "make" | "model"> & { form_set?: Device["formSet"] } & Pick<Device, "use" | "ownership"> & {
    device_name: string;
    /** Where the device stood, and what it was used as, are of that time. */
    location: string;
    area: string;
    kind: "wifi" | "cable" | "drop";
    name: string | null;
    /** Nothing while no end is known. */
    to: string | null;
    /** `offline`: the device hasn't been in contact since. `lost`: there is a later one of its kind, so it ended unseen. */
    state: "ended" | "on" | "offline" | "lost";
    /** Until when it is counted: its end, now, or when the device was last seen. */
    until: string | null;
  };
/** What happened today, on all devices that the reader sees or on the one that is chosen. */
export type NetworkToday = {
  /** Devices that are connected now. One that has both counts under cable. */
  cable: number;
  wifi: number;
  drops: number;
  drop_devices: number;
  drop_seconds: number;
  networks: number;
};
export type Network = Log<Connection> & { today: NetworkToday };

export const peripheralTabs = ["usb", "scans", "clipboard"] as const;
export type PeripheralTab = (typeof peripheralTabs)[number];
type Tabs = { counts: Record<PeripheralTab, number | null>; clipboard_on: boolean };
/** One of the three lists, or no rows for a role without the right to it. */
export type Peripherals = Tabs &
  (
    | ({ show: "usb" } & Log<Usb>)
    | ({ show: "scans" } & Log<Scan>)
    | ({ show: "clipboard" } & Log<Copy>)
    | { show: "scans" | "clipboard"; rows: null }
  );

/** The latest of one device, for its own page. */
export type DeviceLogs = {
  network: Connection[];
  recent: ({ id: string; at: string } & (
    | { kind: "print"; document: string | null }
    | ({ kind: "usb" } & Pick<Usb, "usb_device" | "event">)
    | ({ kind: "sign_ins" } & Pick<SignIns, "attempts">)
  ))[];
};

export const peripheralsPage = "/mon-peripherals";
export const networkPage = "/mon-network";
export const locationPage = "/mon-location";
export const signInsPage = "/mon-signins";
export const logsOnAPage = 50;
export const mostLogs = 1000;

export const tabOf = (asked: unknown): PeripheralTab => peripheralTabs.find((tab) => tab === asked) ?? "usb";
export const eventWords = { plugged_in: "Plugged in", removed: "Removed" };
export const connectionWords = { wifi: "Wi-Fi", cable: "Cable", drop: "Internet drop" };

export const networkFilters = [
  ["all", "All"],
  ["now", "Connected now"],
  ["wifi", "Wi-Fi"],
  ["cable", "Cable"],
  ["drop", "Internet drops"],
] as const;
export type NetworkFilter = (typeof networkFilters)[number][0];
export const networkFilterOf = (asked: unknown): NetworkFilter =>
  networkFilters.find(([value]) => value === asked)?.[0] ?? "all";
/** What the page of connections shows. */
export type NetworkAsked = { show: NetworkFilter; period: Period; device?: string };
/** Its address, with only what isn't plain. */
export function networkAddress({ show, period, device }: NetworkAsked, page = 1) {
  const asked = new URLSearchParams([
    ...(show === "all" ? [] : [["show", show]]),
    ...(device ? [["device", device]] : []),
    ...(period.key === "all" ? [] : new URLSearchParams(addressOf(period))),
    ...(page === 1 ? [] : [["page", `${page}`]]),
  ]).toString();
  return asked ? `${networkPage}?${asked}` : networkPage;
}

/** How long a connection lasted, or has lasted so far: "2h 15m". Nothing when its end was never known. */
export const connectionLength = ({ at, until }: Pick<Connection, "at" | "until">) =>
  until ? lasted((Date.parse(until) - Date.parse(at)) / 1000) : null;

export function recentWords(entry: DeviceLogs["recent"][number]) {
  if (entry.kind === "print") return entry.document ? `Printed ${entry.document}` : "Printed a document without a name";
  if (entry.kind === "usb") return `USB ${entry.usb_device} ${eventWords[entry.event].toLowerCase()}`;
  return entry.attempts === 1 ? "1 failed Windows sign-in" : `${entry.attempts} failed Windows sign-ins`;
}
