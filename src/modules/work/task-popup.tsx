"use client";

import { useState } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextField } from "@/ui/form";
import { addTask } from "./actions";
import { pick } from "./project-popup";
import { optionsOf, priorities, type Choices } from "./work";

type Where = {
  choices: Choices;
  /** The project and board that the page shows. */
  project?: string;
  board?: string;
};

export function NewTask({ label, small, ...where }: Where & { label?: string; small?: boolean }) {
  const { task } = useTerms();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button look="main" small={small} icon={small ? undefined : "plus"} onClick={() => setOpen(true)}>
        {label ?? `New ${task.one}`}
      </Button>
      {open && <NewTaskPopup {...where} onClose={() => setOpen(false)} />}
    </>
  );
}

const inDays = (today: string, days: number) =>
  new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);

function NewTaskPopup({ choices, project: here = "", board, onClose }: Where & { onClose: () => void }) {
  const { project, task } = useTerms();
  const [id] = useState(() => crypto.randomUUID());
  const [chosen, setChosen] = useState(here);
  return (
    <FormPopup
      title={`New ${task.one}`}
      save={async (typed) => {
        const days = String(typed.get("due_in") ?? "").trim();
        if (days && !/^\d{1,3}$/.test(days))
          return { ok: false, fields: { due_in: "Enter a number of days, such as 3." } };
        if (days) typed.set("due_on", inDays(choices.today, Number(days)));
        const added = await addTask(id, typed);
        if (!added.ok) return added;
        const assignee = String(typed.get("assignee"));
        const name = choices.people.find((person) => person.id === assignee)?.name;
        return {
          ok: true,
          done: `${added.code} created${assignee === choices.me ? "" : ` · ${name} is notified`}`,
        };
      }}
      saveLabel={`Create ${task.one}`}
      onClose={onClose}
    >
      <TextField name="title" label="Title" placeholder="What needs doing" maxLength={200} />
      <div className="grid g2">
        <SelectField
          name="project"
          label={project.One}
          options={[
            { value: "", label: `Standalone (no ${project.one})` },
            ...choices.projects.map((one) => ({ value: one.id, label: `${one.code} ${one.name}` })),
          ]}
          value={chosen}
          onChange={(event) => setChosen(event.target.value)}
        />
        <SelectField name="type" label="Type" options={pick(choices.types.filter((type) => type.name !== "Subtask"))} />
      </div>
      {board && chosen === here && <input type="hidden" name="board" value={board} />}
      <div className="grid g2">
        <SelectField name="assignee" label="Assignee" options={pick(choices.people)} defaultValue={choices.me} />
        <SelectField name="priority" label="Priority" options={optionsOf(priorities)} defaultValue="normal" />
      </div>
      <div className="grid g2">
        <TextField name="due_in" label="Due in (days)" type="number" min={0} max={999} defaultValue="3" />
        <TextField name="estimate" label="Estimate (hours)" inputMode="decimal" defaultValue="2" />
      </div>
    </FormPopup>
  );
}
