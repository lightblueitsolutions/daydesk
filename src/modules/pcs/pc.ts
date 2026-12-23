import { count } from "@/lib/formats";
import type { Mark } from "@/ui/marks";

export type Pc = {
  number: string;
  windowsName: string;
  programVersion: string;
  seat: "ok" | "waiting" | "unassigned";
  use: "personal" | "multi_user" | "shared" | null;
  ownership: "company" | "employee" | null;
  person: string | null;
  location: string | null;
  area: string | null;
  lastSeenAt: string | null;
  clockOffsetSeconds: number;
};

export const backToAllPcs = { href: "/mon-pcs", label: "All PCs" };

/** Monitor is a part of DayDesk, and PCs are a part of Monitor. A role needs both. */
export const mayOpenPcs = (rights: string[]) => rights.includes("monitoring.view") && rights.includes("pcs.view");

/** The PC's number from an address. Nothing when no PC can have it. */
export const pcNumber = (typed: string) => (/^PC-\d{3,9}$/i.test(typed) ? typed.toUpperCase() : undefined);

export const usedAs = { personal: "Personal", multi_user: "Multi-user", shared: "Shared" };
export const ownershipWords = { company: "Company-owned", employee: "Employee-owned" };

export const filters = [
  ["all", "All"],
  ["personal", "Personal"],
  ["multi_user", "Multi-user"],
  ["shared", "Shared"],
  ["unassigned", "Unassigned"],
  ["waiting", "Waiting for seat"],
  ["offline", "Offline"],
] as const;
export type Filter = (typeof filters)[number][0];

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

export const isOnline = (pc: Pick<Pc, "lastSeenAt">, { now }: When) =>
  pc.lastSeenAt !== null && Date.parse(now) - Date.parse(pc.lastSeenAt) <= ONLINE_FOR;

/** Whole days since a PC was last seen, by the calendar. 0 when it was seen today, or never. */
export function daysOffline(pc: Pick<Pc, "lastSeenAt">, when: When) {
  if (!pc.lastSeenAt || isOnline(pc, when)) return 0;
  const day = (moment: string) => wallClock(new Date(moment), when.timeZone).day;
  return Math.round((day(when.now) - day(pc.lastSeenAt)) / DAY);
}

export function stateOf(pc: Pick<Pc, "seat" | "lastSeenAt">, when: When): [Mark, string] {
  if (pc.seat === "waiting") return ["warning", "Waiting for seat"];
  if (isOnline(pc, when)) return ["success", "Online"];
  const days = daysOffline(pc, when);
  return ["offline", days ? `Offline ${count(days, "day")}` : "Offline"];
}

export function lastSeen(pc: Pc, { now, timeZone }: When) {
  if (!pc.lastSeenAt) return "—";
  const [seen, today] = [new Date(pc.lastSeenAt), new Date(now)];
  const words = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { timeZone, ...options }).format(seen);
  const time = words({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const [seenOn, on] = [wallClock(seen, timeZone), wallClock(today, timeZone)];
  if (seenOn.day === on.day) return time;
  return `${words({ day: "numeric", month: "short", ...(seenOn.year !== on.year && { year: "numeric" }) })} ${time}`;
}

/** How many minutes a PC's clock is off, when that is more than 5 minutes. Otherwise 0. */
export const clockMinutesOff = ({ clockOffsetSeconds }: Pc) =>
  Math.abs(clockOffsetSeconds) > CLOCK_FLAG_SECONDS ? Math.round(Math.abs(clockOffsetSeconds) / 60) : 0;

export function matches(pc: Pc, filter: Filter, when: When) {
  if (filter === "all") return true;
  if (filter === "waiting" || filter === "unassigned") return pc.seat === filter;
  if (filter === "offline") return pc.seat !== "waiting" && !isOnline(pc, when);
  return pc.use === filter;
}
