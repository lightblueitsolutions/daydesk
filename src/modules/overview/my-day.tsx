import { duration } from "@/lib/formats";
import { clockIn, dayLabel } from "@/modules/activity/day";
import { PageHead, Panel } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import type { MyDay as Days, MyFigures } from "./overview";

export const MyDayHead = ({ over }: { over?: string }) => (
  <PageHead
    over={over}
    title="My Day"
    description={over && "A short summary of your own day. Today and the last 7 days."}
  />
);

/** Nothing when My Day isn't for the reader. */
export function MyDay({ days }: { days: Days | null }) {
  if (!days)
    return (
      <>
        <MyDayHead />
        <div className="card">
          <div className="empty">My Day is shown only to people in Interactive mode.</div>
        </div>
      </>
    );
  const { today, week, date, time_zone: timeZone } = days;
  const time = (moment: string | null | undefined) => (moment ? clockIn(moment, timeZone) : "—");
  const long = (minutes: number | null | undefined) => (typeof minutes === "number" ? duration(minutes) : "—");
  const mono = (moment: string | null | undefined) =>
    moment ? <span className="mono">{clockIn(moment, timeZone)}</span> : "—";
  const tiles = (of: MyFigures) => [
    ["First start", time(of.first_at)],
    ["Last activity", time(of.last_at)],
    ["Worked", long(of.worked)],
    ["Idle", long(of.idle)],
    ["Break", long(of.break)],
    ["Productive hours", long(of.productive)],
  ];
  return (
    <>
      <MyDayHead over="Interactive mode" />
      <div className="stack">
        {today ? (
          <div className="kpis" style={{ gridTemplateColumns: "repeat(3,minmax(0,1fr))" }}>
            {tiles(today).map(([label, value], place) => (
              <div className="kpi" key={label} style={place > 2 ? { borderTop: "1px solid var(--line)" } : undefined}>
                <div className="label">{label}</div>
                <div className="metric">{value}</div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState text="No activity today yet." />
        )}
        <Panel title="Last 7 days" flush>
          <Table
            rows={week}
            rowKey={({ day }) => day}
            empty="Nothing to show."
            columns={[
              { head: "Day", cell: ({ day }) => dayLabel(day, date) },
              { head: "First start", cell: ({ figures }) => mono(figures?.first_at) },
              { head: "Last", cell: ({ figures }) => mono(figures?.last_at) },
              { head: "Worked", number: true, cell: ({ figures }) => long(figures?.worked) },
              { head: "Idle", number: true, cell: ({ figures }) => long(figures?.idle) },
              { head: "Break", number: true, cell: ({ figures }) => long(figures?.break) },
              { head: "Productive", number: true, cell: ({ figures }) => long(figures?.productive) },
            ]}
          />
        </Panel>
        <p className="note">
          My Day never shows screenshots, app lists, websites, typing speed or anything about live view.
        </p>
      </div>
    </>
  );
}
