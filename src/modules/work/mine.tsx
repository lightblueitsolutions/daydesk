"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useOptimistic, useTransition } from "react";
import { timeOf } from "@/lib/dates";
import { count, duration } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Icon } from "@/ui/icon";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { useSaving } from "@/ui/saving";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { TabBar } from "@/ui/tabs";
import { markFavourite } from "./actions";
import { Due, loggedWords, PriorityMark, StatusBadge } from "./marks";
import { NewTask } from "./task-popup";
import { myTabs, onAPage, type Choices, type MyTab, type MyWork } from "./work";
import { StoppedNote, TaskTimer, WorkHead } from "./timer-parts";
import { useTimer } from "./timer-now";

/** `choices` is given to people who may add tasks. */
export function MyWorkHead({ day, open, choices }: { day: string; open: number; choices?: Choices }) {
  const { task } = useTerms();
  return (
    <WorkHead
      over={day}
      title="My Work"
      description={`${count(open, `open ${task.one}`, `open ${task.many}`)} · only one ${task.one} timer runs at a time; Pause stops only the ${task.one} timer`}
      actions={choices && <NewTask choices={choices} />}
    />
  );
}

/** The database names 50 at most. */
const projectsListed = 50;

const address = (tab: MyTab, page = 1) => {
  const asked = new URLSearchParams({ ...(tab !== "open" && { tab }), ...(page > 1 && { page: `${page}` }) });
  return asked.size ? `/work-my?${asked}` : "/work-my";
};

type Props = { mine: MyWork; tab: MyTab; page: number; timeZone: string };

/** The person's own tasks, with those they watch and those they marked. */
export function MyTasks({ mine, tab, page, timeZone }: Props) {
  const router = useRouter();
  const tabs = useId();
  const { project, task } = useTerms();
  const [open, setOpen] = useOptimistic(tab);
  const [, start] = useTransition();
  if (!Object.values(mine.counts).some(Boolean))
    return (
      <div className="stack">
        <StoppedNote />
        <EmptyState text={`No ${task.many} assigned to you yet.`}>
          <Link className="btn pri sm" href="/work-projects">
            <span>{`Browse ${project.many}`}</span>
          </Link>
        </EmptyState>
      </div>
    );
  return (
    <div className="stack">
      <StoppedNote />
      <TabBar
        id={tabs}
        label="My Work"
        tabs={myTabs.map(([key, words]) => [key, words, mine.counts[key]] as const)}
        open={open}
        choose={(next) =>
          start(() => {
            setOpen(next);
            router.replace(address(next), { scroll: false });
          })
        }
      />
      <div className="stack" role="tabpanel" id={`${tabs}-panel`} aria-labelledby={`${tabs}-${open}`}>
        <Panel title={task.Many} flush>
          <Table
            rows={mine.tasks}
            rowKey={(one) => one.id}
            empty="Nothing here."
            columns={[
              { head: "", cell: (one) => <Favourite task={one} /> },
              { head: task.One, cell: (one) => <span className="mono">{one.code}</span> },
              { head: "Title", cell: (one) => <Link href={`/task-${one.code}`}>{one.title}</Link> },
              { head: project.One, cell: (one) => one.project ?? <span className="subtle">Standalone</span> },
              { head: "Status", cell: (one) => <StatusBadge status={one.status} /> },
              { head: "Priority", cell: (one) => <PriorityMark priority={one.priority} /> },
              { head: "Due", cell: (one) => <Due task={one} today={mine.today} /> },
              { head: "Logged", cell: (one) => loggedWords(one.logged_min), number: true },
              { head: "Timer", cell: (one) => <TimerCell task={one} /> },
            ]}
          />
          <Pager page={page} size={onAPage} total={mine.found} address={(other) => address(tab, other)} />
        </Panel>
      </div>
      <div className="grid g2">
        <Panel title={`My ${project.many}`} flush>
          {mine.projects.map((one) => (
            <div className="li" key={one.code}>
              <span className="ic">
                <Icon name="folder" size={14} />
              </span>
              <div className="bd">
                <b>
                  <Link className="cover" href={`/project-${one.code}`}>
                    {one.name}
                  </Link>
                </b>
                <p className="mono">{one.code}</p>
              </div>
            </div>
          ))}
          {mine.projects.length === projectsListed && (
            <Link className="li" href="/work-projects">
              {`All ${project.many}`}
            </Link>
          )}
          {!mine.projects.length && <div className="empty">{`No ${project.many}.`}</div>}
        </Panel>
        <Today mine={mine} timeZone={timeZone} />
      </div>
    </div>
  );
}

/** The times of the person's own timers today. */
function Today({ mine, timeZone }: Pick<Props, "mine" | "timeZone">) {
  const { task } = useTerms();
  const at = (moment: string | null) => <span className="mono">{moment ? timeOf(moment, timeZone) : "now"}</span>;
  return (
    <Panel title={`Today's ${task.one} time`} flush>
      <Table
        rows={mine.time_today}
        rowKey={(one) => `${one.id} ${one.started_at}`}
        empty={`No ${task.one} time today.`}
        columns={[
          { head: "Start", cell: (one) => at(one.started_at) },
          { head: "End", cell: (one) => at(one.ended_at) },
          {
            head: task.One,
            cell: (one) => (
              <span className="mono" title={one.title ?? undefined}>
                {one.code}
              </span>
            ),
          },
          { head: "Time", cell: (one) => duration(one.minutes), number: true },
        ]}
      />
      {mine.time_today.length > 0 && (
        <p className="note" style={{ padding: "8px 12px" }}>
          {mine.tells_idle
            ? `${task.One} time only. Worked time and productivity come from monitoring.`
            : `Time from your ${task.one} timers.`}
        </p>
      )}
    </Panel>
  );
}

function TimerCell({ task }: { task: MyWork["tasks"][number] }) {
  const runs = useTimer()?.timer?.code === task.code;
  return runs || task.may_start ? <TaskTimer small stops task={task} /> : "—";
}

function Favourite({ task }: { task: MyWork["tasks"][number] }) {
  const [saving, save] = useSaving();
  const [on, show] = useOptimistic(task.is_favourite);
  return (
    <Button
      look="quiet"
      small
      icon="pin"
      title="Favourite"
      aria-label={`Favourite: ${task.title}`}
      aria-pressed={on}
      disabled={saving}
      onClick={() =>
        save(
          () => markFavourite(task.id, !on),
          on ? "Removed from favourites" : "Added to favourites",
          () => show(!on),
        )
      }
    />
  );
}
