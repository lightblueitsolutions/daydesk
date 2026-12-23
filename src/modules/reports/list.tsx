"use client";

import Link from "next/link";
import { useTerms } from "@/modules/words/context";
import { Icon } from "@/ui/icon";
import { StatusMark } from "@/ui/marks";
import { PageHead } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import { aboutReports, reportAddress, type ReportName } from "./reports";

export function ReportsHead() {
  const { team, location, area, project, task } = useTerms();
  return (
    <PageHead
      title="Standard reports"
      description={`Filter by person, ${team.one}, ${location.one}, ${area.one}, ${project.one}, ${task.one} and date. Download as Excel or PDF. Over 100,000 rows are emailed when ready. You only see people in your ${team.many} and scope.`}
    />
  );
}

/** A card for each report that the role may open. `gone` when someone followed a link to a file that isn't there. */
export function ReportList({ reports, gone }: { reports: ReportName[]; gone?: boolean }) {
  const about = aboutReports(useTerms());
  return (
    <div className="stack">
      {gone && (
        <div className="ban" role="status">
          <StatusMark kind="warning" />
          <span>That file isn&apos;t there any more. Files stay for 24 hours. Open the report to make a new one.</span>
        </div>
      )}
      {reports.length ? (
        <div className="hgrid">
          {reports.map((name) => (
            <Link
              key={name}
              className="card"
              href={reportAddress(name)}
              style={{ textDecoration: "none", color: "inherit" }}
            >
              <div className="cb">
                <div className="row">
                  <Icon name="document" />
                  <b>{about[name][0]}</b>
                </div>
                <p className="small muted" style={{ marginTop: 6 }}>
                  {about[name][1]}
                </p>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState text="No reports available for your role." />
      )}
    </div>
  );
}
