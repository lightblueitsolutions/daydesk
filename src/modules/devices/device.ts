import { count } from "@/lib/formats";
import type { DeviceShots } from "@/modules/capture/capture";
import type { Mark } from "@/ui/marks";

/** What kind of device it is, as its program tells it. */
export const formWords = {
  desktop: "Desktop",
  mini: "Mini computer",
  all_in_one: "All-in-one",
  laptop: "Laptop",
  tablet: "Tablet",
  server: "Server",
  virtual: "Virtual machine",
};
export type Form = keyof typeof formWords;

/** Only computers can join today. Mobile phones show once there is a program for them. */
export const typeWords = { computer: "Computer", mobile_phone: "Mobile phone" };
export const systemWords = { windows: "Windows", mac: "macOS", android: "Android", ios: "iOS" };
/** What an Admin may say instead of the program. */
export const formChoices = { desktop: formWords.desktop, laptop: formWords.laptop };
export const longestDescription = 120;

type Mode = "background" | "interactive";

export type Device = {
  id: string;
  number: string;
  type: keyof typeof typeWords;
  system: keyof typeof systemWords;
  /** Whether it is a desktop or a laptop, by an Admin's word. It goes before what the program tells. */
  formSet: keyof typeof formChoices | null;
  /** An Admin's own words, such as "Front desk, billing". */
  description: string | null;
  windowsName: string;
  programVersion: string;
  seat: "ok" | "waiting" | "unassigned";
  use: "personal" | "multi_user" | "shared" | null;
  ownership: "company" | "employee" | null;
  /** Only the selected Windows accounts are monitored. Missing in the minutes before the database knows of it. */
  onlySelected?: boolean;
  person: string | null;
  location: string | null;
  area: string | null;
  lastSeenAt: string | null;
  clockOffsetSeconds: number;
  /** The Windows accounts on a multi-user device whose people the reader sees, and how many of them have nobody yet. */
  accountCount: number;
  unmatched: number;
  /** What it does while it is in contact, when that isn't plain work. */
  doing: "idle" | "not_in_account" | null;
};

export type Account = {
  id: string;
  name: string;
  work: boolean;
  personId: string | null;
  person: string | null;
  mode: Mode | null;
  /** The mode was changed for this person alone. */
  ownMode: boolean;
  monitored: boolean | null;
  inUse: boolean;
  noticeAt: string | null;
};

export type Hardware = {
  windows: string;
  /** What kind of device it is. Empty until its program tells it. */
  form: Form | null;
  make: string | null;
  model: string | null;
  processor: string | null;
  memoryMb: number | null;
  disks: { gb: number | null; kind: string | null }[] | null;
  graphics: string | null;
  displays: { inches: number | null; width: number | null; height: number | null }[] | null;
  /** The number that its maker gave it. */
  uuid: string | null;
  changedAt: string | null;
};

export type DevicePage = Device & {
  /** DayDesk's own 16 digits for the physical device, which it keeps when it joins again. */
  deviceNumber: string | null;
  areaId: string | null;
  personId: string | null;
  personNumber: string | null;
  personMonitored: boolean | null;
  mode: Mode | null;
  signedIn: string | null;
  stopsToday: number;
  noticeAt: string | null;
  joinedAt: string;
  /** When DayDesk was removed from it, or an Admin cancelled its key. */
  removedAt: string | null;
  /** An Admin cancelled its key, so it can send nothing any more. DayDesk may still be on it, until it is online. */
  keyCancelled: boolean;
  /** DayDesk was installed on it once more, without a removal before. */
  installedAgain: boolean;
  /** The number under which a removed device goes on, once it has joined again. */
  isNow: string | null;
  /** The number of an earlier device that it may be. For who can answer that. */
  maybe: string | null;
  /** The time of the oldest thing that it still keeps. */
  unsentSince: string | null;
  /** Its program can say in its notice whose device it is. A company's device with private accounts waits for one that can. */
  tellsOwner?: boolean;
  accounts: Account[];
  hardware: Hardware | null;
  /** Empty until the device is set up, when its person isn't monitored, and for people who may not see the settings. */
  screenshots: DeviceShots | null;
};

/** Each time that this physical device joined, and who had it. Only people whom the reader sees. */
export type DeviceHistory = {
  joins: { device: string; name: string; joined_at: string; removed_at: string | null; last_seen_at: string | null }[];
  people: {
    id: number;
    /** Empty for an earlier number of the device that the reader doesn't see. */
    device: string | null;
    /** Their own device, their Windows account on it, or nobody's while it was a shared device. */
    kind: "person" | "account" | "shared";
    account: string | null;
    person: string | null;
    /** Empty for someone without a page of their own. */
    number: string | null;
    from: string;
    to: string | null;
    /** Minutes of work on it, counted from `counted_from` on, and the last of them. */
    active: number;
    last: string | null;
  }[];
  /** There are more than are listed. */
  more: boolean;
  since: string;
  counted_from: string | null;
};

