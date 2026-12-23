"use client";

import Link from "next/link";
import { useOptimistic, useState } from "react";
import { shortMomentOf } from "@/lib/dates";
import { duration } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextArea, TextField, TickBox, type SaveResult } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Figures } from "@/ui/figures";
import { Badge, StatusMark, Tag } from "@/ui/marks";
import { Facts, Panel } from "@/ui/page";
import { Person } from "@/ui/people";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { Tabs } from "@/ui/tabs";
import { showToast } from "@/ui/toast";
import {
  addChecklistItem,
  addDependency,
  addSubtask,
  archiveTask,
  giveFeedback,
  moveTask,
  removeChecklistItem,
  removeDependency,
  saveTask,
  setParent,
  tickChecklistItem,
  watchTask,
} from "./actions";
import { Comments } from "./comments";
import { Files } from "./files";
import { Due, loggedWords, PriorityMark, StatusBadge } from "./marks";
import { pick } from "./project-popup";
import { repeatWords } from "./setup";
import {
  change,
  minutesToHours,
  nearDay,
  optionsOf,
  priorities,
  statuses,
  taskBoxes,
  type Choices,
  type OwnField,
  type Status,
  type Task,
} from "./work";
import { IdlePanel, TaskTimer, WorkHead } from "./timer-parts";
import { correctTime } from "./timer-actions";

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
        <StoppedByItself task={task} timeZone={timeZone} />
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
                    <Parts task={task} choices={choices} />
                    <Files task={task} timeZone={timeZone} />
                    {task.status === "done" && <Feedback task={task} />}
                  </div>,
                ],
                ["comments", "Comments", <Comments key="comments" task={task} timeZone={timeZone} />, comments.length],
                ["time", "Time", <TimeOnTask key="time" task={task} timeZone={timeZone} />],
                ["history", "History", <History key="history" task={task} timeZone={timeZone} />, history.length],
              ]}
            />
          </div>
          <div className="stack">
            <Fields task={task} choices={choices} />
            {task.idle_pause && (
              <IdlePanel
                title="Timer when PC is idle"
                kind="task"
                record={task}
                chosen={task.idle_pause}
                inherits={task.project ? `From ${terms.project.one}` : "Company default"}
                note={`For phone calls or site visits choose "Don't pause". Forgotten timers stop at ${task.safety_hours} hours.`}
                done={`Saved for this ${terms.task.one}`}
                mayEdit={task.may_edit && !task.is_archived}
              />
            )}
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
    <WorkHead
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
              <TaskTimer task={task} />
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

/** A forgotten timer that the safety stop ended lately, until someone has put its time right. */
function StoppedByItself({ task, timeZone }: Pick<Props, "task" | "timeZone">) {
  const [open, setOpen] = useState(false);
  const { stopped, may_edit } = task.time;
  if (!stopped) return null;
  const { is_mine, hours } = stopped;
  return (
    <div className="ban danger">
      <StatusMark kind="danger" />
      <span className="sp">
        <b>Stopped automatically</b>
        {` after ${hours} hours on ${shortMomentOf(stopped.at, timeZone)}. `}
        {is_mine
          ? `Your timer on ${task.code} stopped automatically after ${hours} hours.`
          : "The employee sees this next time they open Work."}
      </span>
      {may_edit && !is_mine && (
        <Button small onClick={() => setOpen(true)}>
          Edit time with reason
        </Button>
      )}
      {open && <EditTime task={task} time={stopped} onClose={() => setOpen(false)} />}
    </div>
  );
}

type Edited = Pick<Task["time"]["entries"][number], "id" | "who" | "minutes">;

function EditTime({ task, time, onClose }: { task: Task; time: Edited; onClose: () => void }) {
  return (
    <FormPopup
      title="Edit tracked time"
      note={`${task.code} · ${time.who}`}
      save={(typed) => correctTime(time.id, task.code, typed)}
      done="Time corrected · reason logged"
      onClose={onClose}
    >
      <TextField name="time" label="Correct time" defaultValue={duration(time.minutes)} maxLength={20} />
      <TextField
        name="reason"
        label="Reason (logged)"
        placeholder="e.g. Render ran overnight, confirmed by phone"
        maxLength={500}
      />
    </FormPopup>
  );
}

