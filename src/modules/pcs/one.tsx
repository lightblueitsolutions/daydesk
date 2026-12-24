"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { count } from "@/lib/formats";
import { shotsWords } from "@/modules/capture/capture";
import { momentOf } from "@/lib/dates";
import { networkAddress, recentWords, type PcLogs } from "@/modules/pc-logs/logs";
import { connectionColumns } from "@/modules/pc-logs/network";
import { useTerms } from "@/modules/words/context";
import type { Words } from "@/modules/words/words";
import { ButtonLink } from "@/ui/button";
import { Icon, type IconName } from "@/ui/icon";
import { Badge, Tag } from "@/ui/marks";
import { Facts, PageHead, Panel } from "@/ui/page";
import { Table } from "@/ui/table";
import {
  backToAllPcs,
  clockMinutesOff,
  daysOffline,
  deviceWords,
  hardwareWords,
  isOnline,
  lastSeen,
  modeWords,
  momentWords,
  noticeInAccount,
  noticeOf,
  ownershipWords,
  shortName,
  stateOf,
  storeWords,
  usedAs,
  type Choices,
  type PcHistory,
  type PcPage,
  type When,
} from "./pc";
import { History } from "./history";
import { CancelKeyButton, MatchButton, SamePcButton, SetUpButton, SetUpNowButton } from "./set-up";

type Props = {
  pc: PcPage;
  when: When;
  /** For those who may edit the set-up. */
  choices?: Choices | null;
  /** The Super Admin's button for a PC without a seat. */
  requestSeats?: ReactNode;
  logs: PcLogs;
  history: PcHistory;
};

