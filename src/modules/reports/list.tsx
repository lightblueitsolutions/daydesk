"use client";

import Link from "next/link";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { Icon } from "@/ui/icon";
import { StatusMark } from "@/ui/marks";
import { PageHead } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import { aboutReports, reportAddress, type ReportName } from "./reports";

export function ReportsHead() {
  const { team, location, area, project, task } = useTerms();
  const { work } = useModules();
  return (
    <PageHead
      title="Standard reports"
      description={`Filter by person, ${team.one}, ${location.one}, ${area.one}${work ? `, ${project.one}, ${task.one}` : ""} and date. Download as Excel or PDF. Over 100,000 rows are emailed when ready. You only see people in your ${team.many} and scope.`}
    />
  );
}

const said = {
  gone: "That file isn't there any more. Files stay for 24 hours, and scheduled ones for 7 days. Open the report to make a new one.",
  wait: "Couldn't open that file just now. Try its link again in a minute.",
};

/** A card for each report that the role may open. `file` when someone followed a link to a file that didn't open. */
export function ReportList({ reports, file }: { reports: ReportName[]; file?: keyof typeof said }) {
  const about = aboutReports(useTerms());
  return (
    <div className="stack">
      {file && (
        <div className="ban" role="status">
          <StatusMark kind="warning" />
          <span>{said[file]}</span>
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
