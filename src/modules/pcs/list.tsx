"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { count } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { Chips } from "@/ui/chips";
import { Icon } from "@/ui/icon";
import { Badge, Tag } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import {
  clockMinutesOff,
  filters,
  lastSeen,
  ownershipWords,
  pcsOnAPage,
  stateOf,
  usedAs,
  type Filter,
  type Pc,
  type PcsPage,
  type When,
} from "./pc";

const address = (show: Filter, page = 1) =>
  `/mon-pcs${show === "all" && page === 1 ? "" : `?${new URLSearchParams({ show, page: `${page}` })}`}`;

type Props = { list: PcsPage; show: Filter; page: number; when: When; mayInstall: boolean };

/** A page of the PCs the person may see, with one panel for each location. */
export function PcList({ list, show, page, when, mayInstall }: Props) {
  const router = useRouter();
  const { area } = useTerms();
  const [filter, choose] = useOptimistic(show);
  const [, start] = useTransition();
  const { waiting } = list;
  if (!list.all)
    return (
      <EmptyState
        text={mayInstall ? "No PCs yet. Download the program and install it on a PC." : "No PCs to show yet."}
      />
    );

  return (
    <div className="stack">
      {waiting > 0 && (
        <div className="ban">
          <Icon name="warning" />
          <span className="sp">
            <b>{waiting === 1 ? "1 PC is waiting for a seat." : `${waiting} PCs are waiting for a seat.`}</b>{" "}
            {waiting === 1 ? "It captures" : "They capture"} nothing until a seat is free.
          </span>
        </div>
      )}
      <Chips
        label="Show"
        options={filters}
        chosen={filter}
        choose={(next) =>
          start(() => {
            choose(next);
            router.replace(address(next), { scroll: false });
          })
        }
      />
      {list.places.map(({ location, count: there, pcs }) => (
        <Panel key={location} title={`${location ?? "Unassigned"} · ${count(there, "PC")}`} flush>
          <Table
            rows={pcs}
            rowKey={(pc) => pc.number}
            href={(pc) => `/pc-${pc.number}`}
            empty="Nothing to show."
            columns={[
              { head: "PC", cell: (pc) => <span className="mono">{pc.number}</span> },
              { head: "Name", cell: (pc) => <span className="mono">{pc.windowsName}</span> },
              { head: area.One, cell: (pc) => pc.area ?? "—" },
              { head: "Use", cell: (pc) => (pc.use ? usedAs[pc.use] : "—") },
              { head: "Ownership", cell: ownership },
              { head: "Who", cell: who },
              {
                head: "Status",
                cell: (pc) => {
                  const [kind, words] = stateOf(pc, when);
                  return <Badge kind={kind}>{words}</Badge>;
                },
              },
              { head: "Last seen", cell: (pc) => <span className="mono">{lastSeen(pc, when)}</span> },
              {
                head: "Version",
                cell: (pc) => (
                  <>
                    <span className="mono">{pc.programVersion}</span>
                    {clockMinutesOff(pc) > 0 && (
                      <>
                        {" "}
                        <Badge kind="warning">{`Clock ${clockMinutesOff(pc)} min off`}</Badge>
                      </>
                    )}
                  </>
                ),
              },
            ]}
          />
        </Panel>
      ))}
      {(list.found > pcsOnAPage || page > 1) && (
        <div className="card">
          <Pager page={page} size={pcsOnAPage} total={list.found} address={(other) => address(show, other)} />
        </div>
      )}
      {!list.found && (
        <div className="card">
          <div className="empty">No PCs match this filter.</div>
        </div>
      )}
    </div>
  );
}

function ownership({ ownership }: Pc) {
  if (!ownership) return "—";
  return ownership === "employee" ? (
    <>
      {ownershipWords.employee} <Tag>BYOD</Tag>
    </>
  ) : (
    ownershipWords.company
  );
}

function who(pc: Pc) {
  if (pc.seat === "unassigned") return <Badge kind="warning">Unassigned</Badge>;
  if (pc.use === "shared") return <span className="subtle">Credited to the PC</span>;
  if (pc.use === "multi_user")
    return (
      <>
        {pc.accountCount ? count(pc.accountCount, "account") : "—"}
        {pc.unmatched > 0 && (
          <>
            {" · "}
            <Badge kind="warning">Not matched</Badge>
          </>
        )}
      </>
    );
  return pc.person ?? "—";
}
