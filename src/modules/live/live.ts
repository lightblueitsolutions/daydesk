import type { RelayServer } from "@/lib/relay";
import { kindOfUse, type Device } from "@/modules/devices/device";

export type WallDevice = Device & {
  screens: number;
  /** Who is there, when the reader sees them. Nothing on a shared device. */
  who: string | null;
  /** Whether the reader may see whoever is at the device now. */
  mayWatch: boolean;
  /** The reader sees whoever is at the device, and that person isn't monitored. */
  notMonitored: boolean;
  /** Screenshots are off for whoever is there. */
  shotsOff: boolean;
  shot: {
    at: string;
    /** A link to the small picture, for 5 minutes. Nothing where the file store isn't set up. */
    small: string | null;
    blurred: boolean;
    app: { name: string; title: string | null } | null;
  } | null;
};
/** One page of the devices that the reader sees, those that are on first. */
export type Wall = {
  /** Videos that are open in the whole company. */
  open: number;
  places: { id: string; name: string }[];
  /** Whether the reader has the right to screenshots. Without it no tile has one. */
  mayOpenShots: boolean;
  all: number;
  found: number;
  devices: WallDevice[];
};

export type View = { id: string; deviceId: string; sound: boolean; screens: number };
export type Started = { views: View[]; servers: RelayServer[] };

export type Ended =
  "viewer" | "replaced" | "time" | "gone" | "person" | "private" | "locked" | "notice" | "off" | "offline";
type Running = {
  ended?: undefined;
  secondsLeft: number;
  video: boolean;
  /** 0 is every screen. */
  screen: number;
  answerNo: number;
  answer: string | null;
  noVideo: boolean;
  pictures: { screen: number; at: string; link: string | null }[];
  /** The clip that the viewer is recording. */
  recording: string | null;
  shotsWaiting: number;
  shotsLost: number;
};
/** What the site says of a view that is open. */
export type Look = { id: string } & (Running | { ended: Ended });
export type LiveLook = Extract<Look, { ended?: undefined }>;

export const livePage = "/mon-live";
export const devicesOnTheWall = 48;
export const mostViews = 25;
export const roundSeconds = 300;
/** "Are you still watching?" */
export const askSeconds = 30;

export const wallAddress = (place?: string, page = 1) => {
  const asked = new URLSearchParams({ ...(place && { place }), ...(page > 1 && { page: String(page) }) });
  return asked.size ? `${livePage}?${asked}` : livePage;
};
/** The id of a location from an address. */
export const placeFrom = (asked: unknown) =>
  typeof asked === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(asked) ? asked : undefined;

export const shotsOffWords = "Screenshots are off for this person.";

/** What a tile says in the place of a picture. */
export const noShotWords = ({ shot, shotsOff }: Pick<WallDevice, "shot" | "shotsOff">, mayOpenShots: boolean) =>
  shot ? undefined : !mayOpenShots ? "Click to watch" : shotsOff ? "Screenshots are off" : "No screenshot yet";

export const barOfTile = ({ shot, number }: Pick<WallDevice, "shot" | "number">) =>
  [shot?.app?.name ?? number, shot?.app?.title].filter(Boolean).join(" — ");

/** Why a view ended, for its viewer. Nothing when they closed it themselves. */
export const endedWords = (why: Ended, device: string) =>
  ({
    viewer: undefined,
    replaced: `Live view of ${device} ended, because you opened another one.`,
    time: `Live view of ${device} ended after 5 minutes`,
    gone: `Live view of ${device} ended, because this page didn't answer.`,
    person: `Live view of ${device} ended, because the person there changed or left.`,
    private: `Private time is on at ${device}. Nothing can be watched.`,
    locked: `The screen of ${device} is locked. Try again later.`,
    notice: `${device} can't be watched until the person there has confirmed the monitoring notice.`,
    off: `Live view of ${device} ended, because screenshots are off for this person.`,
    offline: `${device} went offline.`,
  })[why];

/** 271 seconds as "04:31". */
export const timeWords = (seconds: number) =>
  [Math.floor(seconds / 60), seconds % 60].map((part) => String(part).padStart(2, "0")).join(":");

/** Who is at the device, or how it is used. */
export const nameOnTile = ({ who, use }: Pick<WallDevice, "who" | "use">) =>
  who ?? `${kindOfUse[use ?? "personal"]} device`;

/** The time of a moment with its seconds. */
export const secondsWords = (moment: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, timeStyle: "medium" }).format(new Date(moment));
