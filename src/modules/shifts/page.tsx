"use client";

import { useState } from "react";
import { OnOff } from "@/modules/capture/settings";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, SettingRow, TextField, TickBox } from "@/ui/form";
import { Tag } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Table } from "@/ui/table";
import { removeShift, saveBreaks, saveShift } from "./actions";
import {
  graceWords,
  shiftWords,
  windowWords,
  type BreakPolicy,
  type Shift,
  type ShiftsPage,
  type TeamShifts,
} from "./shifts";

type Open =
  { kind: "new" | "breaks" } | { kind: "edit"; team: TeamShifts } | { kind: "remove"; team: TeamShifts; shift: Shift };

/** The shifts of each team the person sees, and the company's break policy. */
export function ShiftsAndBreaks({ teams, policy, windows, may_change }: ShiftsPage) {
  const { team } = useTerms();
  const [open, setOpen] = useState<Open>();
  const close = () => setOpen(undefined);
  return (
    <>
      <PageHead
        title="Shifts and Breaks"
        description={`Shifts per ${team.one}. The shift used is the one whose start is nearest the actual start; overnight work counts on the start date. No shift set: the day runs 00:00 to 24:00.`}
        actions={
          may_change &&
          teams.length > 0 && (
            <Button look="main" icon="plus" onClick={() => setOpen({ kind: "new" })}>
              Add a shift
            </Button>
          )
        }
      />
      <div className="grid g2">
        <Panel title={`Shifts per ${team.one}`} flush>
          <Table
            rows={teams}
            rowKey={({ id }) => id}
            empty="Nothing here yet."
            columns={[
              { head: team.One, cell: ({ name }) => name },
              {
                head: "Permitted shifts",
                cell: ({ shifts }) =>
                  shifts.length ? (
                    <span style={{ whiteSpace: "normal" }}>
                      {shifts.map((shift, place) => [place > 0 && " ", <Tag key={shift.id}>{shiftWords(shift)}</Tag>])}
                    </span>
                  ) : (
                    "—"
                  ),
              },
              { head: "Grace", cell: ({ shifts }) => <span className="mono">{graceWords(shifts)}</span> },
              ...(may_change
                ? [
                    {
                      head: "",
                      cell: (one: TeamShifts) =>
                        one.shifts.length > 0 && (
                          <Button small onClick={() => setOpen({ kind: "edit", team: one })}>
                            Edit
                          </Button>
                        ),
                    },
                  ]
                : []),
            ]}
          />
        </Panel>
        <Panel
          title="Break policy"
          actions={
            may_change && (
              <Button small onClick={() => setOpen({ kind: "breaks" })}>
                Change
              </Button>
            )
          }
        >
          <SettingRow title="Lunch break limit" detail="Learned from past away time once there are 10 days of history.">
            <span className="mono">{policy.lunch} min</span>
          </SettingRow>
          <SettingRow
            title="Short breaks"
            detail={`Up to ${policy.short_breaks} a day, ${policy.short_minutes} minutes each`}
          >
            <span className="mono">
              {policy.short_breaks} × {policy.short_minutes} min
            </span>
          </SettingRow>
          <SettingRow title="Breaks in a day" detail={`All together, with ${policy.grace} minutes of grace`}>
            <span className="mono">{policy.total} min</span>
          </SettingRow>
          <SettingRow title="Over-break alert" detail="To the reporting manager, in the daily digest">
            <OnOff isOn={policy.alert} />
          </SettingRow>
          {windows.map((window) => (
            <SettingRow
              key={window.location}
              title={`Learned lunch window · ${window.location}`}
              detail="From the last 30 days of away time"
            >
              <span className="mono">{windowWords(window)}</span>
            </SettingRow>
          ))}
        </Panel>
      </div>
      {open?.kind === "new" && <NewShift teams={teams} onClose={close} />}
      {open?.kind === "edit" && (
        <EditShift
          team={open.team}
          onRemove={(shift) => setOpen({ kind: "remove", team: open.team, shift })}
          onClose={close}
        />
      )}
      {open?.kind === "remove" && <RemoveShift team={open.team} shift={open.shift} onClose={close} />}
      {open?.kind === "breaks" && <Breaks policy={policy} onClose={close} />}
    </>
  );
}

