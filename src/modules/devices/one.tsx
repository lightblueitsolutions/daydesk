"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { count } from "@/lib/formats";
import { shotsWords } from "@/modules/capture/capture";
import { momentOf } from "@/lib/dates";
import { networkAddress, recentWords, type DeviceLogs } from "@/modules/device-logs/logs";
import { connectionColumns } from "@/modules/device-logs/network";
import { useTerms } from "@/modules/words/context";
import type { Words } from "@/modules/words/words";
import { ButtonLink } from "@/ui/button";
import { Icon, type IconName } from "@/ui/icon";
import { Badge, Tag } from "@/ui/marks";
import { Facts, PageHead, Panel } from "@/ui/page";
import { Table } from "@/ui/table";
import {
  backToAllDevices,
  clockMinutesOff,
  daysOffline,
  deviceWords,
  formWords,
  hardwareWords,
  isOnline,
  lastSeen,
  modeWords,
  monitoredFact,
  momentWords,
  noticeInAccount,
  noticeOf,
  onlySelected,
  ownershipWords,
  shortName,
  stateOf,
  storeWords,
  systemWords,
  typeWords,
  usedAs,
  waitsForUpdate,
  kindOfUse,
  type Choices,
  type DeviceHistory,
  type DevicePage,
  type When,
} from "./device";
import { History } from "./history";
import { CancelKeyButton, DetailsButton, MatchButton, SameDeviceButton, SetUpButton, SetUpNowButton } from "./set-up";

type Props = {
  device: DevicePage;
  when: When;
  /** For those who may edit the set-up. */
  choices?: Choices | null;
  /** The Super Admin's button for a device without a seat. */
  requestSeats?: ReactNode;
  logs: DeviceLogs;
  history: DeviceHistory;
};

