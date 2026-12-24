"use client";

import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { clockIn, dayLabel } from "@/modules/activity/day";
import { DayPicker } from "@/modules/activity/day-picker";
import { Axis } from "@/modules/activity/timeline";
import { ExportShots } from "@/modules/export/media-popup";
import { periodWords } from "@/modules/retention/retention";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { Icon } from "@/ui/icon";
import { PageHead, Panel } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import { Picture } from "./picture";
import {
  barOf,
  countWords,
  frequencyWords,
  hourLabel,
  hourSpan,
  hoursShown,
  settingWords,
  shotsAddress,
  type Locked,
  type Shot,
  type ShotsDay,
} from "./shots";
import { Viewer } from "./viewer";

const Head = (props: { frequency?: string; actions?: React.ReactNode }) => (
  <PageHead
    title="Screenshots"
    description={`One per screen at the set frequency${props.frequency ? ` (${props.frequency})` : ""}. Click one to open it full size.`}
    actions={props.actions}
  />
);

/** For someone who sees nobody that is monitored. */
export const NoShots = () => (
  <>
    <Head />
    <EmptyState text="No screenshots for this day." />
  </>
);

type Props = ShotsDay & {
  day: string;
  today: string;
  mayBlur: boolean;
  mayRead: boolean;
  /** Whether the reader may take pictures out of DayDesk, and recordings with them. */
  mayExport: boolean;
  mayRecordings: boolean;
};
type Open = { at: string; replay?: boolean; on: string };
/** A little under the 5 minutes that a link works. */
const LINKS_WORK = 280_000;

