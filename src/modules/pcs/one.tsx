import type { ReactNode } from "react";
import { Icon, type IconName } from "@/ui/icon";
import { Badge } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { backToAllPcs } from "./head";
import {
  clockMinutesOff,
  count,
  daysOffline,
  lastSeen,
  ownershipWords,
  stateOf,
  useWords,
  type Pc,
  type When,
} from "./pc";

/** One PC: how it is doing now. Its set-up, hardware and captures join it with the parts that record them. */
export function OnePc(props: {
  pc: Pc;
  stopsToday: number;
  when: When;
  /** The Super Admin's button for a PC without a seat. */
  requestSeats?: ReactNode;
}) {
  const { pc, stopsToday, when } = props;
  const [kind, words] = stateOf(pc, when);
  const status = <Badge kind={kind}>{words}</Badge>;
  const clockOff = clockMinutesOff(pc);
  const days = daysOffline(pc, when);
  const about = [
    pc.use && `${useWords[pc.use]} PC`,
    pc.ownership &&
      ownershipWords[pc.ownership] + (pc.ownership === "employee" ? " (BYOD: bring your own device)" : ""),
  ];
  const facts: [string, ReactNode, boolean?][] = [
    ["Status", status],
    ["Last seen", lastSeen(pc, when), true],
    ["Program", `${pc.programVersion} · protected service`, true],
    ["Clock", clock(pc, clockOff)],
    ["Tamper events", stopsToday ? <Badge kind="danger">{`${count(stopsToday, "stop")} today`}</Badge> : "None"],
  ];
  return (
    <>
      <PageHead
        back={backToAllPcs}
        over={pc.location && `${pc.location} › ${pc.area}`}
        title={
          <>
            {pc.number} ·{" "}
            <span className="mono" style={{ fontWeight: 600 }}>
              {pc.windowsName}
            </span>
          </>
        }
        description={about.filter(Boolean).join(" · ")}
        actions={status}
      />
      <div className="stack">
        {pc.seat === "waiting" && (
          <Banner icon="warning" action={props.requestSeats}>
            <b>Waiting for seat.</b> Installed beyond paid seats; this PC captures nothing until a seat is free.
          </Banner>
        )}
        {pc.seat === "unassigned" && (
          <Banner icon="warning">
            <b>Unassigned.</b> It captures only health and tamper events until you set its use, area and person.
          </Banner>
        )}
        {days > 0 && (
          <Banner icon="clock" info>
            Offline {count(days, "day")}.{pc.seat !== "waiting" && " Data will upload when it reconnects."}
          </Banner>
        )}
        {clockOff > 0 && <Banner icon="clock">Clock is {clockOff} minutes off. Times shown use server time.</Banner>}
        <div className="grid g3">
          <Panel title="Health">
            <dl className="kv">
              {facts.map(([name, value, mono]) => (
                <div key={name} style={{ display: "contents" }}>
                  <dt>{name}</dt>
                  <dd className={mono ? "mono" : undefined}>{value}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
      </div>
    </>
  );
}

type BannerProps = { icon: IconName; info?: boolean; action?: ReactNode; children: ReactNode };
const Banner = ({ icon, info, action, children }: BannerProps) => (
  <div className={info ? "ban info" : "ban"}>
    <Icon name={icon} />
    <span className="sp">{children}</span>
    {action}
  </div>
);

function clock(pc: Pc, minutesOff: number) {
  if (!pc.lastSeenAt) return "—";
  return minutesOff ? <Badge kind="warning">{`${minutesOff} min off`}</Badge> : <Badge kind="success">In sync</Badge>;
}