/** One PC: its set-up, how it is doing now, its hardware and its Windows accounts. */
export function OnePc({ pc, when, choices, requestSeats, logs, history }: Props) {
  const terms = useTerms();
  const [kind, words] = pc.removedAt
    ? (["offline", pc.keyCancelled ? "Key cancelled" : pc.installedAgain ? "Installed again" : "Removed"] as const)
    : stateOf(pc, when);
  const status = <Badge kind={kind}>{words}</Badge>;
  const clockOff = clockMinutesOff(pc);
  const days = daysOffline(pc, when);
  const about = [
    pc.use && `${usedAs[pc.use]} PC`,
    pc.ownership &&
      ownershipWords[pc.ownership] + (pc.ownership === "employee" ? " (BYOD: bring your own device)" : ""),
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
        actions={
          <>
            {status}
            {choices && !pc.removedAt && <CancelKeyButton pc={pc} />}
            {choices && !pc.removedAt && <SetUpButton pc={pc} choices={choices} />}
          </>
        }
      />
      <div className="stack">
        {pc.seat === "waiting" && (
          <Banner icon="warning" action={requestSeats}>
            <b>Waiting for seat.</b> Installed beyond paid seats; this PC captures nothing until a seat is free.
          </Banner>
        )}
        {pc.removedAt && pc.keyCancelled && (
          <Banner icon="shield" info>
            <b>The key of this PC was cancelled</b> on {momentWords(pc.removedAt, when, true)}. Once it is online, it
            stops recording, and DayDesk can be uninstalled there without a code. What it sent before stays.
          </Banner>
        )}
        {pc.removedAt && !pc.keyCancelled && (
          <Banner icon="shield" info>
            {pc.installedAgain ? (
              <>
                <b>DayDesk was installed on this PC again</b> on {momentWords(pc.removedAt, when, true)}. What it
                recorded before stays here.
              </>
            ) : (
              <>
                <b>DayDesk was removed from this PC</b> on {momentWords(pc.removedAt, when, true)}, with approval. What
                it recorded stays.
              </>
            )}
          </Banner>
        )}
        {pc.isNow && (
          <Banner
            icon="screen"
            info
            action={<ButtonLink small href={`/pc-${pc.isNow}`}>{`Open ${pc.isNow}`}</ButtonLink>}
          >
            <b>The same PC is {pc.isNow} now.</b> Its page shows everyone who had it.
          </Banner>
        )}
        {pc.maybe && (
          <Banner icon="screen" action={<SamePcButton pc={pc} earlier={pc.maybe} />}>
            <b>This may be {pc.maybe} again.</b> Some of its serial numbers are the same, but not enough to be sure.
          </Banner>
        )}
        {pc.seat === "unassigned" && !pc.removedAt && (
          <Banner icon="warning" action={choices && <SetUpNowButton />}>
            <b>Unassigned.</b> It captures only health and tamper events until you set its use, {terms.area.one} and
            person.
          </Banner>
        )}
        {pc.personMonitored === false && (
          <Banner icon="warning">
            <b>{pc.person} is not monitored.</b> This PC records for nobody until that changes.
          </Banner>
        )}
        {days > 0 && !pc.removedAt && (
          <Banner icon="clock" info>
            Offline {count(days, "day")}.{pc.seat !== "waiting" && " Data will upload when it reconnects."}
          </Banner>
        )}
        {clockOff > 0 && <Banner icon="clock">Clock is {clockOff} minutes off. Times shown use server time.</Banner>}
        {pc.doing === "not_in_account" && isOnline(pc, when) && (
          <Banner icon="eye-off" info>
            Not in work account. Like offline: other Windows accounts on this employee-owned PC are never captured,
            listed or named.
          </Banner>
        )}
        <div className="grid g3">
          <Panel title="Set-up">
            <Facts facts={setUp(pc, when, terms)} />
            {pc.ownership === "employee" && (
              <p className="note" style={{ marginTop: 8 }}>
                Machine-wide data (hardware beyond PC name and Windows version, installed apps) is never collected on
                employee-owned PCs.
              </p>
            )}
          </Panel>
          <Panel title="Health">
            <Facts
              facts={[
                ["Status", status],
                ["Last seen", lastSeen(pc, when), true],
                ["Program", `${pc.programVersion} · protected service`, true],
                ["Clock", clock(pc, clockOff)],
                ["Offline store", storeWords(pc, when)],
                [
                  "Tamper events",
                  pc.stopsToday ? <Badge kind="danger">{`${count(pc.stopsToday, "stop")} today`}</Badge> : "None",
                ],
              ]}
            />
          </Panel>
          <Panel title="Hardware inventory">
            <HardwareFacts pc={pc} when={when} />
          </Panel>
        </div>
        {pc.use === "multi_user" && <Accounts pc={pc} when={when} choices={choices} />}
        <History pc={pc} history={history} when={when} />
        <Panel
          title="Network connections"
          flush
          actions={
            logs.network.length > 0 && (
              <ButtonLink small icon="globe" href={networkAddress({ show: "all", period: allTime, pc: pc.number })}>
                All of this PC
              </ButtonLink>
            )
          }
        >
          <Table
            rows={logs.network}
            rowKey={({ id }) => id}
            empty={pc.ownership === "employee" ? "Not collected on an employee-owned PC." : "Nothing here yet."}
            columns={connectionColumns((moment) => momentOf(moment, when.timeZone))}
          />
        </Panel>
        <Panel title="Recent captures" flush>
          <Table
            rows={logs.recent}
            rowKey={({ id }) => id}
            empty="Nothing captured yet."
            columns={[
              { head: "When", cell: ({ at }) => <span className="mono">{momentWords(at, when, true)}</span> },
              { head: "What", wrap: true, cell: recentWords },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}

const allTime = { key: "all", from: null, to: null } as const;

type Fact = [name: string, value: ReactNode, mono?: boolean];

function setUp(pc: PcPage, when: When, { location, area }: Words): Fact[] {
  const { use, ownership } = pc;
  const mode = pc.personMonitored === false ? "Not monitored" : pc.mode && `${modeWords[pc.mode]} (person)`;
  return [
    ["PC use", use ? usedAs[use] : "—"],
    ["Ownership", ownership ? ownershipWords[ownership] : "—"],
    [location.One, pc.location ?? "—"],
    [
      area.One,
      <>
        {pc.area ?? "—"}
        {use === "personal" && <span className="subtle"> (from the person)</span>}
      </>,
    ],
    [
      "Credited to",
      use === "shared" ? (
        "The PC only, not any person"
      ) : use === "multi_user" ? (
        "Each matched Windows account's person"
      ) : pc.person && pc.personMonitored ? (
        <Link href={`/person-${pc.personNumber}`}>{pc.person}</Link>
      ) : (
        (pc.person ?? "—")
      ),
    ],
    ownership === "employee"
      ? [
          "Work accounts",
          pc.accounts
            .filter(({ work }) => work)
            .map(({ name }) => name)
            .join(", ") || "—",
          true,
        ]
      : [
          "Signed in now",
          <>
            {(isOnline(pc, when) && pc.signedIn) || "—"}{" "}
            <span className="subtle" style={{ fontFamily: "var(--font-sans)" }}>
              (information only)
            </span>
          </>,
          true,
        ],
    ["Mode", use === "shared" ? "Behaves like Background" : use === "multi_user" ? "Per account" : (mode ?? "—")],
    ["Notice", noticeOf(pc, when)],
    ["Joined", momentOf(pc.joinedAt, when.timeZone), true],
    ...(pc.screenshots ? [["Screenshots", shotsWords(pc.screenshots, use, pc.location)] as Fact] : []),
  ];
}

function HardwareFacts({ pc, when }: { pc: PcPage; when: When }) {
  const { hardware } = pc;
  const words = hardware && hardwareWords(hardware);
  const ourId: Fact = [
    "Device ID",
    pc.deviceNumber ? (
      // Breaks in the middle where the whole number doesn't fit.
      <>
        <span style={{ whiteSpace: "nowrap" }}>{deviceWords(pc.deviceNumber).slice(0, 9)}</span>{" "}
        <span style={{ whiteSpace: "nowrap" }}>{deviceWords(pc.deviceNumber).slice(10)}</span>
      </>
    ) : (
      <span className="subtle" style={{ fontFamily: "var(--font-sans)" }}>
        Given once this PC is set up and in contact
      </span>
    ),
    true,
  ];
  if (!words)
    return (
      <>
        <Facts facts={[ourId]} />
        <p className="small muted" style={{ marginTop: 8 }}>
          Hardware details not received yet.
        </p>
      </>
    );
  if (pc.ownership === "employee")
    return (
      <>
        <Facts facts={[ourId, ["PC name", pc.windowsName, true], ["Windows", words.Windows]]} />
        <p className="note" style={{ marginTop: 8 }}>
          Nothing else is collected on an employee-owned PC.
        </p>
      </>
    );
  return (
    <Facts
      facts={[
        ourId,
        ["Computer's UUID", hardware.uuid ?? "Not available", Boolean(hardware.uuid)],
        ...Object.entries(words).map(([name, value]): Fact => [
          name,
          value,
          name === "RAM" || name === "Disks" || name === "Displays",
        ]),
        ...(hardware.changedAt ? [["Changed", momentWords(hardware.changedAt, when, true), true] as Fact] : []),
      ]}
    />
  );
}

function Accounts({ pc, when, choices }: { pc: PcPage; when: When; choices?: Choices | null }) {
  const called = (name: string) => shortName(name, pc.accounts);
  return (
    <Panel title="Windows accounts → people" flush>
      <Table
        rows={pc.accounts}
        rowKey={({ id }) => id}
        empty={
          choices
            ? "No Windows accounts yet. They appear here when someone signs in to Windows."
            : "No Windows accounts of people you see."
        }
        columns={[
          { head: "Windows account", cell: ({ name }) => <span className="mono">{called(name)}</span> },
          { head: "Person", cell: ({ person }) => person ?? <Badge kind="warning">Not matched</Badge> },
          {
            head: "Mode",
            cell: ({ mode, ownMode, monitored }) =>
              mode === null ? (
                "—"
              ) : monitored ? (
                <Tag accent={mode === "interactive"} about="Monitoring mode">
                  {modeWords[mode] + (ownMode ? " · own" : "")}
                </Tag>
              ) : (
                <Tag>Not monitored</Tag>
              ),
          },
          {
            head: "Now",
            cell: ({ inUse }) =>
              inUse && isOnline(pc, when) ? (
                <Badge kind="success">In use</Badge>
              ) : (
                <Badge kind="offline">Signed out</Badge>
              ),
          },
          {
            head: "Notice",
            cell: (account) => noticeInAccount(pc, account, when),
          },
          ...(choices
            ? [
                {
                  head: "",
                  cell: (account: PcPage["accounts"][number]) => (
                    <MatchButton pc={pc.number} account={account} called={called(account.name)} choices={choices} />
                  ),
                },
              ]
            : []),
        ]}
      />
      <p className="note" style={{ padding: "8px 12px" }}>
        Only the account in use counts (accounts left signed in behind it are ignored).{" "}
        {pc.ownership === "employee"
          ? "Employee-owned: only the matched work accounts are captured; other accounts are ignored."
          : "An unknown account shows as Not matched and raises an alert."}
      </p>
    </Panel>
  );
}

function Banner(props: { icon: IconName; info?: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <div className={props.info ? "ban info" : "ban"}>
      <Icon name={props.icon} />
      <span className="sp">{props.children}</span>
      {props.action}
    </div>
  );
}

function clock(pc: PcPage, minutesOff: number) {
  if (!pc.lastSeenAt) return "—";
  return minutesOff ? <Badge kind="warning">{`${minutesOff} min off`}</Badge> : <Badge kind="success">In sync</Badge>;
}