/** How long timers ran on the task, against its estimate. */
function TimeOnTask({ task, timeZone }: Pick<Props, "task" | "timeZone">) {
  const { task: word } = useTerms();
  const [edited, setEdited] = useState<Edited>();
  const { estimate_min, logged_min } = task;
  const { entries } = task.time;
  const share = estimate_min && logged_min !== null ? Math.round((logged_min / estimate_min) * 100) : undefined;
  const at = (moment: string) => <span className="mono">{shortMomentOf(moment, timeZone)}</span>;
  return (
    <Panel title={`Time on this ${word.one}`}>
      <Figures
        figures={[
          { label: "Estimate", icon: "clock", value: estimate_min === null ? "—" : `${minutesToHours(estimate_min)}h` },
          {
            label: task.tells_idle ? "Tracked" : "Logged",
            mark: share !== undefined && share > 110 ? "danger" : "success",
            value: loggedWords(logged_min),
            note: share === undefined ? undefined : `${share}% of estimate`,
          },
        ]}
      />
      <div style={{ marginTop: 12 }}>
        <Table
          rows={entries}
          rowKey={(one) => one.id}
          empty="No time yet."
          columns={[
            { head: "Who", cell: (one) => one.who },
            { head: "Start", cell: (one) => at(one.started_at) },
            { head: "End", cell: (one) => (one.ended_at ? at(one.ended_at) : "now") },
            { head: "Time", cell: (one) => duration(one.minutes), number: true },
            { head: "Note", cell: (one) => <TimeNote time={one} /> },
            ...(entries.some((one) => one.may_edit)
              ? [
                  {
                    head: "",
                    cell: (one: Task["time"]["entries"][number]) =>
                      one.may_edit && (
                        <Button
                          small
                          aria-label={`Edit the time of ${one.who}, ${shortMomentOf(one.started_at, timeZone)}`}
                          onClick={() => setEdited(one)}
                        >
                          Edit
                        </Button>
                      ),
                  },
                ]
              : []),
          ]}
        />
      </div>
      {edited && <EditTime task={task} time={edited} onClose={() => setEdited(undefined)} />}
    </Panel>
  );
}

