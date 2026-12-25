"use client";

import Link from "next/link";
import { whenWords } from "@/modules/recordings/clips";
import { ButtonLink } from "@/ui/button";
import { Icon, type IconName } from "@/ui/icon";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Table, type Column } from "@/ui/table";
import { logsOnAPage, mostLogs, type Log } from "./logs";

export type Reader = {
  /** Today where the reader is. */
  today: string;
  /** Whether the reader may open the page of a device, and Company Defaults. */
  opens: { devices: boolean; company: boolean };
};

/** One log in its panel, 50 entries at a time. */
export function LogList<Row extends { id: string }>(props: {
  title: string;
  log: Log<Row>;
  columns: Column<Row>[];
  page: number;
  address: string;
  /** What is said when nothing is in it. */
  empty?: string;
  /** What is said when there is more than the page can show. */
  cut?: string;
}) {
  const { log, page, address } = props;
  return (
    <Panel
      title={props.title}
      flush
      actions={
        log.more && <span className="small muted">{props.cut ?? `The newest ${mostLogs.toLocaleString("en-IN")}`}</span>
      }
    >
      <Table
        rows={log.rows}
        rowKey={({ id }) => id}
        empty={props.empty ?? "Nothing to show."}
        columns={props.columns}
      />
      <Pager
        page={page}
        size={logsOnAPage}
        total={log.found}
        address={(other) => `${address}${address.includes("?") ? "&" : "?"}page=${other}`}
      />
    </Panel>
  );
}

export const whenColumn = <Row extends { at: string; time_zone: string }>(today: string): Column<Row> => ({
  head: "When",
  cell: (entry) => <span className="mono">{whenWords(entry, today)}</span>,
});
export const personColumn = <Row extends { person: string | null }>(): Column<Row> => ({
  head: "Person",
  cell: ({ person }) => person ?? "—",
});
export const deviceColumn = <Row extends { device: string }>({ opens }: Reader): Column<Row> => ({
  head: "Device",
  cell: ({ device }) =>
    opens.devices ? (
      <Link className="mono" href={`/device-${device}`}>
        {device}
      </Link>
    ) : (
      <span className="mono">{device}</span>
    ),
});

/** Says that the company has this switched off, and leads to the switch. */
export const SwitchedOff = (props: { icon: IconName; text: string; opensCompany: boolean }) => (
  <div className="card">
    <div className="empty">
      <Icon name={props.icon} size={20} />
      <p style={{ margin: "8px 0" }}>{props.text}</p>
      {props.opensCompany && (
        <ButtonLink small href="/set-company">
          Open company settings
        </ButtonLink>
      )}
    </div>
  </div>
);
