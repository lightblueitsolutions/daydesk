"use client";

import { Badge } from "@/ui/marks";
import { PageHead } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import { LogList, deviceColumn, personColumn, SwitchedOff, whenColumn, type Reader } from "./list";
import { locationPage, type Log, type Snapshot } from "./logs";

export const LocationHead = () => (
  <PageHead
    title="Location snapshots" // words-ok: the name of a page
    description="From the network, not GPS. At first activity and every 4 hours until midnight. A company switch, off by default."
  />
);

/** About where each device was. What was noted while the switch was on stays. */
export function Snapshots(props: { log: Log<Snapshot>; isOn: boolean; page: number; reader: Reader }) {
  const { log, reader } = props;
  return (
    <div className="stack">
      {!props.isOn && (
        <SwitchedOff
          icon="pin"
          // words-ok: the name of a page
          text="Location snapshots are switched off for the company."
          opensCompany={reader.opens.company}
        />
      )}
      {log.found > 0 ? (
        <LogList
          title="Snapshots"
          log={log}
          page={props.page}
          address={locationPage}
          columns={[
            whenColumn(reader.today),
            personColumn(),
            deviceColumn(reader),
            {
              head: "Place",
              cell: ({ place }) => (place ? `${place} (network)` : <Badge kind="offline">Unknown</Badge>),
            },
          ]}
        />
      ) : (
        props.isOn && <EmptyState text="Nothing here yet." />
      )}
    </div>
  );
}
