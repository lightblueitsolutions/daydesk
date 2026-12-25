"use client";

import { useSyncExternalStore } from "react";
import type { WallDevice } from "@/modules/live/live";
import { FourWindow, OneWindow } from "@/modules/live/window";
import { demoNow } from "./devices";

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

export const Four = ({ devices, link }: { devices: WallDevice[]; link: string }) =>
  useBrowser() && (
    <FourWindow
      {...common}
      left={300}
      onOpen={nothing}
      devices={devices.map((device, n) =>
        n === 3 ? { device, note: `${device.number} went offline.` } : { device, picture: picture(link) },
      )}
    />
  );

/** One device in one of the states that its window can have. */
export function One(props: { device: WallDevice; link: string; screen?: number; failed?: boolean; asks?: boolean }) {
  const { device, link, screen = 1, failed = false, asks = false } = props;
  if (!useBrowser()) return null;
  return (
    <OneWindow
      {...common}
      left={asks ? 28 : 300}
      device={device}
      screens={device.screens}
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
