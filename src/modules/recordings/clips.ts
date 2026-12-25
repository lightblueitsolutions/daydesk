import { shortDay } from "@/lib/formats";
import { clockIn, dateIn } from "@/modules/activity/day";

export type Clip = {
  id: string;
  /** REC-001. */
  number: string;
  /** When it began, or was asked for as long as it isn't there. */
  at: string;
  time_zone: string;
  device: string;
  /** Nothing on a shared device. */
  person: string | null;
  seconds: number | null;
  /** It waits for the device, is being made, or is on its way. */
  state: "waiting" | "running" | "sending" | "saved" | "failed";
  /** Why it failed, when that is known. */
  device_offline: boolean;
  reason: "rule" | "live_view";
  by: string | null;
};
export type Clips = { found: number; clips: Clip[] };

export const recordingsPage = "/mon-recordings";
export const clipsOnAPage = 50;

const two = (number: number) => String(number).padStart(2, "0");
/** 90 as "1m 30s". */
export const lengthWords = (seconds: number) => `${Math.floor(seconds / 60)}m ${two(seconds % 60)}s`;
/** 42.7 as "0:42". */
export const placeWords = (seconds: number) => `${Math.floor(seconds / 60)}:${two(Math.floor(seconds % 60))}`;

/** "21 Dec 15:22", where the person is. */
export const whenWords = ({ at, time_zone }: Pick<Clip, "at" | "time_zone">, today: string) =>
  `${shortDay(dateIn(time_zone, new Date(at)), today)} ${clockIn(at, time_zone)}`;

export const whyWords = { rule: "Rule", live_view: "Record button in live view" };
export const onItsWay = { waiting: "Waiting for the device", running: "Recording now", sending: "Being saved" };
export const failedWords = ({ device_offline }: Pick<Clip, "device_offline">) =>
  device_offline ? "Recording failed: device went offline." : "Recording failed.";
