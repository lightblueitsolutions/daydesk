"use client";

import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useTransition, type ReactNode } from "react";
import { momentOf } from "@/lib/dates";
import { count, lasted } from "@/lib/formats";
import type { Period } from "@/modules/activity/period";
import { PeriodPicker } from "@/modules/activity/period-picker";
import { kindOfPc, usedAs } from "@/modules/pcs/pc";
import { useTerms } from "@/modules/words/context";
import { ButtonLink } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { Figures } from "@/ui/figures";
import { Moment, TwoLines } from "@/ui/lines";
import { Badge } from "@/ui/marks";
import { PageHead } from "@/ui/page";
import type { Column } from "@/ui/table";
import { LogList, pcColumn, type Reader } from "./list";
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
    description="Each network connection (Wi-Fi or cable, name, start, end) and each internet drop, per PC."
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

/** What it was, who had the PC, from when to when and for how long. `clock` writes a moment down, always with its date. */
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
    cell: ({ person, use }) => twoLines(person ?? "—", use && `${usedAs[use]} PC`),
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
            PC last seen
            <br />
            {clock(row.until, row)}
          </>
        ) : (
          "The PC didn't report it"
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

/** Every connection and drop that is kept, newest first, or those of a period, of one kind or of one PC. */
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

  const plain = asked.show === "all" && asked.period.key === "all" && !asked.pc;
  const found = `${log.found.toLocaleString("en-IN")}${log.more ? "+" : ""} ${log.found === 1 ? "entry" : "entries"}`;
  return (
    <div className="stack">
      <Today today={log.today} pc={asked.pc} />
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
        {asked.pc && (
          <ButtonLink small icon="close" href={networkAddress({ ...asked, pc: undefined })}>
            Only {asked.pc}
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
          { ...pcColumn<Connection>(reader), cell: (row) => twoLines(pcColumn(reader).cell(row), row.pc_name) },
          { head: "Type of PC", cell: (row) => twoLines(...kindOfPc(row)), wrap: true },
          { head: location.One, cell: (row) => twoLines(row.location, row.area) },
          ...connectionColumns((moment, { time_zone }) => momentOf(moment, time_zone)),
        ]}
      />
    </div>
  );
}

function Today({ today, pc }: { today: NetworkToday; pc?: string }) {
  const on = today.cable + today.wifi;
  return (
    <Figures
      figures={[
        {
          label: "Connected now",
          mark: on ? "success" : "offline",
          value: pc ? (on ? "Yes" : "No") : on,
          note: on
            ? `${today.cable} on cable · ${today.wifi} on Wi-Fi`
            : pc
              ? "Offline, or not reported"
              : "No PC is on",
        },
        {
          label: "Internet drops today",
          mark: today.drops ? "warning" : "success",
          value: today.drops,
          note: today.drops ? `On ${count(today.drop_pcs, "PC")}` : "None so far",
        },
        {
          label: "Without internet today",
          icon: "clock",
          value: today.drops ? lasted(today.drop_seconds) : "0m",
          note: pc || today.drop_pcs < 2 ? "All drops together" : "All PCs together",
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
