"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { duration } from "@/lib/formats";
import { daysAfter } from "@/modules/activity/day";
import { DownloadButton } from "@/modules/reports/download";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, TextArea, TextField } from "@/ui/form";
import { Badge, Neutral } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Person } from "@/ui/people";
import { useSaving } from "@/ui/saving";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { TabBar } from "@/ui/tabs";
import {
  dayInWeek,
  hourWords,
  lastWorkingDay,
  sheetColumns,
  sheetsAddress,
  sheetStates,
  totalWords,
  weeksToChoose,
  weekWords,
  type Sheet,
  type SheetDay,
  type SheetLine,
  type SheetLook,
  type SheetsPage,
  type SheetState,
  type SheetTab,
} from "./reconcile";
import { clearDay, decideSheets, saveDay, submitSheet } from "./reconcile-actions";
import { WorkHead } from "./timer-parts";
import { onAPage } from "./work";

/** `measured` is for those whose time also comes from a device, or who read about others. */
export function TimesheetsHead({ look, measured, file }: { look?: SheetLook; measured?: boolean; file?: boolean }) {
  const { task } = useTerms();
  return (
    <WorkHead
      title="Timesheets"
      description={
        measured
          ? `Filled from tracked activity and ${task.one} timers; the employee confirms, then the approver set on their role approves.`
          : `Filled from your ${task.one} timers and time you add by hand. You confirm, then your approver approves.`
      }
      actions={
        look && (
          <>
            <WeekPicker look={look} />
            {file && (
              <DownloadButton
                name="timesheet-week"
                title={`Timesheets ${weekWords(look.week, look.today)}`}
                asked={{ week: look.week, tab: look.tab, who: look.who }}
              />
            )}
          </>
        )
      }
    />
  );
}

function WeekPicker({ look }: { look: SheetLook }) {
  const { today, week, tab, who } = look;
  const router = useRouter();
  const [shown, show] = useOptimistic(week);
  const [, start] = useTransition();
  return (
    <select
      className="inp"
      style={{ width: "auto" }}
      aria-label="Week"
      value={shown}
      onChange={({ target }) =>
        start(() => {
          show(target.value);
          router.push(sheetsAddress({ week: target.value, tab, who }));
        })
      }
    >
      {weeksToChoose(week, today).map((one) => (
        <option key={one} value={one}>
          {weekWords(one, today)}
        </option>
      ))}
    </select>
  );
}

/** My own timesheet and that of the others, for whom each of them is. */
export function Timesheets({ look, mine, list }: { look: SheetLook; mine: Sheet | null; list?: SheetsPage }) {
  const router = useRouter();
  const [open, show] = useOptimistic(look.tab);
  const [, start] = useTransition();
  const hasList = !!list && (list.found > 0 || list.elsewhere.length > 0);
  if (!mine && !hasList) return <EmptyState text="No timesheets for this week." />;
  return (
    <>
      <TabBar<SheetTab>
        id="sheets"
        label="Timesheets"
        tabs={[
          ...(mine ? [["mine", "My timesheet"] as const] : []),
          ...(hasList
            ? [
                list.may_decide
                  ? (["approve", "To approve", list.waiting] as const)
                  : (["approve", "All timesheets"] as const),
              ]
            : []),
        ]}
        open={open}
        choose={(tab) =>
          start(() => {
            show(tab);
            router.push(sheetsAddress({ week: look.week, tab }), { scroll: false });
          })
        }
      />
      <div role="tabpanel" id="sheets-panel" aria-labelledby={`sheets-${open}`}>
        {look.tab === "mine" && mine ? (
          <OneSheet sheet={mine} today={look.today} />
        ) : (
          list && <Listed look={look} list={list} />
        )}
      </div>
    </>
  );
}

export function StateBadge({ state, words }: { state: SheetState; words?: string }) {
  const [name, mark] = sheetStates[state];
  return mark === "neutral" ? <Neutral>{name}</Neutral> : <Badge kind={mark}>{words ?? name}</Badge>;
}

