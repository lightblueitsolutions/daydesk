"use client";

import { useState } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextField } from "@/ui/form";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { Removable } from "./removable";
import { repeats, repeatWords, type RecurringPage, type Repeats } from "./setup";
import { saveRecurring, stopRecurring } from "./setup-actions";
import { nearDay, onAPage, type TaskName } from "./work";
import { WorkHead } from "./timer-parts";

type Line = RecurringPage["recurring"][number];

/** `canRepeat` holds the tasks that the person could make repeat. */
export function RecurringHead({ canRepeat }: { canRepeat?: TaskName[] }) {
  const [open, setOpen] = useState(false);
  const { task } = useTerms();
  return (
    <>
      <WorkHead
        title={`Recurring ${task.many} and checklists`}
        description="Daily, weekly, monthly, yearly, or every N days after completion."
        actions={
          canRepeat && (
            <Button look="main" icon="refresh" onClick={() => setOpen(true)}>
              {`Make a ${task.one} recurring`}
            </Button>
          )
        }
      />
      {open && canRepeat && <NewRecurring canRepeat={canRepeat} onClose={() => setOpen(false)} />}
    </>
  );
}

export function RecurringList({ list, page }: { list: RecurringPage; page: number }) {
  const { task } = useTerms();
  const [open, setOpen] = useState<Line>();
  if (!list.found) return <EmptyState text="Nothing here yet." />;
  return (
    <Panel title="Recurring" flush>
      <Table
        rows={list.recurring}
        rowKey={(one) => one.id}
        href={(one) => `/task-${one.code}`}
        empty="Nothing here."
        columns={[
          { head: task.One, cell: (one) => <span className="mono">{one.code}</span> },
          { head: "Title", cell: (one) => one.title },
          { head: "Repeats", cell: repeatWords },
          {
            head: "Next copy",
            cell: (one) =>
              one.next_on ? (
                <span className="mono">{nearDay(one.next_on, list.today)}</span>
              ) : one.repeats === "after_done" && !(one.ends_on && one.ends_on < list.today) ? (
                "After completion"
              ) : (
                "None"
              ),
          },
          {
            head: "Ends",
            cell: (one) => (one.ends_on ? <span className="mono">{nearDay(one.ends_on, list.today)}</span> : "Never"),
          },
          ...(list.recurring.some((one) => one.may_edit)
            ? [
                {
                  head: "",
                  cell: (one: Line) =>
                    one.may_edit && (
                      <Button small onClick={() => setOpen(one)}>
                        Edit
                      </Button>
                    ),
                },
              ]
            : []),
        ]}
      />
      <Pager
        page={page}
        size={onAPage}
        total={list.found}
        address={(other) => (other === 1 ? "/work-recurring" : `/work-recurring?page=${other}`)}
      />
      {open && <EditRecurring one={open} onClose={() => setOpen(undefined)} />}
    </Panel>
  );
}

function NewRecurring({ canRepeat, onClose }: { canRepeat: TaskName[]; onClose: () => void }) {
  const { task } = useTerms();
  const [id] = useState(() => crypto.randomUUID());
  return (
    <FormPopup
      title={`Make a ${task.one} recurring`}
      save={(typed) => saveRecurring(id, true, typed)}
      done="Recurring · a new copy is made on schedule"
      onClose={onClose}
    >
      <SelectField
        name="task"
        label={task.One}
        options={canRepeat.map((one) => ({ value: one.id, label: `${one.code} ${one.title}` }))}
      />
      <HowOften />
    </FormPopup>
  );
}

export function EditRecurring({ one, onClose }: { one: Line; onClose: () => void }) {
  return (
    <Removable
      label="Stop repeating"
      question="Stop repeating?"
      says="No more copies are made. The ones that are there stay as they are."
      remove={() => stopRecurring(one.id)}
      done="No more copies"
      onClose={onClose}
    >
      {(stop) => (
        <FormPopup
          title="Change how it repeats"
          note={`${one.code} ${one.title}`}
          save={(typed) => saveRecurring(one.id, false, typed)}
          done="Saved"
          aside={stop}
          onClose={onClose}
        >
          <HowOften now={one} />
        </FormPopup>
      )}
    </Removable>
  );
}

function HowOften({ now }: { now?: Line }) {
  const [chosen, setChosen] = useState<Repeats>(now?.repeats ?? "daily");
  const [day, setDay] = useState(String(now?.on_day ?? 1));
  const [days, setDays] = useState(String(now?.every_days ?? 7));
  const said = { on_day: Number(day) || 1, every_days: Number(days) || 7 };
  return (
    <>
      <SelectField
        name="repeats"
        label="Repeats"
        options={repeats.map((one) => ({ value: one, label: repeatWords({ repeats: one, ...said }) }))}
        value={chosen}
        onChange={(event) => setChosen(event.target.value as Repeats)}
      />
      {chosen === "monthly" && (
        <TextField
          name="on_day"
          label="Day of the month"
          hint="A shorter month uses its last day"
          type="number"
          min={1}
          max={31}
          value={day}
          onChange={(event) => setDay(event.target.value)}
        />
      )}
      {chosen === "after_done" && (
        <TextField
          name="every_days"
          label="Days after completion"
          type="number"
          min={1}
          max={365}
          value={days}
          onChange={(event) => setDays(event.target.value)}
        />
      )}
      <TextField name="ends_on" type="date" label="Ends" hint="Optional" defaultValue={now?.ends_on ?? ""} />
    </>
  );
}
