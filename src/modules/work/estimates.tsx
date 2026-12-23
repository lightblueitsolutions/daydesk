"use client";

import type { ReactNode } from "react";
import { duration } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { Badge, Neutral } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import { Table, type Column } from "@/ui/table";
import { estimateOf, type EstimatesPage } from "./reconcile";
import { WorkHead } from "./timer-parts";
import { minutesToHours, onAPage } from "./work";

/** Without the numbers it still says what the page is about. */
export function EstimatesHead({ percent = 10 }: { percent?: number }) {
  const { task } = useTerms();
  return (
    <WorkHead
      title="Estimated vs actual"
      description={`Per ${task.one} and group. An alert fires when ${task.one} time passes the estimate by ${percent}% (set per company).`}
    />
  );
}

type Times = { estimate_min: number | null; actual_min: number | null };

export function Estimates({ list, page }: { list: EstimatesPage; page: number }) {
  const { project, task } = useTerms();
  if (!list.found) return <EmptyState text="Nothing here yet." />;
  const compared = <Row extends Times>(): Column<Row>[] => [
    {
      head: "Estimate",
      number: true,
      cell: (row) => (row.estimate_min ? `${minutesToHours(row.estimate_min)}h` : "—"),
    },
    { head: "Actual", number: true, cell: (row) => (row.actual_min === null ? "—" : duration(row.actual_min)) },
    { head: "", about: "Share of the estimate", cell: (row) => bar(row, list.over_percent) },
    { head: "Status", cell: (row) => status(row, list.over_percent) },
  ];
  return (
    <div className="stack">
      <Panel title={`${task.Many} with time`} flush>
        <Table
          rows={list.tasks}
          rowKey={(line) => line.code}
          href={(line) => `/task-${line.code}`}
          empty="Nothing here."
          columns={[
            { head: task.One, cell: (line) => <span className="mono">{line.code}</span> },
            { head: "Title", cell: (line) => line.title },
            { head: "Assignee", cell: (line) => line.assignee ?? "—" },
            ...compared<EstimatesPage["tasks"][number]>(),
          ]}
        />
        <Pager
          page={page}
          size={onAPage}
          total={list.found}
          address={(other) => (other === 1 ? "/work-estimates" : `/work-estimates?page=${other}`)}
        />
      </Panel>
      {list.projects.length > 0 && (
        <Panel title={`${project.Many} with time`} flush>
          <Table
            rows={list.projects}
            rowKey={(line) => line.code}
            href={(line) => `/project-${line.code}`}
            empty="Nothing here."
            columns={[
              { head: project.One, cell: (line) => <span className="mono">{line.code}</span> },
              { head: "Name", cell: (line) => line.name },
              { head: `${task.Many} with an estimate`, number: true, cell: (line) => line.tasks },
              { head: "Without", number: true, cell: (line) => line.without },
              ...compared<EstimatesPage["projects"][number]>(),
            ]}
          />
        </Panel>
      )}
    </div>
  );
}

function bar({ estimate_min, actual_min }: Times, allowed: number): ReactNode {
  const how = estimateOf(estimate_min, actual_min, allowed);
  if (!how) return "—";
  return (
    <div className="bar" style={{ minWidth: 120 }}>
      <span
        style={{ width: `${Math.min(100, how.percent)}%`, background: how.isOver ? "var(--danger)" : "var(--accent)" }}
      />
    </div>
  );
}

function status({ estimate_min, actual_min }: Times, allowed: number) {
  const how = estimateOf(estimate_min, actual_min, allowed);
  return how ? <Badge kind={how.mark}>{how.words}</Badge> : <Neutral>No estimate</Neutral>;
}
