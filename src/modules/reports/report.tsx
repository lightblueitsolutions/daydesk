"use client";

import { grouped } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { Badge, Neutral, StatusMark } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Person } from "@/ui/people";
import { EmptyState } from "@/ui/states";
import { Table, type Column } from "@/ui/table";
import { columnsOf, type AnyColumn } from "./columns";
import { DownloadButton } from "./download";
import { ScheduleButton } from "./schedule-list";
import type { SchedulesPage } from "./schedules";
import {
  aboutReports,
  periodWords,
  reportAddress,
  reportsPage,
  tooLarge,
  type Answer,
  type Filters,
  type ReportName,
} from "./reports";

/** Without `large` while it isn't known how many rows there are, and then nothing can be downloaded yet. */
export function ReportHead(props: {
  name: ReportName;
  filters: Filters & { from: string; to: string };
  large?: boolean;
  /** Given to people who may schedule reports. */
  schedule?: Pick<SchedulesPage, "reports" | "me">;
}) {
  const { name, filters, large, schedule } = props;
  const [title, about] = aboutReports(useTerms())[name];
  const file = { name, title, asked: filters, large };
  return (
    <PageHead
      back={{ href: reportsPage, label: "Standard reports" }}
      title={title}
      description={`${about} · ${periodWords(filters)}`}
      actions={
        large !== undefined && (
          <>
            {schedule && <ScheduleButton {...schedule} report={name} />}
            <DownloadButton {...file} label="PDF" format="pdf" />
            <DownloadButton {...file} label="Excel" look="main" />
          </>
        )
      }
    />
  );
}

/** How the page draws the columns of a report. */
export const drawn = <Row,>(columns: AnyColumn[]): Column<Row>[] =>
  columns.map(({ head, number, wrap, look, cell, detail }) => ({
    head,
    number,
    wrap,
    cell: (row) => {
      const { words, mark } = cell(row);
      const more = detail?.cell(row).words;
      const below = more === "—" ? undefined : more;
      if (words !== "—" && look === "person") return <Person name={words} detail={below} />;
      if (mark) return mark === "neutral" ? <Neutral>{words}</Neutral> : <Badge kind={mark}>{words}</Badge>;
      return (
        <>
          {look === "code" ? <span className="mono">{words}</span> : words}
          {below && <div className="mini">{below}</div>}
        </>
      );
    },
  }));

type Props = { name: ReportName; answer: Answer; filters: Filters; page: number; size: number };

export function ReportRows({ name, answer, filters, page, size }: Props) {
  const words = useTerms();
  const { found, rows, large } = answer;
  if (!found) return <EmptyState text="No rows for these filters." />;
  return (
    <>
      {large && (
        <div className="ban" role="status">
          <StatusMark kind="warning" />
          <span>
            <b>{tooLarge}</b> Press Excel to ask for it. The list below shows it page by page.
          </span>
        </div>
      )}
      <Panel
        title={aboutReports(words)[name][0]}
        actions={<span className="ts">{`${grouped(found)} ${found === 1 ? "row" : "rows"}`}</span>}
        flush
      >
        <Table
          rows={rows.map((row, place) => ({ ...row, place }))}
          rowKey={({ place }) => `${place}`}
          empty="Nothing here."
          columns={drawn(columnsOf(name, answer, words))}
        />
        <Pager page={page} size={size} total={found} address={(other) => reportAddress(name, filters, other)} />
      </Panel>
    </>
  );
}