function TimeNote({ time }: { time: Task["time"]["entries"][number] }) {
  const byItself = time.stop_reason === "safety";
  if (!byItself && !time.edit_reason) return "—";
  return (
    <span style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>
      {byItself && <Badge kind="danger">Stopped automatically</Badge>}
      {time.edit_reason && `${byItself ? " " : ""}Corrected by ${time.edited_by}: ${time.edit_reason}`}
    </span>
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

/** Its subtasks, unless it is one itself, and its checklist. */
function Parts({ task, choices }: Pick<Props, "task" | "choices">) {
  const mayHaveSubtasks = !task.parent && !task.has_hidden_parent;
  const mayChange = choices && !task.is_archived;
  const addPart = (id: string, title: string) => {
    // The person who has the task gets its parts too, unless they are out of reach for whoever adds them.
    const assignee = choices!.people.find((person) => person.id === task.assignee.id)?.id ?? choices!.me;
    return addSubtask(id, task, assignee, title);
  };
  return (
    <Panel title={mayHaveSubtasks ? "Subtasks and checklist" : "Checklist"}>
      {task.subtasks.map((one) => (
        <Tick
          key={one.id}
          name={one.title}
          href={`/task-${one.code}`}
          done={one.status === "done"}
          mayChange={one.may_edit}
          tick={(done) => moveTask(one.id, one.code, done ? "done" : "todo")}
          says={(done) => `${one.code} → ${statuses[done ? "done" : "todo"][0]}`}
        />
      ))}
      {task.checklist.map((one) => (
        <Tick
          key={one.id}
          name={one.words}
          done={one.is_done}
          mayChange={Boolean(mayChange)}
          tick={(done) => tickChecklistItem(one.id, task.code, done)}
          says={(done) => (done ? "Ticked" : "Unticked")}
          remove={() => removeChecklistItem(one.id, task.code)}
        />
      ))}
      {!task.subtasks.length && !task.checklist.length && (
        <div className="empty" style={{ padding: 12 }}>
          {mayHaveSubtasks ? "No subtasks." : "Nothing here yet."}
        </div>
      )}
      {mayChange && mayHaveSubtasks && (
        <AddLine
          words="Add a subtask"
          label="New subtask"
          missing="Type a subtask first"
          done="Subtask added"
          add={addPart}
        />
      )}
      {mayChange && (
        <AddLine
          words="Add a checklist item"
          label="New checklist item"
          missing="Type an item first"
          done="Item added"
          add={(id, words) => addChecklistItem(id, task, words)}
        />
      )}
    </Panel>
  );
}

function AddLine(props: {
  words: string;
  label: string;
  missing: string;
  done: string;
  add: (id: string, words: string) => Promise<SaveResult>;
}) {
  const [saving, save] = useSaving();
  const [typed, setTyped] = useState("");
  // Kept until it is saved, so that pressing twice adds one.
  const [id, setId] = useState(() => crypto.randomUUID());
  const add = () => {
    if (!typed.trim()) return showToast(props.missing);
    save(async () => {
      const answer = await props.add(id, typed.trim());
      if (answer.ok) {
        setTyped("");
        setId(crypto.randomUUID());
      }
      return answer;
    }, props.done);
  };
  return (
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
        placeholder={props.words}
        aria-label={props.label}
        style={{ maxWidth: 320 }}
        maxLength={200}
        readOnly={saving}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      <Button small type="submit" disabled={saving}>
        Add
      </Button>
    </form>
  );
}

function Tick(props: {
  name: string;
  href?: string;
  done: boolean;
  mayChange: boolean;
  tick: (done: boolean) => Promise<SaveResult>;
  says: (done: boolean) => string;
  remove?: () => Promise<SaveResult>;
}) {
  const { name, href, mayChange, remove } = props;
  const [saving, save] = useSaving();
  const [done, show] = useOptimistic(props.done);
  return (
    <div className={done ? "check done" : "check"}>
      <button
        type="button"
        role="checkbox"
        className="cb"
        aria-checked={done}
        aria-label={name}
        disabled={saving || !mayChange}
        onClick={() =>
          save(
            () => props.tick(!done),
            props.says(!done),
            () => show(!done),
          )
        }
      >
        {done && <Icon name="check" size={12} />}
      </button>
      <span className={remove ? "sp" : undefined}>{href ? <Link href={href}>{name}</Link> : name}</span>
      {remove && mayChange && (
        <Button
          look="quiet"
          small
          icon="close"
          aria-label={`Remove ${name}`}
          disabled={saving}
          onClick={() => save(remove, "Item removed")}
        />
      )}
    </div>
  );
}

function Feedback({ task }: { task: Task }) {
  const [saving, save] = useSaving();
  const [score, show] = useOptimistic(task.feedback);
  const { task: word } = useTerms();
  const mayGive = task.may_edit && !task.is_archived;
  // Whoever may only look sees a score, but not that there is none.
  if (!mayGive && !score) return null;
  return (
    <Panel title={`Feedback on finished ${word.one}`}>
      <div className="row" role="group" aria-label="How did this go?">
        {[1, 2, 3, 4, 5].map((one) => (
          <button
            key={one}
            type="button"
            className={one === score ? "chip on" : "chip"}
            aria-pressed={one === score}
            disabled={saving || !mayGive}
            onClick={() =>
              save(
                () => giveFeedback(task.id, task.code, one),
                `Feedback saved: ${one} of 5`,
                () => show(one),
              )
            }
          >
            {one}
          </button>
        ))}
        <span className="small muted">How did this go?</span>
      </div>
    </Panel>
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
  const [open, setOpen] = useState<"edit" | "parent" | "blocked" | "archive">();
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
          ["Recurring", task.recurring && repeatWords(task.recurring)],
          ["Blocked by", <Blockers key="blockers" task={task} mayEdit={Boolean(mayEdit)} />],
          ...task.fields.map(({ name, kind, value }): [string, string | null, boolean] => [
            name,
            kind === "date" && value ? nearDay(value, task.today) : value,
            true,
          ]),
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
          {task.can_block.length > 0 && (
            <Button small onClick={() => setOpen("blocked")}>
              Add dependency
            </Button>
          )}
          <Button small onClick={() => setOpen("archive")}>
            Archive
          </Button>
        </div>
      )}
      {open === "edit" && choices && <EditPopup task={task} choices={choices} onClose={close} />}
      {open === "parent" && <ParentPopup task={task} onClose={close} />}
      {open === "blocked" && (
        <FormPopup
          title="Add dependency (blocked by)"
          save={(typed) => addDependency(task.id, task.code, typed)}
          done="Dependency added"
          onClose={close}
        >
          <SelectField
            name="blocked_by"
            label="Blocked by"
            options={pick(task.can_block.map((one) => ({ id: one.id, name: `${one.code} ${one.title}` })))}
          />
        </FormPopup>
      )}
      {open === "archive" && (
        <FormPopup
          title={`Archive ${word.one}?`}
          save={() => archiveTask(task.id, task.code, true)}
          saveLabel="Archive"
          done="Archived"
          onClose={close}
        >
          <p>It leaves the lists and keeps its comments, files and history. You can bring it back at any time.</p>
          {task.recurring && (
            <p>
              {task.recurring.repeats === "after_done" && task.status !== "done"
                ? "It repeats after completion, so no new copy comes while it is archived."
                : "New copies keep coming. To end that, choose Stop repeating on the page Recurring."}
            </p>
          )}
        </FormPopup>
      )}
    </Panel>
  );
}

