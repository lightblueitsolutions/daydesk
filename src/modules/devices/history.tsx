import Link from "next/link";
import { momentOf } from "@/lib/dates";
import { duration, span } from "@/lib/formats";
import { Moment } from "@/ui/lines";
import { Badge } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Table, type Column } from "@/ui/table";
import { shortName, type DeviceHistory, type DevicePage, type When } from "./device";

type Spell = DeviceHistory["people"][number];

/** Who had a device and from when to when, also under the numbers that it had before. */
export function History({ device, history, when }: { device: DevicePage; history: DeviceHistory; when: When }) {
  const { joins, people, counted_from: countedFrom } = history;
  const moment = (at: string) => momentOf(at, when.timeZone);
  const dated = (at: string | null) => (at ? <Moment words={moment(at)} /> : "—");
  const minutes = ({ from, to }: Spell) => (Date.parse(to ?? when.now) - Date.parse(from)) / 60_000;
  const before = joins.filter((join) => join.device !== device.number);
  const isPartly = countedFrom && people.some(({ from }) => Date.parse(from) < Date.parse(countedFrom) - 86_400_000);
  return (
    <>
      <Panel
        title="Who used this device"
        flush
        actions={history.more && <span className="small muted">The newest {people.length}</span>}
      >
        <Table
          rows={people}
          rowKey={({ id }) => `${id}`}
          empty="Nobody yet, or nobody whom you see."
          columns={[
            {
              head: "Person",
              cell: ({ person, number }) =>
                number ? <Link href={`/person-${number}`}>{person}</Link> : (person ?? "Nobody in particular"),
            },
            { head: "How", cell: (spell) => howWords(spell, device), wrap: true },
            ...(before.length || people.some(({ device: number }) => number !== device.number)
              ? [
                  {
                    head: "Device",
                    cell: ({ device: number }) =>
                      number ? <span className="mono">{number}</span> : "An earlier number",
                  } satisfies Column<Spell>,
                ]
              : []),
            { head: "From", cell: ({ from }) => dated(from) },
            { head: "To", cell: ({ to }) => (to ? dated(to) : <Badge kind="success">Until now</Badge>) },
            { head: "Duration", number: true, cell: (spell) => span(minutes(spell)) },
            { head: "Active time", number: true, cell: ({ active }) => (active ? duration(active) : "—") },
            { head: "Last active", cell: ({ last }) => dated(last) },
          ]}
        />
        <p className="note" style={{ padding: "8px 12px" }}>
          DayDesk knows who had this device since {moment(history.since)}. Who used it before was never recorded.
          {isPartly && countedFrom && ` Active time is counted from ${moment(countedFrom)}.`}
        </p>
      </Panel>
      {before.length > 0 && (
        <Panel title="This device joined before" flush>
          <Table
            rows={before}
            rowKey={(join) => join.device}
            href={(join) => `/device-${join.device}`}
            empty=""
            columns={[
              { head: "Device", cell: (join) => <span className="mono">{join.device}</span> },
              { head: "Name", cell: ({ name }) => <span className="mono">{name}</span> },
              { head: "Joined", cell: (join) => dated(join.joined_at) },
              { head: "Ended", cell: (join) => (join.removed_at ? dated(join.removed_at) : "Goes on") },
              { head: "Last seen", cell: (join) => dated(join.last_seen_at) },
            ]}
          />
        </Panel>
      )}
    </>
  );
}

function howWords({ kind, account }: Spell, device: DevicePage) {
  if (kind === "person") return "One-person device";
  if (kind === "shared") return "Shared device, credited to the device";
  return (
    <>
      Windows account <span className="mono">{account && shortName(account, device.accounts)}</span>
    </>
  );
}
