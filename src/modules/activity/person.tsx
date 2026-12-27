"use client";

import Link from "next/link";
import { count, duration, grouped } from "@/lib/formats";
import { alertName } from "@/modules/alerts/alerts";
import { ownershipWords, stateOf, usedAs, type When } from "@/modules/devices/device";
import { DownloadButton } from "@/modules/reports/download";
import { shotsAddress } from "@/modules/screenshots/shots";
import { useTerms } from "@/modules/words/context";
import { ButtonLink } from "@/ui/button";
import { Figures } from "@/ui/figures";
import { Icon } from "@/ui/icon";
import { Badge, Neutral, type Mark } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Table } from "@/ui/table";
import { Tabs } from "@/ui/tabs";
import {
  backToPeople,
  clickRate,
  clock,
  clockIn,
  dateIn,
  dayLabel,
  hoursShown,
  idleAnswerWords,
  known,
  modeWords,
  productiveShare,
  typingSpeed,
  verdictWords,
  type PersonDay as Day,
} from "./day";
import { NotEnough } from "./typing";
import { DayPicker } from "./day-picker";
import { Axis, DayBar, HourColumns, Legend, DeviceBar } from "./timeline";

const looks: Partial<Record<Day["apps"][number]["verdict"], Mark>> = { productive: "success", unproductive: "danger" };

