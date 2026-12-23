"use client";

import { useState, useTransition } from "react";
import { Button } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { Icon } from "@/ui/icon";
import { Tag } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Table } from "@/ui/table";
import { showToast } from "@/ui/toast";
import { moreEntries } from "./actions";
import { kinds, onePage, type AuditKind, type EntryRow } from "./entry";

/** One more entry than a page shows was asked for: it says whether there are older ones. */
export function AuditTrail({ newest, mayDownload }: { newest: EntryRow[]; mayDownload: boolean }) {
  const [kind, setKind] = useState<AuditKind>("all");
  const [entries, setEntries] = useState(newest);
  const [loading, load] = useTransition();
  const [pages, setPages] = useState(1);
  const shown = entries.slice(0, pages * onePage);

  const get = (wanted: AuditKind, after?: string) => {
    // At once, so that Download takes what was just chosen.
    setKind(wanted);
    load(async () => {
      const answer = await moreEntries(wanted, after);
      if ("problem" in answer) {
        setKind(kind);
        return showToast(answer.problem);
      }
      setPages(after ? pages + 1 : 1);
      setEntries(after ? [...shown, ...answer] : answer);
    });
  };
  return (
    <>
      <PageHead
        title="Audit Trail"
        description="Who did what and when. Every live view, media export, setting change, check switch, uninstall attempt and Product Admin access. Kept 5 years; cannot be shortened."
        actions={
          mayDownload && (
            // Not a page: following it as one would load it twice.
            <a className="btn" href={`/set-audit/download?kind=${kind}`} download>
              <Icon name="download" />
              <span>Download</span>
            </a>
          )
        }
      />
      <div className="stack">
        <Chips label="Which entries" options={kinds} chosen={kind} choose={(wanted) => get(wanted)} />
        <Panel title="Entries" flush>
          <Table
            rows={shown}
            rowKey={(entry) => entry.id}
            empty="No audit entries yet."
            columns={[
              { head: "When", cell: (entry) => <span className="mono">{entry.when}</span> },
              { head: "Who", cell: (entry) => entry.who },
              { head: "What", cell: (entry) => <Tag>{entry.what}</Tag> },
              { head: "Detail", cell: (entry) => entry.detail, wrap: true },
            ]}
          />
        </Panel>
        {entries.length > shown.length && (
          <div>
            <Button disabled={loading} onClick={() => get(kind, shown.at(-1)!.id)}>
              Show older
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
