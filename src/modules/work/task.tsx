"use client";

import Link from "next/link";
import { useOptimistic, useState } from "react";
import { shortMomentOf } from "@/lib/dates";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextArea, TextField, TickBox } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Badge, Tag } from "@/ui/marks";
import { Facts, PageHead, Panel } from "@/ui/page";
import { Person } from "@/ui/people";
import { useSaving } from "@/ui/saving";
import { Tabs } from "@/ui/tabs";
import { showToast } from "@/ui/toast";
import { addSubtask, archiveTask, moveTask, saveTask, setParent, watchTask } from "./actions";
import { Comments } from "./comments";
import { Files } from "./files";
import { Due, PriorityMark, StatusBadge } from "./marks";
import { pick } from "./project-popup";
import {
  change,
  minutesToHours,
  nearDay,
  optionsOf,
  priorities,
  statuses,
  taskBoxes,
  type Choices,
  type Status,
  type Task,
} from "./work";

type Props = {
  task: Task;
  timeZone: string;
  /** Given to people who may change the task. */
  choices?: Choices;
};

export function OneTask({ task, timeZone, choices }: Props) {
  const terms = useTerms();
  const { comments, history } = task;
  return (
    <>
      <Head task={task} />
      <div className="stack">
        {task.is_archived && <Archived task={task} />}
        <div className="split">
          <div className="stack">
            <Tabs
              label={`${terms.task.One} ${task.code}`}
              tabs={[
                [
                  "details",
                  "Details",
                  <div className="stack" key="details">
                    <Panel title="Description">
                      {task.description ? (
                        <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{task.description}</p>
                      ) : (
                        <p className="muted small">No description.</p>
                      )}
                    </Panel>
                    {!task.parent && !task.has_hidden_parent && <Subtasks task={task} choices={choices} />}
                    <Files task={task} timeZone={timeZone} />
                  </div>,
                ],
                ["comments", "Comments", <Comments key="comments" task={task} timeZone={timeZone} />, comments.length],
                ["history", "History", <History key="history" task={task} timeZone={timeZone} />, history.length],
              ]}
            />
          </div>
          <div className="stack">
            <Fields task={task} choices={choices} />
          </div>
        </div>
      </div>
    </>
  );
}

function Head({ task }: { task: Task }) {
  const terms = useTerms();
  const [saving, save] = useSaving();
  const { project, board } = task;
  return (
    <PageHead
      back={
        project
          ? { href: `/project-${project.code}`, label: project.name }
          : { href: "/work-tasks", label: `All ${terms.task.many}` }
      }
      over={
        <div className="row">
          {project ? (
            <>
              <Link href={`/project-${project.code}`}>{project.name}</Link> / <span>{board?.name}</span> /{" "}
            </>
          ) : (
            "Standalone / "
          )}
          <b className="mono" style={{ color: "var(--ink)" }}>
            {task.code}
          </b>
        </div>
      }
      title={task.title}
      description={[
        task.type,
        `assigned to ${task.assignee.name}`,
        task.due_on && `due ${nearDay(task.due_on, task.today)}`,
      ]
        .filter(Boolean)
        .join(" · ")}
      actions={
        task.status === "done" ? (
          <Badge kind="success">Done</Badge>
        ) : (
          task.may_edit &&
          !task.is_archived && (
            <>
              {task.status === "todo" && (
                <Button
                  icon="play"
                  disabled={saving}
                  onClick={() =>
                    save(() => moveTask(task.id, task.code, "in_progress"), `${task.code} → ${statuses.in_progress[0]}`)
                  }
                >
                  Start
                </Button>
              )}
              <Button
                look="main"
                icon="check"
                disabled={saving}
                onClick={() => save(() => moveTask(task.id, task.code, "done"), `${task.code} completed`)}
              >
                Complete
              </Button>
            </>
          )
        )
      }
    />
  );
}

function Archived({ task }: { task: Task }) {
  const terms = useTerms();
  const [saving, save] = useSaving();
  return (
    <div className="ban">
      <Icon name="folder" />
      <span className="sp">{`This ${terms.task.one} is archived.`}</span>
      {task.may_edit && (
        <Button
          small
          disabled={saving}
          onClick={() => save(() => archiveTask(task.id, task.code, false), "Brought back")}
        >
          Restore
        </Button>
      )}
    </div>
  );
}

