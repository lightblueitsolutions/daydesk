import type { Clip, Clips } from "@/modules/recordings/clips";

const clip = (
  number: number,
  at: string,
  device: string,
  person: string,
  seconds: number,
  more: Partial<Clip>,
): Clip => ({
  id: `clip-${number}`,
  number: `REC-${number}`,
  at: `2026-12-${at}:00+05:30`,
  time_zone: "Asia/Kolkata",
  device,
  person,
  seconds,
  state: "saved",
  device_offline: false,
  reason: "live_view",
  by: null,
  ...more,
});

/** The prototype's recordings. */
export const demoClips: Clips = {
  found: 3,
  clips: [
    clip(301, "21T15:22", "DEV-019", "Anjali Thomas", 120, { reason: "rule" }),
    clip(302, "21T16:48", "DEV-008", "Karthik Iyer", 54, { by: "Divya Nair" }),
    clip(303, "22T10:05", "DEV-016", "Joseph Antony", 90, { by: "Arjun Menon" }),
  ],
};
/** What the prototype doesn't show: one that is being made, two that failed, and a second page. */
export const oddClips: Clips = {
  found: 54,
  clips: [
    clip(306, "22T11:39", "DEV-008", "Karthik Iyer", 0, { state: "running", seconds: null, by: "Divya Nair" }),
    clip(305, "22T11:02", "DEV-023", "", 0, {
      state: "failed",
      seconds: null,
      device_offline: true,
      person: null,
      by: "Divya Nair",
    }),
    clip(304, "22T10:40", "DEV-008", "Karthik Iyer", 0, { state: "failed", seconds: null, by: "Arjun Menon" }),
    ...demoClips.clips,
  ],
};
export const noClips: Clips = { found: 0, clips: [] };