/** One hour of one day of one person's screenshots. The times are those of the person's own place. */
export function Shots({ day, today, mayBlur, mayRead, mayExport, mayRecordings, ...of }: Props) {
  const router = useRouter();
  const { location } = useTerms();
  const [, start] = useTransition();
  const [who, showWho] = useOptimistic(of.who);
  const { from, to } = hoursShown(of.hours, of.hour, of.begins);
  const [hour, showHour] = useOptimistic(of.hour);
  /** How many hours after the first one that shows. */
  const step = ((hour ?? from) - from + 24) % 24;
  const [screen, setScreen] = useState("all");
  const [open, setOpen] = useState<Open>();
  const [exporting, setExporting] = useState(false);
  // The browser's Back button can bring another hour under an open picture.
  const place = `${of.who} ${day} ${of.hour}`;
  if (open && open.on !== place) setOpen(undefined);

  // A small picture loads when it comes into view. If its link has ended by then, all get new ones.
  const linksSince = useRef(0);
  useEffect(() => {
    linksSince.current = Date.now();
  }, [of.shots]);
  const renewLinks = () => {
    if (Date.now() - linksSince.current < LINKS_WORK) return;
    linksSince.current = Date.now();
    router.refresh();
  };

  const goTo = (next: number) =>
    start(() => {
      showHour(next);
      router.push(shotsAddress(of.who, day, next), { scroll: false });
    });
  const nameOf = (one: { device: string; screen: number }) => `${one.device} · Screen ${one.screen}`;
  // Another day can have other screens.
  const chosen = of.screens.some((one) => nameOf(one) === screen) ? screen : "all";
  const shots = of.shots.filter((shot) => chosen === "all" || nameOf(shot) === chosen);
  const locked = of.locked.filter(({ device }) => chosen === "all" || chosen.startsWith(`${device} · `));
  const tiles: (Shot | Locked)[] = [...shots, ...locked].sort((a, b) => (timeOf(a) < timeOf(b) ? -1 : 1));
  const setBy = settingWords(of.setting, location.one);

  return (
    <>
      <Head
        frequency={of.setting && !of.off ? frequencyWords(of.setting) : undefined}
        actions={
          <>
            <select
              className="inp"
              style={{ width: "auto" }}
              aria-label="Person"
              value={who}
              onChange={({ target }) =>
                start(() => {
                  showWho(target.value);
                  router.push(shotsAddress(target.value, day));
                })
              }
            >
              {of.choices.map(({ key, name }) => (
                <option key={key} value={key}>
                  {of.choices.filter((other) => other.name === name).length > 1 ? `${name} · ${key}` : name}
                </option>
              ))}
            </select>
            <DayPicker day={day} today={today} who={of.who} />
            {mayExport && (
              <Button icon="download" onClick={() => setExporting(true)}>
                Export
              </Button>
            )}
          </>
        }
      />
      <div className="stack">
        {of.off && (
          <div className="ban info">
            <Icon name="eye-off" />
            <span className="sp">
              Screenshots are switched off for {of.name}
              {setBy}.
            </span>
          </div>
        )}
        {of.blur && !of.off && (
          <div className="ban info">
            <Icon name="eye-off" />
            <span className="sp">
              Screenshot blur is on for {of.name}
              {setBy}.
            </span>
          </div>
        )}
        {hour === null ? (
          <EmptyState
            text={
              of.expired
                ? `Screenshots older than ${periodWords(of.expired)} are deleted under your retention setting.`
                : "No screenshots for this day."
            }
          />
        ) : (
          <>
            <Panel title="Day replay · hour by hour">
              {to - from < 12 && (
                <Axis labels={Array.from({ length: 12 }, (_, n) => (n % 11 ? "" : hourLabel(from + n)))} />
              )}
              <div className="hours">
                {Array.from({ length: to - from + 1 }, (_, n) => (from + n) % 24).map((one) => {
                  const has = of.hours.some((other) => other.hour === one);
                  return (
                    <button
                      key={one}
                      type="button"
                      className={[one === hour && "on", !has && "none"].filter(Boolean).join(" ")}
                      disabled={!has}
                      aria-pressed={one === hour}
                      aria-label={`${hourLabel(one)}:00`}
                      onClick={() => goTo(one)}
                    >
                      {hourLabel(one)}
                    </button>
                  );
                })}
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <Button
                  small
                  icon="chevron-left"
                  disabled={step === 0 || step > to - from}
                  onClick={() => goTo((hour + 23) % 24)}
                >
                  Previous hour
                </Button>
                <Button
                  small
                  icon="play"
                  disabled={!shots.some((shot) => shot.small)}
                  onClick={() => setOpen({ at: shots[0]!.id, replay: true, on: place })}
                >
                  Play this hour
                </Button>
                <Button small icon="chevron-right" disabled={step >= to - from} onClick={() => goTo((hour + 1) % 24)}>
                  Next hour
                </Button>
                <span className="sp" />
                <span className="small muted">{countWords(shots.length, of.screens)}</span>
              </div>
              {of.screens.length > 1 && (
                <div style={{ marginTop: 10 }}>
                  <Chips
                    label="Screen"
                    options={[["all", "All screens"], ...of.screens.map((one) => [nameOf(one), nameOf(one)] as const)]}
                    chosen={chosen}
                    choose={setScreen}
                  />
                </div>
              )}
            </Panel>
            <Panel title={`${of.name} · ${dayLabel(day, today)} · ${hourSpan(hour)}`}>
              {tiles.length ? (
                <div className="shots">
                  {tiles.map((tile) =>
                    "id" in tile ? (
                      <button
                        key={tile.id}
                        type="button"
                        disabled={!tile.small}
                        onClick={() => setOpen({ at: tile.id, on: place })}
                      >
                        <Picture
                          bar={of.screens.length > 1 ? `${nameOf(tile)} · ${barOf(tile)}` : barOf(tile)}
                          blurred={tile.blurred}
                          link={tile.small}
                          onFailed={renewLinks}
                          time={clockIn(tile.at, of.time_zone) + (tile.idle ? " · idle" : "")}
                        />
                      </button>
                    ) : (
                      <Picture
                        key={`${tile.device} ${tile.from}`}
                        bar={tile.device}
                        note="No screenshot: screen locked"
                        time={clockIn(tile.from, of.time_zone)}
                      />
                    ),
                  )}
                </div>
              ) : (
                <div className="empty">
                  {of.off
                    ? "Screenshots are off for this person."
                    : "No screenshot: screen locked, device asleep, break or Private time."}
                </div>
              )}
            </Panel>
          </>
        )}
      </div>
      {open && (
        <Viewer
          shots={shots}
          first={open.at}
          replay={open.replay}
          timeZone={of.time_zone}
          mayBlur={mayBlur}
          mayRead={mayRead}
          onExport={
            mayExport
              ? () => {
                  setOpen(undefined);
                  setExporting(true);
                }
              : undefined
          }
          onClose={() => setOpen(undefined)}
        />
      )}
      {exporting && (
        <ExportShots
          who={of.who}
          day={day}
          hour={of.hour}
          mayRecordings={mayRecordings}
          onClose={() => setExporting(false)}
        />
      )}
    </>
  );
}

const timeOf = (tile: Shot | Locked) => ("id" in tile ? tile.at : tile.from);