function Subtasks({ task, choices }: Pick<Props, "task" | "choices">) {
  const [saving, save] = useSaving();
  const [title, setTitle] = useState("");
  // Kept until it is saved, so that pressing twice adds one.
  const [id, setId] = useState(() => crypto.randomUUID());
  const add = () => {
    if (!title.trim()) return showToast("Type a subtask first");
    // The person who has the task gets its parts too, unless they are out of reach for whoever adds them.
    const assignee = choices!.people.find((person) => person.id === task.assignee.id)?.id ?? choices!.me;
    save(async () => {
      const answer = await addSubtask(id, task, assignee, title.trim());
      if (answer.ok) {
        setTitle("");
        setId(crypto.randomUUID());
      }
      return answer;
    }, "Subtask added");
  };
  return (
    <Panel title="Subtasks">
      {task.subtasks.map((one) => (
        <Subtask key={one.id} subtask={one} />
      ))}
      {!task.subtasks.length && (
        <div className="empty" style={{ padding: 12 }}>
          No subtasks.
        </div>
      )}
      {choices && !task.is_archived && (
        <form
          className="row"
          style={{ marginTop: 8 }}
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <input
            className="inp"
            placeholder="Add a subtask"
            aria-label="New subtask"
            style={{ maxWidth: 320 }}
            maxLength={200}
            readOnly={saving}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <Button small type="submit" disabled={saving}>
            Add
          </Button>
        </form>
      )}
    </Panel>
  );
}

function Subtask({ subtask }: { subtask: Task["subtasks"][number] }) {
  const [saving, save] = useSaving();
  const [done, show] = useOptimistic(subtask.status === "done");
  return (
    <div className={done ? "check done" : "check"}>
      <button
        type="button"
        role="checkbox"
        className="cb"
        aria-checked={done}
        aria-label={subtask.title}
        disabled={saving || !subtask.may_edit}
        onClick={() =>
          save(
            () => moveTask(subtask.id, subtask.code, done ? "todo" : "done"),
            `${subtask.code} → ${statuses[done ? "todo" : "done"][0]}`,
            () => show(!done),
          )
        }
      >
        {done && <Icon name="check" size={12} />}
      </button>
      <span>
        <Link href={`/task-${subtask.code}`}>{subtask.title}</Link>
      </span>
    </div>
  );
}

function History({ task, timeZone }: Pick<Props, "task" | "timeZone">) {
  const words = useTerms();
  return (
    <Panel title="History" flush>
      {task.history.map((one, place) => (
        <div className="li" key={place}>
          <span className="ic">
            <Icon name="history" size={14} />
          </span>
          <div className="bd">
            <b>{one.by}</b>
            <p style={{ overflowWrap: "anywhere" }}>{change(one, words, task.today)}</p>
          </div>
          <span className="ts">{shortMomentOf(one.at, timeZone)}</span>
        </div>
      ))}
      {!task.history.length && <div className="empty">No changes yet.</div>}
    </Panel>
  );
}

function Fields({ task, choices }: Pick<Props, "task" | "choices">) {
  const [open, setOpen] = useState<"edit" | "parent" | "archive">();
  const [saving, save] = useSaving();
  const { task: word } = useTerms();
  const close = () => setOpen(undefined);
  const mayEdit = choices && !task.is_archived;
  return (
    <Panel title="Fields">
      <Facts
        facts={[
          [`${word.One} ID`, task.code, true],
          ["Status", mayEdit ? <StatusChoice task={task} /> : <StatusBadge status={task.status} />],
          ["Priority", <PriorityMark key="priority" priority={task.priority} />],
          ["Assignee", <Person key="assignee" name={task.assignee.name} />],
          ...(task.start_on
            ? [["Start", nearDay(task.start_on, task.today), true] satisfies [string, string, boolean]]
            : []),
          ["Due", <Due key="due" task={task} today={task.today} />],
          ["Type", task.type],
          ...(task.parent
            ? [
                [
                  "Parent",
                  <Link key="parent" className="mono" href={`/task-${task.parent.code}`} title={task.parent.title}>
                    {task.parent.code}
                  </Link>,
                ] satisfies [string, React.ReactNode],
              ]
            : task.has_hidden_parent
              ? [["Parent", "Not open to you"] satisfies [string, string]]
              : []),
          [
            "Labels",
            task.labels.length > 0 && (
              <div className="pill-list">
                {task.labels.map((label) => (
                  <Tag key={label}>{label}</Tag>
                ))}
              </div>
            ),
          ],
          [
            "Watchers",
            <span key="watchers">
              {task.watchers.map(({ name }) => name).join(", ") || "—"}{" "}
              <Button
                look="quiet"
                small
                disabled={saving}
                onClick={() =>
                  save(
                    () => watchTask(task.id, task.code, !task.i_watch),
                    task.i_watch ? "You no longer watch this" : "You watch this now",
                  )
                }
              >
                {task.i_watch ? "Unwatch" : "Watch"}
              </Button>
            </span>,
          ],
          ["Billable", task.is_billable ? "Yes" : "No"],
        ]}
      />
      {mayEdit && (
        <div className="row" style={{ marginTop: 10 }}>
          <Button small onClick={() => setOpen("edit")}>
            Edit
          </Button>
          {!task.has_hidden_parent && (task.parent || task.can_be_parent.length > 0) && (
            <Button small onClick={() => setOpen("parent")}>
              Set parent
            </Button>
          )}
          <Button small onClick={() => setOpen("archive")}>
            Archive
          </Button>
        </div>
      )}
      {open === "edit" && choices && <EditPopup task={task} choices={choices} onClose={close} />}
      {open === "parent" && <ParentPopup task={task} onClose={close} />}
      {open === "archive" && (
        <FormPopup
          title={`Archive ${word.one}?`}
          save={() => archiveTask(task.id, task.code, true)}
          saveLabel="Archive"
          done="Archived"
          onClose={close}
        >
          <p>It leaves the lists and keeps its comments, files and history. You can bring it back at any time.</p>
        </FormPopup>
      )}
    </Panel>
  );
}

