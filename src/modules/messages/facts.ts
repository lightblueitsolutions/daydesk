import { count } from "@/lib/formats";

/** What the database notes about a request for seats, and about an invoice that is late. */
export type Seats = {
  number: string;
  device_seats: number;
  /** Not in what was noted before there were seats of their own for shared devices. */
  shared_seats?: number;
  work_seats: number;
};
export type LateInvoice = { number: string; amount: number; currency: string; overdue_days: number; days_left: number };

const list = new Intl.ListFormat("en-GB");

export function seatWords({ device_seats, shared_seats = 0, work_seats }: Omit<Seats, "number">, kind = "") {
  const parts: [number, string][] = [
    [device_seats, "monitored device seat"],
    [shared_seats, "shared device seat"],
    [work_seats, "Work seat"],
  ];
  const asked = parts.filter(([seats]) => seats > 0);
  return list.format(asked.map(([seats, one], place) => count(seats, place ? one : kind + one)));
}

export const payBy = ({ days_left }: LateInvoice) => (days_left > 0 ? `within ${count(days_left, "day")}` : "today");
