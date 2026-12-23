import { duration } from "@/lib/formats";
import { lengthWords } from "@/modules/recordings/clips";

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
export type Connection = Omit<Entry, "person"> & {
  kind: "wifi" | "cable" | "drop";
  name: string | null;
  /** Nothing while it still goes on. */
  to: string | null;
};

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
  network: Omit<Connection, "pc" | "time_zone">[];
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

/** The network's name, or for a drop how long it took: "2m 10s". */
export function connectionName({ kind, name, at, to }: Pick<Connection, "kind" | "name" | "at" | "to">) {
  if (kind !== "drop" || !to) return name ?? "—";
  const seconds = Math.round((Date.parse(to) - Date.parse(at)) / 1000);
  return seconds < 3600 ? lengthWords(seconds) : duration(Math.round(seconds / 60));
}

export function recentWords(entry: PcLogs["recent"][number]) {
  if (entry.kind === "print") return entry.document ? `Printed ${entry.document}` : "Printed a document without a name";
  if (entry.kind === "usb") return `USB ${entry.device} ${eventWords[entry.event].toLowerCase()}`;
  return entry.attempts === 1 ? "1 failed Windows sign-in" : `${entry.attempts} failed Windows sign-ins`;
}
