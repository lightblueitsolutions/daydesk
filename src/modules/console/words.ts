const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 2027-12-31 as "31 Dec 2027". */
export function day(date: string | null) {
  if (!date) return "None";
  const [year, month, number] = date.split("-").map(Number);
  return `${number} ${months[month! - 1]} ${year}`;
}

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  dateStyle: "short",
  timeStyle: "medium",
});
/** A moment in India's time, such as "23/12/2026, 04:05:06". */
export const moment = (time: string) => clock.format(new Date(time));

export const count = (number: number, one: string, many = `${one}s`) =>
  `${number.toLocaleString("en-IN")} ${number === 1 ? one : many}`;

export const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(amount);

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
