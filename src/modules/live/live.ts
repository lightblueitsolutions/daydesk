import type { RelayServer } from "@/lib/relay";
import type { Pc } from "@/modules/pcs/pc";

export type WallPc = Pc & {
  screens: number;
  /** Who is there, when the reader sees them. Nothing on a Shared PC. */
  who: string | null;
  /** Whether the reader may see whoever is at the PC now. */
  mayWatch: boolean;
  shot: {
    at: string;
    /** A link to the small picture, for 5 minutes. Nothing where the file store isn't set up. */
    small: string | null;
    blurred: boolean;
    app: { name: string; title: string | null } | null;
  } | null;
};
/** One page of the PCs that the reader sees, those that are on first. */
export type Wall = {
  /** Videos that are open in the whole company. */
  open: number;
  places: { id: string; name: string }[];
  all: number;
  found: number;
  pcs: WallPc[];
};

export type View = { id: string; pcId: string; sound: boolean; screens: number };
export type Started = { views: View[]; servers: RelayServer[] };

export type Ended = "viewer" | "time" | "gone" | "person" | "private" | "locked" | "offline";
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
export const pcsOnTheWall = 48;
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

export const barOfTile = ({ shot, number }: Pick<WallPc, "shot" | "number">) =>
  [shot?.app?.name ?? number, shot?.app?.title].filter(Boolean).join(" — ");

/** Why a view ended, for its viewer. Nothing when they closed it themselves. */
export const endedWords = (why: Ended, pc: string) =>
  ({
    viewer: undefined,
    time: `Live view of ${pc} ended after 5 minutes`,
    gone: `Live view of ${pc} ended, because this page didn't answer.`,
    person: `Live view of ${pc} ended, because the person there changed or left.`,
    private: `Private time is on at ${pc}. Nothing can be watched.`,
    locked: `The screen of ${pc} is locked. Try again later.`,
    offline: `${pc} went offline.`,
  })[why];

/** 271 seconds as "04:31". */
export const timeWords = (seconds: number) =>
  [Math.floor(seconds / 60), seconds % 60].map((part) => String(part).padStart(2, "0")).join(":");

/** Who is at the PC, or how it is used. */
export const nameOnTile = ({ who, use }: Pick<WallPc, "who" | "use">) =>
  who ?? { personal: "Personal PC", multi_user: "Multi-user PC", shared: "Shared PC" }[use ?? "personal"];

/** The time of a moment with its seconds. */
export const secondsWords = (moment: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, timeStyle: "medium" }).format(new Date(moment));