/** One page of the list. A location's count is of all its devices that the filter lets through. */
export type DevicesPage = {
  all: number;
  waiting: number;
  found: number;
  places: { location: string | null; count: number; devices: Device[] }[];
};
export const devicesOnAPage = 50;

/** What a device can be given. */
export type Choices = {
  /**
   * Whether a seat for a monitored device is free, and whether any seat is. Not told in the minutes before the database knows
   * two kinds.
   */
  seatFree?: { monitored: boolean; any: boolean };
  people: { id: string; number: string; name: string; monitored: boolean; mode: Mode }[];
  areas: { id: string; name: string }[];
};

/** What an Admin is told before saving a use for which no seat is free. The database decides it the same way (`app.seat_for`). */
export function noSeatWords(device: Pick<DevicePage, "seat" | "use">, use: string, free?: Choices["seatFree"]) {
  const hasOne = device.seat === "ok";
  const shared = use === "shared";
  const keepsIt = hasOne && (shared || device.use !== "shared");
  const waitsAlready = device.seat === "waiting" && use === device.use;
  if (!free || keepsIt || waitsAlready) return;
  if ((shared || free.monitored) && (hasOne || free.any)) return;
  return `No ${shared ? "" : "monitored "}device seat is free. This device will wait for one and record nothing until then.`;
}

export const monitoredWords = { all: "All accounts", selected: "Selected accounts only" };
type Monitored = keyof typeof monitoredWords;

/** What can be monitored follows from the two other answers. The database holds to the same (`device_assign`). */
export function monitoredChoices(ownership: string, use: string): Monitored[] {
  if (ownership === "employee") return ["selected"];
  return use === "shared" ? ["all"] : ["all", "selected"];
}

/**
 * What a set-up says of it, or null to leave it as it is. The page can be older than what someone else chose since, so only
 * one that showed private accounts can open them.
 */
export const monitoredToSave = (chosen: string, was: string): Monitored | null =>
  chosen === "selected" || (chosen === "all" && was === "selected") ? chosen : null;

/** Every account that isn't selected is private: nothing of it is recorded, listed or named. */
export const onlySelected = (device: Pick<Device, "ownership" | "onlySelected">) =>
  device.onlySelected ?? device.ownership === "employee";

/** All accounts, or the names of the selected ones. */
export const monitoredFact = (device: Pick<DevicePage, "ownership" | "onlySelected" | "accounts">) => ({
  all: device.ownership !== null && !onlySelected(device),
  names: onlySelected(device) ? device.accounts.filter(({ work }) => work).map(({ name }) => name) : [],
});

/** A company's device with private accounts records nothing until its program can say whose device it is. */
export const waitsForUpdate = (device: Pick<DevicePage, "ownership" | "onlySelected" | "tellsOwner">) =>
  device.ownership === "company" && onlySelected(device) && device.tellsOwner === false;

/** What an Admin is told before saving a set-up: what it deletes, and what is recorded no more or again. */
export function setUpNotes(
  device: Pick<DevicePage, "seat" | "use" | "ownership" | "onlySelected" | "tellsOwner" | "accounts" | "hardware">,
  to: { use: string; ownership: string; monitored: string },
  free?: Choices["seatFree"],
) {
  const selected = to.monitored === "selected";
  const wasSelected = onlySelected(device);
  return [
    noSeatWords(device, to.use, free),
    selected &&
      device.accounts.length > 0 &&
      "An account without a tick is deleted here, with its name. What was recorded in it before stays.",
    to.ownership === "employee" &&
      device.ownership !== "employee" &&
      device.hardware &&
      "Its hardware details are deleted, except the Windows version.",
    selected &&
      !wasSelected &&
      "USB devices, printing, scans, network, failed sign-ins, its position and the sound of live view aren't recorded on this device, because they belong to the whole computer.",
    !selected &&
      wasSelected &&
      "Every account is monitored from then on, also those that were private until now. Each one sees the notice first.",
    selected &&
      to.ownership === "company" &&
      device.tellsOwner === false &&
      "DayDesk on this device is too old for private accounts. It records nothing until it is updated.",
    to.use !== "multi_user" &&
      device.accounts.some(({ person }) => person) &&
      "Its Windows accounts will no longer be matched to people.",
  ].filter((words) => typeof words === "string");
}

export const backToAllDevices = { href: "/mon-all-devices", label: "All Devices" };

