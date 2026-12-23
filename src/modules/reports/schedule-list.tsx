"use client";

import { useRef, useState } from "react";
import { EmailBox } from "@/modules/email-box/email-box";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField } from "@/ui/form";
import { PageHead, Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { aboutReports, formats, type ReportName } from "./reports";
import { removeSchedule, saveSchedule } from "./schedule-actions";
import { formatWords, repeats, repeatWords, type SchedulesPage } from "./schedules";

type New = Pick<SchedulesPage, "reports" | "me"> & { report?: ReportName };

/** The button with its pop-up. On a report's own page that report is chosen already. */
export function ScheduleButton({ reports, me, report }: New) {
  const [open, setOpen] = useState(false);
  const id = useRef("");
  const about = aboutReports(useTerms());
  return (
    <>
      <Button
        icon={report ? "mail" : "plus"}
        look={report ? undefined : "main"}
        onClick={() => {
          id.current = crypto.randomUUID();
          setOpen(true);
        }}
      >
        {report ? "Schedule" : "Schedule a report"}
      </Button>
      {open && (
        <FormPopup
          title="Schedule a report"
          done="Scheduled"
          onClose={() => setOpen(false)}
          save={(typed) => saveSchedule(id.current, typed)}
        >
          <SelectField
            name="report"
            label="Report"
            defaultValue={report}
            options={reports.map((name) => ({ value: name, label: about[name][0] }))}
            // Someone who filtered the page would think that only those go out.
            hint={report && "It covers everyone you can see. The filters on the page aren't used."}
          />
          <SelectField name="repeats" label="How often" options={[...repeats]} />
          <EmailBox
            name="to"
            label="Send to"
            first={[{ user: me.id, name: me.name, email: me.email }]}
            outside="This report will leave your company."
          />
          <SelectField
            name="format"
            label="Format"
            options={formats.map(({ value }) => ({ value, label: formatWords[value] }))}
          />
        </FormPopup>
      )}
    </>
  );
}

export const SchedulesHead = (props: Partial<New>) => (
  <PageHead
    title="Scheduled report emails"
    description="Daily, weekly or monthly to chosen people. A recipient who leaves is removed automatically."
    actions={props.reports && props.me && <ScheduleButton reports={props.reports} me={props.me} />}
  />
);

export function ScheduleList({ schedules, reports, me }: SchedulesPage) {
  const about = aboutReports(useTerms());
  if (!schedules.length)
    return (
      <EmptyState text="No scheduled reports.">
        <ScheduleButton reports={reports} me={me} />
      </EmptyState>
    );
  return (
    <Panel title="Schedules" flush>
      <Table
        rows={schedules}
        rowKey={({ id }) => id}
        empty="No scheduled reports."
        columns={[
          {
            head: "Report",
            cell: ({ report, owner }) => (
              <span>
                {about[report][0]}
                {owner && <span className="mini">{`By ${owner}`}</span>}
              </span>
            ),
          },
          { head: "When", cell: (one) => repeatWords(one.repeats) },
          { head: "To", wrap: true, cell: ({ to }) => to.join(", ") },
          { head: "Format", cell: ({ format }) => formatWords[format] },
          { head: "", cell: ({ id, report }) => <Remove id={id} title={about[report][0]} /> },
        ]}
      />
    </Panel>
  );
}

function Remove({ id, title }: { id: string; title: string }) {
  const [saving, save] = useSaving();
  return (
    <Button
      small
      disabled={saving}
      aria-label={`Remove ${title}`}
      onClick={() => save(() => removeSchedule(id), "Schedule removed")}
    >
      Remove
    </Button>
  );
}
