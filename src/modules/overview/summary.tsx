"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import { clockIn, dateIn, dayLabel, known, productiveShare, type Figures as Day } from "@/modules/activity/day";
import { DayBar, Legend } from "@/modules/activity/timeline";
import { whenOf, momentWords } from "@/modules/devices/device";
import { day as dateWords, count, duration, weekdayOf } from "@/lib/formats";
import { DownloadButton } from "@/modules/reports/download";
import { checksAddress } from "@/modules/work/checks";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { Popup } from "@/ui/dialog";
import { Figures } from "@/ui/figures";
import { Icon } from "@/ui/icon";
import { Badge } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Person } from "@/ui/people";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { addressOf, boardPage, onAPage, slotsOf, statusWords, summaryPage, type Summary } from "./overview";

/** Without `people` while it isn't known how many there are. */
export function SummaryHead(props: {
  day?: string;
  people?: number;
  /** The team that the page shows, for someone who may download it. */
  file?: { team?: string };
}) {
  const { day, people, file } = props;
  const { team, location } = useTerms();
  return (
    <PageHead
      over={day && `${weekdayOf(day).split(" ")[0]} ${dateWords(day)}`}
      title="Yesterday's summary"
      description={`${people === undefined ? "People" : count(people, "person", "people")} in your ${
        team.many
      } and viewing scope · shift times use each ${location.one}'s time zone`}
      actions={
        <>
          {file && <DownloadButton name="summary" title="Daily summary" asked={file} />}
          <ButtonLink look="main" icon="clock" href={boardPage}>
            Working now
          </ButtonLink>
        </>
      }
    />
  );
}

type Props = {
  summary: Summary;
  /** The day that the page is about, and the reader's own date. */
  day: string;
  today: string;
  team?: string;
  page: number;
  mayDownload: boolean;
  /** Stands above everything until the company is set up. */
  children?: ReactNode;
};

const everyone = "all";

