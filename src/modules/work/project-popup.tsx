"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextField, TickBox, useMistake } from "@/ui/form";
import { addProject, saveProject } from "./actions";
import type { Template } from "./setup";
import { optionsOf, projectBoxes, projectStatuses, type Choices, type Named, type Project } from "./work";

/** The things to pick from, with the one that is there now even when it could no longer be picked. */
export const pick = (offered: Named[], now?: Named | null, none?: string) => [
  ...(none === undefined ? [] : [{ value: "", label: none }]),
  ...(now && !offered.some((one) => one.id === now.id) ? [{ value: now.id, label: now.name }] : []),
  ...offered.map((one) => ({ value: one.id, label: one.name })),
];

const countOf = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

type Props = {
  choices: Choices;
  project?: Project;
  /** What a new project can start as a copy of, and which of them is chosen. */
  templates?: Template[];
  template?: string;
  onClose: () => void;
};

/** Makes a project, or changes the one that is given. */
export function ProjectPopup({ choices, templates, onClose, ...props }: Props) {
  // As it was when the form opened, also when the page behind it is renewed.
  const [project] = useState(props.project);
  const terms = useTerms();
  const router = useRouter();
  const added = useRef("");
  const [id] = useState(() => project?.id ?? crypto.randomUUID());
  const [code, setCode] = useState(choices.next_code ?? "");
  const parents = choices.projects
    .filter((one) => one.id !== project?.id)
    .map((one) => ({ id: one.id, name: `${one.code} ${one.name}` }));
  const parent = project?.parent && { id: project.parent.id, name: `${project.parent.code} ${project.parent.name}` };
  const parentField = (
    <SelectField
      name="parent"
      label={`Parent ${terms.project.one} (optional)`}
      hint={project?.has_hidden_parent ? "It has a parent that you can't see." : undefined}
      options={pick(parents, parent, "— none —")}
      defaultValue={parent?.id}
    />
  );
  return (
    <FormPopup
      title={project ? `Edit ${terms.project.one}` : `New ${terms.project.one}${templates ? " from a template" : ""}`}
      save={async (typed) => {
        if (project) return saveProject(id, project.code, projectBoxes(project), typed);
        const answer = await addProject(id, typed);
        if (answer.ok) added.current = answer.code;
        return answer;
      }}
      saveLabel={project ? "Save" : "Create"}
      done={project ? "Saved" : `${terms.project.One} created`}
      onClose={onClose}
      onSaved={() => {
        onClose();
        if (added.current) router.push(`/project-${added.current}`);
      }}
    >
      {templates && (
        <SelectField
          name="template"
          label="Template"
          hint={`Copies boards, ${terms.task.many}, estimates, day offsets and default assignee roles. Later template changes don't touch this ${terms.project.one}.`}
          options={templates.map((one) => ({
            value: one.id,
            label: `${one.name} · ${countOf(one.boards, "board", "boards")}, ${countOf(one.tasks, terms.task.one, terms.task.many)}`,
          }))}
          defaultValue={props.template}
        />
      )}
      <TextField
        name="name"
        label="Name"
        placeholder={project ? undefined : "e.g. Container booking — Jeddah order"}
        defaultValue={project?.name}
        maxLength={120}
      />
      <div className="grid g2">
        {project ? (
          <SelectField
            name="status"
            label="Status"
            options={optionsOf(projectStatuses)}
            defaultValue={project.status}
          />
        ) : (
          <TextField
            name="code"
            label="Code"
            hint={`${terms.task.One} IDs use it: ${code.trim().toUpperCase() || choices.next_code}-TSK-001`}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            maxLength={10}
          />
        )}
        {parentField}
      </div>
      <div className="grid g2">
        <SelectField
          name="client"
          label="Client"
          options={pick(choices.clients, project?.client, "— none —")}
          defaultValue={project?.client?.id}
        />
        <SelectField
          name="team"
          label={terms.team.One}
          options={pick(choices.teams, project?.team, "— none —")}
          defaultValue={project?.team?.id}
        />
      </div>
      <div className="grid g2">
        <TextField
          name="start_on"
          type="date"
          label="Start date"
          defaultValue={project ? (project.start_on ?? "") : choices.today}
        />
        {templates ? (
          <TextField
            name="first_task_after"
            label={`Start of first ${terms.task.one} (day offset)`}
            type="number"
            min={0}
            max={999}
            defaultValue="0"
          />
        ) : (
          <TextField name="due_on" type="date" label="Due date" defaultValue={project?.due_on ?? ""} />
        )}
      </div>
      {project && (
        <>
          <SelectField
            name="owner"
            label="Owner"
            options={pick(choices.owners, project.owner)}
            defaultValue={project.owner.id}
          />
          <Boards boards={project.boards} />
        </>
      )}
      <TickBox name="is_billable" label="Billable" defaultChecked={project?.is_billable ?? true} />
    </FormPopup>
  );
}

function Boards({ boards }: { boards: Named[] }) {
  const [rows, setRows] = useState(boards.map((board) => ({ ...board, key: board.id })));
  const wrong = useMistake("boards");
  return (
    <div className="fld" role="group" aria-label="Boards">
      <span className="label">Boards</span>
      {rows.map((row, place) => (
        <div className="inline-edit" key={row.key} style={{ marginBottom: 6 }}>
          <input type="hidden" name="board_id" value={row.id} />
          <input
            className="inp"
            name="board"
            defaultValue={row.name}
            aria-label={`Board ${place + 1}`}
            aria-invalid={wrong ? true : undefined}
            maxLength={60}
          />
          {rows.length > 1 && (
            <Button
              look="quiet"
              small
              icon="close"
              aria-label={`Remove board ${place + 1}`}
              onClick={() => setRows(rows.filter((other) => other !== row))}
            />
          )}
        </div>
      ))}
      <div>
        <Button small icon="plus" onClick={() => setRows([...rows, { id: "", name: "", key: crypto.randomUUID() }])}>
          Add a board
        </Button>
      </div>
      <span className={wrong ? "hint bad" : "hint"} aria-live="polite">
        {wrong}
      </span>
    </div>
  );
}
