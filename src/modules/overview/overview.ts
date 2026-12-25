import type { CheckLine } from "@/modules/work/checks";
import { nowWords, type Figures, type Listed, type Slot } from "@/modules/activity/day";
import type { Device } from "@/modules/devices/device";
import type { Mark } from "@/ui/marks";

/** How a day went for someone. Nobody without a shift is on time or late, and only someone with a device can be missing. */
export type Status = "late" | "on_time" | "worked" | "private" | "no_data" | "missing" | "no_device";

/** The figures of everyone whom the reader sees, or of one team, with one page of the people. */
export type Summary = {
  teams: { id: string; name: string }[];
  /** A Manager or View Only without a team sees the people and devices in their viewing scope. */
  manages_no_team: boolean;
  people: number;
  worked: number;
  /** Minutes. Nothing when nobody worked. */
  average: number | null;
  productive: number | null;
  late: number;
  /** How many were late or missing. The list has the first of them. */
  noted: number;
  /** Nobody whom the reader sees had any time that day, so nobody is called missing. */
  quiet: boolean;
  /** People whose device sent nothing. It was off, or out of contact. */
  silent: number;
  rows: {
    number: string;
    name: string;
    title: string | null;
    area: string;
    time_zone: string;
    status: Status;
    day: Figures | null;
    /** A letter for each 10 minutes of the day. */
    marks: string | null;
    /** The minute of the clock at which the day began for this person. */
    begins: number;
  }[];
  late_or_missing: {
    number: string;
    name: string;
    time_zone: string;
    status: Status;
    first_at: string | null;
    shift_from: string | null;
    shift_to: string | null;
    last_seen_at: string | null;
  }[];
  /** What the task-vs-activity check left open, the first of them by line. Nothing for who can't open that page. */
  flags: {
    found: number;
    lines: (Pick<CheckLine, "id" | "who" | "code" | "app" | "minutes" | "tier"> & { limit: number })[];
  } | null;
};

/** Who is working now. Above 5,000 people it is one location at a time, and `choices` has all of them. */
export type Board = {
  people: number;
  by_place: boolean;
  working: number;
  idle: number;
  started: boolean;
  choices: { id: string; name: string }[];
  places: {
    id: string;
    name: string;
    city: string | null;
    total: number;
    working: number;
    people: {
      number: string;
      name: string;
      area: string;
      state: Listed["now"];
      time_zone: string;
      /** The day they are in, by their own clock and shift. */
      day: string;
      since: string | null;
      worked: number | null;
    }[];
  }[];
};

export type Place = {
  id: string;
  name: string;
  city: string | null;
  address: string | null;
  time_zone: string;
  /** The area's name, when the page is about one. */
  area: string | null;
  found: number;
  areas: { id: string; name: string; count: number; devices: Device[] }[];
};

/** The locations and their areas, with how many devices each has. */
export type PlacesMenu = {
  id: string;
  name: string;
  devices: number;
  areas: { id: string; name: string; devices: number; some_off: boolean }[];
}[];

export type MyFigures = {
  first_at: string | null;
  last_at: string | null;
  worked: number;
  idle: number | null;
  break: number;
  productive: number;
};
/** The reader's own days. Nothing is there but these figures, so nothing else can be shown. */
export type MyDay = {
  time_zone: string;
  date: string;
  today: MyFigures | null;
  week: { day: string; figures: MyFigures | null }[];
};

export const summaryPage = "/mon-home";
export const boardPage = "/mon-now";
export const placesPage = "/mon-places";
export const onAPage = 50;

const kinds: Record<string, Slot["kind"]> = {
  p: "productive",
  n: "neutral",
  u: "unproductive",
  i: "idle",
  b: "break",
  x: "private",
  l: "locked",
};

/** The pieces of 10 minutes in a day's letters. */
export const slotsOf = (marks: string | null): Slot[] =>
  [...(marks ?? "")].flatMap((mark, place) =>
    kinds[mark] ? [{ minute: place * 10, kind: kinds[mark], device: null }] : [],
  );

/** Nothing for someone who worked and has no shift. */
export const statusWords: Record<Status, [Mark, string] | null> = {
  late: ["warning", "Late"],
  on_time: ["success", "On time"],
  worked: null,
  private: nowWords.private,
  no_data: ["offline", "No data: device offline"],
  missing: ["danger", "Missing"],
  no_device: nowWords.no_device,
};

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** The ID of a team, location or area from an address. Nothing when it can't be one. */
export const idOf = (typed: unknown) =>
  typeof typed === "string" && uuid.test(typed) ? typed.toLowerCase() : undefined;

/** An address with what is chosen on the page. */
export const addressOf = (path: string, chosen: Record<string, string | number | undefined>) => {
  const asked = Object.entries(chosen).flatMap(([name, value]) =>
    value === undefined || (name === "page" && value === 1) ? [] : [[name, `${value}`]],
  );
  return asked.length ? `${path}?${new URLSearchParams(asked)}` : path;
};
