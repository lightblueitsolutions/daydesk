"use client";

import { clockIn, dateIn } from "@/modules/activity/day";
import { whenWords } from "@/modules/recordings/clips";
import { Badge } from "@/ui/marks";
import { PageHead } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import type { Column } from "@/ui/table";
import { LogList, pcColumn, type Reader } from "./list";
import { connectionName, connectionWords, networkPage, type Connection, type Log } from "./logs";

export const NetworkHead = () => (
  <PageHead
    title="Network"
    description="Each network connection (Wi-Fi or cable, name, start, end) and each internet drop, per PC."
  />
);

type Shown = Pick<Connection, "id" | "kind" | "name" | "at" | "to">;
/** Start, type, name and end. `clock` writes a moment down. */
export const connectionColumns = <Row extends Shown>(clock: (moment: string, row: Row) => string): Column<Row>[] => [
  { head: "Start", cell: (row) => <span className="mono">{clock(row.at, row)}</span> },
  {
    head: "Type",
    cell: ({ kind }) =>
      kind === "drop" ? <Badge kind="warning">{connectionWords[kind]}</Badge> : connectionWords[kind],
  },
  { head: "Name", cell: connectionName },
  { head: "End", cell: (row) => <span className="mono">{row.to ? clock(row.to, row) : "—"}</span> },
];

/** Every connection and drop of today, PC by PC. */
export function Connections(props: { log: Log<Connection>; page: number; reader: Reader }) {
  const { log, reader } = props;
  if (!log.found) return <EmptyState text="Nothing here yet." />;
  // A connection can have begun on another day.
  const clock = (at: string, { time_zone }: Connection) =>
    dateIn(time_zone, new Date(at)) === reader.today
      ? clockIn(at, time_zone)
      : whenWords({ at, time_zone }, reader.today);
  return (
    <LogList
      title="Today"
      log={log}
      page={props.page}
      address={networkPage}
      cut="The first 10,000"
      columns={[pcColumn(reader), ...connectionColumns<Connection>(clock)]}
    />
  );
}