function StatusChoice({ task }: { task: Task }) {
  const [saving, save] = useSaving();
  const [status, show] = useOptimistic(task.status);
  return (
    <select
      className="inp"
      style={{ height: 26 }}
      aria-label="Status"
      value={status}
      disabled={saving}
      onChange={(event) => {
        const to = event.target.value as Status;
        save(
          () => moveTask(task.id, task.code, to),
          `${task.code} → ${statuses[to][0]}`,
          () => show(to),
        );
      }}
    >
      {optionsOf(statuses).map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
}

function ParentPopup({ task, onClose }: { task: Task; onClose: () => void }) {
  const { task: word } = useTerms();
  const names = task.can_be_parent.map((one) => ({ id: one.id, name: `${one.code} ${one.title}` }));
  const now = task.parent && { id: task.parent.id, name: `${task.parent.code} ${task.parent.title}` };
  return (
    <FormPopup
      title="Set parent"
      save={async (typed) => {
        const answer = await setParent(task.id, task.code, typed);
        const done = typed.get("parent") ? `Parent set · this ${word.one} is now a subtask` : "Parent removed";
        return answer.ok ? { ok: true, done } : answer;
      }}
      onClose={onClose}
    >
      <SelectField
        name="parent"
        label={`Parent ${word.one}`}
        options={pick(names, now, "— none —")}
        defaultValue={now?.id}
      />
    </FormPopup>
  );
}

function EditPopup({ choices, onClose, ...props }: { task: Task; choices: Choices; onClose: () => void }) {
  // As it was when the form opened, also when the page behind it is renewed.
  const [task] = useState(props.task);
  const { task: word } = useTerms();
  const boards = choices.projects.find((one) => one.id === task.project?.id)?.boards ?? [];
  return (
    <FormPopup
      title={`Edit ${word.one}`}
      note={task.code}
      wide
      save={(typed) => saveTask(task.id, task.code, taskBoxes(task), typed)}
      done="Saved"
      onClose={onClose}
    >
      <TextField name="title" label="Title" defaultValue={task.title} maxLength={200} />
      <TextArea
        name="description"
        label="Description"
        rows={5}
        defaultValue={task.description ?? ""}
        maxLength={20_000}
      />
      <div className="grid g2">
        <SelectField
          name="assignee"
          label="Assignee"
          options={pick(choices.people, task.assignee)}
          defaultValue={task.assignee.id}
        />
        <SelectField name="priority" label="Priority" options={optionsOf(priorities)} defaultValue={task.priority} />
        <SelectField
          name="type"
          label="Type"
          options={pick(choices.types, { id: task.type_id, name: task.type })}
          defaultValue={task.type_id}
        />
        {task.project && (
          <SelectField name="board" label="Board" options={pick(boards, task.board)} defaultValue={task.board?.id} />
        )}
        <TextField name="start_on" type="date" label="Start" defaultValue={task.start_on ?? ""} />
        <TextField name="due_on" type="date" label="Due" defaultValue={task.due_on ?? ""} />
        <TextField
          name="estimate"
          label="Estimate (hours)"
          inputMode="decimal"
          defaultValue={minutesToHours(task.estimate_min)}
        />
        <TextField
          name="labels"
          label="Labels"
          hint="Separate them with commas"
          defaultValue={task.labels.join(", ")}
        />
      </div>
      <TickBox name="is_billable" label="Billable" defaultChecked={task.is_billable} />
    </FormPopup>
  );
}
