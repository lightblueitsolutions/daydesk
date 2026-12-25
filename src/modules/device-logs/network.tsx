"use client";

import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useTransition, type ReactNode } from "react";
import { momentOf } from "@/lib/dates";
import { count, lasted } from "@/lib/formats";
import type { Period } from "@/modules/activity/period";
import { PeriodPicker } from "@/modules/activity/period-picker";
import { kindOfDevice, kindOfUse } from "@/modules/devices/device";
import { useTerms } from "@/modules/words/context";
import { ButtonLink } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { Figures } from "@/ui/figures";
import { Moment, TwoLines } from "@/ui/lines";
import { Badge } from "@/ui/marks";
import { PageHead } from "@/ui/page";
import type { Column } from "@/ui/table";
import { LogList, deviceColumn, type Reader } from "./list";
import {
  connectionLength,
  connectionWords,
  networkAddress,
  networkFilters,
  type Connection,
  type Network,
  type NetworkAsked,
  type NetworkToday,
} from "./logs";

const REFRESH_EVERY = 60_000;

export const NetworkHead = ({ asked, today }: { asked: NetworkAsked; today: string }) => (
  <PageHead
    title="Network"
    description="Each network connection (Wi-Fi or cable, name, start, end) and each internet drop, per device."
    actions={
      <PeriodPicker
        period={asked.period}
        today={today}
        address={(period: Period) => networkAddress({ ...asked, period })}
      />
    }
  />
);

const twoLines = (first: ReactNode, second?: ReactNode) => <TwoLines first={first} second={second} />;

/** What it was, who had the device, from when to when and for how long. `clock` writes a moment down, always with its date. */
export const connectionColumns = (clock: (moment: string, row: Connection) => string): Column<Connection>[] => [
  {
    head: "Connection",
    cell: ({ kind, name }) =>
      kind === "drop"
        ? twoLines(<Badge kind="warning">{connectionWords[kind]}</Badge>)
        : twoLines(connectionWords[kind], name),
  },
  {
    head: "Used by",
    cell: ({ person, use }) => twoLines(person ?? "—", use && `${kindOfUse[use]} device`),
    wrap: true,
  },
  { head: "Start", cell: (row) => <Moment words={clock(row.at, row)} /> },
  {
    head: "End",
    cell: (row) => {
      if (row.to) return <Moment words={clock(row.to, row)} />;
      if (row.state === "on") return <Badge kind="success">Connected now</Badge>;
      return twoLines(
        "Not known",
        row.state === "offline" && row.until ? (
          <>
            Device last seen
            <br />
            {clock(row.until, row)}
          </>
        ) : (
          "The device didn't report it"
        ),
      );
    },
  },
  {
    head: "Duration",
    number: true,
    cell: (row) =>
      twoLines(connectionLength(row) ?? "—", { on: "so far", offline: "at least", ended: "", lost: "" }[row.state]),
  },
];

/** Every connection and drop that is kept, newest first, or those of a period, of one kind or of one device. */
export function Connections(props: { log: Network; asked: NetworkAsked; page: number; reader: Reader }) {
  const { log, asked, page, reader } = props;
  const { location } = useTerms();
  const router = useRouter();
  const [show, choose] = useOptimistic(asked.show);
  const [, start] = useTransition();
  // What is on now changes while someone looks at it.
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && router.refresh(), REFRESH_EVERY);
    return () => clearInterval(timer);
  }, [router]);

  const plain = asked.show === "all" && asked.period.key === "all" && !asked.device;
  const found = `${log.found.toLocaleString("en-IN")}${log.more ? "+" : ""} ${log.found === 1 ? "entry" : "entries"}`;
  return (
    <div className="stack">
      <Today today={log.today} device={asked.device} />
      <div className="row">
        <Chips
          label="Show"
          options={networkFilters}
          chosen={show}
          choose={(next) =>
            start(() => {
              choose(next);
              router.replace(networkAddress({ ...asked, show: next }), { scroll: false });
            })
          }
        />
        {asked.device && (
          <ButtonLink small icon="close" href={networkAddress({ ...asked, device: undefined })}>
            Only {asked.device}
          </ButtonLink>
        )}
      </div>
      <LogList
        title={`Connections · ${found}`}
        log={log}
        page={page}
        address={networkAddress(asked)}
        cut="The newest 10,000"
        empty={plain ? "Nothing here yet." : "No connections match this filter."}
        columns={[
          {
            ...deviceColumn<Connection>(reader),
            cell: (row) => twoLines(deviceColumn(reader).cell(row), row.device_name),
          },
          { head: "Type of device", cell: (row) => twoLines(...kindOfDevice(row)), wrap: true },
          { head: location.One, cell: (row) => twoLines(row.location, row.area) },
          ...connectionColumns((moment, { time_zone }) => momentOf(moment, time_zone)),
        ]}
      />
    </div>
  );
}

function Today({ today, device }: { today: NetworkToday; device?: string }) {
  const on = today.cable + today.wifi;
  return (
    <Figures
      figures={[
        {
          label: "Connected now",
          mark: on ? "success" : "offline",
          value: device ? (on ? "Yes" : "No") : on,
          note: on
            ? `${today.cable} on cable · ${today.wifi} on Wi-Fi`
            : device
              ? "Offline, or not reported"
              : "No device is on",
        },
        {
          label: "Internet drops today",
          mark: today.drops ? "warning" : "success",
          value: today.drops,
          note: today.drops ? `On ${count(today.drop_devices, "device")}` : "None so far",
        },
        {
          label: "Without internet today",
          icon: "clock",
          value: today.drops ? lasted(today.drop_seconds) : "0m",
          note: device || today.drop_devices < 2 ? "All drops together" : "All Devices together",
        },
        {
          label: "Networks used today",
          icon: "globe",
          value: today.networks,
          note: "Different Wi-Fi and cable names",
        },
      ]}
    />
  );
}
