const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 2027-12-31 as "31 Dec 2027". */
export function day(date: string) {
  const [year, month, number] = date.split("-").map(Number);
  return `${number} ${months[month! - 1]} ${year}`;
}

/** 2026-12-22 as "Tue 22 Dec". */
export const weekdayOf = (date: string) =>
  `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(date).getUTCDay()]} ${shortDay(date, date)}`;

/** 2026-12-31 as "31 Dec" during 2026, and with the year after that. `today` may also be a date such as 2026-12-22. */
export function shortDay(date: string, today: Date | string) {
  const year = typeof today === "string" ? today.slice(0, 4) : today.getFullYear();
  return day(date).replace(new RegExp(` ${year}$`), "");
}

/** An amount in the way India writes it: ₹16,500, and ₹16,500.50 when there are paise. */
export const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, trailingZeroDisplay: "stripIfInteger" }).format(amount);

/** 470 minutes as "7h 50m". */
export function duration(minutes: number) {
  const whole = Math.round(minutes);
  const hours = Math.floor(whole / 60);
  return hours ? `${hours}h ${String(whole % 60).padStart(2, "0")}m` : `${whole}m`;
}

/** How long something took in seconds, as "2m 10s", and from an hour on as "2h 15m". */
export function lasted(seconds: number) {
  const whole = Math.max(0, Math.round(seconds));
  return whole < 3600 ? `${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, "0")}s` : duration(whole / 60);
}

/** How long someone had something, as "13 days 4h", and "31h 05m" when it is less than two days. */
export function span(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? duration(minutes) : `${count(Math.floor(hours / 24), "day")} ${hours % 24}h`;
}

/** 1 device, 4 devices. The word for several is given when it isn't the word for one and an s. */
export const count = (number: number, one: string, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;

/** 56544 as "56,544", and 156544 as "1,56,544". */
export const grouped = (number: number) => number.toLocaleString("en-IN");
