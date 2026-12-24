import { dayOf, shortMomentOf, timeOf } from "@/lib/dates";
import type { TimerNow } from "@/modules/work/timer";

/** The PCs on which the person's own Private time is on now, the longest first. Usually there is none. */
export type PrivateTimes = { pc: string; since: string }[];

/** "PC-031 and PC-040" */
export const pcsIn = (times: PrivateTimes) =>
  times
    .map(({ pc }) => pc)
    .join(", ")
    .replace(/, ([^,]+)$/, " and $1");

/** 14:05, or 23 Dec 14:05 when that wasn't today. */
export function sinceWhen([longest]: PrivateTimes, timeZone: string, now = new Date()) {
  const { since } = longest!;
  return dayOf(since, timeZone) === dayOf(now.toISOString(), timeZone)
    ? timeOf(since, timeZone)
    : shortMomentOf(since, timeZone, now);
}

/** The timer as it counts during Private time. The job that takes that time out of it comes once a minute. */
export const timerIn = (now: TimerNow | undefined, times: PrivateTimes): TimerNow | undefined =>
  times.length && now?.timer?.state === "running" ? { ...now, timer: { ...now.timer, state: "private" } } : now;

/** Why no time can be logged now. */
export const noTimeNow = {
  private_time: { problem: "Private time is on, so no time can be logged. End it on your PC first." },
};
