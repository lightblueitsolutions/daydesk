"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { count } from "@/lib/formats";
import { dayLabel, daysAfter } from "@/modules/activity/day";
import { DayPicker } from "@/modules/activity/day-picker";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { Figures } from "@/ui/figures";
import { FormPopup, SelectField, TextField } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Badge, Tag } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { useSaving } from "@/ui/saving";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { showToast } from "@/ui/toast";
import { decideFlag, getLimits, saveLimits } from "./check-actions";
import {
  checksAddress,
  checksFile,
  decisionOf,
  limitWords,
  markOf,
  shows,
  stateWords,
  whyOf,
  type CheckLine,
  type ChecksPage,
  type Limited,
  type Shown,
} from "./checks";
import { EditTime } from "./edit-time";
import { periodOf } from "./expected";
import { WorkHead } from "./timer-parts";
import { onAPage } from "./work";

type Look = { day: string; today: string; show: Shown; page: number };

/** The head of the page. Without the found results it still says what the check does. */
export function ChecksHead({ look, found }: { look?: Look; found?: ChecksPage }) {
  const { task, team } = useTerms();
  const [long, short] = [
    found ? `${found.long} min` : "the long limit",
    found ? `${found.short} min` : "the short limit",
  ];
  return (
    <WorkHead
      title={`${task.One} vs activity`}
      description={`Each app used during a ${task.one} timer is checked. Allowed for the ${team.one} but not expected: flagged after ${long}. On no allowed list: flagged after ${short}. Both limits can change per ${team.one}, person or ${task.one}.`}
      actions={
        <>
          {look && <DayPicker day={look.day} today={look.today} />}
          {found?.may_decide && <LimitsButton company={found} />}
          {look && found?.any && (
            <a className="btn" href={checksFile(look)} download>
              <Icon name="download" />
              <span>Download</span>
            </a>
          )}
        </>
      }
    />
  );
}

export function Checks({ look, found, timeZone }: { look: Look; found: ChecksPage; timeZone: string }) {
  const { day, today } = look;
  const { project, task, team } = useTerms();
  const router = useRouter();
  const [shown, show] = useOptimistic(look.show);
  const [, start] = useTransition();
  const noList = found.no_list > 0 && (
    <>
      <b>No expected list:</b>{" "}
      {`${count(found.no_list, task.one, task.many)} timed on this day had none, so nothing was compared there. Add one on a ${project.one} or a ${task.one}.`}
    </>
  );
  if (!found.any)
    return (
      <EmptyState
        text={
          !found.has_pcs
            ? "Check not available: no PC assigned."
            : !found.is_on
              ? "The check is switched off for the company."
              : noList || "No flags. Everything matched the expected lists."
        }
      />
    );
  const when = day === daysAfter(today, -1) ? "yesterday" : dayLabel(day, today);
  return (
    <div className="stack">
      <Figures
        figures={[
          {
            label: "Open flags",
            mark: found.open ? "danger" : "success",
            value: found.open,
            note: `${when}, your ${team.many}`,
          },
          {
            label: "Short limit (no allowed list)",
            icon: "clock",
            value: `${found.short} min`,
            note: "company default",
          },
          { label: "Long limit (not expected)", icon: "clock", value: `${found.long} min`, note: "company default" },
          {
            label: "Check off for",
            mark: "offline",
            value: found.off_for,
            note: "people (switched off or no PC)",
          },
        ]}
      />
      <Chips
        label="Show"
        options={shows}
        chosen={shown}
        choose={(next) =>
          start(() => {
            show(next);
            router.push(checksAddress({ day, show: next }), { scroll: false });
          })
        }
      />
      <Panel title={dayLabel(day, today)} flush>
        <Found found={found} show={look.show} timeZone={timeZone} />
        <Pager
          page={look.page}
          size={onAPage}
          total={found.found}
          address={(page) => checksAddress({ day, show: look.show, page })}
        />
      </Panel>
      {noList && <p className="note">{noList}</p>}
      <p className="note">
        {/* words-ok: "off-task" is what the check calls it */}
        Private time inside a timer shows as Private, not off-task. On employee-owned PCs only the work account counts.
        Results stay with Work data after the activity behind them reaches its retention limit.
      </p>
    </div>
  );
}

const nothing: Record<Shown, string> = {
  open: "No open flags.",
  accepted: "Nothing was accepted once.",
  fine: "Nothing here.",
  all: "Nothing here.",
};

