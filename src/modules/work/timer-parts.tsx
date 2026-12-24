"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, type ComponentProps } from "react";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import type { SaveResult } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { StatusMark } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { chooseIdlePause, pauseTimer, resumeTimer, sawStop, startTimer, stopTimer } from "./timer-actions";
import { clockTime, type IdleChoice, type TimerNow } from "./timer";
import { useSeconds, useTimer } from "./timer-now";

type Running = NonNullable<TimerNow["timer"]>;

/** Saves something about the timer. When that was too late, the page shows what the timer does now. */
function useTiming() {
  const router = useRouter();
  const [saving, save] = useSaving();
  const time = (work: () => Promise<SaveResult>, done = "", failed?: string) =>
    save(
      async () => {
        const answer = await work();
        if (!answer.ok) router.refresh();
        return answer;
      },
      done,
      undefined,
      failed,
    );
  return [saving, time] as const;
}

/** Pauses the timer, or lets it go on. */
function useTurn(now: TimerNow | undefined) {
  const [saving, time] = useTiming();
  const turn = ({ id, state }: Running) =>
    state === "running"
      ? time(
          () => pauseTimer(id),
          now?.tells_idle ? "Timer paused. Worked time and productivity still follow monitoring." : "Timer paused",
        )
      : time(() => resumeTimer(id), "Timer resumed");
  return [saving, turn] as const;
}

/** The time of the running task in the top bar of every page. Pressing it pauses the timer. */
export function TimerChip() {
  const now = useTimer();
  return now?.timer ? <Chip now={now} timer={now.timer} /> : null;
}

function Chip({ now, timer }: { now: TimerNow; timer: Running }) {
  const { task } = useTerms();
  const [saving, turn] = useTurn(now);
  const runs = timer.state === "running";
  const seconds = useSeconds(now);
  return (
    <button
      type="button"
      className={runs ? "tmr run hide-sm" : "tmr hide-sm"}
      title={`Running ${task.one} ${timer.code}`}
      aria-label={`${runs ? "Pause" : "Resume"} the timer on ${timer.code}, ${clockTime(seconds)}`}
      disabled={saving}
      onClick={() => turn(timer)}
    >
      <span>{clockTime(seconds)}</span>
      <span className="pb">
        <Icon name={runs ? "pause" : "play"} size={12} />
      </span>
    </button>
  );
}

/** The head of a page of Work, with the running task under it. */
export const WorkHead = (props: ComponentProps<typeof PageHead>) => (
  <>
    <PageHead {...props} />
    <RunningTask />
  </>
);

function RunningTask() {
  const now = useTimer();
  return now?.timer ? <Bar now={now} timer={now.timer} /> : null;
}

function Bar({ now, timer }: { now: TimerNow; timer: Running }) {
  const { task } = useTerms();
  const { code, title, project, state, pauses } = timer;
  const seconds = useSeconds(now);
  const about = [
    title === null ? `This ${task.one} isn't open to you any more` : (project ?? "Standalone"),
    state === "private" && "paused, because Private time is on",
    now.tells_idle &&
      state !== "private" &&
      (state === "idle"
        ? "paused, because the device is idle"
        : pauses
          ? "pauses when the device is idle"
          : "doesn't pause when idle"),
    `safety stop after ${now.safety_hours}h`,
  ];
  return (
    <section className="runbar" aria-label={`Running ${task.one}`}>
      <Icon name={state === "running" ? "play" : "pause"} />
      <span className="tm">{clockTime(seconds)}</span>
      <span className="sp">
        <b className="mono">{code}</b> {title}
        <span className="mini">{about.filter(Boolean).map((words) => ` · ${words}`)}</span>
      </span>
      <Turn small />
      <Stop />
      {title !== null && (
        <ButtonLink look="quiet" small href={`/task-${code}`}>
          Open
        </ButtonLink>
      )}
    </section>
  );
}

function Turn({ small }: { small?: boolean }) {
  const now = useTimer();
  const [saving, turn] = useTurn(now);
  if (!now?.timer) return null;
  const runs = now.timer.state === "running";
  return (
    <Button small={small} icon={runs ? "pause" : "play"} disabled={saving} onClick={() => turn(now.timer!)}>
      {runs ? "Pause" : "Resume"}
    </Button>
  );
}

function Stop() {
  const now = useTimer();
  const [saving, time] = useTiming();
  return (
    <Button small icon="stop" disabled={saving} onClick={() => now?.timer && time(() => stopTimer(now.timer!.id))}>
      Stop
    </Button>
  );
}

type Timed = { id: string; code: string; may_start: boolean };

/** Starts the timer of a task, or pauses the one that runs on it. */
export function TaskTimer({ task, small, stops }: { task: Timed; small?: boolean; stops?: boolean }) {
  const now = useTimer();
  const [saving, time] = useTiming();
  if (now?.timer?.code === task.code)
    return stops ? (
      <span className="row nw">
        <Turn small={small} />
        <Stop />
      </span>
    ) : (
      <Turn small={small} />
    );
  if (!task.may_start) return null;
  return (
    <Button
      small={small}
      icon="play"
      disabled={saving}
      onClick={() => time(() => startTimer(task), "", "Couldn't start the timer. Check your connection.")}
    >
      Start
    </Button>
  );
}

/** Says once that a forgotten timer stopped by itself. */
export function StoppedNote() {
  const stopped = useTimer()?.stopped;
  const [saving, save] = useSaving();
  if (!stopped) return null;
  return (
    <div className="ban danger">
      <StatusMark kind="danger" />
      <span className="sp">
        Your timer on <b className="mono">{stopped.code}</b>
        {` stopped automatically after ${stopped.hours} hours. Your manager can correct the time with a reason.`}
      </span>
      <Button small disabled={saving} onClick={() => save(() => sawStop(stopped.id), "Noted")}>
        Got it
      </Button>
    </div>
  );
}

/** Whether timers on a project or a task pause while the device is idle. */
export function IdlePanel(props: {
  title: string;
  kind: "project" | "task";
  record: { id: string; code: string };
  chosen: IdleChoice;
  /** What happens when nothing is chosen here. */
  inherits: string;
  note: string;
  done: string;
  mayEdit: boolean;
}) {
  const { title, kind, record } = props;
  const [saving, save] = useSaving();
  const [chosen, show] = useOptimistic(props.chosen);
  const choices: [IdleChoice, string][] = [
    ["inherit", props.inherits],
    ["on", "Pause when idle"],
    ["off", "Don't pause"],
  ];
  return (
    <Panel title={title}>
      <div className="seg" role="group" aria-label={title}>
        {choices.map(([choice, words]) => (
          <button
            key={choice}
            type="button"
            className={choice === chosen ? "on" : undefined}
            aria-pressed={choice === chosen}
            disabled={saving || !props.mayEdit}
            onClick={() =>
              choice !== chosen &&
              save(
                () => chooseIdlePause(kind, record, choice),
                props.done,
                () => show(choice),
              )
            }
          >
            {words}
          </button>
        ))}
      </div>
      <p className="note" style={{ marginTop: 8 }}>
        {props.note}
      </p>
    </Panel>
  );
}
