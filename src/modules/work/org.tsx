"use client";

import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Person } from "@/ui/people";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { orgTree, type ArchivePage, type OrgNode, type OrgPerson } from "./setup";
import { restore } from "./setup-actions";
import { nearDay, onAPage } from "./work";
import { WorkHead } from "./timer-parts";

export const OrgHead = () => <WorkHead title="Org chart and archive" />;

/** Who reports to whom, and what was moved out of the lists. */
export function OrgAndArchive({ people, archive, page }: { people: OrgPerson[]; archive: ArchivePage; page: number }) {
  return (
    <div className="split">
      <Panel title="Org chart">
        {people.length ? (
          <ul className="org">
            <Branch nodes={orgTree(people)} />
          </ul>
        ) : (
          <div className="empty">Nothing here yet.</div>
        )}
      </Panel>
      <Archive archive={archive} page={page} />
    </div>
  );
}

const Branch = ({ nodes }: { nodes: OrgNode[] }) =>
  nodes.map((node) => (
    <li key={node.id}>
      <Person name={node.name} detail={node.title ?? undefined} />
      {node.reports.length > 0 && (
        <ul>
          <Branch nodes={node.reports} />
        </ul>
      )}
    </li>
  ));

type Item = ArchivePage["items"][number];

function Archive({ archive, page }: { archive: ArchivePage; page: number }) {
  return (
    <Panel title="Archive" flush>
      <Table
        rows={archive.items}
        rowKey={(one) => one.id}
        href={(one) => `/${one.kind}-${one.code}`}
        empty="Nothing here yet."
        columns={[
          {
            head: "Item",
            cell: (one) => `${one.code} ${one.name}`,
          },
          {
            head: "Archived",
            cell: (one) => <span className="mono">{nearDay(one.archived_on, archive.today)}</span>,
          },
          { head: "", cell: (one) => one.may_restore && <Restore one={one} /> },
        ]}
      />
      <Pager
        page={page}
        size={onAPage}
        total={archive.found}
        address={(other) => (other === 1 ? "/work-org" : `/work-org?page=${other}`)}
      />
    </Panel>
  );
}

function Restore({ one }: { one: Item }) {
  const { project, task } = useTerms();
  const [saving, save] = useSaving();
  return (
    <Button
      small
      disabled={saving}
      onClick={() =>
        save(
          () => restore(one.kind, one.id),
          one.kind === "project" ? `Restored to active ${project.many}` : `${task.One} restored`,
        )
      }
    >
      Restore
    </Button>
  );
}