function ShiftFields({ shift }: { shift?: Shift }) {
  return (
    <>
      <TextField name="name" label="Name" placeholder="e.g. General" maxLength={40} defaultValue={shift?.name} />
      <div className="grid g3">
        <TextField name="starts" label="Starts" type="time" defaultValue={shift?.starts ?? "09:30"} />
        <TextField name="ends" label="Ends" type="time" defaultValue={shift?.ends ?? "18:30"} />
        <TextField
          name="grace"
          label="Grace (minutes)"
          type="number"
          min={0}
          max={120}
          defaultValue={shift?.grace ?? 15}
        />
      </div>
      <p className="note">An end before the start is on the next day. Changes count from today on.</p>
    </>
  );
}

function NewShift({ teams, onClose }: { teams: TeamShifts[]; onClose: () => void }) {
  const { team } = useTerms();
  return (
    <FormPopup
      title="Add a shift"
      save={(typed) => saveShift(null, typed)}
      done={`Shift added to the ${team.one}`}
      onClose={onClose}
    >
      <SelectField name="team" label={team.One} options={teams.map(({ id, name }) => ({ value: id, label: name }))} />
      <ShiftFields />
    </FormPopup>
  );
}

function EditShift(props: { team: TeamShifts; onRemove: (shift: Shift) => void; onClose: () => void }) {
  const { name, shifts } = props.team;
  const [chosen, choose] = useState(shifts[0]!.id);
  const shift = shifts.find(({ id }) => id === chosen)!;
  return (
    <FormPopup
      title="Edit a shift"
      note={name}
      save={(typed) => saveShift(chosen, typed)}
      done="Saved"
      aside={
        <Button look="quiet" onClick={() => props.onRemove(shift)}>
          Remove
        </Button>
      }
      onClose={props.onClose}
    >
      {shifts.length > 1 && (
        <SelectField
          name="shift"
          label="Shift"
          options={shifts.map((one) => ({ value: one.id, label: shiftWords(one) }))}
          value={chosen}
          onChange={(event) => choose(event.target.value)}
        />
      )}
      <ShiftFields key={chosen} shift={shift} />
    </FormPopup>
  );
}

function RemoveShift({ team, shift, onClose }: { team: TeamShifts; shift: Shift; onClose: () => void }) {
  return (
    <FormPopup
      title={`Remove ${shiftWords(shift)}?`}
      note={team.name}
      save={() => removeShift(shift.id)}
      saveLabel="Remove"
      done="Removed"
      danger
      onClose={onClose}
    >
      <p>Days that are over keep it. Without a shift, a day runs 00:00 to 24:00.</p>
    </FormPopup>
  );
}

function Breaks({ policy, onClose }: { policy: BreakPolicy; onClose: () => void }) {
  const number = (name: Exclude<keyof BreakPolicy, "alert">, label: string, min: number, max: number) => (
    <TextField {...{ name, label, min, max }} type="number" defaultValue={policy[name]} />
  );
  return (
    <FormPopup title="Break policy" save={saveBreaks} done="Saved" onClose={onClose}>
      <div className="grid g2">
        {number("lunch", "Lunch break limit (minutes)", 15, 120)}
        {number("total", "Breaks in a day (minutes)", 15, 240)}
        {number("short_breaks", "Short breaks a day", 0, 10)}
        {number("short_minutes", "Minutes each", 5, 19)}
        {number("grace", "Grace (minutes)", 0, 60)}
      </div>
      <TickBox name="alert" label="Alert the reporting manager, in the daily digest" defaultChecked={policy.alert} />
      <p className="note">Changes count from today on.</p>
    </FormPopup>
  );
}