/** One device: its set-up, how it is doing now, its hardware and its Windows accounts. */
export function OneDevice({ device, when, choices, requestSeats, logs, history }: Props) {
  const terms = useTerms();
  const [kind, words] = device.removedAt
    ? ([
        "offline",
        device.keyCancelled ? "Key cancelled" : device.installedAgain ? "Installed again" : "Removed",
      ] as const)
    : stateOf(device, when);
  const status = <Badge kind={kind}>{words}</Badge>;
  const clockOff = clockMinutesOff(device);
  const days = daysOffline(device, when);
  const about = [
    device.use && `${kindOfUse[device.use]} device`,
    device.ownership &&
      ownershipWords[device.ownership] + (device.ownership === "employee" ? " (BYOD: bring your own device)" : ""),
  ];
  return (
    <>
      <PageHead
        back={backToAllDevices}
        over={device.location && `${device.location} › ${device.area}`}
        title={
          <>
            {device.number} ·{" "}
            <span className="mono" style={{ fontWeight: 600 }}>
              {device.windowsName}
            </span>
          </>
        }
        description={about.filter(Boolean).join(" · ")}
        actions={
          <>
            {status}
            {choices && !device.removedAt && <CancelKeyButton device={device} />}
            {choices && !device.removedAt && <SetUpButton device={device} choices={choices} />}
          </>
        }
      />
      <div className="stack">
        {device.seat === "waiting" && (
          <Banner icon="warning" action={requestSeats}>
            <b>Waiting for seat.</b> No seat of its kind is free; this device captures nothing until one is.
          </Banner>
        )}
        {device.removedAt && device.keyCancelled && (
          <Banner icon="shield" info>
            <b>The key of this device was cancelled</b> on {momentWords(device.removedAt, when, true)}. Once it is
            online, it stops recording, and DayDesk can be uninstalled there without a code. What it sent before stays.
          </Banner>
        )}
        {device.removedAt && !device.keyCancelled && (
          <Banner icon="shield" info>
            {device.installedAgain ? (
              <>
                <b>DayDesk was installed on this device again</b> on {momentWords(device.removedAt, when, true)}. What
                it recorded before stays here.
              </>
            ) : (
              <>
                <b>DayDesk was removed from this device</b> on {momentWords(device.removedAt, when, true)}, with
                approval. What it recorded stays.
              </>
            )}
          </Banner>
        )}
        {device.isNow && (
          <Banner
            icon="screen"
            info
            action={<ButtonLink small href={`/device-${device.isNow}`}>{`Open ${device.isNow}`}</ButtonLink>}
          >
            <b>The same device is {device.isNow} now.</b> Its page shows everyone who had it.
          </Banner>
        )}
        {device.maybe && (
          <Banner icon="screen" action={<SameDeviceButton device={device} earlier={device.maybe} />}>
            <b>This may be {device.maybe} again.</b> Some of its serial numbers are the same, but not enough to be sure.
          </Banner>
        )}
        {device.seat === "unassigned" && !device.removedAt && (
          <Banner icon="warning" action={choices && <SetUpNowButton />}>
            <b>Unassigned.</b> It captures only health and tamper events until you set its use, {terms.area.one} and
            person.
          </Banner>
        )}
        {device.personMonitored === false && (
          <Banner icon="warning">
            <b>{device.person} is not monitored.</b> This device records for nobody until that changes.
          </Banner>
        )}
        {waitsForUpdate(device) && device.seat === "ok" && (
          <Banner icon="warning">
            <b>Waiting for an update.</b> DayDesk on this device is too old for private accounts, so it records nothing
            until it is updated.
          </Banner>
        )}
        {days > 0 && !device.removedAt && (
          <Banner icon="clock" info>
            Offline {count(days, "day")}.{device.seat !== "waiting" && " Data will upload when it reconnects."}
          </Banner>
        )}
        {clockOff > 0 && <Banner icon="clock">Clock is {clockOff} minutes off. Times shown use server time.</Banner>}
        {device.doing === "not_in_account" && isOnline(device, when) && (
          <Banner icon="eye-off" info>
            Not in work account. Like offline: other Windows accounts on this{" "}
            {device.ownership === "employee" ? "employee-owned device" : "device"} are never captured, listed or named.
          </Banner>
        )}
        <div className="grid g3">
          <Panel title="Set-up">
            <Facts facts={setUp(device, when, terms)} />
            {device.ownership === "employee" && (
              <p className="note" style={{ marginTop: 8 }}>
                Machine-wide data (hardware beyond device name and Windows version, installed apps) is never collected
                on employee-owned devices.
              </p>
            )}
            {device.ownership === "company" && onlySelected(device) && (
              <p className="note" style={{ marginTop: 8 }}>
                Every other account is private: nothing is recorded in it. USB devices, printing, network, failed
                sign-ins and its position are never recorded on this device.
              </p>
            )}
          </Panel>
          <Panel title="Health">
            <Facts
              facts={[
                ["Status", status],
                ["Last seen", lastSeen(device, when), true],
                ["Program", `${device.programVersion} · protected service`, true],
                ["Clock", clock(device, clockOff)],
                ["Offline store", storeWords(device, when)],
                [
                  "Tamper events",
                  device.stopsToday ? (
                    <Badge kind="danger">{`${count(device.stopsToday, "stop")} today`}</Badge>
                  ) : (
                    "None"
                  ),
                ],
              ]}
            />
          </Panel>
          <Panel title="Hardware inventory" actions={choices && !device.removedAt && <DetailsButton device={device} />}>
            <HardwareFacts device={device} when={when} />
          </Panel>
        </div>
        {device.use === "multi_user" && <Accounts device={device} when={when} choices={choices} />}
        <History device={device} history={history} when={when} />
        <Panel
          title="Network connections"
          flush
          actions={
            logs.network.length > 0 && (
              <ButtonLink
                small
                icon="globe"
                href={networkAddress({ show: "all", period: allTime, device: device.number })}
              >
                All of this device
              </ButtonLink>
            )
          }
        >
          <Table
            rows={logs.network}
            rowKey={({ id }) => id}
            empty={
              device.ownership === "employee"
                ? "Not collected on an employee-owned device."
                : onlySelected(device)
                  ? "Not collected on a device with private accounts."
                  : "Nothing here yet."
            }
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

function setUp(device: DevicePage, when: When, { location, area }: Words): Fact[] {
  const { use, ownership } = device;
  const monitored = monitoredFact(device);
  const mode = device.personMonitored === false ? "Not monitored" : device.mode && `${modeWords[device.mode]} (person)`;
  return [
    ["Used by", use ? usedAs[use] : "—"],
    ["Ownership", ownership ? ownershipWords[ownership] : "—"],
    [
      "Monitored accounts",
      monitored.all ? "All, also new ones" : monitored.names.join(", ") || "—",
      monitored.names.length > 0,
    ],
    [location.One, device.location ?? "—"],
    [
      area.One,
      <>
        {device.area ?? "—"}
        {use === "personal" && <span className="subtle"> (from the person)</span>}
      </>,
    ],
    [
      "Credited to",
      use === "shared" ? (
        "The device only, not any person"
      ) : use === "multi_user" ? (
        "Each matched Windows account's person"
      ) : device.person && device.personMonitored ? (
        <Link href={`/person-${device.personNumber}`}>{device.person}</Link>
      ) : (
        (device.person ?? "—")
      ),
    ],
    ...(ownership === "employee"
      ? []
      : [
          [
            "Signed in now",
            <>
              {(isOnline(device, when) && device.signedIn) || "—"}{" "}
              <span className="subtle" style={{ fontFamily: "var(--font-sans)" }}>
                (information only)
              </span>
            </>,
            true,
          ] as Fact,
        ]),
    ["Mode", use === "shared" ? "Behaves like Background" : use === "multi_user" ? "Per account" : (mode ?? "—")],
    ["Notice", noticeOf(device, when)],
    ["Joined", momentOf(device.joinedAt, when.timeZone), true],
    ...(device.screenshots ? [["Screenshots", shotsWords(device.screenshots, use, device.location)] as Fact] : []),
  ];
}

function HardwareFacts({ device, when }: { device: DevicePage; when: When }) {
  const { hardware } = device;
  const words = hardware && hardwareWords(hardware);
  // What everyone calls it, such as DEV-003. "Edit details" changes it, and nothing changes the ID below it.
  const name: Fact = ["Device name", device.number, true];
  const ourId: Fact = [
    "Device ID",
    device.deviceNumber ? (
      // Breaks in the middle where the whole number doesn't fit.
      <>
        <span style={{ whiteSpace: "nowrap" }}>{deviceWords(device.deviceNumber).slice(0, 9)}</span>{" "}
        <span style={{ whiteSpace: "nowrap" }}>{deviceWords(device.deviceNumber).slice(10)}</span>
      </>
    ) : (
      <span className="subtle" style={{ fontFamily: "var(--font-sans)" }}>
        Given once this device is set up and in contact
      </span>
    ),
    true,
  ];
  const told = device.ownership === "employee" ? null : hardware?.form;
  const form = device.formSet ?? told;
  const kind: Fact[] = [
    ["Device type", typeWords[device.type]],
    ...(device.type === "computer" && (form || device.ownership !== "employee")
      ? [
          [
            "Desktop or laptop",
            <>
              {form ? formWords[form] : "Unknown"}
              {device.formSet && <span className="subtle"> (set by an Admin)</span>}
            </>,
          ] as Fact,
        ]
      : []),
  ];
  const described: Fact = ["Description", device.description ?? "—"];
  const system = (version = systemWords[device.system]): Fact => ["Operating system", version];
  if (!words)
    return (
      <>
        <Facts facts={[name, ourId, described, ...kind, system()]} />
        <p className="small muted" style={{ marginTop: 8 }}>
          Hardware details not received yet.
        </p>
      </>
    );
  if (device.ownership === "employee")
    return (
      <>
        <Facts
          facts={[name, ourId, described, ["Windows name", device.windowsName, true], ...kind, system(words.Windows)]}
        />
        <p className="note" style={{ marginTop: 8 }}>
          Nothing else is collected on an employee-owned device.
        </p>
      </>
    );
  const { "Desktop or laptop": _, Windows, ...parts } = words;
  return (
    <Facts
      facts={[
        name,
        ourId,
        ["Computer's UUID", hardware.uuid ?? "Not available", Boolean(hardware.uuid)],
        described,
        ...kind,
        ...Object.entries(parts).map(([name, value]): Fact => [
          name,
          value,
          name === "RAM" || name === "Disks" || name === "Displays",
        ]),
        system(Windows),
        ...(hardware.changedAt ? [["Changed", momentWords(hardware.changedAt, when, true), true] as Fact] : []),
      ]}
    />
  );
}

function Accounts({ device, when, choices }: { device: DevicePage; when: When; choices?: Choices | null }) {
  const called = (name: string) => shortName(name, device.accounts);
  return (
    <Panel title="Windows accounts → people" flush>
      <Table
        rows={device.accounts}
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
              inUse && isOnline(device, when) ? (
                <Badge kind="success">In use</Badge>
              ) : (
                <Badge kind="offline">Signed out</Badge>
              ),
          },
          {
            head: "Notice",
            cell: (account) => noticeInAccount(device, account, when),
          },
          ...(choices
            ? [
                {
                  head: "",
                  cell: (account: DevicePage["accounts"][number]) => (
                    <MatchButton
                      device={device.number}
                      account={account}
                      called={called(account.name)}
                      choices={choices}
                    />
                  ),
                },
              ]
            : []),
        ]}
      />
      <p className="note" style={{ padding: "8px 12px" }}>
        Only the account in use counts (accounts left signed in behind it are ignored).{" "}
        {onlySelected(device)
          ? `${device.ownership === "employee" ? "Employee-owned: only" : "Only"} the matched work accounts are captured; other accounts are ignored.`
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

function clock(device: DevicePage, minutesOff: number) {
  if (!device.lastSeenAt) return "—";
  return minutesOff ? <Badge kind="warning">{`${minutesOff} min off`}</Badge> : <Badge kind="success">In sync</Badge>;
}