function Blockers({ task, mayEdit }: { task: Task; mayEdit: boolean }) {
  const [saving, save] = useSaving();
  const { blocked_by, hidden_blockers } = task;
  if (!blocked_by.length && !hidden_blockers) return "—";
  return (
    <>
      {blocked_by.map((one) => (
        <div key={one.id}>
          <Link className="mono" href={`/task-${one.code}`} title={`${one.title} · ${statuses[one.status][0]}`}>
            {one.code}
          </Link>
          {mayEdit && (
            <Button
              look="quiet"
              small
              icon="close"
              aria-label={`Remove ${one.code}`}
              disabled={saving}
              onClick={() => save(() => removeDependency(task.id, task.code, one.id), "Dependency removed")}
            />
          )}
        </div>
      ))}
      {hidden_blockers > 0 && <div>{`${hidden_blockers} not open to you`}</div>}
    </>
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
      {task.fields.length > 0 && (
        <div className="grid g2">
          {task.fields.map((field) => (
            <OwnBox key={field.id} field={field} />
          ))}
        </div>
      )}
      <TickBox name="is_billable" label="Billable" defaultChecked={task.is_billable} />
    </FormPopup>
  );
}

/** The box for one of the company's own fields. */
function OwnBox({ field: { id, name, kind, choices, value } }: { field: OwnField }) {
  const box = { name: `own-${id}`, label: name, defaultValue: value ?? "" };
  if (kind !== "choice")
    return (
      <TextField
        {...box}
        type={kind === "date" ? "date" : "text"}
        inputMode={kind === "number" ? "decimal" : undefined}
        maxLength={200}
      />
    );
  const now = value === null ? undefined : { id: value, name: value };
  return (
    <SelectField
      {...box}
      options={pick(
        choices.map((one) => ({ id: one, name: one })),
        now,
        "—",
      )}
    />
  );
}
