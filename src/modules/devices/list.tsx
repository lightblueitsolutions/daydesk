"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { count } from "@/lib/formats";
import { waitingWords, type Subscription } from "@/modules/subscription/plan";
import { RequestSeats } from "@/modules/subscription/request-seats";
import { useTerms } from "@/modules/words/context";
import { Chips } from "@/ui/chips";
import { Icon } from "@/ui/icon";
import { Badge, Tag } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import { Moment } from "@/ui/lines";
import { Table } from "@/ui/table";
import {
  clockMinutesOff,
  filters,
  lastSeen,
  ownershipWords,
  devicesOnAPage,
  stateOf,
  usedAs,
  type Filter,
  type Device,
  type DevicesPage,
  type When,
} from "./device";
import { DownloadInstaller } from "./download";

const address = (show: Filter, page = 1) =>
  `/mon-all-devices${show === "all" && page === 1 ? "" : `?${new URLSearchParams({ show, page: `${page}` })}`}`;

type Props = {
  list: DevicesPage;
  show: Filter;
  page: number;
  when: When;
  /** The company's name, for someone who may download the program. */
  installer?: string;
  /** The Super Admin's. Everyone else has to ask them for seats. */
  subscription?: Subscription | null;
};

/** A page of the devices the person may see, with one panel for each location. */
export function DeviceList({ list, show, page, when, installer, subscription }: Props) {
  const router = useRouter();
  const { area } = useTerms();
  const [filter, choose] = useOptimistic(show);
  const [, start] = useTransition();
  const { waiting } = list;
  if (!list.all)
    return (
      <EmptyState
        text={
          installer ? "No devices yet. Download the program and install it on a device." : "No devices to show yet."
        }
      >
        {installer && <DownloadInstaller company={installer} />}
      </EmptyState>
    );

  const [howMany, what] = waitingWords(waiting);
  return (
    <div className="stack">
      {waiting > 0 && (
        <div className="ban">
          <Icon name="warning" />
          <span className="sp">
            <b>{howMany}</b> {what} {!subscription && "Ask your Super Admin to request more seats."}
          </span>
          {subscription && <RequestSeats inBanner subscription={subscription} />}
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
      {list.places.map(({ location, count: there, devices }) => (
        <Panel key={location} title={`${location ?? "Unassigned"} · ${count(there, "device")}`} flush>
          <Table
            rows={devices}
            rowKey={(device) => device.number}
            href={(device) => `/device-${device.number}`}
            empty="Nothing to show."
            columns={[
              { head: "Device", cell: (device) => <span className="mono">{device.number}</span> },
              {
                head: "Name",
                cell: (device) => <span className="mono">{device.windowsName}</span>,
              },
              { head: area.One, cell: (device) => device.area ?? "—" },
              { head: "Used by", cell: (device) => (device.use ? usedAs[device.use] : "—") },
              { head: "Ownership", cell: ownership },
              { head: "Who", cell: who },
              {
                head: "Status",
                cell: (device) => {
                  const [kind, words] = stateOf(device, when);
                  return <Badge kind={kind}>{words}</Badge>;
                },
              },
              {
                head: "Last seen",
                cell: (device) => <Moment words={lastSeen(device, when).replace(/ (\S+)$/, ", $1")} />,
              },
              {
                head: "Version",
                cell: (device) => (
                  <>
                    <span className="mono">{device.programVersion}</span>
                    {clockMinutesOff(device) > 0 && (
                      <>
                        {" "}
                        <Badge kind="warning">{`Clock ${clockMinutesOff(device)} min off`}</Badge>
                      </>
                    )}
                  </>
                ),
              },
            ]}
          />
        </Panel>
      ))}
      {(list.found > devicesOnAPage || page > 1) && (
        <div className="card">
          <Pager page={page} size={devicesOnAPage} total={list.found} address={(other) => address(show, other)} />
        </div>
      )}
      {!list.found && (
        <div className="card">
          <div className="empty">No devices match this filter.</div>
        </div>
      )}
    </div>
  );
}

function ownership({ ownership }: Device) {
  if (!ownership) return "—";
  return ownership === "employee" ? (
    <>
      {ownershipWords.employee} <Tag>BYOD</Tag>
    </>
  ) : (
    ownershipWords.company
  );
}

function who(device: Device) {
  if (device.seat === "unassigned") return <Badge kind="warning">Unassigned</Badge>;
  if (device.use === "shared") return <span className="subtle">Credited to the device</span>;
  if (device.use === "multi_user")
    return (
      <>
        {device.accountCount ? count(device.accountCount, "account") : "—"}
        {device.unmatched > 0 && (
          <>
            {" · "}
            <Badge kind="warning">Not matched</Badge>
          </>
        )}
      </>
    );
  return device.person ?? "—";
}
