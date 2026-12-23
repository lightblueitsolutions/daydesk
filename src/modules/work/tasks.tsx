"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { useTerms } from "@/modules/words/context";
import { Chips } from "@/ui/chips";
import { StatusMark } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import { PriorityMark } from "./marks";
import { NewTask } from "./task-popup";
import { filters, nearDay, onAPage, statuses, type Choices, type Filter, type TasksPage } from "./work";

/** `choices` is given to people who may add tasks. */
export function AllTasksHead({ choices }: { choices?: Choices }) {
  const { project, task } = useTerms();
  return (
    <PageHead
      title={`All ${task.many}`}
      description={`${task.One} IDs carry the ${project.one} code (P004-TSK-019); standalone ${task.many} use TSK-0019.`}
      actions={choices && <NewTask choices={choices} />}
    />
  );
}

/** Where a list stands: its page, and on a project's page the board that is open. */
type Place = { path: string; board?: string };

const address = ({ path, board }: Place, show: Filter, page = 1) => {
  const asked = new URLSearchParams({
    ...(board && { board }),
    ...(show !== "all" && { show }),
    ...(page > 1 && { page: `${page}` }),
  });
  return asked.size ? `${path}?${asked}` : path;
};

type Props = { list: TasksPage; show: Filter; page: number; place: Place; choices?: Choices };

/** Tasks with their quick filters. */
export function TaskList({ list, show, page, place, choices }: Props) {
  const router = useRouter();
  const { task } = useTerms();
  const [filter, choose] = useOptimistic(show);
  const [, start] = useTransition();
  if (!list.found && show === "all" && !place.board)
    return <EmptyState text={`No ${task.many} yet.`}>{choices && <NewTask small choices={choices} />}</EmptyState>;
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <span className="sp" />
        <Chips
          label="Show"
          options={filters}
          chosen={filter}
          choose={(next) =>
            start(() => {
              choose(next);
              router.replace(address(place, next), { scroll: false });
            })
          }
        />
      </div>
      {list.tasks.length ? (
        <Panel title={task.Many} flush>
          {list.tasks.map((one) => (
            <div className="li" key={one.id}>
              <StatusMark kind={statuses[one.status][1]} />
              <div className="bd">
                <b>
                  <Link className="cover" href={`/task-${one.code}`}>
                    {one.title}
                  </Link>
                </b>
                <p>
                  <span className="mono">{one.code}</span> · {one.assignee} · {statuses[one.status][0]}
                </p>
              </div>
              <PriorityMark priority={one.priority} />
              <span className="ts">{nearDay(one.due_on, list.today)}</span>
            </div>
          ))}
          <Pager page={page} size={onAPage} total={list.found} address={(other) => address(place, show, other)} />
        </Panel>
      ) : (
        <div className="card">
          <div className="empty">{`No ${task.many} match.`}</div>
        </div>
      )}
    </>
  );
}
