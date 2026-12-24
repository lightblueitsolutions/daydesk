"use client";

import { useState } from "react";
import { whenWords } from "@/modules/recordings/clips";
import { Button } from "@/ui/button";
import { Icon } from "@/ui/icon";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { Pages } from "./pages";
import { imageWords, mostPrints, deviceWords, printsOnAPage, printsPage, type Print, type Prints } from "./prints";

export const PrintJobsHead = () => (
  <PageHead
    title="Print jobs"
    description="Every print job with details, plus an image of each printed page when the printer driver allows it."
  />
);

/** Every print job of those whom the reader sees, the newest first. */
export function PrintJobs({ found, more, rows, page, today }: Prints & { page: number; today: string }) {
  const [open, setOpen] = useState<Print>();
  if (!found) return <EmptyState text="No print jobs in this period." />;
  return (
    <>
      <Panel
        title="Print jobs"
        flush
        actions={more && <span className="small muted">The newest {mostPrints.toLocaleString("en-IN")}</span>}
      >
        <Table
          rows={rows}
          rowKey={({ id }) => id}
          empty="Nothing to show."
          columns={[
            { head: "When", cell: (job) => <span className="mono">{whenWords(job, today)}</span> },
            {
              head: "Person / device",
              cell: (job) => job.person ?? <span className="subtle">{deviceWords(job)}</span>,
            },
            { head: "Document", cell: ({ document }) => document ?? "—" },
            { head: "Printer", cell: ({ printer }) => <span className="mono">{printer}</span> },
            { head: "Pages", number: true, cell: ({ pages }) => pages },
            { head: "Copies", number: true, cell: ({ copies }) => copies },
            { head: "Colour", cell: ({ colour }) => (colour ? "Colour" : "B/W") },
            { head: "App", cell: ({ app }) => app ?? "—" },
            {
              head: "Page images",
              cell: (job) =>
                job.images === null ? (
                  <>
                    <Icon name="lock" size={14} /> <span className="subtle">Sensitive right</span>
                  </>
                ) : job.images === "here" ? (
                  <Button small onClick={() => setOpen(job)}>
                    View pages
                  </Button>
                ) : (
                  <span className="subtle">{imageWords[job.images]}</span>
                ),
            },
          ]}
        />
        <Pager page={page} size={printsOnAPage} total={found} address={(other) => `${printsPage}?page=${other}`} />
      </Panel>
      {open && <Pages key={open.id} job={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}
