"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Chips, Segments } from "@/ui/chips";
import { FormPopup, TextField } from "@/ui/form";
import { StatusMark, Tag } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { useSaving } from "@/ui/saving";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { removeView, saveView } from "./actions";
import { TaskBoard } from "./board";
import { Gantt } from "./gantt";
import { Due, loggedWords, PriorityMark, StatusBadge } from "./marks";
import { NewTask } from "./task-popup";
import {
  filters,
  minutesToHours,
  nearDay,
  onABoard,
  onAPage,
  statuses,
  tasksAddress,
  views,
  type Choices,
  type Look,
  type SavedView,
  type TasksPage,
} from "./work";

/** Where a list of tasks stands: its page, and the project that the page is about, with its first board. */
type Place = { path: string; project?: string; firstBoard?: string };
type Props = {
  list: TasksPage;
  look: Look;
  place: Place;
  /** Given to people who may add tasks here. */
  choices?: Choices;
};

/** The same tasks as a list, a board, a table or a Gantt chart, with quick filters and saved views. */
export function TaskViews({ list, look, place, choices }: Props) {
  const router = useRouter();
  const { task } = useTerms();
  const [now, change] = useOptimistic(look);
  const [, start] = useTransition();
  if (!list.found && look.show === "all" && !look.board && !list.views.length)
    return <EmptyState text={`No ${task.many} yet.`}>{choices && <NewTask small choices={choices} />}</EmptyState>;
  const go = (next: Partial<Look>) =>
    start(() => {
      const then = { ...now, page: 1, ...next };
      change(then);
      router.replace(tasksAddress(place.path, then), { scroll: false });
    });
  const { view, page = 1 } = look;
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <Segments label="View" options={views} chosen={now.view} choose={(next) => go({ view: next })} />
        <span className="sp" />
        <Chips label="Show" options={filters} chosen={now.show} choose={(next) => go({ show: next })} />
        <KeepView views={list.views} look={now} place={place} />
      </div>
      <SavedViews views={list.views} look={now} place={place} />
      {/* A board without cards still has its columns, to add the first one to. */}
      {list.tasks.length || (view === "board" && look.show === "all" && !list.found) ? (
        <>
          {view === "board" && (
            <TaskBoard
              list={list}
              addTo={choices && ((status) => ({ choices, status, project: place.project, board: look.board }))}
            />
          )}
          {view === "gantt" && <Gantt list={list} />}
          {view === "table" && <TaskTable list={list} />}
          {view === "list" && <TaskLines list={list} />}
        </>
      ) : (
        <div className="card">
          <div className="empty">{list.found ? `No ${task.many} on this page.` : `No ${task.many} match.`}</div>
        </div>
      )}
      <Pager
        page={page}
        size={view === "board" ? onABoard : onAPage}
        total={list.found}
        address={(other) => tasksAddress(place.path, { ...look, page: other })}
      />
    </>
  );
}

const addressOf = (one: SavedView) =>
  // words-ok: an address
  tasksAddress(one.project ? `/project-${one.project}` : "/work-tasks", {
    view: one.layout,
    show: one.show,
    board: one.board ?? undefined,
  });
/** Whether a saved view is what the page shows. One whose board was removed opens the first board. */
const isOpen = (one: SavedView, look: Look, { path, firstBoard }: Place) =>
  addressOf({ ...one, board: one.board ?? firstBoard ?? null }) === tasksAddress(path, { ...look, page: 1 });

/** The views that this person kept, one press away. */
function SavedViews({ views, look, place }: { views: SavedView[]; look: Look; place: Place }) {
  if (!views.length) return null;
  return (
    <nav className="row" style={{ marginBottom: 12 }} aria-label="Saved views">
      <span className="small muted">Saved views</span>
      {views.map((one) => {
        const open = isOpen(one, look, place);
        return (
          <Link
            key={one.id}
            className={open ? "chip on" : "chip"}
            aria-current={open ? "true" : undefined}
            href={addressOf(one)}
            scroll={false}
          >
            {one.name}
          </Link>
        );
      })}
    </nav>
  );
}

function KeepView({ views, look, place }: { views: SavedView[]; look: Look; place: Place }) {
  const [open, setOpen] = useState(false);
  const [id, setId] = useState("");
  const [saving, save] = useSaving();
  const { task } = useTerms();
  const kept = views.find((one) => isOpen(one, look, place));
  if (kept)
    return (
      <Button
        small
        icon="pin"
        disabled={saving}
        onClick={() => save(() => removeView(kept.id, place.path), "View removed")}
      >
        Remove view
      </Button>
    );
  return (
    <>
      <Button
        small
        icon="pin"
        onClick={() => {
          setId(crypto.randomUUID());
          setOpen(true);
        }}
      >
        Save view
      </Button>
      {open && (
        <FormPopup
          title="Save this view"
          save={(typed) => saveView(id, place, look, typed)}
          saveLabel="Save"
          done="View saved · find it under Saved views"
          onClose={() => setOpen(false)}
        >
          <TextField name="name" label="Name" placeholder={`My overdue ${task.many}`} maxLength={60} />
        </FormPopup>
      )}
    </>
  );
}

function TaskLines({ list }: { list: TasksPage }) {
  return (
    <Panel title={useTerms().task.Many} flush>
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
    </Panel>
  );
}

function TaskTable({ list }: { list: TasksPage }) {
  const { task } = useTerms();
  return (
    <Panel title={task.Many} flush>
      <Table
        rows={list.tasks}
        rowKey={(one) => one.id}
        href={(one) => `/task-${one.code}`}
        empty="Nothing here."
        columns={[
          { head: task.One, cell: (one) => <span className="mono">{one.code}</span> },
          { head: "Title", cell: (one) => one.title },
          { head: "Type", cell: (one) => one.type },
          { head: "Assignee", cell: (one) => one.assignee },
          { head: "Status", cell: (one) => <StatusBadge status={one.status} /> },
          { head: "Priority", cell: (one) => <PriorityMark priority={one.priority} /> },
          { head: "Due", cell: (one) => <Due task={one} today={list.today} /> },
          {
            head: "Estimate",
            cell: (one) => (one.estimate_min === null ? "—" : `${minutesToHours(one.estimate_min)}h`),
            number: true,
          },
          { head: "Logged", cell: (one) => loggedWords(one.logged_min), number: true },
          {
            head: "Labels",
            cell: (one) =>
              one.labels.length
                ? one.labels.map((label, place) => (
                    <span key={label}>
                      {place > 0 && " "}
                      <Tag>{label}</Tag>
                    </span>
                  ))
                : "—",
          },
        ]}
      />
    </Panel>
  );
}
