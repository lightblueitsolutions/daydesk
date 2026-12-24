"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { count } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { Figures } from "@/ui/figures";
import { Icon } from "@/ui/icon";
import { Panel } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { ProjectBadge } from "./marks";
import { NewProject } from "./projects";
import { dayRange, nearDay, type Choices, type WorkHome } from "./work";
import { StoppedNote, WorkHead } from "./timer-parts";

/** `choices` is given to people who may create projects. */
export function HomeHead({ projects, choices }: { projects: number; choices?: Choices }) {
  const { project } = useTerms();
  return (
    <WorkHead
      title="Work dashboard"
      description={`${count(projects, project.one, project.many)} you can see`}
      actions={choices && <NewProject choices={choices} />}
    />
  );
}

/** The first page of Work. Its numbers hold only what the person can see. `children` stand above them. */
export function Home({ home, choices, children }: { home: WorkHome; choices?: Choices; children?: ReactNode }) {
  const { project, task, team } = useTerms();
  const { today } = home;
  if (!home.projects && !home.tasks)
    return (
      <div className="stack">
        <StoppedNote />
        {children}
        <EmptyState text={choices ? `No ${project.many} yet. Create one.` : `No ${project.many} yet.`}>
          {choices && <NewProject small choices={choices} />}
        </EmptyState>
      </div>
    );
  return (
    <div className="stack">
      <StoppedNote />
      {children}
      <Figures
        figures={[
          {
            label: `Total ${project.many}`,
            icon: "folder",
            value: home.projects,
            note: `${home.active} active · ${home.completed} completed · ${home.on_hold} on hold`,
          },
          {
            label: `Overdue ${project.many}`,
            mark: "danger",
            value: home.overdue_projects,
            note: `have a ${task.one} past its due date`,
          },
          {
            label: "Due this week",
            mark: "warning",
            value: home.due_this_week,
            note: `${task.many}, ${dayRange(today, 6)}`,
          },
          {
            label: "Completion rate",
            mark: "success",
            value: home.tasks ? `${Math.round((home.done / home.tasks) * 100)}%` : "—",
            note: `${home.done} of ${home.tasks} ${task.many} · ${count(home.people, `${team.one} member`)}`,
          },
        ]}
      />
      <div className="split">
        <Panel title={project.Many} flush>
          <Table
            rows={home.listed}
            rowKey={(one) => one.code}
            href={(one) => `/project-${one.code}`}
            empty={`No ${project.many} yet.`}
            columns={[
              { head: "ID", cell: (one) => <span className="mono">{one.code}</span> },
              {
                head: project.One,
                cell: (one) => (
                  <>
                    {one.is_sub && <span className="subtle">↳ </span>}
                    {one.name}
                  </>
                ),
              },
              { head: "Owner", cell: (one) => one.owner },
              { head: "Status", cell: (one) => <ProjectBadge status={one.status} /> },
              { head: "Progress", cell: ({ tasks, done }) => <Progress share={tasks ? done / tasks : 0} /> },
              { head: "Due", cell: (one) => <span className="mono">{nearDay(one.due_on, today)}</span> },
            ]}
          />
          {home.projects > home.listed.length && (
            <Link className="li" href="/work-projects">
              {`All ${home.projects} ${project.many}`}
            </Link>
          )}
        </Panel>
        <div className="stack">
          <Panel title="Upcoming (next 7 days)" flush>
            {home.upcoming.map((one) => (
              <Line
                key={one.code}
                task={one}
                today={today}
                icon={
                  <span className="ic">
                    <Icon name="calendar" size={14} />
                  </span>
                }
              />
            ))}
            {!home.upcoming.length && <div className="empty">Nothing due this week.</div>}
            <More shown={home.upcoming.length} of={home.due_this_week} show="week" />
          </Panel>
          <Panel title="Overdue" flush>
            {home.late.map((one) => (
              <Line
                key={one.code}
                task={one}
                today={today}
                icon={
                  <span className="ic danger">
                    <Icon name="warning" size={14} />
                  </span>
                }
              />
            ))}
            {!home.late.length && <div className="empty">Nothing overdue.</div>}
            <More shown={home.late.length} of={home.overdue} show="overdue" />
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Progress({ share }: { share: number }) {
  const percent = `${Math.round(share * 100)}%`;
  return (
    <div className="row nw">
      <div className="bar" style={{ width: 90 }}>
        <span style={{ width: percent, background: "var(--accent)" }} />
      </div>
      <span className="ts">{percent}</span>
    </div>
  );
}

function Line({ task, today, icon }: { task: WorkHome["late"][number]; today: string; icon: ReactNode }) {
  return (
    <div className="li">
      {icon}
      <div className="bd">
        <b>
          <Link className="cover" href={`/task-${task.code}`}>
            {task.title}
          </Link>
        </b>
        <p>
          <span className="mono">{task.code}</span> · {task.assignee}
        </p>
      </div>
      <span className="ts">{nearDay(task.due_on, today)}</span>
    </div>
  );
}

/** Leads to the whole list when only its start is here. */
function More({ shown, of, show }: { shown: number; of: number; show: "week" | "overdue" }) {
  const { task } = useTerms();
  if (of <= shown) return null;
  return (
    // words-ok: an address
    <Link className="li" href={`/work-tasks?view=list&show=${show}`}>
      {`All ${of} ${task.many}`}
    </Link>
  );
}
