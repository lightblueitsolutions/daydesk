"use client";

import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { weekWords } from "@/modules/work/reconcile";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { DownloadButton } from "./download";
import { scoreColumns, scoresOnAPage, type Scorecard } from "./pages";
import { drawn } from "./report";
import { scorecardPage } from "./reports";

/** Without a week while it is on its way. */
export const ScorecardHead = ({ week, today = "" }: { week?: string; today?: string }) => (
  <PageHead
    title="Weekly scorecard"
    description={`Per person, ${week ? `week ${weekWords(week, today)}` : "for the last whole week"}, for managers.`}
    actions={
      week && <DownloadButton name="scorecard" title="Weekly scorecard" label="PDF" format="pdf" asked={{ week }} />
    }
  />
);

/** One row for each person: the last whole week. */
export function ScorecardRows({ card, page }: { card: Scorecard; page: number }) {
  const words = useTerms();
  const has = useModules();
  if (!card.found) return <EmptyState text="Nothing here yet." />;
  return (
    <Panel title="Scorecard" flush>
      <Table
        rows={card.rows}
        rowKey={(row) => row.number}
        href={(row) => `/person-${row.number}`}
        empty="Nothing here."
        columns={drawn(scoreColumns(words, has))}
      />
      <Pager
        page={page}
        size={scoresOnAPage}
        total={card.found}
        address={(other) => (other === 1 ? scorecardPage : `${scorecardPage}?page=${other}`)}
      />
    </Panel>
  );
}
