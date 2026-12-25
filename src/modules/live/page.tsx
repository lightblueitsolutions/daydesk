"use client";

import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { momentWords, stateOf, type When } from "@/modules/devices/device";
import { Picture } from "@/modules/screenshots/picture";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { StatusMark, Tag } from "@/ui/marks";
import { PageHead } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import {
  barOfTile,
  mostViews,
  nameOnTile,
  noShotWords,
  devicesOnTheWall,
  wallAddress,
  type Wall as WallData,
  type WallDevice,
} from "./live";
import { WatchFour, WatchOne } from "./watch";

export const LiveHead = ({ actions }: { actions?: React.ReactNode }) => (
  <PageHead
    title="Live view"
    description="Each tile shows the device's last screenshot. Click a tile to watch real video. At most 25 live views per company at once."
    actions={actions}
  />
);

const REFRESH_EVERY = 60_000;
const legend = [
  ["ok", "Online (solid dot)"],
  ["warn", "Idle (half dot)"],
  ["gap", "Offline (ring)"],
];

function Tile(props: { device: WallDevice; when: When; mayOpenShots: boolean; onOpen: () => void }) {
  const { device, when, onOpen } = props;
  const [mark, state] = stateOf(device, when);
  const taken = device.shot && momentWords(device.shot.at, when);
  const note =
    state === "Not in work account"
      ? state
      : mark === "offline"
        ? taken
          ? `Offline · last screenshot ${taken}`
          : "Offline"
        : device.notMonitored
          ? "Not monitored"
          : !device.mayWatch
            ? "Can't be watched right now"
            : noShotWords(device, props.mayOpenShots);
  return (
    <button
      type="button"
      className="tile"
      disabled={mark === "offline" || !device.mayWatch}
      title={`Watch ${device.number} live`}
      onClick={onOpen}
    >
      <Picture
        bar={barOfTile(device)}
        blurred={!note && device.shot?.blurred}
        link={device.shot?.small}
        note={note}
        time={note ? undefined : `Last ${taken}`}
      />
      <div className="tf">
        <StatusMark kind={mark} />
        <b>{nameOnTile(device)}</b>
        <span className="sp" />
        <span className="ts">{device.number}</span>
      </div>
    </button>
  );
}

type Open = { one: WallDevice; four?: WallDevice[] } | { one?: undefined; four: WallDevice[] };

/** The last screenshot of each device, those that are on first. A click opens one of them. */
export function LiveWall({ wall, when, place, page }: { wall: WallData; when: When; place?: string; page: number }) {
  const router = useRouter();
  const { location } = useTerms();
  const [, start] = useTransition();
  const [chosen, showChosen] = useOptimistic(place ?? "all");
  const [open, setOpen] = useState<Open>();
  const isOn = (device: WallDevice) => stateOf(device, when)[0] !== "offline";
  const toWatch = wall.devices.filter((device) => isOn(device) && device.mayWatch && !device.shotsOff).slice(0, 4);

  useEffect(() => {
    if (open) return;
    const timer = setInterval(() => document.visibilityState === "visible" && router.refresh(), REFRESH_EVERY);
    return () => clearInterval(timer);
  }, [open, router]);

  const onGone = () => setOpen(undefined);
  const onOver = () => {
    onGone();
    router.refresh();
  };
  return (
    <>
      <LiveHead
        actions={
          <>
            <Tag>{`${wall.open} of ${mostViews} open in your company`}</Tag>
            <Button icon="grid" disabled={!toWatch.length} onClick={() => setOpen({ four: toWatch })}>
              Watch 4 at once
            </Button>
          </>
        }
      />
      <div className="stack">
        {(wall.places.length > 1 || place) && (
          <Chips
            label={location.one}
            options={[["all", "All places"], ...wall.places.map(({ id, name }) => [id, name] as const)]}
            chosen={chosen}
            choose={(next) =>
              start(() => {
                showChosen(next);
                router.push(wallAddress(next === "all" ? undefined : next));
              })
            }
          />
        )}
        {page === 1 && !wall.devices.some(isOn) ? (
          <EmptyState text="No devices are online right now.">
            <ButtonLink small href="/mon-all-devices">
              Open the device list
            </ButtonLink>
          </EmptyState>
        ) : (
          <>
            <div className="wall">
              {wall.devices.map((device) => (
                <Tile
                  key={device.id}
                  device={device}
                  when={when}
                  mayOpenShots={wall.mayOpenShots}
                  onOpen={() => setOpen({ one: device })}
                />
              ))}
            </div>
            <Pager
              page={page}
              size={devicesOnTheWall}
              total={wall.found}
              address={(next) => wallAddress(place, next)}
            />
            <div className="legend">
              {legend.map(([look, words]) => (
                <span key={look}>
                  <i className={`lg-${look}`} />
                  {words}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
      {open?.one ? (
        <WatchOne
          device={open.one}
          when={when}
          onBack={open.four && (() => setOpen({ four: open.four! }))}
          onOver={onOver}
          onGone={onGone}
        />
      ) : (
        open && (
          <WatchFour
            devices={open.four}
            when={when}
            onOpen={(one) => setOpen({ one, four: open.four })}
            onOver={onOver}
            onGone={onGone}
          />
        )
      )}
    </>
  );
}
