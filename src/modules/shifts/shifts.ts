import { clock } from "@/modules/activity/day";

export type Shift = {
  id: string;
  name: string;
  /** 09:30, on the clock of each person's place. An end before the start is on the next day. */
  starts: string;
  ends: string;
  /** Minutes after the start before someone is late. */
  grace: number;
};
export type TeamShifts = { id: string; name: string; shifts: Shift[] };
export type BreakPolicy = {
  /** All in minutes but the number of short breaks. */
  lunch: number;
  short_breaks: number;
  short_minutes: number;
  total: number;
  grace: number;
  alert: boolean;
};
export type ShiftsPage = {
  teams: TeamShifts[];
  policy: BreakPolicy;
  /** When people at a location are usually at lunch, in minutes of the day. */
  windows: { location: string; from: number; to: number }[];
  may_change: boolean;
};

/** General 09:30–18:30. */
export const shiftWords = ({ name, starts, ends }: Shift) => `${name} ${starts}–${ends}`;

/** 15 min, or each of them where a team's shifts differ. */
export const graceWords = (shifts: Shift[]) =>
  [...new Set(shifts.map(({ grace }) => grace))].map((minutes) => `${minutes} min`).join(", ") || "—";

export const windowWords = ({ from, to }: ShiftsPage["windows"][number]) => `${clock(from)}–${clock(to)}`;