function Listed({ look, list }: { look: SheetLook; list: SheetsPage }) {
  const { week, today, page } = look;
  const [saving, save] = useSaving();
  const [returned, setReturned] = useState<Decided>();
  const elsewhere = list.elsewhere.length > 0 && (
    <p className="note" style={{ marginBottom: 12 }}>
      Also waiting:{" "}
      {list.elsewhere.map((other, place) => (
        <span key={other.week}>
          {place > 0 && ", "}
          <Link href={sheetsAddress({ week: other.week, tab: "approve" })}>{weekWords(other.week, today)}</Link>
          {` (${other.waiting})`}
        </span>
      ))}
    </p>
  );
  if (!list.found)
    return (
      <>
        {elsewhere}
        <EmptyState text="No timesheets for this week." />
      </>
    );
  return (
    <>
      {elsewhere}
      <Panel
        title={`Week ${weekWords(week, today)}`}
        flush
        actions={
          list.waiting > 0 && (
            <Button
              small
              disabled={saving}
              onClick={() => save(() => decideSheets(list.waiting_ids, true), "1 timesheet approved")}
            >
              Approve all submitted
            </Button>
          )
        }
      >
        <Table
          rows={list.lines}
          rowKey={(line) => line.person_id}
          href={(line) => sheetsAddress({ week, tab: "approve", who: line.person_id })}
          empty="Nothing here."
          columns={[
            {
              head: "Person",
              cell: (line) => <Person name={line.who} />,
            },
            ...[0, 1, 2, 3, 4, 5, 6].map((day) => ({
              head: dayInWeek(daysAfter(week, day)),
              number: true,
              cell: (line: SheetLine) => hourWords(line.hours[day] ?? 0),
            })),
            { head: "Total", number: true, cell: (line) => totalWords(line.hours) },
            { head: "Status", cell: (line) => <StateBadge state={line.state} /> },
            { head: "Approver", cell: (line) => line.approver ?? "—" },
            {
              head: "",
              cell: (line) =>
                line.may_decide && line.id ? (
                  <Decide sheet={{ id: line.id, who: line.who }} giveBack={setReturned} />
                ) : (
                  "—"
                ),
            },
          ]}
        />
        <Pager
          page={page}
          size={onAPage}
          total={list.found}
          address={(other) => sheetsAddress({ week, tab: "approve", page: other })}
        />
        {returned && <GiveBack sheet={returned} onClose={() => setReturned(undefined)} />}
      </Panel>
    </>
  );
}

type Decided = { id: string; who: string };

function Decide({ sheet, giveBack }: { sheet: Decided; giveBack: (sheet: Decided) => void }) {
  const [saving, save] = useSaving();
  return (
    <span className="row nw">
      <Button
        small
        aria-label={`Approve: ${sheet.who}`}
        disabled={saving}
        onClick={() => save(() => decideSheets([sheet.id], true), `${sheet.who}'s timesheet approved`)}
      >
        Approve
      </Button>
      <Button small aria-label={`Reject: ${sheet.who}`} disabled={saving} onClick={() => giveBack(sheet)}>
        Reject
      </Button>
    </span>
  );
}

function GiveBack({ sheet, onSaved, onClose }: { sheet: Decided; onSaved?: () => void; onClose: () => void }) {
  return (
    <FormPopup
      title="Reject timesheet"
      note={`${sheet.who} reads why, corrects it and sends it again.`}
      save={(typed) => decideSheets([sheet.id], false, String(typed.get("note") ?? ""))}
      saveLabel="Reject"
      done={`${sheet.who}'s timesheet rejected`}
      onSaved={onSaved}
      onClose={onClose}
    >
      <TextArea name="note" label="Why" placeholder="e.g. Friday has no entry" maxLength={500} />
    </FormPopup>
  );
}

