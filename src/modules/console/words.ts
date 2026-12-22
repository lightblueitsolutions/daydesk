export { money } from "@/lib/formats";
import { day as written } from "@/lib/formats";

export const day = (date: string | null) => (date ? written(date) : "None");

/** The day it is in India, or some days later, as a date box wants it. */
export const today = (later = 0) => new Date(Date.now() + 19_800_000 + later * 86_400_000).toISOString().slice(0, 10);

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  dateStyle: "short",
  timeStyle: "medium",
});
/** A moment in India's time, such as "23/12/2026, 04:05:06". */
export const moment = (time: string) => clock.format(new Date(time));

export const count = (number: number, one: string, many = `${one}s`) =>
  `${number.toLocaleString("en-IN")} ${number === 1 ? one : many}`;

/** How long a term is: "12 months", or in days when it doesn't end on a month's day. */
export function length(first: string, last: string) {
  const from = new Date(first);
  const until = new Date(new Date(last).getTime() + 86_400_000);
  const whole = (until.getUTCFullYear() - from.getUTCFullYear()) * 12 + until.getUTCMonth() - from.getUTCMonth();
  return from.getUTCDate() === until.getUTCDate()
    ? count(whole, "month")
    : count(Math.round((until.getTime() - from.getTime()) / 86_400_000), "day");
}

export function daysLeft(days: number) {
  if (days === 0) return "ends today";
  return days > 0 ? `${count(days, "day")} left` : `ended ${count(-days, "day")} ago`;
}

export function size(bytes: number | null) {
  if (bytes === null) return "None yet";
  return bytes < 1e9 ? `${Math.ceil(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
}

export const hours = (minutes: number | null) =>
  minutes === null ? "None yet" : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;

export const planNames = { monitoring: "Monitoring", work: "Work", both: "Monitoring + Work" };
export const statusNames = { active: "Active", locked: "Locked", cancelled: "Cancelled" };
export type Plan = keyof typeof planNames;
export type Status = keyof typeof statusNames;

export const alreadyDone = "This was already done, perhaps in another window. The page now shows how it is.";
