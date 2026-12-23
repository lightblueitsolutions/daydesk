"use client";

import { useState } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, TextField, useMistake } from "@/ui/form";
import { Tag } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { ProjectPopup } from "./project-popup";
import { Removable } from "./removable";
import { boardsTyped, taskToType, type Template, type TemplatesPage, type TypedTask } from "./setup";
import { removeTemplate, saveTemplate } from "./setup-actions";
import type { Choices, Named } from "./work";
import { WorkHead } from "./timer-parts";

/** `types` is given to people who may make templates. */
export function TemplatesHead({ types }: { types?: Named[] }) {
  const { project, task } = useTerms();
  return (
    <WorkHead
      title="Templates"
      description={`Boards, ${task.many}, estimated time, day offsets and default assignee roles. Starting a ${project.one} copies the template; later template edits don't change existing ${project.many}.`}
      actions={types && <NewTemplate types={types} />}
    />
  );
}

function NewTemplate({ types }: { types: Named[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button look="main" icon="plus" onClick={() => setOpen(true)}>
        New template
      </Button>
      {open && <Editor types={types} onClose={() => setOpen(false)} />}
    </>
  );
}

export function TemplateList({ page, choices }: { page: TemplatesPage; choices: Choices }) {
  const { task } = useTerms();
  const [open, setOpen] = useState<{ template: Template; to: "use" | "edit" }>();
  const close = () => setOpen(undefined);
  if (!page.templates.length) return <EmptyState text="No templates yet." />;
  return (
    <>
      <Panel title="Your templates and the starter library" flush>
        <Table
          rows={page.templates}
          rowKey={(one) => one.id}
          empty=""
          columns={[
            { head: "ID", cell: (one) => <span className="mono">{one.code}</span> },
            { head: "Name", cell: (one) => one.name },
            { head: "Boards", cell: (one) => one.boards, number: true },
            { head: task.Many, cell: (one) => one.tasks, number: true },
            {
              head: "Default roles",
              // As high as the other rows when it fits on one line.
              cell: (one) => <span style={{ whiteSpace: "normal" }}>{one.jobs.join(", ") || "—"}</span>,
            },
            { head: "From", cell: (one) => one.from ?? <Tag accent>Starter library</Tag> },
            ...(page.may_use || page.may_edit
              ? [
                  {
                    head: "",
                    cell: (template: Template) => (
                      <>
                        {page.may_use && (
                          <Button small onClick={() => setOpen({ template, to: "use" })}>
                            Use
                          </Button>
                        )}{" "}
                        {template.content && (
                          <Button small onClick={() => setOpen({ template, to: "edit" })}>
                            Edit
                          </Button>
                        )}
                      </>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Panel>
      {open?.to === "use" && (
        <ProjectPopup choices={choices} templates={page.templates} template={open.template.id} onClose={close} />
      )}
      {open?.to === "edit" && (
        <Editor types={choices.types} template={open.template} mayRemove={page.may_remove} onClose={close} />
      )}
    </>
  );
}

type Row = TypedTask & { key: string };
type BoardRows = { key: string; name: string; tasks: Row[] };
const withKey = <One extends object>(one: One) => ({ ...one, key: crypto.randomUUID() });

function Editor(props: { types: Named[]; template?: Template; mayRemove?: boolean; onClose: () => void }) {
  const { types, onClose } = props;
  // As it was when the form opened, also when the page behind it is renewed.
  const [template] = useState(props.template);
  const [id] = useState(() => template?.id ?? crypto.randomUUID());
  const [boards, setBoards] = useState<BoardRows[]>(() =>
    (template?.content ?? [{ name: "Main", tasks: [] }]).map((board) =>
      withKey({ name: board.name, tasks: board.tasks.map((task) => withKey(taskToType(task))) }),
    ),
  );
  const { project, task } = useTerms();
  const form = (remove?: React.ReactNode) => (
    <FormPopup
      wide
      title={template ? `Edit ${template.name}` : "New template"}
      note={template?.code}
      save={async (typed) => {
        const sent = boardsTyped(boards, types.find((type) => type.name === "Subtask")?.id);
        if (!sent.boards) return { ok: false, fields: { boards: sent.problem } };
        return saveTemplate(id, template, String(typed.get("name")).trim(), sent.boards);
      }}
      done="Template saved"
      aside={remove}
      onClose={onClose}
    >
      <TextField name="name" label="Template name" defaultValue={template?.name} maxLength={120} />
      <Boards boards={boards} setBoards={setBoards} types={types} />
      <p className="note">
        {`Days count from the start of the ${project.one}. A ${task.one} goes to someone with the job title, or to whoever starts the ${project.one}.`}
      </p>
    </FormPopup>
  );
  if (!template || !props.mayRemove) return form();
  return (
    <Removable
      label="Remove"
      question={`Remove ${template.name}?`}
      says={`${project.Many} that were made from it stay as they are.`}
      remove={() => removeTemplate(id)}
      done="Removed"
      onClose={onClose}
    >
      {form}
    </Removable>
  );
}

function Boards(props: { boards: BoardRows[]; setBoards: (boards: BoardRows[]) => void; types: Named[] }) {
  const { boards, setBoards, types } = props;
  const { task: word } = useTerms();
  const wrong = useMistake("boards");
  const setBoard = (board: BoardRows, to: Partial<BoardRows>) =>
    setBoards(boards.map((one) => (one === board ? { ...one, ...to } : one)));
  const defaultType = types.find((type) => type.name !== "Subtask")?.id ?? "";
  return (
    <div className="stack" style={{ marginBottom: 12 }}>
      {boards.map((board, place) => {
        const set = (row: Row, to: Partial<Row>) =>
          setBoard(board, { tasks: board.tasks.map((one) => (one === row ? { ...one, ...to } : one)) });
        const box = (row: Row, name: Exclude<keyof TypedTask, "type_id">, label: string, longest: number) => (
          <input
            className="inp"
            style={{ minWidth: name === "title" ? 220 : name === "job" ? 160 : 64 }}
            aria-label={`${label}, line ${board.tasks.indexOf(row) + 1} of ${board.name}`}
            inputMode={name === "title" || name === "job" ? undefined : "decimal"}
            size={name === "title" || name === "job" ? undefined : 4}
            maxLength={longest}
            value={row[name]}
            onChange={(event) => set(row, { [name]: event.target.value })}
          />
        );
        return (
          <Panel
            key={board.key}
            flush
            title={
              <span className="inline-edit">
                <input
                  className="inp"
                  aria-label={`Name of board ${place + 1}`}
                  maxLength={60}
                  value={board.name}
                  onChange={(event) => setBoard(board, { name: event.target.value })}
                />
              </span>
            }
            actions={
              boards.length > 1 && (
                <Button
                  look="quiet"
                  small
                  icon="close"
                  aria-label={`Remove board ${place + 1}`}
                  onClick={() => setBoards(boards.filter((one) => one !== board))}
                />
              )
            }
          >
            <Table
              rows={board.tasks}
              rowKey={(row) => row.key}
              empty={`No ${word.many} on this board yet.`}
              columns={[
                { head: word.One, cell: (row) => box(row, "title", "Title", 200) },
                {
                  head: "Type",
                  cell: (row) => (
                    <select
                      className="inp"
                      aria-label={`Type, line ${board.tasks.indexOf(row) + 1} of ${board.name}`}
                      value={row.type_id}
                      onChange={(event) => set(row, { type_id: event.target.value })}
                    >
                      {types.map((type) => (
                        <option key={type.id} value={type.id}>
                          {type.name}
                        </option>
                      ))}
                    </select>
                  ),
                },
                { head: "Hours", cell: (row) => box(row, "hours", "Hours", 7) },
                { head: "Starts on day", cell: (row) => box(row, "starts_after", "Starts on day", 4) },
                { head: "Due on day", cell: (row) => box(row, "due_after", "Due on day", 4) },
                { head: "Job title", cell: (row) => box(row, "job", "Job title", 120) },
                {
                  head: "",
                  cell: (row) => (
                    <Button
                      look="quiet"
                      small
                      icon="close"
                      aria-label={`Remove line ${board.tasks.indexOf(row) + 1} of ${board.name}`}
                      onClick={() => setBoard(board, { tasks: board.tasks.filter((one) => one !== row) })}
                    />
                  ),
                },
              ]}
            />
            <div style={{ padding: "8px 12px" }}>
              <Button
                small
                icon="plus"
                onClick={() =>
                  setBoard(board, {
                    tasks: [
                      ...board.tasks,
                      withKey({ title: "", type_id: defaultType, hours: "", starts_after: "", due_after: "", job: "" }),
                    ],
                  })
                }
              >
                {`Add a ${word.one}`}
              </Button>
            </div>
          </Panel>
        );
      })}
      <div>
        <Button small icon="plus" onClick={() => setBoards([...boards, withKey({ name: "", tasks: [] })])}>
          Add a board
        </Button>
      </div>
      {wrong && (
        <span className="hint bad" role="alert">
          {wrong}
        </span>
      )}
    </div>
  );
}