export function SummaryPage({ summary, day, today, team, page, mayDownload, children }: Props) {
  const router = useRouter();
  const words = useTerms();
  const [, start] = useTransition();
  const [chosen, choose] = useOptimistic(team ?? everyone);
  const { worked, people, average, productive, late, noted, silent, flags } = summary;
  const label = dayLabel(day, today);
  const personPage = (number: string) => `/person-${number}?day=${day}`;
  return (
    <>
      <SummaryHead day={day} people={people} file={mayDownload && !summary.quiet ? { team } : undefined} />
      <div className="stack">
        {children}
        {summary.manages_no_team && (
          <div className="ban info">
            <Icon name="users" />
            <span>You manage no {words.team.one}, so this shows the people and devices in your viewing scope.</span>
          </div>
        )}
        {summary.teams.length > 0 && (
          <Chips
            label={words.team.One}
            options={[[everyone, "Everyone I can see"], ...summary.teams.map(({ id, name }) => [id, name] as const)]}
            chosen={chosen}
            choose={(next) =>
              start(() => {
                choose(next);
                router.replace(addressOf(summaryPage, { team: next === everyone ? undefined : next }), {
                  scroll: false,
                });
              })
            }
          />
        )}
        {summary.quiet ? (
          <EmptyState text="No activity yesterday.">
            {silent > 0 && (
              <p className="small" style={{ margin: "0 0 12px" }}>
                {`${count(silent, "person has", "people have")} a device that sent nothing. It was off, or out of contact.`}
              </p>
            )}
            <ButtonLink look="main" href={boardPage}>
              Open working now
            </ButtonLink>
          </EmptyState>
        ) : (
          <>
            <Figures
              figures={[
                {
                  label: "Worked yesterday",
                  icon: "users",
                  value: (
                    <>
                      {worked}
                      <span className="small muted"> / {people}</span>
                    </>
                  ),
                  note: `${noted - late} missing or off`,
                },
                {
                  label: "Average worked",
                  icon: "clock",
                  value: average === null ? "—" : duration(average),
                  note: "per person who worked",
                },
                {
                  label: "Productive",
                  mark: "success",
                  value: productive === null ? "—" : `${productive}%`,
                  note: "of worked time, average",
                },
                {
                  // words-ok: the name of a flag, whatever a company calls its tasks
                  label: "Off-task flags",
                  mark: "danger",
                  value: flags?.found ?? "—",
                  note: count(late, "late login"),
                },
              ]}
            />
            <div className="split">
              <Panel title={`People · ${label}`} flush actions={<LegendButton />}>
                <Table
                  rows={summary.rows}
                  rowKey={(row) => row.number}
                  href={(row) => personPage(row.number)}
                  empty="Nothing to show."
                  columns={[
                    {
                      head: "Person",
                      cell: (row) => (
                        <Person name={row.name} detail={[row.title, row.area].filter(Boolean).join(" · ")} />
                      ),
                    },
                    { head: "First", cell: (row) => time(row.day?.first_at, row.time_zone) },
                    { head: "Last", cell: (row) => time(row.day?.last_at, row.time_zone) },
                    { head: "Worked", number: true, cell: (row) => figure(row.day, (of) => duration(of.worked)) },
                    {
                      head: "Idle",
                      number: true,
                      cell: (row) => figure(row.day, ({ idle }) => (idle === null ? null : duration(idle))),
                    },
                    { head: "Productive", number: true, cell: (row) => figure(row.day, productiveShare) },
                    {
                      head: "Day",
                      cell: (row) => (
                        <div style={{ minWidth: 180 }}>
                          <DayBar slots={slotsOf(row.marks)} begins={row.begins} label={barWords(row.day, label)} />
                        </div>
                      ),
                    },
                    {
                      head: "Status",
                      cell: ({ status }) => {
                        const words = statusWords[status];
                        return words ? <Badge kind={words[0]}>{words[1]}</Badge> : "—";
                      },
                    },
                  ]}
                />
                <Pager
                  page={page}
                  size={onAPage}
                  total={people}
                  address={(other) => addressOf(summaryPage, { team, page: other })}
                />
              </Panel>
              <div className="stack">
                <Panel title="Late or missing" flush>
                  {summary.late_or_missing.map((one) => {
                    // The line below the name says when it was the device.
                    const [kind, words] = statusWords[one.status === "late" ? "late" : "missing"]!;
                    return (
                      <Link key={one.number} className="li" href={personPage(one.number)}>
                        <span className={`ic ${one.status === "late" ? "warning" : "danger"}`}>
                          <Icon name={one.status === "late" ? "clock" : "warning"} size={14} />
                        </span>
                        <div className="bd">
                          <b>{one.name}</b>
                          <p>{reason(one, day)}</p>
                        </div>
                        <Badge kind={kind}>{words}</Badge>
                      </Link>
                    );
                  })}
                  {summary.noted > summary.late_or_missing.length && (
                    <div className="li">
                      <span className="small muted">{`And ${summary.noted - summary.late_or_missing.length} more, in the list of people.`}</span>
                    </div>
                  )}
                  {summary.noted === 0 && <div className="empty">Nobody was late or missing.</div>}
                </Panel>
                {flags && (
                  <Panel
                    // words-ok: the name of a flag, whatever a company calls its tasks
                    title={`Off-task flags (${words.task.one}-vs-activity check)`}
                    flush
                    actions={
                      <Link className="small" href={checksAddress({ day })}>
                        Open the check
                      </Link>
                    }
                  >
                    {flags.lines.map((line) => (
                      <Link key={line.id} className="li" href={checksAddress({ day })}>
                        <span className="ic danger">
                          <Icon name="warning" size={14} />
                        </span>
                        <div className="bd">
                          <b>{`${line.who} · ${line.app ?? "—"}`}</b>
                          <p>{`${line.code} · ${flagWords(line)}`}</p>
                        </div>
                      </Link>
                    ))}
                    {flags.found > flags.lines.length && (
                      <div className="li">
                        <span className="small muted">{`And ${flags.found - flags.lines.length} more, on the page of the check.`}</span>
                      </div>
                    )}
                    {flags.found === 0 && <div className="empty">No flags.</div>}
                  </Panel>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}

const figure = (of: Day | null, words: (day: Day) => string | null) => {
  const day = known(of);
  return (day && words(day)) ?? "—";
};
const time = (moment: string | null | undefined, timeZone: string) =>
  moment ? <span className="mono">{clockIn(moment, timeZone)}</span> : "—";
const barWords = (of: Day | null, label: string) =>
  figure(of, ({ worked }) => `Worked ${duration(worked)} on ${label}`).replace("—", `No data for ${label}`);

/** What was open in place of the work, and for how long. */
const flagWords = ({ tier, minutes, limit }: NonNullable<Summary["flags"]>["lines"][number]) =>
  tier === "stopped"
    ? `Stopped automatically after ${count(Math.round(minutes / 60), "hour")}`
    : `${minutes} min · ${tier === "not_allowed" ? "on no allowed list" : "allowed but not expected"} (${limit}-min limit)`;

/** Why someone stands in the list. */
function reason(one: Summary["late_or_missing"][number], day: string) {
  const at = (moment: string) => clockIn(moment, one.time_zone);
  if (one.status === "late" && one.first_at)
    return `First activity ${at(one.first_at)}${
      one.shift_from && one.shift_to ? ` · shift ${at(one.shift_from)}–${at(one.shift_to)}` : ""
    }`;
  if (one.status !== "no_data") return "No activity recorded";
  // Seen since then: the device was off that day only.
  if (!one.last_seen_at || dateIn(one.time_zone, new Date(one.last_seen_at)) > day) return "Device offline all day";
  return `Device offline since ${momentWords(one.last_seen_at, whenOf(new Date().toISOString(), one.time_zone), true)}`;
}

function LegendButton() {
  const [open, setOpen] = useState(false);
  const { location } = useTerms();
  const onClose = () => setOpen(false);
  return (
    <>
      <Button look="quiet" small icon="layers" onClick={() => setOpen(true)}>
        Legend
      </Button>
      {open && (
        <Popup title="How to read the day bars" onClose={onClose}>
          <div className="bb">
            <p className="small muted" style={{ marginBottom: 12 }}>
              Each bar runs from 07:00 to 23:00 in the time zone of the person&apos;s {location.one}, or the whole day
              for someone who worked outside those hours. Every colour is paired with a pattern so it reads without
              colour.
            </p>
            <Legend />
          </div>
          <div className="bf">
            <Button look="main" onClick={onClose}>
              Done
            </Button>
          </div>
        </Popup>
      )}
    </>
  );
}
