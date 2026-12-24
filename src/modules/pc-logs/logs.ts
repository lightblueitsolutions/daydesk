import { lasted } from "@/lib/formats";
import { addressOf, type Period } from "@/modules/activity/period";
import type { Hardware, Pc } from "@/modules/pcs/pc";

/** What each entry of a log has. Without a person it is of a Shared PC, or of a Windows account that isn't matched yet. */
type Entry = { id: string; at: string; time_zone: string; pc: string; person: string | null };
export type Log<Row> = { found: number; more: boolean; rows: Row[] };

export type Usb = Entry & { device: string; event: "plugged_in" | "removed" };
export type Scan = Entry & { scanner: string; app: string | null; file: string | null };
/** A picture that was copied has no text: it isn't kept. */
export type Copy = Entry & { text: string | null; image: boolean };
export type Snapshot = Entry & { place: string | null };
/** Attempts in a row at one account. No account: none on that PC has the name that was typed. */
export type SignIns = Entry & { account: string | null; attempts: number };
export type Connection = Entry &
  Pick<Hardware, "form" | "make" | "model"> &
  Pick<Pc, "use" | "ownership"> & {
    pc_name: string;
    /** Where the PC stood, and what it was used as, are of that time. */
    location: string;
    area: string;
    kind: "wifi" | "cable" | "drop";
    name: string | null;
    /** Nothing while no end is known. */
    to: string | null;
    /** `offline`: the PC hasn't been in contact since. `lost`: there is a later one of its kind, so it ended unseen. */
    state: "ended" | "on" | "offline" | "lost";
    /** Until when it is counted: its end, now, or when the PC was last seen. */
    until: string | null;
  };
/** What happened today, on all PCs that the reader sees or on the one that is chosen. */
export type NetworkToday = {
  /** PCs that are connected now. One that has both counts under cable. */
  cable: number;
  wifi: number;
  drops: number;
  drop_pcs: number;
  drop_seconds: number;
  networks: number;
};
export type Network = Log<Connection> & { today: NetworkToday };

export const deviceTabs = ["usb", "scans", "clipboard"] as const;
export type DeviceTab = (typeof deviceTabs)[number];
type Tabs = { counts: Record<DeviceTab, number | null>; clipboard_on: boolean };
/** One of the three lists, or no rows for a role without the right to it. */
export type Devices = Tabs &
  (
    | ({ show: "usb" } & Log<Usb>)
    | ({ show: "scans" } & Log<Scan>)
    | ({ show: "clipboard" } & Log<Copy>)
    | { show: "scans" | "clipboard"; rows: null }
  );

/** The latest of one PC, for its own page. */
export type PcLogs = {
  network: Connection[];
  recent: ({ id: string; at: string } & (
    | { kind: "print"; document: string | null }
    | ({ kind: "usb" } & Pick<Usb, "device" | "event">)
    | ({ kind: "sign_ins" } & Pick<SignIns, "attempts">)
  ))[];
};

export const devicesPage = "/mon-devices";
export const networkPage = "/mon-network";
export const locationPage = "/mon-location";
export const signInsPage = "/mon-signins";
export const logsOnAPage = 50;
export const mostLogs = 1000;

export const tabOf = (asked: unknown): DeviceTab => deviceTabs.find((tab) => tab === asked) ?? "usb";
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
export type NetworkAsked = { show: NetworkFilter; period: Period; pc?: string };
/** Its address, with only what isn't plain. */
export function networkAddress({ show, period, pc }: NetworkAsked, page = 1) {
  const asked = new URLSearchParams([
    ...(show === "all" ? [] : [["show", show]]),
    ...(pc ? [["pc", pc]] : []),
    ...(period.key === "all" ? [] : new URLSearchParams(addressOf(period))),
    ...(page === 1 ? [] : [["page", `${page}`]]),
  ]).toString();
  return asked ? `${networkPage}?${asked}` : networkPage;
}

/** How long a connection lasted, or has lasted so far: "2h 15m". Nothing when its end was never known. */
export const connectionLength = ({ at, until }: Pick<Connection, "at" | "until">) =>
  until ? lasted((Date.parse(until) - Date.parse(at)) / 1000) : null;

export function recentWords(entry: PcLogs["recent"][number]) {
  if (entry.kind === "print") return entry.document ? `Printed ${entry.document}` : "Printed a document without a name";
  if (entry.kind === "usb") return `USB ${entry.device} ${eventWords[entry.event].toLowerCase()}`;
  return entry.attempts === 1 ? "1 failed Windows sign-in" : `${entry.attempts} failed Windows sign-ins`;
}
