"use client";

import type { ReactNode } from "react";
import { timeOf } from "@/lib/dates";
import { weekdayOf } from "@/lib/formats";
import { dayLabel, daysAfter } from "@/modules/activity/day";
import { DayPicker } from "@/modules/activity/day-picker";
import { useTerms } from "@/modules/words/context";
import { FormProblem, PageForm, SendButton, TextArea } from "@/ui/form";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Avatar } from "@/ui/people";
import { reportTitle, type Report, type ReportsPage } from "./reconcile";
import { sendReport } from "./reconcile-actions";
import { WorkHead } from "./timer-parts";
import { onAPage } from "./work";

type Look = { day: string; today: string; page: number };

export function ReportsHead({ look, asks }: { look?: Look; asks?: Pick<ReportsPage, "self" | "day" | "team"> }) {
  const { team } = useTerms();
  return (
    <WorkHead
      title={reportTitle(asks ?? { self: true, day: true })}
      description={`Switched on for this company. Managers see their ${team.one}'s reports.`}
      actions={look && asks?.team && <DayPicker day={look.day} today={look.today} />}
    />
  );
}

export function Reports({ look, list, timeZone }: { look: Look; list: ReportsPage; timeZone: string }) {
  const { team } = useTerms();
  const { day, today, page } = look;
  const { mine, past } = list;
  const before = (
    <Panel title="Past reports" flush>
      {past.map((one) => (
        <div className="li" key={one.day}>
          <div className="bd">
            <b>{weekdayOf(one.day)}</b>
            <p>{`Submitted ${timeOf(one.at, timeZone)}`}</p>
            <Said report={one} />
          </div>
        </div>
      ))}
      {!past.length && <div className="empty">Nothing here yet.</div>}
    </Panel>
  );
  const others = list.team && (
    <Panel title={`${team.One} reports · ${day === daysAfter(today, -1) ? "yesterday" : dayLabel(day, today)}`} flush>
      {list.team.map((one) => (
        <div className="li" key={one.id}>
          <Avatar name={one.who} />
          <div className="bd">
            <b>{one.who}</b>
            {one.at ? <Said report={one as Report} /> : <p>No report</p>}
          </div>
          {one.at && <span className="ts">{timeOf(one.at, timeZone)}</span>}
        </div>
      ))}
      {!list.team.length && <div className="empty">Nothing here yet.</div>}
      <Pager page={page} size={onAPage} total={list.found} address={(other) => `/work-eod?day=${day}&page=${other}`} />
    </Panel>
  );
  if (!list.may_write) return others;
  return (
    <div className="split">
      <Panel title={`My ${list.day ? "end-of-day report" : "daily self-report"} · ${weekdayOf(list.today)}`}>
        <PageForm action={sendReport} first={{}}>
          {({ problem }) => (
            <>
              <input type="hidden" name="day" value={list.today} />
              {list.has_manager && <input type="hidden" name="manager" value="1" />}
              <TextArea
                name="finished"
                label="What I finished today"
                defaultValue={mine?.finished ?? ""}
                maxLength={2000}
              />
              {list.self && (
                <TextArea
                  name="blocked"
                  label="Blocked or need help"
                  defaultValue={mine?.blocked ?? ""}
                  maxLength={2000}
                />
              )}
              {list.day && (
                <TextArea name="plan" label="Plan for tomorrow" defaultValue={mine?.plan ?? ""} maxLength={2000} />
              )}
              <SendButton look="main">Submit report</SendButton>
              <FormProblem>{problem}</FormProblem>
            </>
          )}
        </PageForm>
      </Panel>
      {others && past.length ? (
        <div className="stack">
          {others}
          {before}
        </div>
      ) : (
        (others ?? before)
      )}
    </div>
  );
}

/** What someone wrote, as they wrote it. */
function Said({ report }: { report: Report }) {
  const part = (label: string, words: string | null): ReactNode =>
    words && (
      <p className="said">
        {label}
        {words}
      </p>
    );
  return (
    <>
      {part("", report.finished)}
      {part("Blocked: ", report.blocked)}
      {part("Tomorrow: ", report.plan)}
    </>
  );
}