/** Monitor is a part of DayDesk, and devices are a part of Monitor. A role needs both. */
export const mayOpenDevices = (rights: string[]) =>
  rights.includes("monitoring.view") && rights.includes("devices.view");

/** The installer holds a new code of the company, which only someone who manages devices may make. */
export const mayDownload = (rights: string[]) =>
  rights.includes("program.download") && rights.includes("devices.manage");

/** 4820193756102284 as "4820 1937 5610 2284". */
export const deviceWords = (number: string) => number.replace(/(\d{4})(?=\d)/g, "$1 ");

/** What kind of device it is and which one, as far as it is known. */
export function kindOfDevice(
  device: Pick<Hardware, "form" | "make" | "model"> & Pick<Device, "ownership"> & { form_set?: Device["formSet"] },
): [string, string?] {
  const made = [device.make, device.model].filter(Boolean).join(" ");
  // What an Admin says goes first, and it is all there is for an employee's own device.
  const said = device.form_set && formWords[device.form_set];
  if (device.ownership === "employee") return [said || "Not collected"];
  const kind = said || (device.form ? formWords[device.form] : "Unknown");
  return made ? [kind, made] : [kind];
}

export const usedAs = { personal: "One person", multi_user: "Several people", shared: "Shared" };
/** The same as a kind of device: "One-person device". */
export const kindOfUse = { personal: "One-person", multi_user: "Multi-user", shared: "Shared" };
export const ownershipWords = { company: "Company-owned", employee: "Employee-owned" };

export const modeWords = { background: "Background", interactive: "Interactive" };

export const filters = [
  ["all", "All"],
  ["personal", usedAs.personal],
  ["multi_user", usedAs.multi_user],
  ["shared", usedAs.shared],
  ["unassigned", "Unassigned"],
  ["waiting", "Waiting for seat"],
  ["offline", "Offline"],
] as const;
export type Filter = (typeof filters)[number][0];
export const filterOf = (asked: unknown): Filter => filters.find(([value]) => value === asked)?.[0] ?? "all";

/** The moment a page was made, and the time zone of the person who reads it. */
export type When = { now: string; timeZone: string };
export const whenOf = (now: string, timeZone: string): When => ({ now, timeZone });

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ONLINE_FOR = 2 * MINUTE;
const CLOCK_FLAG_SECONDS = 300;

/** What the clock on the wall shows at a moment, as numbers. */
function wallClock(moment: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(moment);
  const read = (type: string) => Number(parts.find((part) => part.type === type)!.value);
  const day = Date.UTC(read("year"), read("month") - 1, read("day"));
  return { day, year: read("year"), time: day + ((read("hour") * 60 + read("minute")) * 60 + read("second")) * 1000 };
}

/** Midnight today, where the reader is. */
export function startOfDay({ now, timeZone }: When) {
  const { day } = wallClock(new Date(now), timeZone);
  const ahead = (moment: number) => wallClock(new Date(moment), timeZone).time - moment;
  // The clocks can change that day, so midnight is worked out with the time difference before it and after it.
  const starts = [day - ahead(day - DAY), day - ahead(day + DAY)];
  return new Date(Math.min(...starts.filter((start) => wallClock(new Date(start), timeZone).day === day)));
}

export const isOnline = (device: Pick<Device, "lastSeenAt">, { now }: When) =>
  device.lastSeenAt !== null && Date.parse(now) - Date.parse(device.lastSeenAt) <= ONLINE_FOR;

/** Whole days since a moment, by the reader's calendar. */
function daysSince(moment: string, { now, timeZone }: When) {
  const day = (one: string) => wallClock(new Date(one), timeZone).day;
  return Math.round((day(now) - day(moment)) / DAY);
}

/** Whole days since a device was last seen. 0 when it was seen today, or never. */
export const daysOffline = (device: Pick<Device, "lastSeenAt">, when: When) =>
  !device.lastSeenAt || isOnline(device, when) ? 0 : daysSince(device.lastSeenAt, when);

/** How much of its 7 days a device has used to keep what it couldn't send yet. Without a seat it keeps nothing. */
export function storeWords(device: Pick<DevicePage, "seat" | "lastSeenAt" | "unsentSince">, when: When) {
  const oldest = device.unsentSince ?? (isOnline(device, when) ? null : device.lastSeenAt);
  if (!oldest || device.seat !== "ok") return "Empty";
  const days = daysSince(oldest, when);
  return `${days < 1 ? "Less than 1" : Math.min(7, days)} of 7 days used`;
}