/** One person's day. `today` is the reader's own date, and the times are those of the person's location. */
export function PersonDay(props: {
  person: Day;
  day: string;
  today: string;
  when: When;
  opensShots?: boolean;
  mayDownload?: boolean;
  opensProfiles?: boolean;
}) {
  const { person, day, today, when, opensProfiles } = props;
  const terms = useTerms();
  const figures = known(person.day);
  const theirToday = dateIn(person.time_zone, new Date(when.now));
  // Their day can still be going on when the reader's has ended, or the other way round.
  const label = dayLabel(day, theirToday);
  const missing =
    person.day?.state === "no_data"
      ? "No data: device offline"
      : person.slots.length
        ? "being worked out, ready in a minute"
        : "no data";
  const [hour, minute] = clockIn(when.now, person.time_zone).split(":").map(Number);
  // Their day can go on after midnight, or begin the evening before.
  const isNow = Date.parse(when.now) >= Date.parse(person.from_at) && Date.parse(when.now) < Date.parse(person.to_at);
  const marks = (person.alerts ?? []).map(({ at, type, rule }) => {
    const [hour, minute] = clockIn(at, person.time_zone).split(":").map(Number);
    return { minute: hour! * 60 + minute!, words: rule ?? alertName(type, terms) };
  });
  const usedDevices = [...new Set(person.slots.flatMap((slot) => slot.device ?? []))].sort();
  return (
    <>
      <PageHead
        back={backToPeople(day)}
        over={
          <>
            {person.title && `${person.title} · `}User ID <span className="mono">{person.number}</span>
          </>
        }
        title={person.name}
        description={`${person.location} › ${person.area} · ${terms.team.Many}: ${person.teams.join(", ") || "—"} · ${
          modeWords[person.mode]
        } mode${person.own_mode ? " (changed for this person)" : " (from role)"}`}
        actions={
          <>
            <DayPicker day={day} today={today} />
            {props.opensShots && (
              <ButtonLink icon="capture" href={shotsAddress(person.number, day)}>
                Screenshots
              </ButtonLink>
            )}
            {props.mayDownload && (
              <DownloadButton name="person" title={`Activity ${person.name}`} asked={{ person: person.number, day }} />
            )}
          </>
        }
      />
      <div className="stack">
        <Figures
          figures={[
            {
              label: "Worked",
              mark: "success",
              value: figures ? duration(figures.worked) : "—",
              note:
                figures?.first_at && figures.last_at
                  ? `${clockIn(figures.first_at, person.time_zone)} to ${clockIn(figures.last_at, person.time_zone)}${
                      figures.extra ? `, ${duration(figures.extra)} outside the shift` : ""
                    }`
                  : figures
                    ? ""
                    : missing,
            },
            {
              label: "Idle",
              mark: "warning",
              value: figures && figures.idle !== null ? duration(figures.idle) : "—",
              note: figures?.idle_discarded
                ? "Discarded by your company"
                : figures && figures.break > 0
                  ? // A break with the device locked or off is no idle time.
                    `${(figures.idle ?? 0) >= figures.break ? "incl." : "and"} ${duration(figures.break)} break`
                  : "",
            },
            {
              label: "Productive",
              icon: "chart",
              value: (figures && productiveShare(figures)) ?? "—",
              note: figures
                ? `${duration(figures.productive)} productive · ${duration(figures.unproductive)} unproductive`
                : "",
            },
            {
              label: "Private time",
              mark: "offline",
              value: figures && (figures.private || person.mode === "interactive") ? duration(figures.private) : "—",
              note: person.mode === "interactive" ? `limit ${person.private_limit} min a day` : "Interactive mode only",
            },
          ]}
        />
        <Panel title={`Timeline · ${label}`}>
          <Tabs
            label="Timeline"
            tabs={[
              [
                "screen",
                "Screen",
                <div key="screen">
                  <Axis labels={hoursShown(person.slots, marks, person.begins).axis} />
                  <DayBar
                    slots={person.slots}
                    begins={person.begins}
                    label={[
                      figures ? `Worked ${duration(figures.worked)} on ${label}` : `${missing} for ${label}`,
                      marks.length > 0 && count(marks.length, "alert"),
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    large
                    marks={marks}
                    now={isNow && person.slots.length ? hour! * 60 + minute! : undefined}
                  />
                  {marks.length > 0 && (
                    // With a mouse each mark says it itself.
                    <p className="note marks">
                      {`Alerts: ${marks.map(({ minute, words }) => `${clock(minute)} ${words}`).join(", ")}`}
                    </p>
                  )}
                  {usedDevices.length > 1 && (
                    <>
                      <div style={{ marginTop: 6 }}>
                        <DeviceBar slots={person.slots} begins={person.begins} first={usedDevices[0]!} marks={marks} />
                      </div>
                      <p className="note" style={{ marginTop: 4 }}>
                        Second bar: which device (grey = {usedDevices[0]}, dark = {usedDevices.slice(1).join(", ")}).
                        One timeline across all of this person&apos;s devices.
                      </p>
                    </>
                  )}
                  <div style={{ marginTop: 10 }}>
                    <Legend />
                  </div>
                </div>,
              ],
              [
                "keys",
                "Keyboard",
                <div key="keys">
                  <p className="small muted" style={{ marginBottom: 6 }}>
                    Key presses per hour (counts only, never the keys themselves).
                  </p>
                  <HourColumns day={person} count="keys" />
                </div>,
              ],
              [
                "mouse",
                "Mouse",
                <div key="mouse">
                  <p className="small muted" style={{ marginBottom: 6 }}>
                    Clicks per hour; mouse-active minutes {figures ? duration(figures.mouse) : "—"}.
                  </p>
                  <HourColumns day={person} count="clicks" />
                </div>,
              ],
            ]}
          />
        </Panel>
        {person.answers.length > 0 && (
          <Panel title="What they said about idle time" flush>
            <Table
              rows={person.answers}
              rowKey={(row) => `${row.from} ${row.to}`}
              empty=""
              columns={[
                {
                  head: "Idle",
                  cell: ({ from, to }) => (
                    <span className="mono">{`${clockIn(from, person.time_zone)}–${clockIn(to, person.time_zone)}`}</span>
                  ),
                },
                {
                  head: "Time",
                  number: true,
                  cell: ({ from, to }) => time((Date.parse(to) - Date.parse(from)) / 1000),
                },
                { head: "What they were doing", cell: ({ answer }) => idleAnswerWords[answer] },
                { head: "Note", wrap: true, cell: ({ note }) => note ?? "—" },
              ]}
            />
          </Panel>
        )}
        <div className="split">
          <Panel
            title="Apps and websites"
            flush
            actions={
              opensProfiles && (
                <Link href="/mon-profiles" className="small">
                  Productivity profile
                </Link>
              )
            }
          >
            <Table
              rows={person.apps}
              rowKey={(app) => `${app.site} ${app.verdict} ${app.name}`}
              empty="No activity for this day."
              columns={[
                {
                  head: "App or website",
                  cell: (app) => (
                    <>
                      <Icon name={app.site ? "globe" : "window"} size={14} /> {app.name}
                    </>
                  ),
                },
                {
                  head: "Group",
                  // Only the name of a list may need a second line.
                  wrap: person.apps.some(({ by }) => by),
                  cell: ({ verdict, by }) => {
                    const look = looks[verdict];
                    const words = verdictWords[verdict];
                    return (
                      <>
                        {look ? <Badge kind={look}>{words}</Badge> : <Neutral>{words}</Neutral>}
                        {by && <div className="small muted">{by.list ?? "Whole company"}</div>}
                      </>
                    );
                  },
                },
                {
                  head: "Window / address",
                  wrap: true,
                  cell: (app) => <span className="ts">{app.detail ?? "—"}</span>,
                },
                { head: "Time", number: true, cell: (app) => time(app.seconds) },
              ]}
            />
            {person.more_apps && (
              <p className="note" style={{ padding: "8px 12px" }}>
                {`And ${person.more_apps.count} more with ${time(person.more_apps.seconds)} together.`}
              </p>
            )}
          </Panel>
          <div className="stack">
            <Panel
              title="Typing and mouse"
              actions={
                <Link href="/mon-input" className="small">
                  Compare periods
                </Link>
              }
            >
              {figures ? <Input figures={figures} /> : <NotEnough />}
            </Panel>
            {person.devices && (
              <Panel title="Devices" flush>
                {person.devices.map((device) => {
                  const [kind, words] = stateOf({ seat: device.seat_state, lastSeenAt: device.last_seen_at }, when);
                  return (
                    <Link className="li" href={`/device-${device.number}`} key={device.number}>
                      <span className="ic">
                        <Icon name="screen" size={14} />
                      </span>
                      <div className="bd">
                        <b>
                          {device.number} · {device.windows_name}
                        </b>
                        <p>
                          {device.device_use && usedAs[device.device_use]} ·{" "}
                          {device.ownership && ownershipWords[device.ownership]}
                        </p>
                      </div>
                      <Badge kind={kind}>{words}</Badge>
                    </Link>
                  );
                })}
                {!person.devices.length && <div className="empty">No device assigned.</div>}
              </Panel>
            )}
            <Panel title="Last 7 days" flush>
              <Table
                rows={person.week}
                rowKey={(row) => row.day}
                empty="Nothing to show."
                columns={[
                  { head: "Day", cell: (row) => dayLabel(row.day, theirToday) },
                  {
                    head: "Worked",
                    number: true,
                    cell: ({ worked }) => (worked === null ? "—" : duration(worked)),
                  },
                  {
                    head: "Prod.",
                    number: true,
                    cell: ({ worked, productive }) =>
                      (worked !== null && productive !== null && productiveShare({ worked, productive })) || "—",
                  },
                ]}
              />
            </Panel>
          </div>
        </div>
      </div>
    </>
  );
}

const time = (seconds: number) => (seconds < 60 ? "under 1m" : duration(seconds / 60));

function Input({ figures }: { figures: NonNullable<Day["day"]> }) {
  const [speed, rate] = [typingSpeed(figures), clickRate(figures)];
  const facts = [
    ["Typing speed", speed === null ? "—" : `${speed} WPM`],
    ["Click rate", rate === null ? "—" : `${rate} / min`],
    ["Mouse active", duration(figures.mouse)],
    ["Key presses", grouped(figures.keys)],
  ];
  return (
    <>
      <dl className="kv">
        {facts.map(([name, value]) => (
          <div key={name} style={{ display: "contents" }}>
            <dt>{name}</dt>
            <dd className="mono">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="note" style={{ marginTop: 8 }}>
        {speed === null
          ? "Not enough typing in this period to show a speed."
          : "WPM: 5 key presses = 1 word, over typing minutes only."}
      </p>
    </>
  );
}
