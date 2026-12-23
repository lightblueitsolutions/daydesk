"use client";

import { useState } from "react";
import { timeOf } from "@/lib/dates";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, TextArea, TextField } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Tag } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { changeExpected, saveExpected } from "./check-actions";
import { stateWords, type CheckLine } from "./checks";
import type { Project, Task } from "./work";

const title = "Expected apps and websites";
const noList = 'No expected list: the check shows "No expected list" and raises no flags.';

/** What people use for a project. Its tasks add to it. */
export function ExpectedOnProject({ project }: { project: Project }) {
  const { task } = useTerms();
  const [open, setOpen] = useState(false);
  const { names, may_edit } = project.expected!;
  return (
    <Panel
      title={title}
      actions={
        may_edit &&
        !project.is_archived && (
          <Button look="quiet" small icon="settings" aria-label={`Edit ${title}`} onClick={() => setOpen(true)}>
            Edit
          </Button>
        )
      }
    >
      <div className="pill-list">
        {names.map((name) => (
          <Tag key={name}>{name}</Tag>
        ))}
        {!names.length && <span className="muted small">{noList}</span>}
      </div>
      {open && (
        <FormPopup
          title={title}
          save={(typed) => saveExpected(project, typed)}
          done="Expected list saved"
          onClose={() => setOpen(false)}
        >
          <TextArea
            name="names"
            label="One per line"
            rows={6}
            defaultValue={names.join("\n")}
            hint={`${task.Many} add to this list. Apps used during a timer that are not here may be flagged.`}
          />
        </FormPopup>
      )}
    </Panel>
  );
}

/** What people use for one task: what its project expects, and what it adds itself. */
export function ExpectedOnTask({ task }: { task: Task }) {
  const terms = useTerms();
  const [open, setOpen] = useState(false);
  const [saving, save] = useSaving();
  const { from_project, own } = task.expected!;
  const mayEdit = task.expected!.may_edit && !task.is_archived;
  return (
    <Panel
      title={title}
      actions={
        mayEdit && (
          <Button look="quiet" small icon="plus" aria-label={`Add to ${title}`} onClick={() => setOpen(true)}>
            Add
          </Button>
        )
      }
    >
      <p className="small muted" style={{ marginBottom: 6 }}>
        {`From ${terms.project.one}: `}
        {from_project.map((name) => (
          <span key={name}>
            <Tag>{name}</Tag>{" "}
          </span>
        ))}
        {!from_project.length && "—"}
      </p>
      <p className="small muted">
        {`This ${terms.task.one} adds: `}
        {own.map((name) => (
          <span key={name}>
            <Tag accent>{name}</Tag>
            {mayEdit && (
              <Button
                look="quiet"
                small
                icon="close"
                aria-label={`Remove ${name}`}
                disabled={saving}
                onClick={() => save(() => changeExpected(task, name, false), `${name} removed`)}
              />
            )}{" "}
          </span>
        ))}
        {!own.length && "—"}
      </p>
      {!from_project.length && !own.length && (
        <p className="small muted" style={{ marginTop: 6 }}>
          {noList}
        </p>
      )}
      {open && (
        <FormPopup
          title="Add expected app or website"
          save={(typed) => changeExpected(task, String(typed.get("name")), true)}
          done={`Added to this ${terms.task.one}'s expected list`}
          onClose={() => setOpen(false)}
        >
          <TextField name="name" label="App or website" placeholder="e.g. Adobe Acrobat" maxLength={120} />
        </FormPopup>
      )}
    </Panel>
  );
}

const reasons: Record<CheckLine["tier"], string> = {
  not_allowed: "on no allowed list",
  allowed_not_expected: "allowed but not expected",
  expected: "on the expected list",
  // words-ok: "off-task" is what the check calls it
  private: "private, not off-task",
  stopped: "stopped automatically",
};

/** What the check found in the timers of one task, the newest first. */
export function FlagsOnTask({ flags, timeZone }: { flags: CheckLine[]; timeZone: string }) {
  const { task } = useTerms();
  return (
    <Panel title={`${task.One}-vs-activity flags`} flush>
      {flags.map((flag) => (
        <div className="li" key={flag.id}>
          <span className={flag.state === "open" ? "ic danger" : "ic"}>
            <Icon name="compare" size={14} />
          </span>
          <div className="bd">
            <b>{`${flag.app} · ${flag.minutes} min`}</b>
            <p>{`${periodOf(flag, timeZone)} · ${reasons[flag.tier]}`}</p>
          </div>
          <Tag>{stateWords[flag.state]}</Tag>
        </div>
      ))}
    </Panel>
  );
}

/** 14:05–15:40, the time of a timer. */
export const periodOf = ({ from, to }: Pick<CheckLine, "from" | "to">, timeZone: string) =>
  `${timeOf(from, timeZone)}–${to ? timeOf(to, timeZone) : "now"}`;
