"use client";

import { useSyncExternalStore } from "react";
import type { WallPc } from "@/modules/live/live";
import { FourWindow, OneWindow } from "@/modules/live/window";
import { demoNow } from "./pcs";

const nothing = () => {};
const common = { when: demoNow, onKeep: nothing, onClose: nothing };
const picture = (link: string, screen = 1) => ({ screen, at: "2026-12-22T11:40:07+05:30", link });

/** A window is drawn at the end of the page, which only the browser has. */
const useBrowser = () =>
  useSyncExternalStore(
    () => nothing,
    () => true,
    () => false,
  );

export const Four = ({ pcs, link }: { pcs: WallPc[]; link: string }) =>
  useBrowser() && (
    <FourWindow
      {...common}
      left={300}
      onOpen={nothing}
      pcs={pcs.map((pc, n) => (n === 3 ? { pc, note: `${pc.number} went offline.` } : { pc, picture: picture(link) }))}
    />
  );

/** One PC in one of the states that its window can have. */
export function One(props: { pc: WallPc; link: string; screen?: number; failed?: boolean; asks?: boolean }) {
  const { pc, link, screen = 1, failed = false, asks = false } = props;
  if (!useBrowser()) return null;
  return (
    <OneWindow
      {...common}
      left={asks ? 28 : 300}
      pc={pc}
      screens={pc.screens}
      screen={screen}
      onScreen={nothing}
      onBack={asks ? nothing : undefined}
      failed={failed}
      pictures={failed || !screen ? [picture(link), picture(link, 2)] : []}
      muted
      onMute={nothing}
      shot={{ waits: false, take: nothing }}
      recording={{ on: asks, waits: false, change: nothing }}
    />
  );
}
