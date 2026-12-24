import { count } from "@/lib/formats";

/** What the database notes about a request for seats, and about an invoice that is late. */
export type Seats = { number: string; device_seats: number; work_seats: number };
export type LateInvoice = { number: string; amount: number; currency: string; overdue_days: number; days_left: number };

export const seatWords = ({ device_seats, work_seats }: Seats, kind = "") =>
  [
    device_seats > 0 && count(device_seats, `${kind}device seat`),
    work_seats > 0 && count(work_seats, `${device_seats > 0 ? "" : kind}Work seat`),
  ]
    .filter(Boolean)
    .join(" and ");

export const payBy = ({ days_left }: LateInvoice) => (days_left > 0 ? `within ${count(days_left, "day")}` : "today");
