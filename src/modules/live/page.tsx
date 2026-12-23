"use client";

import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { momentWords, stateOf, type When } from "@/modules/pcs/pc";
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
  pcsOnTheWall,
  wallAddress,
  type Wall as WallData,
  type WallPc,
} from "./live";
import { WatchFour, WatchOne } from "./watch";

export const LiveHead = ({ actions }: { actions?: React.ReactNode }) => (
  <PageHead
    title="Live view"
    description="Each tile shows the PC's last screenshot. Click a tile to watch real video. At most 25 live views per company at once."
    actions={actions}
  />
);

const REFRESH_EVERY = 60_000;
const legend = [
  ["ok", "Online (solid dot)"],
  ["warn", "Idle (half dot)"],
  ["gap", "Offline (ring)"],
];

function Tile(props: { pc: WallPc; when: When; mayOpenShots: boolean; onOpen: () => void }) {
  const { pc, when, onOpen } = props;
  const [mark, state] = stateOf(pc, when);
  const taken = pc.shot && momentWords(pc.shot.at, when);
  const note =
    state === "Not in work account"
      ? state
      : mark === "offline"
        ? taken
          ? `Offline · last screenshot ${taken}`
          : "Offline"
        : pc.notMonitored
          ? "Not monitored"
          : !pc.mayWatch
            ? "Can't be watched right now"
            : noShotWords(pc, props.mayOpenShots);
  return (
    <button
      type="button"
      className="tile"
      disabled={mark === "offline" || !pc.mayWatch}
      title={`Watch ${pc.number} live`}
      onClick={onOpen}
    >
      <Picture
        bar={barOfTile(pc)}
        blurred={!note && pc.shot?.blurred}
        link={pc.shot?.small}
        note={note}
        time={note ? undefined : `Last ${taken}`}
      />
      <div className="tf">
        <StatusMark kind={mark} />
        <b>{nameOnTile(pc)}</b>
        <span className="sp" />
        <span className="ts">{pc.number}</span>
      </div>
    </button>
  );
}

type Open = { one: WallPc; four?: WallPc[] } | { one?: undefined; four: WallPc[] };

/** The last screenshot of each PC, those that are on first. A click opens one of them. */
export function LiveWall({ wall, when, place, page }: { wall: WallData; when: When; place?: string; page: number }) {
  const router = useRouter();
  const { location } = useTerms();
  const [, start] = useTransition();
  const [chosen, showChosen] = useOptimistic(place ?? "all");
  const [open, setOpen] = useState<Open>();
  const isOn = (pc: WallPc) => stateOf(pc, when)[0] !== "offline";
  const toWatch = wall.pcs.filter((pc) => isOn(pc) && pc.mayWatch && !pc.shotsOff).slice(0, 4);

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
        {page === 1 && !wall.pcs.some(isOn) ? (
          <EmptyState text="No PCs are online right now.">
            <ButtonLink small href="/mon-pcs">
              Open the PC list
            </ButtonLink>
          </EmptyState>
        ) : (
          <>
            <div className="wall">
              {wall.pcs.map((pc) => (
                <Tile
                  key={pc.id}
                  pc={pc}
                  when={when}
                  mayOpenShots={wall.mayOpenShots}
                  onOpen={() => setOpen({ one: pc })}
                />
              ))}
            </div>
            <Pager page={page} size={pcsOnTheWall} total={wall.found} address={(next) => wallAddress(place, next)} />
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
          pc={open.one}
          when={when}
          onBack={open.four && (() => setOpen({ four: open.four! }))}
          onOver={onOver}
          onGone={onGone}
        />
      ) : (
        open && (
          <WatchFour
            pcs={open.four}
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