function Found({ found, show, timeZone }: { found: ChecksPage; show: Shown; timeZone: string }) {
  const { task } = useTerms();
  const [edited, setEdited] = useState<CheckLine>();
  return (
    <>
      <Table
        rows={found.lines}
        rowKey={(line) => line.id}
        empty={nothing[show]}
        columns={[
          { head: "Person", cell: (line) => line.who },
          {
            head: task.One,
            cell: (line) => (
              <Link className="mono" href={`/task-${line.code}`} title={line.title}>
                {line.code}
              </Link>
            ),
          },
          { head: "Timer period", cell: (line) => <span className="mono">{periodOf(line, timeZone)}</span> },
          {
            head: "App or website",
            cell: (line) => (
              <>
                {line.app ?? "—"}
                {line.is_work_account && " "}
                {line.is_work_account && <Tag>Work account only</Tag>}
              </>
            ),
          },
          { head: "Minutes", cell: (line) => line.minutes, number: true },
          { head: "Why flagged", cell: (line) => <Why line={line} /> },
          {
            head: "",
            cell: (line) =>
              line.state !== "open" ? (
                <Tag about={decisionOf(line)}>{stateWords[line.state]}</Tag>
              ) : line.tier === "stopped" ? (
                found.may_edit_time ? (
                  <Button small onClick={() => setEdited(line)}>
                    Edit time with reason
                  </Button>
                ) : (
                  <Tag>{stateWords.open}</Tag>
                )
              ) : found.may_decide ? (
                <Decide line={line} />
              ) : (
                <Tag>{stateWords.open}</Tag>
              ),
          },
        ]}
      />
      {edited && <EditTime code={edited.code} time={edited} onClose={() => setEdited(undefined)} />}
    </>
  );
}

function Why({ line }: { line: CheckLine }) {
  const mark = markOf(line);
  return mark ? <Badge kind={mark}>{whyOf(line)}</Badge> : <span className="small muted">{whyOf(line)}</span>;
}

function Decide({ line }: { line: CheckLine }) {
  const [saving, save] = useSaving();
  const about = `${line.app}, ${line.who}`;
  return (
    <span className="row nw">
      <Button
        small
        aria-label={`Accept once: ${about}`}
        disabled={saving}
        onClick={() =>
          save(() => decideFlag(line.id, "accept_once"), "Accepted for this time only · only this flag clears")
        }
      >
        Accept once
      </Button>
      {line.may_add && (
        <Button
          small
          aria-label={`Add to expected list: ${about}`}
          disabled={saving}
          onClick={() =>
            save(() => decideFlag(line.id, "add_to_list"), `${line.app} added to ${line.code}'s expected list`)
          }
        >
          Add to expected list
        </Button>
      )}
    </span>
  );
}

function LimitsButton({ company }: { company: Pick<ChecksPage, "long" | "short"> }) {
  const [loading, start] = useTransition();
  const [listed, setListed] = useState<Limited[]>();
  return (
    <>
      <Button
        icon="sliders"
        disabled={loading}
        onClick={() =>
          start(async () => {
            const answer = await getLimits().catch(() => ({ problem: "Couldn't load the limits. Try again." }));
            if ("problem" in answer) showToast(answer.problem);
            else if (answer.length) start(() => setListed(answer));
            else showToast("There is nothing here that you can set limits for.");
          })
        }
      >
        Change limits
      </Button>
      {listed && <LimitsPopup listed={listed} company={company} onClose={() => setListed(undefined)} />}
    </>
  );
}

function LimitsPopup(props: { listed: Limited[]; company: Pick<ChecksPage, "long" | "short">; onClose: () => void }) {
  const { listed, company, onClose } = props;
  const { task, team } = useTerms();
  const names = { team: team.One, person: "Person", task: task.One };
  const kinds = [...new Set(listed.map(({ kind }) => kind))];
  const [kind, setKind] = useState(kinds[0]!);
  const here = listed.filter((one) => one.kind === kind);
  const [id, setId] = useState(here[0]!.id);
  const chosen = here.find((one) => one.id === id)!;
  return (
    <FormPopup
      title="Change limits"
      note={`The limit of the ${task.one} counts first, then the person's, then the ${team.one}'s, then the company's.`}
      save={(typed) => saveLimits(kind, typed)}
      done={`Limits saved for ${chosen.name}`}
      onClose={onClose}
    >
      {kinds.length > 1 && (
        <SelectField
          name="kind"
          label="For a"
          options={kinds.map((one) => ({ value: one, label: names[one] }))}
          value={kind}
          onChange={(event) => {
            const next = event.target.value as Limited["kind"];
            setKind(next);
            setId(listed.find((one) => one.kind === next)!.id);
          }}
        />
      )}
      <SelectField
        name="record"
        label={names[kind]}
        options={here.map((one) => ({ value: one.id, label: limitWords(one) }))}
        value={id}
        onChange={(event) => setId(event.target.value)}
      />
      {/* Keyed, so that the boxes show what the chosen one has. */}
      <TextField
        key={`long ${id}`}
        name="long"
        label="Long limit, in minutes"
        hint="Allowed but not expected. Leave it empty to follow the next level."
        type="number"
        min={1}
        max={120}
        defaultValue={chosen.long ?? ""}
        placeholder={`${company.long}`}
      />
      <TextField
        key={`short ${id}`}
        name="short"
        label="Short limit, in minutes"
        hint="On no allowed list. Leave it empty to follow the next level."
        type="number"
        min={1}
        max={60}
        defaultValue={chosen.short ?? ""}
        placeholder={`${company.short}`}
      />
    </FormPopup>
  );
}

/** For someone whose role doesn't read what the check found. */
export function NotForEmployees() {
  const { task } = useTerms();
  return (
    <>
      <WorkHead title={`${task.One} vs activity`} />
      <div className="card">
        <div className="empty">
          <Icon name="lock" size={20} />
          <p style={{ marginTop: 8 }}>Employees never see monitoring-based check results.</p>
        </div>
      </div>
    </>
  );
}
