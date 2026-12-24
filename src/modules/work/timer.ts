/** The timer of the person who is signed in, as the database answers it. */
export type TimerNow = {
  /** Every timer stops by itself after this many hours. */
  safety_hours: number;
  /** Whether this person may read about idle time (03-screens.md section 5). */
  tells_idle: boolean;
  timer: {
    id: string;
    code: string;
    /** Nothing when the task isn't open to them any more. */
    title: string | null;
    project: string | null;
    state: "running" | "paused" | "idle" | "private";
    seconds: number;
    /** Whether it pauses while the device is idle. Nothing for someone who may not read about that. */
    pauses: boolean | null;
  } | null;
  /** The last one that the safety stop ended, until the person has seen that. */
  stopped: { id: string; code: string; hours: number } | null;
};

export type IdleChoice = "inherit" | "on" | "off";

/** One time that a timer ran. Its end is empty while it still does. */
export type TimeLine = {
  id: string;
  who: string;
  started_at: string;
  ended_at: string | null;
  minutes: number;
  stop_reason: string | null;
  edit_reason: string | null;
  edited_by: string | null;
  /** Who said that this time without a timer belongs here. */
  confirmed_by: string | null;
  may_edit: boolean;
};
export type StoppedTime = Pick<TimeLine, "id" | "who" | "minutes"> & { at: string; hours: number; is_mine: boolean };

const two = (number: number) => String(number).padStart(2, "0");

/** 5,589 seconds as "01:33:09". */
export const clockTime = (seconds: number) =>
  [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(two).join(":");

/** "7h 30m", "7:30" or "7.5" as 450 minutes. Nothing when it isn't a time. */
export function minutesOf(typed: string) {
  const [, hours, minutes] =
    /^(?:(\d{1,3})\s*h)?\s*(?:(\d{1,4})\s*m(?:in)?)?$/i.exec(typed) ?? /^(\d{1,3}):(\d{2})$/.exec(typed) ?? [];
  if (hours ?? minutes) {
    const more = Number(minutes ?? 0);
    return hours && more > 59 ? undefined : Number(hours ?? 0) * 60 + more;
  }
  return /^\d{1,3}(?:[.,]\d{1,2})?$/.test(typed) ? Math.round(Number(typed.replace(",", ".")) * 60) : undefined;
}

/** Whether the pages have to be renewed, because the timer did more than run on. */
export const movedOn = (was: TimerNow, now: TimerNow) =>
  was.timer?.id !== now.timer?.id || was.timer?.state !== now.timer?.state || was.stopped?.id !== now.stopped?.id;
