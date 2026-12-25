import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getWords } from "@/modules/company/mine";
import { getExport, getExportSize } from "@/modules/export/data";
import { partName, sizeWords } from "@/modules/export/export";
import { StartExport } from "@/modules/export/start";
import { ExportState } from "@/modules/export/state";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { StatusMark } from "@/ui/marks";
import { Facts, PageHead, Panel } from "@/ui/page";

export const metadata: Metadata = { title: "Export all data" };
export const instant = false;

export default async function ExportAllPage({ searchParams }: { searchParams: Promise<{ file?: string }> }) {
  const me = await getMe();
  if (!me.super_admin) redirect(firstPage);
  const [page, words, { file }] = await Promise.all([getExport(), getWords(), searchParams]);
  const size = (
    <Suspense fallback="Working it out…">
      <Size />
    </Suspense>
  );
  const { monitoring, work } = me.modules;
  const year = page.today.slice(0, 4);
  const folders = [
    ...(monitoring ? [["Reports/", `Attendance ${year}.xlsx`, `Worked and idle time ${year}.xlsx`]] : []),
    ...(work ? [["Work data/", `${words.task.Many}.xlsx`, "Timesheets.xlsx"]] : []),
    ["Records/", "Audit trail.xlsx"],
    ...(monitoring
      ? [["Screenshots/", "2026-12-21/DEV-008/…"], ["Recordings/", "REC-302.mp4"], ["Printed pages/"]]
      : []),
  ];
  const name = partName(page.short_name, page.ready?.made_on ?? page.today, 1);
  return (
    <>
      <PageHead
        title="Export all data"
        description={`One zip with reports as Excel${monitoring ? ", plus Screenshots and Recordings folders" : ""}. Very large exports split into numbered parts with the same layout.`}
      />
      <div className="split">
        <div className="stack">
          {(file === "gone" || file === "wait") && (
            <div className="ban warn" role="alert">
              <StatusMark kind="warning" />
              <span className="sp">
                {file === "gone"
                  ? "That file isn't there any more. Start a new export."
                  : "Couldn't open the file. Try again."}
              </span>
            </div>
          )}
          <Panel title="Start an export">
            <p style={{ marginBottom: 12 }}>
              The job runs in the background. You get an email with a download link valid 24 hours.
            </p>
            <Facts
              style={{ marginBottom: 12 }}
              facts={[
                ["Estimated size", size, true],
                [
                  "Includes",
                  monitoring && work
                    ? "Reports (Excel), Screenshots/, Recordings/, Work data"
                    : "Everything that DayDesk keeps for the company",
                ],
              ]}
            />
            {page.running ? <ExportState page={{ ...page, ready: null }} /> : <StartExport main />}
          </Panel>
          {page.ready && (
            <Panel title="Ready to save">
              <ExportState page={{ ...page, running: null }} />
            </Panel>
          )}
        </div>
        <Panel title="Folder layout">
          <pre
            className="mono small"
            style={{ margin: "0 -8px 0 0", lineHeight: "20px", overflowX: "auto" }}
            tabIndex={0}
            role="group"
            aria-label="Folder layout"
          >
            {[
              name,
              ...folders.map((folder, place) => {
                const isLast = place === folders.length - 1;
                const [first, ...files] = folder;
                return [
                  `${isLast ? "└─" : "├─"} ${first}`,
                  ...files.map((file, at) => `${isLast ? " " : "│"}  ${at === files.length - 1 ? "└─" : "├─"} ${file}`),
                ].join("\n");
              }),
            ].join("\n")}
          </pre>
        </Panel>
      </div>
    </>
  );
}

const Size = async () => sizeWords(await getExportSize());