/** One person's week. `whose` names them where it isn't the reader's own. */
export function OneSheet({ sheet, today, whose }: { sheet: Sheet; today: string; whose?: boolean }) {
  const { task } = useTerms();
  const router = useRouter();
  const [saving, save] = useSaving();
  const [edited, setEdited] = useState<SheetDay>();
  const [returned, setReturned] = useState<Decided>();
  const { state, week, approvers } = sheet;
  const said = sheet.days.some(({ note }) => note);
  return (
    <Panel
      title={`${whose ? `${sheet.who} · week` : "Week"} ${weekWords(week, today)} · ${sheetStates[state][0]}`}
      flush
    >
      <Table
        rows={sheet.days}
        rowKey={({ day }) => day}
        empty="Nothing here."
        columns={[
          { head: "Day", cell: ({ day }) => dayInWeek(day) },
          ...sheetColumns(sheet, task.One).map(([head, minutes]) => ({
            head,
            number: true,
            cell: (day: SheetDay) => {
              const of = minutes(day);
              return of === null ? "—" : duration(of);
            },
          })),
          ...(said ? [{ head: "Note", cell: ({ note }: SheetDay) => note ?? "—", wrap: true }] : []),
          ...(sheet.may_change
            ? [
                {
                  head: "",
                  cell: (day: SheetDay) =>
                    day.day <= today && (
                      <Button small aria-label={`Edit ${dayInWeek(day.day)}`} onClick={() => setEdited(day)}>
                        Edit
                      </Button>
                    ),
                },
              ]
            : []),
        ]}
      />
      {!sheet.with_activity && (
        <p className="note" style={{ padding: "0 12px" }}>
          {whose
            ? `Built from ${task.one} timers and time added by hand.`
            : `Built from your ${task.one} timers and the time you added by hand.`}
        </p>
      )}
      <div className="row" style={{ padding: 12 }}>
        <StateBadge state={state} words={state === "returned" ? `Rejected: "${sheet.note}"` : undefined} />
        <span className="sp" />
        {sheet.may_change && today < lastWorkingDay(week) ? (
          <span className="small muted">{`Can be sent from ${dayInWeek(lastWorkingDay(week))}`}</span>
        ) : sheet.may_change ? (
          <Button
            look="main"
            disabled={saving}
            onClick={() =>
              save(
                () => submitSheet(week),
                `Submitted · ${approvers.length === 1 ? `${approvers[0]} is` : "the approvers are"} notified`,
              )
            }
          >
            Confirm and submit
          </Button>
        ) : sheet.may_decide && sheet.id ? (
          <Decide sheet={{ id: sheet.id, who: sheet.who }} giveBack={setReturned} />
        ) : (
          <span className="small muted">{`Approver: ${sheet.decided_by ?? (approvers.join(", ") || "none is set")}`}</span>
        )}
      </div>
      {edited && <EditDay day={edited} measured={sheet.with_activity} onClose={() => setEdited(undefined)} />}
      {returned && (
        <GiveBack
          sheet={returned}
          // An approver who doesn't see this person reads only what was sent to them.
          onSaved={() => {
            setReturned(undefined);
            router.push(sheetsAddress({ week, tab: "approve" }));
          }}
          onClose={() => setReturned(undefined)}
        />
      )}
    </Panel>
  );
}

function EditDay({ day, measured, onClose }: { day: SheetDay; measured: boolean; onClose: () => void }) {
  const { task } = useTerms();
  const [saving, save] = useSaving();
  return (
    <FormPopup
      title={dayInWeek(day.day)}
      note={
        measured
          ? "What you confirm goes to your approver, beside what was measured. For a day off, enter 0 and say why."
          : `This is added to your ${task.one} timers of the day. For a day off, enter 0 and say why.`
      }
      save={(typed) => saveDay(day.day, typed)}
      done="Saved"
      aside={
        day.is_typed && (
          <Button
            disabled={saving}
            onClick={() =>
              save(async () => {
                const result = await clearDay(day.day);
                if (result.ok) onClose();
                return result;
              }, "Taken back")
            }
          >
            Take back
          </Button>
        )
      }
      onClose={onClose}
    >
      <TextField
        name="time"
        label={measured ? "Confirmed time" : "Added by hand"}
        defaultValue={measured ? duration(day.confirmed_min) : day.is_typed ? duration(day.added_min) : ""}
        placeholder="e.g. 7h 30m"
        maxLength={20}
      />
      <TextField name="note" label="Note" defaultValue={day.note ?? ""} maxLength={200} />
    </FormPopup>
  );
}
