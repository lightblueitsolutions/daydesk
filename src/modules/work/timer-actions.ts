"use server";

import { getWords } from "@/modules/company/mine";
import { change } from "@/modules/settings/server";
import { words } from "@/modules/sign-in/server";
import { duration } from "@/lib/formats";
import type { SaveResult } from "@/ui/form";
import { noTimeNow } from "@/modules/private-time/private-time";
import { minutesOf, type IdleChoice } from "./timer";

/** The way back after signing in again. A timer can be paused on any page. */
const home = "/work-my";
const stoppedAlready = { not_running: { problem: "This timer has stopped already." } };

export async function startTimer(task: { id: string; code: string }): Promise<SaveResult> {
  const { task: word } = await getWords();
  type Started = { did: "started" | "resumed" | "running"; code: string; stopped: string | null };
  const saved = await change<Started>(
    `/task-${task.code}`,
    "timer_start",
    { task_id: task.id },
    {
      not_open: { problem: `This ${word.one} is finished or archived.` },
      not_yours: { problem: `Your role can't change this ${word.one}.` },
      ...noTimeNow,
    },
    "Couldn't start the timer. Try again.",
  );
  if (!saved.ok) return saved;
  const { did, code, stopped } = saved.answer;
  if (stopped) return { ok: true, done: `Stopped ${stopped} and started ${code}` };
  if (did === "running") return { ok: true, done: `The timer on ${code} is running already` };
  return { ok: true, done: did === "resumed" ? `Resumed ${code}` : `Timer started on ${code}` };
}

export async function pauseTimer(id: string): Promise<SaveResult> {
  const saved = await change(home, "timer_pause", { timer_id: id }, stoppedAlready);
  return saved.ok ? { ok: true } : saved;
}

export async function resumeTimer(id: string): Promise<SaveResult> {
  const saved = await change(home, "timer_resume", { timer_id: id }, { ...stoppedAlready, ...noTimeNow });
  return saved.ok ? { ok: true } : saved;
}

export async function stopTimer(id: string): Promise<SaveResult> {
  const saved = await change<{ code: string; minutes: number }>(home, "timer_stop", { timer_id: id }, stoppedAlready);
  if (!saved.ok) return saved;
  const { code, minutes } = saved.answer;
  return { ok: true, done: `Timer stopped · ${duration(minutes)} added to ${code}` };
}

/** The person read that their timer stopped by itself. */
export async function sawStop(id: string): Promise<SaveResult> {
  const saved = await change(home, "timer_seen", { timer_id: id });
  return saved.ok ? { ok: true } : saved;
}

/** Whether timers on a project or a task pause while the device is idle. */
export async function chooseIdlePause(
  kind: "project" | "task",
  record: { id: string; code: string },
  choice: IdleChoice,
): Promise<SaveResult> {
  const saved = await change(
    `/${kind}-${record.code}`,
    "idle_pause_save",
    { kind, record_id: record.id, choice },
    { not_yours: { problem: "Your role can't change this." } },
  );
  return saved.ok ? { ok: true } : saved;
}

const wrongTime = { fields: { time: "Enter a time such as 7h 30m." } };

/** Puts right how long someone's timer ran. */
export async function correctTime(id: string, code: string, typed: FormData): Promise<SaveResult> {
  const minutes = minutesOf(words(typed, "time"));
  if (minutes === undefined) return { ok: false, ...wrongTime };
  const saved = await change(
    `/task-${code}`,
    "timer_edit",
    { timer_id: id, minutes, reason: words(typed, "reason") },
    {
      "invalid: minutes": { fields: { time: "Enter up to 100 hours." } },
      "invalid: reason": { fields: { reason: "A reason is required." } },
      in_future: { fields: { time: "With this much time it would end later than now." } },
      overlaps: { fields: { time: "This much time would run into the next timer of this person." } },
      own_time: { problem: "Someone else has to correct your own time." },
      not_yours: { problem: "Your role can't correct time." },
    },
  );
  return saved.ok ? { ok: true } : saved;
}
