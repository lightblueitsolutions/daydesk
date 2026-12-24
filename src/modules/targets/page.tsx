"use client";

import { useState } from "react";
import { duration } from "@/lib/formats";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { weekWords } from "@/modules/work/reconcile";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextField } from "@/ui/form";
import { Badge } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Person } from "@/ui/people";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { saveTarget } from "./actions";
import {
  commonWords,
  goalLevel,
  goalStates,
  hourWords,
  reached,
  targetNow,
  targetsAddress,
  targetsOnAPage,
  type HoursLine,
  type TargetLevel,
  type TargetsPage,
} from "./targets";

export function TargetsHead({ page }: { page?: TargetsPage }) {
  const { team, task } = useTerms();
  const { work } = useModules();
  return (
    <PageHead
      title="Targets"
      description={`Expected worked and productive hours per person or ${team.one}${work ? `, plus monthly ${task.one}-completion targets` : ""}.`}
      actions={page?.may_edit && <AddButton page={page} />}
    />
  );
}

type Shown = { list: TargetsPage; today: string; page: number; goals: number };

export function Targets({ list, today, page, goals }: Shown) {
  const { task } = useTerms();
  if (!list.found && !list.goals_found)
    return (
      <EmptyState text="No targets set. Columns stay hidden until you add one.">
        {list.may_edit && <AddButton page={list} />}
      </EmptyState>
    );
  const month = new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" }).format(new Date(list.month));
  const against = (target: number | null, name: string) => (target ? `vs ${hourWords(target)}` : `vs ${name}`);
  return (
    <div className="stack">
      {list.found > 0 && (
        <Panel title={`Hours · week ${weekWords(list.week, today)}${commonWords(list)}`} flush>
          <Table
            rows={list.hours}
            rowKey={(row) => row.number}
            empty="Nothing here."
            columns={[
              { head: "Person", cell: (row) => <Person name={row.name} detail={row.title ?? undefined} /> },
              { head: "Worked", number: true, cell: (row) => (row.worked === null ? "—" : duration(row.worked)) },
              // A kind of target that nobody has gets no column.
              ...(list.hours.some((row) => row.worked_target)
                ? [
                    {
                      head: against(list.worked_target, "worked target"),
                      cell: (row: HoursLine) => (
                        <Reached done={row.worked} wanted={row.worked_target} colour="var(--chart-2)" />
                      ),
                    },
                  ]
                : []),
              {
                head: "Productive",
                number: true,
                cell: (row) => (row.productive === null ? "—" : duration(row.productive)),
              },
              ...(list.hours.some((row) => row.productive_target)
                ? [
                    {
                      head:
                        against(list.productive_target, "productive target") +
                        // Two columns with one name would be one for a screen reader.
                        (list.productive_target && list.productive_target === list.worked_target ? " productive" : ""),
                      cell: (row: HoursLine) => (
                        <Reached
                          done={row.productive}
                          wanted={row.productive_target}
                          colour={
                            (row.productive ?? 0) >= (row.productive_target ?? 0) ? "var(--success)" : "var(--chart-1)"
                          }
                        />
                      ),
                    },
                  ]
                : []),
            ]}
          />
          <Pager
            page={page}
            size={targetsOnAPage}
            total={list.found}
            address={(other) => targetsAddress({ page: other, goals })}
          />
        </Panel>
      )}
      {list.goals_found > 0 && (
        <Panel title={`${task.One}-completion targets · ${month} (end-of-month report)`} flush>
          <Table
            rows={list.goals}
            rowKey={(goal) => goal.id}
            empty="Nothing here."
            columns={[
              { head: "Who", cell: goalLevel },
              { head: "Target", wrap: true, cell: (goal) => goal.words },
              { head: "On time", number: true, cell: (goal) => goal.on_time },
              { head: "Late", number: true, cell: (goal) => goal.late },
              { head: "Missed", number: true, cell: (goal) => goal.missed },
              {
                head: "Status",
                cell: ({ status }) => <Badge kind={goalStates[status][1]}>{goalStates[status][0]}</Badge>,
              },
            ]}
          />
          <Pager
            page={goals}
            size={targetsOnAPage}
            total={list.goals_found}
            address={(other) => targetsAddress({ page, goals: other })}
          />
        </Panel>
      )}
    </div>
  );
}

function Reached({ done, wanted, colour }: { done: number | null; wanted: number | null; colour: string }) {
  const share = reached(done, wanted);
  if (share === undefined) return "—";
  const words = `${Math.floor(share)}% of ${hourWords(wanted!)}`;
  return (
    <div className="bar" style={{ minWidth: 120 }} role="img" aria-label={words} title={words}>
      <span style={{ width: `${share}%`, background: colour }} />
    </div>
  );
}

function AddButton({ page }: { page: TargetsPage }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button look="main" icon="plus" onClick={() => setOpen(true)}>
        Add a target
      </Button>
      {open && page.choices && <AddTarget choices={page.choices} now={page.now} onClose={() => setOpen(false)} />}
    </>
  );
}

type AddProps = Pick<TargetsPage, "now"> & { choices: NonNullable<TargetsPage["choices"]>; onClose: () => void };

function AddTarget({ choices, now, onClose }: AddProps) {
  const { team, task } = useTerms();
  const { work } = useModules();
  const levels = (
    [
      ["person", "A person"],
      ["team", `A ${team.one}`],
      ["role", `A role (${task.one} targets only)`],
    ] satisfies [TargetLevel, string][]
  ).filter(([level]) => choices[level].length);
  const [level, setLevel] = useState<TargetLevel>(levels[0]?.[0] ?? "person");
  const [who, setWho] = useState(choices[level][0]?.id ?? "");
  const has = targetNow(now, level, who);
  // Other boxes for someone else: they start with what that one has.
  const of = `${level} ${who}`;
  return (
    <FormPopup
      title="Add a target"
      save={saveTarget}
      done="Target saved · shown on reports from today"
      onClose={onClose}
    >
      <SelectField
        name="for"
        label="For"
        value={level}
        options={levels.map(([value, label]) => ({ value, label }))}
        onChange={(event) => {
          const next = event.target.value as TargetLevel;
          setLevel(next);
          setWho(choices[next][0]?.id ?? "");
        }}
      />
      <SelectField
        name="who"
        label="Who"
        value={who}
        options={choices[level].map(({ id, name }) => ({ value: id, label: name }))}
        onChange={(event) => setWho(event.target.value)}
      />
      {level !== "role" && (
        <div className="grid g2">
          <TextField
            key={`worked ${of}`}
            name="worked"
            type="number"
            label="Worked hours a week"
            defaultValue={has?.worked_hours ?? ""}
          />
          <TextField
            key={`productive ${of}`}
            name="productive"
            type="number"
            label="Productive hours a week"
            defaultValue={has?.productive_hours ?? ""}
          />
        </div>
      )}
      {work && (
        <TextField
          key={`${of} goal`}
          name="tasks"
          label={`${task.One}-completion target (optional)`}
          placeholder={`e.g. 20 ${task.many} a month`}
          defaultValue={has?.tasks ?? ""}
        />
      )}
    </FormPopup>
  );
}
