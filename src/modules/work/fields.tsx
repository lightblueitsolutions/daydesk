"use client";

import { useState, type ReactNode } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextArea, TextField, type SaveResult } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Tag } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Table } from "@/ui/table";
import { Removable } from "./removable";
import { fieldKinds, type CustomField, type FieldKind, type FieldsPage } from "./setup";
import { removeField, removeSkill, removeType, saveField, saveSkill, saveType } from "./setup-actions";
import { optionsOf, type Named } from "./work";

export const FieldsHead = () => (
  <PageHead
    title="Fields, Task Types and Skills" // words-ok: menu label
    description="Neutral defaults: Task, Subtask, Milestone. Each company adds its own." // words-ok: DayDesk's own types
  />
);

type Open = { what: "field"; one?: CustomField } | { what: "type" | "skill"; one?: Named };

export function CompanyFields({ page }: { page: FieldsPage }) {
  const { project, task } = useTerms();
  const [open, setOpen] = useState<Open>();
  const close = () => setOpen(undefined);
  const add = (what: Open["what"]) =>
    page.may_edit && (
      <Button look="quiet" small icon="plus" onClick={() => setOpen({ what })}>
        Add
      </Button>
    );
  const usedOn = (field: CustomField) => {
    if (field.is_everywhere) return `All ${project.many}`;
    const others = field.other_projects && `${field.other_projects} more`;
    return [...field.projects, others].filter(Boolean).join(", ") || "—";
  };
  return (
    <>
      <div className="grid g3">
        <Panel title="Custom fields" flush actions={add("field")}>
          <Table
            rows={page.fields}
            rowKey={(field) => field.id}
            empty="Nothing here yet."
            columns={[
              { head: "Field", cell: (field) => field.name },
              { head: "Type", cell: (field) => fieldKinds[field.kind] },
              { head: "Used on", cell: usedOn, wrap: true },
              ...(page.may_edit
                ? [
                    {
                      head: "",
                      cell: (field: CustomField) => (
                        <Change name={field.name} change={() => setOpen({ what: "field", one: field })} />
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </Panel>
        <Panel title={`${task.One} types`} flush actions={add("type")}>
          {page.types.map((type) => (
            <div className="li" key={type.id}>
              <span className="ic">
                <Icon name="tag" size={14} />
              </span>
              <div className="bd">
                <b>{type.name}</b>
                <p>{type.is_fixed ? "Product default" : `Added by ${page.company}`}</p>
              </div>
              {page.may_edit && !type.is_fixed && (
                <Change name={type.name} change={() => setOpen({ what: "type", one: type })} />
              )}
            </div>
          ))}
        </Panel>
        <Panel title="Skills" actions={add("skill")}>
          {page.skills.length ? (
            <div className="pill-list">
              {page.skills.map((skill) =>
                page.may_edit ? (
                  <button
                    key={skill.id}
                    type="button"
                    className="tag"
                    aria-label={`Edit ${skill.name}`}
                    onClick={() => setOpen({ what: "skill", one: skill })}
                  >
                    {skill.name}
                  </button>
                ) : (
                  <Tag key={skill.id}>{skill.name}</Tag>
                ),
              )}
            </div>
          ) : (
            <div className="empty">Nothing here yet.</div>
          )}
        </Panel>
      </div>
      {open?.what === "field" && <FieldPopup field={open.one} onClose={close} />}
      {open?.what === "type" && (
        <NamePopup
          what={`${task.one} type`}
          one={open.one}
          longest={30}
          save={saveType}
          remove={removeType}
          onClose={close}
        />
      )}
      {open?.what === "skill" && (
        <NamePopup what="skill" one={open.one} longest={60} save={saveSkill} remove={removeSkill} onClose={close} />
      )}
    </>
  );
}

const Change = ({ name, change }: { name: string; change: () => void }) => (
  <Button look="quiet" small icon="settings" aria-label={`Edit ${name}`} title="Edit" onClick={change} />
);

/** The question before something with a name goes, or its pop-up without one while it is new. */
function MaybeNew({
  one,
  says,
  remove,
  onClose,
  children,
}: {
  one?: Named;
  says: string;
  remove: (id: string) => Promise<SaveResult>;
  onClose: () => void;
  children: (remove?: ReactNode) => ReactNode;
}) {
  if (!one) return children();
  return (
    <Removable
      label="Remove"
      question={`Remove ${one.name}?`}
      says={says}
      remove={() => remove(one.id)}
      done="Removed"
      onClose={onClose}
    >
      {children}
    </Removable>
  );
}

function NamePopup(props: {
  what: string;
  one?: Named;
  longest: number;
  save: (id: string, isNew: boolean, typed: FormData) => Promise<SaveResult>;
  remove: (id: string) => Promise<SaveResult>;
  onClose: () => void;
}) {
  const { what, one, onClose } = props;
  const [id] = useState(() => one?.id ?? crypto.randomUUID());
  return (
    <MaybeNew one={one} says={`This ${what} leaves the list.`} remove={props.remove} onClose={onClose}>
      {(remove) => (
        <FormPopup
          title={one ? `Edit ${one.name}` : `New ${what}`}
          save={(typed) => props.save(id, !one, typed)}
          done={one ? "Saved" : `${what[0]!.toUpperCase()}${what.slice(1)} added`}
          aside={remove}
          onClose={onClose}
        >
          <TextField name="name" label="Name" defaultValue={one?.name} maxLength={props.longest} />
        </FormPopup>
      )}
    </MaybeNew>
  );
}

function FieldPopup({ field, onClose }: { field?: CustomField; onClose: () => void }) {
  const { project, task } = useTerms();
  const [id] = useState(() => field?.id ?? crypto.randomUUID());
  const [kind, setKind] = useState<FieldKind>(field?.kind ?? "text");
  const [usedOn, setUsedOn] = useState(field && !field.is_everywhere ? "some" : "all");
  const count = field?.tasks ?? 0;
  const filled = count
    ? `${count} ${count === 1 ? `${task.one} has` : `${task.many} have`} it filled in. Clear it there first.`
    : `It leaves every ${task.one}.`;
  return (
    <MaybeNew one={field} says={filled} remove={removeField} onClose={onClose}>
      {(remove) => (
        <FormPopup
          title={field ? `Edit ${field.name}` : "New custom field"}
          save={(typed) => saveField(id, !field, typed)}
          done={field ? "Saved" : "Custom field added"}
          aside={remove}
          onClose={onClose}
        >
          <TextField name="name" label="Name" defaultValue={field?.name} maxLength={60} />
          {field ? (
            <TextField
              name="kind_shown"
              label="Type"
              hint="It can't change, because values depend on it"
              readOnly
              value={fieldKinds[kind]}
            />
          ) : (
            <SelectField
              name="kind"
              label="Type"
              options={optionsOf(fieldKinds)}
              value={kind}
              onChange={(event) => setKind(event.target.value as FieldKind)}
            />
          )}
          {kind === "choice" && (
            <TextArea
              name="choices"
              label="Choices"
              hint="One on each line"
              rows={5}
              defaultValue={field?.choices.join("\n")}
            />
          )}
          <SelectField
            name="used_on"
            label="Used on"
            options={[
              { value: "all", label: `All ${project.many}` },
              { value: "some", label: `Only some ${project.many}` },
            ]}
            value={usedOn}
            onChange={(event) => setUsedOn(event.target.value)}
          />
          {usedOn === "some" && (
            <TextField
              name="projects"
              label={project.Many}
              hint={
                field?.other_projects
                  ? `${field.other_projects} more that you can't see also use it`
                  : "Codes such as P001, P005"
              }
              defaultValue={field?.projects.join(", ")}
            />
          )}
        </FormPopup>
      )}
    </MaybeNew>
  );
}
