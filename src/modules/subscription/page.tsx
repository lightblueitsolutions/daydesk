import { count, shortDay } from "@/lib/formats";
import { shortMomentOf } from "@/lib/dates";
import { Figures, type Figure } from "@/ui/figures";
import { Icon } from "@/ui/icon";
import { Badge, type Mark } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import { Table, type Column } from "@/ui/table";
import { price, seatsTaken, waitingWords, type SeatRequest, type Subscription } from "./plan";
import { RequestSeats } from "./request-seats";

const plans = {
  both: ["Both", "Monitoring + Work"],
  monitoring: ["Monitoring", "Without Work"],
  work: ["Work", "Without Monitoring"],
} as const;

const states: Record<SeatRequest["state"], [Mark, string]> = {
  waiting: ["warning", "Waiting for DayDesk"],
  approved: ["success", "Approved"],
  declined: ["offline", "Declined"],
};

const locks = [
  ["Day 1–7", "Grace with reminders", 30],
  ["Day 8", "Dashboard locks", 10],
] as const;
const captureStops = [
  ["Day 8–22", "Capture continues", 50],
  ["Day 23", "Capture stops", 10],
] as const;

export const SubscriptionHead = ({ subscription }: { subscription?: Subscription | null }) => (
  <PageHead
    title="Subscription"
    description="Invoices are made outside DayDesk, monthly in advance, due in 7 days. Bank transfer; no payment gateway."
    actions={subscription && <RequestSeats subscription={subscription} />}
  />
);

/** `now` is the moment the page was made, for the reader's time zone. */
export function SubscriptionPage(props: { subscription: Subscription | null; now: string; timeZone: string }) {
  const { subscription, now, timeZone } = props;
  return (
    <>
      <SubscriptionHead subscription={subscription} />
      {subscription ? (
        <div className="stack">
          {subscription.devices_waiting > 0 && <Waiting devices={subscription.devices_waiting} />}
          <Figures figures={figuresOf(subscription, new Date(now))} />
          <Panel title="Seat requests" flush>
            <Table
              rows={subscription.requests}
              rowKey={(request) => request.number}
              empty="Nothing to show."
              columns={[
                { head: "Request", cell: (request) => <span className="mono">{request.number}</span> },
                {
                  head: "When",
                  cell: (request) => <span className="mono">{shortMomentOf(request.at, timeZone, new Date(now))}</span>,
                },
                { head: "By", cell: (request) => request.by },
                ...deviceSeats(subscription),
                { head: "Work seats", cell: (request) => request.work_seats, number: true },
                {
                  head: "Status",
                  cell: (request) => {
                    const [kind, words] = states[request.state];
                    return <Badge kind={kind}>{words}</Badge>;
                  },
                },
              ]}
            />
          </Panel>
          <Panel title="If an invoice is unpaid">
            <div className="hbars">
              {[...locks, ...(subscription.plan === "work" ? [] : captureStops)].map(([days, what, width]) => (
                <div className="hrow" key={days}>
                  <span className="mono">{days}</span>
                  <div className="bar">
                    <span style={{ width: `${width * 2}%`, background: "var(--chart-3)" }} />
                  </div>
                  <span className="small">{what}</span>
                </div>
              ))}
            </div>
            <p className="note" style={{ marginTop: 8 }}>
              Paying unlocks at once.
            </p>
          </Panel>
        </div>
      ) : (
        <EmptyState text="Nothing here yet." />
      )}
    </>
  );
}

/** What was asked for. The kinds of device seats say nothing to a company without Monitoring. */
const deviceSeats = ({ plan }: Subscription): Column<SeatRequest>[] =>
  plan === "work"
    ? [{ head: "Device seats", cell: ({ device_seats, shared_seats }) => device_seats + shared_seats, number: true }]
    : [
        { head: "Monitored device seats", cell: ({ device_seats }) => device_seats, number: true },
        { head: "Shared device seats", cell: ({ shared_seats }) => shared_seats, number: true },
      ];

function Waiting({ devices }: { devices: number }) {
  const [howMany, what] = waitingWords(devices);
  return (
    <div className="ban">
      <Icon name="warning" />
      <span className="sp">
        <b>{howMany}</b> {what}
      </span>
    </div>
  );
}

function figuresOf(subscription: Subscription, now: Date): Figure[] {
  const { plan, device_seats, shared_seats, work_seats, paid_until, discount_percent } = subscription;
  const seats = (paid: number, each: number, one: string) =>
    `${price(each, subscription)} per ${one} · ${paid ? `${price(paid * each, subscription)} a month` : "none in your plan"}`;
  const taken = seatsTaken(subscription);
  const devices: Figure[] =
    plan === "work"
      ? [{ label: "Device seats", icon: "screen", value: `${subscription.devices_used}/0`, note: "Not in your plan" }]
      : [
          {
            label: "Monitored device seats",
            icon: "screen",
            value: `${taken.monitored}/${device_seats}`,
            note: seats(device_seats, subscription.device_price, "device"),
          },
          {
            label: "Shared device seats",
            icon: "screen",
            value: `${taken.shared}/${shared_seats}`,
            note: [
              seats(shared_seats, subscription.shared_price, "device"),
              taken.moved > 0 && `${count(taken.moved, "shared device")} on monitored device seats`,
            ]
              .filter(Boolean)
              .join(" · "),
          },
        ];
  return [
    { label: "Plan", icon: "receipt", value: plans[plan][0], note: plans[plan][1] },
    ...devices,
    {
      label: "Work seats",
      icon: "users",
      value: `${subscription.work_used}/${work_seats}`,
      note: plan === "monitoring" ? "Not in your plan" : seats(work_seats, subscription.work_price, "user"),
    },
    {
      label: "Monthly total",
      mark: subscription.overdue ? "warning" : "success",
      value: price(subscription.monthly_total, subscription),
      note: [
        discount_percent > 0 && `after ${discount_percent}% off`,
        subscription.currency === "INR" ? "excluding GST" : "excluding tax",
        paid_until && `paid to ${shortDay(paid_until, now)}`,
      ]
        .filter(Boolean)
        .join(" · "),
    },
  ];
}
