/** One for each time zone: to make one takes as long as to use it a hundred times, and a report has many moments. */
const clocks = new Map<string, Intl.DateTimeFormat>();
function clockIn(timeZone: string) {
  const known = clocks.get(timeZone);
  if (known) return known;
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  clocks.set(timeZone, clock);
  return clock;
}

function partsOf(iso: string, timeZone: string) {
  const parts = clockIn(timeZone).formatToParts(new Date(iso));
  return (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)!.value;
}

/** 04 Mar 2026, on the clock of that time zone. */
export function dayOf(iso: string, timeZone: string) {
  const part = partsOf(iso, timeZone);
  return `${part("day")} ${part("month")} ${part("year")}`;
}

/** 04 Mar 2026, 14:05. */
export function momentOf(iso: string, timeZone: string) {
  const part = partsOf(iso, timeZone);
  return `${part("day")} ${part("month")} ${part("year")}, ${part("hour")}:${part("minute")}`;
}

/** 14:05. */
export function timeOf(iso: string, timeZone: string) {
  const part = partsOf(iso, timeZone);
  return `${part("hour")}:${part("minute")}`;
}

/** 04 Mar 14:05, with the year when it isn't this year. For lists where the newest matters most. */
export function shortMomentOf(iso: string, timeZone: string, now = new Date()) {
  const thisYear = partsOf(iso, timeZone)("year") === partsOf(now.toISOString(), timeZone)("year");
  const moment = momentOf(iso, timeZone);
  return thisYear ? moment.replace(/ \d{4},/, "") : moment;
}
