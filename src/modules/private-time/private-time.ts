import { dayOf, shortMomentOf, timeOf } from "@/lib/dates";
import type { TimerNow } from "@/modules/work/timer";

/** The devices on which the person's own Private time is on now, the longest first. Usually there is none. */
export type PrivateTimes = { device: string; since: string }[];

/** "DEV-031 and DEV-040" */
export const devicesIn = (times: PrivateTimes) =>
  times
    .map(({ device }) => device)
    .join(", ")
    .replace(/, ([^,]+)$/, " and $1");

/** 14:05, or 23 Dec 14:05 when that wasn't today. */
export function sinceWhen([longest]: PrivateTimes, timeZone: string, now = new Date()) {
  const { since } = longest!;
  return dayOf(since, timeZone) === dayOf(now.toISOString(), timeZone)
    ? timeOf(since, timeZone)
    : shortMomentOf(since, timeZone, now);
}

/**
 * The timer as it counts during Private time. The job that takes that time out of it, or lets it go on, comes once a minute,
 * and the timer never says that Private time is on when the notice doesn't.
 */
export function timerIn(now: TimerNow | undefined, times: PrivateTimes): TimerNow | undefined {
  const [was, is] = times.length ? (["running", "private"] as const) : (["private", "paused"] as const);
  return now?.timer?.state === was ? { ...now, timer: { ...now.timer, state: is } } : now;
}

/** What is known once a page came. One that got no answer in time says nothing new. */
export const withPage = (known: PrivateTimes, page: PrivateTimes | undefined) => page ?? known;

/** Why no time can be logged now. */
export const noTimeNow = {
  private_time: { problem: "Private time is on, so no time can be logged. End it on your computer first." },
};