export function stateOf(
  device: Pick<Device, "seat" | "lastSeenAt"> & { doing?: Device["doing"] },
  when: When,
): [Mark, string] {
  if (device.seat === "waiting") return ["warning", "Waiting for seat"];
  if (isOnline(device, when)) {
    if (device.doing === "not_in_account") return ["offline", "Not in work account"];
    return device.doing === "idle" ? ["warning", "Idle"] : ["success", "Online"];
  }
  const days = daysOffline(device, when);
  return ["offline", days ? `Offline ${count(days, "day")}` : "Offline"];
}

export const lastSeen = (device: Device, when: When) => momentWords(device.lastSeenAt, when, true);

/** A moment as the reader's clock and calendar show it, with no more of the date than it takes, or always with its day. */
export function momentWords(moment: string | null, { now, timeZone }: When, alwaysDated = false) {
  if (!moment) return "—";
  const [seen, today] = [new Date(moment), new Date(now)];
  const words = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { timeZone, ...options }).format(seen);
  const time = words({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const [seenOn, on] = [wallClock(seen, timeZone), wallClock(today, timeZone)];
  if (seenOn.day === on.day && !alwaysDated) return time;
  return `${words({ day: "numeric", month: "short", ...(seenOn.year !== on.year && { year: "numeric" }) })} ${time}`;
}

/** How many minutes a device's clock is off, when that is more than 5 minutes. Otherwise 0. */
export const clockMinutesOff = ({ clockOffsetSeconds }: Device) =>
  Math.abs(clockOffsetSeconds) > CLOCK_FLAG_SECONDS ? Math.round(Math.abs(clockOffsetSeconds) / 60) : 0;

/** HOME\asha is "asha", unless another account on the device would look the same. */
export function shortName(name: string, all: Pick<Account, "name">[]) {
  const last = (full: string) => full.slice(full.lastIndexOf("\\") + 1);
  const alike = all.filter((other) => last(other.name).toLowerCase() === last(name).toLowerCase());
  return alike.length > 1 ? name : last(name);
}

const size = (gb: number) => (gb >= 1000 ? `${Number((gb / (gb % 1000 ? 1024 : 1000)).toFixed(1))} TB` : `${gb} GB`);

/** The hardware in words, line by line. What the device didn't say is a dash. */
export function hardwareWords(hardware: Hardware): Record<string, string> {
  const joined = (parts: (string | null)[], by: string) => parts.filter(Boolean).join(by) || "—";
  const displays = (hardware.displays ?? [])
    .map(({ inches, width, height }) =>
      [inches && `${inches}"`, width && height && `${width}×${height}`].filter(Boolean).join(" "),
    )
    .filter(Boolean);
  return {
    "Desktop or laptop": hardware.form ? formWords[hardware.form] : "Unknown",
    "Make, model": joined([hardware.make, hardware.model], " "),
    CPU: hardware.processor ?? "—",
    RAM: hardware.memoryMb ? `${Math.round(hardware.memoryMb / 1024)} GB` : "—",
    Disks: joined(
      (hardware.disks ?? []).map(({ gb, kind }) => [gb && size(gb), kind].filter(Boolean).join(" ")),
      " + ",
    ),
    GPU: hardware.graphics ?? "—",
    Displays: joined(
      [...new Set(displays)].map((display) => `${displays.filter((one) => one === display).length} × ${display}`),
      " + ",
    ),
    Windows: hardware.windows,
  };
}

/** Names for a list to choose from. Two people with the same name get their User ID beside it. */
export const tellApart = (people: Choices["people"]) =>
  people.map((person) => ({
    ...person,
    name: people.some((other) => other.name === person.name && other.id !== person.id)
      ? `${person.name} · ${person.number}`
      : person.name,
  }));

/** The one-time monitoring notice: when it was confirmed. Nobody is asked while nothing is recorded. */
function notice(due: boolean, confirmedAt: string | null, when: When) {
  if (!due) return "—";
  return confirmedAt ? `Confirmed ${momentWords(confirmedAt, when, true)}` : "Not confirmed yet";
}

export function noticeOf(device: DevicePage, when: When) {
  if (device.use === "multi_user") return "Per account";
  if (device.use === "personal")
    return notice(device.seat === "ok" && device.personMonitored === true, device.noticeAt, when);
  // Everyone who uses a shared device has seen it once each of its Windows accounts has.
  const [first, ...others] = device.accounts;
  if (!first || !others.length) return notice(device.seat === "ok", first?.noticeAt ?? null, when);
  return `Confirmed in ${device.accounts.filter(({ noticeAt }) => noticeAt).length} of ${device.accounts.length} accounts`;
}

/** Where only the selected accounts are monitored, nothing is recorded in one that nobody is matched to, so nobody is asked there. */
export const noticeInAccount = (device: DevicePage, { monitored, noticeAt }: Account, when: When) =>
  notice(device.seat === "ok" && (monitored ?? !onlySelected(device)), noticeAt, when);
